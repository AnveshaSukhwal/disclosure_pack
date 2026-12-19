// spike/collector-interface.ts
import type {
    EvidenceItem,
    EvidenceItemDraft,
    LedgerEntry,
    LedgerEventType,
    Release,
    SourceRef,
    SourceSystem,
} from "./contracts";

/** Matches the flat rule schema in spike/category-rules.json */
export interface CategoryRule {
    id: string;
    enabled: boolean;
    locked?: boolean;
    source: SourceSystem | "any";
    match: {
        issueTypesAny?: string[];
        resolutionsAny?: string[];
        labelsAny?: string[];
        componentsAny?: string[];
        titleIncludesAny?: string[];
    };
    category: EvidenceItemDraft["category"];
    reason: string;
}

/** SourceRef enriched with why the resolver pulled it into scope */
export interface ScopedSourceRef extends SourceRef {
    provenance: string[];
}

export interface ScopeCheckpoint {
    phase: string;
    nextPageToken?: string;
    cursor?: string;
    idsSeen: string[];
}

export interface ScopeResult {
    refs: ScopedSourceRef[];
    status: "ok" | "empty" | "truncated";
    truncated: boolean;
    checkpoint?: ScopeCheckpoint;
    warnings?: string[];
}

export interface UnresolvableReason {
    reason: "not_found_or_forbidden";
    httpStatus: 403 | 404;
    message?: string;
}

/** Output of Collector.fetch() — raw API payload plus capture timestamp */
export interface RawPayload<T = unknown> {
    sourceRef: SourceRef;
    /** ISO-8601 UTC timestamp when the payload was fetched */
    fetchedAt: string;
    /** Raw Jira v3 or Confluence v2 JSON response; null when unresolvable */
    payload: T | null;
    /** Set on 403/404 — never treated as proof of deletion */
    unresolvable?: UnresolvableReason;
}

/** Normalized wrapper around Jira/Confluence Forge product trigger events */
export interface ForgeEvent<TPayload = unknown> {
    source: SourceSystem;
    /** Forge trigger name, e.g. "avi:jira:deleted:issue" */
    triggerType: string;
    kind: "created" | "updated" | "deleted";
    sourceRef: SourceRef;
    actorAccountId?: string;
    occurredAt: string; // ISO-8601
    /** Raw event body delivered by Forge */
    payload: TPayload;
}

/** Output of Collector.handleEvent() */
export interface HandleEventResult {
    ledgerEventType: LedgerEventType;
    sourceRef: SourceRef;
    actorAccountId?: string;
    occurredAt: string; // ISO-8601
    /** Present for created/updated events; omitted for deleted events */
    draft?: EvidenceItemDraft;
}

/**
 * Pure fetch-and-map collector contract.
 * Implemented separately for Jira (`JiraCollector`) and Confluence (`ConfluenceCollector`).
 * Collectors MUST NOT import or call Forge storage directly.
 */
export interface Collector<TRaw = unknown> {
    readonly source: SourceSystem;

    /** Resolve all in-scope source references for a Release */
    listScope(release: Release, checkpoint?: ScopeCheckpoint): Promise<ScopeResult>;

    /** Fetch the raw source payload plus fetch timestamp for a single SourceRef */
    fetch(ref: SourceRef): Promise<RawPayload<TRaw>>;

    /**
     * Pure deterministic mapper: raw API payload + ordered category rules -> EvidenceItemDraft.
     * Throws if raw.payload is null / unresolvable.
     */
    snapshot(raw: RawPayload<TRaw>, rules: CategoryRule[]): EvidenceItemDraft;

    /**
     * Map a Forge product event into a ledger event type and optional EvidenceItemDraft.
     * Async because create/update triggers often send partial payloads requiring a follow-up fetch().
     * Delete events never fetch and return draft: undefined.
     * Returns null if the event is out of scope or unsupported.
     */
    handleEvent(
        event: ForgeEvent,
        rules: CategoryRule[]
    ): Promise<HandleEventResult | null>;
}

/**
 * Injected persistence boundary used by the orchestration/ingestion layer
 * (NOT by Collector implementations).
 * Swap InMemoryStorageStub (Day 2 offline tests) for M1's Forge storage repository later.
 */
export interface StoragePort {
    getRelease(releaseId: string): Promise<Release | null>;
    listReleasesForProject(projectKey: string): Promise<Release[]>;

    getEvidenceItem(releaseId: string, evidenceItemId: string): Promise<EvidenceItem | null>;
    saveEvidenceItem(item: EvidenceItem): Promise<void>;

    getLatestLedgerEntry(releaseId: string): Promise<LedgerEntry | null>;
    appendLedgerEntry(entry: LedgerEntry): Promise<void>;
    listLedgerEntries(releaseId: string): Promise<LedgerEntry[]>;

    getCategoryRules(): Promise<CategoryRule[]>;
    saveScopeCheckpoint(releaseId: string, source: SourceSystem, cp: ScopeCheckpoint): Promise<void>;
}

/**
 * Injected HTTP transport boundary so collectors run identically against:
 * - Forge `asApp().requestJira` / `requestConfluence` in production
 * - Local fixture mocks (spike/samples/*.json) during Day 2 offline tests
 */
export interface ApiTransport {
    request(
        path: string,
        init?: { method?: "GET" | "POST"; headers?: Record<string, string>; body?: string }
    ): Promise<{ status: number; headers: Record<string, string>; json<T = unknown>(): Promise<T> }>;
}