import { createCaptureTriggers } from './triggers.js';
import { jf } from './collectors/jira.js';
import { cf } from './collectors/confluence.js';
import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import { ROLES } from '../contracts/constants.js';
import { ASYNC_JOB_TYPES } from '../contracts/interfaces.js';
import {
  auditLogger,
  jobRunner,
  repo,
  requireActor,
  requireRole,
} from './platform/index.js';
import { classificationCode, createFixtureControls, publicEvidence } from './m3.js';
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

const controls = createFixtureControls({ evidenceItems, holds, gaps });

function actor(context) {
  return requireActor(context);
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
  }).map(publicEvidence);
});

resolver.define('getEvidenceDetail', ({ payload }) => {
  const id = payload && payload.id;
  const item = evidenceItems.find(record => record.id === id);
  return item ? publicEvidence(item) : null;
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

resolver.define('createHold', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: currentSettings });
  const release = findRelease(payload.release);
  if (!release) throw new Error('Select a valid release.');
  const hold = controls.createHold({
    name: payload.name, reason: payload.reason, actor: caller,
    scope: { type: 'release', releaseId: 'rel-' + release.version }
  });
  await auditLogger.record({
    action: 'create_hold',
    actor: caller,
    targetId: hold.id,
    releaseId: 'rel-' + release.version,
    details: { name: hold.name, snapshotCount: hold.snapshotCount },
  });
  const row = { ...hold, release: release.version, status: 'Active', scopeType: 'release',
    scope: 'Release v' + release.version, note: hold.limitationNotice };
  holds.unshift(row);
  return { ...row };
});

resolver.define('releaseHold', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: currentSettings });
  const released = controls.releaseHold({
    holdId: payload.id, actor: caller, releaseReason: payload.releaseReason
  });
  await auditLogger.record({
    action: 'release_hold',
    actor: caller,
    targetId: payload.id,
    details: { releaseReason: payload.releaseReason },
  });
  return released;
});

resolver.define('getBundles', ({ payload }) => {
  const version = payload && payload.version;
  return bundles
    .filter(bundle => !version || bundle.release === version)
    .map(bundle => {
      const rows = JSON.parse(bundle.artifacts?.evidenceIndex || '[]');
      const stale = rows.some(row => {
        const current = evidenceItems.find(item => item.id === row.id);
        return !current || classificationCode(current.classification) !== classificationCode(row.classification);
      });
      return stale ? { ...bundle, artifacts: null, requiresRegeneration: true } : { ...bundle };
    });
});

resolver.define('generateBundle', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: currentSettings });
  const release = findRelease(payload.version);
  if (!release) throw new Error('Select a valid release.');
  const bundle = controls.generate(release.version, caller, payload.holdId);
  await auditLogger.record({
    action: 'generate_bundle',
    actor: caller,
    targetId: bundle.id,
    releaseId: 'rel-' + release.version,
    details: { holdId: payload.holdId || null, manifestHash: bundle.manifestHash },
  });
  bundles.unshift(bundle);
  return bundle;
});

resolver.define('verifyBundle', ({ payload }) => {
  const result = controls.verifyBundleIntegrity(payload.id);
  const bundle = bundles.find(item => item.id === payload.id);
  return { ...result, id: result.bundleId, release: bundle.release, bundleHash: bundle.bundleHash,
    note: result.verified ? 'Stored fixture snapshots match the manifest.' : 'Snapshot integrity check failed.',
    isSample: true, items: result.items.map(item => ({ ...item, id: item.evidenceId,
      title: item.evidenceId, status: item.passed ? 'pass' : 'fail' })) };
});

resolver.define('getIssueEvidenceStatus', ({ payload }) => {
  const issueKey = (payload && payload.issueKey) || 'MED-142';
  return buildIssueStatus(issueKey);
});

resolver.define('updateIssueClassification', ({ payload, context }) => {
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
    controls.classifyEvidence({ evidenceId: issueKey, classification: classificationCode(classification), actor: actor(context) });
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

resolver.define('savePageTags', ({ payload, context }) => {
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

  if (evidenceItems.some(item => item.source === 'Confluence' && item.id === contentId)) {
    controls.classifyEvidence({ evidenceId: contentId, classification, actor: actor(context) });
  }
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

resolver.define('triggerReleaseSync', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.PROJECT_ADMIN, ROLES.LEGAL], { settings: currentSettings });
  const version = payload && payload.version ? String(payload.version) : releases[0].version;
  const releaseId = `rel-${version}`;
  const idempotencyKey = `backfill:${releaseId}:${new Date().toISOString().slice(0, 13)}`;
  const { deduplicated, job } = await jobRunner.enqueue({
    jobId: randomUUID(),
    jobType: ASYNC_JOB_TYPES.BACKFILL_RELEASE,
    idempotencyKey,
    releaseId,
    requestedBy: caller,
    params: { version },
  });
  return { deduplicated, job };
});

resolver.define('getJobStatus', async ({ payload }) => {
  const jobId = payload && payload.jobId;
  if (!jobId) {
    throw new Error('jobId is required.');
  }
  return jobRunner.getJobStatus(jobId);
});

export const handler = resolver.getDefinitions();

// ============================================================================
// Forge Product Event Triggers, Async Consumer & Scheduled Integrity Check (M1)
// ============================================================================

// M1 keeps the resolver, job, and integrity exports. M2 supplies full source
// snapshots through the canonical repository; M3 retains its deletion callback.
const captureTriggers = createCaptureTriggers({
  repository: repo, jiraCollector: jf, confluenceCollector: cf, controls,
});
export const onJira = captureTriggers.onJira;
export const onConf = captureTriggers.onConf;

/**
 * Forge Async Event consumer (`disclosure-pack-jobs` queue, up to 900s runtime).
 */
export async function onAsyncJob(event) {
  const body = event && event.body ? event.body : event;
  return jobRunner.processEvent(body);
}

/**
 * Scheduled nightly ledger-integrity check (`nightly-integrity-trigger`).
 */
export async function onNightlyIntegrity() {
  const result = await repo.verifyLedgerIntegrity();
  await auditLogger.record({
    action: 'nightly_ledger_integrity_check',
    actor: 'system',
    details: {
      verified: result.verified,
      checkedItems: result.checkedItems,
      checkedEntries: result.checkedEntries,
      failureCount: result.failures.length,
    },
  });
  console.log('NIGHTLY_INTEGRITY', JSON.stringify(result));
  return result;
}
