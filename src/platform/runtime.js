import { kvs, WhereConditions } from '@forge/kvs';
import { Queue } from '@forge/events';
import { createForgeKvsDriver } from './storageDriver.js';
import { createRepository } from './repository.js';
import { createAuditLogger } from './audit.js';
import { createJobRunner } from './asyncJobs.js';
import { createDurableControls } from './durableM3.js';
import { ASYNC_JOB_TYPES } from '../../contracts/interfaces.js';
import { createScopeSource } from '../backfill/source.js';
import { createBackfillHandler } from '../backfill/run.js';
import { createGapService } from '../gaps/service.js';
import { jf } from '../collectors/jira.js';
import { cf } from '../collectors/confluence.js';

// Only the deployed entry point imports this file. Unit tests instantiate M1's
// in-memory driver explicitly; deployed work must never fall back to process RAM.
export const storageDriver = createForgeKvsDriver({ kvs, WhereConditions });
export const repo = createRepository(storageDriver);
export const auditLogger = createAuditLogger(storageDriver);
export const durableControls = createDurableControls({ repo, auditLogger });
const queue = new Queue({ key: 'disclosure-pack-jobs' });

// All M2 source capture and backfill writes in this installation are serialized.
// This prevents two workers racing the repository's read-head/append sequence.
const push = body => queue.push({ body, concurrency: { key: 'm2-evidence-writer', limit: 1 } });
export const jobHandlers = {
  [ASYNC_JOB_TYPES.BACKFILL_RELEASE]: createBackfillHandler({ repository: repo,
    source: createScopeSource(), collectors: { jira: jf, confluence: cf }, evaluateRelease: createGapService(repo) }),
  async [ASYNC_JOB_TYPES.VERIFY_LEDGER](job) {
    return { done: true, nextCursor: null, summary: await repo.verifyLedgerIntegrity(job.params?.evidenceId ?? null) };
  },
  async [ASYNC_JOB_TYPES.ASSEMBLE_BUNDLE](job) {
    const bundle = await durableControls.generateBundle({
      releaseId: job.releaseId,
      holdId: job.params?.holdId ?? null,
      actor: job.requestedBy || 'system',
    });
    return { done: true, nextCursor: null, summary: { bundleId: bundle.id, manifestHash: bundle.manifestHash } };
  },
};
export const jobRunner = createJobRunner({ driver: storageDriver, handlers: jobHandlers, enqueueNextChunk: push });

/** Queue IDs and event identity only; bodies are retrieved inside the worker. */
export async function enqueueCapture(source, event) {
  const entity = source === 'jira' ? event?.issue : event?.content;
  if (!entity?.id || event.selfGenerated) return { status: 'ignored' };
  const compact = { eventType: event.eventType,
    atlassianId: event.atlassianId || event.associatedUsers?.[0]?.accountId || 'unknown',
    ...(source === 'jira' ? { issue: { id: String(entity.id), key: entity.key ?? String(entity.id) } }
      : { content: { id: String(entity.id) } }) };
  await push({ captureSource: source, captureEvent: compact });
  return { status: 'queued', evidenceId: `${source}:${entity.id}` };
}

export { requireActor, requireReadOnlyAction, requireRole } from './permissions.js';
