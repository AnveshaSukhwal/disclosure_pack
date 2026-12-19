// Pure, deterministic category classifier. No network, no LLM, no fuzzy matching.
// Every identifier declared here is one or two letters. Schema keys (labels_any, ...) are data.

export type Ct =
    | 'design_architecture'
    | 'risk_decisions'
    | 'testing_verification'
    | 'known_defects'
    | 'security_vulns'
    | 'field_incidents'
    | 'change_history';

export const CS: Ct[] = [
    'design_architecture',
    'risk_decisions',
    'testing_verification',
    'known_defects',
    'security_vulns',
    'field_incidents',
    'change_history',
];

export type Sr = 'jira' | 'confluence';

/** Conditions. Within one list: any-of (except labels_all). Across keys: AND. Empty = not tested. */
export interface Cd {
    types?: string[];
    labels_any?: string[];
    labels_all?: string[];
    components?: string[];
    resolutions?: string[];
    status_cats?: string[];
    projects?: string[];
    title_re?: string;
    spaces?: string[];
}

export interface Ru {
    id: string;
    enabled: boolean;
    order: number;
    source: Sr | 'any';
    conditions: Cd;
    category: Ct;
    rationale: string;
}

/** Facts read from an item body. undefined = missing. */
export interface Fa {
    ty?: string; // Jira issue type name
    la?: string[]; // labels (Jira or Confluence)
    co?: string[]; // Jira component names
    re?: string; // Jira resolution name
    sc?: string; // Jira status category key
    pk?: string; // Jira project key
    ti?: string; // Jira summary or Confluence title
    sp?: string; // Confluence space key
}

export interface Rs {
    category: Ct;
    ruleId: string;
}

export const NM = '__no_match__';

/** Normalise for comparison: trim, lower-case, curly apostrophes to straight. */
export const n = (v: string): string => v.trim().toLowerCase().replace(/[\u2018\u2019]/g, "'");

export const L = (a?: string[]): string[] => (a ?? []).map(n);

const o = (v: unknown): Record<string, unknown> | undefined =>
    v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

const t = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v : undefined);

const g = (v: unknown, ...k: string[]): unknown => k.reduce<unknown>((a, e) => o(a)?.[e], v);

/** Strings, or objects with a string "name" (Jira components, Confluence label objects). */
const l = (v: unknown): string[] | undefined =>
    Array.isArray(v) ? v.map((x) => t(o(x)?.name) ?? t(x)).filter((x): x is string => x !== undefined) : undefined;

const p = (x: string): unknown => {
    try {
        return JSON.parse(x);
    } catch {
        return undefined;
    }
};

/** Extract facts. Jira paths match your samples. Confluence paths are ASSUMED (see Unverified). */
export const fx = (s: Sr, b: unknown): Fa => {
    const r = o(typeof b === 'string' ? p(b) : b);
    if (!r) return {};
    if (s === 'confluence') {
        return { ti: t(r.title), la: l(r.labels), sp: t(r.spaceKey) };
    }
    const f = o(r.fields);
    if (!f) return {};
    return {
        ty: t(g(f, 'issuetype', 'name')),
        la: l(f.labels),
        co: l(f.components),
        re: t(g(f, 'resolution', 'name')),
        sc: t(g(f, 'status', 'statusCategory', 'key')) ?? t(g(f, 'statusCategory', 'key')),
        pk: t(g(f, 'project', 'key')),
        ti: t(f.summary),
    };
};

/** Tested list condition: no match if the field is missing. */
const A = (c: string[] | undefined, v: string | undefined): boolean => {
    const a = L(c);
    return a.length === 0 || (v !== undefined && a.includes(n(v)));
};

/** Does rule r match facts f for an item from source s? */
export const mt = (r: Ru, f: Fa, s: Sr): boolean => {
    if (r.source !== 'any' && r.source !== s) return false;
    const c = r.conditions;
    if (!A(c.types, f.ty) || !A(c.resolutions, f.re) || !A(c.status_cats, f.sc)) return false;
    if (!A(c.projects, f.pk) || !A(c.spaces, f.sp)) return false;
    const k = L(f.la);
    const a = L(c.labels_any);
    const e = L(c.labels_all);
    const m = L(c.components);
    const q = L(f.co);
    if (a.length > 0 && !a.some((x) => k.includes(x))) return false;
    if (e.length > 0 && !e.every((x) => k.includes(x))) return false;
    if (m.length > 0 && !m.some((x) => q.includes(x))) return false;
    const x = c.title_re?.trim();
    if (x) {
        if (f.ti === undefined) return false;
        try {
            return new RegExp(x, 'i').test(n(f.ti).slice(0, 2000));
        } catch {
            return false;
        }
    }
    return true;
};

/** Total order: ascending order, then id (code-unit comparison). */
export const so = (rs: Ru[]): Ru[] =>
    [...rs].sort((x, y) => x.order - y.order || (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));

/** Classify one item. First enabled matching rule wins. */
export const cl = (s: Sr, b: unknown, rs: Ru[]): Rs => {
    const f = fx(s, b);
    for (const r of so(rs.filter((x) => x.enabled === true))) {
        if (mt(r, f, s)) return { category: r.category, ruleId: r.id };
    }
    return { category: 'change_history', ruleId: NM };
};

/**
 * OPTIONAL (proposal, not part of the single-category contract): secondary categories.
 * Every other enabled rule that matches, minus the primary and change_history, in CS order.
 */
export const al = (s: Sr, b: unknown, rs: Ru[]): Ct[] => {
    const f = fx(s, b);
    const w = cl(s, b, rs).category;
    const h = new Set(rs.filter((x) => x.enabled === true && mt(x, f, s)).map((x) => x.category));
    return CS.filter((c) => h.has(c) && c !== w && c !== 'change_history');
};
