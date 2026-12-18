import type { EvidenceItem as I, LedgerEntry as L } from "./contracts";

export interface R {
    last(e: string): Promise<L | null>;
    put(i: I, b: unknown): Promise<void>;
    add(x: L, s: number): Promise<boolean>; // append only if current seq === s
}

export const mem = (): R => {
    const m = new Map<string, L[]>();
    const it = new Map<string, I>();
    const bs = new Map<string, unknown>();
    return {
        last: async (e) => (m.get(e) ?? []).at(-1) ?? null,
        put: async (i, b) => { it.set(i.id, i); bs.set(i.contentHash, b); },
        add: async (x, s) => {
            const a = m.get(x.evidenceId) ?? [];
            if (a.length !== s) return false;
            m.set(x.evidenceId, [...a, x]);
            return true;
        },
    };
};