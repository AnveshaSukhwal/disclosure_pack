/**
 * Platform bootstrap for Disclosure Pack (M1 — Platform & Integration Lead).
 *
 * Exposes ready-to-use instances of:
 * - `storageDriver` (defaults to InMemoryDriver until `@forge/kvs` is installed & bound)
 * - `repo` (`RepositoryPort` for all 6 entities + immutable snapshots + hash-chained ledger)
 * - `m2RepoAdapter` (drop-in adapter matching M2's `src/repo.js` interface)
 * - `auditLogger` (append-only audit trail)
 * - `jobRunner` (chunked, idempotent async job runner)
 *
 * Once `npm install @forge/kvs @forge/events` is run, swap `createInMemoryDriver()`
 * to `createForgeKvsDriver({ kvs, WhereConditions })` in this single file and
 * every module automatically persists to Forge Storage.
 */

import { createInMemoryDriver, createForgeKvsDriver } from './storageDriver.js';
import { createRepository, createM2CollectorAdapter, computeLedgerEntryHash } from './repository.js';
import { createAuditLogger } from './audit.js';
import { createJobRunner, withRetry429 } from './asyncJobs.js';
import { requireActor, requireReadOnlyAction, requireRole, resolveUserRoles } from './permissions.js';
import { ASYNC_JOB_TYPES } from '../../contracts/interfaces.js';

export const storageDriver = createInMemoryDriver();
export const repo = createRepository(storageDriver);
export const m2RepoAdapter = createM2CollectorAdapter(repo);
export const auditLogger = createAuditLogger(storageDriver);

/**
 * Default async job handlers wired into M1's queue consumer.
 * M2 can register real backfill chunk logic and M3 can register bundle assembly
 * chunks by extending this handlers map.
 */
export const jobHandlers = {
  async [ASYNC_JOB_TYPES.VERIFY_LEDGER](job) {
    const result = await repo.verifyLedgerIntegrity(job.params?.evidenceId || null);
    await auditLogger.record({
      action: 'ledger_integrity_check',
      actor: job.requestedBy || 'system',
      releaseId: job.releaseId,
      details: {
        verified: result.verified,
        checkedItems: result.checkedItems,
        checkedEntries: result.checkedEntries,
        failureCount: result.failures.length,
      },
    });
    return { done: true, nextCursor: null, summary: result };
  },

  async [ASYNC_JOB_TYPES.BACKFILL_RELEASE](job) {
    // Placeholder chunk handler until M2's backfill collector is merged into main.
    await auditLogger.record({
      action: 'backfill_release_chunk',
      actor: job.requestedBy || 'system',
      releaseId: job.releaseId,
      details: { cursor: job.cursor, note: 'Awaiting M2 backfill collector wiring' },
    });
    return { done: true, nextCursor: null, summary: { processed: 0, status: 'stub' } };
  },

  async [ASYNC_JOB_TYPES.ASSEMBLE_BUNDLE](job) {
    await auditLogger.record({
      action: 'assemble_bundle_chunk',
      actor: job.requestedBy || 'system',
      releaseId: job.releaseId,
      details: { cursor: job.cursor, bundleId: job.params?.bundleId || null },
    });
    return { done: true, nextCursor: null, summary: { status: 'stub' } };
  },
};

export const jobRunner = createJobRunner({
  driver: storageDriver,
  handlers: jobHandlers,
});

export {
  createInMemoryDriver,
  createForgeKvsDriver,
  createRepository,
  createM2CollectorAdapter,
  computeLedgerEntryHash,
  createAuditLogger,
  createJobRunner,
  withRetry429,
  requireActor,
  requireReadOnlyAction,
  requireRole,
  resolveUserRoles,
};
