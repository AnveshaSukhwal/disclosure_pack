// Ruleset validator. Every identifier declared here is one or two letters.
import { CS, L, so, type Ct, type Ru } from './classify';

export interface Vi {
    l: 'error' | 'warn';
    r: string; // rule id, or "(ruleset)"
    m: string; // human-readable message
}

const RK = ['id', 'enabled', 'order', 'source', 'conditions', 'category', 'rationale'];
const CK = ['types', 'labels_any', 'labels_all', 'components', 'resolutions', 'status_cats', 'projects', 'title_re', 'spaces'];
const JO = ['types', 'components', 'resolutions', 'status_cats', 'projects']; // Jira-only conditions
const SC = ['new', 'indeterminate', 'done'];
const SR = ['jira', 'confluence', 'any'];
const GM: Record<Ct, string> = {
    design_architecture: 'G4',
    risk_decisions: 'G1',
    testing_verification: 'G2',
    known_defects: 'G1',
    security_vulns: 'G3',
    field_incidents: 'G8',
    change_history: 'the fallback',
};

const o = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Which condition keys are actually tested (non-empty). */
const tc = (c: Ru['conditions']): string[] =>
    CK.filter((k) => {
        const v = (c as Record<string, unknown>)[k];
        return k === 'title_re' ? typeof v === 'string' && v.trim() !== '' : Array.isArray(v) && v.length > 0;
    });

/** Schema check for one rule. Returns messages. */
const sv = (x: unknown): string[] => {
    if (!o(x)) return ['Rule must be an object.'];
    const m: string[] = [];
    for (const k of Object.keys(x)) if (!RK.includes(k)) m.push(`Unknown property '${k}'. Allowed: ${RK.join(', ')}.`);
    if (typeof x.id !== 'string' || !/^[A-Za-z0-9._-]{1,64}$/.test(x.id)) m.push("'id' must be 1-64 characters of letters, digits, '.', '_' or '-'.");
    if (typeof x.enabled !== 'boolean') m.push("'enabled' must be true or false.");
    if (!Number.isInteger(x.order) || (x.order as number) < 0) m.push("'order' must be a whole number, 0 or more.");
    if (typeof x.source !== 'string' || !SR.includes(x.source)) m.push(`'source' must be one of: ${SR.join(', ')}.`);
    if (typeof x.category !== 'string' || !CS.includes(x.category as Ct)) m.push(`Unknown category '${String(x.category)}'. Valid ids: ${CS.join(', ')}.`);
    if (typeof x.rationale !== 'string' || x.rationale.trim() === '') m.push("'rationale' is required: it is shown to users as the reason for the category.");
    else if (x.rationale.length > 500) m.push("'rationale' must be 500 characters or fewer.");
    if (!o(x.conditions)) {
        m.push("'conditions' must be an object (use {} for a catch-all).");
        return m;
    }
    for (const [k, v] of Object.entries(x.conditions)) {
        if (!CK.includes(k)) {
            m.push(`Unknown condition '${k}'. Allowed: ${CK.join(', ')}.`);
        } else if (k === 'title_re') {
            if (typeof v !== 'string') m.push("'title_re' must be a string.");
            else if (v.length > 200) m.push("'title_re' must be 200 characters or fewer.");
            else {
                try {
                    new RegExp(v, 'i');
                } catch (e) {
                    m.push(`'title_re' is not a valid regular expression: ${(e as Error).message}`);
                }
            }
        } else if (!Array.isArray(v) || v.length > 50 || v.some((e) => typeof e !== 'string' || e.trim() === '' || e.length > 100)) {
            m.push(`'${k}' must be a list of up to 50 non-empty strings (100 characters each).`);
        } else if (k === 'status_cats') {
            for (const e of v as string[]) if (!SC.includes(e.trim().toLowerCase())) m.push(`'status_cats' value '${e}' is not one of: ${SC.join(', ')}.`);
        }
    }
    return m;
};

/** Subset test for any-of lists: a covers b if a is untested, or b is tested and b is within a. */
const sb = (a?: string[], b?: string[]): boolean => {
    const x = L(a);
    if (x.length === 0) return true;
    const y = L(b);
    return y.length > 0 && y.every((v) => x.includes(v));
};

/** Does rule a match every item that rule b matches? Sound, not complete: never claims a false cover. */
const cv = (a: Ru, b: Ru): boolean => {
    if (a.source !== 'any' && a.source !== b.source) return false;
    const x = a.conditions;
    const y = b.conditions;
    if (!sb(x.types, y.types) || !sb(x.components, y.components) || !sb(x.resolutions, y.resolutions)) return false;
    if (!sb(x.status_cats, y.status_cats) || !sb(x.projects, y.projects) || !sb(x.spaces, y.spaces)) return false;
    const xa = L(x.labels_any);
    const xe = L(x.labels_all);
    const ya = L(y.labels_any);
    const ye = L(y.labels_all);
    const p = xa.length === 0 || (ya.length > 0 && ya.every((v) => xa.includes(v))) || ye.some((v) => xa.includes(v));
    const q = xe.every((v) => ye.includes(v));
    if (!p || !q) return false;
    const u = (x.title_re ?? '').trim();
    return u === '' || u === (y.title_re ?? '').trim();
};

export const va = (rs: unknown): Vi[] => {
    const v: Vi[] = [];
    const e = (r: string, m: string): void => void v.push({ l: 'error', r, m });
    const w = (r: string, m: string): void => void v.push({ l: 'warn', r, m });
    if (!Array.isArray(rs)) {
        e('(ruleset)', 'The ruleset must be a list of rules.');
        return v;
    }
    const g: Ru[] = [];
    const s = new Map<string, number>();
    rs.forEach((x, i) => {
        const d = o(x) && typeof x.id === 'string' ? x.id : `(rule #${i + 1})`;
        const m = sv(x);
        m.forEach((z) => e(d, z));
        if (m.length === 0) g.push(x as Ru);
        if (o(x) && typeof x.id === 'string') {
            const k = x.id.toLowerCase();
            if (s.has(k)) e(d, `Duplicate id '${x.id}' (rules #${(s.get(k) as number) + 1} and #${i + 1}). Ids must be unique, ignoring case.`);
            else s.set(k, i);
        }
    });
    const a = so(g.filter((r) => r.enabled));
    for (const r of a) {
        const c = tc(r.conditions);
        const j = c.filter((k) => JO.includes(k));
        const f = c.includes('spaces');
        if (r.source === 'confluence' && j.length > 0) e(r.id, `Can never fire: source is 'confluence' but it tests Jira-only condition(s): ${j.join(', ')}.`);
        else if (r.source === 'jira' && f) e(r.id, "Can never fire: source is 'jira' but it tests 'spaces', which only exists on Confluence pages.");
        else if (r.source === 'any' && j.length > 0 && f) e(r.id, "Can never fire: it tests both Jira-only conditions and 'spaces'; no item has both.");
        else if (r.source === 'any' && j.length > 0) w(r.id, `Source is 'any' but it tests Jira-only condition(s) (${j.join(', ')}), so it will only ever match Jira items. Set source to 'jira'.`);
        else if (r.source === 'any' && f) w(r.id, "Source is 'any' but it tests 'spaces', so it will only ever match Confluence pages. Set source to 'confluence'.");
    }
    const z = new Map<number, string[]>();
    for (const r of a) z.set(r.order, [...(z.get(r.order) ?? []), r.id]);
    for (const [k, d] of z) if (d.length > 1) w(d.join(', '), `Rules share order ${k}. They are still evaluated deterministically (by id), but give each rule its own order.`);
    a.forEach((b, j) => {
        for (let i = 0; i < j; i++) {
            if (cv(a[i], b)) {
                e(b.id, `Can never fire: earlier rule '${a[i].id}' (order ${a[i].order}) already matches everything this rule matches. Reorder or narrow '${a[i].id}'.`);
                break;
            }
        }
    });
    const k = a.find((r) => r.source === 'any' && tc(r.conditions).length === 0);
    if (!k) e('(ruleset)', "No enabled catch-all rule (source 'any' with no conditions). Unmatched items would get ruleId '__no_match__'.");
    else if (k.category !== 'change_history') w(k.id, "The catch-all rule should assign 'change_history'.");
    for (const c of CS) {
        if (!a.some((r) => r.category === c)) w('(ruleset)', `No enabled rule assigns '${c}', so ${GM[c]} will never see items of that category.`);
    }
    return v;
};
