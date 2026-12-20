import { createHash } from "node:crypto";

// Stable JSON serialization shared by source capture and the original ledger spike.
export const canon = (v) => {
    if (v === undefined) return "null";
    if (v === null || typeof v !== "object") return JSON.stringify(v);
    if (Array.isArray(v)) return "[" + v.map((x) => canon(x)).join(",") + "]";
    const o = v;
    const k = Object.keys(o)
        .filter((x) => o[x] !== undefined)
        .sort();
    return "{" + k.map((x) => JSON.stringify(x) + ":" + canon(o[x])).join(",") + "}";
};

export const sha = (s) =>
    createHash("sha256").update(s, "utf8").digest("hex");
