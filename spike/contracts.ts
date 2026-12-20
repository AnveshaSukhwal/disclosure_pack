// spike/contracts.ts

export type SourceSystem = 'jira' | 'confluence';

export interface SourceRef {
    source: SourceSystem;
    /** Jira issue ID/key (e.g., "10042" or "SCRUM-3") or Confluence page ID */
    id: string;
    /** Optional human-readable key (e.g., "SCRUM-3") */
    key?: string;
}

export type EvidenceCategory =
    | 'known_defects_risk_acceptance'
    | 'security_vulnerability'
    | 'requirements_stories'
    | 'testing_verification'
    | 'architecture_design'
    | 'release_documentation'
    | 'general_release_evidence';

export interface Release {
    id: string;
    /** Display name, e.g. "2.4" */
    name: string;
    /** Jira project key(s) in scope, e.g. ["SCRUM"] */
    projectKeys: string[];
    /** Jira fixVersion names or IDs matched by this release */
    fixVersions: string[];
    /** Optional explicit Epic keys whose children are in scope */
    epicKeys?: string[];
    /** Labels used to tag in-scope Jira issues or Confluence pages (e.g. "release-2.4") */
    labels?: string[];
    createdAt: string; // ISO-8601
}

/** Output of Collector.snapshot() before hashing & persistence */
export interface EvidenceItemDraft {
    sourceRef: SourceRef;
    category: EvidenceCategory;
    title: string;
    url: string;
    /** Deterministic, normalized string/JSON representation used for hashing */
    canonicalBody: string;
    /** Source-side version or updated timestamp for change detection */
    sourceVersion?: string | number;
    sourceUpdatedAt?: string; // ISO-8601
    /** Extra legal-evidence metadata (author, status, resolution, labels, links) */
    metadata: Record<string, unknown>;
}

/** Persisted EvidenceItem (Draft + ID, release link, and content hash) */
export interface EvidenceItem extends EvidenceItemDraft {
    id: string;
    releaseId: string;
    /** SHA-256 hash of canonicalBody */
    contentHash: string;
    capturedAt: string; // ISO-8601
    deletedAt?: string; // Set if source item was deleted
}

export type LedgerEventType =
    | 'EVIDENCE_CREATED'
    | 'EVIDENCE_UPDATED'
    | 'EVIDENCE_DELETED';

export interface LedgerEntry {
    id: string;
    releaseId: string;
    evidenceItemId: string;
    sourceRef: SourceRef;
    eventType: LedgerEventType;
    /** Hash of the EvidenceItem snapshot at this point in time (null on delete if unavailable) */
    contentHash: string | null;
    /** Previous ledger entry hash for tamper-evident chaining */
    previousEntryHash: string | null;
    /** Hash of this ledger entry */
    entryHash: string;
    actorAccountId?: string;
    occurredAt: string; // ISO-8601
}