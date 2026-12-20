import { describe, it, expect } from "vitest";
import { canon, sha, GEN, mk, vf } from "./ledger";
import type { LedgerEntry as L } from "./ledger";

const c = (i: string, k?: string) => ({
    releaseId: "r1",
    sourceRef: { source: "jira" as const, id: i, key: k },
});

const ch = (): [L, L, L] => {
    const a = mk(null, "jira:1", "EVIDENCE_CREATED", sha("v1"), "u1", "2026-12-18T10:00:00Z", c("1", "S-1"));
    const b = mk(a, "jira:1", "EVIDENCE_UPDATED", sha("v2"), "u2", "2026-12-18T11:00:00Z", c("1", "S-1"));
    const d = mk(b, "jira:2", "EVIDENCE_DELETED", null, undefined, "2026-12-18T12:00:00Z", c("2", "S-2"));
    return [a, b, d];
};

describe("canon", () => {
    it("ignores object key order and drops undefined keys", () => {
        const x = { b: 1, a: 2, u: undefined, n: { z: true, a: "k", u: undefined } };
        const y = { n: { a: "k", z: true }, a: 2, b: 1 };
        expect(canon(x)).toBe(canon(y));
        expect(canon(x)).toBe('{"a":2,"b":1,"n":{"a":"k","z":true}}');
    });

    it("preserves array order and encodes undefined items as null", () => {
        expect(canon([1, 2])).not.toBe(canon([2, 1]));
        expect(canon({ a: [1, 2] })).not.toBe(canon({ a: [2, 1] }));
        expect(canon([1, undefined, 2])).toBe("[1,null,2]");
    });
});

describe("sha", () => {
    it("matches NIST SHA-256 vectors", () => {
        expect(sha("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        expect(sha("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    });
});

describe("mk & vf", () => {
    it("accepts empty, single, multi-entry, and JSON round-tripped chains", () => {
        const xs = ch();
        const [a, b, d] = xs;
        expect(a.seq).toBe(1);
        expect(a.previousEntryHash).toBe(GEN);
        expect(b.previousEntryHash).toBe(a.entryHash);
        expect(d.previousEntryHash).toBe(b.entryHash);

        expect(vf([])).toBe(-1);
        expect(vf([a])).toBe(-1);
        expect(vf(xs)).toBe(-1);

        const r = JSON.parse(JSON.stringify(xs)) as L[];
        expect(vf(r)).toBe(-1);
    });

    const ts: Array<[keyof L, Partial<L>]> = [
        ["seq", { seq: 9 }],
        ["id", { id: "x" }],
        ["releaseId", { releaseId: "r2" }],
        ["evidenceItemId", { evidenceItemId: "jira:9" }],
        ["sourceRef", { sourceRef: { source: "confluence", id: "1" } }],
        ["eventType", { eventType: "EVIDENCE_DELETED" }],
        ["contentHash", { contentHash: sha("bad") }],
        ["previousEntryHash", { previousEntryHash: GEN }],
        ["entryHash", { entryHash: "f".repeat(64) }],
        ["actorAccountId", { actorAccountId: "u9" }],
        ["occurredAt", { occurredAt: "2026-12-19T00:00:00Z" }],
    ];

    it.each(ts)("detects tampering of %s", (_, p) => {
        const [a, b, d] = ch();
        expect(vf([a, { ...b, ...p }, d])).toBe(1);
    });

    it("reports index 0 and last index on tampering", () => {
        const [a, b, d] = ch();
        expect(vf([{ ...a, contentHash: sha("x") }, b, d])).toBe(0);
        expect(vf([a, b, { ...d, occurredAt: "2026-12-19T00:00:00Z" }])).toBe(2);
    });

    it("detects reordering", () => {
        const [a, b, d] = ch();
        expect(vf([b, a, d])).toBe(0);
        expect(vf([a, d, b])).toBe(1);
    });

    it("detects deletion and duplication", () => {
        const [a, b, d] = ch();
        expect(vf([b, d])).toBe(0);
        expect(vf([a, d])).toBe(1);
        expect(vf([a, a, d])).toBe(1);
    });
});