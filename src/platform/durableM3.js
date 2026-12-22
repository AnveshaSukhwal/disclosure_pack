/**
 * Persistent M3 Legal Controls & Bundle Engine backed by M1's Forge KVS Repository.
 *
 * Replaces the in-memory fixture-only arrays in `src/index.js` so that:
 * 1. Legal holds persist in Forge KVS (`repo.saveHold`), fixing the cold-start
 *    mismatch where Holds showed 1 active hold while Bundle showed 0.
 * 2. Trade-secret & privilege classifications persist on `EvidenceItem` in `repo`
 *    and never remove items from the index ("Preserve, never conceal").
 * 3. Disclosure bundles and their immutable snapshot manifests persist in Forge
 *    KVS so bundle download and `verifyBundle` work across Forge invocations.
 */

import { createHash, randomUUID } from 'node:crypto';
import { CLASSIFICATIONS, NOTICES, PROTECTED_CLASSIFICATIONS } from '../../contracts/constants.js';
import { createBundle, createLegalHold, getClassificationLabel } from '../../contracts/entities.js';
import { assertValid, validateBundle, validateLegalHold } from '../../contracts/validators.js';
import { compareSnapshots, classificationCode } from '../m3.js';
import { maskContractEvidence } from './liveBridge.js';

const nowIso = () => new Date().toISOString();
const sha256 = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

async function listAllReleaseEvidence(repo, releaseId) {
  const all = [];
  let cursor = null;
  do {
    const page = await repo.listEvidence({ releaseId, cursor, limit: 100 });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return all.sort((a, b) => a.id.localeCompare(b.id));
}

async function listAllLedgerForRelease(repo, evidenceIds) {
  const idSet = new Set(evidenceIds);
  const all = [];
  let cursor = null;
  do {
    const page = await repo.listLedgerEntries({ cursor, limit: 100 });
    for (const entry of page.items) {
      if (idSet.has(entry.evidenceId)) {
        all.push(entry);
      }
    }
    cursor = page.nextCursor;
  } while (cursor);
  return all.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
}

/**
 * Creates persistent M3 legal controls bound to M1's Repository Layer.
 */
export function createDurableControls({ repo, auditLogger }) {
  async function createHold({ name, scope, reason, actor }) {
    const releaseId = scope && scope.type === 'release' ? scope.releaseId : null;
    const items = releaseId ? await listAllReleaseEvidence(repo, releaseId) : [];

    const holdId = `HOLD-${randomUUID().slice(0, 8).toUpperCase()}`;
    const hold = createLegalHold({
      id: holdId,
      name: String(name || '').trim(),
      scope,
      status: 'active',
      reason: String(reason || '').trim(),
      snapshotCount: items.length,
      deletionAlerts: [],
      createdBy: actor,
      createdAt: nowIso(),
      isSample: false,
    });
    assertValid(validateLegalHold(hold), 'LegalHold');

    // Preserve immutable point-in-time snapshot of all in-scope evidence items.
    await repo.putImmutableSnapshot(`hold:${hold.id}`, items);

    // Tag each evidence item with this holdId and append 'held' ledger entry.
    for (const item of items) {
      const nextHoldIds = Array.isArray(item.holdIds) && item.holdIds.includes(hold.id)
        ? item.holdIds
        : [...(item.holdIds || []), hold.id];
      await repo.upsertEvidence({ ...item, holdIds: nextHoldIds });
      await repo.appendLedgerEntry({
        evidenceId: item.id,
        event: 'held',
        actor,
        timestamp: hold.createdAt,
        contentHash: item.contentHash,
        details: { holdId: hold.id, snapshotRef: `snap:hold:${hold.id}` },
      });
    }

    await repo.saveHold(hold);
    await auditLogger.record({
      action: 'create_hold',
      actor,
      targetId: hold.id,
      releaseId,
      details: { name: hold.name, snapshotCount: hold.snapshotCount },
    });

    return hold;
  }

  async function releaseHold({ holdId, releaseReason, actor }) {
    const hold = await repo.getHold(holdId);
    if (!hold) {
      throw new Error('Hold not found in the evidence checked.');
    }
    const reason = String(releaseReason || '').trim();
    if (!reason) {
      throw new Error('Release reason is required to release a legal hold.');
    }

    if (hold.status === 'released') {
      return hold;
    }

    const releasedAt = nowIso();
    const updated = {
      ...hold,
      status: 'released',
      releasedBy: actor,
      releasedAt,
      releaseReason: reason,
    };
    assertValid(validateLegalHold(updated), 'LegalHold');
    await repo.saveHold(updated);

    const releaseId = updated.scope && updated.scope.releaseId ? updated.scope.releaseId : null;
    if (releaseId) {
      const items = await listAllReleaseEvidence(repo, releaseId);
      for (const item of items) {
        if (Array.isArray(item.holdIds) && item.holdIds.includes(holdId)) {
          await repo.appendLedgerEntry({
            evidenceId: item.id,
            event: 'released',
            actor,
            timestamp: releasedAt,
            contentHash: item.contentHash,
            details: { holdId, releaseReason: reason },
          });
        }
      }
    }

    await auditLogger.record({
      action: 'release_hold',
      actor,
      targetId: holdId,
      releaseId,
      details: { releaseReason: reason },
    });

    return updated;
  }

  async function classifyEvidence({ evidenceId, classification, actor, rationale = '' }) {
    const code = classificationCode(classification);
    if (!CLASSIFICATIONS.includes(code)) {
      throw new Error('Invalid classification value.');
    }
    const item = await repo.getEvidenceById(evidenceId);
    if (!item) {
      return null;
    }
    const timestamp = nowIso();
    const history = Array.isArray(item.classificationHistory) ? [...item.classificationHistory] : [];
    history.push({ classification: code, actor, timestamp, rationale });

    const updated = {
      ...item,
      classification: code,
      classificationLabel: getClassificationLabel(code),
      classificationHistory: history,
      updatedAt: timestamp,
    };

    await repo.upsertEvidence(updated);
    await repo.appendLedgerEntry({
      evidenceId: item.id,
      event: 'classified',
      actor,
      timestamp,
      contentHash: item.contentHash,
      details: {
        previousClassification: item.classification,
        classification: code,
        indexMarker: updated.classificationLabel,
      },
    });
    await auditLogger.record({
      action: 'classify_evidence',
      actor,
      targetId: item.id,
      releaseId: item.releaseIds && item.releaseIds[0] ? item.releaseIds[0] : null,
      details: { classification: code },
    });
    return updated;
  }

  async function handleSourceDeletion({ source, sourceId, actor }) {
    const holds = await repo.listHolds();
    const activeHolds = holds.filter((h) => h.status === 'active');
    const alerts = [];
    const targetId = `${String(source).toLowerCase()}:${String(sourceId)}`;

    for (const hold of activeHolds) {
      const snap = await repo.getImmutableSnapshot(`hold:${hold.id}`);
      const items = snap && Array.isArray(snap.payload) ? snap.payload : [];
      const matched = items.find(
        (item) => item.id === targetId || (item.source === source && item.sourceId === String(sourceId))
      );
      if (!matched) continue;
      if ((hold.deletionAlerts || []).some((a) => a.evidenceId === matched.id)) continue;

      const alert = {
        evidenceId: matched.id,
        sourceId: String(sourceId),
        detectedAt: nowIso(),
        lastSnapshotRef: matched.snapshotRef || `snap:hold:${hold.id}`,
      };
      const updatedHold = {
        ...hold,
        deletionAlerts: [...(hold.deletionAlerts || []), alert],
      };
      await repo.saveHold(updatedHold);
      alerts.push(alert);
    }
    return alerts;
  }

  async function generateBundle({ releaseId, holdId = null, actor }) {
    const version = String(releaseId).replace(/^rel-/, '');
    let items = [];
    if (holdId) {
      const holdSnap = await repo.getImmutableSnapshot(`hold:${holdId}`);
      items = holdSnap && Array.isArray(holdSnap.payload) ? holdSnap.payload : [];
    } else {
      items = await listAllReleaseEvidence(repo, releaseId);
    }

    const [gaps, allHolds] = await Promise.all([
      repo.listGapsByRelease(releaseId),
      repo.listHolds(releaseId),
    ]);
    const chainOfCustody = await listAllLedgerForRelease(repo, items.map((i) => i.id));

    const snapshots = items.map((item) => ({ ...item }));
    const entries = snapshots.map((item) => ({ id: item.id, sha256: sha256(item) }));
    const rows = snapshots.map((item, idx) => {
      const masked = maskContractEvidence(item);
      return {
        id: masked.id,
        source: masked.source,
        category: masked.category,
        title: masked.title,
        classification: masked.classification,
        classificationLabel: masked.classificationLabel,
        hash: entries[idx].sha256,
      };
    });

    const activeHolds = allHolds.filter((h) => h.status === 'active');
    const deletedSet = new Set([
      ...items.filter((i) => i.deletedInSource).map((i) => i.id),
      ...allHolds.flatMap((h) => (h.deletionAlerts || []).map((a) => a.evidenceId)),
    ]);

    const counts = {
      evidenceItems: rows.length,
      protectedItems: rows.filter((r) => PROTECTED_CLASSIFICATIONS.includes(r.classification) || r.classification === 'confidential').length,
      openGaps: gaps.filter((g) => g.status === 'open').length,
      activeHolds: activeHolds.length,
      deletedInSource: deletedSet.size,
    };

    const generatedAt = nowIso();
    const manifest = {
      schema: 'disclosure-pack/v1',
      releaseId,
      holdId,
      generatedAt,
      generatedBy: actor,
      counts,
      entries,
      classificationSummary: Object.fromEntries(
        CLASSIFICATIONS.map((code) => [code, rows.filter((r) => r.classification === code).length])
      ),
      holds: allHolds.map(({ id, name, status, snapshotCount }) => ({ id, name, status, snapshotCount })),
      gapSnapshot: {
        capturedAt: generatedAt,
        gaps: gaps.map(({ id, ruleId, severity, status, title }) => ({ id, ruleId, severity, status, title })),
      },
      chainOfCustody,
      disclaimer: NOTICES.READINESS_DISCLAIMER,
      holdLimitation: NOTICES.HOLD_LIMITATION,
      isSample: false,
    };

    const bundleId = `BUNDLE-${version}-${randomUUID().slice(0, 8).toUpperCase()}`;
    const manifestHash = sha256(manifest);
    const csv = [
      'id,source,category,title,classification,hash',
      ...rows.map((r) =>
        [r.id, r.source, r.category, r.title, r.classificationLabel, r.hash]
          .map((v) => `"${String(v ?? '').replaceAll('"', '""')}"`)
          .join(',')
      ),
    ].join('\r\n');

    const artifacts = {
      manifest: JSON.stringify(manifest, null, 2),
      evidenceIndex: JSON.stringify(rows, null, 2),
      csv,
      hashList: rows.map((r) => `${r.hash}  ${r.id}  ${r.title}`).join('\n'),
      report: [
        `Disclosure Pack Readiness Report — Release v${version}`,
        `Generated: ${generatedAt} | Manifest SHA-256: ${manifestHash}`,
        `Evidence items: ${counts.evidenceItems} | Protected: ${counts.protectedItems} | Open gaps: ${counts.openGaps} | Active holds: ${counts.activeHolds}`,
        '',
        NOTICES.READINESS_DISCLAIMER,
        NOTICES.HOLD_LIMITATION,
        '',
        ...rows.map((r) => `- [${r.source}] ${r.id}: ${r.title} (${r.classificationLabel}) [${r.hash.slice(0, 12)}]`),
      ].join('\n'),
    };

    const bundle = createBundle({
      id: bundleId,
      releaseId,
      holdId,
      status: 'completed',
      generatedBy: actor,
      generatedAt,
      manifestHash,
      counts,
      outputs: {
        manifestRef: `snap:bundle:${bundleId}`,
        csvIndexRef: `snap:bundle:${bundleId}`,
      },
      isSample: false,
    });
    assertValid(validateBundle(bundle), 'Bundle');

    await repo.putImmutableSnapshot(`bundle:${bundleId}`, { manifest, snapshots, artifacts });
    await repo.saveBundle(bundle);
    await auditLogger.record({
      action: 'generate_bundle',
      actor,
      targetId: bundleId,
      releaseId,
      details: { holdId, manifestHash, evidenceCount: counts.evidenceItems, activeHolds: counts.activeHolds },
    });

    return {
      ...bundle,
      release: version,
      bundleHash: manifestHash,
      evidenceCount: counts.evidenceItems,
      openGapsCount: counts.openGaps,
      activeHoldsCount: counts.activeHolds,
      artifacts,
    };
  }

  async function listBundlesWithArtifacts(releaseId = null) {
    const stored = await repo.listBundles(releaseId);
    return Promise.all(
      stored.map(async (bundle) => {
        const snap = await repo.getImmutableSnapshot(`bundle:${bundle.id}`);
        const version = String(bundle.releaseId).replace(/^rel-/, '');
        return {
          ...bundle,
          release: version,
          bundleHash: bundle.manifestHash,
          evidenceCount: bundle.counts ? bundle.counts.evidenceItems : 0,
          openGapsCount: bundle.counts ? bundle.counts.openGaps : 0,
          activeHoldsCount: bundle.counts ? bundle.counts.activeHolds : 0,
          artifacts: snap && snap.payload ? snap.payload.artifacts : null,
        };
      })
    );
  }

  async function verifyBundleIntegrity(bundleId) {
    const bundle = await repo.getBundle(bundleId);
    if (!bundle) {
      return null;
    }
    const snap = await repo.getImmutableSnapshot(`bundle:${bundleId}`);
    if (!snap || !snap.payload || !snap.payload.manifest) {
      throw new Error('Stored bundle snapshot is unavailable.');
    }
    const { manifest, snapshots } = snap.payload;
    const items = compareSnapshots(manifest.entries || [], snapshots || []);
    const manifestMatches = sha256(manifest) === bundle.manifestHash;
    const verified = manifestMatches && items.every((item) => item.passed);
    const version = String(bundle.releaseId).replace(/^rel-/, '');

    return {
      bundleId,
      id: bundleId,
      release: version,
      bundleHash: bundle.manifestHash,
      checkedAt: nowIso(),
      verified,
      note: verified
        ? 'All stored immutable snapshots match the bundle manifest SHA-256.'
        : 'Integrity verification failed: one or more snapshots or the manifest hash did not match.',
      isSample: false,
      items: items.map((item) => ({
        ...item,
        id: item.evidenceId,
        title: item.evidenceId,
        status: item.passed ? 'pass' : 'fail',
      })),
    };
  }

  return {
    createHold,
    releaseHold,
    classifyEvidence,
    handleSourceDeletion,
    generateBundle,
    listBundlesWithArtifacts,
    verifyBundleIntegrity,
  };
}
