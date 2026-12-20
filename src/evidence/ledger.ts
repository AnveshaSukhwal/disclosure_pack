// src/evidence/ledger.ts
import { canon, sha } from "./canonical.js";
export { canon, sha } from "./canonical.js";

// Historical Day 2 prototype, retained with its regression tests. Runtime capture
// uses M1's canonical ledger in src/platform/repository.js, not this draft format.
export type SourceRef = {
    source: "jira" | "confluence";
    id: string;
    key?: string;
};

export type LedgerEventType =
    | "EVIDENCE_CREATED"
    | "EVIDENCE_UPDATED"
    | "EVIDENCE_DELETED";

export interface LedgerEntry {
    seq: number;
    id: string;
    releaseId: string;
    evidenceItemId: string;
    sourceRef: SourceRef;
    eventType: LedgerEventType;
    contentHash: string | null;
    previousEntryHash: string;
    entryHash: string;
    actorAccountId?: string;
    occurredAt: string;
}

export interface LedgerEntryContext {
    releaseId: string;
    sourceRef: SourceRef;
    id?: string;
}

export const GEN = "0".repeat(64);

export const mk = (
    prev: LedgerEntry | null,
    evidenceItemId: string,
    eventType: LedgerEventType,
    contentHash: string | null,
    actorAccountId: string | undefined,
    occurredAt: string,
    ctx: LedgerEntryContext
): LedgerEntry => {
    const seq = prev ? prev.seq + 1 : 1;
    const body: Omit<LedgerEntry, "entryHash"> = {
        seq,
        id: ctx.id ?? `${ctx.releaseId}:${seq}`,
        releaseId: ctx.releaseId,
        evidenceItemId,
        sourceRef: ctx.sourceRef,
        eventType,
        contentHash,
        previousEntryHash: prev ? prev.entryHash : GEN,
        actorAccountId,
        occurredAt,
    };
    return { ...body, entryHash: sha(canon(body)) };
};

// returns -1 if the chain is valid, else the index of the first bad entry
export const vf = (entries: LedgerEntry[]): number => {
    let expectedPrev = GEN;
    for (let i = 0; i < entries.length; i++) {
        const { entryHash, ...body } = entries[i];
        if (
            body.previousEntryHash !== expectedPrev ||
            body.seq !== i + 1 ||
            sha(canon(body)) !== entryHash
        ) {
            return i;
        }
        expectedPrev = entryHash;
    }
    return -1;
};