import api, { route } from '@forge/api';

const headers = { headers: { Accept: 'application/json' } };

async function readJson(response) {
  // A 404 can also mean permission denied. Only product deletion events may
  // mark evidence deleted; API failures leave existing evidence untouched.
  if (!response.ok) throw new Error(`Confluence HTTP ${response.status}`);
  return response.json();
}

async function collectPages(requestPage) {
  const results = [];
  const seen = new Set();
  let cursor = '';
  do {
    const response = await requestPage(cursor);
    const page = await readJson(response);
    results.push(...(page.results ?? []));
    const link = response.headers?.get('link');
    const next = page._links?.next || link?.match(/<([^>]+)>;\s*rel="?next"?/)?.[1];
    if (!next) return results;
    // Extract only the cursor: never fetch a server-provided arbitrary URL.
    cursor = new URL(next, 'https://confluence.invalid').searchParams.get('cursor');
    if (!cursor || seen.has(cursor)) throw new Error('Confluence pagination did not advance');
    seen.add(cursor);
  } while (cursor);
  return results;
}

/** Product-event collector; app context is not suitable for unguarded UI calls. */
export async function cf(id) {
  const client = api.asApp();
  const page = await readJson(await client.requestConfluence(
    route`/wiki/api/v2/pages/${id}?body-format=storage`, headers,
  ));
  const labels = await collectPages(cursor => client.requestConfluence(
    route`/wiki/api/v2/pages/${id}/labels?limit=250&cursor=${cursor}`, headers,
  ));
  const versions = await collectPages(cursor => client.requestConfluence(
    route`/wiki/api/v2/pages/${id}/versions?limit=250&cursor=${cursor}`, headers,
  ));
  const body = {
    id: page.id, title: page.title, status: page.status, spaceId: page.spaceId,
    parentId: page.parentId ?? null, authorId: page.authorId ?? null,
    createdAt: page.createdAt, version: page.version?.number ?? null,
    versionAt: page.version?.createdAt ?? null, body: page.body?.storage?.value ?? '',
    labels: labels.map(label => label.name).sort(),
    versions: versions.map(version => ({
      n: version.number, at: version.createdAt, by: version.authorId ?? null, msg: version.message ?? '',
    })).sort((a, b) => a.n - b.n),
  };
  return {
    b: body,
    i: {
      id: `confluence:${body.id}`, source: 'confluence', sourceId: String(body.id),
      category: 'Design and architecture', title: body.title,
      url: `/wiki/pages/viewpage.action?pageId=${body.id}`,
      snapshotRef: '', classification: 'none', holdIds: [], releaseIds: [],
      metadata: { spaceId: body.spaceId, pageVersion: body.version, labels: body.labels },
    },
  };
}
