import { cap } from '../capture.js';
import { createCaptureRepository } from '../repo.js';
import { buildReleaseQueries, linkedPages } from './scope.js';

/**
 * Each invocation reads a durable checkpoint, processes a bounded batch, and
 * saves after every item. Queue payloads carry only job IDs/cursors; source
 * text and growing seen-ID sets never travel through the queue.
 * A killed invocation replays at most the current item. Capture deduplicates
 * that replay, and the processed marker plus checkpoint commit atomically.
 */
export function createBackfillHandler({ repository, source, collectors, evaluateRelease,
  clock = Date.now, batchSize = 20, budgetMs = 60000, maxItems = 5000 }) {
  return async function runBackfillChunk(job) {
    const deadline = clock() + budgetMs;
    let state = await repository.getBackfillState(job.jobId);
    if (!state) {
      const release = await repository.getRelease(job.releaseId);
      if (!release) throw new Error('Release must exist in the canonical repository before backfill.');
      const settings = await repository.getSettings();
      const queries = buildReleaseQueries(release, settings);
      state = { version: 1, release, settings, queries, siteUrl: await source.siteUrl({ deadline, clock }),
        phase: 'jira', token: null, pending: [], processed: 0, inaccessible: 0, pages: 0,
        complete: false, warnings: [], startedAt: new Date(clock()).toISOString() };
      await repository.saveBackfillProgress(job.jobId, state);
    }
    if (state.release.id !== job.releaseId) throw new Error('Checkpoint release does not match the job.');
    if (state.complete) return { done: true, nextCursor: null, summary: state.summary };
    const adapter = createCaptureRepository(repository, state.settings);
    let handled = 0;
    while (handled < batchSize && clock() < deadline - 5000) {
      if (state.pending.length) {
        const ref = state.pending[0];
        const evidenceId = `${ref.source}:${ref.id}`;
        if (await repository.wasBackfillProcessed(job.jobId, evidenceId)) {
          state.pending.shift();
          await repository.saveBackfillProgress(job.jobId, state);
          handled++;
          continue;
        }
        if (state.processed + state.inaccessible >= maxItems) throw new Error(`Backfill exceeds ${maxItems} items; narrow the release scope. Checkpoint retained.`);
        let canonicalId = null;
        try {
          const spaces = state.settings.scopeRules?.includeConfluenceSpaces ?? [];
          if (ref.source === 'confluence' && spaces.length &&
              !await source.isPageInSpaces(ref.id, spaces, { deadline, clock })) {
            throw Object.assign(new Error('Page is restricted or outside configured spaces.'), { status: 403 });
          }
          const result = await collectors[ref.source](ref.id, { deadline, clock, settings: state.settings });
          if (!result) throw new Error('Backfill must not interpret a missing source as deleted.');
          canonicalId = result.i.id;
          if (canonicalId !== evidenceId && await repository.wasBackfillProcessed(job.jobId, canonicalId)) {
            state.pending.shift();
            await repository.saveBackfillProgress(job.jobId, state, evidenceId);
            handled++;
            continue;
          }
          if (ref.related && !state.settings.scopeRules.includeJiraProjects.includes(result.i.metadata?.projectKey)) {
            throw Object.assign(new Error('Linked fix is outside configured projects.'), { status: 403 });
          }
          const pageIds = ref.source === 'jira' ? linkedPages(result.b.remoteLinks, state.siteUrl) : [];
          result.i.releaseIds = [job.releaseId];
          result.i.metadata = { ...result.i.metadata,
            linkedEvidenceIds: pageIds.map(id => `confluence:${id}`),
          };
          await cap(adapter, async () => result, ref.source, String(result.i.sourceId), job.requestedBy, new Date(clock()).toISOString());
          const additional = [
            ...(result.i.metadata.subtasks ?? []).map(item => ({ source: 'jira', ...item })),
            // Explicit incident fixes are supporting evidence, even when they
            // landed in a later release. Generic "relates to" links are excluded.
            ...(result.i.metadata.fixIssueKeys ?? []).map(key => ({ source: 'jira', id: key, related: true })),
            ...pageIds.map(id => ({ source: 'confluence', id })),
          ];
          state.pending = [...state.pending.slice(1), ...additional];
          state.processed++;
        } catch (error) {
          if (![403, 404].includes(error.status)) throw error;
          // Preserve a visible coverage record; restricted sources are neither
          // silently dropped nor marked deleted, and the run remains incomplete.
          await repository.recordBackfillFailure(job.jobId, evidenceId, { status: error.status, reason: 'not_found_or_forbidden' });
          state.warnings ??= [];
          if (state.warnings.length < 20) state.warnings.push({ evidenceId, status: error.status, reason: 'not_found_or_forbidden_or_outside_allowlist' });
          state.inaccessible++;
          state.pending.shift();
          canonicalId = null;
        }
        await repository.saveBackfillProgress(job.jobId, state, evidenceId, canonicalId);
        handled++;
        continue;
      }
      if (state.phase === 'evaluate') {
        const coverage = { complete: state.inaccessible === 0, inaccessible: state.inaccessible, processed: state.processed,
          warnings: state.warnings ?? [], warningsOmitted: Math.max(0, state.inaccessible - (state.warnings?.length ?? 0)) };
        const capturedEvidence = await repository.getBackfillEvidence(job.jobId, state.processed);
        const summary = await evaluateRelease(state.release, state.settings, coverage, new Date(clock()).toISOString(), capturedEvidence);
        state.complete = true;
        state.summary = { ...coverage, ...summary, status: coverage.complete ? 'complete' : 'incomplete' };
        await repository.saveBackfillProgress(job.jobId, state);
        return { done: true, nextCursor: null, summary: state.summary };
      }
      if (++state.pages > 1000) throw new Error('Scope pagination exceeded its safety budget; checkpoint retained.');
      const page = state.phase === 'jira'
        ? await source.jiraPage(state.queries.jira, state.token, { deadline, clock })
        : await source.confluencePage(state.queries.confluence, state.token, { deadline, clock });
      if (page.nextToken && page.nextToken === state.token) throw new Error('Scope pagination did not advance.');
      state.pending = page.refs;
      state.token = page.nextToken;
      if (!page.nextToken) state.phase = state.phase === 'jira' && state.queries.confluence ? 'confluence' : 'evaluate';
      await repository.saveBackfillProgress(job.jobId, state);
      // Count discovery requests too: empty pages must not spin indefinitely.
      handled++;
    }
    return { done: false, nextCursor: `${state.phase}:${state.pages}:${state.processed}:${state.inaccessible}`,
      summary: { processed: state.processed, inaccessible: state.inaccessible, status: 'in_progress' } };
  };
}
