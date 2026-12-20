/** Quote user-configured values as JQL/CQL string literals, never query syntax. */
export function quote(value) {
  if (typeof value !== 'string' || !value.trim() || /[\r\n\u0000]/.test(value)) throw new Error('Invalid release selector.');
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function buildReleaseQueries(release, settings = {}) {
  if (!release || typeof release !== 'object') throw new Error('A release record is required.');
  const scope = release.scope ?? {};
  const clauses = [];
  const clause = (field, values) => values?.length ? `${field} in (${values.map(quote).join(', ')})` : null;
  if (scope.jql) {
    // Arbitrary JQL overrides are deliberate admin input, not source text.
    // Refuse ORDER BY here so the project's allowlist always wraps the filter.
    if (/\border\s+by\b/i.test(scope.jql)) throw new Error('Scope JQL must omit ORDER BY.');
    clauses.push(`(${scope.jql})`);
  } else {
    clauses.push(clause('fixVersion', scope.fixVersions), clause('parent', scope.epics),
      clause('key', scope.epics), clause('labels', scope.labels));
  }
  const populated = clauses.filter(Boolean);
  if (!populated.length) throw new Error('Release scope is empty; refusing an unbounded backfill.');
  const projects = settings.scopeRules?.includeJiraProjects ?? [];
  if (!projects.length) throw new Error('Configure at least one allowed Jira project before backfill.');
  const jira = `${clause('project', projects)} AND (${populated.join(' OR ')}) ORDER BY key ASC`;
  const spaces = settings.scopeRules?.includeConfluenceSpaces ?? [];
  const confluence = scope.labels?.length
    ? `type = page AND ${clause('label', scope.labels)}${spaces.length ? ` AND ${clause('space', spaces)}` : ''}`
    : null;
  return { jira, confluence };
}

/** Extract IDs only from same-site URLs. Remote links never cause external fetches. */
export function linkedPages(remoteLinks, siteUrl) {
  if (!siteUrl) return [];
  const base = new URL(siteUrl);
  return [...new Set((remoteLinks ?? []).flatMap(link => {
    try {
      const url = new URL(link.url, base);
      if (url.origin !== base.origin || url.username || url.password) return [];
      const id = url.pathname.match(/\/pages\/(\d+)(?:\/|$)/)?.[1] ??
        (url.pathname === '/wiki/pages/viewpage.action' ? url.searchParams.get('pageId') : null);
      return id && /^\d+$/.test(id) ? [id] : [];
    } catch { return []; }
  }))];
}
