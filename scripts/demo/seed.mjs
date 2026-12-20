import { createInMemoryDriver } from '../../src/platform/storageDriver.js';
import { createRepository } from '../../src/platform/repository.js';
import { createCaptureRepository } from '../../src/repo.js';
import { cap } from '../../src/capture.js';
import { createGapService } from '../../src/gaps/service.js';
import { buildDataset, CLOCK } from './dataset.mjs';

/** Use the real capture/repository/rule path, without touching installed Forge data. */
export async function seedDemo(repository = createRepository(createInMemoryDriver())) {
  const dataset = buildDataset();
  const adapter = createCaptureRepository(repository);
  for (const release of dataset.releases) await repository.saveRelease(release);
  for (const record of [...dataset.pages, ...dataset.issues]) {
    const id = `${record.source}:${record.sourceId}`;
    const i = { id, source: record.source, sourceId: record.sourceId, title: record.title,
      url: record.source === 'jira' ? `/browse/${record.key}` : `/wiki/pages/${record.sourceId}`,
      releaseIds: [record.releaseId], classification: record.source === 'confluence' && record.labels.includes('architecture') ? 'confidential' : 'none',
      isSample: true, metadata: record.metadata };
    const b = { summary: record.title, title: record.title, type: record.type, labels: record.labels,
      description: record.description, comments: record.comment ? [record.comment] : [],
      statusCategory: record.metadata.statusCategory, resolution: record.metadata.resolution,
      updated: record.metadata.sourceUpdatedAt };
    if (id === 'jira:1003') {
      // Retain both versions through the same append-only capture path as events.
      const previous = { i: { ...i, metadata: { ...i.metadata, sourceUpdatedAt: '2026-11-20T10:00:00.000Z' } },
        b: { ...b, description: `${b.description} Original threshold: 12 percent.`, updated: '2026-11-20T10:00:00.000Z' } };
      if (!await repository.getEvidenceById(id)) await cap(adapter, async () => previous, record.source, record.sourceId, 'fictional-demo', '2026-11-20T10:00:00.000Z');
    }
    await cap(adapter, async () => ({ i, b }), record.source, record.sourceId, 'fictional-demo', CLOCK);
  }
  const settings = await repository.getSettings();
  const summaries = {}; const gaps = [];
  for (const release of dataset.releases) {
    summaries[release.id] = await createGapService(repository)(release, settings, { status: 'complete', mode: 'synthetic-local' }, CLOCK);
    gaps.push(...await repository.listGapsByRelease(release.id));
  }
  const evidence = []; let cursor = null;
  do {
    const page = await repository.listEvidence({ cursor, limit: 100 }); evidence.push(...page.items); cursor = page.nextCursor;
  } while (cursor);
  const actual = gaps.map(g => `${g.ruleId}:${g.evidenceIds.join(',')}`).sort();
  const expected = dataset.expected.map(g => `${g.ruleId}:${g.evidenceId}`).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`Unexpected demo findings: ${JSON.stringify(actual)}`);
  return { dataset, evidence, gaps, summaries, integrity: await repository.verifyLedgerIntegrity(), repository };
}
