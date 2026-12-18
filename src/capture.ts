import { canon, sha, mk } from "./evidence/ledger";
import type { EvidenceItem as I } from "./contracts";
import type { R } from "./repo";

export type F = (s: string) => Promise<{
    b: unknown;
    i: Omit<I, "contentHash" | "capturedAt">;
} | null>;

export const cap = async (r: R, f: F, k: string, s: string, a: string, t: string) => {
    const id = k + ":" + s;
    for (let n = 0; n < 3; n++) {
        const p = await r.last(id);
        const x = await f(s);
        if (!x) {                                   // source says 404: item is gone
            if (!p || p.event === "deleted") return "gone";
            if (await r.add(mk(p, id, "deleted", p.contentHash, a, t), p.seq)) return "deleted";
            continue;
        }
        const h = sha(canon(x.b));
        if (p && p.event !== "deleted" && p.contentHash === h) return "same";
        await r.put({ ...x.i, contentHash: h, capturedAt: t } as I, x.b);
        const q = p ? p.seq : 0;
        if (await r.add(mk(p, id, p ? "changed" : "captured", h, a, t), q)) return p ? "changed" : "new";
    }
    throw new Error("append conflict: " + id);
};