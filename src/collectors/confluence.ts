import api, { route } from "@forge/api";
import type { F } from "../capture";

const H = { headers: { Accept: "application/json" } };
const j = async (r: any) => {
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
};

export const cf: F = async (id) => {
    const q = await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}?body-format=storage`, H);
    if (q.status === 404) return null;
    const p: any = await j(q);
    const l: any = await j(await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}/labels?limit=250`, H));
    const v: any = await j(await api.asApp().requestConfluence(route`/wiki/api/v2/pages/${id}/versions?limit=250`, H));
    const b = {
        id: p.id, title: p.title, status: p.status, spaceId: p.spaceId, parentId: p.parentId ?? null,
        authorId: p.authorId ?? null, createdAt: p.createdAt, version: p.version?.number ?? null,
        versionAt: p.version?.createdAt ?? null, body: p.body?.storage?.value ?? "",
        labels: (l.results ?? []).map((x: any) => x.name).sort(),
        versions: (v.results ?? []).map((x: any) => ({ n: x.number, at: x.createdAt, by: x.authorId ?? null, msg: x.message ?? "" })),
    };
    return {
        b,
        i: {
            id: "confluence:" + b.id, source: "confluence", sourceId: b.id, category: "design_architecture",
            title: b.title, url: "/wiki/pages/viewpage.action?pageId=" + b.id,
            snapshotRef: "", classification: "none", holdIds: [], releaseIds: [],
        } as any,
    };
};