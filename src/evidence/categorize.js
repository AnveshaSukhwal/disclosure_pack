import rules from './category-rules.json' with { type: 'json' };
import { EVIDENCE_CATEGORIES } from '../../contracts/constants.js';

// Explicitly translate the Day 1 taxonomy. Unknown slugs must never silently
// become change history, because that would hide design/security evidence.
export const CATEGORY_LABELS = Object.freeze(Object.fromEntries([
  'design_architecture', 'risk_decisions', 'testing_verification', 'known_defects',
  'security_vulns', 'field_incidents', 'change_history',
].map((slug, index) => [slug, EVIDENCE_CATEGORIES[index]])));

const normalize = value => String(value ?? '').trim().toLowerCase().replace(/[‘’]/g, "'");
const strings = values => (Array.isArray(values) ? values : []).map(value => normalize(value?.name ?? value));
const matchesValue = (choices, value) => !choices?.length || strings(choices).includes(normalize(value));

/** Deterministic first-match classifier over normalized collector bodies. */
export function categorize(source, body, settings = {}) {
  const mapping = source === 'jira' ? settings.categoryMapping?.jiraIssueTypes : settings.categoryMapping?.confluenceLabels;
  const mappingKeys = source === 'jira' ? [body.type] : body.labels ?? [];
  let configured = null;
  for (const key of mappingKeys) {
    const mapped = mapping?.[key];
    const category = CATEGORY_LABELS[mapped] ?? mapped;
    if (EVIDENCE_CATEGORIES.includes(category)) {
      configured = { category, categoryRuleId: `configured:${key}`, categoryRationale: 'Matched the configured category mapping.' };
      break;
    }
  }
  const labels = strings(body.labels);
  const ordered = [...rules].sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
  for (const rule of ordered) {
    if (!rule.enabled || (rule.source !== 'any' && rule.source !== source)) continue;
    const condition = rule.conditions;
    if (!matchesValue(condition.types, body.type) || !matchesValue(condition.resolutions, body.resolution) ||
        !matchesValue(condition.status_cats, body.statusCategory) || !matchesValue(condition.projects, body.project) ||
        !matchesValue(condition.spaces, body.spaceKey)) continue;
    if (condition.labels_any?.length && !strings(condition.labels_any).some(label => labels.includes(label))) continue;
    if (condition.labels_all?.length && !strings(condition.labels_all).every(label => labels.includes(label))) continue;
    if (condition.components?.length && !strings(condition.components).some(component => strings(body.components).includes(component))) continue;
    // Only checked-in expressions execute here; source text cannot supply regexes.
    if (condition.title_re && !new RegExp(condition.title_re, 'i').test(normalize(body.summary ?? body.title).slice(0, 2000))) continue;
    // Broad type mappings only refine the fallback; they must not hide a CVE
    // or explicit risk/incident/test marker recognized by the Day 1 rules.
    if (rule.id === 'R-FALLBACK' && configured) return configured;
    return { category: CATEGORY_LABELS[rule.category], categoryRuleId: rule.id, categoryRationale: rule.rationale };
  }
  return { category: CATEGORY_LABELS.change_history, categoryRuleId: 'R-FALLBACK', categoryRationale: 'No specific evidence category matched.' };
}

export function categorizeCapture(capture, settings = {}) {
  if (!capture) return capture;
  const result = categorize(capture.i.source, capture.b, settings);
  return { ...capture, i: { ...capture.i, category: result.category,
    metadata: { ...capture.i.metadata, ...result } } };
}
