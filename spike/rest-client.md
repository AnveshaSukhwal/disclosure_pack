# Typed product REST wrappers

`rest-types.ts` models the five JSON files in `samples/`. `rest-client.ts` provides
read-only Jira v3 and Confluence v2 clients with injected Forge bridge transports.
No new runtime dependencies or manifest changes are needed. The manifest already
declares `read:jira-work` and `read:page:confluence`.

```ts
import { requestJira, requestConfluence } from '@forge/bridge';
import { createJiraClient, createConfluenceClient } from './rest-client';

const jira = createJiraClient(requestJira);
const confluence = createConfluenceClient(requestConfluence);

for await (const page of jira.searchPages({
    jql: 'project = SCRUM AND fixVersion = "2.4"',
    fields: ['summary', 'issuetype', 'labels', 'resolution', 'fixVersions'],
})) {
    for (const issue of page.issues) {
        // Send each issue to the collector's mapping layer.
        console.log(issue.id);
    }
}

const issue = await jira.getIssue('SCRUM-4', { expand: ['changelog'] });
const remoteLinks = await jira.getRemoteLinks('SCRUM-4');
for await (const page of jira.commentsPages('SCRUM-4')) {
    // page.comments contains one batch of comments.
}
for await (const page of jira.changelogPages('SCRUM-4')) {
    // page.values contains one batch of history; expanded history can be truncated.
}
const page = await confluence.getPage('786433', { bodyFormat: 'storage' });
const historicalPage = await confluence.getPage('786433', { version: 1, bodyFormat: 'storage' });
const versionDetails = await confluence.getVersionDetails('786433', 1);
for await (const batch of confluence.versionsPages('786433')) {
    // batch.results contains versions; batch.nextCursor can be checkpointed.
}
```

Use these factories inside a Forge UI context where the corresponding product
bridge is available; the bridge runs with the current user's permissions. Backend
resolvers/triggers need a separate `@forge/api` adapter using safe `route` paths and
the appropriate authorization context. Do not pass these string paths directly to
the backend SDK or import `@forge/bridge` into a resolver.

| Operation | Single-page/read method | Pagination helper |
| --- | --- | --- |
| Enhanced JQL search | `searchPage(options)` | `searchPages(options, { maxPages })` |
| Issue details | `getIssue(id, { fields, expand })` | — |
| Issue comments | `commentsPage(id, { startAt, maxResults })` | `commentsPages` |
| Issue changelog | `changelogPage(id, { startAt, maxResults })` | `changelogPages` |
| Remote issue links | `getRemoteLinks(id)` | Unpaginated API |
| Current/historical page | `getPage(id, { version, bodyFormat })` | — |
| Page versions | `versionsPage(id, { cursor, limit })` | `versionsPages` |
| Version metadata | `getVersionDetails(id, version)` | — |

Jira search exclusively calls `/rest/api/3/search/jql`. It sends `nextPageToken`
unchanged and never uses offset paging for search. Explicitly request fields:
enhanced search defaults to IDs only. Comments/history use offsets based on actual
returned counts. Confluence extracts cursors from `Link: ... rel="next"`, falling
back to `_links.next`, and reconstructs the original endpoint with that cursor.
It never follows arbitrary response URLs. Iterators stop at the API's final page,
support early exit, and throw on repeated continuations or a page budget overrun
(10,000 pages by default). Single-page calls expose checkpoints for resuming work.

Both clients retry only HTTP 429, up to three retries per request by default.
They honor numeric and HTTP-date `Retry-After`, with exponential backoff and jitter
when needed. Defaults: 1-second initial backoff, 30-second backoff cap, and a
60-second total sleep budget. A server-requested delay exceeding the budget throws
`RestError` rather than retrying early. Pass retry options as the factory's second
argument. `RestError.status` and `.retryAfter` let the collector handle or defer
failures. HTTP 403/404 are surfaced and are not proof of deletion. Network and JSON
parsing errors propagate unchanged.

Types preserve nulls, optional/private user fields, and partial issue projections.
Unknown custom fields and empty attachment/worklog samples remain `unknown` until
their schemas are available. Types are not runtime JSON validators. In particular,
`confluence-page-v1.json` describes version metadata, not a page body; the full page
type is supplemented from the REST reference. These wrappers fetch raw data and
do not implement the collector or its storage boundary.

Run `npm run test:rest` and `npm run typecheck` from `spike/`. The test suite checks
sample compatibility, request paths, pagination, retry timing/budgets, and errors
without contacting a tenant. `npm test` also runs the existing classifier tests.

References checked for this implementation:

- [Forge requestJira](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestJira/)
- [Forge requestConfluence](https://developer.atlassian.com/platform/forge/apis-reference/ui-api-bridge/requestConfluence/)
- [Jira enhanced search](https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-issue-search/)
- [Jira rate limiting](https://developer.atlassian.com/cloud/jira/platform/rate-limiting/)
- [Confluence v2 versions](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-version/)
- [Confluence v2 pages](https://developer.atlassian.com/cloud/confluence/rest/v2/api-group-page/)
