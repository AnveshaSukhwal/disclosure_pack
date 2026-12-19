// Converts Contracts v1 entities into the shapes the UI components use.
// Every adapter passes through data that is not in contract shape, so the
// current fixtures keep working unchanged.

const SOURCE_LABELS = { jira: 'Jira', confluence: 'Confluence', external: 'Bitbucket' };
const RELEASE_STATUS_LABELS = {
  in_review: 'In readiness review',
  release_candidate: 'Release candidate',
  shipped: 'Shipped',
  archived: 'Archived',
};
const BUNDLE_STATUS_LABELS = {
  queued: 'Queued',
  in_progress: 'In progress',
  completed: 'Generated',
  failed: 'Failed',
};

const capitalize = (v) =>
  typeof v === 'string' && v ? v.charAt(0).toUpperCase() + v.slice(1) : v;
const versionFromReleaseId = (id) =>
  typeof id === 'string' ? id.replace(/^rel-/, '') : id;
const formatDate = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

export const unwrapList = (res) =>
  Array.isArray(res) ? res : res && Array.isArray(res.items) ? res.items : [];

// Request helpers: send both keys until M1 confirms which one the resolvers read.
export const releaseArgs = (version) => ({ version, releaseId: `rel-${version}` });

export function filtersToContract(filters = {}) {
  const out = { ...filters };
  if (out.source && out.source !== 'All') {
    const s = String(out.source).toLowerCase();
    out.source = s === 'bitbucket' ? 'external' : s;
  }
  return out;
}

export function releaseToUi(r) {
  if (!r || !RELEASE_STATUS_LABELS[r.status]) return r;
  return { ...r, status: RELEASE_STATUS_LABELS[r.status] };
}

function ledgerToHistory(entries) {
  if (!Array.isArray(entries)) return [];
  return entries.map((e) =>
    typeof e === 'string'
      ? e
      : `${capitalize(e.event)} on ${formatDate(e.timestamp)}${
          e.details && e.details.contentHash ? ` (hash ${e.details.contentHash})` : ''
        }`
  );
}

export function evidenceToUi(item, fallbackVersion) {
  if (!item || !('contentHash' in item)) return item;
  return {
    id: item.id, // contract id, used for getEvidenceDetail calls
    sourceId: item.sourceId,
    release: fallbackVersion || versionFromReleaseId((item.releaseIds || [])[0]),
    title: item.title,
    source: SOURCE_LABELS[item.source] || item.source,
    category: item.category,
    classification: item.classificationLabel || item.classification,
    classificationCode: item.classification,
    status: item.contentHash ? 'hashed' : 'collected',
    hash: item.contentHash,
    algorithm: item.hashAlgorithm,
    capturedAt: item.capturedAt,
    updatedAt: item.updatedAt,
    url: item.url,
    holdIds: item.holdIds || [],
    deletedInSource: item.deletedInSource,
    history: ledgerToHistory(item.history || item.ledger),
    isSample: item.isSample,
  };
}

export function gapToUi(gap) {
  if (!gap || !('ruleId' in gap)) return gap;
  const version = versionFromReleaseId(gap.releaseId);
  const first = (gap.evidenceIds || [])[0] || null;
  return {
    ...gap,
    release: version,
    severity: capitalize(gap.severity),
    status: capitalize(gap.status),
    relatedEvidenceId: first,
    relatedEvidenceLabel: gap.relatedIssueKey || first || `Release v${version}`,
  };
}

export function holdToUi(hold) {
  if (!hold || !hold.scope || typeof hold.scope !== 'object') return hold;
  const s = hold.scope;
  const version = versionFromReleaseId(s.releaseId);
  let scopeType = 'release';
  let scope = `Release v${version}`;
  let query = '';
  if (s.type === 'jql') {
    scopeType = 'query';
    scope = s.jql;
    query = s.jql;
  } else if (s.type === 'label') {
    scopeType = 'label';
    scope = `label = ${s.label}`;
    query = scope;
  }
  return {
    ...hold,
    scope,
    scopeType,
    release: s.type === 'release' ? version : null,
    query,
    status: capitalize(hold.status),
    createdAt: formatDate(hold.createdAt),
    releasedAt: formatDate(hold.releasedAt),
    note: hold.limitationNotice || hold.note,
  };
}

// Assumes the form sends name, reason, scopeType, release and query. Check the field names.
export function holdInputToContract(p) {
  if (!p || (p.scope && typeof p.scope === 'object')) return p;
  const type = p.scopeType === 'query' ? 'jql' : p.scopeType || 'release';
  return {
    ...p,
    scope: {
      type,
      releaseId: type === 'release' ? `rel-${p.release || p.version}` : null,
      jql: type === 'jql' ? p.query || p.scope : null,
      label: type === 'label' ? p.query || p.scope : null,
    },
  };
}

export function bundleToUi(b) {
  if (!b || !b.counts) return b;
  return {
    ...b,
    release: versionFromReleaseId(b.releaseId),
    statusCode: b.status,
    status: BUNDLE_STATUS_LABELS[b.status] || b.status,
    evidenceCount: b.counts.evidenceItems,
    openGapsCount: b.counts.openGaps,
    activeHoldsCount: b.counts.activeHolds,
    protectedCount: b.counts.protectedItems,
    bundleHash: b.manifestHash,
    artifacts: b.artifacts || null,
  };
}

export function summaryToUi(s) {
  if (!s || typeof s !== 'object' || !s.gaps || Array.isArray(s.gaps)) return s;
  return {
    ...s,
    gaps: Object.fromEntries(Object.entries(s.gaps).map(([k, v]) => [capitalize(k), v])),
  };
}