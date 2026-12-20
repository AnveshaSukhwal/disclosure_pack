import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConfluenceClient, createJiraClient, RestError, type ProductRequest } from './rest-client';
import type { ConfluencePageResults, ConfluencePageVersion, ConfluenceVersionDetails, JiraIssue, JiraRemoteLink } from './rest-types';
import linked from './samples/jira-linked-commented-issue.json';
import wontfix from './samples/jira-wontfix-issue.json';
import links from './samples/jira-remotelink.json';
import versions from './samples/confluence-page-versions.json';
import version from './samples/confluence-page-v1.json';

// Assignments deliberately exercise the compiler against every supplied sample.
const issues: JiraIssue[] = [linked, wontfix];
const remoteLinks: JiraRemoteLink[] = links;
const pageVersions: ConfluencePageResults<ConfluencePageVersion> = versions;
const versionDetails: ConfluenceVersionDetails = version;

function mock(responses: Array<{ body?: unknown; status?: number; headers?: Record<string, string> }>) {
    const paths: string[] = [];
    const request: ProductRequest = async (path, init) => {
        paths.push(path);
        assert.equal(init?.method, 'GET');
        assert.equal(init?.headers?.Accept, 'application/json');
        const result = responses.shift();
        assert.ok(result, 'Unexpected additional request');
        return {
            status: result.status ?? 200,
            headers: new Headers(result.headers),
            json: async () => result.body,
        };
    };
    return { paths, request };
}

async function collect<T>(iterable: AsyncIterable<T>): Promise<T[]> {
    const result: T[] = [];
    for await (const item of iterable) result.push(item);
    return result;
}

test('sample responses retain their wire shapes and endpoint identities', async () => {
    const jira = mock([{ body: issues[0] }, { body: issues[1] }, { body: remoteLinks }]);
    const client = createJiraClient(jira.request);
    assert.deepEqual(await client.getIssue('SCRUM-4', { expand: ['changelog'] }), linked);
    assert.deepEqual(await client.getIssue('SCRUM-2'), wontfix);
    assert.deepEqual(await client.getRemoteLinks('SCRUM-4'), links);
    assert.deepEqual(jira.paths, ['/rest/api/3/issue/SCRUM-4?expand=changelog', '/rest/api/3/issue/SCRUM-2', '/rest/api/3/issue/SCRUM-4/remotelink']);
    const confluence = mock([{ body: pageVersions }, { body: versionDetails }, { body: { id: '786433', title: 'Release' } }]);
    const pages = createConfluenceClient(confluence.request);
    assert.deepEqual((await pages.versionsPage('786433')).results, versions.results);
    assert.deepEqual(await pages.getVersionDetails('786433', 1), version);
    await pages.getPage('786433', { version: 1, bodyFormat: 'storage' });
    assert.deepEqual(confluence.paths, ['/wiki/api/v2/pages/786433/versions?limit=100', '/wiki/api/v2/pages/786433/versions/1', '/wiki/api/v2/pages/786433?version=1&body-format=storage']);
});

test('enhanced JQL search continues through short/empty pages using opaque tokens only', async () => {
    const transport = mock([
        { body: { issues: [issues[0]], nextPageToken: 'a+/= &' } },
        { body: { issues: [], nextPageToken: 'b', isLast: false } },
        { body: { issues: [issues[1]], isLast: true } },
    ]);
    const result = await collect(createJiraClient(transport.request).searchPages({ jql: 'project = SCRUM', fields: ['summary', 'comment'] }));
    assert.equal(result.length, 3);
    for (const path of transport.paths) {
        const url = new URL(path, 'https://example.invalid');
        assert.equal(url.pathname, '/rest/api/3/search/jql');
        assert.equal(url.searchParams.get('jql'), 'project = SCRUM');
        assert.equal(url.searchParams.get('fields'), 'summary,comment');
        assert.equal(url.searchParams.has('startAt'), false);
    }
    assert.equal(new URL(transport.paths[1], 'https://example.invalid').searchParams.get('nextPageToken'), 'a+/= &');
});

test('pagination detects cycles, missing tokens, page budgets, and respects early exit', async () => {
    for (const response of [
        { issues: [], nextPageToken: 'same' },
        { issues: [], isLast: false },
    ]) {
        const transport = mock([{ body: response }]);
        await assert.rejects(collect(createJiraClient(transport.request).searchPages({ jql: 'project = X', nextPageToken: 'same' })), /continuation/);
        assert.equal(transport.paths.length, 1);
    }
    const limited = mock([{ body: { issues: [], nextPageToken: 'next' } }]);
    await assert.rejects(collect(createJiraClient(limited.request).searchPages({ jql: 'project = X' }, { maxPages: 1 })), /maxPages/);
    const lazy = mock([{ body: { issues: [], nextPageToken: 'next' } }]);
    for await (const _page of createJiraClient(lazy.request).searchPages({ jql: 'project = X' })) break;
    assert.equal(lazy.paths.length, 1);
});

test('comments and changelogs use actual returned counts, not requested sizes', async () => {
    for (const kind of ['comments', 'changelog'] as const) {
        const key = kind === 'comments' ? 'comments' : 'values';
        const transport = mock([
            { body: { [key]: [{ id: '1' }], startAt: 0, total: 2, maxResults: 100 } },
            { body: { [key]: [{ id: '2' }], startAt: 1, total: 2, maxResults: 100 } },
        ]);
        const client = createJiraClient(transport.request);
        const result = kind === 'comments' ? await collect(client.commentsPages('X-1')) : await collect(client.changelogPages('X-1'));
        assert.equal(result.length, 2);
        assert.match(transport.paths[1], /startAt=1/);
    }
    const stuck = mock([{ body: { comments: [], startAt: 0, total: 1, maxResults: 100 } }]);
    await assert.rejects(collect(createJiraClient(stuck.request).commentsPages('X-1')), /no progress/);
});

test('Confluence follows Link and _links.next cursors without following external URLs', async () => {
    const transport = mock([
        { body: { results: [], _links: { next: '?cursor=ignored' } }, headers: { Link: '</wiki/api/v2/pages/1/versions?cursor=a%2B%2F%3D>; rel="next", </previous>; rel="prev"' } },
        { body: { results: [], _links: { next: 'https://external.invalid/api/v2/pages/1/versions?cursor=b' } } },
        { body: pageVersions },
    ]);
    assert.equal((await collect(createConfluenceClient(transport.request).versionsPages('1'))).length, 3);
    assert.equal(transport.paths[1], '/wiki/api/v2/pages/1/versions?cursor=a%2B%2F%3D&limit=100');
    assert.equal(transport.paths[2], '/wiki/api/v2/pages/1/versions?cursor=b&limit=100');
    const cycle = mock([{ body: { results: [], _links: { next: '?cursor=same' } } }]);
    await assert.rejects(collect(createConfluenceClient(cycle.request).versionsPages('1', { cursor: 'same' })), /repeated/);
});

test('429 retries honor seconds and HTTP-date Retry-After; fallback is exponential', async () => {
    for (const factory of [createJiraClient, createConfluenceClient]) {
        const transport = mock([
            { status: 429, headers: { 'Retry-After': '2' } },
            { status: 429, headers: { 'Retry-After': 'Thu, 01 Jan 1970 00:00:03 GMT' } },
            { status: 429, headers: { 'Retry-After': 'invalid' } },
            { body: {} },
        ]);
        const delays: number[] = [];
        const client = factory(transport.request, { now: () => 0, random: () => 1, sleep: async ms => { delays.push(ms); } });
        if ('getIssue' in client) await client.getIssue('X-1');
        else await client.getPage('1');
        assert.deepEqual(delays, [2000, 3000, 4000]);
        assert.equal(new Set(transport.paths).size, 1);
    }
});

test('retry exhaustion, wait budget, and non-429 statuses surface structured errors', async () => {
    for (const status of [401, 403, 404, 500]) {
        const transport = mock([{ status }]);
        await assert.rejects(createJiraClient(transport.request).getIssue('X'), (error: unknown) => error instanceof RestError && error.status === status);
        assert.equal(transport.paths.length, 1);
    }
    const exhausted = mock([{ status: 429 }, { status: 429 }]);
    await assert.rejects(createJiraClient(exhausted.request, { maxRetries: 1, sleep: async () => {} }).getIssue('X'), { status: 429 });
    assert.equal(exhausted.paths.length, 2);
    const long = mock([{ status: 429, headers: { 'Retry-After': '3600' } }]);
    await assert.rejects(createJiraClient(long.request, { sleep: async () => assert.fail('Must not retry early') }).getIssue('X'), { status: 429, retryAfter: '3600' });
});

test('IDs and query strings are encoded and invalid pagination is rejected locally', async () => {
    const transport = mock([{ body: {} }]);
    await createJiraClient(transport.request).getIssue('X/1?x=2');
    assert.equal(transport.paths[0], '/rest/api/3/issue/X%2F1%3Fx%3D2');
    await assert.rejects(createJiraClient(transport.request).commentsPage('X', { startAt: -1 }), RangeError);
    await assert.rejects(createConfluenceClient(transport.request).getVersionDetails('1', 0), RangeError);
});
