import test from 'node:test';
import assert from 'node:assert/strict';
import { createRepository } from '../src/platform/repository.js';
import { createInMemoryDriver } from '../src/platform/storageDriver.js';
import { createCaptureRepository } from '../src/repo.js';
import { createCaptureTriggers } from '../src/triggers.js';
import { cap } from '../src/capture.js';
import { canon, sha } from '../src/evidence/canonical.js';

const timestamp = '2026-12-18T10:00:00Z';
const snapshot = (title = 'Initial evidence') => ({
  b: { title, nested: { b: 2, a: 1 } },
  i: { id: 'jira:123', source: 'jira', sourceId: '123',
    category: 'Change and release history', title, url: '/browse/TEST-1',
    classification: 'none', holdIds: [], releaseIds: [] },
});

test('M2 capture interoperates with M1 ledger and preserves counsel metadata', async () => {
  const repo = createRepository(createInMemoryDriver());
  const adapter = createCaptureRepository(repo);
  const capture = value => cap(adapter, async () => value, 'jira', '123', 'user', timestamp);
  assert.equal(await capture(snapshot()), 'new');
  const original = await repo.getEvidenceById('jira:123');
  assert.equal(original.contentHash, sha(canon(snapshot().b)));
  const originalSnapshot = await repo.getImmutableSnapshot(original.snapshotRef);
  await repo.upsertEvidence({ ...original, classification: 'trade_secret',
    holdIds: ['hold-1'], releaseIds: ['release-1'] });
  assert.equal(await capture(snapshot()), 'same');
  assert.equal(await capture(snapshot('Edited evidence')), 'changed');
  const updated = await repo.getEvidenceById('jira:123');
  assert.equal(updated.classification, 'trade_secret');
  assert.deepEqual(updated.holdIds, ['hold-1']);
  assert.deepEqual(updated.releaseIds, ['release-1']);
  assert.deepEqual(await repo.getImmutableSnapshot(original.snapshotRef), originalSnapshot);
  assert.equal(await capture(null), 'deleted');
  assert.equal(await capture(null), 'gone');
  assert.equal((await repo.getEvidenceById('jira:123')).deletedInSource, true);
  assert.equal(await capture(snapshot('Edited evidence')), 'changed');
  assert.equal((await repo.getEvidenceById('jira:123')).deletedInSource, false);
  const entries = (await repo.listLedgerEntries({ evidenceId: 'jira:123' })).items;
  assert.deepEqual(entries.map(entry => entry.event), ['captured', 'changed', 'deleted', 'changed']);
  assert.equal((await repo.verifyLedgerIntegrity('jira:123')).verified, true);
});

test('capture retries sequence conflicts and fails after the retry budget', async () => {
  let appends = 0;
  const adapter = { last: async () => null, put: async () => {}, add: async () => ++appends === 2 };
  assert.equal(await cap(adapter, async () => snapshot(), 'jira', '123', 'user', timestamp), 'new');
  assert.equal(appends, 2);
  appends = 0;
  adapter.add = async () => { appends++; return false; };
  await assert.rejects(cap(adapter, async () => snapshot(), 'jira', '123', 'user', timestamp), /append conflict/);
  assert.equal(appends, 3);
});

test('trigger wiring captures real collector output and calls M3 on explicit deletion', async () => {
  const repo = createRepository(createInMemoryDriver());
  const deletions = [];
  let reads = 0;
  const { onJira, onConf } = createCaptureTriggers({ repository: repo,
    jiraCollector: async () => { reads++; return snapshot(); },
    confluenceCollector: async () => { throw new Error('Confluence HTTP 404'); },
    controls: { handleSourceDeletion: event => deletions.push(event) },
  });
  const event = { eventType: 'avi:jira:updated:issue', issue: { id: 123, key: 'TEST-1' }, atlassianId: 'user' };
  assert.equal((await onJira(event)).status, 'captured');
  assert.equal((await onJira(event)).status, 'same');
  assert.equal((await onJira({ ...event, eventType: 'avi:jira:deleted:issue' })).status, 'deleted');
  assert.equal(reads, 2);
  assert.deepEqual(deletions, [{ source: 'jira', sourceId: 'TEST-1', actor: 'user' }]);
  await assert.rejects(onConf({ eventType: 'avi:confluence:updated:page', content: { id: '77' } }), /404/);
  assert.equal(await repo.getLatestLedgerEntry('confluence:77'), null);
  assert.equal((await onJira({})).status, 'ignored');
  assert.deepEqual(await onConf({ selfGenerated: true, content: { id: '77' } }),
    { status: 'ignored', reason: 'self_generated' });
});
