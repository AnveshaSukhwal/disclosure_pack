import { createCaptureTriggers } from './triggers.js';
import { authorizeBackfill, authorizeEngineConfiguration } from './backfill/authorize.js';
import { buildReleaseQueries } from './backfill/scope.js';
import { enqueueCapture } from './platform/runtime.js';
import { jf } from './collectors/jira.js';
import { cf } from './collectors/confluence.js';
import { randomUUID } from 'node:crypto';
import Resolver from '@forge/resolver';
import { ROLES } from '../contracts/constants.js';
import { ASYNC_JOB_TYPES } from '../contracts/interfaces.js';
import {
  auditLogger,
  durableControls,
  jobRunner,
  repo,
  requireActor,
  requireRole,
} from './platform/runtime.js';
import { createLiveResolverBridge, resolveReleaseRef } from './platform/liveBridge.js';
import { ensureLiveReleasesFromJira } from './platform/liveSync.js';
import { classificationCode, createFixtureControls, publicEvidence } from './m3.js';
import {
  draftDisclosureIndex as m5DraftDisclosureIndex,
  getReleaseSummary as m5GetReleaseSummary,
  listGaps as m5ListGaps,
} from './m5.js';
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
const liveBridge = createLiveResolverBridge({ repo, auditLogger });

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

resolver.define('getReleases', async ({ context }) => {
  await ensureLiveReleasesFromJira({ context, repo, auditLogger });
  const live = await liveBridge.getLiveReleases();
  if (live) return live;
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

resolver.define('getReleaseSummary', async ({ payload }) => {
  const live = await liveBridge.getLiveReleaseSummary(payload);
  if (live) return live;
  const version = (payload && (payload.version || (payload.releaseId && String(payload.releaseId).replace(/^rel-/, ''))))
    || releases[0].version;
  const release = findRelease(version);
  if (!release) {
    return null;
  }
  return {
    ...release,
    ...computeReleaseStats(version),
  };
});

resolver.define('getEvidence', async ({ payload }) => {
  const live = await liveBridge.getLiveEvidence(payload);
  if (live) return live;
  const version = (payload && (payload.version || (payload.releaseId && String(payload.releaseId).replace(/^rel-/, ''))))
    || releases[0].version;
  const filters = (payload && payload.filters) || {};
  // The UI adapter sends contract source codes, while the sample records and
  // older callers use display labels. Normalize both at the resolver boundary.
  const sourceCode = value => {
    const code = String(value || 'All').toLowerCase();
    return code === 'bitbucket' ? 'external' : code;
  };
  const source = sourceCode(filters.source);
  const category = filters.category || 'All';

  return evidenceItems.filter((item) => {
    const matchesRelease = item.release === version;
    const matchesSource = source === 'all' || sourceCode(item.source) === source;
    const matchesCategory = category === 'All' || item.category === category;
    return matchesRelease && matchesSource && matchesCategory;
  }).map(publicEvidence);
});

resolver.define('getEvidenceDetail', async ({ payload }) => {
  const live = await liveBridge.getLiveEvidenceDetail(payload);
  if (live) return live;
  const id = payload && payload.id;
  const item = evidenceItems.find(record => record.id === id);
  return item ? publicEvidence(item) : null;
});

resolver.define('getGaps', async ({ payload }) => {
  const live = await liveBridge.getLiveGaps(payload);
  if (live) return live;
  const version = (payload && (payload.version || (payload.releaseId && String(payload.releaseId).replace(/^rel-/, ''))))
    || releases[0].version;
  return gaps
    .filter((gap) => gap.release === version)
    .map((gap) => ({ ...gap }));
});

resolver.define('acknowledgeGap', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: currentSettings });
  const id = payload && payload.id;
  const reason = payload && (payload.reason || payload.note)
    ? String(payload.reason || payload.note).trim()
    : '';

  if (reason.length < 10) {
    throw new Error('Acknowledgement reason must be at least 10 characters.');
  }

  const liveUpdated = await liveBridge.acknowledgeLiveGap({
    id,
    reason,
    actor: caller,
    releaseId: payload && payload.releaseId ? payload.releaseId : null,
  });
  if (liveUpdated) return liveUpdated;

  const gap = gaps.find((item) => item.id === id);
  if (!gap) {
    throw new Error('Potential gap not found in the evidence checked.');
  }

  gap.status = 'Acknowledged';
  gap.acknowledgeReason = reason;
  gap.updatedAt = new Date().toISOString();

  return { ...gap };
});

resolver.define('resolveGap', async ({ payload, context }) => {
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: currentSettings });
  const id = payload && payload.id;
  const note = payload && payload.note ? String(payload.note).trim() : '';
  const evidenceId = payload && payload.evidenceId ? String(payload.evidenceId).trim() : '';

  if (!note) {
    throw new Error('Resolution note is required.');
  }
  if (!evidenceId) {
    throw new Error('Linked evidence record is required to resolve a potential gap.');
  }

  const liveUpdated = await liveBridge.resolveLiveGap({
    id,
    note,
    evidenceId,
    actor: caller,
    releaseId: payload && payload.releaseId ? payload.releaseId : null,
  });
  if (liveUpdated) return liveUpdated;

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

resolver.define('getHolds', async ({ payload }) => {
  const storedReleases = await repo.listReleases();
  const ref = resolveReleaseRef(payload);
  const storedHolds = await repo.listHolds(ref.releaseId || null);
  if (storedReleases.length > 0 || storedHolds.length > 0) {
    return storedHolds;
  }
  const version = payload && payload.version;
  if (!version) {
    return holds.map((hold) => ({ ...hold }));
  }
  return holds
    .filter((hold) => hold.release === version)
    .map((hold) => ({ ...hold }));
});

resolver.define('createHold', async ({ payload, context }) => {
  const activeSettings = await repo.getSettings();
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: activeSettings });
  const ref = resolveReleaseRef(payload);
  const storedReleases = await repo.listReleases();

  if (storedReleases.length > 0 || (ref.releaseId && (await repo.getRelease(ref.releaseId)))) {
    const scope = payload.scope && typeof payload.scope === 'object'
      ? payload.scope
      : {
          type: 'release',
          releaseId: ref.releaseId,
          jql: null,
          label: null,
        };
    return durableControls.createHold({
      name: payload.name,
      scope,
      reason: payload.reason,
      actor: caller,
    });
  }

  // Fallback for sample-only mode when no live releases exist yet: persist in repo too so
  // holds stay consistent across Dashboard, Holds, and Bundle tabs.
  const release = findRelease(ref.version);
  if (!release) throw new Error('Select a valid release.');
  return durableControls.createHold({
    name: payload.name,
    scope: { type: 'release', releaseId: `rel-${release.version}`, jql: null, label: null },
    reason: payload.reason,
    actor: caller,
  });
});

resolver.define('releaseHold', async ({ payload, context }) => {
  const activeSettings = await repo.getSettings();
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: activeSettings });
  const persisted = await repo.getHold(payload.id);
  if (persisted) {
    return durableControls.releaseHold({
      holdId: payload.id,
      actor: caller,
      releaseReason: payload.releaseReason || 'Released by authorized counsel.',
    });
  }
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

resolver.define('getBundles', async ({ payload }) => {
  const ref = resolveReleaseRef(payload);
  const storedReleases = await repo.listReleases();
  const storedBundles = await durableControls.listBundlesWithArtifacts(ref.releaseId || null);
  if (storedReleases.length > 0 || storedBundles.length > 0) {
    return storedBundles;
  }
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
  const activeSettings = await repo.getSettings();
  const { actor: caller } = requireRole(context, [ROLES.LEGAL, ROLES.PROJECT_ADMIN], { settings: activeSettings });
  const ref = resolveReleaseRef(payload);
  const storedReleases = await repo.listReleases();

  if (storedReleases.length > 0 && ref.releaseId) {
    return durableControls.generateBundle({
      releaseId: ref.releaseId,
      holdId: payload.holdId || null,
      actor: caller,
    });
  }

  const release = findRelease(ref.version);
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

resolver.define('verifyBundle', async ({ payload }) => {
  const durableResult = await durableControls.verifyBundleIntegrity(payload.id);
  if (durableResult) {
    return durableResult;
  }
  const result = controls.verifyBundleIntegrity(payload.id);
  const bundle = bundles.find(item => item.id === payload.id);
  return { ...result, id: result.bundleId, release: bundle.release, bundleHash: bundle.bundleHash,
    note: result.verified ? 'Stored fixture snapshots match the manifest.' : 'Snapshot integrity check failed.',
    isSample: true, items: result.items.map(item => ({ ...item, id: item.evidenceId,
      title: item.evidenceId, status: item.passed ? 'pass' : 'fail' })) };
});

resolver.define('getIssueEvidenceStatus', async ({ payload }) => {
  const issueKey = (payload && payload.issueKey) || 'MED-142';
  const live = await liveBridge.getLiveIssueEvidenceStatus(issueKey);
  if (live) return live;
  return buildIssueStatus(issueKey);
});

resolver.define('updateIssueClassification', async ({ payload, context }) => {
  const issueKey = payload && payload.issueKey;
  const classification = payload && payload.classification;

  if (!issueKey) {
    throw new Error('Issue key is required.');
  }
  if (!TRADE_SECRET_CLASSIFICATIONS.includes(classification)) {
    throw new Error('Invalid trade-secret classification.');
  }

  const caller = actor(context);
  const storedReleases = await repo.listReleases();
  if (storedReleases.length > 0) {
    // Locate live Jira evidence item by sourceId or metadata.issueKey and persist classification.
    let liveItem = await repo.getEvidenceBySourceId('jira', issueKey);
    if (!liveItem) {
      let cursor = null;
      do {
        const page = await repo.listEvidence({ source: 'jira', cursor, limit: 100 });
        liveItem = page.items.find(
          (i) => i.sourceId === issueKey || (i.metadata && i.metadata.issueKey === issueKey)
        ) || null;
        cursor = page.nextCursor;
      } while (!liveItem && cursor);
    }
    if (liveItem) {
      await durableControls.classifyEvidence({
        evidenceId: liveItem.id,
        classification,
        actor: caller,
      });
    }
    const liveStatus = await liveBridge.getLiveIssueEvidenceStatus(issueKey);
    if (liveStatus) return liveStatus;
  }

  const matched = evidenceItems.find((item) => item.id === issueKey);
  if (matched) {
    controls.classifyEvidence({ evidenceId: issueKey, classification: classificationCode(classification), actor: caller });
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

resolver.define('getSettings', async () => {
  return repo.getSettings();
});

resolver.define('saveSettings', async ({ payload, context }) => {
  const caller = requireActor(context);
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

  const existing = await repo.getSettings();
  const updated = {
    ...existing,
    categoryMapping: {
      jiraIssueTypes: {
        ...(existing.categoryMapping?.jiraIssueTypes || {}),
        ...((payload.categoryMapping && payload.categoryMapping.jiraIssueTypes) || {}),
      },
      confluenceLabels: {
        ...((payload.categoryMapping && payload.categoryMapping.confluenceLabels) ||
          existing.categoryMapping?.confluenceLabels || {}),
      },
    },
    scopeRules: {
      includeJiraProjects: Array.isArray(payload.scopeRules && payload.scopeRules.includeJiraProjects)
        ? payload.scopeRules.includeJiraProjects
        : existing.scopeRules?.includeJiraProjects || [],
      includeConfluenceSpaces: Array.isArray(
        payload.scopeRules && payload.scopeRules.includeConfluenceSpaces
      )
        ? payload.scopeRules.includeConfluenceSpaces
        : existing.scopeRules?.includeConfluenceSpaces || [],
      includeBitbucketRepos: Array.isArray(
        payload.scopeRules && payload.scopeRules.includeBitbucketRepos
      )
        ? payload.scopeRules.includeBitbucketRepos
        : existing.scopeRules?.includeBitbucketRepos || [],
    },
    ruleToggles: {
      ...(existing.ruleToggles || {}),
      ...(payload.ruleToggles || {}),
    },
    slaThresholds: {
      highGapHours: Number(sla.highGapHours),
      mediumGapDays: Number(sla.mediumGapDays),
      lowGapDays: Number(sla.lowGapDays),
    },
    updatedAt: new Date().toISOString(),
    updatedBy: caller,
    savedAt: new Date().toISOString(),
    isSample: false,
  };

  await repo.saveSettings(updated);
  await auditLogger.record({
    action: 'save_settings',
    actor: caller,
    details: {
      projects: updated.scopeRules.includeJiraProjects,
      spaces: updated.scopeRules.includeConfluenceSpaces,
    },
  });
  return updated;
});

// M2 integration endpoints let M1/M4 configure a real scope and launch the
// engine without modifying /contracts or treating demo fixtures as real data.
resolver.define('configureEvidenceEngine', async ({ payload, context }) => {
  const actor = await authorizeEngineConfiguration(context);
  const existing = await repo.getSettings();
  const projects = payload?.includeJiraProjects;
  const spaces = payload?.includeConfluenceSpaces ?? [];
  const validKeys = values => Array.isArray(values) && values.length <= 50 &&
    values.every(value => typeof value === 'string' && /^[A-Za-z0-9_~-]{1,128}$/.test(value));
  if (!validKeys(projects) || !projects.length || !validKeys(spaces)) throw new Error('Provide valid project and space allowlists.');
  const m2 = payload.m2 ?? {};
  const customFields = m2.customFields ?? {};
  const allowedFields = ['riskApprover', 'riskRationale', 'detectedAt', 'fixDueAt', 'retentionExpiresAt'];
  if (Object.entries(customFields).some(([key, value]) => !allowedFields.includes(key) || !/^customfield_\d+$/.test(value))) {
    throw new Error('Use supported custom-field names and customfield_<id> values.');
  }
  const sla = Number(m2.vulnerabilitySlaDays ?? 30);
  if (!Number.isInteger(sla) || sla < 1 || sla > 3650) throw new Error('Vulnerability SLA must be 1–3650 days.');
  const descriptions = m2.fixLinkDescriptions ?? ['is fixed by', 'is resolved by'];
  if (!Array.isArray(descriptions) || descriptions.length > 20 ||
      descriptions.some(value => typeof value !== 'string' || !value.trim() || value.length > 100)) throw new Error('Invalid fix-link descriptions.');
  const updated = { ...existing, scopeRules: { ...existing.scopeRules,
    includeJiraProjects: projects, includeConfluenceSpaces: spaces },
    m2: { customFields, vulnerabilitySlaDays: sla, fixLinkDescriptions: descriptions }, updatedBy: actor, updatedAt: new Date().toISOString() };
  await repo.saveSettings(updated);
  await auditLogger.record({ action: 'configure_evidence_engine', actor,
    details: { projectCount: projects.length, spaceCount: spaces.length } });
  return updated;
});

resolver.define('registerEvidenceRelease', async ({ payload, context }) => {
  const storedSettings = await repo.getSettings();
  const actor = await authorizeBackfill(context, storedSettings);
  const release = payload?.release;
  buildReleaseQueries(release, storedSettings);
  const saved = await repo.saveRelease(release);
  await auditLogger.record({ action: 'register_evidence_release', actor, releaseId: saved.id, targetId: saved.id });
  return saved;
});

resolver.define('getEvidenceEngineResult', async ({ payload, context }) => {
  await authorizeBackfill(context, await repo.getSettings());
  const releaseId = payload?.releaseId;
  if (!releaseId || typeof releaseId !== 'string') throw new Error('releaseId is required.');
  return { summary: await repo.getGapEvaluation(releaseId), gaps: await repo.listGapsByRelease(releaseId) };
});

resolver.define('triggerReleaseSync', async ({ payload, context }) => {
  const storedSettings = await repo.getSettings();
  const caller = await authorizeBackfill(context, storedSettings);
  const releaseId = payload?.releaseId || `rel-${payload?.version || ''}`;
  let release = await repo.getRelease(releaseId);
  if (!release && context?.extension?.project?.key) {
    // On a live Jira Project Page, auto-discover the project's real versions before syncing.
    await ensureLiveReleasesFromJira({ context, repo, auditLogger });
    release = await repo.getRelease(releaseId);
  }
  if (!release) throw new Error('Register the release and its scope in the repository before syncing.');
  const idempotencyKey = `backfill:${releaseId}:${new Date().toISOString().slice(0, 13)}`;
  const queued = await jobRunner.enqueue({
    jobId: randomUUID(),
    jobType: ASYNC_JOB_TYPES.BACKFILL_RELEASE,
    idempotencyKey,
    releaseId,
    requestedBy: caller,
  });
  // Expose jobId at top level as well so UI polling (SyncPanel) can read either shape.
  return { ...queued, jobId: queued?.job?.jobId ?? null };
});

resolver.define('getJobStatus', async ({ payload, context }) => {
  const caller = requireActor(context);
  const jobId = payload && payload.jobId;
  if (!jobId) {
    throw new Error('jobId is required.');
  }
  const job = await jobRunner.getJobStatus(jobId);
  if (job && job.requestedBy !== caller) await authorizeBackfill(context, await repo.getSettings());
  return job;
});

export const handler = resolver.getDefinitions();

// ============================================================================
// Forge Product Event Triggers, Async Consumer & Scheduled Integrity Check (M1)
// ============================================================================

// M1 keeps the resolver, job, and integrity exports. M2 supplies full source
// snapshots through the canonical repository; M3 retains its deletion callback.
const captureTriggers = createCaptureTriggers({
  repository: repo,
  jiraCollector: async id => jf(id, { settings: await repo.getSettings() }),
  confluenceCollector: cf,
  controls: durableControls,
});
export const onJira = event => enqueueCapture('jira', event);
export const onConf = event => enqueueCapture('confluence', event);

/**
 * Forge Async Event consumer (`disclosure-pack-jobs` queue, up to 900s runtime).
 */
export async function onAsyncJob(event) {
  const body = event && event.body ? event.body : event;
  if (body.captureSource === 'jira') return captureTriggers.onJira(body.captureEvent);
  if (body.captureSource === 'confluence') return captureTriggers.onConf(body.captureEvent);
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

// ============================================================================
// M5 Read-Only Rovo Counsel Assistant Action Entrypoints
// ============================================================================

function normalizeRovoInvocation(payload, context) {
  const inputs = (payload && payload.context && payload.context.inputs) || payload || {};
  const effectiveContext = context || (payload && payload.context) || {};
  return { inputs, effectiveContext };
}

export async function rovoGetReleaseSummary(payload, context) {
  const { inputs, effectiveContext } = normalizeRovoInvocation(payload, context);
  return m5GetReleaseSummary(inputs, effectiveContext);
}

export async function rovoListGaps(payload, context) {
  const { inputs, effectiveContext } = normalizeRovoInvocation(payload, context);
  return m5ListGaps(inputs, effectiveContext);
}

export async function rovoDraftDisclosureIndex(payload, context) {
  const { inputs, effectiveContext } = normalizeRovoInvocation(payload, context);
  return m5DraftDisclosureIndex(inputs, effectiveContext);
}
