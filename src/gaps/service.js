import { evaluateGaps, scoreGaps } from './evaluate.js';

/** Persist deterministic findings without overwriting counsel acknowledgements. */
export function createGapService(repository) {
  return async function evaluateRelease(release, settings, coverage, evaluatedAt, capturedEvidence = []) {
    let evidence = [];
    let cursor = null;
    do {
      const page = await repository.listEvidence({ releaseId: release.id, cursor, limit: 100 });
      evidence.push(...page.items);
      cursor = page.nextCursor;
      if (evidence.length > 5000) throw new Error('Gap evaluation exceeds the release evidence limit.');
    } while (cursor);
    evidence = [...new Map([...evidence, ...capturedEvidence].map(item => [item.id, item])).values()];
    const ledger = [];
    // Normal captures have source timestamps. Older records may only have the
    // ledger, so load that fallback explicitly rather than silently skipping G5.
    for (const item of evidence.filter(record => !record.metadata?.sourceUpdatedAt)) {
      let ledgerCursor = null;
      do {
        const page = await repository.listLedgerEntries({ evidenceId: item.id, cursor: ledgerCursor, limit: 100 });
        ledger.push(...page.items);
        ledgerCursor = page.nextCursor;
        if (ledger.length > 50000) throw new Error('Ledger fallback exceeds the evaluation budget; source timestamp migration is required.');
      } while (ledgerCursor);
    }
    const holds = await repository.listHolds();
    const found = evaluateGaps({ release, evidence, ledger, holds, settings, evaluatedAt });
    const existing = await repository.listGapsByRelease(release.id);
    const byId = new Map(existing.map(gap => [gap.id, gap]));
    const persisted = [];
    for (const gap of found) {
      const prior = byId.get(gap.id);
      // A recurring resolved finding is reopened; acknowledged findings retain
      // their reason and first detection timestamp for counsel's review.
      const updated = { ...gap, detectedAt: prior?.detectedAt ?? gap.detectedAt,
        status: prior?.status === 'acknowledged' ? 'acknowledged' : 'open',
        acknowledgeReason: prior?.acknowledgeReason ?? '' };
      await repository.upsertGap(updated);
      persisted.push(updated);
    }
    // Absence in a partial scan does not prove resolution. Preserve findings
    // for review instead of auto-resolving, which requires a human evidence link.
    const stale = existing.filter(gap => !found.some(current => current.id === gap.id) && gap.status !== 'resolved');
    const summary = { ...scoreGaps([...persisted, ...stale]), findings: found.length, reviewRequired: stale.map(gap => gap.id),
      coverage, evaluatedAt, noEvidence: evidence.length === 0 };
    await repository.saveGapEvaluation(release.id, summary);
    return summary;
  };
}
