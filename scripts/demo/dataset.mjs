/** Fictional records only. Fixed timestamps make rehearsals reproducible. */
export const CLOCK = '2026-12-20T12:00:00.000Z';
export const MARKER = 'disclosure-m2-demo';
const CREATED = '2026-10-01T10:00:00.000Z';
const UPDATED = '2026-11-20T10:00:00.000Z';
const modules = ['Sensor calibration', 'Alarm acknowledgement', 'Battery telemetry', 'Bluetooth pairing',
  'Dose history export', 'Watchdog recovery', 'Service diagnostics'];
const activities = ['validate boundary values', 'exercise power-loss recovery', 'record verification trace',
  'review error handling', 'verify operator guidance'];

export function buildDataset() {
  const releases = ['2.4', '2.5'].map((version, index) => ({
    id: `rel-demo-${version}`, product: 'AsterVale Devices — PulseBridge infusion monitor (fictional)',
    version, label: `Demo v${version}`, name: `PulseBridge ${version}`, status: index ? 'release_candidate' : 'shipped',
    shippedAt: index ? null : '2026-12-10T00:00:00.000Z', frozenAt: '2026-12-01T00:00:00.000Z',
    scope: { fixVersions: [], epics: [], labels: [`${MARKER}-${version.replace('.', '-')}`] }, isSample: true,
  }));
  const issues = []; const pages = [];
  for (const [r, release] of releases.entries()) {
    const pageNames = ['Architecture — alarm isolation', 'Test report — system verification',
      'Risk assessment — residual usability risks', 'Release notes', 'Test report — recovery and field diagnostics'];
    for (let p = 0; p < 5; p++) {
      const sourceId = String(9001 + r * 5 + p);
      const labels = [MARKER, ...release.scope.labels,
        ['architecture', 'test-report', 'risk-assessment', 'release-notes', 'test-report'][p]];
      pages.push({ source: 'confluence', sourceId, releaseId: release.id,
        title: `${pageNames[p]} — PulseBridge ${release.version}`, labels,
        description: `FICTIONAL DEMO ONLY. AsterVale Devices ${release.version}. ` +
          ['Documents separation of alarm processing from telemetry. Review covers watchdog recovery and operator notification.',
            'Verification protocol AV-PB-42. Boundary and recovery checks passed on the synthetic bench fixture; supporting issue links identify the covered work.',
            'Residual usability risks reviewed in a fictional engineering exercise. This prose is not a structured approval and does not establish risk acceptance.',
            'Release record for the fictional PulseBridge monitor. Includes verification scope and known limitations; no patient data is present.',
            'Recovery protocol AV-PB-51. Power-cycle, reconnect and telemetry replay results recorded against the linked work items.'][p],
        metadata: { sourceCreatedAt: CREATED, sourceUpdatedAt: UPDATED, labels },
      });
    }
    for (let i = 0; i < 35; i++) {
      const sourceId = String(1001 + r * 35 + i); const key = `AVD-${r * 35 + i + 1}`;
      const title = `${modules[i % modules.length]}: ${activities[Math.floor(i / modules.length)]}`;
      const labels = [MARKER, ...release.scope.labels];
      issues.push({ source: 'jira', sourceId, releaseId: release.id, key, title, type: 'Task', labels,
        description: `FICTIONAL DEMO ONLY. ${title} for PulseBridge ${release.version}. ` +
          `Bench unit PB-${String(i + 1).padStart(3, '0')}; expected outcome: recover without losing the operator-visible event trace. ` +
          'Evidence is synthetic and must not be used as clinical or regulatory proof.',
        comment: `Fictional QA review: repeat the ${modules[i % modules.length].toLowerCase()} scenario after a cold restart. Attach results to the linked verification report.`,
        metadata: { issueKey: key, issueType: 'Task', sourceCreatedAt: CREATED, sourceUpdatedAt: UPDATED,
          statusCategory: 'done', resolution: 'Fixed', resolvedAt: UPDATED, labels,
          linkedEvidenceIds: [`confluence:${9002 + r * 5}`] },
      });
    }
  }
  // Three intentionally incomplete records; all other records are controls.
  // The late-fixed security issue is a Task: G1 is specifically about defects.
  Object.assign(issues[0], { title: 'Alarm acknowledgement is delayed after reconnect', type: 'Bug',
    description: 'FICTIONAL DEMO ONLY. Known shipped defect: reconnect can delay acknowledgement by two seconds. No risk acceptance approver or rationale is recorded.' });
  Object.assign(issues[0].metadata, { issueType: 'Bug', statusCategory: 'new', resolution: null, resolvedAt: null });
  Object.assign(issues[1], { title: 'Synthetic security advisory: diagnostic session expiry', labels: [...issues[1].labels, 'vulnerability'] });
  Object.assign(issues[1].metadata, { labels: issues[1].labels, detectedAt: CREATED, resolvedAt: '2026-11-15T10:00:00.000Z' });
  issues[2].metadata.sourceUpdatedAt = '2026-12-05T10:00:00.000Z';
  issues[2].title = 'Post-freeze edit: battery telemetry acceptance threshold';
  // Controls prevent tuning rules merely to hide the planted findings.
  Object.assign(issues[3], { title: 'Resolved pre-shipment calibration defect', type: 'Bug' });
  issues[3].metadata.issueType = 'Bug';
  Object.assign(issues[4], { title: 'Synthetic security advisory: timely parser fix', labels: [...issues[4].labels, 'vulnerability'] });
  Object.assign(issues[4].metadata, { labels: issues[4].labels, detectedAt: '2026-11-01T10:00:00.000Z' });
  return { schemaVersion: 1, marker: MARKER, evaluatedAt: CLOCK, releases, issues, pages,
    expected: [{ ruleId: 'G1', evidenceId: 'jira:1001' }, { ruleId: 'G3', evidenceId: 'jira:1002' },
      { ruleId: 'G5', evidenceId: 'jira:1003' }] };
}
