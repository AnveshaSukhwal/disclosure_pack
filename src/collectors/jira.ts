import api, { route } from "@forge/api";
import type { F } from "../capture";

const FL = "summary,description,issuetype,status,resolution,priority,labels,components,fixVersions,parent,issuelinks,attachment,reporter,assignee,created,updated,project";

const pg = async (g: (s: number) => Promise<any>, k: string): Promise<any[]> => {
    const o: any[] = [];
    for (let s = 0; ;) {
        const r = await g(s);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j: any = await r.json();
        const v: any[] = j[k] ?? [];
        o.push(...v);
        s += v.length;
        if (j.isLast || v.length === 0 || s >= (j.total ?? Infinity)) return o;
    }
};

const u = (x: any) => (x ? x.accountId : null);
const n = (a: any[]) => a.map((x) => x.name).sort();
const cat = (_b: any) => "change_history"; // placeholder until the Day 3 categorizer

export const jb = (i: any, h: any[], c: any[]) => {
    const f = i.fields;
    return {
        id: i.id, key: i.key, project: f.project?.key ?? null, type: f.issuetype?.name ?? null,
        status: f.status?.name ?? null, resolution: f.resolution?.name ?? null,
        priority: f.priority?.name ?? null, summary: f.summary, description: f.description ?? null,
        labels: [...(f.labels ?? [])].sort(), components: n(f.components ?? []),
        fixVersions: n(f.fixVersions ?? []), parent: f.parent?.key ?? null,
        reporter: u(f.reporter), assignee: u(f.assignee), created: f.created, updated: f.updated,
        links: (f.issuelinks ?? [])
            .map((l: any) => ({ id: l.id, type: l.type?.name, out: l.outwardIssue?.key ?? null, in: l.inwardIssue?.key ?? null }))
            .sort((x: any, y: any) => (x.id < y.id ? -1 : 1)),
        attachments: (f.attachment ?? []).map((t: any) => ({ id: t.id, name: t.filename, size: t.size, created: t.created, by: u(t.author) })),
        comments: c.map((m: any) => ({ id: m.id, by: u(m.author), created: m.created, updated: m.updated, body: m.body })),
        changelog: h.map((z: any) => ({
            id: z.id, by: u(z.author), created: z.created,
            items: z.items.map((t: any) => ({
                field: t.field, from: t.fromString ?? null,
                to: typeof t.toString === "string" ? t.toString : null, // Jira's field is literally named "toString"
            })),
        })),
    };
};

export const jf: F = async (id) => {
    const q = await api.asApp().requestJira(route`/rest/api/3/issue/${id}?fields=${FL}`);
    if (q.status === 404) return null;
    if (!q.ok) throw new Error("HTTP " + q.status);
    const i: any = await q.json();
    const h = await pg((s) => api.asApp().requestJira(route`/rest/api/3/issue/${id}/changelog?startAt=${s}&maxResults=100`), "values");
    const c = await pg((s) => api.asApp().requestJira(route`/rest/api/3/issue/${id}/comment?startAt=${s}&maxResults=100&orderBy=created`), "comments");
    const b = jb(i, h, c);
    return {
        b,
        i: {
            id: "jira:" + b.id, source: "jira", sourceId: b.id, category: cat(b),
            title: b.key + ": " + b.summary, url: "/browse/" + b.key,
            snapshotRef: "", classification: "none", holdIds: [], releaseIds: [],
        } as any,
    };
};