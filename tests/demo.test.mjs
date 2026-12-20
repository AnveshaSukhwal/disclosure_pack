import test from 'node:test';
import assert from 'node:assert/strict';
import { seedDemo } from '../scripts/demo/seed.mjs';
import { buildDataset } from '../scripts/demo/dataset.mjs';
import { evaluateGaps } from '../src/gaps/evaluate.js';
import { newSiteState, seedSite, resetSite, siteClient } from '../scripts/demo/site.mjs';

const config = { site: 'https://example.atlassian.net', projectKey: 'DEMO', spaceId: '100', taskTypeId: '1', bugTypeId: '2' };

test('Day 5 dataset has the required volume, exact planted findings and repeatable capture', async () => {
  const first = await seedDemo();
  assert.equal(first.dataset.issues.length, 70);
  assert.equal(first.dataset.pages.length, 10);
  assert.equal(first.dataset.releases.length, 2);
  assert.equal(first.evidence.filter(e => e.isSample).length, 80);
  assert.deepEqual(first.gaps.map(g => g.ruleId), ['G1', 'G3', 'G5']);
  assert.equal(first.integrity.verified, true);
  assert.equal(first.integrity.checkedEntries, 81);
  const second = await seedDemo(first.repository);
  assert.equal(second.integrity.checkedEntries, 81);
  assert.deepEqual(second.gaps, first.gaps);
  assert.deepEqual(second.evidence, first.evidence);
  const edited = first.evidence.find(e => e.id === 'jira:1003');
  const entries = await first.repository.listLedgerEntries({ evidenceId: edited.id });
  assert.deepEqual(entries.items.map(e => e.event), ['captured', 'changed']);
  assert.notEqual(entries.items[0].details.contentHash, entries.items[1].details.contentHash);
  for (const entry of entries.items) {
    assert.ok(await first.repository.getImmutableSnapshot(`snap:${edited.id}:${entry.details.contentHash}`));
  }
});

test('clean release and repaired planted gaps do not generate false positives', async () => {
  const result = await seedDemo();
  const evaluate = (release, evidence) => evaluateGaps({ release, evidence, evaluatedAt: result.dataset.evaluatedAt });
  assert.deepEqual(evaluate(result.dataset.releases[1], result.evidence), []);
  const evidence = structuredClone(result.evidence);
  evidence.find(e => e.id === 'jira:1001').metadata.riskAcceptance = { approver: 'fictional-reviewer', rationale: 'Synthetic bench review accepts residual reconnect delay.' };
  evidence.find(e => e.id === 'jira:1002').metadata.resolvedAt = '2026-10-20T10:00:00.000Z';
  evidence.find(e => e.id === 'jira:1003').metadata.sourceUpdatedAt = '2026-11-20T10:00:00.000Z';
  assert.deepEqual(evaluate(result.dataset.releases[0], evidence), []);
  // Removing one test link must still reveal G2. No broad rule suppression.
  evidence.find(e => e.id === 'jira:1010').metadata.linkedEvidenceIds = [];
  assert.deepEqual(evaluate(result.dataset.releases[0], evidence).map(g => g.ruleId), ['G2']);
});

test('site seed checkpoints all 80 creations and reruns without duplicate requests', async () => {
  const state = newSiteState(config, 'dp-demo-test'); const calls = []; let saved = 0;
  const request = async (method, path, body) => {
    calls.push({ method, path, body });
    return { id: String(calls.length), key: `DEMO-${calls.length}` };
  };
  await seedSite(state, request, async () => { saved++; });
  assert.equal(calls.filter(c => c.path === '/rest/api/3/issue').length, 70);
  assert.equal(calls.filter(c => c.path === '/wiki/api/v2/pages').length, 10);
  assert.equal(calls.filter(c => c.path.endsWith('/remotelink')).length, 70);
  assert.equal(calls.filter(c => c.path.endsWith('/label')).length, 10);
  assert.ok(saved > 160);
  assert.equal(state.releases.length, 2);
  assert.ok(state.releases.every(r => r.scope.jql.includes(state.runId) && !r.shippedAt && !r.frozenAt));
  for (const release of state.releases) {
    const label = release.scope.labels[0];
    assert.ok(label.startsWith(state.runId));
    assert.equal(calls.filter(c => c.path === '/rest/api/3/issue' && c.body.fields.labels.includes(label)).length, 35);
    assert.equal(calls.filter(c => c.path.endsWith('/label') && c.body.some(l => l.name === label)).length, 5);
  }
  const before = calls.length;
  await seedSite(state, request, async () => {});
  assert.equal(calls.length, before);
});

test('uncertain creation stops retries rather than duplicating site content', async () => {
  const state = newSiteState(config, 'dp-demo-test'); let calls = 0;
  const request = async () => { calls++; throw new Error('timeout after possible write'); };
  await assert.rejects(seedSite(state, request, async () => {}), /timeout/);
  assert.equal(state.pending.key, 'page:9001');
  await assert.rejects(seedSite(state, request, async () => {}), /Uncertain/);
  await assert.rejects(resetSite(state, request, async () => {}), /Uncertain/);
  assert.equal(calls, 1);
});

test('site reset checks ownership before deleting and does not cascade or purge', async () => {
  const state = newSiteState(config, 'dp-demo-test');
  state.resources = { 'issue:1001': { kind: 'issue', id: '40' },
    'page:9001': { kind: 'page', id: '50', title: '[dp-demo-test] Architecture' } };
  const calls = [];
  const request = async (method, path) => {
    calls.push({ method, path });
    if (path.includes('/direct-children')) return { results: [] };
    if (method === 'GET' && path.includes('/issue/')) return { fields: { project: { key: 'DEMO' }, labels: ['dp-demo-test'], subtasks: [] } };
    if (method === 'GET') return { spaceId: '100', title: '[dp-demo-test] Architecture', version: { number: 1 } };
    return null;
  };
  const foreign = structuredClone(state);
  await assert.rejects(resetSite(foreign, async (method, path) => {
    const value = await request(method, path);
    if (value?.fields) value.fields.labels = ['another-run'];
    return value;
  }, async () => {}), /ownership/);
  assert.equal(calls.filter(c => c.method === 'DELETE').length, 0);
  calls.length = 0;
  await resetSite(state, request, async () => {});
  assert.deepEqual(calls.map(c => c.method), ['GET', 'GET', 'GET', 'DELETE', 'DELETE']);
  assert.match(calls[3].path, /deleteSubtasks=false/);
  assert.equal(calls[4].path, '/wiki/api/v2/pages/50');
  assert.equal(state.reset, true);
  assert.deepEqual(state.resources, {});
});

test('site client refuses credential forwarding and reports HTTP failures without secrets', async () => {
  assert.throws(() => siteClient({ site: 'https://example.atlassian.net.evil.test', email: 'demo', token: 'secret' }), /HTTPS origin/);
  let options;
  const request = siteClient({ ...config, email: 'demo', token: 'secret', fetchImpl: async (_url, opts) => {
    options = opts; return { ok: false, status: 429 };
  } });
  await assert.rejects(request('POST', '/rest/api/3/issue', {}), /HTTP 429/);
  assert.equal(options.redirect, 'error');
  await assert.rejects(request('GET', '//evil.test/path'), /Unsupported/);
  assert.equal(buildDataset().issues[0].description.includes('FICTIONAL'), true);
});

test('reset refuses changed or parent pages and preserves uncertain deletion checkpoints', async () => {
  const initial = newSiteState(config, 'dp-demo-test');
  initial.resources = { 'page:9001': { kind: 'page', id: '50', title: '[dp-demo-test] Architecture' } };
  for (const variant of ['edited', 'children', 'hidden']) {
    const state = structuredClone(initial); let deletes = 0;
    await assert.rejects(resetSite(state, async (method, path) => {
      if (method === 'DELETE') { deletes++; return null; }
      if (variant === 'hidden') throw new Error('HTTP 404');
      if (path.includes('/direct-children')) return { results: [{ id: 'unowned-child' }] };
      return { spaceId: '100', title: '[dp-demo-test] Architecture', version: { number: variant === 'edited' ? 2 : 1 } };
    }, async () => {}));
    assert.equal(deletes, 0);
    assert.ok(state.resources['page:9001']);
  }
  const state = structuredClone(initial);
  await assert.rejects(resetSite(state, async (method, path) => {
    if (method === 'DELETE') throw new Error('timeout');
    if (path.includes('/direct-children')) return { results: [] };
    return { spaceId: '100', title: '[dp-demo-test] Architecture', version: { number: 1 } };
  }, async () => {}), /timeout/);
  assert.deepEqual(state.pending, { action: 'delete', key: 'page:9001', id: '50' });
  assert.equal(state.phase, 'resetting');
  await assert.rejects(seedSite(state, async () => assert.fail('Unexpected request'), async () => {}), /Uncertain/);
  state.pending = null;
  await assert.rejects(seedSite(state, async () => assert.fail('Unexpected request'), async () => {}), /interrupted reset/);
});
