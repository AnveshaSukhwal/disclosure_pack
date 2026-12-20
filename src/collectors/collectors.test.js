import { beforeEach, describe, expect, it, vi } from 'vitest';

const requests = vi.hoisted(() => ({ requestJira: vi.fn(), requestConfluence: vi.fn() }));
vi.mock('@forge/api', () => ({
  default: { asApp: () => requests },
  route: (parts, ...values) => parts.reduce((path, part, index) => path + part + (values[index] ?? ''), ''),
}));
import { jf } from './jira.js';
import { cf } from './confluence.js';
import { createCaptureTriggers } from '../triggers.js';
import { createRepository } from '../platform/repository.js';
import { createInMemoryDriver } from '../platform/storageDriver.js';

const response = (body, status = 200, link = null) => ({
  ok: status === 200, status, json: async () => body, headers: { get: () => link },
});
beforeEach(() => vi.resetAllMocks());

describe('collector integration', () => {
  it('collects every Jira changelog and comment page and retains issue links', async () => {
    requests.requestJira
      .mockResolvedValueOnce(response({ id: '123', key: 'TEST-1', fields: {
        summary: 'Test issue', issuelinks: [{ id: '1', type: { name: 'Blocks' }, outwardIssue: { key: 'TEST-2' } }],
      } }))
      .mockResolvedValueOnce(response({ values: [{ id: 'h1', items: [] }], total: 2 }))
      .mockResolvedValueOnce(response({ values: [{ id: 'h2', items: [] }], total: 2 }))
      .mockResolvedValueOnce(response({ comments: [{ id: 'c1', body: 'First' }], total: 2 }))
      .mockResolvedValueOnce(response({ comments: [{ id: 'c2', body: 'Second' }], total: 2 }))
      .mockResolvedValueOnce(response([]));
    const result = await jf('123');
    expect(result.b.changelog.map(item => item.id)).toEqual(['h1', 'h2']);
    expect(result.b.comments.map(item => item.id)).toEqual(['c1', 'c2']);
    expect(result.b.links[0].out).toBe('TEST-2');
    expect(requests.requestJira.mock.calls[2][0]).toContain('startAt=1');
  });

  it('captures Confluence through M1 storage with paginated labels and versions', async () => {
    requests.requestConfluence
      .mockResolvedValueOnce(response({ id: '77', title: 'Architecture', spaceId: '1', body: { storage: { value: 'Body' } } }))
      .mockResolvedValueOnce(response({ results: [{ name: 'z' }], _links: { next: '/wiki/api/v2/pages/77/labels?cursor=labels2' } }))
      .mockResolvedValueOnce(response({ results: [{ name: 'a' }] }))
      .mockResolvedValueOnce(response({ results: [{ number: 2 }] }, 200, '</wiki/api/v2/pages/77/versions?cursor=versions2>; rel="next"'))
      .mockResolvedValueOnce(response({ results: [{ number: 1 }] }));
    const repository = createRepository(createInMemoryDriver());
    const triggers = createCaptureTriggers({ repository, confluenceCollector: cf,
      controls: { handleSourceDeletion: vi.fn() } });
    expect((await triggers.onConf({ eventType: 'avi:confluence:updated:page', content: { id: '77' } })).status).toBe('captured');
    const item = await repository.getEvidenceById('confluence:77');
    expect(item.category).toBe('Design and architecture');
    const stored = await repository.getImmutableSnapshot(item.snapshotRef);
    expect(stored.payload.labels).toEqual(['a', 'z']);
    expect(stored.payload.versions.map(version => version.n)).toEqual([1, 2]);
    expect((await repository.verifyLedgerIntegrity('confluence:77')).verified).toBe(true);
  });

  it.each([403, 404, 500])('propagates HTTP %s instead of declaring a source deleted', async status => {
    requests.requestJira.mockResolvedValue(response({}, status));
    requests.requestConfluence.mockResolvedValue(response({}, status));
    await expect(jf('123')).rejects.toThrow(String(status));
    await expect(cf('77')).rejects.toThrow(String(status));
  });
});
