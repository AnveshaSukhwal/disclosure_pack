import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateGaps, scoreGaps } from '../src/gaps/evaluate.js';
import { createGapService } from '../src/gaps/service.js';
import { CATEGORY_LABELS as CATEGORY, categorize } from '../src/evidence/categorize.js';
import { createEvidenceItem, createLegalHold } from '../contracts/entities.js';
import { validateGap } from '../contracts/validators.js';
import { createRepository } from '../src/platform/repository.js';
import { createInMemoryDriver } from '../src/platform/storageDriver.js';

const evaluatedAt = '2026-12-20T00:00:00Z';
const release = { id: 'rel-1', product: 'Device', version: '1', shippedAt: '2026-12-10T00:00:00Z',
  frozenAt: '2026-12-01T00:00:00Z', scope: { fixVersions: ['1'], labels: ['release-1'], epics: ['APP-1'] } };
function item(id = 'jira:2', metadata = {}, overrides = {}) {
  return createEvidenceItem({ id, source: 'jira', sourceId: id.split(':')[1], title: 'Evidence', url: '/browse/APP-2',
    category: CATEGORY.change_history, releaseIds: [release.id], snapshotRef: `snap:${id}`, capturedAt: evaluatedAt,
    metadata: { issueKey: 'APP-2', sourceCreatedAt: '2026-11-01T00:00:00Z', ...metadata }, ...overrides });
}
const hold = createLegalHold({ id: 'hold-1', name: 'Case', reason: 'Preserve release records', createdBy: 'legal',
  createdAt: '2026-12-01T00:00:00Z', scope: { type: 'release', releaseId: release.id } });
const only = ruleId => Object.fromEntries(
  Array.from({ length: 8 }, (_, i) => [`G${i + 1}`, `G${i + 1}` === ruleId]));
const evaluate = (ruleId, evidence, extra = {}) => evaluateGaps({ release, evaluatedAt, evidence,
  settings: { ruleToggles: only(ruleId) }, ...extra });

const scenarios = [
  ['G1', [item('jira:2', { issueType: 'Bug', resolution: "Won't Fix" })],
    [item('jira:2', { issueType: 'Bug', riskAcceptance: { approver: 'legal', rationale: 'Reviewed residual risk' } })]],
  ['G2', [item('jira:2', { statusCategory: 'done' })],
    [item('jira:2', { statusCategory: 'done', linkedIssueKeys: ['APP-3'] }),
      item('jira:3', { issueKey: 'APP-3' }, { category: CATEGORY.testing_verification })]],
  ['G3', [item('jira:2', {}, { category: CATEGORY.security_vulns })],
    [item('jira:2', { statusCategory: 'done', resolution: 'Fixed', resolvedAt: '2026-11-20T00:00:00Z' }, { category: CATEGORY.security_vulns })]],
  ['G4', [item('jira:1', { issueKey: 'APP-1' })],
    [item('jira:1', { issueKey: 'APP-1', linkedEvidenceIds: ['confluence:9'] }),
      item('confluence:9', {}, { source: 'confluence', category: CATEGORY.design_architecture })]],
  ['G5', [item('jira:2', { sourceUpdatedAt: '2026-12-02T00:00:00Z' })],
    [item('jira:2', { sourceUpdatedAt: '2026-12-01T00:00:00Z' })]],
  ['G6', [item('jira:2', {}, { category: CATEGORY.design_architecture })],
    [item('jira:2', {}, { category: CATEGORY.design_architecture, classification: 'trade_secret' })]],
  ['G7', [item('jira:2', {}, { deletedInSource: true, updatedAt: '2026-12-05T00:00:00Z' })],
    [item('jira:2', {}, { deletedInSource: false })]],
  ['G8', [item('jira:2', {}, { category: CATEGORY.field_incidents })],
    [item('jira:2', { fixIssueKeys: ['APP-3'] }, { category: CATEGORY.field_incidents }),
      item('jira:3', { issueKey: 'APP-3', statusCategory: 'done', resolution: 'Fixed' })]],
];
for (const [ruleId, failing, passing] of scenarios) {
  test(`${ruleId} reports the missing evidence with a canonical, stable finding`, () => {
    const input = structuredClone(failing);
    const gaps = evaluate(ruleId, input, { holds: [hold] });
    assert.equal(gaps.length, 1);
    assert.equal(gaps[0].ruleId, ruleId);
    assert.equal(validateGap(gaps[0]).valid, true);
    assert.match(gaps[0].rationale, /evidence checked/);
    assert.deepEqual(evaluate(ruleId, input, { holds: [hold] }), gaps);
    assert.deepEqual(input, failing);
  });
  test(`${ruleId} accepts sufficient evidence`, () => assert.equal(evaluate(ruleId, passing, { holds: [hold] }).length, 0));
}

test('G1 skips unshipped releases, fixed-before-ship defects, and defects created later', () => {
  assert.equal(evaluate('G1', scenarios[0][1], { release: { ...release, shippedAt: null } }).length, 0);
  assert.equal(evaluate('G1', [item('jira:2', { issueType: 'Bug', statusCategory: 'done', resolution: 'Fixed',
    resolvedAt: '2026-11-10T00:00:00Z' })]).length, 0);
  assert.equal(evaluate('G1', [item('jira:2', { issueType: 'Bug', sourceCreatedAt: '2026-12-11T00:00:00Z' })]).length, 0);
  assert.equal(evaluate('G1', [item('jira:2', { issueType: 'Bug', statusCategory: 'done', resolution: 'Done',
    resolvedAt: '2026-11-10T00:00:00Z', labels: ['WONT-FIX'] })]).length, 1);
});
test('G2 ignores unrelated, deleted, and out-of-release test records', () => {
  const work = item('jira:2', { statusCategory: 'done', linkedIssueKeys: ['APP-3'] });
  for (const overrides of [{ releaseIds: ['other'] }, { deletedInSource: true }, { metadata: { issueKey: 'APP-4' } }]) {
    assert.equal(evaluate('G2', [work, item('jira:3', { issueKey: 'APP-3' }, { category: CATEGORY.testing_verification, ...overrides })]).length, 1);
  }
});
test('G3 uses explicit SLA boundaries and flags late resolved vulnerabilities', () => {
  const vulnerability = item('jira:2', { statusCategory: 'done', resolution: 'Fixed', resolvedAt: '2026-12-01T00:00:00Z' }, { category: CATEGORY.security_vulns });
  assert.equal(evaluate('G3', [vulnerability]).length, 0);
  vulnerability.metadata.resolvedAt = '2026-12-01T00:00:01Z';
  assert.equal(evaluate('G3', [vulnerability]).length, 1);
});
test('G5 uses source time, not the time an old document was backfilled', () => {
  assert.equal(evaluate('G5', [item('jira:2', { sourceUpdatedAt: '2026-11-10T00:00:00Z' })], {
    ledger: [{ evidenceId: 'jira:2', event: 'changed', timestamp: evaluatedAt }],
  }).length, 0);
});
test('G7 ignores released holds and deletion before the hold, checks label and retention exposure', () => {
  assert.equal(evaluate('G7', scenarios[6][1], { holds: [{ ...hold, status: 'released' }] }).length, 0);
  assert.equal(evaluate('G7', [item('jira:2', {}, { deletedInSource: true, updatedAt: '2026-11-10T00:00:00Z' })], { holds: [hold] }).length, 0);
  assert.equal(evaluate('G7', [item('jira:2', { labels: ['held'], retentionExpiresAt: evaluatedAt })], {
    holds: [{ ...hold, scope: { type: 'label', label: 'held' } }],
  }).length, 1);
});
test('G8 requires an explicit fix relationship, not a generic issue link or unresolved target', () => {
  const incident = item('jira:2', { linkedIssueKeys: ['APP-3'] }, { category: CATEGORY.field_incidents });
  const fix = item('jira:3', { issueKey: 'APP-3', statusCategory: 'done', resolution: 'Fixed' });
  assert.equal(evaluate('G8', [incident, fix]).length, 1);
  incident.metadata.fixIssueKeys = ['APP-3']; fix.metadata.resolution = "Won't Fix";
  assert.equal(evaluate('G8', [incident, fix]).length, 1);
});
test('toggles, release isolation, severity scores, and explicit clock are deterministic', () => {
  assert.deepEqual(evaluate('G1', [item('jira:2', { issueType: 'Bug' }, { releaseIds: ['other'] })]), []);
  assert.equal(scoreGaps([{ severity: 'high', status: 'open' }, { severity: 'low', status: 'acknowledged' },
    { severity: 'medium', status: 'resolved' }]).score, 4);
  assert.throws(() => evaluateGaps({ release }), /evaluatedAt/);
});
test('all seven Day 1 category slugs map to canonical labels', () => {
  const cases = [
    ['confluence', { title: 'Architecture' }, 'design_architecture'],
    ['jira', { type: 'Risk' }, 'risk_decisions'],
    ['jira', { type: 'Task', summary: 'Verify release' }, 'testing_verification'],
    ['jira', { type: 'Bug', statusCategory: 'done', labels: ['wont-fix'] }, 'known_defects'],
    ['jira', { summary: 'CVE-2026-1234' }, 'security_vulns'],
    ['jira', { type: 'Incident' }, 'field_incidents'],
    ['jira', { type: 'Story' }, 'change_history'],
  ];
  for (const [source, body, slug] of cases) assert.equal(categorize(source, body).category, CATEGORY[slug]);
  assert.equal(categorize('confluence', { title: 'Release Notes CVE-2026-1234' }).category, CATEGORY.change_history);
  assert.equal(categorize('jira', { type: 'Bug', summary: 'CVE-2026-1234' }, {
    categoryMapping: { jiraIssueTypes: { Bug: CATEGORY.known_defects } },
  }).category, CATEGORY.security_vulns);
});
test('gap persistence retains acknowledgements and never resolves from incomplete coverage', async () => {
  const repo = createRepository(createInMemoryDriver());
  await repo.upsertEvidence(scenarios[0][1][0]);
  const service = createGapService(repo);
  const settings = { ruleToggles: only('G1') };
  await service(release, settings, { complete: true }, evaluatedAt);
  const [gap] = await repo.listGapsByRelease(release.id);
  await repo.upsertGap({ ...gap, status: 'acknowledged', acknowledgeReason: 'Counsel is reviewing this item.' });
  await service(release, settings, { complete: true }, evaluatedAt);
  assert.equal((await repo.listGapsByRelease(release.id))[0].status, 'acknowledged');
  await repo.upsertEvidence(scenarios[0][2][0]);
  const summary = await service(release, settings, { complete: false }, evaluatedAt);
  assert.deepEqual(summary.reviewRequired, [gap.id]);
  assert.equal((await repo.listGapsByRelease(release.id))[0].status, 'acknowledged');
});
