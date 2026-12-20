/** Wire types for the supplied samples, plus documented pagination envelopes.
 * These are compile-time contracts, not runtime validators or a complete SDK.
 * Optional issue fields reflect field selection and permission-dependent omission.
 * Empty arrays/null samples do not establish a custom field's actual schema.
 */
export interface AdfNode {
    type: string;
    version?: number;
    text?: string;
    attrs?: Record<string, unknown>;
    marks?: Array<{ type: string; attrs?: Record<string, unknown> }>;
    content?: AdfNode[];
}

export interface JiraUser {
    accountId?: string;
    displayName?: string;
    emailAddress?: string;
    active?: boolean;
    accountType?: string;
    timeZone?: string;
    self?: string;
    avatarUrls?: Record<string, string>;
}

export interface JiraNamedEntity {
    id: string;
    name: string;
    self?: string;
    description?: string;
    iconUrl?: string;
}

export interface JiraStatusCategory {
    id: number;
    key: string;
    name: string;
    self?: string;
    colorName?: string;
}

export interface JiraStatus extends JiraNamedEntity {
    statusCategory?: JiraStatusCategory;
}

export interface JiraIssueType extends JiraNamedEntity {
    subtask?: boolean;
    avatarId?: number;
    entityId?: string;
    hierarchyLevel?: number;
}

export interface JiraVersion extends JiraNamedEntity {
    archived?: boolean;
    released?: boolean;
    startDate?: string;
    releaseDate?: string;
}

export interface JiraOffsetPage {
    startAt: number;
    maxResults: number;
    total: number;
    self?: string;
    isLast?: boolean;
}

export interface JiraComment {
    id: string;
    self?: string;
    author?: JiraUser;
    updateAuthor?: JiraUser;
    body?: AdfNode;
    created?: string;
    updated?: string;
    jsdPublic?: boolean;
    visibility?: { type: string; value?: string; identifier?: string };
}

export interface JiraCommentsPage extends JiraOffsetPage {
    comments: JiraComment[];
}

export interface JiraChange {
    field: string;
    fieldtype?: string;
    fieldId?: string;
    from?: string | null;
    fromString?: string | null;
    to?: string | null;
    toString?: string | null;
}

export interface JiraChangelog {
    id: string;
    author?: JiraUser;
    created: string;
    items: JiraChange[];
}

/** Expanded issue history uses histories; the dedicated endpoint uses values. */
export interface JiraChangelogPage extends JiraOffsetPage {
    values: JiraChangelog[];
    nextPage?: string;
}

export interface JiraIssueLink {
    id: string;
    self?: string;
    type: JiraNamedEntity & { inward: string; outward: string };
    inwardIssue?: JiraIssue;
    outwardIssue?: JiraIssue;
}

export interface JiraIssueFields {
    summary?: string;
    description?: AdfNode | null;
    environment?: AdfNode | null;
    issuetype?: JiraIssueType;
    project?: JiraNamedEntity & {
        key: string;
        projectTypeKey?: string;
        simplified?: boolean;
        avatarUrls?: Record<string, string>;
    };
    status?: JiraStatus;
    statusCategory?: JiraStatusCategory;
    priority?: JiraNamedEntity | null;
    resolution?: JiraNamedEntity | null;
    resolutiondate?: string | null;
    created?: string;
    updated?: string;
    lastViewed?: string | null;
    statuscategorychangedate?: string;
    duedate?: string | null;
    labels?: string[];
    components?: JiraNamedEntity[];
    fixVersions?: JiraVersion[];
    versions?: JiraVersion[];
    parent?: JiraIssue;
    subtasks?: JiraIssue[];
    issuelinks?: JiraIssueLink[];
    assignee?: JiraUser | null;
    creator?: JiraUser;
    reporter?: JiraUser | null;
    comment?: JiraCommentsPage;
    timespent?: number | null;
    timeestimate?: number | null;
    timeoriginalestimate?: number | null;
    aggregatetimespent?: number | null;
    aggregatetimeestimate?: number | null;
    aggregatetimeoriginalestimate?: number | null;
    workratio?: number;
    progress?: { progress: number; total: number; percent?: number };
    aggregateprogress?: { progress: number; total: number; percent?: number };
    watches?: { self?: string; watchCount: number; isWatching: boolean };
    votes?: { self?: string; votes: number; hasVoted: boolean };
    security?: JiraNamedEntity | null;
    timetracking?: Record<string, string | number>;
    issuerestriction?: { issuerestrictions: Record<string, unknown>; shouldDisplay: boolean };
    attachment?: unknown[];
    worklog?: JiraOffsetPage & { worklogs: unknown[] };
    /** Tenant-specific custom fields stay unknown until a schema is supplied. */
    [field: string]: unknown;
}

export interface JiraIssue {
    id: string;
    key?: string;
    self?: string;
    expand?: string;
    fields?: JiraIssueFields;
    changelog?: JiraOffsetPage & { histories: JiraChangelog[] };
}

export interface JiraSearchPage {
    issues: JiraIssue[];
    isLast?: boolean;
    nextPageToken?: string | null;
    /** Preserve experimental warnings without assuming a stable shape. */
    warnings?: unknown[];
}

export interface JiraRemoteLink {
    id: number;
    self?: string;
    globalId?: string;
    application?: { type?: string; name?: string };
    relationship?: string;
    object: {
        url: string;
        title: string;
        summary?: string;
        icon?: { url16x16?: string; title?: string; link?: string };
        status?: {
            resolved?: boolean;
            icon?: { url16x16?: string; title?: string; link?: string };
        };
    };
}

export interface ConfluenceVersion {
    number: number;
    authorId: string;
    message: string;
    createdAt: string;
    minorEdit: boolean;
}

/** confluence-page-v1.json is a version-details response, not a page. */
export interface ConfluenceVersionDetails extends ConfluenceVersion {
    contentTypeModified?: boolean;
    collaborators?: string[];
    prevVersion?: number | null;
    nextVersion?: number | null;
}

export type ConfluenceBodyFormat = 'storage' | 'atlas_doc_format' | 'view';
export type ConfluenceBody = Partial<Record<ConfluenceBodyFormat, {
    representation: string;
    /** atlas_doc_format is a JSON-encoded string, unlike Jira's ADF object. */
    value: string;
}>>;

export interface ConfluencePageVersion extends ConfluenceVersion {
    page?: { id: string; title: string; body?: ConfluenceBody };
}

export interface ConfluenceLinks {
    base?: string;
    next?: string;
    self?: string;
    webui?: string;
    editui?: string;
    tinyui?: string;
}

export interface ConfluencePageResults<T> {
    results: T[];
    _links?: ConfluenceLinks;
}

/** Supplemented from the v2 reference: no full page sample was supplied. */
export interface ConfluencePage {
    id: string;
    title: string;
    status: string;
    spaceId: string;
    parentId?: string | null;
    parentType?: string | null;
    position?: number | null;
    authorId?: string;
    ownerId?: string | null;
    lastOwnerId?: string | null;
    createdAt?: string;
    version?: ConfluenceVersion;
    body?: ConfluenceBody;
    _links?: ConfluenceLinks;
}
