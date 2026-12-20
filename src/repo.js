import { createEvidenceItem } from '../contracts/entities.js';
import { normalizeCategory } from '../contracts/adapters.js';
import { createM2CollectorAdapter } from './platform/repository.js';
import { categorizeCapture } from './evidence/categorize.js';

/**
 * Bridge Day 2 collector output into M1's canonical entities without changing
 * /contracts. Source refreshes must preserve counsel-owned classifications,
 * holds, release membership, and the first-capture date.
 */
export function createCaptureRepository(repository, settings = null) {
  const adapter = createM2CollectorAdapter(repository);
  const markDeleted = async (evidenceId, timestamp) => {
    const existing = await repository.getEvidenceById(evidenceId);
    if (existing && !existing.deletedInSource) {
      await repository.upsertEvidence({ ...existing, deletedInSource: true, updatedAt: timestamp });
    }
  };
  return {
    last: adapter.last,
    markDeleted,
    async put(draft, body) {
      draft = categorizeCapture({ i: draft, b: body }, settings ?? await repository.getSettings()).i;
      const existing = await repository.getEvidenceById(draft.id);
      const item = createEvidenceItem({
        ...draft,
        category: normalizeCategory(draft.category),
        capturedAt: existing?.capturedAt ?? draft.capturedAt,
        updatedAt: draft.capturedAt,
        classification: existing?.classification ?? draft.classification,
        classificationHistory: existing?.classificationHistory ?? [],
        holdIds: existing?.holdIds ?? draft.holdIds,
        releaseIds: [...new Set([...(existing?.releaseIds ?? []), ...(draft.releaseIds ?? [])])],
        metadata: { ...existing?.metadata, ...draft.metadata },
        deletedInSource: false,
      });
      await adapter.put(item, body);
    },
    async add(entry, expectedSeq) {
      const appended = await adapter.add(entry, expectedSeq);
      if (appended && entry.event === 'deleted') {
        await markDeleted(entry.evidenceId, entry.timestamp);
      }
      return appended;
    },
  };
}
