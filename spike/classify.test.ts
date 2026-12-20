// Table-driven tests. Every identifier declared here is one or two letters.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { al, cl, NM, type Ct, type Ru, type Sr } from './classify';
import { va } from './validate';

const R: Ru[] = JSON.parse(readFileSync(new URL('./default-ruleset.json', import.meta.url), 'utf8'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const F = (p: string): any => JSON.parse(readFileSync(new URL(`./fixtures/${p}`, import.meta.url), 'utf8'));
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const M = (b: any, f: (x: any) => void): any => {
    const c = structuredClone(b);
    f(c);
    return c;
};

const W = F('jira-wontfix-issue.json'); // SCRUM-2: Bug, Done, resolution Done, label wont-fix
const K = F('jira-linked-commented-issue.json'); // SCRUM-4: Feature, To Do, no labels
const S5 = K.fields.issuelinks[0].outwardIssue; // SCRUM-5 stub: Task "Verify rate limiting under load"
const E1 = K.fields.parent; // SCRUM-1 stub: Epic "Auth & API Hardening"

/** Minimal Jira body builder. */
const J = (
    ty: string,
    ti: string,
    o: { la?: string[]; re?: string; sc?: string } = {},
): unknown => ({
    fields: {
        issuetype: { name: ty },
        summary: ti,
        labels: o.la ?? [],
        resolution: o.re === undefined ? null : { name: o.re },
        status: { statusCategory: { key: o.sc ?? 'new' } },
        project: { key: 'SCRUM' },
    },
});

type Rw = [string, Sr, unknown, Ct, string];

const T: Rw[] = [
    // known_defects
    ['SCRUM-2 sample: Bug done with wont-fix label', 'jira', W, 'known_defects', 'R-J-DEFLABEL'],
    ['label case differs (WONT-FIX)', 'jira', M(W, (x) => (x.fields.labels = ['WONT-FIX'])), 'known_defects', 'R-J-DEFLABEL'],
    ['label only, issuetype missing', 'jira', M(W, (x) => delete x.fields.issuetype), 'known_defects', 'R-J-DEFLABEL'],
    ['ASSUMED resolution Won\'t Fix, no label', 'jira', M(W, (x) => { x.fields.labels = []; x.fields.resolution.name = "Won't Fix"; }), 'known_defects', 'R-J-DEFRES'],
    ['curly apostrophe in resolution', 'jira', M(W, (x) => { x.fields.labels = []; x.fields.resolution.name = 'Won\u2019t Do'; }), 'known_defects', 'R-J-DEFRES'],
    ['open Bug (status category new)', 'jira', J('Bug', 'Crash on logout'), 'known_defects', 'R-J-DEFOPEN'],
    ['in-progress Bug (indeterminate)', 'jira', J('Bug', 'Crash on logout', { sc: 'indeterminate' }), 'known_defects', 'R-J-DEFOPEN'],
    ['Bug done tagged risk-accepted stays a defect', 'jira', J('Bug', 'Old glitch', { la: ['risk-accepted'], sc: 'done', re: 'Done' }), 'known_defects', 'R-J-DEFLABEL'],
    ['body passed as JSON string', 'jira', JSON.stringify(W), 'known_defects', 'R-J-DEFLABEL'],
    // security_vulns
    ['CVE in summary beats won\'t-fix label', 'jira', M(W, (x) => (x.fields.summary = 'Auth bypass CVE-2026-1234')), 'security_vulns', 'R-ANY-CVE'],
    ['lower-case cve id', 'jira', J('Task', 'bump jwt for cve-2026-9999'), 'security_vulns', 'R-ANY-CVE'],
    ['open Bug labelled security', 'jira', J('Bug', 'Token leak', { la: ['security'] }), 'security_vulns', 'R-J-SECBUG'],
    ['Task labelled Vulnerability', 'jira', J('Task', 'Patch openssl', { la: ['Vulnerability'] }), 'security_vulns', 'R-ANY-SECLABEL'],
    ['Confluence page labelled CVE (label object, case)', 'confluence', { title: 'Advisory', labels: [{ name: 'CVE' }] }, 'security_vulns', 'R-ANY-SECLABEL'],
    ['Confluence title with CVE id', 'confluence', { title: 'CVE-2026-5555 advisory' }, 'security_vulns', 'R-ANY-CVE'],
    // field_incidents
    ['Task labelled Customer-Complaint', 'jira', J('Task', 'Ticket 442', { la: ['Customer-Complaint'] }), 'field_incidents', 'R-ANY-INC'],
    ['ASSUMED Incident type', 'jira', J('Incident', 'Outage at customer site'), 'field_incidents', 'R-J-INCTYPE'],
    ['customer-reported open Bug is an incident first', 'jira', J('Bug', 'Crash', { la: ['customer-reported'] }), 'field_incidents', 'R-ANY-INC'],
    ['Confluence page labelled post-market', 'confluence', { title: 'Case 17', labels: ['post-market'] }, 'field_incidents', 'R-ANY-INC'],
    // risk_decisions
    ['Risk type with CVE in summary', 'jira', J('Risk', 'Accept CVE-2026-1111 until Q3'), 'risk_decisions', 'R-J-RISKTYPE'],
    ['Task labelled risk-assessment', 'jira', J('Task', 'Assess login risk', { la: ['risk-assessment'] }), 'risk_decisions', 'R-J-RISKLABEL'],
    ['Confluence risk acceptance title with CVE', 'confluence', { title: 'Risk acceptance: CVE-2026-1111 rate limiting' }, 'risk_decisions', 'R-C-RISKT'],
    ['Confluence page labelled risk-assessment', 'confluence', { title: 'Misc', labels: ['risk-assessment'] }, 'risk_decisions', 'R-C-RISKL'],
    ['done Bug tagged risk-assessment is not a risk record', 'jira', J('Bug', 'Old', { la: ['risk-assessment'], sc: 'done', re: 'Done' }), 'change_history', 'R-J-BUGDONE'],
    // testing_verification
    ['SCRUM-5 stub: Task "Verify rate limiting under load", labels missing', 'jira', S5, 'testing_verification', 'R-J-TESTTITLE'],
    ['Task labelled QA', 'jira', J('Task', 'Nightly run', { la: ['QA'] }), 'testing_verification', 'R-ANY-TESTLABEL'],
    ['Confluence Test plan title', 'confluence', { title: 'Test plan 2.4' }, 'testing_verification', 'R-C-TESTT'],
    ['Confluence page labelled verification', 'confluence', { title: 'Results', labels: ['verification'] }, 'testing_verification', 'R-ANY-TESTLABEL'],
    ['title regex is anchored: "Implement testing framework"', 'jira', J('Task', 'Implement testing framework'), 'change_history', 'R-FALLBACK'],
    // design_architecture
    ['Task labelled architecture', 'jira', J('Task', 'Auth flow', { la: ['architecture'] }), 'design_architecture', 'R-ANY-DESIGNLABEL'],
    ['Feature labelled ADR', 'jira', J('Feature', 'Pick queue', { la: ['ADR'] }), 'design_architecture', 'R-ANY-DESIGNLABEL'],
    ['Confluence Architecture overview', 'confluence', { title: 'Architecture overview' }, 'design_architecture', 'R-C-DESIGNT'],
    ['Confluence page labelled adr', 'confluence', { title: 'Notes', labels: ['adr'] }, 'design_architecture', 'R-ANY-DESIGNLABEL'],
    // change_history and fallback
    ['SCRUM-4 sample: Feature, no labels', 'jira', K, 'change_history', 'R-FALLBACK'],
    ['SCRUM-1 stub: Epic', 'jira', E1, 'change_history', 'R-FALLBACK'],
    ['Task labelled security is not a Bug', 'jira', J('Task', 'Harden headers', { la: ['security'] }), 'change_history', 'R-FALLBACK'],
    ['Bug with no status at all: missing field never matches', 'jira', M(W, (x) => { x.fields.labels = []; delete x.fields.status; delete x.fields.statusCategory; }), 'change_history', 'R-FALLBACK'],
    ['Confluence "Release Notes 2.4"', 'confluence', { title: 'Release Notes 2.4' }, 'change_history', 'R-C-REL'],
    ['release notes mentioning a CVE stay release notes', 'confluence', { title: 'Release Notes 2.5 - fixes CVE-2026-1111' }, 'change_history', 'R-C-REL'],
    ['Confluence meeting notes', 'confluence', { title: 'Meeting notes' }, 'change_history', 'R-FALLBACK'],
    ['Jira-only label rule does not apply to Confluence', 'confluence', { title: 'x', labels: ['wont-fix'] }, 'change_history', 'R-FALLBACK'],
    ['empty object', 'jira', {}, 'change_history', 'R-FALLBACK'],
    ['null body', 'jira', null, 'change_history', 'R-FALLBACK'],
    ['unparseable string body', 'jira', 'not json', 'change_history', 'R-FALLBACK'],
    ['Confluence page with no title', 'confluence', {}, 'change_history', 'R-FALLBACK'],
];

for (const [n, s, b, c, r] of T) {
    test(`classify: ${n}`, () => {
        assert.deepEqual(cl(s, b, R), { category: c, ruleId: r });
    });
}

test('classify: every category is exercised at least twice', () => {
    const m = new Map<string, number>();
    for (const [, , , c] of T) m.set(c, (m.get(c) ?? 0) + 1);
    for (const c of ['design_architecture', 'risk_decisions', 'testing_verification', 'known_defects', 'security_vulns', 'field_incidents', 'change_history']) {
        assert.ok((m.get(c) ?? 0) >= 2, `${c} has fewer than 2 cases`);
    }
});

test('classify: result does not depend on rule array order', () => {
    const v = [...R].reverse();
    for (const [, s, b] of T) assert.deepEqual(cl(s, b, v), cl(s, b, R));
});

test('classify: disabled rule is skipped', () => {
    const v = R.map((x) => (x.id === 'R-J-DEFLABEL' ? { ...x, enabled: false } : x));
    assert.deepEqual(cl('jira', W, v), { category: 'change_history', ruleId: 'R-J-BUGDONE' });
});

test('classify: no rules at all returns the implicit fallback id', () => {
    assert.deepEqual(cl('jira', W, []), { category: 'change_history', ruleId: NM });
});

test('secondary categories (proposal): security won\'t-fix is also a known defect', () => {
    const b = M(W, (x) => (x.fields.summary = 'Auth bypass CVE-2026-1234'));
    assert.deepEqual(al('jira', b, R), ['known_defects']);
    assert.deepEqual(al('jira', J('Bug', 'Token leak', { la: ['security'] }), R), ['known_defects']);
    assert.deepEqual(al('jira', W, R), []);
});

// ---- validation ----
const D = (f: (x: Ru[]) => Ru[]): ReturnType<typeof va> => va(f(structuredClone(R)));
const H = (v: ReturnType<typeof va>, t: string): boolean => v.some((e) => e.l === 'error' && e.m.includes(t));

test('validate: default ruleset has no errors and no warnings', () => {
    assert.deepEqual(va(R), []);
});

test('validate: not an array', () => assert.ok(H(va({}), 'list of rules')));

test('validate: duplicate id (case-insensitive)', () => {
    assert.ok(H(D((x) => [...x, { ...x[0], id: 'r-c-rel', order: 11 }]), 'Duplicate id'));
});

test('validate: unknown category id', () => {
    assert.ok(H(D((x) => { (x[0] as { category: string }).category = 'defects'; return x; }), "Unknown category 'defects'"));
});

test('validate: invalid regex', () => {
    assert.ok(H(D((x) => { x[0].conditions.title_re = '(['; return x; }), 'not a valid regular expression'));
});

test('validate: unknown condition and unknown property', () => {
    assert.ok(H(D((x) => { (x[0].conditions as Record<string, unknown>).priority = ['High']; return x; }), "Unknown condition 'priority'"));
    assert.ok(H(D((x) => { (x[0] as unknown as Record<string, unknown>).tags = []; return x; }), "Unknown property 'tags'"));
});

test('validate: bad status category value', () => {
    assert.ok(H(D((x) => { x[11].conditions.status_cats = ['open']; return x; }), "'open' is not one of"));
});

test('validate: shadowed rule is reported', () => {
    const v = D((x) => [...x, { ...x.find((e) => e.id === 'R-J-DEFLABEL') as Ru, id: 'R-DUP', order: 105 }]);
    assert.ok(H(v, "earlier rule 'R-J-DEFLABEL'"));
});

test('validate: narrower later rule is shadowed by a broader earlier one', () => {
    const v = D((x) => [...x, { id: 'R-NARROW', enabled: true, order: 110, source: 'jira', conditions: { labels_any: ['wont-fix'], types: ['Bug'] }, category: 'known_defects', rationale: 'x' }]);
    assert.ok(H(v, "Can never fire: earlier rule 'R-J-DEFLABEL'"));
});

test('validate: rules after an early catch-all are shadowed', () => {
    const v = D((x) => x.map((e) => (e.id === 'R-FALLBACK' ? { ...e, order: 5 } : e)));
    assert.ok(H(v, "earlier rule 'R-FALLBACK'"));
});

test('validate: missing fallback', () => {
    assert.ok(H(D((x) => x.filter((e) => e.id !== 'R-FALLBACK')), 'No enabled catch-all'));
    assert.ok(H(D((x) => x.map((e) => (e.id === 'R-FALLBACK' ? { ...e, enabled: false } : e))), 'No enabled catch-all'));
});

test('validate: Confluence rule with Jira-only condition can never fire', () => {
    assert.ok(H(D((x) => { x[0].conditions.types = ['Bug']; return x; }), 'Jira-only condition'));
});

test('validate: Jira rule testing spaces can never fire', () => {
    assert.ok(H(D((x) => { x[3].conditions.spaces = ['ARCH']; return x; }), "tests 'spaces'"));
});

test('validate: source any with Jira-only condition is a warning', () => {
    const v = D((x) => [...x.slice(0, -1), { id: 'R-W', enabled: true, order: 200, source: 'any', conditions: { types: ['Story'] }, category: 'change_history', rationale: 'x' }, x[x.length - 1]]);
    assert.ok(v.some((e) => e.l === 'warn' && e.m.includes("Set source to 'jira'")));
});

test('validate: category with no rule warns and names the gap rule', () => {
    const v = D((x) => x.filter((e) => e.category !== 'field_incidents'));
    assert.ok(v.some((e) => e.l === 'warn' && e.m.includes('G8')));
});

test('validate: shared order is a warning', () => {
    const v = D((x) => { x[1].order = 10; return x; });
    assert.ok(v.some((e) => e.l === 'warn' && e.m.includes('share order 10')));
});
