import Resolver from '@forge/resolver';
import {
  EVIDENCE_CATEGORIES,
  SLA_BOUNDS,
  TRADE_SECRET_CLASSIFICATIONS,
  PAGE_TAG_CLASSIFICATIONS,
  releases,
  evidenceItems,
  gaps,
  holds,
  bundles,
  pageTags,
  settings,
} from './fixtures.js';

const resolver = new Resolver();

let currentSettings = JSON.parse(JSON.stringify(settings));
const issueClassificationOverrides = {};

function findRelease(version) {
  return releases.find((item) => item.version === version) || null;
}

function countActiveHoldsForRelease(version) {
  return holds.filter(
    (hold) => hold.status === 'Active' && (hold.release === version || !hold.release)
  ).length;
}

function computeReleaseStats(version) {
  const releaseEvidence = evidenceItems.filter((item) => item.release === version);
  const evidenceByCategory = {};
  EVIDENCE_CATEGORIES.forEach((cat) => {
    evidenceByCategory[cat] = 0;
  });
  releaseEvidence.forEach((item) => {
    evidenceByCategory[item.category] = (evidenceByCategory[item.category] || 0) + 1;
  });

  const openReleaseGaps = gaps.filter(
    (gap) => gap.release === version && gap.status === 'Open'
  );
  const gapsBySeverity = { High: 0, Medium: 0, Low: 0 };
  openReleaseGaps.forEach((gap) => {
    if (Object.prototype.hasOwnProperty.call(gapsBySeverity, gap.severity)) {
      gapsBySeverity[gap.severity] += 1;
    }
  });

  return {
    evidenceByCategory,
    gapsBySeverity,
    activeHolds: countActiveHoldsForRelease(version),
    totalEvidence: releaseEvidence.length,
    openGaps: openReleaseGaps.length,
  };
}

function buildBundleArtifacts(version, releaseEvidence, openGapsCount, activeHoldsCount, expectedHashes = {}) {
  const manifestObj = {
    schema: 'disclosure-pack-sample/v1',
    release: `v${version}`,
    generatedAt: new Date().toISOString(),
    counts: {
      evidenceItems: releaseEvidence.length,
      openGaps: openGapsCount,
      activeHolds: activeHoldsCount,
    },
    disclaimer: 'Readiness tooling, not legal advice.',
    isSample: true,
  };

  const evidenceIndexObj = releaseEvidence.map((item) => ({
    id: item.id,
    title: item.title,
    source: item.source,
    category: item.category,
    classification: item.classification,
    status: item.status,
    hash: item.hash,
  }));

  const hashListText = releaseEvidence
    .map((item) => {
      const recorded = expectedHashes[item.id] || item.hash || 'MISSING_HASH';
      return `${recorded}  ${item.id}  ${item.title}`;
    })
    .join('\n');

  return {
    manifest: JSON.stringify(manifestObj, null, 2),
    evidenceIndex: JSON.stringify(evidenceIndexObj, null, 2),
    hashList: hashListText,
  };
}

function buildIssueStatus(issueKey) {
  const matched = evidenceItems.find((item) => item.id === issueKey);
  const matchingHold = matched
    ? holds.find((hold) => hold.release === matched.release && hold.status === 'Active')
    : null;
  const matchingGaps = gaps.filter(
    (gap) => gap.relatedIssueKey === issueKey && gap.status === 'Open'
  ).length;

  const status = matched
    ? matched.status || (matched.hash ? 'hashed' : 'collected')
    : 'missing';

  const classification = matched
    ? matched.classification
    : issueClassificationOverrides[issueKey] || 'None';

  return {
    issueKey,
    status,
    captured: Boolean(matched),
    release: matched ? matched.release : null,
    category: matched ? matched.category : 'Not found in the evidence checked',
    classification,
    hash: matched ? matched.hash : null,
    holdActive: Boolean(matchingHold),
    holdName: matchingHold ? matchingHold.name : null,
    holdNote: 'A hold preserves a snapshot and does not prevent deletion of the original issue.',
    openGapsCount: matchingGaps,
    isSample: true,
  };
}

resolver.define('getReleases', () => {
  return releases.map((rel) => {
    const stats = computeReleaseStats(rel.version);
    return {
      version: rel.version,
      label: rel.label,
      name: rel.name,
      status: rel.status,
      activeHolds: stats.activeHolds,
      totalEvidence: stats.totalEvidence,
      openGaps: stats.openGaps,
      isSample: rel.isSample,
    };
  });
});

resolver.define('getReleaseSummary', ({ payload }) => {
  const version = payload && payload.version ? payload.version : releases[0].version;
  const release = findRelease(version);
  if (!release) {
    return null;
  }
  return {
    ...release,
    ...computeReleaseStats(version),
  };
});

resolver.define('getEvidence', ({ payload }) => {
  const version = payload && payload.version ? payload.version : releases[0].version;
  const filters = (payload && payload.filters) || {};
  const source = filters.source || 'All';
  const category = filters.category || 'All';

  return evidenceItems.filter((item) => {
    const matchesRelease = item.release === version;
    const matchesSource = source === 'All' || item.source === source;
    const matchesCategory = category === 'All' || item.category === category;
    return matchesRelease && matchesSource && matchesCategory;
  });
});

resolver.define('getEvidenceDetail', ({ payload }) => {
  const id = payload && payload.id;
  return evidenceItems.find((item) => item.id === id) || null;
});

resolver.define('getGaps', ({ payload }) => {
  const version = payload && payload.version ? payload.version : releases[0].version;
  return gaps
    .filter((gap) => gap.release === version)
    .map((gap) => ({ ...gap }));
});

resolver.define('acknowledgeGap', ({ payload }) => {
  const id = payload && payload.id;
  const reason = payload && (payload.reason || payload.note)
    ? String(payload.reason || payload.note).trim()
    : '';

  if (reason.length < 10) {
    throw new Error('Acknowledgement reason must be at least 10 characters.');
  }

  const gap = gaps.find((item) => item.id === id);
  if (!gap) {
    throw new Error('Potential gap not found in the evidence checked.');
  }

  gap.status = 'Acknowledged';
  gap.acknowledgeReason = reason;
  gap.updatedAt = new Date().toISOString();

  return { ...gap };
});

resolver.define('resolveGap', ({ payload }) => {
  const id = payload && payload.id;
  const note = payload && payload.note ? String(payload.note).trim() : '';
  const evidenceId = payload && payload.evidenceId ? String(payload.evidenceId).trim() : '';

  if (!note) {
    throw new Error('Resolution note is required.');
  }
  if (!evidenceId) {
    throw new Error('Linked evidence record is required to resolve a potential gap.');
  }

  const gap = gaps.find((item) => item.id === id);
  if (!gap) {
    throw new Error('Potential gap not found in the evidence checked.');
  }

  const evidenceMatch = evidenceItems.find((item) => item.id === evidenceId);
  if (!evidenceMatch) {
    throw new Error('Selected evidence record was not found in the evidence checked.');
  }

  gap.status = 'Resolved';
  gap.resolutionNote = note;
  gap.resolvedEvidenceId = evidenceMatch.id;
  gap.relatedEvidenceId = evidenceMatch.id;
  gap.relatedEvidenceLabel = evidenceMatch.id;
  gap.updatedAt = new Date().toISOString();

  return { ...gap };
});

resolver.define('getHolds', ({ payload }) => {
  const version = payload && payload.version;
  if (!version) {
    return holds.map((hold) => ({ ...hold }));
  }
  return holds
    .filter((hold) => hold.release === version)
    .map((hold) => ({ ...hold }));
});

resolver.define('createHold', ({ payload }) => {
  const name = payload && payload.name ? String(payload.name).trim() : '';
  const release = payload && payload.release ? String(payload.release).trim() : '';
  const reason = payload && payload.reason ? String(payload.reason).trim() : '';

  if (!name) {
    throw new Error('Hold name is required.');
  }
  if (!release || !findRelease(release)) {
    throw new Error('Select a valid release for the hold scope.');
  }
  if (reason.length < 10) {
    throw new Error('Hold reason must be at least 10 characters.');
  }

  const newHold = {
    id: `HOLD-${String(holds.length + 1).padStart(2, '0')}`,
    name,
    scope: `Release v${release}`,
    scopeType: 'release',
    release,
    query: '',
    reason,
    status: 'Active',
    createdAt: new Date().toLocaleDateString('en-GB', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }),
    releasedAt: null,
    note: 'A hold preserves a snapshot; it does not prevent deletion of the original Jira issue.',
    isSample: true,
  };

  holds.unshift(newHold);
  return { ...newHold };
});

resolver.define('releaseHold', ({ payload }) => {
  const id = payload && payload.id ? String(payload.id).trim() : '';
  const hold = holds.find((item) => item.id === id);
  if (!hold) {
    throw new Error('Hold not found in the evidence checked.');
  }
  hold.status = 'Released';
  hold.releasedAt = new Date().toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  return { ...hold };
});

resolver.define('getBundles', ({ payload }) => {
  const version = payload && payload.version;
  if (!version) {
    return bundles.map((b) => ({ ...b }));
  }
  return bundles
    .filter((b) => b.release === version)
    .map((b) => ({ ...b }));
});

resolver.define('generateBundle', ({ payload }) => {
  const version = (payload && payload.version) || releases[0].version;
  const release = findRelease(version);
  if (!release) {
    throw new Error('Selected release was not found.');
  }

  const releaseEvidence = evidenceItems.filter((item) => item.release === release.version);
  const stats = computeReleaseStats(release.version);
  const existing = bundles.find((b) => b.release === release.version);
  const expectedHashes = (existing && existing.expectedHashes) ||
    (release.version === '2.4' ? { 'BIT-204': 'sample-hash-bit-204-original' } : {});

  const generatedBundle = {
    id: `BUNDLE-${release.version}-SAMPLE`,
    release: release.version,
    status: 'Generated (sample)',
    evidenceCount: stats.totalEvidence,
    openGapsCount: stats.openGaps,
    activeHoldsCount: stats.activeHolds,
    bundleHash: `sample-bundle-hash-${release.version.replace('.', '-')}`,
    generatedAt: new Date().toISOString(),
    expectedHashes,
    artifacts: buildBundleArtifacts(
      release.version,
      releaseEvidence,
      stats.openGaps,
      stats.activeHolds,
      expectedHashes
    ),
    isSample: true,
  };

  const existingIndex = bundles.findIndex((b) => b.release === release.version);
  if (existingIndex >= 0) {
    bundles[existingIndex] = generatedBundle;
  } else {
    bundles.push(generatedBundle);
  }

  return { ...generatedBundle };
});

resolver.define('verifyBundle', ({ payload }) => {
  const id = (payload && payload.id) || 'BUNDLE-2.4-SAMPLE';
  const bundle = bundles.find((b) => b.id === id) || bundles[0];
  const version = bundle ? bundle.release : releases[0].version;
  const releaseEvidence = evidenceItems.filter((item) => item.release === version);
  const expectedHashes = (bundle && bundle.expectedHashes) || {};

  const items = releaseEvidence.map((item) => {
    const expectedHash = expectedHashes[item.id] || item.hash;
    if (!item.hash) {
      return {
        id: item.id,
        title: item.title,
        passed: false,
        status: 'fail',
        expectedHash: 'None recorded',
        actualHash: 'Not found in the evidence checked',
        detail: 'Cryptographic hash not found in the evidence checked.',
      };
    }
    if (expectedHash !== item.hash) {
      return {
        id: item.id,
        title: item.title,
        passed: false,
        status: 'fail',
        expectedHash,
        actualHash: item.hash,
        detail: 'Hash mismatch: item appears modified after bundle capture.',
      };
    }
    return {
      id: item.id,
      title: item.title,
      passed: true,
      status: 'pass',
      expectedHash,
      actualHash: item.hash,
      detail: 'Sample hash matched bundle manifest.',
    };
  });

  const allPassed = items.length > 0 && items.every((item) => item.passed);

  return {
    id,
    release: version,
    verified: allPassed,
    checkedAt: new Date().toISOString(),
    bundleHash: bundle ? bundle.bundleHash : `sample-bundle-hash-${version}`,
    items,
    note: allPassed
      ? 'All checked evidence hashes matched the sample bundle manifest.'
      : 'One or more evidence items failed verification (tampered or missing hash).',
    isSample: true,
  };
});

resolver.define('getIssueEvidenceStatus', ({ payload }) => {
  const issueKey = (payload && payload.issueKey) || 'MED-142';
  return buildIssueStatus(issueKey);
});

resolver.define('updateIssueClassification', ({ payload }) => {
  const issueKey = payload && payload.issueKey;
  const classification = payload && payload.classification;

  if (!issueKey) {
    throw new Error('Issue key is required.');
  }
  if (!TRADE_SECRET_CLASSIFICATIONS.includes(classification)) {
    throw new Error('Invalid trade-secret classification.');
  }

  const matched = evidenceItems.find((item) => item.id === issueKey);
  if (matched) {
    matched.classification = classification;
  } else {
    issueClassificationOverrides[issueKey] = classification;
  }

  return buildIssueStatus(issueKey);
});

resolver.define('getPageTags', ({ payload }) => {
  const contentId = (payload && payload.contentId) || 'DOC-01';
  const spaceKey = (payload && payload.spaceKey) || 'ENG';
  const existing = pageTags.find((tag) => tag.contentId === contentId);
  if (existing) {
    return { ...existing };
  }
  return {
    contentId,
    spaceKey,
    classification: 'none',
    release: releases[0].version,
    updatedAt: null,
    isSample: true,
  };
});

resolver.define('savePageTags', ({ payload }) => {
  const contentId = payload && payload.contentId ? String(payload.contentId).trim() : '';
  const spaceKey = payload && payload.spaceKey ? String(payload.spaceKey).trim() : 'ENG';
  const classification = payload && payload.classification ? String(payload.classification).trim() : '';
  const release = payload && payload.release ? String(payload.release).trim() : '';

  if (!contentId) {
    throw new Error('Confluence content ID is required.');
  }
  if (!PAGE_TAG_CLASSIFICATIONS.includes(classification)) {
    throw new Error('Select a valid page classification.');
  }
  if (!findRelease(release)) {
    throw new Error('Select a valid release version.');
  }

  const updated = {
    contentId,
    spaceKey,
    classification,
    release,
    updatedAt: new Date().toISOString(),
    isSample: true,
  };

  const existingIndex = pageTags.findIndex((tag) => tag.contentId === contentId);
  if (existingIndex >= 0) {
    pageTags[existingIndex] = updated;
  } else {
    pageTags.push(updated);
  }

  return { ...updated };
});

resolver.define('getSettings', () => {
  return JSON.parse(JSON.stringify(currentSettings));
});

resolver.define('saveSettings', ({ payload }) => {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Settings payload is required.');
  }

  const sla = payload.slaThresholds || {};
  const checks = [
    ['highGapHours', sla.highGapHours],
    ['mediumGapDays', sla.mediumGapDays],
    ['lowGapDays', sla.lowGapDays],
  ];

  checks.forEach(([field, val]) => {
    const num = Number(val);
    const bounds = SLA_BOUNDS[field];
    if (!Number.isInteger(num) || num < bounds.min || num > bounds.max) {
      throw new Error(
        `Invalid ${field}: must be a whole number between ${bounds.min} and ${bounds.max}.`
      );
    }
  });

  currentSettings = {
    categoryMapping: {
      jiraIssueTypes: {
        ...currentSettings.categoryMapping.jiraIssueTypes,
        ...((payload.categoryMapping && payload.categoryMapping.jiraIssueTypes) || {}),
      },
      confluenceLabels: {
        ...((payload.categoryMapping && payload.categoryMapping.confluenceLabels) ||
          currentSettings.categoryMapping.confluenceLabels),
      },
    },
    scopeRules: {
      includeJiraProjects: Array.isArray(payload.scopeRules && payload.scopeRules.includeJiraProjects)
        ? payload.scopeRules.includeJiraProjects
        : currentSettings.scopeRules.includeJiraProjects,
      includeConfluenceSpaces: Array.isArray(
        payload.scopeRules && payload.scopeRules.includeConfluenceSpaces
      )
        ? payload.scopeRules.includeConfluenceSpaces
        : currentSettings.scopeRules.includeConfluenceSpaces,
      includeBitbucketRepos: Array.isArray(
        payload.scopeRules && payload.scopeRules.includeBitbucketRepos
      )
        ? payload.scopeRules.includeBitbucketRepos
        : currentSettings.scopeRules.includeBitbucketRepos,
    },
    ruleToggles: {
      ...currentSettings.ruleToggles,
      ...(payload.ruleToggles || {}),
    },
    slaThresholds: {
      highGapHours: Number(sla.highGapHours),
      mediumGapDays: Number(sla.mediumGapDays),
      lowGapDays: Number(sla.lowGapDays),
    },
    savedAt: new Date().toISOString(),
    isSample: true,
  };

  return JSON.parse(JSON.stringify(currentSettings));
});

export const handler = resolver.getDefinitions();
