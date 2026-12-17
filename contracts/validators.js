/**
 * Runtime validators for all Disclosure Pack entities (Contracts v1).
 *
 * Zero external dependencies so every module (Forge backend, unit tests,
 * seed scripts) can validate payloads before writing to storage or returning
 * from resolvers.
 *
 * Each validator returns `{ valid: boolean, errors: string[] }`.
 */

import {
  BUNDLE_STATUSES,
  CLASSIFICATIONS,
  EVIDENCE_CATEGORIES,
  EVIDENCE_SOURCES,
  GAP_RULE_IDS,
  GAP_SEVERITIES,
  GAP_STATUSES,
  HOLD_SCOPE_TYPES,
  HOLD_STATUSES,
  LEDGER_EVENTS,
  LEDGER_GENESIS_HASH,
  NOTICES,
  RELEASE_STATUSES,
  SLA_BOUNDS,
} from './constants.js';

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isIsoTimestamp(value) {
  return isNonEmptyString(value) && !Number.isNaN(Date.parse(value));
}

function isStringArray(value) {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

function finish(errors) {
  return { valid: errors.length === 0, errors };
}

/**
 * Throws a descriptive Error if a validation result failed.
 * Useful at repository write boundaries.
 *
 * @param {{ valid: boolean, errors: string[] }} result
 * @param {string} entityName
 */
export function assertValid(result, entityName = 'Entity') {
  if (!result || !result.valid) {
    const details = result && Array.isArray(result.errors) ? result.errors.join('; ') : 'Unknown error';
    throw new Error(`${entityName} validation failed: ${details}`);
  }
}

/**
 * Validate a Release entity.
 */
export function validateRelease(release) {
  const errors = [];
  if (!release || typeof release !== 'object') {
    return finish(['Release must be an object.']);
  }
  if (!isNonEmptyString(release.id)) errors.push('Release.id is required.');
  if (!isNonEmptyString(release.product)) errors.push('Release.product is required.');
  if (!isNonEmptyString(release.version)) errors.push('Release.version is required.');
  if (!RELEASE_STATUSES.includes(release.status)) {
    errors.push(`Release.status must be one of: ${RELEASE_STATUSES.join(', ')}.`);
  }
  if (release.shippedAt !== null && release.shippedAt !== undefined && !isIsoTimestamp(release.shippedAt)) {
    errors.push('Release.shippedAt must be null or a valid ISO-8601 timestamp.');
  }
  if (release.frozenAt !== null && release.frozenAt !== undefined && !isIsoTimestamp(release.frozenAt)) {
    errors.push('Release.frozenAt must be null or a valid ISO-8601 timestamp.');
  }
  if (!release.scope || typeof release.scope !== 'object') {
    errors.push('Release.scope is required.');
  } else {
    if (!isStringArray(release.scope.fixVersions)) errors.push('Release.scope.fixVersions must be a string array.');
    if (!isStringArray(release.scope.epics)) errors.push('Release.scope.epics must be a string array.');
    if (!isStringArray(release.scope.labels)) errors.push('Release.scope.labels must be a string array.');
  }
  return finish(errors);
}

/**
 * Validate an EvidenceItem entity.
 */
export function validateEvidenceItem(item) {
  const errors = [];
  if (!item || typeof item !== 'object') {
    return finish(['EvidenceItem must be an object.']);
  }
  if (!isNonEmptyString(item.id)) errors.push('EvidenceItem.id is required.');
  if (!EVIDENCE_SOURCES.includes(item.source)) {
    errors.push(`EvidenceItem.source must be one of: ${EVIDENCE_SOURCES.join(', ')}.`);
  }
  if (!isNonEmptyString(item.sourceId)) errors.push('EvidenceItem.sourceId is required.');
  if (!EVIDENCE_CATEGORIES.includes(item.category)) {
    errors.push(`EvidenceItem.category must be one of the 7 canonical categories.`);
  }
  if (!isNonEmptyString(item.title)) errors.push('EvidenceItem.title is required.');
  if (!isNonEmptyString(item.url)) errors.push('EvidenceItem.url is required.');
  if (!isIsoTimestamp(item.capturedAt)) errors.push('EvidenceItem.capturedAt must be an ISO-8601 timestamp.');
  if (item.contentHash !== null && item.contentHash !== undefined && !isNonEmptyString(item.contentHash)) {
    errors.push('EvidenceItem.contentHash must be null or a non-empty hash string.');
  }
  if (!CLASSIFICATIONS.includes(item.classification)) {
    errors.push(`EvidenceItem.classification must be one of: ${CLASSIFICATIONS.join(', ')}.`);
  }
  if (!isStringArray(item.holdIds)) errors.push('EvidenceItem.holdIds must be a string array.');
  if (!isStringArray(item.releaseIds)) errors.push('EvidenceItem.releaseIds must be a string array.');
  if (typeof item.deletedInSource !== 'boolean') {
    errors.push('EvidenceItem.deletedInSource must be a boolean.');
  }
  return finish(errors);
}

/**
 * Validate an append-only LedgerEntry entity.
 */
export function validateLedgerEntry(entry) {
  const errors = [];
  if (!entry || typeof entry !== 'object') {
    return finish(['LedgerEntry must be an object.']);
  }
  if (!isNonEmptyString(entry.id)) errors.push('LedgerEntry.id is required.');
  if (!Number.isInteger(entry.seq) || entry.seq < 1) {
    errors.push('LedgerEntry.seq must be a positive integer (>= 1).');
  }
  if (!isNonEmptyString(entry.prevHash)) {
    errors.push('LedgerEntry.prevHash is required.');
  } else if (entry.seq === 1 && entry.prevHash !== LEDGER_GENESIS_HASH) {
    errors.push(`LedgerEntry.prevHash must be '${LEDGER_GENESIS_HASH}' when seq === 1.`);
  }
  if (!isNonEmptyString(entry.entryHash)) errors.push('LedgerEntry.entryHash is required.');
  if (!isNonEmptyString(entry.evidenceId)) errors.push('LedgerEntry.evidenceId is required.');
  if (!LEDGER_EVENTS.includes(entry.event)) {
    errors.push(`LedgerEntry.event must be one of: ${LEDGER_EVENTS.join(', ')}.`);
  }
  if (!isNonEmptyString(entry.actor)) errors.push('LedgerEntry.actor is required.');
  if (!isIsoTimestamp(entry.timestamp)) errors.push('LedgerEntry.timestamp must be an ISO-8601 timestamp.');
  return finish(errors);
}

/**
 * Validate a Gap entity.
 */
export function validateGap(gap) {
  const errors = [];
  if (!gap || typeof gap !== 'object') {
    return finish(['Gap must be an object.']);
  }
  if (!isNonEmptyString(gap.id)) errors.push('Gap.id is required.');
  if (!isNonEmptyString(gap.releaseId)) errors.push('Gap.releaseId is required.');
  if (!GAP_RULE_IDS.includes(gap.ruleId)) {
    errors.push(`Gap.ruleId must be one of: ${GAP_RULE_IDS.join(', ')}.`);
  }
  if (!GAP_SEVERITIES.includes(gap.severity)) {
    errors.push(`Gap.severity must be one of: ${GAP_SEVERITIES.join(', ')}.`);
  }
  if (!isStringArray(gap.evidenceIds)) errors.push('Gap.evidenceIds must be a string array.');
  if (!GAP_STATUSES.includes(gap.status)) {
    errors.push(`Gap.status must be one of: ${GAP_STATUSES.join(', ')}.`);
  }
  if (!isNonEmptyString(gap.rationale)) errors.push('Gap.rationale is required.');

  if (gap.status === 'acknowledged' && (!isNonEmptyString(gap.acknowledgeReason) || gap.acknowledgeReason.trim().length < 10)) {
    errors.push('Gap.acknowledgeReason must be at least 10 characters when status is acknowledged.');
  }
  if (gap.status === 'resolved') {
    if (!isNonEmptyString(gap.resolutionNote)) {
      errors.push('Gap.resolutionNote is required when status is resolved.');
    }
    if (!isNonEmptyString(gap.resolvedEvidenceId)) {
      errors.push('Gap.resolvedEvidenceId is required when status is resolved.');
    }
  }
  return finish(errors);
}

/**
 * Validate a LegalHold entity.
 */
export function validateLegalHold(hold) {
  const errors = [];
  if (!hold || typeof hold !== 'object') {
    return finish(['LegalHold must be an object.']);
  }
  if (!isNonEmptyString(hold.id)) errors.push('LegalHold.id is required.');
  if (!isNonEmptyString(hold.name)) errors.push('LegalHold.name is required.');
  if (!HOLD_STATUSES.includes(hold.status)) {
    errors.push(`LegalHold.status must be one of: ${HOLD_STATUSES.join(', ')}.`);
  }
  if (!isNonEmptyString(hold.reason) || hold.reason.trim().length < 10) {
    errors.push('LegalHold.reason must be at least 10 characters.');
  }
  if (!isNonEmptyString(hold.createdBy)) errors.push('LegalHold.createdBy is required.');
  if (!isIsoTimestamp(hold.createdAt)) errors.push('LegalHold.createdAt must be an ISO-8601 timestamp.');

  if (!hold.scope || typeof hold.scope !== 'object') {
    errors.push('LegalHold.scope is required.');
  } else {
    if (!HOLD_SCOPE_TYPES.includes(hold.scope.type)) {
      errors.push(`LegalHold.scope.type must be one of: ${HOLD_SCOPE_TYPES.join(', ')}.`);
    }
    if (hold.scope.type === 'release' && !isNonEmptyString(hold.scope.releaseId)) {
      errors.push('LegalHold.scope.releaseId is required when scope.type is release.');
    }
    if (hold.scope.type === 'jql' && !isNonEmptyString(hold.scope.jql)) {
      errors.push('LegalHold.scope.jql is required when scope.type is jql.');
    }
    if (hold.scope.type === 'label' && !isNonEmptyString(hold.scope.label)) {
      errors.push('LegalHold.scope.label is required when scope.type is label.');
    }
  }

  if (hold.status === 'released' && !isNonEmptyString(hold.releaseReason)) {
    errors.push('LegalHold.releaseReason is required when status is released.');
  }
  if (!isNonEmptyString(hold.limitationNotice)) {
    errors.push(`LegalHold.limitationNotice is required (use NOTICES.HOLD_LIMITATION).`);
  }
  return finish(errors);
}

/**
 * Validate a Bundle entity.
 */
export function validateBundle(bundle) {
  const errors = [];
  if (!bundle || typeof bundle !== 'object') {
    return finish(['Bundle must be an object.']);
  }
  if (!isNonEmptyString(bundle.id)) errors.push('Bundle.id is required.');
  if (!isNonEmptyString(bundle.releaseId)) errors.push('Bundle.releaseId is required.');
  if (!BUNDLE_STATUSES.includes(bundle.status)) {
    errors.push(`Bundle.status must be one of: ${BUNDLE_STATUSES.join(', ')}.`);
  }
  if (!isNonEmptyString(bundle.generatedBy)) errors.push('Bundle.generatedBy is required.');
  if (!isIsoTimestamp(bundle.generatedAt)) errors.push('Bundle.generatedAt must be an ISO-8601 timestamp.');
  if (bundle.status === 'completed' && !isNonEmptyString(bundle.manifestHash)) {
    errors.push('Bundle.manifestHash is required when status is completed.');
  }
  if (bundle.disclaimer !== NOTICES.READINESS_DISCLAIMER) {
    errors.push(`Bundle.disclaimer must equal '${NOTICES.READINESS_DISCLAIMER}'.`);
  }
  return finish(errors);
}

/**
 * Validate AppSettings.
 */
export function validateSettings(settings) {
  const errors = [];
  if (!settings || typeof settings !== 'object') {
    return finish(['Settings must be an object.']);
  }
  const sla = settings.slaThresholds;
  if (!sla || typeof sla !== 'object') {
    errors.push('Settings.slaThresholds is required.');
  } else {
    Object.entries(SLA_BOUNDS).forEach(([field, bounds]) => {
      const num = Number(sla[field]);
      if (!Number.isInteger(num) || num < bounds.min || num > bounds.max) {
        errors.push(`Settings.slaThresholds.${field} must be an integer between ${bounds.min} and ${bounds.max}.`);
      }
    });
  }
  return finish(errors);
}
