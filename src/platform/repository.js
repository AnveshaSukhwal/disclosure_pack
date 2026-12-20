/**
 * Disclosure Pack Repository Layer (M1 — Platform & Integration Lead).
 *
 * Implements `RepositoryPort` from `/contracts/interfaces.js` over a pluggable
 * storage driver (`ForgeKvsDriver` in production, `InMemoryDriver` in tests).
 *
 * Key guarantees:
 * 1. Validates every entity against `/contracts/validators.js` before writing.
 * 2. Enforces "Preserve, never conceal": no delete methods exist for evidence,
 *    snapshots, or ledger entries.
 * 3. Enforces append-only hash chaining on `LedgerEntry` with optimistic
 *    sequence checking (`expectedSeq`) to prevent race-condition forks.
 * 4. Includes `createM2CollectorAdapter(repo)` so M2's `src/capture.js` can
 *    plug directly into M1's repository without rewriting its interface.
 */

import { createHash } from 'node:crypto';
import {
  LEDGER_GENESIS_HASH,
} from '../../contracts/constants.js';
import {
  assertValid,
  validateBundle,
  validateEvidenceItem,
  validateGap,
  validateLedgerEntry,
  validateLegalHold,
  validateRelease,
  validateSettings,
} from '../../contracts/validators.js';
import {
  buildEvidenceId,
  fromM2Draft,
  normalizeLedgerEvent,
} from '../../contracts/adapters.js';
import { FIXTURE_SETTINGS } from '../../contracts/fixtures.js';

const PREFIX = Object.freeze({
  RELEASE: 'rel:',
  EVIDENCE: 'ev:',
  SNAPSHOT: 'snap:',
  LEDGER: 'led:',
  LEDGER_HEAD: 'ledhead:',
  GAP: 'gap:',
  HOLD: 'hold:',
  BUNDLE: 'bundle:',
  SETTINGS: 'settings:global',
});

/**
 * Computes a deterministic SHA-256 hex digest for a LedgerEntry chain link.
 */
export function computeLedgerEntryHash({ seq, prevHash, evidenceId, event, actor, timestamp, contentHash }) {
  const payload = JSON.stringify({
    seq,
    prevHash,
    evidenceId,
    event,
    actor,
    timestamp,
    contentHash: contentHash ?? null,
  });
  return createHash('sha256').update(payload).digest('hex');
}

function padSeq(seq) {
  return String(seq).padStart(8, '0');
}

/**
 * Creates a RepositoryPort instance backed by the provided storage driver.
 *
 * @param {ReturnType<import('./storageDriver.js').createInMemoryDriver>} driver
 */
export function createRepository(driver) {
  if (!driver) {
    throw new Error('createRepository requires a storage driver.');
  }

  /**
   * Internal helper to fetch all items under a prefix (for small collections
   * like releases, holds, or per-release gaps).
   */
  async function listAllByPrefix(prefix, pageSize = 50) {
    const items = [];
    let cursor = null;
    do {
      const page = await driver.queryByPrefix(prefix, { cursor, limit: pageSize });
      for (const row of page.results) {
        items.push(row.value);
      }
      cursor = page.nextCursor;
    } while (cursor);
    return items;
  }

  const repo = {
    // Backfill checkpoint methods stay behind M1's repository boundary. Marking
    // an item processed and moving its cursor must be one storage transaction.
    async getBackfillState(jobId) {
      return driver.get(`backfill:${jobId}`);
    },
    async wasBackfillProcessed(jobId, evidenceId) {
      return Boolean(await driver.get(`backfill-seen:${jobId}:${evidenceId}`));
    },
    async saveBackfillProgress(jobId, state, evidenceId = null, canonicalId = null) {
      if (Buffer.byteLength(JSON.stringify(state), 'utf8') > 200000) {
        throw new Error('Backfill checkpoint exceeds safe storage size; narrow the release scope.');
      }
      const entries = [[`backfill:${jobId}`, state]];
      if (evidenceId) entries.push([`backfill-seen:${jobId}:${evidenceId}`, true]);
      if (canonicalId) {
        entries.push([`backfill-item:${jobId}:${state.processed}`, canonicalId]);
        if (canonicalId !== evidenceId) entries.push([`backfill-seen:${jobId}:${canonicalId}`, true]);
      }
      await driver.setMany(entries);
    },
    async getBackfillEvidence(jobId, count) {
      const items = [];
      // Direct reads of the committed manifest avoid treating an eventually
      // consistent prefix query as proof that recently captured items are absent.
      for (let start = 1; start <= count; start += 20) {
        const batch = await Promise.all(Array.from({ length: Math.min(20, count - start + 1) }, async (_, index) => {
          const id = await driver.get(`backfill-item:${jobId}:${start + index}`);
          const item = id ? await driver.get(`${PREFIX.EVIDENCE}${id}`) : null;
          if (!item) throw new Error('Backfill evidence manifest is incomplete; evaluation must be retried.');
          return item;
        }));
        items.push(...batch);
      }
      return items;
    },
    async recordBackfillFailure(jobId, evidenceId, failure) {
      await driver.set(`backfill-failure:${jobId}:${evidenceId}`, failure);
    },
    async saveGapEvaluation(releaseId, summary) {
      await driver.set(`gap-evaluation:${releaseId}`, summary);
    },
    async getGapEvaluation(releaseId) {
      return driver.get(`gap-evaluation:${releaseId}`);
    },
    // ------------------------------------------------------------------------
    // Releases
    // ------------------------------------------------------------------------
    async listReleases() {
      return listAllByPrefix(PREFIX.RELEASE);
    },

    async getRelease(releaseId) {
      return driver.get(`${PREFIX.RELEASE}${releaseId}`);
    },

    async saveRelease(release) {
      assertValid(validateRelease(release), 'Release');
      await driver.set(`${PREFIX.RELEASE}${release.id}`, release);
      return release;
    },

    // ------------------------------------------------------------------------
    // Evidence Items (Preserve, never conceal — no delete method)
    // ------------------------------------------------------------------------
    async listEvidence({ releaseId, source, category, classification, cursor = null, limit = 50 } = {}) {
      const page = await driver.queryByPrefix(PREFIX.EVIDENCE, { cursor, limit });
      let items = page.results.map((r) => r.value);

      if (releaseId) {
        items = items.filter((item) => Array.isArray(item.releaseIds) && item.releaseIds.includes(releaseId));
      }
      if (source && source !== 'All') {
        const normalized = String(source).toLowerCase();
        items = items.filter((item) => item.source === normalized);
      }
      if (category && category !== 'All') {
        items = items.filter((item) => item.category === category);
      }
      if (classification && classification !== 'All') {
        items = items.filter((item) => item.classification === classification);
      }

      return { items, nextCursor: page.nextCursor };
    },

    async getEvidenceById(evidenceId) {
      return driver.get(`${PREFIX.EVIDENCE}${evidenceId}`);
    },

    async getEvidenceBySourceId(source, sourceId) {
      return driver.get(`${PREFIX.EVIDENCE}${buildEvidenceId(source, sourceId)}`);
    },

    async upsertEvidence(item) {
      assertValid(validateEvidenceItem(item), 'EvidenceItem');
      await driver.set(`${PREFIX.EVIDENCE}${item.id}`, item);
      return item;
    },

    // ------------------------------------------------------------------------
    // Immutable Snapshots (Write-once; never overwritten once stored)
    // ------------------------------------------------------------------------
    async putImmutableSnapshot(snapshotRef, canonicalPayload) {
      const key = snapshotRef.startsWith(PREFIX.SNAPSHOT)
        ? snapshotRef
        : `${PREFIX.SNAPSHOT}${snapshotRef}`;

      const existing = await driver.get(key);
      if (existing !== null) {
        // Snapshots are immutable: if already stored, return existing ref without mutating.
        return key;
      }

      const encoded = JSON.stringify(canonicalPayload);
      // KVS values are bounded. Store large snapshots in immutable parts and
      // publish their descriptor last; an interrupted write cannot expose a
      // descriptor whose parts were never written. Replays reuse the same keys.
      if (Buffer.byteLength(encoded, 'utf8') > 180000) {
        const partCount = Math.ceil(encoded.length / 32000);
        if (partCount > 64) throw new Error('Snapshot exceeds the 64-part capture limit; use a narrower evidence source.');
        for (let index = 0; index < partCount; index++) {
          await driver.set(`${key}:part:${index}`, encoded.slice(index * 32000, (index + 1) * 32000));
        }
        await driver.set(key, { snapshotRef: key, storedAt: new Date().toISOString(), partCount, encoding: 'json-parts-v1' });
        return key;
      }
      await driver.set(key, {
        snapshotRef: key,
        storedAt: new Date().toISOString(),
        payload: canonicalPayload,
      });
      return key;
    },

    async getImmutableSnapshot(snapshotRef) {
      const key = snapshotRef.startsWith(PREFIX.SNAPSHOT)
        ? snapshotRef
        : `${PREFIX.SNAPSHOT}${snapshotRef}`;
      const stored = await driver.get(key);
      if (stored?.encoding !== 'json-parts-v1') return stored;
      const parts = [];
      for (let index = 0; index < stored.partCount; index++) {
        const part = await driver.get(`${key}:part:${index}`);
        if (typeof part !== 'string') throw new Error('Snapshot is incomplete; missing stored part.');
        parts.push(part);
      }
      return { snapshotRef: key, storedAt: stored.storedAt, payload: JSON.parse(parts.join('')) };
    },

    // ------------------------------------------------------------------------
    // Tamper-Evident Append-Only Ledger
    // ------------------------------------------------------------------------
    async getLatestLedgerEntry(evidenceId) {
      return driver.get(`${PREFIX.LEDGER_HEAD}${evidenceId}`);
    },

    /**
     * Appends a new hash-chained LedgerEntry for `evidenceId`.
     * If `expectedSeq` is supplied, returns `null` when the current head sequence
     * does not match (optimistic concurrency control for M2's retry loop).
     */
    async appendLedgerEntry({ id, evidenceId, event, actor, timestamp, contentHash = null, details = {}, expectedSeq = null }) {
      const headKey = `${PREFIX.LEDGER_HEAD}${evidenceId}`;
      const head = await driver.get(headKey);
      const currentSeq = head ? head.seq : 0;

      if (expectedSeq !== null && currentSeq !== expectedSeq) {
        return null;
      }

      const seq = currentSeq + 1;
      const prevHash = head ? head.entryHash : LEDGER_GENESIS_HASH;
      const occurredAt = timestamp || new Date().toISOString();
      const normalizedEvent = normalizeLedgerEvent(event);
      const entryHash = computeLedgerEntryHash({
        seq,
        prevHash,
        evidenceId,
        event: normalizedEvent,
        actor,
        timestamp: occurredAt,
        contentHash,
      });

      const entry = {
        id: id || `led-${evidenceId}-${padSeq(seq)}`,
        seq,
        prevHash,
        entryHash,
        evidenceId,
        event: normalizedEvent,
        actor,
        timestamp: occurredAt,
        details: {
          ...details,
          contentHash,
        },
      };

      assertValid(validateLedgerEntry(entry), 'LedgerEntry');

      // Atomic entry/head persistence makes timeout replay safe. Production M2
      // writers additionally share a queue concurrency key; this transaction
      // alone is not a compare-and-swap lock across independent writers.
      await driver.setMany([[`${PREFIX.LEDGER}${evidenceId}:${padSeq(seq)}`, entry], [headKey, entry]]);
      return entry;
    },

    async listLedgerEntries({ evidenceId, cursor = null, limit = 50 } = {}) {
      const prefix = evidenceId ? `${PREFIX.LEDGER}${evidenceId}:` : PREFIX.LEDGER;
      const page = await driver.queryByPrefix(prefix, { cursor, limit });
      return {
        items: page.results.map((r) => r.value),
        nextCursor: page.nextCursor,
      };
    },

    /**
     * Verifies the cryptographic prevHash -> entryHash chain for an evidence item
     * (or across all tracked items when evidenceId is omitted). Used by M1's
     * nightly scheduled integrity check.
     */
    async verifyLedgerIntegrity(evidenceId = null) {
      const prefix = evidenceId ? `${PREFIX.LEDGER}${evidenceId}:` : PREFIX.LEDGER;
      const entries = await listAllByPrefix(prefix, 100);

      // Group entries by evidenceId and verify each item's chain independently.
      const byEvidence = new Map();
      for (const entry of entries) {
        const list = byEvidence.get(entry.evidenceId) || [];
        list.push(entry);
        byEvidence.set(entry.evidenceId, list);
      }

      const failures = [];
      let checkedEntries = 0;

      for (const [evId, chain] of byEvidence.entries()) {
        chain.sort((a, b) => a.seq - b.seq);
        let expectedPrev = LEDGER_GENESIS_HASH;

        for (let i = 0; i < chain.length; i += 1) {
          const entry = chain[i];
          checkedEntries += 1;
          const expectedSeq = i + 1;
          const recomputedHash = computeLedgerEntryHash({
            seq: entry.seq,
            prevHash: entry.prevHash,
            evidenceId: entry.evidenceId,
            event: entry.event,
            actor: entry.actor,
            timestamp: entry.timestamp,
            contentHash: entry.details ? entry.details.contentHash : null,
          });

          if (entry.seq !== expectedSeq) {
            failures.push({ evidenceId: evId, seq: entry.seq, reason: `Sequence gap: expected ${expectedSeq}` });
          }
          if (entry.prevHash !== expectedPrev) {
            failures.push({ evidenceId: evId, seq: entry.seq, reason: 'Broken prevHash link' });
          }
          if (entry.entryHash !== recomputedHash) {
            failures.push({ evidenceId: evId, seq: entry.seq, reason: 'Tampered entryHash mismatch' });
          }
          expectedPrev = entry.entryHash;
        }
      }

      return {
        verified: failures.length === 0,
        checkedItems: byEvidence.size,
        checkedEntries,
        failures,
        checkedAt: new Date().toISOString(),
      };
    },

    // ------------------------------------------------------------------------
    // Gaps
    // ------------------------------------------------------------------------
    async listGapsByRelease(releaseId) {
      return listAllByPrefix(`${PREFIX.GAP}${releaseId}:`);
    },

    async getGap(releaseId, gapId) {
      return driver.get(`${PREFIX.GAP}${releaseId}:${gapId}`);
    },

    async upsertGap(gap) {
      assertValid(validateGap(gap), 'Gap');
      await driver.set(`${PREFIX.GAP}${gap.releaseId}:${gap.id}`, gap);
      return gap;
    },

    // ------------------------------------------------------------------------
    // Legal Holds
    // ------------------------------------------------------------------------
    async listHolds(releaseId = null) {
      const holds = await listAllByPrefix(PREFIX.HOLD);
      if (!releaseId) {
        return holds;
      }
      return holds.filter((h) => h.scope && h.scope.releaseId === releaseId);
    },

    async getHold(holdId) {
      return driver.get(`${PREFIX.HOLD}${holdId}`);
    },

    async saveHold(hold) {
      assertValid(validateLegalHold(hold), 'LegalHold');
      await driver.set(`${PREFIX.HOLD}${hold.id}`, hold);
      return hold;
    },

    // ------------------------------------------------------------------------
    // Bundles
    // ------------------------------------------------------------------------
    async listBundles(releaseId = null) {
      const bundles = await listAllByPrefix(PREFIX.BUNDLE);
      if (!releaseId) {
        return bundles;
      }
      return bundles.filter((b) => b.releaseId === releaseId);
    },

    async getBundle(bundleId) {
      return driver.get(`${PREFIX.BUNDLE}${bundleId}`);
    },

    async saveBundle(bundle) {
      assertValid(validateBundle(bundle), 'Bundle');
      await driver.set(`${PREFIX.BUNDLE}${bundle.id}`, bundle);
      return bundle;
    },

    // ------------------------------------------------------------------------
    // App Settings
    // ------------------------------------------------------------------------
    async getSettings() {
      const stored = await driver.get(PREFIX.SETTINGS);
      return stored || JSON.parse(JSON.stringify(FIXTURE_SETTINGS));
    },

    async saveSettings(settings) {
      assertValid(validateSettings(settings), 'AppSettings');
      await driver.set(PREFIX.SETTINGS, settings);
      return settings;
    },
  };

  return repo;
}

/**
 * Compatibility adapter matching M2's `src/repo.js` (`last`, `put`, `add`) so M2's
 * `cap(db, collector, source, sourceId, actor, timestamp)` works directly on
 * top of M1's persistent Repository Layer.
 *
 * @param {ReturnType<typeof createRepository>} repo
 */
export function createM2CollectorAdapter(repo) {
  return {
    /**
     * Returns the latest LedgerEntry for an evidenceId (or null if never captured).
     */
    async last(evidenceId) {
      const head = await repo.getLatestLedgerEntry(evidenceId);
      if (!head) return null;
      return {
        ...head,
        contentHash: head.details ? head.details.contentHash : null,
      };
    },

    /**
     * Persists an EvidenceItem (normalizing M2 drafts if needed) and stores
     * its immutable snapshot keyed by contentHash.
     */
    async put(itemOrDraft, canonicalBody) {
      const snapshotRef = `snap:${itemOrDraft.id || buildEvidenceId(itemOrDraft.source, itemOrDraft.sourceId)}:${itemOrDraft.contentHash || 'initial'}`;
      await repo.putImmutableSnapshot(snapshotRef, canonicalBody);

      const canonicalItem = itemOrDraft.sourceRef
        ? fromM2Draft(itemOrDraft, {
            releaseId: itemOrDraft.releaseId || 'rel-unassigned',
            contentHash: itemOrDraft.contentHash || null,
            snapshotRef,
            capturedAt: itemOrDraft.capturedAt,
          })
        : {
            ...itemOrDraft,
            snapshotRef,
          };

      await repo.upsertEvidence(canonicalItem);
    },

    /**
     * Optimistically appends a ledger entry only if current seq === expectedSeq.
     * Returns true on success, false on sequence conflict (triggering M2's retry).
     */
    async add(ledgerEntry, expectedSeq) {
      const appended = await repo.appendLedgerEntry({
        id: ledgerEntry.id,
        evidenceId: ledgerEntry.evidenceId || ledgerEntry.evidenceItemId,
        event: ledgerEntry.event || ledgerEntry.eventType,
        actor: ledgerEntry.actor || ledgerEntry.actorAccountId || 'system',
        timestamp: ledgerEntry.timestamp || ledgerEntry.occurredAt,
        contentHash: ledgerEntry.contentHash ?? null,
        expectedSeq,
      });
      return Boolean(appended);
    },
  };
}
