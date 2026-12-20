import type {
    ConfluenceBodyFormat, ConfluencePage, ConfluencePageResults, ConfluencePageVersion,
    ConfluenceVersionDetails, JiraChangelogPage, JiraCommentsPage, JiraIssue,
    JiraOffsetPage, JiraRemoteLink, JiraSearchPage,
} from './rest-types';

/** Structural subset of fetch, implemented by both Forge bridge request functions.
 * Inject requestJira/requestConfluence from @forge/bridge in a UI Kit context.
 * No credentials, globals, storage, or Node-only APIs are used here.
 */
export type ProductRequest = (path: string, init?: {
    method?: 'GET';
    headers?: Record<string, string>;
}) => Promise<{
    status: number;
    headers: { get(name: string): string | null };
    json(): Promise<unknown>;
}>;

export interface RetryOptions {
    maxRetries?: number;
    baseDelayMs?: number;
    maxDelayMs?: number;
    /** Total permitted sleep per request; exceeding it returns the original 429. */
    maxWaitMs?: number;
    sleep?: (ms: number) => Promise<void>;
    now?: () => number;
    random?: () => number;
}

export class RestError extends Error {
    constructor(public readonly status: number, public readonly retryAfter: string | null) {
        // Avoid putting issue content, JQL, or tenant URLs into logs by default.
        super(`Atlassian REST request failed (HTTP ${status})`);
        this.name = 'RestError';
    }
}

function nonNegative(value: number, name: string): number {
    if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative integer`);
    return value;
}

function positive(value: number, name: string): number {
    nonNegative(value, name);
    if (value === 0) throw new RangeError(`${name} must be positive`);
    return value;
}

function retryAfterMs(value: string | null, now: number): number | undefined {
    if (!value?.trim()) return undefined;
    const seconds = Number(value);
    if (Number.isFinite(seconds)) return seconds >= 0 ? seconds * 1000 : undefined;
    const date = Date.parse(value);
    return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

function createGet(request: ProductRequest, options: RetryOptions) {
    const maxRetries = nonNegative(options.maxRetries ?? 3, 'maxRetries');
    const baseDelayMs = positive(options.baseDelayMs ?? 1000, 'baseDelayMs');
    const maxDelayMs = positive(options.maxDelayMs ?? 30000, 'maxDelayMs');
    const maxWaitMs = nonNegative(options.maxWaitMs ?? 60000, 'maxWaitMs');
    const sleep = options.sleep ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
    const now = options.now ?? Date.now;
    const random = options.random ?? Math.random;

    return async function get<T>(path: string): Promise<{ data: T; link: string | null }> {
        let waited = 0;
        for (let attempt = 0; ; attempt++) {
            const response = await request(path, { method: 'GET', headers: { Accept: 'application/json' } });
            if (response.status >= 200 && response.status < 300) {
                return { data: await response.json() as T, link: response.headers.get('Link') };
            }
            const retryAfter = response.headers.get('Retry-After');
            const error = new RestError(response.status, retryAfter);
            // Retrying is restricted to 429 responses on these read-only calls.
            // In particular, 403/404 are surfaced, never interpreted as deletion.
            if (response.status !== 429 || attempt >= maxRetries) throw error;
            const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** Math.min(attempt, 30));
            const jittered = backoff * (0.5 + random() * 0.5);
            const delay = Math.ceil(Math.max(jittered, retryAfterMs(retryAfter, now()) ?? 0));
            // Never cap a server's Retry-After and retry early. Also avoid the
            // setTimeout overflow that would turn a very long delay into 1 ms.
            if (delay > maxWaitMs - waited || delay > 2147483647) throw error;
            await sleep(delay);
            waited += delay;
        }
    };
}

function pathWithQuery(path: string, values: Record<string, string | number | undefined>): string {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(values)) {
        if (value !== undefined) query.set(key, String(value));
    }
    return query.size ? `${path}?${query}` : path;
}

function segment(value: string): string {
    if (!value || value === '.' || value === '..') throw new Error('A non-empty resource ID is required');
    return encodeURIComponent(value);
}

export interface PaginationOptions { maxPages?: number }
export interface JiraIssueOptions { fields?: string[]; expand?: string[] }
export interface JiraSearchOptions extends JiraIssueOptions {
    jql: string;
    nextPageToken?: string;
    maxResults?: number;
}
export interface JiraOffsetOptions { startAt?: number; maxResults?: number }
export interface ConfluenceListOptions { cursor?: string; limit?: number }

/** Shared lazy paginator. Consumers may break early; no further request is made.
 * Single-page functions expose continuation metadata for persisted checkpoints.
 * Repeated cursors and page budgets throw instead of silently truncating evidence.
 */
async function* pages<P, C extends string | number>(
    initial: C | undefined,
    fetchPage: (cursor: C | undefined) => Promise<P>,
    next: (page: P, current: C | undefined) => C | undefined,
    options: PaginationOptions,
): AsyncGenerator<P> {
    const maxPages = positive(options.maxPages ?? 10000, 'maxPages');
    const seen = new Set<C>();
    let cursor = initial;
    for (let count = 0; count < maxPages; count++) {
        if (cursor !== undefined) {
            if (seen.has(cursor)) throw new Error('Pagination returned a repeated continuation');
            seen.add(cursor);
        }
        const page = await fetchPage(cursor);
        yield page;
        cursor = next(page, cursor);
        if (cursor === undefined) return;
    }
    throw new Error('Pagination exceeded maxPages; use the last page continuation to resume');
}

function nextOffset(page: JiraOffsetPage, count: number, current: number): number | undefined {
    if (page.startAt !== current) throw new Error('Unexpected Jira page offset');
    const next = page.startAt + count;
    if (page.isLast === true || next >= page.total) return undefined;
    if (!count) throw new Error('Jira pagination made no progress');
    return next;
}

export function createJiraClient(requestJira: ProductRequest, retry: RetryOptions = {}) {
    const get = createGet(requestJira, retry);
    const issuePath = (id: string) => `/rest/api/3/issue/${segment(id)}`;

    async function getIssue(id: string, options: JiraIssueOptions = {}): Promise<JiraIssue> {
        return (await get<JiraIssue>(pathWithQuery(issuePath(id), {
            fields: options.fields?.join(','), expand: options.expand?.join(','),
        }))).data;
    }

    async function searchPage(options: JiraSearchOptions): Promise<JiraSearchPage> {
        return (await get<JiraSearchPage>(pathWithQuery('/rest/api/3/search/jql', {
            jql: options.jql, nextPageToken: options.nextPageToken,
            maxResults: positive(options.maxResults ?? 100, 'maxResults'),
            fields: options.fields?.join(','), expand: options.expand?.join(','),
        }))).data;
    }

    function searchPages(options: JiraSearchOptions, pagination: PaginationOptions = {}) {
        return pages(options.nextPageToken, token => searchPage({ ...options, nextPageToken: token }), page => {
            if (page.isLast === true) return undefined;
            if (!page.nextPageToken && page.isLast === false) throw new Error('Jira search omitted its continuation token');
            return page.nextPageToken || undefined;
        }, pagination);
    }

    async function commentsPage(id: string, options: JiraOffsetOptions = {}): Promise<JiraCommentsPage> {
        return (await get<JiraCommentsPage>(pathWithQuery(`${issuePath(id)}/comment`, {
            startAt: nonNegative(options.startAt ?? 0, 'startAt'),
            maxResults: positive(options.maxResults ?? 100, 'maxResults'),
        }))).data;
    }

    async function changelogPage(id: string, options: JiraOffsetOptions = {}): Promise<JiraChangelogPage> {
        return (await get<JiraChangelogPage>(pathWithQuery(`${issuePath(id)}/changelog`, {
            startAt: nonNegative(options.startAt ?? 0, 'startAt'),
            maxResults: positive(options.maxResults ?? 100, 'maxResults'),
        }))).data;
    }

    return {
        getIssue, searchPage, searchPages, commentsPage, changelogPage,
        commentsPages(id: string, options: JiraOffsetOptions = {}, pagination: PaginationOptions = {}) {
            return pages(options.startAt ?? 0, startAt => commentsPage(id, { ...options, startAt }),
                (page, current) => nextOffset(page, page.comments.length, current ?? 0), pagination);
        },
        changelogPages(id: string, options: JiraOffsetOptions = {}, pagination: PaginationOptions = {}) {
            return pages(options.startAt ?? 0, startAt => changelogPage(id, { ...options, startAt }),
                (page, current) => nextOffset(page, page.values.length, current ?? 0), pagination);
        },
        async getRemoteLinks(id: string): Promise<JiraRemoteLink[]> {
            // This endpoint returns an array and does not offer pagination.
            return (await get<JiraRemoteLink[]>(`${issuePath(id)}/remotelink`)).data;
        },
    };
}

export type ConfluenceCursorPage<T> = ConfluencePageResults<T> & { nextCursor?: string };

function confluenceCursor(link: string | null, bodyNext: string | undefined): string | undefined {
    // Link is authoritative; _links.next supports responses without that header.
    let next = bodyNext;
    for (const match of (link ?? '').matchAll(/<([^>]+)>\s*;([^<>]*)/g)) {
        const rel = /\brel\s*=\s*(?:"([^"]+)"|([^;,\s]+))/i.exec(match[2]);
        if ((rel?.[1] ?? rel?.[2] ?? '').split(/\s+/).includes('next')) next = match[1];
    }
    if (!next) return undefined;
    // Extract only the opaque cursor; never send a server-supplied URL to Forge.
    // This also handles /wiki/api/v2, /api/v2, and absolute next-link variants.
    const cursor = new URL(next, 'https://pagination.invalid').searchParams.get('cursor');
    if (!cursor) throw new Error('Confluence next link omitted its cursor');
    return cursor;
}

export function createConfluenceClient(requestConfluence: ProductRequest, retry: RetryOptions = {}) {
    const get = createGet(requestConfluence, retry);
    const pagePath = (id: string) => `/wiki/api/v2/pages/${segment(id)}`;

    async function versionsPage(id: string, options: ConfluenceListOptions = {}): Promise<ConfluenceCursorPage<ConfluencePageVersion>> {
        const { data, link } = await get<ConfluencePageResults<ConfluencePageVersion>>(pathWithQuery(`${pagePath(id)}/versions`, {
            cursor: options.cursor, limit: positive(options.limit ?? 100, 'limit'),
        }));
        return { ...data, nextCursor: confluenceCursor(link, data._links?.next) };
    }

    return {
        versionsPage,
        versionsPages(id: string, options: ConfluenceListOptions = {}, pagination: PaginationOptions = {}) {
            return pages(options.cursor, cursor => versionsPage(id, { ...options, cursor }), page => page.nextCursor, pagination);
        },
        async getPage(id: string, options: { version?: number; bodyFormat?: ConfluenceBodyFormat } = {}): Promise<ConfluencePage> {
            return (await get<ConfluencePage>(pathWithQuery(pagePath(id), {
                version: options.version === undefined ? undefined : positive(options.version, 'version'),
                'body-format': options.bodyFormat,
            }))).data;
        },
        async getVersionDetails(id: string, version: number): Promise<ConfluenceVersionDetails> {
            return (await get<ConfluenceVersionDetails>(`${pagePath(id)}/versions/${positive(version, 'version')}`)).data;
        },
    };
}
