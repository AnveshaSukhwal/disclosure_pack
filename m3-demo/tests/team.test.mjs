import test from 'node:test';
import assert from 'node:assert/strict';
import { compareSnapshots, createFixtureControls, publicEvidence } from '../../src/m3.js';
import { evidenceItems, holds, gaps } from '../../src/fixtures.js';

test('team release snapshot survives edits and protected data stays out of artifacts', () => {
  const data = structuredClone({ evidenceItems, holds, gaps });
  const controls = createFixtureControls(data);
  const actor = 'fixture-operator';
  const hold = controls.createHold({ name: 'Test', scope: { type: 'release', releaseId: 'rel-2.4' },
    actor, reason: 'Release review' });
  data.holds.push({ ...hold, release: '2.4', status: 'Active' });
  const item = data.evidenceItems.find(record => record.id === 'MED-142');
  const title = item.title;
  controls.classifyEvidence({ actor, evidenceId: item.id, classification: 'trade_secret' });
  assert.equal(publicEvidence(item).title, 'Protected, pending counsel');
  item.title = 'Edited source';
  const event = { source: 'jira', sourceId: item.id, actor };
  assert.equal(controls.handleSourceDeletion(event).length, 1);
  assert.equal(controls.handleSourceDeletion(event).length, 0);
  const bundle = controls.generate('2.4', actor, hold.id);
  assert.ok(!JSON.stringify(bundle.artifacts).includes(title));
  assert.match(bundle.artifacts.csv, /MED-142/);
  assert.equal(controls.verifyBundleIntegrity(bundle.id).verified, true);
  const entries = JSON.parse(bundle.artifacts.manifest).entries;
  const results = compareSnapshots(entries, [{ id: item.id }, { id: 'unexpected' }]);
  for (const detail of ['Missing snapshot', 'Changed snapshot', 'Extra snapshot']) {
    assert.ok(results.some(row => row.detail === detail));
  }
  controls.releaseHold({ holdId: hold.id, actor, releaseReason: 'Completed' });
  assert.equal(controls.verifyBundleIntegrity(bundle.id).verified, true);
});
