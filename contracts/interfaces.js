/**
 * Cross-team module interfaces, resolver names, async job envelopes, and
 * read-only Rovo action contracts (Contracts v1).
 *
 * Purpose: Let M2, M3, M4, and M5 code in parallel against stable method
 * signatures without waiting for each other's implementations.
 *
 * Governance: Only M1 approves changes to /contracts.
 */

import { NOTICES } from './constants.js';

/**
 * Standard paginated list result returned by M1's Repository Layer.
 * Cursor-based so Forge Custom Entity Store / KVS queries scale cleanly.
 *
 * @template T
 * @typedef {Object} PageResult
 * @property {T[]} items
 * @property {string|null} nextCursor - Opaque cursor for next page, or null if end.
 */

/**
 * Standard async job envelope queued via Forge Async Events (@forge/events).
 * Required for backfill and bundle assembly so long runs stay well under
 * the 25s interactive timeout and fit the 900s async limit via chunking.
 *
 * @typedef {Object} AsyncJobPayload
 * @property {string} jobId - Unique job run identifier.
 * @property {'backfill_release'|'assemble_bundle'|'verify_ledger'|'apply_hold_snapshots'} jobType
 * @property {string} idempotencyKey - Deterministic key to prevent duplicate side effects on retry.
 * @property {string|null} releaseId - Target release ID, if applicable.
 * @property {string|null} cursor - Resume cursor for chunked processing.
 * @property {number} attempt - Current retry attempt (starts at 1).
 * @property {string} requestedBy - Atlassian accountId or 'system'.
 * @property {string} createdAt - ISO-8601 timestamp.
 * @property {Object} [params] - Job-specific parameters (e.g., holdId, bundleId, batchSize).
 */

export const ASYNC_JOB_TYPES = Object.freeze({
  BACKFILL_RELEASE: 'backfill_release',
  ASSEMBLE_BUNDLE: 'assemble_bundle',
  VERIFY_LEDGER: 'verify_ledger',
  APPLY_HOLD_SNAPSHOTS: 'apply_hold_snapshots',
});

/**
 * Helper to create a well-formed AsyncJobPayload.
 *
 * @param {Pick<AsyncJobPayload, 'jobId'|'jobType'|'idempotencyKey'|'requestedBy'> & Partial<AsyncJobPayload>} input
 * @returns {AsyncJobPayload}
 */
export function createAsyncJobPayload(input) {
  return {
    jobId: input.jobId,
    jobType: input.jobType,
    idempotencyKey: input.idempotencyKey,
    releaseId: input.releaseId ?? null,
    cursor: input.cursor ?? null,
    attempt: Number.isInteger(input.attempt) ? input.attempt : 1,
    requestedBy: input.requestedBy,
    createdAt: input.createdAt || new Date().toISOString(),
    params: input.params || {},
  };
}

/**
 * ============================================================================
 * M1 REPOSITORY PORT (Storage Abstraction owned by M1)
 * ============================================================================
 * M2, M3, M4 resolvers, and M5 Rovo actions MUST read/write through this
 * interface rather than calling Forge Storage APIs directly.
 *
 * @typedef {Object} RepositoryPort
 * @property {() => Promise<import('./entities.js').Release[]>} listReleases
 * @property {(releaseId: string) => Promise<import('./entities.js').Release|null>} getRelease
 * @property {(release: import('./entities.js').Release) => Promise<import('./entities.js').Release>} saveRelease
 *
 * @property {(query: { releaseId?: string, source?: string, category?: string, classification?: string, cursor?: string|null, limit?: number }) => Promise<PageResult<import('./entities.js').EvidenceItem>>} listEvidence
 * @property {(evidenceId: string) => Promise<import('./entities.js').EvidenceItem|null>} getEvidenceById
 * @property {(source: string, sourceId: string) => Promise<import('./entities.js').EvidenceItem|null>} getEvidenceBySourceId
 * @property {(item: import('./entities.js').EvidenceItem) => Promise<import('./entities.js').EvidenceItem>} upsertEvidence
 *
 * @property {(snapshotRef: string, canonicalPayload: Object) => Promise<string>} putImmutableSnapshot
 * @property {(snapshotRef: string) => Promise<Object|null>} getImmutableSnapshot
 *
 * @property {(entry: Omit<import('./entities.js').LedgerEntry, 'seq'|'prevHash'|'entryHash'> & { contentHash?: string|null }) => Promise<import('./entities.js').LedgerEntry>} appendLedgerEntry
 * @property {(query: { evidenceId?: string, cursor?: string|null, limit?: number }) => Promise<PageResult<import('./entities.js').LedgerEntry>>} listLedgerEntries
 *
 * @property {(releaseId: string) => Promise<import('./entities.js').Gap[]>} listGapsByRelease
 * @property {(gapId: string) => Promise<import('./entities.js').Gap|null>} getGap
 * @property {(gap: import('./entities.js').Gap) => Promise<import('./entities.js').Gap>} upsertGap
 *
 * @property {(releaseId?: string) => Promise<import('./entities.js').LegalHold[]>} listHolds
 * @property {(holdId: string) => Promise<import('./entities.js').LegalHold|null>} getHold
 * @property {(hold: import('./entities.js').LegalHold) => Promise<import('./entities.js').LegalHold>} saveHold
 *
 * @property {(releaseId?: string) => Promise<import('./entities.js').Bundle[]>} listBundles
 * @property {(bundleId: string) => Promise<import('./entities.js').Bundle|null>} getBundle
 * @property {(bundle: import('./entities.js').Bundle) => Promise<import('./entities.js').Bundle>} saveBundle
 *
 * @property {() => Promise<import('./entities.js').AppSettings>} getSettings
 * @property {(settings: import('./entities.js').AppSettings) => Promise<import('./entities.js').AppSettings>} saveSettings
 */

/**
 * ============================================================================
 * M2 EVIDENCE ENGINE PORTS (Owned by M2)
 * ============================================================================
 *
 * @typedef {Object} CollectorPort
 * @property {(issueKey: string, context: { releaseId: string, actor: string }) => Promise<{ item: import('./entities.js').EvidenceItem, snapshot: Object, contentHash: string }>} collectJiraIssue
 * @property {(pageId: string, context: { releaseId: string, actor: string }) => Promise<{ item: import('./entities.js').EvidenceItem, snapshot: Object, contentHash: string }>} collectConfluencePage
 * @property {(job: AsyncJobPayload) => Promise<{ processed: number, nextCursor: string|null, done: boolean }>} runBackfillChunk
 *
 * @typedef {Object} GapEnginePort
 * @property {(input: { release: import('./entities.js').Release, evidence: import('./entities.js').EvidenceItem[], ledger: import('./entities.js').LedgerEntry[], holds: import('./entities.js').LegalHold[], settings: import('./entities.js').AppSettings }) => import('./entities.js').Gap[]} evaluateGaps
 */

/**
 * ============================================================================
 * M3 LEGAL CONTROLS & BUNDLE PORTS (Owned by M3)
 * ============================================================================
 *
 * @typedef {Object} HoldEnginePort
 * @property {(input: { name: string, scope: import('./entities.js').LegalHoldScope, reason: string, actor: string }) => Promise<import('./entities.js').LegalHold>} createHold
 * @property {(input: { holdId: string, releaseReason: string, actor: string }) => Promise<import('./entities.js').LegalHold>} releaseHold
 * @property {(input: { source: 'jira'|'confluence', sourceId: string, actor: string }) => Promise<import('./entities.js').HoldDeletionAlert[]>} handleSourceDeletion
 *
 * @typedef {Object} ClassificationPort
 * @property {(input: { evidenceId: string, classification: import('./entities.js').EvidenceItem['classification'], actor: string, rationale?: string }) => Promise<import('./entities.js').EvidenceItem>} classifyEvidence
 *
 * @typedef {Object} BundleAssemblerPort
 * @property {(input: { releaseId: string, holdId?: string|null, actor: string }) => Promise<import('./entities.js').Bundle>} startBundleGeneration
 * @property {(job: AsyncJobPayload) => Promise<{ status: import('./entities.js').Bundle['status'], nextCursor: string|null, bundleId: string }>} runBundleChunk
 * @property {(bundleId: string) => Promise<{ bundleId: string, verified: boolean, checkedAt: string, items: Array<{ evidenceId: string, passed: boolean, expectedHash: string|null, actualHash: string|null, detail: string }> }>} verifyBundleIntegrity
 */

/**
 * ============================================================================
 * M4 UI RESOLVER NAMES (Shared between M1 backend and M4 Custom UI)
 * ============================================================================
 * Preserves every existing resolver name in static/hello-world/src/api.js so
 * M4's UI works seamlessly as M1 swaps fixtures for real Forge Storage.
 */
export const RESOLVER_NAMES = Object.freeze({
  GET_RELEASES: 'getReleases',
  GET_RELEASE_SUMMARY: 'getReleaseSummary',
  GET_EVIDENCE: 'getEvidence',
  GET_EVIDENCE_DETAIL: 'getEvidenceDetail',
  GET_GAPS: 'getGaps',
  ACKNOWLEDGE_GAP: 'acknowledgeGap',
  RESOLVE_GAP: 'resolveGap',
  GET_HOLDS: 'getHolds',
  CREATE_HOLD: 'createHold',
  RELEASE_HOLD: 'releaseHold',
  GET_BUNDLES: 'getBundles',
  GENERATE_BUNDLE: 'generateBundle',
  VERIFY_BUNDLE: 'verifyBundle',
  GET_ISSUE_EVIDENCE_STATUS: 'getIssueEvidenceStatus',
  UPDATE_ISSUE_CLASSIFICATION: 'updateIssueClassification',
  GET_PAGE_TAGS: 'getPageTags',
  SAVE_PAGE_TAGS: 'savePageTags',
  GET_SETTINGS: 'getSettings',
  SAVE_SETTINGS: 'saveSettings',
  // Planned M1/M2 additions for live sync:
  TRIGGER_RELEASE_SYNC: 'triggerReleaseSync',
  GET_JOB_STATUS: 'getJobStatus',
});

/**
 * ============================================================================
 * M5 ROVO AGENT READ-ONLY ACTION CONTRACTS (Owned by M5, audited by M1)
 * ============================================================================
 * Security invariants enforced by M1:
 *  - Strictly read-only (no delete, no edit, no hold release, no outbound URLs).
 *  - Every response cites evidence IDs + URLs and appends NOTICES.READINESS_DISCLAIMER.
 *  - All Jira/Confluence text is wrapped as untrusted data (prompt-injection defense).
 */
export const ROVO_ACTIONS = Object.freeze({
  getReleaseSummary: Object.freeze({
    readOnly: true,
    description: 'Return release readiness summary, evidence counts by category, open gap counts, and active holds.',
    inputs: ['releaseId'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
  listGaps: Object.freeze({
    readOnly: true,
    description: 'List potential documentation gaps for a release with rule IDs, severities, and plain-language rationales.',
    inputs: ['releaseId', 'severity', 'status'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
  findEvidence: Object.freeze({
    readOnly: true,
    description: 'Search collected evidence by release, category, source, or keyword. Protected items appear with index metadata only.',
    inputs: ['releaseId', 'category', 'source', 'query'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
  explainGap: Object.freeze({
    readOnly: true,
    description: 'Explain why a specific gap was flagged and cite related evidence records.',
    inputs: ['gapId'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
  getHoldStatus: Object.freeze({
    readOnly: true,
    description: 'Return active legal holds, snapshot counts, deletion alerts, and the Forge snapshot limitation notice.',
    inputs: ['releaseId'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
  draftDisclosureIndex: Object.freeze({
    readOnly: true,
    description: 'Return a structured read-only preview of the disclosure index for a release without modifying stored state.',
    inputs: ['releaseId'],
    disclaimer: NOTICES.READINESS_DISCLAIMER,
  }),
});
