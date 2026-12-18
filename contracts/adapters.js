/**
 * Compatibility adapters bridging M2's spike/contracts.ts draft shapes
 * (SourceRef, EvidenceItemDraft, slug categories, EVIDENCE_* events)
 * into Disclosure Pack's canonical /contracts v1 entities.
 *
 * Governance: Owned by M1. Allows M2 to plug into M1's Repository Layer
 * immediately while keeping M3 and M4 aligned on one canonical schema.
 */

import {
  EVIDENCE_CATEGORIES,
  HASH_ALGORITHM,
  LEDGER_EVENTS,
} from './constants.js';
import { createEvidenceItem } from './entities.js';

/**
 * Maps M2's slug-style category keys to the 7 canonical Evidence Categories.
 */
export const M2_CATEGORY_TO_CANONICAL = Object.freeze({
  architecture_design: 'Design and architecture',
  risk_assessment_decisions: 'Risk assessment and decisions',
  testing_verification: 'Testing and verification',
  known_defects_risk_acceptance: 'Known defects and risk acceptance',
  security_vulnerability: 'Security vulnerabilities and updates',
  field_incidents_complaints: 'Field incidents and complaints',
  release_documentation: 'Change and release history',
  requirements_stories: 'Change and release history',
  general_release_evidence: 'Change and release history',
});

/**
 * Maps M2's uppercase LedgerEventType values to canonical lowercase LEDGER_EVENTS.
 */
export const M2_EVENT_TO_CANONICAL = Object.freeze({
  EVIDENCE_CREATED: 'captured',
  EVIDENCE_UPDATED: 'changed',
  EVIDENCE_DELETED: 'deleted',
  captured: 'captured',
  changed: 'changed',
  deleted: 'deleted',
  held: 'held',
  released: 'released',
  classified: 'classified',
});

/**
 * Normalizes any category string (canonical label or M2 slug) into one of the
 * 7 canonical EVIDENCE_CATEGORIES.
 *
 * @param {string} category
 * @returns {string}
 */
export function normalizeCategory(category) {
  if (EVIDENCE_CATEGORIES.includes(category)) {
    return category;
  }
  return M2_CATEGORY_TO_CANONICAL[category] || 'Change and release history';
}

/**
 * Normalizes any ledger event string (canonical or M2 uppercase) into LEDGER_EVENTS.
 *
 * @param {string} eventType
 * @returns {string}
 */
export function normalizeLedgerEvent(eventType) {
  const mapped = M2_EVENT_TO_CANONICAL[eventType];
  if (mapped && LEDGER_EVENTS.includes(mapped)) {
    return mapped;
  }
  throw new Error(`Unsupported ledger event type: ${eventType}`);
}

/**
 * Builds the canonical EvidenceItem ID from source and sourceId.
 * Uses `${source}:${sourceId}` to match M2's deterministic key format.
 *
 * @param {'jira'|'confluence'|'external'} source
 * @param {string} sourceId
 * @returns {string}
 */
export function buildEvidenceId(source, sourceId) {
  return `${String(source).toLowerCase()}:${String(sourceId)}`;
}

/**
 * Converts an M2 EvidenceItemDraft (plus releaseId, contentHash, snapshotRef)
 * into a canonical /contracts v1 EvidenceItem.
 *
 * @param {Object} draft - M2 EvidenceItemDraft ({ sourceRef, category, title, url, canonicalBody, sourceVersion, sourceUpdatedAt, metadata })
 * @param {{ releaseId: string, contentHash: string|null, snapshotRef?: string|null, capturedAt?: string }} options
 * @returns {import('./entities.js').EvidenceItem}
 */
export function fromM2Draft(draft, options) {
  const source = draft.sourceRef ? draft.sourceRef.source : draft.source;
  const sourceId = draft.sourceRef ? String(draft.sourceRef.id) : String(draft.sourceId);
  const id = buildEvidenceId(source, sourceId);

  return createEvidenceItem({
    id,
    source,
    sourceId,
    category: normalizeCategory(draft.category),
    title: draft.title,
    url: draft.url,
    capturedAt: options.capturedAt || new Date().toISOString(),
    updatedAt: draft.sourceUpdatedAt || options.capturedAt || new Date().toISOString(),
    contentHash: options.contentHash ?? null,
    hashAlgorithm: HASH_ALGORITHM,
    snapshotRef: options.snapshotRef ?? null,
    releaseIds: options.releaseId ? [options.releaseId] : [],
    metadata: {
      ...(draft.metadata || {}),
      sourceKey: draft.sourceRef ? draft.sourceRef.key || null : null,
      sourceVersion: draft.sourceVersion ?? null,
    },
  });
}
