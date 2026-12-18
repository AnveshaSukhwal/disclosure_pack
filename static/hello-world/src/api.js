const isDevMode =
  process.env.REACT_APP_DEV_MODE === 'true' &&
  process.env.NODE_ENV !== 'production';

let bridgePromise = null;

function getBridge() {
  if (!bridgePromise) {
    bridgePromise = isDevMode
      ? import('./devMock')
      : import('@forge/bridge');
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

export function getReleases() {
  return call('getReleases');
}

export function getReleaseSummary(version) {
  return call('getReleaseSummary', { version });
}

export function getEvidence(version, filters = {}) {
  return call('getEvidence', { version, filters });
}

export function getEvidenceDetail(id) {
  return call('getEvidenceDetail', { id });
}

export function getGaps(version) {
  return call('getGaps', { version });
}

export function acknowledgeGap(id, reason) {
  return call('acknowledgeGap', { id, reason });
}

export function resolveGap(id, note, evidenceId) {
  return call('resolveGap', { id, note, evidenceId });
}

export function getHolds(version) {
  return call('getHolds', version ? { version } : {});
}

export function createHold(payload) {
  return call('createHold', payload);
}

export function releaseHold(id, releaseReason) {
  return call('releaseHold', { id, releaseReason });
}

export function getBundles(version) {
  return call('getBundles', version ? { version } : {});
}

export function generateBundle(version) {
  return call('generateBundle', { version });
}

export function verifyBundle(id) {
  return call('verifyBundle', { id });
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
