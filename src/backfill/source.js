import api, { route } from '@forge/api';
import { requestJson } from '../collectors/request.js';
import { quote } from './scope.js';

export function createScopeSource() {
  return {
    async isPageInSpaces(pageId, spaces, options) {
      if (!/^\d+$/.test(pageId)) throw new Error('Invalid Confluence page ID.');
      const cql = `type = page AND id = ${pageId} AND space in (${spaces.map(quote).join(', ')})`;
      const result = await requestJson(() => api.asApp().requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&limit=1`,
      ), options);
      return result.results?.some(page => String(page.id) === pageId) === true;
    },
    async siteUrl(options) {
      const info = await requestJson(() => api.asApp().requestJira(route`/rest/api/3/serverInfo`), options);
      return info.baseUrl;
    },
    async jiraPage(jql, token, options) {
      const body = { jql, maxResults: 20, fields: ['id', 'key'], ...(token ? { nextPageToken: token } : {}) };
      const result = await requestJson(() => api.asApp().requestJira(route`/rest/api/3/search/jql`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body),
      }), options);
      if (result.isLast === false && !result.nextPageToken) throw new Error('Jira search omitted its continuation token.');
      return { refs: (result.issues ?? []).map(issue => ({ source: 'jira', id: String(issue.id), key: issue.key })),
        nextToken: result.isLast ? null : result.nextPageToken ?? null };
    },
    async confluencePage(cql, token, options) {
      const result = await requestJson(() => api.asApp().requestConfluence(
        route`/wiki/rest/api/content/search?cql=${cql}&limit=20&cursor=${token ?? ''}`,
      ), options);
      const next = result._links?.next;
      const cursor = next ? new URL(next, 'https://confluence.invalid').searchParams.get('cursor') : null;
      if (next && !cursor) throw new Error('Confluence search omitted its continuation cursor.');
      return { refs: (result.results ?? []).map(page => ({ source: 'confluence', id: String(page.id) })), nextToken: cursor };
    },
  };
}
