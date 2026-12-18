/**
 * Canonical JSDoc type definitions and factory helpers for all six core
 * Disclosure Pack entities plus AppSettings (Contracts v1).
 *
 * Written in vanilla JavaScript with JSDoc typedefs so VS Code provides
 * full IntelliSense and type-checking without requiring a TypeScript build step.
 *
 * Governance: Only M1 approves changes to /contracts.
 */

import {
  CLASSIFICATION_LABELS,
  HASH_ALGORITHM,
  NOTICES,
} from './constants.js';

/**
 * @typedef {Object} ReleaseScope
 * @property {string[]} fixVersions - Jira fixVersion names included in this release.
 * @property {string[]} epics - Jira epic keys (e.g., ['MED-10']) included in scope.
 * @property {string[]} labels - Jira/Confluence labels included in scope.
 * @property {string} [jql] - Optional custom JQL scope override.
 */

/**
 * @typedef {Object} Release
 * @property {string} id - Stable unique identifier (e.g., 'rel-2.4').
 * @property {string} product - Product name (e.g., 'CardioSense Firmware').
 * @property {string} version - Semantic or release version string (e.g., '2.4').
 * @property {string} label - Display label (e.g., 'v2.4').
 * @property {string} name - Human-readable name (e.g., 'Release v2.4').
 * @property {'in_review'|'release_candidate'|'shipped'|'archived'} status
 * @property {string|null} shippedAt - ISO-8601 timestamp when shipped, or null.
 * @property {string|null} frozenAt - ISO-8601 release-freeze timestamp used by Gap Rule G5.
 * @property {ReleaseScope} scope - Scope definition used by M2 collectors.
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} ClassificationHistoryEntry
 * @property {'none'|'confidential'|'privileged_review'|'trade_secret'} classification
 * @property {string} actor - Atlassian accountId (or 'system').
 * @property {string} timestamp - ISO-8601 timestamp.
 * @property {string} [rationale] - Optional note from counsel or admin.
 */

/**
 * @typedef {Object} EvidenceItem
 * @property {string} id - Stable internal ID (e.g., 'ev-jira-MED-142').
 * @property {'jira'|'confluence'|'external'} source - Origin platform.
 * @property {string} sourceId - Native key/ID in origin platform (e.g., 'MED-142' or Confluence page ID).
 * @property {string} category - One of EVIDENCE_CATEGORIES.
 * @property {string} title - Plain-text title (ALWAYS treated as untrusted input).
 * @property {string} url - Relative or canonical Atlassian URL for citation links.
 * @property {string} capturedAt - ISO-8601 timestamp of first capture.
 * @property {string} updatedAt - ISO-8601 timestamp of latest observed state.
 * @property {string|null} contentHash - Canonical JSON SHA-256 hex digest, or null while pending.
 * @property {string} hashAlgorithm - Always 'SHA-256'.
 * @property {string|null} snapshotRef - Storage reference to the immutable captured snapshot.
 * @property {'none'|'confidential'|'privileged_review'|'trade_secret'} classification
 * @property {string} classificationLabel - Index display marker; protected items always show 'Protected, pending counsel'.
 * @property {ClassificationHistoryEntry[]} classificationHistory - Append-only classification audit trail.
 * @property {string[]} holdIds - IDs of LegalHolds covering this item.
 * @property {string[]} releaseIds - IDs of Releases this item belongs to.
 * @property {boolean} deletedInSource - True if source deletion was detected while tracked/held.
 * @property {Object} [metadata] - Source-specific fields (issueType, status, labels, spaceKey, pageVersion, etc.).
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} LedgerEntry
 * @property {string} id - Unique ledger entry ID (e.g., 'led-000001').
 * @property {number} seq - Strictly increasing positive integer sequence number.
 * @property {string} prevHash - Previous entryHash, or 'GENESIS' for seq === 1.
 * @property {string} entryHash - SHA-256 hash chaining seq, prevHash, evidenceId, event, actor, timestamp, and contentHash.
 * @property {string} evidenceId - Reference to EvidenceItem.id.
 * @property {'captured'|'changed'|'deleted'|'held'|'released'|'classified'} event
 * @property {string} actor - Atlassian accountId or 'system'.
 * @property {string} timestamp - ISO-8601 timestamp.
 * @property {Object} [details] - Optional event payload (e.g., { contentHash, holdId, reason }).
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} Gap
 * @property {string} id - Unique gap ID (e.g., 'GAP-001').
 * @property {string} releaseId - Reference to Release.id.
 * @property {'G1'|'G2'|'G3'|'G4'|'G5'|'G6'|'G7'|'G8'} ruleId - Gap rule identifier.
 * @property {'high'|'medium'|'low'} severity
 * @property {string} title - Plain-language summary ("not found in the evidence checked").
 * @property {string[]} evidenceIds - EvidenceItem IDs linked to this gap (may be empty if missing entirely).
 * @property {string|null} relatedIssueKey - Convenience Jira key for UI links, if applicable.
 * @property {string|null} relatedIssueUrl - Convenience relative URL, if applicable.
 * @property {'open'|'acknowledged'|'resolved'} status
 * @property {string} rationale - Plain-language explanation of what was searched and not found.
 * @property {string} acknowledgeReason - Required (>= 10 chars) when status === 'acknowledged'.
 * @property {string} resolutionNote - Required when status === 'resolved'.
 * @property {string|null} resolvedEvidenceId - EvidenceItem.id linking the missing proof when resolved.
 * @property {string} detectedAt - ISO-8601 timestamp.
 * @property {string} updatedAt - ISO-8601 timestamp.
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} LegalHoldScope
 * @property {'release'|'jql'|'label'} type
 * @property {string|null} releaseId - Set when type === 'release'.
 * @property {string|null} jql - Set when type === 'jql'.
 * @property {string|null} label - Set when type === 'label'.
 */

/**
 * @typedef {Object} HoldDeletionAlert
 * @property {string} evidenceId
 * @property {string} sourceId
 * @property {string} detectedAt - ISO-8601 timestamp.
 * @property {string|null} lastSnapshotRef - Preserved immutable snapshot reference.
 */

/**
 * @typedef {Object} LegalHold
 * @property {string} id - Unique hold ID (e.g., 'HOLD-01').
 * @property {string} name - Descriptive hold name.
 * @property {LegalHoldScope} scope
 * @property {'active'|'released'} status
 * @property {string} reason - Justification for placing the hold (>= 10 chars).
 * @property {number} snapshotCount - Number of immutable snapshots captured under this hold.
 * @property {HoldDeletionAlert[]} deletionAlerts - Alerts raised if a held source item is deleted.
 * @property {string} createdBy - Atlassian accountId of creator.
 * @property {string} createdAt - ISO-8601 timestamp.
 * @property {string|null} releasedBy - Atlassian accountId when released, else null.
 * @property {string|null} releasedAt - ISO-8601 timestamp when released, else null.
 * @property {string|null} releaseReason - Required rationale when status === 'released'.
 * @property {string} limitationNotice - Always carries NOTICES.HOLD_LIMITATION.
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} BundleOutputs
 * @property {string|null} manifestRef - Storage key for manifest.json.
 * @property {string|null} csvIndexRef - Storage key for CSV index.
 * @property {string|null} confluencePageId - Generated Confluence report page ID.
 * @property {string|null} confluencePageUrl - Relative/canonical URL to Confluence report.
 * @property {string|null} jiraIssueKey - Optional 'Disclosure Request' Jira issue key.
 * @property {string|null} jiraIssueUrl - Relative/canonical URL to Jira issue.
 */

/**
 * @typedef {Object} Bundle
 * @property {string} id - Unique bundle ID (e.g., 'BUNDLE-2.4-001').
 * @property {string} releaseId - Reference to Release.id.
 * @property {string|null} holdId - Associated LegalHold.id, if any.
 * @property {'queued'|'in_progress'|'completed'|'failed'} status
 * @property {string} generatedBy - Atlassian accountId.
 * @property {string} generatedAt - ISO-8601 timestamp.
 * @property {string|null} manifestHash - SHA-256 digest of the canonical bundle manifest.
 * @property {{ evidenceItems: number, protectedItems: number, openGaps: number, activeHolds: number, deletedInSource: number }} counts
 * @property {BundleOutputs} outputs
 * @property {string} disclaimer - Always NOTICES.READINESS_DISCLAIMER.
 * @property {boolean} [isSample] - True only for fixture/demo records.
 */

/**
 * @typedef {Object} AppSettings
 * @property {{ jiraIssueTypes: Object<string, string>, confluenceLabels: Object<string, string> }} categoryMapping
 * @property {{ includeJiraProjects: string[], includeConfluenceSpaces: string[], includeBitbucketRepos: string[] }} scopeRules
 * @property {Object<string, boolean>} ruleToggles - Map of Gap Rule IDs ('G1'..'G8') to enabled boolean.
 * @property {{ highGapHours: number, mediumGapDays: number, lowGapDays: number }} slaThresholds
 * @property {string|null} legalGroupId - Atlassian group ID granted Legal role permissions.
 * @property {string|null} updatedAt - ISO-8601 timestamp.
 * @property {string|null} updatedBy - Atlassian accountId.
 */

/**
 * Helper: Derive the display label for an evidence item's classification.
 * Enforces the "preserve, never conceal" rule: protected items always appear
 * in the index as 'Protected, pending counsel'.
 *
 * @param {'none'|'confidential'|'privileged_review'|'trade_secret'} classification
 * @returns {string}
 */
export function getClassificationLabel(classification) {
  return CLASSIFICATION_LABELS[classification] || CLASSIFICATION_LABELS.none;
}

/**
 * Helper: Create a normalized EvidenceItem with safe defaults.
 *
 * @param {Partial<EvidenceItem> & Pick<EvidenceItem, 'id'|'source'|'sourceId'|'category'|'title'|'url'>} input
 * @returns {EvidenceItem}
 */
export function createEvidenceItem(input) {
  const now = new Date().toISOString();
  const classification = input.classification || 'none';
  return {
    id: input.id,
    source: input.source,
    sourceId: input.sourceId,
    category: input.category,
    title: input.title,
    url: input.url,
    capturedAt: input.capturedAt || now,
    updatedAt: input.updatedAt || input.capturedAt || now,
    contentHash: input.contentHash ?? null,
    hashAlgorithm: input.hashAlgorithm || HASH_ALGORITHM,
    snapshotRef: input.snapshotRef ?? null,
    classification,
    classificationLabel: getClassificationLabel(classification),
    classificationHistory: Array.isArray(input.classificationHistory)
      ? input.classificationHistory
      : [],
    holdIds: Array.isArray(input.holdIds) ? input.holdIds : [],
    releaseIds: Array.isArray(input.releaseIds) ? input.releaseIds : [],
    deletedInSource: Boolean(input.deletedInSource),
    metadata: input.metadata || {},
    isSample: Boolean(input.isSample),
  };
}

/**
 * Helper: Create a normalized LegalHold with the mandatory Forge limitation notice.
 *
 * @param {Partial<LegalHold> & Pick<LegalHold, 'id'|'name'|'scope'|'reason'|'createdBy'>} input
 * @returns {LegalHold}
 */
export function createLegalHold(input) {
  return {
    id: input.id,
    name: input.name,
    scope: input.scope,
    status: input.status || 'active',
    reason: input.reason,
    snapshotCount: Number.isInteger(input.snapshotCount) ? input.snapshotCount : 0,
    deletionAlerts: Array.isArray(input.deletionAlerts) ? input.deletionAlerts : [],
    createdBy: input.createdBy,
    createdAt: input.createdAt || new Date().toISOString(),
    releasedBy: input.releasedBy ?? null,
    releasedAt: input.releasedAt ?? null,
    releaseReason: input.releaseReason ?? null,
    limitationNotice: NOTICES.HOLD_LIMITATION,
    isSample: Boolean(input.isSample),
  };
}

/**
 * Helper: Create a normalized Bundle with the mandatory readiness disclaimer.
 *
 * @param {Partial<Bundle> & Pick<Bundle, 'id'|'releaseId'|'generatedBy'>} input
 * @returns {Bundle}
 */
export function createBundle(input) {
  return {
    id: input.id,
    releaseId: input.releaseId,
    holdId: input.holdId ?? null,
    status: input.status || 'queued',
    generatedBy: input.generatedBy,
    generatedAt: input.generatedAt || new Date().toISOString(),
    manifestHash: input.manifestHash ?? null,
    counts: input.counts || {
      evidenceItems: 0,
      protectedItems: 0,
      openGaps: 0,
      activeHolds: 0,
      deletedInSource: 0,
    },
    outputs: {
      manifestRef: null,
      csvIndexRef: null,
      confluencePageId: null,
      confluencePageUrl: null,
      jiraIssueKey: null,
      jiraIssueUrl: null,
      ...(input.outputs || {}),
    },
    disclaimer: NOTICES.READINESS_DISCLAIMER,
    isSample: Boolean(input.isSample),
  };
}
