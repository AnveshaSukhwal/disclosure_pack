import { createHash } from 'node:crypto';
import { GAP_RULES, NOTICES } from '../../contracts/constants.js';
import { CATEGORY_LABELS as CATEGORY } from '../evidence/categorize.js';

const date = value => typeof value === 'string' && value.trim() ? Date.parse(value) : NaN;
const text = value => typeof value === 'string' && value.trim().length > 0;
const normalized = value => String(value ?? '').trim().toLowerCase().replace(/[‘’]/g, "'");
const facts = item => item.metadata ?? {};
const includes = (values, value) => Array.isArray(values) && values.includes(value);
const alive = item => !item.deletedInSource;
const done = item => normalized(facts(item).statusCategory) === 'done';
const identity = item => [item.id, item.sourceId, facts(item).issueKey].filter(Boolean);
const references = item => [...(facts(item).linkedEvidenceIds ?? []), ...(facts(item).linkedIssueKeys ?? [])];
const linked = (left, right) => references(left).some(value => identity(right).includes(value)) ||
  references(right).some(value => identity(left).includes(value));
const deferred = item => (facts(item).labels ?? []).some(label => ['wont-fix', 'deferred'].includes(normalized(label))) ||
  ['deferred', "won't fix", 'wontfix', 'unresolved'].includes(normalized(facts(item).resolution));
const fixed = item => done(item) && !deferred(item) && ['fixed', 'done'].includes(normalized(facts(item).resolution));

export const SEVERITY_SCORE = Object.freeze({ high: 3, medium: 2, low: 1 });

/**
 * Pure G1–G8 evaluation. Pass evaluatedAt explicitly so replay and tests use
 * the same clock. Only captured, release-associated evidence can close a gap;
 * arbitrary URLs, missing records, or protected classification cannot do so.
 * Structured facts live in EvidenceItem.metadata; see the rule reference.
 */
export function evaluateGaps({ release, evidence = [], ledger = [], holds = [], settings = {}, evaluatedAt }) {
  if (!release?.id || !Number.isFinite(date(evaluatedAt))) throw new Error('Release and a valid evaluatedAt timestamp are required.');
  const now = date(evaluatedAt);
  const scoped = evidence.filter(item => includes(item.releaseIds, release.id));
  const current = scoped.filter(alive);
  const gaps = [];
  const add = (ruleId, subject, items, rationale) => {
    if (settings.ruleToggles?.[ruleId] === false) return;
    const rule = GAP_RULES[ruleId];
    const evidenceIds = [...new Set(items.map(item => item.id))].sort();
    const suffix = createHash('sha256').update(JSON.stringify([release.id, ruleId, subject])).digest('hex').slice(0, 24);
    gaps.push({
      id: `gap-${ruleId}-${suffix}`, releaseId: release.id, ruleId,
      severity: rule.defaultSeverity, title: rule.summary, evidenceIds, status: 'open',
      rationale: `${rationale} This finding describes the evidence checked, not a legal determination.`,
      relatedIssueKey: items.find(item => item.source === 'jira')?.metadata?.issueKey ?? null,
      relatedIssueUrl: items.find(item => item.source === 'jira')?.url ?? null,
      acknowledgeReason: '', resolutionNote: '', resolvedEvidenceId: null,
      detectedAt: evaluatedAt, updatedAt: evaluatedAt,
    });
  };
  const acceptance = item => text(facts(item).riskAcceptance?.approver) && text(facts(item).riskAcceptance?.rationale);
  const shipped = date(release.shippedAt);
  if (Number.isFinite(shipped) && shipped <= now) {
    for (const item of current) {
      const isDefect = normalized(facts(item).issueType) === 'bug' || item.category === CATEGORY.known_defects;
      const existed = !Number.isFinite(date(facts(item).sourceCreatedAt)) || date(facts(item).sourceCreatedAt) <= shipped;
      const fixedBeforeShip = fixed(item) && date(facts(item).resolvedAt) <= shipped;
      if (isDefect && existed && !fixedBeforeShip && !acceptance(item) &&
          !current.some(other => other.category === CATEGORY.risk_decisions && linked(item, other) && acceptance(other))) {
        add('G1', item.id, [item], 'Evidence of a fix before shipment or documented risk acceptance with an approver and rationale was not found for this defect.');
      }
    }
  }
  for (const item of current) {
    if (item.source === 'jira' && done(item) && item.category !== CATEGORY.testing_verification &&
        !current.some(other => other.id !== item.id && linked(item, other) &&
          (other.category === CATEGORY.testing_verification || facts(other).buildEvidence === true))) {
      add('G2', item.id, [item], 'Completed work has no linked test or captured build evidence in this release.');
    }
    if (item.category === CATEGORY.security_vulns) {
      const configuredDays = Number(settings.m2?.vulnerabilitySlaDays ?? 30);
      if (!Number.isFinite(configuredDays) || configuredDays <= 0) throw new Error('vulnerabilitySlaDays must be positive.');
      const detected = date(facts(item).detectedAt ?? facts(item).sourceCreatedAt);
      const resolved = fixed(item) ? date(facts(item).resolvedAt) : NaN;
      const planned = date(facts(item).fixDueAt);
      const deadline = detected + configuredDays * 86400000;
      if (!Number.isFinite(detected) || (!Number.isFinite(resolved) && !Number.isFinite(planned))) {
        add('G3', item.id, [item], 'A usable detection date or fix timeline was not found for this vulnerability in the captured records.');
      } else if ((Number.isFinite(resolved) && resolved > deadline) ||
                 (!Number.isFinite(resolved) && (now > deadline || planned > deadline))) {
        add('G3', item.id, [item], `The vulnerability was fixed late or remains outside the configured ${configuredDays}-day SLA.`);
      }
    }
  }
  for (const epicKey of release.scope?.epics ?? []) {
    const epic = current.find(item => facts(item).issueKey === epicKey);
    const design = current.some(item => item.category === CATEGORY.design_architecture &&
      (includes(facts(item).linkedIssueKeys, epicKey) || (epic && linked(epic, item))));
    if (!design) add('G4', epicKey, epic ? [epic] : [], `No captured design or architecture document is linked to release epic ${epicKey}.`);
  }
  const freeze = date(release.frozenAt);
  for (const item of scoped) {
    const sourceUpdated = date(facts(item).sourceUpdatedAt);
    const sourceCreated = date(facts(item).sourceCreatedAt);
    const changedAfterFreeze = Number.isFinite(sourceUpdated)
      ? sourceUpdated > freeze && (!Number.isFinite(sourceCreated) || sourceUpdated > sourceCreated)
      : ledger.some(entry => entry.evidenceId === item.id && entry.event === 'changed' && date(entry.timestamp) > freeze);
    if (Number.isFinite(freeze) && changedAfterFreeze) {
      add('G5', item.id, [item], 'A source edit was observed after the release freeze; review the preserved versions. This alone does not establish tampering.');
    }
    const sourceAdjacent = facts(item).sourceAdjacent === true || includes(facts(item).labels, 'source-adjacent');
    if (alive(item) && (item.category === CATEGORY.design_architecture || sourceAdjacent) &&
        (!item.classification || item.classification === 'none')) {
      add('G6', item.id, [item], 'Design or source-adjacent evidence has no confidentiality classification; counsel review was not recorded.');
    }
    const activeHolds = holds.filter(hold => hold.status === 'active' &&
      (includes(item.holdIds, hold.id) ||
       (hold.scope?.type === 'release' && hold.scope.releaseId === release.id) ||
       (hold.scope?.type === 'label' && includes(facts(item).labels, hold.scope.label))));
    const exposed = activeHolds.some(hold => {
      const createdAt = date(hold.createdAt);
      return (item.deletedInSource && (!Number.isFinite(createdAt) || date(item.updatedAt) >= createdAt)) ||
        ledger.some(entry => entry.evidenceId === item.id && entry.event === 'deleted' && date(entry.timestamp) >= createdAt) ||
        (Number.isFinite(date(facts(item).retentionExpiresAt)) && date(facts(item).retentionExpiresAt) <= now) ||
        facts(item).retentionExposure === true || !item.snapshotRef;
    });
    if (exposed) add('G7', item.id, [item], 'Evidence is deleted, lacks a preserved snapshot, or faces retention exposure under an active hold. Forge cannot block source deletion.');
    if (alive(item) && item.category === CATEGORY.field_incidents &&
        !current.some(other => other.id !== item.id && fixed(other) &&
          includes(facts(item).fixIssueKeys, facts(other).issueKey))) {
      add('G8', item.id, [item], 'The field incident has no explicit fix relationship to a captured, completed fix in this release.');
    }
  }
  return gaps.sort((a, b) => a.ruleId.localeCompare(b.ruleId) || a.id.localeCompare(b.id));
}

/** Severity weights are readiness triage scores, never a legal risk estimate. */
export function scoreGaps(gaps) {
  const counts = { high: 0, medium: 0, low: 0 };
  for (const gap of gaps) if (gap.status !== 'resolved') counts[gap.severity]++;
  return { counts, score: Object.entries(counts).reduce((sum, [severity, count]) => sum + SEVERITY_SCORE[severity] * count, 0),
    disclaimer: NOTICES.READINESS_DISCLAIMER };
}
