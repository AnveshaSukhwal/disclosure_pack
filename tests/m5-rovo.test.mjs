import test from 'node:test';
import assert from 'node:assert/strict';

import { NOTICES } from '../contracts/constants.js';
import { createEvidenceItem, createLegalHold } from '../contracts/entities.js';
import { createInMemoryDriver } from '../src/platform/storageDriver.js';
import { createRepository } from '../src/platform/repository.js';
import { requireReadOnlyAction } from '../src/platform/permissions.js';
import { createM5Actions } from '../src/m5.js';

const actorContext = { accountId: 'acct-m5-test' };

function release(id = 'rel-m5-test') {
  return {
    id,
    product: 'Disclosure Pack Test Product',
    version: '1.0.0',
    label: 'v1.0.0',
    name: 'Release 1.0.0',
    status: 'in_review',
    shippedAt: null,
    frozenAt: null,
    scope: { fixVersions: [], epics: [], labels: [] },
  };
}

function gap(overrides = {}) {
  return {
    id: 'gap-m5-test-1',
    releaseId: 'rel-m5-test',
    ruleId: 'G2',
    severity: 'high',
    title: 'Test evidence was not found in the evidence checked.',
    evidenceIds: ['jira:TEST-1'],
    relatedIssueKey: 'TEST-1',
    relatedIssueUrl: '/browse/TEST-1',
    status: 'open',
    rationale: 'The recorded evidence set contains no linked test record.',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: null,
    detectedAt: '2026-12-20T12:00:00.000Z',
    updatedAt: '2026-12-20T12:00:00.000Z',
    ...overrides,
  };
}

function evidence(overrides = {}) {
  return createEvidenceItem({
    id: 'jira:TEST-1',
    source: 'jira',
    sourceId: 'TEST-1',
    category: 'Testing and verification',
    title: 'Test evidence title',
    url: 'https://example.atlassian.net/browse/TEST-1',
    releaseIds: ['rel-m5-test'],
    ...overrides,
  });
}

async function setup() {
  const repository = createRepository(createInMemoryDriver());
  await repository.saveRelease(release());
  const actions = createM5Actions({ repository, readOnlyGuard: requireReadOnlyAction });
  return {
    repository,
    listGaps: actions.listGaps,
    getReleaseSummary: actions.getReleaseSummary,
    draftDisclosureIndex: actions.draftDisclosureIndex,
  };
}

test('listGaps returns contract fields, evidence references, coverage, and disclaimer', async () => {
  const { repository, listGaps } = await setup();
  await repository.upsertGap(gap());
  await repository.saveGapEvaluation('rel-m5-test', { complete: true });

  const result = await listGaps({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'ok');
  assert.equal(result.coverage, 'complete');
  assert.equal(result.count, 1);
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
  assert.deepEqual(result.gaps[0], {
    id: 'gap-m5-test-1',
    releaseId: 'rel-m5-test',
    ruleId: 'G2',
    severity: 'high',
    title: 'Test evidence was not found in the evidence checked.',
    evidenceIds: ['jira:TEST-1'],
    relatedIssueKey: 'TEST-1',
    relatedIssueUrl: '/browse/TEST-1',
    status: 'open',
    rationale: 'The recorded evidence set contains no linked test record.',
    detectedAt: '2026-12-20T12:00:00.000Z',
  });
  assert.equal(Object.hasOwn(result.gaps[0], 'acknowledgeReason'), false);
  assert.equal(Object.hasOwn(result.gaps[0], 'resolutionNote'), false);
});

test('listGaps applies severity and status filters without changing stored gaps', async () => {
  const { repository, listGaps } = await setup();
  await repository.upsertGap(gap());
  await repository.upsertGap(gap({
    id: 'gap-m5-test-2',
    severity: 'low',
    status: 'acknowledged',
    acknowledgeReason: 'Reviewed by counsel',
  }));

  const result = await listGaps({ releaseId: 'rel-m5-test', severity: 'low', status: 'acknowledged' }, actorContext);

  assert.equal(result.count, 1);
  assert.equal(result.gaps[0].id, 'gap-m5-test-2');
  assert.deepEqual((await repository.listGapsByRelease('rel-m5-test')).map((item) => item.status), ['open', 'acknowledged']);
});

test('listGaps rejects invalid release IDs and unsupported filter values', async () => {
  const { listGaps } = await setup();

  await assert.rejects(listGaps({ releaseId: '   ' }, actorContext), /releaseId must be a non-empty string/);
  await assert.rejects(listGaps({ releaseId: 'rel-m5-test', severity: 'urgent' }, actorContext), /severity must be one of/);
  await assert.rejects(listGaps({ releaseId: 'rel-m5-test', status: 'pending' }, actorContext), /status must be one of/);

  const unknownRelease = await listGaps({ releaseId: 'rel-not-stored' }, actorContext);
  assert.equal(unknownRelease.status, 'unavailable');
  assert.equal(unknownRelease.reason, 'release_not_found');
});

test('listGaps distinguishes an empty real result and unknown evaluation coverage', async () => {
  const { listGaps } = await setup();

  const result = await listGaps({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'empty');
  assert.equal(result.count, 0);
  assert.deepEqual(result.gaps, []);
  assert.equal(result.coverage, 'unknown');
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
});

test('listGaps requires an authenticated context before reading data', async () => {
  let readAttempted = false;
  const listGaps = createM5Actions({
    repository: {
      async getRelease() {
        readAttempted = true;
        return release();
      },
    },
  }).listGaps;

  await assert.rejects(listGaps({ releaseId: 'rel-m5-test' }, {}), /Authentication required/);
  assert.equal(readAttempted, false);
});

test('getReleaseSummary reports real release counts, evidence references, gaps, and active direct-scope holds', async () => {
  const { repository, getReleaseSummary } = await setup();
  await repository.upsertEvidence(evidence());
  await repository.upsertGap(gap());
  await repository.saveGapEvaluation('rel-m5-test', {
    complete: true,
    evaluatedAt: '2026-12-20T12:30:00.000Z',
  });
  await repository.saveHold(createLegalHold({
    id: 'hold-m5-test',
    name: 'Release hold',
    reason: 'Preserve records for review',
    createdBy: 'acct-m5-test',
    createdAt: '2026-12-20T12:00:00.000Z',
    scope: { type: 'release', releaseId: 'rel-m5-test', jql: null, label: null },
    snapshotCount: 1,
  }));

  const result = await getReleaseSummary({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'ok');
  assert.equal(result.release.releaseId, 'rel-m5-test');
  assert.equal(result.evidence.total, 1);
  assert.equal(result.evidence.byCategory['Testing and verification'], 1);
  assert.deepEqual(result.evidence.references[0], {
    evidenceId: 'jira:TEST-1',
    category: 'Testing and verification',
    classificationLabel: 'None',
    source: 'jira',
    sourceId: 'TEST-1',
    url: 'https://example.atlassian.net/browse/TEST-1',
  });
  assert.equal(result.gaps.recordedOpenTotal, 1);
  assert.equal(result.gaps.recordedOpenBySeverity.high, 1);
  assert.equal(result.holds.activeReleaseScopedCount, 1);
  assert.equal(result.holds.coverage, 'direct_release_scope_only');
  assert.equal(result.evaluation.coverage, 'complete');
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
});

test('getReleaseSummary follows evidence cursors through all pages', async () => {
  const { repository, getReleaseSummary } = await setup();
  for (let index = 0; index < 205; index += 1) {
    await repository.upsertEvidence(evidence({
      id: `jira:TEST-${index}`,
      sourceId: `TEST-${index}`,
      url: `https://example.atlassian.net/browse/TEST-${index}`,
    }));
  }

  const result = await getReleaseSummary({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.evidence.total, 205);
  assert.equal(result.evidence.references.length, 205);
});

test('getReleaseSummary reports a missing release as unavailable', async () => {
  const { getReleaseSummary } = await setup();

  const result = await getReleaseSummary({ releaseId: 'rel-not-stored' }, actorContext);

  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'release_not_found');
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
});

test('getReleaseSummary distinguishes empty stored data from unknown evaluation coverage', async () => {
  const { getReleaseSummary } = await setup();

  const result = await getReleaseSummary({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'empty');
  assert.equal(result.evidence.total, 0);
  assert.equal(result.gaps.recordedTotal, 0);
  assert.equal(result.holds.activeReleaseScopedCount, 0);
  assert.equal(result.evaluation.coverage, 'unknown');
  assert.match(result.evaluation.message, /No complete evaluation record/);
});

test('getReleaseSummary masks protected evidence references and withholds their URLs', async () => {
  const { repository, getReleaseSummary } = await setup();
  await repository.upsertEvidence(evidence({
    id: 'confluence:secret-1',
    source: 'confluence',
    sourceId: 'secret-1',
    title: 'Confidential architecture details',
    url: 'https://example.atlassian.net/wiki/secret-1',
    classification: 'trade_secret',
    metadata: { confidentialDetail: 'must not escape' },
  }));

  const result = await getReleaseSummary({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.evidence.protectedCount, 1);
  assert.deepEqual(result.evidence.references[0], {
    evidenceId: 'confluence:secret-1',
    category: 'Testing and verification',
    classificationLabel: 'Protected, pending counsel',
    protected: true,
  });
  assert.equal(JSON.stringify(result).includes('Confidential architecture details'), false);
  assert.equal(Object.hasOwn(result.evidence.references[0], 'sourceId'), false);
  assert.equal(Object.hasOwn(result.evidence.references[0], 'url'), false);
  assert.equal(JSON.stringify(result).includes('confidentialDetail'), false);
});

test('getReleaseSummary reports partial evaluation data without claiming complete coverage', async () => {
  const { repository, getReleaseSummary } = await setup();
  await repository.upsertEvidence(evidence());
  await repository.saveGapEvaluation('rel-m5-test', {
    complete: false,
    inaccessible: 2,
    processed: 8,
  });

  const result = await getReleaseSummary({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'ok');
  assert.equal(result.evidence.total, 1);
  assert.equal(result.evaluation.coverage, 'incomplete');
  assert.match(result.evaluation.message, /incomplete source coverage/);
});

test('draftDisclosureIndex groups real evidence and reports permitted citations', async () => {
  const { repository, draftDisclosureIndex } = await setup();
  await repository.upsertEvidence(evidence());
  await repository.upsertEvidence(evidence({
    id: 'confluence:TEST-PAGE',
    source: 'confluence',
    sourceId: 'TEST-PAGE',
    category: 'Design and architecture',
    title: 'Architecture notes',
    url: 'https://example.atlassian.net/wiki/TEST-PAGE',
  }));
  await repository.saveGapEvaluation('rel-m5-test', { complete: true });

  const result = await draftDisclosureIndex({ releaseId: 'rel-m5-test' }, actorContext);
  const testingGroup = result.groups.find((group) => group.category === 'Testing and verification');
  const designGroup = result.groups.find((group) => group.category === 'Design and architecture');

  assert.equal(result.status, 'ok');
  assert.equal(result.totalItems, 2);
  assert.equal(result.coverage, 'complete');
  assert.equal(testingGroup.count, 1);
  assert.equal(testingGroup.items[0].evidenceId, 'jira:TEST-1');
  assert.equal(testingGroup.items[0].citation.url, 'https://example.atlassian.net/browse/TEST-1');
  assert.equal(designGroup.items[0].untrustedTitle, 'Architecture notes');
  assert.equal(result.citations.available, 2);
  assert.match(result.sourceTextHandling, /untrusted data/);
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
});

test('draftDisclosureIndex reports a missing release as unavailable', async () => {
  const { draftDisclosureIndex } = await setup();

  const result = await draftDisclosureIndex({ releaseId: 'rel-not-stored' }, actorContext);

  assert.equal(result.status, 'unavailable');
  assert.equal(result.reason, 'release_not_found');
  assert.equal(result.disclaimer, NOTICES.READINESS_DISCLAIMER);
});

test('draftDisclosureIndex distinguishes an empty evidence set and unknown coverage', async () => {
  const { draftDisclosureIndex } = await setup();

  const result = await draftDisclosureIndex({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.status, 'empty');
  assert.equal(result.totalItems, 0);
  assert.ok(result.groups.every((group) => group.count === 0));
  assert.equal(result.coverage, 'unknown');
  assert.match(result.message, /Evaluation coverage is unknown/);
});

test('draftDisclosureIndex masks protected evidence and withholds its source ID and URL', async () => {
  const { repository, draftDisclosureIndex } = await setup();
  await repository.upsertEvidence(evidence({
    id: 'confluence:secret-1',
    source: 'confluence',
    sourceId: 'secret-1',
    title: 'Protected disclosure text',
    url: 'https://example.atlassian.net/wiki/secret-1',
    classification: 'privileged_review',
  }));

  const result = await draftDisclosureIndex({ releaseId: 'rel-m5-test' }, actorContext);
  const item = result.groups.find((group) => group.count > 0).items[0];

  assert.equal(item.untrustedTitle, 'Protected, pending counsel');
  assert.equal(item.protected, true);
  assert.equal(item.citation.status, 'withheld_protected');
  assert.equal(Object.hasOwn(item, 'sourceId'), false);
  assert.equal(Object.hasOwn(item.citation, 'url'), false);
  assert.equal(JSON.stringify(result).includes('Protected disclosure text'), false);
  assert.equal(JSON.stringify(result).includes('wiki/secret-1'), false);
});

test('draftDisclosureIndex follows evidence pagination through all pages', async () => {
  const { repository, draftDisclosureIndex } = await setup();
  for (let index = 0; index < 205; index += 1) {
    await repository.upsertEvidence(evidence({
      id: `jira:INDEX-${index}`,
      sourceId: `INDEX-${index}`,
      url: `https://example.atlassian.net/browse/INDEX-${index}`,
    }));
  }

  const result = await draftDisclosureIndex({ releaseId: 'rel-m5-test' }, actorContext);

  assert.equal(result.totalItems, 205);
  assert.equal(result.groups.find((group) => group.category === 'Testing and verification').items.length, 205);
});

test('draftDisclosureIndex marks an unprotected record with no URL as missing a citation', async () => {
  const { repository } = await setup();
  await repository.upsertEvidence(evidence());
  const actions = createM5Actions({
    repository: {
      ...repository,
      async listEvidence(query) {
        const page = await repository.listEvidence(query);
        return { ...page, items: page.items.map((item) => ({ ...item, url: '' })) };
      },
    },
    readOnlyGuard: requireReadOnlyAction,
  });

  const result = await actions.draftDisclosureIndex({ releaseId: 'rel-m5-test' }, actorContext);
  const item = result.groups.find((group) => group.count > 0).items[0];

  assert.equal(item.citation.status, 'missing');
  assert.equal(Object.hasOwn(item.citation, 'url'), false);
  assert.equal(result.citations.missing, 1);
});
