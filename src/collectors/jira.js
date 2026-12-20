import api, { route } from "@forge/api";
// Product-event collector: app context is used because triggers have no user session.
// Do not expose this collector through a resolver without authorization checks.

const FL = "summary,description,issuetype,status,resolution,priority,labels,components,fixVersions,parent,issuelinks,attachment,reporter,assignee,created,updated,project";

const pg = async (g, k) => {
    const o = [];
    for (let s = 0; ;) {
        const r = await g(s);
        if (!r.ok) throw new Error("HTTP " + r.status);
        const j = await r.json();
        const v = j[k] ?? [];
        o.push(...v);
        s += v.length;
        if (j.isLast || v.length === 0 || s >= (j.total ?? Infinity)) return o;
    }
};

const u = (x) => (x ? x.accountId : null);
const n = (a) => a.map((x) => x.name).sort();
const cat = (_b) => "Change and release history"; // placeholder until the Day 3 categorizer

export const jb = (i, h, c) => {
    const f = i.fields;
    return {
        id: i.id, key: i.key, project: f.project?.key ?? null, type: f.issuetype?.name ?? null,
        status: f.status?.name ?? null, resolution: f.resolution?.name ?? null,
        priority: f.priority?.name ?? null, summary: f.summary, description: f.description ?? null,
        labels: [...(f.labels ?? [])].sort(), components: n(f.components ?? []),
        fixVersions: n(f.fixVersions ?? []), parent: f.parent?.key ?? null,
        reporter: u(f.reporter), assignee: u(f.assignee), created: f.created, updated: f.updated,
        links: (f.issuelinks ?? [])
            .map((l) => ({ id: l.id, type: l.type?.name, out: l.outwardIssue?.key ?? null, in: l.inwardIssue?.key ?? null }))
            .sort((x, y) => (x.id < y.id ? -1 : 1)),
        attachments: (f.attachment ?? []).map((t) => ({ id: t.id, name: t.filename, size: t.size, created: t.created, by: u(t.author) })),
        comments: c.map((m) => ({ id: m.id, by: u(m.author), created: m.created, updated: m.updated, body: m.body })),
        changelog: h.map((z) => ({
            id: z.id, by: u(z.author), created: z.created,
            items: z.items.map((t) => ({
                field: t.field, from: t.fromString ?? null,
                to: typeof t.toString === "string" ? t.toString : null, // Jira's field is literally named "toString"
            })),
        })),
    };
};

export const jf = async (id) => {
    const q = await api.asApp().requestJira(route`/rest/api/3/issue/${id}?fields=${FL}`);
    if (!q.ok) throw new Error("HTTP " + q.status);
    const i = await q.json();
    const h = await pg((s) => api.asApp().requestJira(route`/rest/api/3/issue/${id}/changelog?startAt=${s}&maxResults=100`), "values");
    const c = await pg((s) => api.asApp().requestJira(route`/rest/api/3/issue/${id}/comment?startAt=${s}&maxResults=100&orderBy=created`), "comments");
    const b = jb(i, h, c);
    return {
        b,
        i: {
            id: "jira:" + b.id, source: "jira", sourceId: b.id, category: cat(b),
            title: b.key + ": " + b.summary, url: "/browse/" + b.key,
            metadata: { issueKey: b.key, issueType: b.type, status: b.status, labels: b.labels },
            snapshotRef: "", classification: "none", holdIds: [], releaseIds: [],
        },
    };
};
