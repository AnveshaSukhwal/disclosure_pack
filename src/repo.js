import { createEvidenceItem } from '../contracts/entities.js';
import { normalizeCategory } from '../contracts/adapters.js';
import { createM2CollectorAdapter } from './platform/repository.js';

/**
 * Bridge Day 2 collector output into M1's canonical entities without changing
 * /contracts. Source refreshes must preserve counsel-owned classifications,
 * holds, release membership, and the first-capture date.
 */
export function createCaptureRepository(repository) {
  const adapter = createM2CollectorAdapter(repository);
  return {
    last: adapter.last,
    async put(draft, body) {
      const existing = await repository.getEvidenceById(draft.id);
      const item = createEvidenceItem({
        ...draft,
        category: normalizeCategory(draft.category),
        capturedAt: existing?.capturedAt ?? draft.capturedAt,
        updatedAt: draft.capturedAt,
        classification: existing?.classification ?? draft.classification,
        classificationHistory: existing?.classificationHistory ?? [],
        holdIds: existing?.holdIds ?? draft.holdIds,
        releaseIds: existing?.releaseIds ?? draft.releaseIds,
        metadata: { ...existing?.metadata, ...draft.metadata },
        deletedInSource: false,
      });
      await adapter.put(item, body);
    },
    async add(entry, expectedSeq) {
      const appended = await adapter.add(entry, expectedSeq);
      if (appended && entry.event === 'deleted') {
        const existing = await repository.getEvidenceById(entry.evidenceId);
        if (existing) {
          await repository.upsertEvidence({ ...existing, deletedInSource: true, updatedAt: entry.timestamp });
        }
      }
      return appended;
    },
  };
}
