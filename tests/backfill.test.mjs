import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackfillHandler } from '../src/backfill/run.js';
import { buildReleaseQueries, linkedPages } from '../src/backfill/scope.js';
import { createRepository } from '../src/platform/repository.js';
import { createInMemoryDriver } from '../src/platform/storageDriver.js';
import { createJobRunner } from '../src/platform/asyncJobs.js';
import { extractJiraFacts } from '../src/collectors/facts.js';
import { requestJson } from '../src/collectors/request.js';

const release = { id: 'rel-1', product: 'Device', version: '1', status: 'in_review', scope: { fixVersions: ['1'], epics: [], labels: [] } };
const job = { jobId: 'job-1', jobType: 'backfill_release', releaseId: 'rel-1', requestedBy: 'admin', idempotencyKey: 'test-run' };
const collected = id => ({ b: { id, summary: `Issue ${id}`, remoteLinks: [] }, i: {
  id: `jira:${id}`, source: 'jira', sourceId: id, title: `Issue ${id}`, url: `/browse/APP-${id}`,
  category: 'Change and release history', metadata: {},
} });
async function setup() {
  const driver = createInMemoryDriver();
  const repository = createRepository(driver);
  await repository.saveRelease(release);
  await repository.saveSettings({ ...(await repository.getSettings()), scopeRules: { includeJiraProjects: ['APP'], includeConfluenceSpaces: [] } });
  return { driver, repository };
}
const noGaps = async () => ({ findings: 0 });

test('forced worker failure resumes from durable per-item checkpoint with no duplicate ledger entries', async () => {
  const { driver, repository } = await setup();
  let shouldFail = true;
  const reads = [];
  const source = { siteUrl: async () => 'https://example.atlassian.net', jiraPage: async () => ({
    refs: ['1', '2', '3'].map(id => ({ source: 'jira', id })), nextToken: null,
  }) };
  const collectors = { jira: async id => {
    reads.push(id);
    if (id === '2' && shouldFail) throw new Error('forced timeout');
    return collected(id);
  } };
  const first = createBackfillHandler({ repository, source, collectors, evaluateRelease: noGaps });
  await assert.rejects(first(job), /forced timeout/);
  assert.equal((await repository.getBackfillState(job.jobId)).processed, 1);
  shouldFail = false;
  // Reconstruct every service around the same durable store, simulating a new
  // invocation. Nothing from the failed handler's process memory is reused.
  const resumedRepo = createRepository(driver);
  const resumed = createBackfillHandler({ repository: resumedRepo, source, collectors, evaluateRelease: noGaps });
  const result = await resumed(job);
  assert.equal(result.done, true);
  assert.equal(result.summary.processed, 3);
  assert.deepEqual(reads, ['1', '2', '2', '3']);
  assert.equal((await resumedRepo.listLedgerEntries()).items.length, 3);
  assert.equal((await resumedRepo.verifyLedgerIntegrity()).verified, true);
  assert.deepEqual(await resumed(job), result);
});

test('short and empty search pages continue, duplicates and unchanged capture do not lose release membership', async () => {
  const { repository } = await setup();
  const tokens = [];
  const source = { siteUrl: async () => 'https://example.atlassian.net', jiraPage: async (_query, token) => {
    tokens.push(token);
    return token === null ? { refs: [], nextToken: 'page2' } : token === 'page2'
      ? { refs: [{ source: 'jira', id: '1' }], nextToken: 'page3' }
      : { refs: [{ source: 'jira', id: '1' }], nextToken: null };
  } };
  const handler = createBackfillHandler({ repository, source, collectors: { jira: async id => collected(id) },
    evaluateRelease: noGaps, batchSize: 2 });
  let result;
  do { result = await handler(job); } while (!result.done);
  assert.deepEqual(tokens, [null, 'page2', 'page3']);
  assert.equal(result.summary.processed, 1);
  assert.equal((await repository.listLedgerEntries()).items.length, 1);
  assert.deepEqual((await repository.getEvidenceById('jira:1')).releaseIds, ['rel-1']);
});

test('inaccessible items record incomplete coverage without declaring deletion', async () => {
  const { repository } = await setup();
  const handler = createBackfillHandler({ repository, source: { siteUrl: async () => 'https://example.atlassian.net',
    jiraPage: async () => ({ refs: [{ source: 'jira', id: '1' }], nextToken: null }) },
    collectors: { jira: async () => { throw Object.assign(new Error('Source HTTP 404'), { status: 404 }); } }, evaluateRelease: noGaps });
  const result = await handler(job);
  assert.equal(result.summary.status, 'incomplete');
  assert.equal(result.summary.inaccessible, 1);
  assert.equal(result.summary.warnings[0].evidenceId, 'jira:1');
  assert.equal(await repository.getLatestLedgerEntry('jira:1'), null);
});

test('subtasks and same-site remote-linked pages are collected; arbitrary issue links do not expand scope', async () => {
  const { repository } = await setup();
  const captured = collected('1');
  captured.b.remoteLinks = [{ url: 'https://example.atlassian.net/wiki/spaces/ENG/pages/7/Design' }];
  captured.i.metadata = { subtasks: [{ id: '2', key: 'APP-2' }], linkedIssueKeys: ['OUT-99'] };
  const seen = [];
  const handler = createBackfillHandler({ repository, source: { siteUrl: async () => 'https://example.atlassian.net',
    jiraPage: async () => ({ refs: [{ source: 'jira', id: '1' }], nextToken: null }) },
    collectors: {
      jira: async id => { seen.push(`jira:${id}`); return id === '1' ? captured : collected(id); },
      confluence: async id => { seen.push(`confluence:${id}`); return { b: { title: 'Architecture' }, i: {
        id: `confluence:${id}`, source: 'confluence', sourceId: id, title: 'Architecture', url: `/wiki/pages/${id}`, metadata: {},
      } }; },
    }, evaluateRelease: noGaps });
  await handler(job);
  assert.deepEqual(seen.sort(), ['confluence:7', 'jira:1', 'jira:2']);
  assert.deepEqual((await repository.getEvidenceById('jira:1')).metadata.linkedEvidenceIds, ['confluence:7']);
});

test('time budget yields a continuation instead of starting another source item', async () => {
  const { repository } = await setup();
  let time = 0;
  const handler = createBackfillHandler({ repository, source: { siteUrl: async () => 'https://example.atlassian.net',
    jiraPage: async () => ({ refs: ['1', '2'].map(id => ({ source: 'jira', id })), nextToken: null }) },
    collectors: { jira: async id => { time += 10000; return collected(id); } }, evaluateRelease: noGaps,
    clock: () => time, budgetMs: 12000 });
  const first = await handler(job);
  assert.equal(first.done, false); assert.equal(first.summary.processed, 1);
  assert.equal((await repository.getBackfillState(job.jobId)).pending[0].id, '2');
});

test('job runner resumes saved cursor on stale delivery and survives continuation enqueue failure', async () => {
  const driver = createInMemoryDriver();
  const cursors = [];
  let failPush = true;
  const runner = createJobRunner({ driver, handlers: { backfill_release: async payload => {
    cursors.push(payload.cursor);
    return payload.cursor ? { done: true } : { done: false, nextCursor: 'next' };
  } }, enqueueNextChunk: async () => { if (failPush) throw new Error('queue unavailable'); } });
  await assert.rejects(runner.enqueue(job), /queue unavailable/);
  failPush = false;
  await runner.enqueue(job);
  failPush = true;
  await assert.rejects(runner.processEvent(job), /queue unavailable/);
  assert.equal((await runner.getJobStatus(job.jobId)).cursor, 'next');
  failPush = false;
  assert.equal((await runner.processEvent(job)).status, 'completed');
  await runner.processEvent(job);
  assert.deepEqual(cursors, [null, 'next']);
});

test('query builder rejects empty/broad scope and quotes selector content', () => {
  const settings = { scopeRules: { includeJiraProjects: ['APP'] } };
  assert.throws(() => buildReleaseQueries({ scope: {} }, settings), /empty/);
  assert.throws(() => buildReleaseQueries(release), /allowed Jira/);
  const query = buildReleaseQueries({ ...release, scope: { labels: ['test" OR project = X'] } }, settings);
  assert.match(query.jira, /test\\" OR project = X/);
  assert.equal(linkedPages([{ url: 'https://evil.test/wiki/pages/7/x' }, { url: 'https://example.atlassian.net/wiki/pages/viewpage.action?pageId=8' }], 'https://example.atlassian.net')[0], '8');
});

test('JSM incident links require directional fix semantics; custom risk fields remain explicit', () => {
  const facts = extractJiraFacts({ key: 'SUP-1', fields: { issuetype: { name: 'Incident' },
    customfield_101: { accountId: 'legal' }, customfield_102: 'Documented acceptance',
    issuelinks: [{ type: { inward: 'is fixed by' }, inwardIssue: { key: 'APP-1' } },
      { type: { outward: 'relates to' }, outwardIssue: { key: 'APP-2' } }] } },
  { m2: { customFields: { riskApprover: 'customfield_101', riskRationale: 'customfield_102' } } });
  assert.deepEqual(facts.fixIssueKeys, ['APP-1']);
  assert.deepEqual(facts.linkedIssueKeys, ['APP-1', 'APP-2']);
  assert.equal(facts.riskAcceptance.approver, 'legal');
});

test('REST retries honor Retry-After without exceeding the checkpoint budget', async () => {
  const delays = []; let calls = 0;
  const request = async () => ++calls === 1 ? { ok: false, status: 429, headers: { get: () => '2' } }
    : { ok: true, json: async () => ({ ok: true }) };
  assert.deepEqual(await requestJson(request, { clock: () => 0, deadline: 10000, sleep: async delay => delays.push(delay) }), { ok: true });
  assert.deepEqual(delays, [2000]);
  calls = 0;
  await assert.rejects(requestJson(request, { clock: () => 0, deadline: 1000 }), /429/);
});

test('large immutable snapshots round-trip through bounded storage parts', async () => {
  const { repository } = await setup();
  const body = { content: '🧪'.repeat(100000) };
  const ref = await repository.putImmutableSnapshot('large', body);
  assert.deepEqual((await repository.getImmutableSnapshot(ref)).payload, body);
  await repository.putImmutableSnapshot('large', { content: 'replacement' });
  assert.deepEqual((await repository.getImmutableSnapshot(ref)).payload, body);
});

test('backfill processes 520 issues across reconstructed workers and opaque search tokens', async () => {
  const { driver, repository } = await setup();
  const source = { siteUrl: async () => 'https://example.atlassian.net', jiraPage: async (_query, token) => {
    const offset = Number(token ?? 0);
    return { refs: Array.from({ length: Math.min(20, 520 - offset) }, (_, index) => ({ source: 'jira', id: String(offset + index + 1) })),
      nextToken: offset + 20 < 520 ? String(offset + 20) : null };
  } };
  let chunks = 0;
  let result;
  do {
    result = await createBackfillHandler({ repository: createRepository(driver), source,
      collectors: { jira: async id => collected(id) }, evaluateRelease: noGaps })(job);
    assert.ok(++chunks < 100);
  } while (!result.done);
  assert.equal(result.summary.processed, 520);
  const integrity = await repository.verifyLedgerIntegrity();
  assert.equal(integrity.checkedItems, 520);
  assert.equal(integrity.verified, true);
});

test('Confluence label pages follow cursors and respect configured space checks', async () => {
  const { repository } = await setup();
  await repository.saveRelease({ ...release, scope: { ...release.scope, labels: ['release-1'] } });
  await repository.saveSettings({ ...await repository.getSettings(), scopeRules: {
    includeJiraProjects: ['APP'], includeConfluenceSpaces: ['ENG'],
  } });
  const cursors = [];
  const source = { siteUrl: async () => 'https://example.atlassian.net',
    jiraPage: async () => ({ refs: [], nextToken: null }),
    confluencePage: async (_query, token) => { cursors.push(token); return { refs: [{ source: 'confluence', id: token ? '8' : '7' }], nextToken: token ? null : 'next' }; },
    isPageInSpaces: async id => id === '7',
  };
  const result = await createBackfillHandler({ repository, source, collectors: { confluence: async id => ({
    b: { title: 'Architecture' }, i: { source: 'confluence', sourceId: id, id: `confluence:${id}`, title: 'Architecture', url: `/wiki/pages/${id}` },
  }) }, evaluateRelease: noGaps })(job);
  assert.deepEqual(cursors, [null, 'next']);
  assert.equal(result.summary.processed, 1);
  assert.equal(result.summary.inaccessible, 1);
});

test('scope cycles and item limits fail visibly with a resumable checkpoint', async () => {
  const { repository } = await setup();
  const source = { siteUrl: async () => 'https://example.atlassian.net',
    jiraPage: async () => ({ refs: [], nextToken: 'repeated' }) };
  await assert.rejects(createBackfillHandler({ repository, source, collectors: {}, evaluateRelease: noGaps })(job), /did not advance/);
  assert.equal((await repository.getBackfillState(job.jobId)).token, 'repeated');
  source.jiraPage = async () => ({ refs: [{ source: 'jira', id: '1' }, { source: 'jira', id: '2' }], nextToken: null });
  const secondJob = { ...job, jobId: 'bounded' };
  await assert.rejects(createBackfillHandler({ repository, source, collectors: { jira: async id => collected(id) }, evaluateRelease: noGaps,
    maxItems: 1 })(secondJob), /exceeds 1 items/);
  assert.equal((await repository.getBackfillState('bounded')).processed, 1);
});
