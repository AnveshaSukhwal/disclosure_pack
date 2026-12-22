/**
 * Live Storage Bridge for Disclosure Pack UI Resolvers (M1 — Platform Lead).
 *
 * Bridges M4's Custom UI resolvers in `src/index.js` onto M1's real persistent
 * `repo` (Forge KVS), where M2's triggers, backfill, and gap engine write real
 * Jira & Confluence evidence.
 *
 * Design rules:
 * 1. Accepts BOTH `payload.version` and `payload.releaseId` on every release-scoped call.
 * 2. Enforces "Preserve, never conceal": items classified as `trade_secret` or
 *    `privileged_review` stay in the index with `NOTICES.PROTECTED_INDEX_MARKER`
 *    and masked title/ledger details.
 * 3. Returns `null` / `{ hasLiveData: false }` when no real releases are
 *    registered in `repo`, allowing `src/index.js` to fall back cleanly to the
 *    fictional fixture demo mode on a fresh install.
 */

import {
  EVIDENCE_CATEGORIES,
  NOTICES,
  PROTECTED_CLASSIFICATIONS,
} from '../../contracts/constants.js';
import { getClassificationLabel } from '../../contracts/entities.js';

/**
 * Normalizes either `{ releaseId: 'rel-2.4' }` or `{ version: '2.4' }` into
 * `{ releaseId: 'rel-2.4', version: '2.4' }`.
 */
export function resolveReleaseRef(payload, fallbackRelease = null) {
  const rawReleaseId = payload && payload.releaseId ? String(payload.releaseId).trim() : '';
  const rawVersion = payload && (payload.version || payload.release)
    ? String(payload.version || payload.release).trim()
    : '';

  if (rawReleaseId) {
    return {
      releaseId: rawReleaseId,
      version: rawReleaseId.replace(/^rel-/, ''),
    };
  }
  if (rawVersion) {
    return {
      releaseId: rawVersion.startsWith('rel-') ? rawVersion : `rel-${rawVersion}`,
      version: rawVersion.replace(/^rel-/, ''),
    };
  }
  if (fallbackRelease) {
    return {
      releaseId: fallbackRelease.id,
      version: fallbackRelease.version || String(fallbackRelease.id).replace(/^rel-/, ''),
    };
  }
  return { releaseId: '', version: '' };
}

/**
 * Masks sensitive fields on a canonical `EvidenceItem` when its classification
 * is protected (`trade_secret` or `privileged_review`), while ALWAYS keeping
 * the item visible in the evidence index.
 */
export function maskContractEvidence(item, ledgerEntries = null) {
  if (!item) return null;
  const isProtected = PROTECTED_CLASSIFICATIONS.includes(item.classification);
  const label = getClassificationLabel(item.classification);

  if (!isProtected) {
    return {
      ...item,
      classificationLabel: label,
      ...(Array.isArray(ledgerEntries) ? { ledger: ledgerEntries } : {}),
    };
  }

  return {
    ...item,
    title: NOTICES.PROTECTED_INDEX_MARKER,
    classificationLabel: NOTICES.PROTECTED_INDEX_MARKER,
    metadata: {},
    ...(Array.isArray(ledgerEntries) ? { ledger: [] } : {}),
  };
}

/**
 * Fetches all evidence items for a release across cursor pages.
 */
async function listAllReleaseEvidence(repo, releaseId, filters = {}) {
  const all = [];
  let cursor = null;
  do {
    const page = await repo.listEvidence({
      releaseId,
      source: filters.source,
      category: filters.category,
      classification: filters.classification,
      cursor,
      limit: 100,
    });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return all;
}

/**
 * Fetches all ledger entries for a single evidence item across cursor pages.
 */
async function listAllLedgerForEvidence(repo, evidenceId) {
  const all = [];
  let cursor = null;
  do {
    const page = await repo.listLedgerEntries({ evidenceId, cursor, limit: 100 });
    all.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return all.sort((a, b) => a.seq - b.seq);
}

/**
 * Computes dashboard counts for a live release from `repo`.
 */
async function computeLiveReleaseStats(repo, releaseId) {
  const [evidence, gaps, holds] = await Promise.all([
    listAllReleaseEvidence(repo, releaseId),
    repo.listGapsByRelease(releaseId),
    repo.listHolds(releaseId),
  ]);

  const evidenceByCategory = {};
  for (const cat of EVIDENCE_CATEGORIES) {
    evidenceByCategory[cat] = 0;
  }
  for (const item of evidence) {
    evidenceByCategory[item.category] = (evidenceByCategory[item.category] || 0) + 1;
  }

  const openGaps = gaps.filter((g) => g.status === 'open');
  const gapsBySeverity = { High: 0, Medium: 0, Low: 0 };
  for (const gap of openGaps) {
    const key = gap.severity === 'high' ? 'High' : gap.severity === 'medium' ? 'Medium' : 'Low';
    gapsBySeverity[key] += 1;
  }

  const activeHolds = holds.filter((h) => h.status === 'active').length;

  return {
    evidenceByCategory,
    gapsBySeverity,
    activeHolds,
    totalEvidence: evidence.length,
    openGaps: openGaps.length,
  };
}

/**
 * Returns true if the repository contains any live captured evidence, holds,
 * or bundles (so empty pre-sync release shells fall back cleanly to fixtures).
 */
async function hasAnyLiveRecords(repo) {
  const [evPage, holds, bundles] = await Promise.all([
    repo.listEvidence({ limit: 1 }),
    repo.listHolds(),
    repo.listBundles(),
  ]);
  return evPage.items.length > 0 || holds.length > 0 || bundles.length > 0;
}

/**
 * Creates live-storage resolver helpers bound to `repo` and `auditLogger`.
 */
export function createLiveResolverBridge({ repo, auditLogger }) {
  async function getLiveReleases() {
    const stored = await repo.listReleases();
    if (!stored.length || !(await hasAnyLiveRecords(repo))) return null;

    return Promise.all(
      stored.map(async (rel) => {
        const stats = await computeLiveReleaseStats(repo, rel.id);
        return {
          ...rel,
          version: rel.version || rel.id.replace(/^rel-/, ''),
          label: rel.label || `v${rel.version || rel.id.replace(/^rel-/, '')}`,
          name: rel.name || `Release v${rel.version || rel.id.replace(/^rel-/, '')}`,
          ...stats,
          isSample: false,
        };
      })
    );
  }

  async function getLiveReleaseSummary(payload) {
    const stored = await repo.listReleases();
    if (!stored.length || !(await hasAnyLiveRecords(repo))) return null;

    const ref = resolveReleaseRef(payload, stored[0]);
    const release = stored.find((r) => r.id === ref.releaseId || r.version === ref.version);
    if (!release) return null;

    const stats = await computeLiveReleaseStats(repo, release.id);
    return {
      ...release,
      version: release.version || release.id.replace(/^rel-/, ''),
      label: release.label || `v${release.version || release.id.replace(/^rel-/, '')}`,
      name: release.name || `Release v${release.version || release.id.replace(/^rel-/, '')}`,
      ...stats,
      isSample: false,
    };
  }

  async function getLiveEvidence(payload) {
    const stored = await repo.listReleases();
    if (!stored.length || !(await hasAnyLiveRecords(repo))) return null;

    const ref = resolveReleaseRef(payload, stored[0]);
    const filters = (payload && payload.filters) || {};
    const items = await listAllReleaseEvidence(repo, ref.releaseId, filters);
    return items.map((item) => maskContractEvidence(item));
  }

  async function getLiveEvidenceDetail(payload) {
    const id = payload && payload.id ? String(payload.id).trim() : '';
    if (!id) return null;
    const item = await repo.getEvidenceById(id);
    if (!item) return null;
    const ledger = await listAllLedgerForEvidence(repo, item.id);
    return maskContractEvidence(item, ledger);
  }

  async function getLiveGaps(payload) {
    const stored = await repo.listReleases();
    if (!stored.length || !(await hasAnyLiveRecords(repo))) return null;
    const ref = resolveReleaseRef(payload, stored[0]);
    return repo.listGapsByRelease(ref.releaseId);
  }

  async function acknowledgeLiveGap({ id, reason, actor, releaseId = null }) {
    const storedReleases = await repo.listReleases();
    if (!storedReleases.length) return null;

    const searchReleases = releaseId
      ? [releaseId]
      : storedReleases.map((r) => r.id);

    for (const relId of searchReleases) {
      const gap = await repo.getGap(relId, id);
      if (gap) {
        const updated = {
          ...gap,
          status: 'acknowledged',
          acknowledgeReason: reason,
          updatedAt: new Date().toISOString(),
        };
        await repo.upsertGap(updated);
        await auditLogger.record({
          action: 'acknowledge_gap',
          actor,
          targetId: gap.id,
          releaseId: relId,
          details: { ruleId: gap.ruleId, reasonLength: reason.length },
        });
        return updated;
      }
    }
    return null;
  }

  async function resolveLiveGap({ id, note, evidenceId, actor, releaseId = null }) {
    const storedReleases = await repo.listReleases();
    if (!storedReleases.length) return null;

    const searchReleases = releaseId
      ? [releaseId]
      : storedReleases.map((r) => r.id);

    for (const relId of searchReleases) {
      const gap = await repo.getGap(relId, id);
      if (gap) {
        const evidence = await repo.getEvidenceById(evidenceId);
        if (!evidence) {
          throw new Error('Selected evidence record was not found in the evidence checked.');
        }
        const updated = {
          ...gap,
          status: 'resolved',
          resolutionNote: note,
          resolvedEvidenceId: evidence.id,
          updatedAt: new Date().toISOString(),
        };
        await repo.upsertGap(updated);
        await auditLogger.record({
          action: 'resolve_gap',
          actor,
          targetId: gap.id,
          releaseId: relId,
          details: { ruleId: gap.ruleId, resolvedEvidenceId: evidence.id },
        });
        return updated;
      }
    }
    return null;
  }

  async function getLiveIssueEvidenceStatus(issueKey) {
    const stored = await repo.listReleases();
    if (!stored.length) return null;

    // Look up by direct id (`jira:<id>`) or scan Jira items for matching metadata.issueKey.
    let matched = await repo.getEvidenceBySourceId('jira', issueKey);
    if (!matched) {
      const allJira = [];
      let cursor = null;
      do {
        const page = await repo.listEvidence({ source: 'jira', cursor, limit: 100 });
        allJira.push(...page.items);
        cursor = page.nextCursor;
      } while (cursor);
      matched = allJira.find(
        (item) => item.sourceId === issueKey || (item.metadata && item.metadata.issueKey === issueKey)
      ) || null;
    }

    const releaseId = matched && matched.releaseIds && matched.releaseIds[0] ? matched.releaseIds[0] : null;
    const holds = releaseId ? await repo.listHolds(releaseId) : [];
    const activeHold = holds.find((h) => h.status === 'active') || null;
    const gaps = releaseId ? await repo.listGapsByRelease(releaseId) : [];
    const openGapsCount = gaps.filter(
      (g) => g.status === 'open' && (g.relatedIssueKey === issueKey || (matched && g.evidenceIds.includes(matched.id)))
    ).length;

    return {
      issueKey,
      status: matched ? (matched.contentHash ? 'hashed' : 'collected') : 'missing',
      captured: Boolean(matched),
      release: releaseId ? releaseId.replace(/^rel-/, '') : null,
      category: matched ? matched.category : 'Not found in the evidence checked',
      classification: matched ? getClassificationLabel(matched.classification) : 'None',
      hash: matched ? matched.contentHash : null,
      holdActive: Boolean(activeHold),
      holdName: activeHold ? activeHold.name : null,
      holdNote: NOTICES.HOLD_LIMITATION,
      openGapsCount,
      isSample: false,
    };
  }

  return {
    getLiveReleases,
    getLiveReleaseSummary,
    getLiveEvidence,
    getLiveEvidenceDetail,
    getLiveGaps,
    acknowledgeLiveGap,
    resolveLiveGap,
    getLiveIssueEvidenceStatus,
  };
}
