/**
 * Unit tests for M1 Shared Contracts, Repository Layer, Ledger Integrity,
 * M2 Collector Adapter, Permissions, Audit Logger, and Async Jobs.
 *
 * Run with: node --test tests/platform.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  FIXTURE_BUNDLES,
  FIXTURE_EVIDENCE,
  FIXTURE_GAPS,
  FIXTURE_HOLDS,
  FIXTURE_LEDGER,
  FIXTURE_RELEASES,
  FIXTURE_SETTINGS,
  NOTICES,
  ROLES,
  fromM2Draft,
  validateBundle,
  validateEvidenceItem,
  validateGap,
  validateLedgerEntry,
  validateLegalHold,
  validateRelease,
  validateSettings,
} from '../contracts/index.js';
import {
  createAuditLogger,
  createInMemoryDriver,
  createJobRunner,
  createM2CollectorAdapter,
  createRepository,
  requireReadOnlyAction,
  requireRole,
  withRetry429,
} from '../src/platform/index.js';
import { createLiveResolverBridge } from '../src/platform/liveBridge.js';
import { createDurableControls } from '../src/platform/durableM3.js';

test('all canonical /contracts fixtures pass runtime validators', () => {
  for (const r of FIXTURE_RELEASES) assert.equal(validateRelease(r).valid, true);
  for (const e of FIXTURE_EVIDENCE) assert.equal(validateEvidenceItem(e).valid, true);
  for (const l of FIXTURE_LEDGER) assert.equal(validateLedgerEntry(l).valid, true);
  for (const g of FIXTURE_GAPS) assert.equal(validateGap(g).valid, true);
  for (const h of FIXTURE_HOLDS) assert.equal(validateLegalHold(h).valid, true);
  for (const b of FIXTURE_BUNDLES) assert.equal(validateBundle(b).valid, true);
  assert.equal(validateSettings(FIXTURE_SETTINGS).valid, true);
});

test('protected items keep index marker and never vanish', () => {
  const protectedItem = FIXTURE_EVIDENCE.find((e) => e.classification === 'trade_secret');
  assert.ok(protectedItem);
  assert.equal(protectedItem.classificationLabel, NOTICES.PROTECTED_INDEX_MARKER);
});

test('repository stores entities, enforces immutable snapshots, and detects ledger tampering', async () => {
  const driver = createInMemoryDriver();
  const repo = createRepository(driver);

  await repo.saveRelease(FIXTURE_RELEASES[0]);
  await repo.upsertEvidence(FIXTURE_EVIDENCE[0]);

  const snapRef = await repo.putImmutableSnapshot('snap-test-1', { v: 1 });
  // Second write to same snapshotRef MUST NOT overwrite original immutable payload.
  await repo.putImmutableSnapshot('snap-test-1', { v: 999 });
  const storedSnap = await repo.getImmutableSnapshot(snapRef);
  assert.deepEqual(storedSnap.payload, { v: 1 });

  const e1 = await repo.appendLedgerEntry({
    evidenceId: 'jira:10042',
    event: 'captured',
    actor: 'acct-1',
    contentHash: 'hash-a',
  });
  const e2 = await repo.appendLedgerEntry({
    evidenceId: 'jira:10042',
    event: 'changed',
    actor: 'acct-1',
    contentHash: 'hash-b',
  });

  assert.equal(e1.seq, 1);
  assert.equal(e2.seq, 2);
  assert.equal(e2.prevHash, e1.entryHash);

  const cleanCheck = await repo.verifyLedgerIntegrity('jira:10042');
  assert.equal(cleanCheck.verified, true);
  assert.equal(cleanCheck.checkedEntries, 2);

  // Tamper directly in underlying driver and ensure integrity check catches it.
  await driver.set('led:jira:10042:00000001', { ...e1, actor: 'attacker' });
  const tamperedCheck = await repo.verifyLedgerIntegrity('jira:10042');
  assert.equal(tamperedCheck.verified, false);
  assert.ok(tamperedCheck.failures.length > 0);
});

test('M2 adapter normalizes draft and enforces optimistic sequence concurrency', async () => {
  const driver = createInMemoryDriver();
  const repo = createRepository(driver);
  const m2 = createM2CollectorAdapter(repo);

  const canonical = fromM2Draft(
    {
      sourceRef: { source: 'jira', id: '10042', key: 'MED-142' },
      category: 'known_defects_risk_acceptance',
      title: 'Sensor defect',
      url: '/browse/MED-142',
      canonicalBody: '{"key":"MED-142"}',
      metadata: { status: 'Open' },
    },
    { releaseId: 'rel-2.4', contentHash: 'abc123' }
  );
  assert.equal(validateEvidenceItem(canonical).valid, true);
  assert.equal(canonical.id, 'jira:10042');
  assert.equal(canonical.category, 'Known defects and risk acceptance');

  await m2.put(canonical, { key: 'MED-142' });
  const ok1 = await m2.add({ evidenceId: 'jira:10042', event: 'EVIDENCE_CREATED', actor: 'u1', contentHash: 'abc123' }, 0);
  const conflict = await m2.add({ evidenceId: 'jira:10042', event: 'EVIDENCE_UPDATED', actor: 'u1', contentHash: 'def456' }, 0);
  const ok2 = await m2.add({ evidenceId: 'jira:10042', event: 'EVIDENCE_UPDATED', actor: 'u1', contentHash: 'def456' }, 1);

  assert.equal(ok1, true);
  assert.equal(conflict, false);
  assert.equal(ok2, true);
});

test('permissions fail closed on missing actor and block Rovo from mutations', () => {
  assert.throws(() => requireRole({}, [ROLES.LEGAL]), /Authentication required/);
  assert.throws(
    () => requireRole({ accountId: 'rovo-bot' }, [ROLES.LEGAL], { isRovo: true }),
    /strictly read-only/
  );
  const allowed = requireRole({ accountId: 'acct-admin', isProjectAdmin: true }, [ROLES.PROJECT_ADMIN]);
  assert.equal(allowed.actor, 'acct-admin');
});

test('async job runner deduplicates by idempotencyKey and retries 429s', async () => {
  const driver = createInMemoryDriver();
  const audit = createAuditLogger(driver);
  const runner = createJobRunner({
    driver,
    handlers: {
      backfill_release: async (job) => {
        await audit.record({ action: 'chunk_done', actor: job.requestedBy, releaseId: job.releaseId });
        return { done: true, nextCursor: null, summary: { processed: 5 } };
      },
    },
  });

  const first = await runner.enqueue({
    jobId: 'job-1',
    jobType: 'backfill_release',
    idempotencyKey: 'backfill:rel-2.4:1',
    releaseId: 'rel-2.4',
    requestedBy: 'acct-1',
  });
  const second = await runner.enqueue({
    jobId: 'job-2',
    jobType: 'backfill_release',
    idempotencyKey: 'backfill:rel-2.4:1',
    releaseId: 'rel-2.4',
    requestedBy: 'acct-1',
  });

  assert.equal(first.deduplicated, false);
  assert.equal(second.deduplicated, true);
  assert.equal(second.job.jobId, 'job-1');

  const doneState = await runner.processEvent(first.job);
  assert.equal(doneState.status, 'completed');

  let calls = 0;
  const resp = await withRetry429(async () => {
    calls += 1;
    return calls < 2 ? { status: 429 } : { status: 200, ok: true };
  }, { baseDelayMs: 5 });
  assert.equal(resp.status, 200);
  assert.equal(calls, 2);
});

test('requireReadOnlyAction allows ROVO_ACTIONS and blocks non-allowlisted or unauthenticated calls', () => {
  const ok = requireReadOnlyAction({ accountId: 'acct-counsel-1' }, 'getReleaseSummary');
  assert.equal(ok.readOnly, true);
  assert.equal(ok.role, ROLES.ROVO_READONLY);

  assert.throws(
    () => requireReadOnlyAction({ accountId: 'acct-counsel-1' }, 'releaseHold'),
    /not an allowlisted read-only/
  );
  assert.throws(
    () => requireReadOnlyAction({}, 'listGaps'),
    /Authentication required/
  );
});

test('live resolver bridge serves real repo data (version/releaseId, ledger details, protected masking) and scales to 520+ items', async () => {
  const driver = createInMemoryDriver();
  const repo = createRepository(driver);
  const auditLogger = createAuditLogger(driver);
  const bridge = createLiveResolverBridge({ repo, auditLogger });

  // Empty repo falls back to null so fixture demo mode stays intact.
  assert.equal(await bridge.getLiveReleases(), null);

  await repo.saveRelease(FIXTURE_RELEASES[0]);
  await repo.upsertEvidence(FIXTURE_EVIDENCE[0]); // public Jira defect
  await repo.upsertEvidence(FIXTURE_EVIDENCE[1]); // trade_secret Confluence doc
  await repo.appendLedgerEntry({
    evidenceId: FIXTURE_EVIDENCE[0].id,
    event: 'captured',
    actor: 'system',
    contentHash: FIXTURE_EVIDENCE[0].contentHash,
  });
  await repo.upsertGap(FIXTURE_GAPS[0]);

  // Accepts both releaseId and version.
  const summaryById = await bridge.getLiveReleaseSummary({ releaseId: 'rel-2.4' });
  const summaryByVer = await bridge.getLiveReleaseSummary({ version: '2.4' });
  assert.equal(summaryById.totalEvidence, 2);
  assert.equal(summaryByVer.totalEvidence, 2);
  assert.equal(summaryById.openGaps, 1);

  // Protected item stays in index with masked title.
  const list = await bridge.getLiveEvidence({ releaseId: 'rel-2.4' });
  assert.equal(list.length, 2);
  const secretRow = list.find((e) => e.id === FIXTURE_EVIDENCE[1].id);
  assert.equal(secretRow.title, NOTICES.PROTECTED_INDEX_MARKER);

  // Evidence detail includes real ledger entries for non-protected items.
  const detail = await bridge.getLiveEvidenceDetail({ id: FIXTURE_EVIDENCE[0].id });
  assert.equal(detail.ledger.length, 1);
  assert.equal(detail.ledger[0].seq, 1);

  // Gap acknowledge persists and writes an audit record.
  const acked = await bridge.acknowledgeLiveGap({
    id: FIXTURE_GAPS[0].id,
    reason: 'Reviewed with safety lead; risk sign-off pending formal approval.',
    actor: 'acct-legal-1',
    releaseId: 'rel-2.4',
  });
  assert.equal(acked.status, 'acknowledged');

  // 520-item load test across cursor pagination.
  for (let i = 0; i < 520; i += 1) {
    await repo.upsertEvidence({
      ...FIXTURE_EVIDENCE[0],
      id: `jira:LOAD-${i}`,
      sourceId: `LOAD-${i}`,
      title: `Load test item ${i}`,
    });
  }
  const allEvidence = await bridge.getLiveEvidence({ releaseId: 'rel-2.4' });
  assert.equal(allEvidence.length, 522);
});

test('durableM3 persists holds, classifications, bundles, and SHA-256 verification consistently across Holds and Bundle', async () => {
  const driver = createInMemoryDriver();
  const repo = createRepository(driver);
  const auditLogger = createAuditLogger(driver);
  const durable = createDurableControls({ repo, auditLogger });
  const bridge = createLiveResolverBridge({ repo, auditLogger });

  await repo.saveRelease(FIXTURE_RELEASES[0]);
  await repo.upsertEvidence(FIXTURE_EVIDENCE[0]);
  await repo.upsertEvidence(FIXTURE_EVIDENCE[1]);
  await repo.upsertGap(FIXTURE_GAPS[0]);

  // Create hold on rel-2.4 -> both Release Summary and generated Bundle MUST report activeHolds === 1.
  const hold = await durable.createHold({
    name: 'v2.4 Counsel Review Hold',
    scope: { type: 'release', releaseId: 'rel-2.4', jql: null, label: null },
    reason: 'Preserving point-in-time snapshot before disclosure.',
    actor: 'acct-legal-1',
  });
  assert.equal(hold.snapshotCount, 2);

  const summary = await bridge.getLiveReleaseSummary({ version: '2.4' });
  assert.equal(summary.activeHolds, 1);

  const bundle = await durable.generateBundle({
    releaseId: 'rel-2.4',
    holdId: hold.id,
    actor: 'acct-legal-1',
  });
  assert.equal(bundle.activeHoldsCount, 1);
  assert.equal(bundle.evidenceCount, 2);
  assert.ok(bundle.artifacts.manifest);
  assert.ok(bundle.artifacts.csv);

  // Verification succeeds against persisted immutable snapshot.
  const verifyPass = await durable.verifyBundleIntegrity(bundle.id);
  assert.equal(verifyPass.verified, true);
  assert.equal(verifyPass.items.length, 2);

  // Release hold -> activeHolds drops to 0.
  const released = await durable.releaseHold({
    holdId: hold.id,
    releaseReason: 'Matter resolved by legal counsel.',
    actor: 'acct-legal-1',
  });
  assert.equal(released.status, 'released');
  const summaryAfter = await bridge.getLiveReleaseSummary({ version: '2.4' });
  assert.equal(summaryAfter.activeHolds, 0);
});
