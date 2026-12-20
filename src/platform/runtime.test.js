import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ store: new Map(), push: vi.fn(), userJira: vi.fn(), appJira: vi.fn(), appConfluence: vi.fn() }));
vi.mock('@forge/kvs', () => ({
  WhereConditions: { beginsWith: prefix => prefix },
  kvs: {
    get: async key => structuredClone(mocks.store.get(key)),
    set: async (key, value) => { mocks.store.set(key, structuredClone(value)); },
    transact: () => {
      const pending = [];
      const transaction = { set: (key, value) => { pending.push([key, structuredClone(value)]); return transaction; },
        execute: async () => { for (const [key, value] of pending) mocks.store.set(key, value); } };
      return transaction;
    },
    query: () => {
      let prefix; let offset = 0; let limit = 10;
      const query = { where: (_field, value) => { prefix = value; return query; },
        limit: value => { limit = value; return query; }, cursor: value => { offset = Number(value); return query; },
        getMany: async () => {
          const keys = [...mocks.store.keys()].filter(key => key.startsWith(prefix)).sort();
          return { results: keys.slice(offset, offset + limit).map(key => ({ key, value: structuredClone(mocks.store.get(key)) })),
            nextCursor: keys.length > offset + limit ? String(offset + limit) : undefined };
        } };
      return query;
    },
  },
}));
vi.mock('@forge/events', () => ({ Queue: class { push(value) { return mocks.push(value); } } }));
vi.mock('@forge/api', () => ({
  default: { asUser: () => ({ requestJira: mocks.userJira }),
    asApp: () => ({ requestJira: mocks.appJira, requestConfluence: mocks.appConfluence }) },
  route: (parts, ...values) => parts.reduce((path, part, index) => path + part + (values[index] ?? ''), ''),
}));
vi.mock('@forge/resolver', () => ({ default: class {
  definitions = {};
  define(name, fn) { this.definitions[name] = fn; }
  getDefinitions() { return this.definitions; }
} }));

import { repo, enqueueCapture } from './runtime.js';
import { handler, onAsyncJob } from '../index.js';
import { filtersToContract, releaseArgs } from '../../static/hello-world/src/contractAdapters.js';

const response = body => ({ ok: true, status: 200, json: async () => body });

it('preserves evidence filtering through the team UI contract adapters and legacy callers', async () => {
  const releases = await handler.getReleases({ payload: {} });
  const observedSources = new Set();
  for (const release of releases) {
    const args = releaseArgs(release.version);
    const all = await handler.getEvidence({ payload: args });
    for (const source of new Set(all.map(item => item.source))) {
      observedSources.add(source);
      const expected = all.filter(item => item.source === source);
      for (const filters of [{ source }, filtersToContract({ source })]) {
        expect(await handler.getEvidence({ payload: { ...args, filters } })).toEqual(expected);
      }
    }
    expect(await handler.getEvidence({ payload: { ...args, filters: filtersToContract({ source: 'All' }) } })).toEqual(all);
  }
  expect([...observedSources].sort()).toEqual(['Bitbucket', 'Confluence', 'Jira']);
});
const release = { id: 'rel-real', product: 'Device', version: '1', status: 'shipped', shippedAt: '2026-12-01T00:00:00Z',
  scope: { fixVersions: ['1'], epics: [], labels: [] } };
beforeEach(async () => {
  mocks.store.clear(); vi.clearAllMocks(); mocks.push.mockResolvedValue({ jobId: 'forge-job' });
  mocks.userJira.mockResolvedValue(response({ permissions: { ADMINISTER_PROJECTS: { havePermission: true } } }));
  await repo.saveRelease(release);
  await repo.saveSettings({ ...await repo.getSettings(), scopeRules: { includeJiraProjects: ['APP'], includeConfluenceSpaces: [] } });
});

it('runs resolver → durable job → Forge queue worker → categorized evidence and persisted gaps', async () => {
  mocks.appJira.mockImplementation(async path => {
    if (path.includes('serverInfo')) return response({ baseUrl: 'https://example.atlassian.net' });
    if (path.includes('search/jql')) return response({ issues: [{ id: '1', key: 'APP-1' }], isLast: true });
    if (path.includes('/changelog')) return response({ values: [], total: 0 });
    if (path.includes('/comment')) return response({ comments: [], total: 0 });
    if (path.includes('/remotelink')) return response([]);
    return response({ id: '1', key: 'APP-1', fields: { summary: 'Deferred defect', issuetype: { name: 'Bug' },
      project: { key: 'APP' }, created: '2026-11-01T00:00:00Z', updated: '2026-11-20T00:00:00Z',
      labels: ['wont-fix'], status: { name: 'Done', statusCategory: { key: 'done' } }, resolution: { name: "Won't Fix" } } });
  });
  const result = await handler.triggerReleaseSync({ payload: { releaseId: release.id }, context: { accountId: 'admin' } });
  expect(result.job.status).toBe('queued');
  expect(mocks.push.mock.calls[0][0].concurrency).toEqual({ key: 'm2-evidence-writer', limit: 1 });
  const finished = await onAsyncJob({ body: mocks.push.mock.calls[0][0].body });
  expect(finished.status).toBe('completed');
  const evidence = await repo.getEvidenceById('jira:1');
  expect(evidence.category).toBe('Known defects and risk acceptance');
  expect(evidence.releaseIds).toEqual([release.id]);
  expect((await repo.listGapsByRelease(release.id)).map(gap => gap.ruleId)).toContain('G1');
  expect((await repo.getGapEvaluation(release.id)).findings).toBeGreaterThan(0);
  expect(mocks.userJira).toHaveBeenCalled();
});

it('fails closed when the caller lacks project administration permission', async () => {
  mocks.userJira.mockResolvedValue(response({ permissions: { ADMINISTER_PROJECTS: { havePermission: false } } }));
  await expect(handler.triggerReleaseSync({ payload: { releaseId: release.id }, context: { accountId: 'viewer', isProjectAdmin: true } })).rejects.toThrow('administrator');
  expect(mocks.push).not.toHaveBeenCalled();
});

it('queues compact product events through the same serialization boundary', async () => {
  await enqueueCapture('jira', { eventType: 'avi:jira:updated:issue', atlassianId: 'actor',
    issue: { id: '1', key: 'APP-1', fields: { description: 'Do not enqueue source bodies' } } });
  const pushed = mocks.push.mock.calls[0][0];
  expect(pushed.body.captureEvent.issue).toEqual({ id: '1', key: 'APP-1' });
  expect(pushed.concurrency).toEqual({ key: 'm2-evidence-writer', limit: 1 });
  expect((await enqueueCapture('confluence', { selfGenerated: true, content: { id: '3' } })).status).toBe('ignored');
});

it('configuration requires a real global admin and registration validates canonical scope', async () => {
  await expect(handler.configureEvidenceEngine({ payload: { includeJiraProjects: ['APP'] }, context: { accountId: 'viewer' } })).rejects.toThrow('administrator');
  mocks.userJira.mockResolvedValue(response({ permissions: {
    ADMINISTER: { havePermission: true }, ADMINISTER_PROJECTS: { havePermission: true },
  } }));
  const saved = await handler.configureEvidenceEngine({ payload: { includeJiraProjects: ['APP'],
    m2: { vulnerabilitySlaDays: 14, customFields: { riskApprover: 'customfield_10001' } } }, context: { accountId: 'admin' } });
  expect(saved.m2.vulnerabilitySlaDays).toBe(14);
  await expect(handler.registerEvidenceRelease({ payload: { release: { ...release, scope: { fixVersions: [], labels: [], epics: [] } } },
    context: { accountId: 'admin' } })).rejects.toThrow('empty');
  expect((await handler.registerEvidenceRelease({ payload: { release }, context: { accountId: 'admin' } })).id).toBe(release.id);
});
