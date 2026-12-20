import { canon, sha } from './evidence/canonical.js';

/**
 * Capture through M1's repository adapter. M1 owns the persisted ledger format
 * and computes its chain links; the Day 2 ledger prototype is only a test spike.
 * A null collector result means an explicit deletion event, never an HTTP 404.
 * HTTP failures must throw so a permissions change cannot become a deletion.
 */
export async function cap(repository, collect, source, sourceId, actor, timestamp) {
  const evidenceId = `${source}:${sourceId}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    const previous = await repository.last(evidenceId);
    const captured = await collect(sourceId);
    if (!captured) {
      if (!previous) return 'gone';
      if (previous.event === 'deleted') {
        // Repair a retry that stopped after the ledger append but before the
        // evidence deletion flag was persisted.
        await repository.markDeleted?.(evidenceId, previous.timestamp ?? timestamp);
        return 'gone';
      }
      const appended = await repository.add({
        evidenceId, event: 'deleted', contentHash: previous.contentHash,
        actor, timestamp,
      }, previous.seq);
      if (appended) return 'deleted';
      continue;
    }

    const contentHash = sha(canon(captured.b));
    if (previous && previous.event !== 'deleted' && previous.contentHash === contentHash) {
      // A second release may reference an unchanged item. Refresh associations
      // and categorization without appending a duplicate content-change event.
      await repository.put({ ...captured.i, contentHash, capturedAt: timestamp }, captured.b);
      return 'same';
    }
    await repository.put({ ...captured.i, contentHash, capturedAt: timestamp }, captured.b);
    const event = previous ? 'changed' : 'captured';
    if (await repository.add({ evidenceId, event, contentHash, actor, timestamp }, previous?.seq ?? 0)) {
      return previous ? 'changed' : 'new';
    }
  }
  throw new Error(`Capture append conflict: ${evidenceId}`);
}
