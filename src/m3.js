import { createHash, randomUUID } from 'node:crypto';
import { CLASSIFICATIONS, NOTICES } from '../contracts/constants.js';
import { createLegalHold, createBundle } from '../contracts/entities.js';
import { validateLegalHold, validateBundle } from '../contracts/validators.js';

const now = () => new Date().toISOString();
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const copy = value => JSON.parse(JSON.stringify(value));

function validate(entity, validator) {
  const result = validator(entity);
  if (!result.valid) throw new Error(result.errors.join(' '));
  return entity;
}

export function classificationCode(value) {
  if (CLASSIFICATIONS.includes(value)) return value;
  if (['None', 'Public / non-confidential'].includes(value)) return 'none';
  if (['Protected, pending counsel', 'Trade secret — restricted'].includes(value)) return 'trade_secret';
  return 'confidential';
}

export function publicEvidence(item) {
  if (classificationCode(item.classification) === 'none') return { ...item };
  const { id, release, category, source, classification, status, capturedAt, isSample } = item;
  return { id, release, category, source, classification, status, capturedAt, isSample,
    title: NOTICES.PROTECTED_INDEX_MARKER, history: [] };
}

export function compareSnapshots(entries, snapshots) {
  const actual = new Map();
  for (const item of snapshots) {
    if (actual.has(item.id)) throw new Error('Duplicate evidence ID: ' + item.id);
    actual.set(item.id, digest(item));
  }
  const expected = new Map(entries.map(entry => [entry.id, entry.sha256]));
  return [...new Set([...expected.keys(), ...actual.keys()])].sort().map(evidenceId => {
    const expectedHash = expected.get(evidenceId) ?? null;
    const actualHash = actual.get(evidenceId) ?? null;
    const passed = expectedHash !== null && actualHash === expectedHash;
    const detail = !actualHash ? 'Missing snapshot' : !expectedHash ? 'Extra snapshot'
      : passed ? 'SHA-256 matched' : 'Changed snapshot';
    return { evidenceId, passed, expectedHash, actualHash, detail };
  });
}

export function createFixtureControls({ evidenceItems, holds, gaps }) {
  const captures = new Map();
  const jobs = new Map();
  const history = [];
  function capture(version) {
    const items = evidenceItems.filter(item => item.release === version);
    if (!items.length) throw new Error('No fixture records for this release.');
    if (new Set(items.map(item => item.id)).size !== items.length) throw new Error('Duplicate evidence IDs');
    return copy(items).sort((left, right) => left.id.localeCompare(right.id));
  }
  function createHold({ name, scope, reason, actor }) {
    const hold = validate(createLegalHold({ id: randomUUID(), name, scope, reason,
      createdBy: actor, isSample: true }), validateLegalHold);
    if (scope.type !== 'release') throw new Error('Team fixtures only define release membership.');
    const items = capture(scope.releaseId.replace(/^rel-/, ''));
    hold.snapshotCount = items.length;
    captures.set(hold.id, items);
    history.push({ event: 'held', holdId: hold.id, actor, timestamp: hold.createdAt });
    return hold;
  }
  function releaseHold({ holdId, actor, releaseReason }) {
    const hold = holds.find(item => item.id === holdId);
    if (!hold || !actor || !releaseReason?.trim()) throw new Error('Hold, actor and release reason required.');
    if (hold.status !== 'Released') {
      Object.assign(hold, { status: 'Released', releasedBy: actor, releasedAt: now(), releaseReason });
      history.push({ event: 'released', holdId, actor, timestamp: hold.releasedAt });
    }
    return { ...hold };
  }
  function classifyEvidence({ evidenceId, classification, actor }) {
    const item = evidenceItems.find(record => record.id === evidenceId);
    if (!actor || !item || !CLASSIFICATIONS.includes(classification)) throw new Error('Invalid classification request.');
    const previous = classificationCode(item.classification);
    if (previous !== classification) {
      history.push({ event: 'classified', evidenceId, previous, classification, actor, timestamp: now() });
    }
    item.classification = classification;
    return item;
  }
  function handleSourceDeletion({ source, sourceId, actor }) {
    const alerts = [];
    for (const hold of holds.filter(item => item.status === 'Active')) {
      const item = captures.get(hold.id)?.find(record =>
        record.source.toLowerCase() === source && record.id === sourceId);
      if (!item || hold.deletionAlerts.some(alert => alert.evidenceId === item.id)) continue;
      const alert = { evidenceId: item.id, sourceId, detectedAt: now(), lastSnapshotRef: null };
      hold.deletionAlerts.push(alert);
      history.push({ event: 'deleted', evidenceId: item.id, actor, holdId: hold.id, timestamp: alert.detectedAt });
      alerts.push(alert);
    }
    return alerts;
  }
  function generate(version, actor, holdId = null) {
    const items = holdId ? captures.get(holdId) : capture(version);
    if (!items?.length || items.some(item => item.release !== version)) throw new Error('Unknown hold for this release.');
    const snapshots = copy(items);
    const entries = snapshots.map(item => ({ id: item.id, sha256: digest(item) }));
    const rows = snapshots.map((item, index) => {
      const current = evidenceItems.find(record => record.id === item.id);
      const classification = current ? classificationCode(current.classification) : 'confidential';
      const { id, source, category, title } = publicEvidence({ ...item, classification });
      return { id, source, category, title, classification, hash: entries[index].sha256 };
    });
    const applicable = holds.filter(hold => hold.release === version);
    const gapRows = gaps.filter(gap => gap.release === version).map(({ id, severity, status }) => ({ id, severity, status }));
    const counts = { evidenceItems: rows.length, protectedItems: rows.filter(row => row.classification !== 'none').length,
      openGaps: gapRows.filter(gap => gap.status === 'Open').length,
      activeHolds: applicable.filter(hold => hold.status === 'Active').length,
      deletedInSource: new Set(applicable.flatMap(hold => (hold.deletionAlerts || []).map(alert => alert.evidenceId))).size };
    const generatedAt = now();
    const releaseId = 'rel-' + version;
    const manifest = { releaseId, holdId, generatedAt, generatedBy: actor, counts, entries,
      classificationSummary: Object.fromEntries(CLASSIFICATIONS.map(code => [code, rows.filter(row => row.classification === code).length])),
      holds: applicable.map(({ id, status }) => ({ id, status })),
      gapSnapshot: { source: 'src/fixtures.js', capturedAt: generatedAt, gaps: gapRows },
      chainOfCustody: history.filter(event => applicable.some(hold => hold.id === event.holdId) ||
        rows.some(row => row.id === event.evidenceId)),
      disclaimer: NOTICES.READINESS_DISCLAIMER, isSample: true };
    const bundle = validate(createBundle({ id: randomUUID(), releaseId, holdId, generatedBy: actor,
      generatedAt, counts, status: 'completed', manifestHash: digest(manifest), isSample: true }), validateBundle);
    const csv = ['id,source,category,title,classification,hash', ...rows.map(row =>
      Object.values(row).map(value => '"' + String(value).replaceAll('"', '""') + '"').join(','))].join('\r\n');
    const artifacts = { manifest: JSON.stringify(manifest, null, 2), evidenceIndex: JSON.stringify(rows, null, 2),
      csv, hashList: rows.map(row => row.hash + '  ' + row.id).join('\n'),
      report: [NOTICES.READINESS_DISCLAIMER, NOTICES.HOLD_LIMITATION, 'Release ' + version,
        ...rows.map(row => row.id + '  ' + row.title)].join('\n') };
    jobs.set(bundle.id, { manifest, snapshots, bundle });
    return { ...bundle, release: version, bundleHash: bundle.manifestHash, evidenceCount: counts.evidenceItems,
      openGapsCount: counts.openGaps, activeHoldsCount: counts.activeHolds, artifacts };
  }
  function verifyBundleIntegrity(bundleId) {
    const job = jobs.get(bundleId);
    if (!job) throw new Error('Snapshot unavailable. Generate a fresh fixture bundle.');
    const items = compareSnapshots(job.manifest.entries, job.snapshots);
    const verified = digest(job.manifest) === job.bundle.manifestHash && items.length > 0 && items.every(item => item.passed);
    return { bundleId, checkedAt: now(), verified, items };
  }
  return { createHold, releaseHold, classifyEvidence, handleSourceDeletion, generate, verifyBundleIntegrity };
}
