import {
  unwrapList, releaseArgs, filtersToContract, releaseToUi, evidenceToUi,
  gapToUi, holdToUi, holdInputToContract, bundleToUi, summaryToUi,
} from './contractAdapters';
import { registerReleases } from './releaseLabel';
const isDevMode =
  process.env.REACT_APP_DEV_MODE === 'true' &&
  process.env.NODE_ENV !== 'production';

let bridgePromise = null;

function getBridge() {
  if (!bridgePromise) {
    bridgePromise = isDevMode ? import('./devMock') : import('@forge/bridge');
  }
  return bridgePromise;
}

export function isBrowserDevMode() {
  return isDevMode;
}

export function isDemoPresentationMode() {
  if (!isDevMode || typeof window === 'undefined' || !window.location) {
    return false;
  }
  return new URLSearchParams(window.location.search).get('demo') === '1';
}

export async function call(name, payload) {
  const bridge = await getBridge();
  return bridge.invoke(name, payload);
}

export async function getContext() {
  const bridge = await getBridge();
  return bridge.view.getContext();
}

export function getViewContext() {
  return getContext();
}

export async function openProductPath(path) {
  if (!path) {
    return null;
  }
  const bridge = await getBridge();
  if (bridge.router && typeof bridge.router.open === 'function') {
    return bridge.router.open(path);
  }
  return null;
}

export async function getReleases() {
  const list = unwrapList(await call('getReleases')).map(releaseToUi);
  registerReleases(list);
  return list;
}

export async function getReleaseSummary(version) {
  return summaryToUi(await call('getReleaseSummary', releaseArgs(version)));
}

export async function getEvidence(version, filters = {}) {
  const res = await call('getEvidence', {
    ...releaseArgs(version),
    filters: filtersToContract(filters),
  });
  return unwrapList(res).map((i) => evidenceToUi(i, version));
}

export async function getEvidenceDetail(id) {
  const res = await call('getEvidenceDetail', { id, evidenceId: id });
  const base = res && res.item ? { ...res.item, ledger: res.ledger } : res;
  return evidenceToUi(base);
}

export async function getGaps(version) {
  return unwrapList(await call('getGaps', releaseArgs(version))).map(gapToUi);
}

export async function acknowledgeGap(id, reason) {
  return gapToUi(await call('acknowledgeGap', { id, gapId: id, reason }));
}

export async function resolveGap(id, note, evidenceId) {
  return gapToUi(await call('resolveGap', { id, gapId: id, note, evidenceId }));
}

export async function getHolds(version) {
  const res = await call('getHolds', version ? releaseArgs(version) : {});
  return unwrapList(res).map(holdToUi);
}

export async function createHold(payload) {
  return holdToUi(await call('createHold', holdInputToContract(payload)));
}

export async function releaseHold(id, releaseReason) {
  return holdToUi(await call('releaseHold', { id, holdId: id, releaseReason }));
}

export async function getBundles(version) {
  const res = await call('getBundles', version ? releaseArgs(version) : {});
  return unwrapList(res).map(bundleToUi);
}

// Real bundles are async (queued, in progress, completed). Poll until done so the wizard can keep awaiting one call.
export async function generateBundle(version) {
  const first = bundleToUi(await call('generateBundle', releaseArgs(version)));
  if (!first || !['queued', 'in_progress'].includes(first.statusCode)) {
    return first;
  }
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    const list = await getBundles(version);
    const current = list.find((b) => b.id === first.id);
    if (current && current.statusCode === 'completed') return current;
    if (current && current.statusCode === 'failed') {
      throw new Error('Bundle generation failed.');
    }
  }
  throw new Error('Bundle generation is taking longer than expected. Please retry.');
}

export function verifyBundle(id) {
  return call('verifyBundle', { id, bundleId: id });
}

export function getIssueEvidenceStatus(issueKey) {
  return call('getIssueEvidenceStatus', { issueKey });
}

export function updateIssueClassification(issueKey, classification) {
  return call('updateIssueClassification', { issueKey, classification });
}

export function getPageTags(contentId, spaceKey) {
  return call('getPageTags', { contentId, spaceKey });
}

export function savePageTags(payload) {
  return call('savePageTags', payload);
}

export function getSettings() {
  return call('getSettings');
}

export function saveSettings(settings) {
  return call('saveSettings', settings);
}
export function triggerReleaseSync(version) {
  return call('triggerReleaseSync', releaseArgs(version));
}

export function getJobStatus(jobId) {
  return call('getJobStatus', { jobId });
}