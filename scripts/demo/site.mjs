import { buildDataset, MARKER } from './dataset.mjs';

const adf = text => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
const html = text => text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const segment = value => encodeURIComponent(String(value));

/** Credentials stay in the calling process; they are never saved in state or logged. */
export function siteClient({ site, email, token, fetchImpl = fetch }) {
  const url = new URL(site);
  if (url.protocol !== 'https:' || !/^[a-z0-9-]+\.atlassian\.net$/.test(url.hostname) ||
      url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('Use the HTTPS origin of an atlassian.net site.');
  }
  if (!email || !token) throw new Error('Set ATLASSIAN_EMAIL and ATLASSIAN_API_TOKEN locally.');
  return async (method, path, body) => {
    if (!path.startsWith('/rest/api/3/') && !path.startsWith('/wiki/')) throw new Error('Unsupported API route.');
    // Do not automatically replay writes: a timeout may occur after creation.
    // The pending-operation journal below stops the next run for reconciliation.
    const response = await fetchImpl(new URL(path, url), {
      method, redirect: 'error', signal: AbortSignal.timeout(30000),
      headers: { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString('base64')}`,
        Accept: 'application/json', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!response.ok) throw new Error(`Atlassian ${method} ${path} returned HTTP ${response.status}; inspect the site and journal before retrying.`);
    return response.status === 204 ? null : response.json();
  };
}

export function newSiteState(config, runId) {
  if (!/^[a-z0-9-]{5,50}$/.test(runId)) throw new Error('Invalid demo run ID.');
  if (!/^[A-Z][A-Z0-9_]*$/.test(config.projectKey) || !/^\d+$/.test(config.spaceId) ||
      !/^\d+$/.test(config.taskTypeId) || !/^\d+$/.test(config.bugTypeId)) throw new Error('Project key and numeric space/issue-type IDs are required.');
  return { schemaVersion: 1, owner: MARKER, config, runId, resources: {}, pending: null, complete: false };
}

/** Each successful operation is checkpointed. A crash between server commit and
 * local checkpoint is deliberately NOT treated as a successful or safe retry. */
export async function seedSite(state, request, save) {
  if (state.owner !== MARKER || state.schemaVersion !== 1) throw new Error('Not an M2 demo journal.');
  if (state.pending) throw new Error('Uncertain operation in journal; reconcile it on the site before continuing.');
  if (state.phase === 'resetting') throw new Error('Finish the interrupted reset before seeding again.');
  const dataset = buildDataset();
  const { config, runId } = state;
  // Confluence scope is label-based rather than JQL-based. Give its release
  // labels the same run isolation as Jira so another rehearsal cannot leak in.
  const liveLabel = label => label.startsWith(`${MARKER}-`) ? label.replace(MARKER, runId) : label;
  const operation = async (key, fn) => {
    if (state.resources[key]) return state.resources[key];
    state.pending = { action: 'create', key }; await save(state);
    const value = await fn();
    state.resources[key] = value; state.pending = null; await save(state);
    return value;
  };
  for (const record of dataset.pages) {
    const key = `page:${record.sourceId}`;
    const page = await operation(key, async () => {
      const title = `[${runId}] ${record.title}`;
      const created = await request('POST', '/wiki/api/v2/pages', {
        spaceId: config.spaceId, status: 'current', title,
        body: { representation: 'storage', value: `<p>${html(record.description)}</p>` },
      });
      if (!/^\d+$/.test(String(created?.id))) throw new Error('Create page response has no valid ID; reconcile the journal.');
      return { id: String(created.id), title, kind: 'page' };
    });
    await operation(`labels:${record.sourceId}`, async () => {
      await request('POST', `/wiki/rest/api/content/${segment(page.id)}/label`,
        [...record.labels.map(liveLabel), runId].map(name => ({ prefix: 'global', name })));
      return { kind: 'step' };
    });
  }
  for (const record of dataset.issues) {
    const issue = await operation(`issue:${record.sourceId}`, async () => {
      const result = await request('POST', '/rest/api/3/issue', {
        fields: { project: { key: config.projectKey }, issuetype: { id: record.type === 'Bug' ? config.bugTypeId : config.taskTypeId },
          summary: `[${runId}] ${record.title}`, description: adf(record.description), labels: [...record.labels.map(liveLabel), runId] },
        update: { comment: [{ add: { body: adf(record.comment) } }] },
      });
      if (!/^\d+$/.test(String(result?.id)) || typeof result.key !== 'string') throw new Error('Create issue response has no valid identity; reconcile the journal.');
      return { id: String(result.id), key: result.key, kind: 'issue' };
    });
    const sourcePage = record.metadata.linkedEvidenceIds[0].split(':')[1];
    const page = state.resources[`page:${sourcePage}`];
    await operation(`link:${record.sourceId}`, async () => {
      await request('POST', `/rest/api/3/issue/${segment(issue.id)}/remotelink`, {
        globalId: `${runId}:${sourcePage}`, relationship: 'verified by',
        object: { url: `${config.site}/wiki/pages/viewpage.action?pageId=${page.id}`, title: page.title },
      });
      return { kind: 'step' };
    });
  }
  // IDs isolate successive rehearsals: preserved Forge evidence from a prior
  // demo must not silently become evidence for the next run.
  state.releases = dataset.releases.map(release => ({ ...release, id: `${release.id}-${runId}`,
    status: 'release_candidate', shippedAt: null, frozenAt: null,
    scope: { fixVersions: [], epics: [], labels: release.scope.labels.map(liveLabel),
      jql: `labels = "${runId}" AND labels = "${liveLabel(release.scope.labels[0])}"` } }));
  state.complete = true; await save(state);
  return state;
}

/** Reset only journaled records whose current site identity still matches.
 * Never delete by search, cascade subtasks, purge pages, or clear Forge storage. */
export async function resetSite(state, request, save) {
  if (state.owner !== MARKER || state.schemaVersion !== 1) throw new Error('Not an M2 demo journal.');
  if (state.pending) throw new Error('Uncertain operation in journal; reconcile it before reset.');
  const resources = Object.entries(state.resources).filter(([, r]) => ['issue', 'page'].includes(r.kind))
    .sort((a, b) => (a[1].kind === 'issue' ? 0 : 1) - (b[1].kind === 'issue' ? 0 : 1));
  // Validate every target before the first deletion. A 404 is not interpreted
  // as deletion, because Atlassian may also return it for inaccessible content.
  for (const [, record] of resources) {
    if (record.kind === 'issue') {
      const issue = await request('GET', `/rest/api/3/issue/${segment(record.id)}?fields=project,labels,subtasks`);
      if (issue.fields.project.key !== state.config.projectKey || !issue.fields.labels.includes(state.runId) || issue.fields.subtasks?.length) {
        throw new Error('Demo issue ownership changed or subtasks were added; reset refused.');
      }
    } else {
      const page = await request('GET', `/wiki/api/v2/pages/${segment(record.id)}`);
      if (String(page.spaceId) !== state.config.spaceId || page.title !== record.title || page.version.number !== 1) {
        throw new Error('Demo page was moved, renamed or edited; reset refused for manual review.');
      }
      const children = await request('GET', `/wiki/api/v2/pages/${segment(record.id)}/direct-children?limit=1`);
      if (!Array.isArray(children.results) || children.results.length) {
        throw new Error('Demo page has child content or its children could not be checked; reset refused.');
      }
    }
  }
  state.phase = 'resetting'; await save(state);
  for (const [key, record] of resources) {
    state.pending = { action: 'delete', key, id: record.id }; await save(state);
    await request('DELETE', record.kind === 'issue' ? `/rest/api/3/issue/${segment(record.id)}?deleteSubtasks=false` : `/wiki/api/v2/pages/${segment(record.id)}`);
    delete state.resources[key]; state.pending = null; await save(state);
  }
  state.resources = {}; state.complete = false; state.reset = true; state.phase = 'reset'; await save(state);
}
