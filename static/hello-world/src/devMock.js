// Env-flag dev mode mock for running the Custom UI in a plain browser
// when REACT_APP_DEV_MODE=true. Mirrors the resolver JSON shapes so UI
// components use only src/api.js without importing fixtures directly.

const EVIDENCE_CATEGORIES = [
  'Design and architecture',
  'Testing and verification',
  'Known defects',
  'Other evidence',
];

const TRADE_SECRET_CLASSIFICATIONS = [
  'None',
  'Protected, pending counsel',
  'Trade secret — restricted',
  'Public / non-confidential',
];

const PAGE_TAG_CLASSIFICATIONS = [
  'none',
  'confidential',
  'trade_secret',
];

const SLA_BOUNDS = {
  highGapHours: { min: 1, max: 168 },
  mediumGapDays: { min: 1, max: 90 },
  lowGapDays: { min: 1, max: 180 },
};

const mockReleases = [
  {
    version: '2.5',
    label: 'v2.5',
    name: 'Release v2.5',
    status: 'In readiness review',
    isSample: true,
  },
  {
    version: '2.4',
    label: 'v2.4',
    name: 'Release v2.4',
    status: 'Release candidate',
    isSample: true,
  },
  {
    version: '2.3',
    label: 'v2.3',
    name: 'Release v2.3',
    status: 'Shipped — archived snapshot',
    isSample: true,
  },
];

function createGeneratedEvidenceBatch(release, specs) {
  return specs.map(([id, title, source, category, classification, dateStr]) => ({
    id,
    release,
    title,
    source,
    category,
    classification,
    status: 'hashed',
    hash: `sample-hash-${id.toLowerCase()}`,
    algorithm: 'SHA-256 (sample)',
    capturedAt: `${dateStr}T12:00:00Z`,
    history: [`Captured on ${dateStr} (sample hash recorded)`],
    isSample: true,
  }));
}

const headlineEvidence = [
  {
    id: 'MED-142',
    release: '2.4',
    title: 'Sensor reading defect under low-battery load',
    source: 'Jira',
    category: 'Known defects',
    classification: 'None',
    status: 'hashed',
    hash: 'sample-hash-med-142',
    algorithm: 'SHA-256 (sample)',
    capturedAt: '2026-12-10T09:15:00Z',
    history: [
      'Captured on 10 Dec (sample hash recorded)',
      'Updated on 12 Dec (status sync check)',
    ],
    isSample: true,
  },
  {
    id: 'MED-155',
    release: '2.4',
    title: 'Thermal calibration check',
    source: 'Jira',
    category: 'Testing and verification',
    classification: 'None',
    status: 'collected',
    hash: null,
    algorithm: null,
    capturedAt: '2026-12-12T10:20:00Z',
    history: ['Collected on 12 Dec (hashing pending)'],
    isSample: true,
  },
  {
    id: 'DOC-01',
    release: '2.4',
    title: 'Device architecture overview',
    source: 'Confluence',
    category: 'Design and architecture',
    classification: 'Protected, pending counsel',
    status: 'hashed',
    hash: 'sample-hash-doc-01',
    algorithm: 'SHA-256 (sample)',
    capturedAt: '2026-12-09T14:30:00Z',
    history: ['Captured on 9 Dec (sample hash recorded)'],
    isSample: true,
  },
  {
    id: 'DOC-02',
    release: '2.4',
    title: 'Release verification results',
    source: 'Confluence',
    category: 'Testing and verification',
    classification: 'None',
    status: 'hashed',
    hash: 'sample-hash-doc-02',
    algorithm: 'SHA-256 (sample)',
    capturedAt: '2026-12-11T16:45:00Z',
    history: ['Captured on 11 Dec (sample hash recorded)'],
    isSample: true,
  },
  {
    id: 'BIT-204',
    release: '2.4',
    title: 'Firmware bootloader CRC verification PR #204',
    source: 'Bitbucket',
    category: 'Testing and verification',
    classification: 'Trade secret — restricted',
    status: 'hashed',
    hash: 'sample-hash-bit-204-modified',
    algorithm: 'SHA-256 (sample)',
    capturedAt: '2026-12-11T18:10:00Z',
    history: [
      'Captured on 11 Dec (sample-hash-bit-204-original)',
      'Post-capture edit detected on 15 Dec (sample-hash-bit-204-modified)',
    ],
    isSample: true,
  },
  {
    id: 'MED-098',
    release: '2.3',
    title: 'Battery endurance test results',
    source: 'Jira',
    category: 'Testing and verification',
    classification: 'None',
    status: 'hashed',
    hash: 'sample-hash-med-098',
    algorithm: 'SHA-256 (sample)',
    capturedAt: '2026-12-01T11:00:00Z',
    history: ['Captured on 1 Dec (sample hash recorded)'],
    isSample: true,
  },
];

const additional24Specs = [
  ['MED-143', 'Watchdog timer recovery issue', 'Jira', 'Known defects', 'None', '2026-12-08'],
  ['MED-144', 'BLE pairing timeout retry fix', 'Jira', 'Known defects', 'None', '2026-12-08'],
  ['MED-145', 'ADC noise filter calibration', 'Jira', 'Testing and verification', 'None', '2026-12-09'],
  ['MED-146', 'Power rail brownout handling', 'Jira', 'Design and architecture', 'Protected, pending counsel', '2026-12-09'],
  ['MED-147', 'Diagnostic log rotation check', 'Jira', 'Testing and verification', 'None', '2026-12-09'],
  ['MED-148', 'Firmware rollback smoke test', 'Jira', 'Testing and verification', 'None', '2026-12-10'],
  ['MED-149', 'Display contrast threshold defect', 'Jira', 'Known defects', 'None', '2026-12-10'],
  ['MED-150', 'SPI bus mutex contention bug', 'Jira', 'Known defects', 'None', '2026-12-10'],
  ['MED-151', 'Hardware revision compatibility note', 'Jira', 'Other evidence', 'None', '2026-12-11'],
  ['MED-152', 'Field service tool handshake check', 'Jira', 'Testing and verification', 'None', '2026-12-11'],
  ['MED-153', 'Battery charger thermal cutoff test', 'Jira', 'Testing and verification', 'None', '2026-12-11'],
  ['MED-154', 'Third-party notice attribution task', 'Jira', 'Other evidence', 'Public / non-confidential', '2026-12-12'],
  ['MED-156', 'Enclosure ingress test sign-off', 'Jira', 'Testing and verification', 'None', '2026-12-12'],
  ['DOC-03', 'Power management state diagram', 'Confluence', 'Design and architecture', 'Trade secret — restricted', '2026-12-07'],
  ['DOC-04', 'EMC pre-compliance lab summary', 'Confluence', 'Testing and verification', 'None', '2026-12-08'],
  ['DOC-05', 'Threat model review notes v2.4', 'Confluence', 'Design and architecture', 'Protected, pending counsel', '2026-12-09'],
  ['DOC-06', 'Known anomalies customer advisory draft', 'Confluence', 'Known defects', 'None', '2026-12-10'],
  ['DOC-07', 'Sensor calibration SOP', 'Confluence', 'Other evidence', 'Trade secret — restricted', '2026-12-10'],
  ['DOC-08', 'Automated bench test coverage report', 'Confluence', 'Testing and verification', 'None', '2026-12-11'],
  ['DOC-09', 'Manufacturing test fixture checklist', 'Confluence', 'Other evidence', 'None', '2026-12-11'],
  ['DOC-10', 'Release readiness meeting minutes', 'Confluence', 'Other evidence', 'None', '2026-12-12'],
  ['DOC-11', 'Memory safety review sign-off', 'Confluence', 'Design and architecture', 'None', '2026-12-13'],
  ['BIT-201', 'PR #201 Sensor ADC filter implementation', 'Bitbucket', 'Design and architecture', 'Trade secret — restricted', '2026-12-08'],
  ['BIT-202', 'PR #202 Brownout ISR unit tests', 'Bitbucket', 'Testing and verification', 'None', '2026-12-09'],
  ['BIT-203', 'PR #203 BLE retry state guard', 'Bitbucket', 'Known defects', 'None', '2026-12-10'],
  ['BIT-205', 'PR #205 Watchdog feed interval patch', 'Bitbucket', 'Known defects', 'None', '2026-12-11'],
  ['BIT-206', 'PR #206 Telemetry packet schema update', 'Bitbucket', 'Design and architecture', 'None', '2026-12-11'],
  ['BIT-207', 'Pipeline #884 Firmware CI test suite', 'Bitbucket', 'Testing and verification', 'None', '2026-12-12'],
  ['BIT-208', 'PR #208 Flash wear-leveling soak test', 'Bitbucket', 'Testing and verification', 'None', '2026-12-12'],
  ['BIT-209', 'Tag v2.4.0-rc1 build manifest', 'Bitbucket', 'Other evidence', 'None', '2026-12-13'],
  ['BIT-210', 'PR #210 Diagnostic export redaction filter', 'Bitbucket', 'Other evidence', 'Protected, pending counsel', '2026-12-13'],
];

const additional25Specs = [
  ['MED-201', 'OTA delta patch signature check', 'Jira', 'Design and architecture', 'Trade secret — restricted', '2026-12-14'],
  ['MED-202', 'Cold-boot latency regression defect', 'Jira', 'Known defects', 'None', '2026-12-14'],
  ['MED-203', 'UART framing error recovery test', 'Jira', 'Testing and verification', 'None', '2026-12-14'],
  ['MED-204', 'Low-power sleep wake source audit', 'Jira', 'Design and architecture', 'None', '2026-12-14'],
  ['MED-205', 'Battery gauge drift defect', 'Jira', 'Known defects', 'None', '2026-12-15'],
  ['MED-206', 'Clinical usability feedback item', 'Jira', 'Other evidence', 'None', '2026-12-15'],
  ['MED-207', 'Encrypted storage key rotation test', 'Jira', 'Testing and verification', 'Protected, pending counsel', '2026-12-15'],
  ['MED-208', 'Hardware errata workaround task', 'Jira', 'Known defects', 'None', '2026-12-15'],
  ['MED-209', 'Production provisioning script check', 'Jira', 'Testing and verification', 'None', '2026-12-16'],
  ['MED-210', 'Release notes compliance review', 'Jira', 'Other evidence', 'None', '2026-12-16'],
  ['MED-211', 'Sensor saturation boundary test', 'Jira', 'Testing and verification', 'None', '2026-12-16'],
  ['MED-212', 'Audit trail export schema ticket', 'Jira', 'Other evidence', 'None', '2026-12-16'],
  ['DOC-21', 'v2.5 OTA architecture specification', 'Confluence', 'Design and architecture', 'Trade secret — restricted', '2026-12-14'],
  ['DOC-22', 'v2.5 Verification test matrix', 'Confluence', 'Testing and verification', 'None', '2026-12-14'],
  ['DOC-23', 'Cybersecurity SBOM review notes', 'Confluence', 'Other evidence', 'None', '2026-12-15'],
  ['DOC-24', 'Battery gauge drift mitigation note', 'Confluence', 'Known defects', 'None', '2026-12-15'],
  ['DOC-25', 'Hardware errata engineering memo', 'Confluence', 'Design and architecture', 'Protected, pending counsel', '2026-12-15'],
  ['DOC-26', 'Environmental chamber test log', 'Confluence', 'Testing and verification', 'None', '2026-12-16'],
  ['DOC-27', 'Supplier component change notice', 'Confluence', 'Other evidence', 'None', '2026-12-16'],
  ['DOC-28', 'v2.5 Pre-release gate summary', 'Confluence', 'Other evidence', 'None', '2026-12-16'],
  ['BIT-301', 'PR #301 OTA signature verifier', 'Bitbucket', 'Design and architecture', 'Trade secret — restricted', '2026-12-14'],
  ['BIT-302', 'PR #302 Cold-boot clock init fix', 'Bitbucket', 'Known defects', 'None', '2026-12-14'],
  ['BIT-303', 'PR #303 UART fuzz test harness', 'Bitbucket', 'Testing and verification', 'None', '2026-12-15'],
  ['BIT-304', 'PR #304 Sleep wake interrupt guard', 'Bitbucket', 'Testing and verification', 'None', '2026-12-15'],
  ['BIT-305', 'Pipeline #912 Static analysis report', 'Bitbucket', 'Testing and verification', 'None', '2026-12-15'],
  ['BIT-306', 'PR #306 Key rotation unit tests', 'Bitbucket', 'Testing and verification', 'Protected, pending counsel', '2026-12-16'],
  ['BIT-307', 'PR #307 Provisioning CLI checksum', 'Bitbucket', 'Other evidence', 'None', '2026-12-16'],
  ['BIT-308', 'Tag v2.5.0-alpha2 build artifact', 'Bitbucket', 'Other evidence', 'None', '2026-12-16'],
];

const additional23Specs = [
  ['MED-099', 'Enclosure latch tolerance issue', 'Jira', 'Known defects', 'None', '2026-11-28'],
  ['MED-100', 'USB-C power negotiation test', 'Jira', 'Testing and verification', 'None', '2026-11-29'],
  ['MED-101', 'Bootloader version pinning task', 'Jira', 'Design and architecture', 'None', '2026-11-30'],
  ['MED-102', 'Packaging drop test verification', 'Jira', 'Testing and verification', 'None', '2026-12-01'],
  ['MED-103', 'Labeling artwork approval record', 'Jira', 'Other evidence', 'Public / non-confidential', '2026-12-02'],
  ['DOC-90', 'v2.3 System architecture baseline', 'Confluence', 'Design and architecture', 'Protected, pending counsel', '2026-11-28'],
  ['DOC-91', 'v2.3 Final QA test report', 'Confluence', 'Testing and verification', 'None', '2026-11-30'],
  ['DOC-92', 'v2.3 Release sign-off minutes', 'Confluence', 'Other evidence', 'None', '2026-12-01'],
  ['DOC-93', 'v2.3 Known anomalies log', 'Confluence', 'Known defects', 'None', '2026-12-02'],
  ['BIT-101', 'PR #101 Bootloader lock fuse check', 'Bitbucket', 'Design and architecture', 'None', '2026-11-29'],
  ['BIT-102', 'PR #102 USB-C PD compliance tests', 'Bitbucket', 'Testing and verification', 'None', '2026-11-30'],
  ['BIT-103', 'Pipeline #740 v2.3 release regression', 'Bitbucket', 'Testing and verification', 'None', '2026-12-01'],
  ['BIT-104', 'Tag v2.3.0 signed release archive', 'Bitbucket', 'Other evidence', 'None', '2026-12-02'],
];

const mockEvidenceItems = [
  ...headlineEvidence,
  ...createGeneratedEvidenceBatch('2.4', additional24Specs),
  ...createGeneratedEvidenceBatch('2.5', additional25Specs),
  ...createGeneratedEvidenceBatch('2.3', additional23Specs),
];

const mockGaps = [
  {
    id: 'GAP-001',
    release: '2.4',
    severity: 'High',
    title: 'No recorded risk acceptance found for a known defect',
    rationale:
      'Risk acceptance documentation was not found in the evidence checked for MED-142.',
    relatedIssueKey: 'MED-142',
    relatedIssueUrl: '/browse/MED-142',
    relatedEvidenceId: 'MED-142',
    relatedEvidenceLabel: 'MED-142',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-002',
    release: '2.4',
    severity: 'Medium',
    title: 'Test evidence not found for completed work',
    rationale:
      'Linked verification results were not found in the evidence checked for MED-167.',
    relatedIssueKey: 'MED-167',
    relatedIssueUrl: '/browse/MED-167',
    relatedEvidenceId: null,
    relatedEvidenceLabel: 'MED-167',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-003',
    release: '2.4',
    severity: 'Medium',
    title: 'Signed hardware addendum not linked to the release',
    rationale:
      'A signed hardware delta addendum was not found in the evidence checked for Release v2.4.',
    relatedIssueKey: null,
    relatedIssueUrl: null,
    relatedEvidenceId: null,
    relatedEvidenceLabel: 'Release v2.4',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-006',
    release: '2.4',
    severity: 'Low',
    title: 'Secondary calibration log appendix not found in the evidence checked',
    rationale:
      'Supporting bench appendix notes were not found in the evidence checked for MED-155.',
    relatedIssueKey: 'MED-155',
    relatedIssueUrl: '/browse/MED-155',
    relatedEvidenceId: 'MED-155',
    relatedEvidenceLabel: 'MED-155',
    status: 'Acknowledged',
    acknowledgeReason: 'Bench appendix scheduled to attach with final QA export.',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '2026-12-14T15:00:00Z',
    isSample: true,
  },
  {
    id: 'GAP-007',
    release: '2.5',
    severity: 'High',
    title: 'OTA signing key rotation sign-off not found in the evidence checked',
    rationale:
      'Security sign-off for OTA key rotation was not found in the evidence checked for MED-201.',
    relatedIssueKey: 'MED-201',
    relatedIssueUrl: '/browse/MED-201',
    relatedEvidenceId: 'MED-201',
    relatedEvidenceLabel: 'MED-201',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-008',
    release: '2.5',
    severity: 'Medium',
    title: 'Cold-boot regression fix verification not found in the evidence checked',
    rationale:
      'Post-fix regression run was not found in the evidence checked for MED-202.',
    relatedIssueKey: 'MED-202',
    relatedIssueUrl: '/browse/MED-202',
    relatedEvidenceId: 'MED-202',
    relatedEvidenceLabel: 'MED-202',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-009',
    release: '2.5',
    severity: 'Low',
    title: 'Supplier notice attachment not found in the evidence checked',
    rationale:
      'Vendor datasheet attachment was not found in the evidence checked for DOC-27.',
    relatedIssueKey: null,
    relatedIssueUrl: null,
    relatedEvidenceId: 'DOC-27',
    relatedEvidenceLabel: 'DOC-27',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
  {
    id: 'GAP-004',
    release: '2.3',
    severity: 'Medium',
    title: 'Release sign-off record not found in the evidence checked',
    rationale:
      'A final release sign-off page was not found in the evidence checked for Release v2.3.',
    relatedIssueKey: null,
    relatedIssueUrl: null,
    relatedEvidenceId: 'DOC-92',
    relatedEvidenceLabel: 'DOC-92',
    status: 'Resolved',
    acknowledgeReason: '',
    resolutionNote: 'Linked DOC-92 release sign-off minutes from Confluence.',
    resolvedEvidenceId: 'DOC-92',
    updatedAt: '2026-12-03T10:00:00Z',
    isSample: true,
  },
  {
    id: 'GAP-005',
    release: '2.3',
    severity: 'Low',
    title: 'Secondary component changelog not found in the evidence checked',
    rationale:
      'Supporting component notes were not found in the evidence checked for MED-098.',
    relatedIssueKey: 'MED-098',
    relatedIssueUrl: '/browse/MED-098',
    relatedEvidenceId: 'MED-098',
    relatedEvidenceLabel: 'MED-098',
    status: 'Open',
    acknowledgeReason: '',
    resolutionNote: '',
    resolvedEvidenceId: '',
    updatedAt: '',
    isSample: true,
  },
];

const mockHolds = [
  {
    id: 'HOLD-01',
    name: 'Release v2.4 review',
    scope: 'Release v2.4',
    scopeType: 'release',
    release: '2.4',
    query: '',
    reason: 'Pre-disclosure snapshot hold while counsel reviews MED-142 and BIT-204.',
    status: 'Active',
    createdAt: '10 Dec 2026',
    releasedAt: null,
    note: 'A hold preserves a snapshot; it does not prevent deletion of the original Jira issue.',
    isSample: true,
  },
  {
    id: 'HOLD-02',
    name: 'Safety label audit query',
    scope: 'project = MED AND labels = safety-review',
    scopeType: 'query',
    release: null,
    query: 'project = MED AND labels = safety-review',
    reason: 'Historical query snapshot check for prior safety review.',
    status: 'Released',
    createdAt: '02 Dec 2026',
    releasedAt: '08 Dec 2026',
    note: 'A hold preserves a snapshot; it does not prevent deletion of the original Jira issue.',
    isSample: true,
  },
];

const mockBundles = [
  {
    id: 'BUNDLE-2.4-SAMPLE',
    release: '2.4',
    status: 'Generated (sample)',
    evidenceCount: 36,
    openGapsCount: 3,
    activeHoldsCount: 1,
    bundleHash: 'sample-bundle-hash-2-4',
    generatedAt: '2026-12-15T16:20:00Z',
    expectedHashes: {
      'BIT-204': 'sample-hash-bit-204-original',
    },
    artifacts: {
      manifest: JSON.stringify(
        {
          schema: 'disclosure-pack-sample/v1',
          release: 'v2.4',
          generatedAt: '2026-12-15T16:20:00Z',
          counts: { evidenceItems: 36, openGaps: 3, activeHolds: 1 },
          disclaimer: 'Readiness tooling, not legal advice.',
          isSample: true,
        },
        null,
        2
      ),
      evidenceIndex: JSON.stringify(
        [
          { id: 'MED-142', source: 'Jira', category: 'Known defects', status: 'hashed' },
          { id: 'DOC-01', source: 'Confluence', category: 'Design and architecture', status: 'hashed' },
          { id: 'BIT-204', source: 'Bitbucket', category: 'Testing and verification', status: 'hashed' },
          { id: 'MED-155', source: 'Jira', category: 'Testing and verification', status: 'collected' },
        ],
        null,
        2
      ),
      hashList: [
        'sample-hash-med-142  MED-142  Sensor reading defect under low-battery load',
        'sample-hash-doc-01   DOC-01   Device architecture overview',
        'sample-hash-doc-02   DOC-02   Release verification results',
        'sample-hash-bit-204-original  BIT-204  Firmware bootloader CRC verification PR #204',
        'MISSING_HASH         MED-155  Thermal calibration check',
      ].join('\n'),
    },
    isSample: true,
  },
];

const mockPageTags = [
  {
    contentId: 'DOC-01',
    spaceKey: 'ENG',
    classification: 'trade_secret',
    release: '2.4',
    updatedAt: '2026-12-09T14:30:00Z',
    isSample: true,
  },
  {
    contentId: 'DOC-02',
    spaceKey: 'QA',
    classification: 'confidential',
    release: '2.4',
    updatedAt: '2026-12-11T16:45:00Z',
    isSample: true,
  },
];

let currentMockSettings = {
  categoryMapping: {
    jiraIssueTypes: {
      Bug: 'Known defects',
      Epic: 'Design and architecture',
      Story: 'Other evidence',
      Test: 'Testing and verification',
    },
    confluenceLabels: {
      'architecture-spec': 'Design and architecture',
      'verification-report': 'Testing and verification',
      'risk-acceptance': 'Known defects',
    },
  },
  scopeRules: {
    includeJiraProjects: ['MED'],
    includeConfluenceSpaces: ['ENG', 'QA'],
    includeBitbucketRepos: ['device-firmware'],
  },
  ruleToggles: {
    requireRiskAcceptanceForKnownDefects: true,
    requireTestEvidenceForCompletedWork: true,
    requireArchitectureLinkPerRelease: true,
  },
  slaThresholds: {
    highGapHours: 48,
    mediumGapDays: 7,
    lowGapDays: 14,
  },
  isSample: true,
};

const mockIssueClassificationOverrides = {};

const MODULE_CONTEXT_MAP = {
  'jira:projectPage': {
    moduleKey: 'disclosure-pack-hello-world-project-page',
    extension: {
      type: 'jira:projectPage',
      project: { id: '10000', key: 'MED' },
    },
  },
  'jira:adminPage': {
    moduleKey: 'disclosure-pack-admin-page',
    extension: {
      type: 'jira:adminPage',
    },
  },
  'jira:issuePanel': {
    moduleKey: 'disclosure-pack-issue-panel',
    extension: {
      type: 'jira:issuePanel',
      issue: { id: '10142', key: 'MED-142' },
      project: { id: '10000', key: 'MED' },
    },
  },
  'confluence:contentBylineItem': {
    moduleKey: 'disclosure-pack-confluence-byline',
    extension: {
      type: 'confluence:contentBylineItem',
      content: { id: 'DOC-01', type: 'page' },
      space: { key: 'ENG' },
    },
  },
};

function getQueryParam(name) {
  if (typeof window === 'undefined' || !window.location || !window.location.search) {
    return null;
  }
  return new URLSearchParams(window.location.search).get(name);
}

function countActiveHoldsForRelease(version) {
  return mockHolds.filter(
    (hold) => hold.status === 'Active' && (hold.release === version || !hold.release)
  ).length;
}

function computeReleaseStats(version) {
  const releaseEvidence = mockEvidenceItems.filter((item) => item.release === version);
  const evidenceByCategory = {};
  EVIDENCE_CATEGORIES.forEach((cat) => {
    evidenceByCategory[cat] = 0;
  });
  releaseEvidence.forEach((item) => {
    evidenceByCategory[item.category] = (evidenceByCategory[item.category] || 0) + 1;
  });

  const openReleaseGaps = mockGaps.filter(
    (gap) => gap.release === version && gap.status === 'Open'
  );
  const gapsBySeverity = { High: 0, Medium: 0, Low: 0 };
  openReleaseGaps.forEach((gap) => {
    if (Object.prototype.hasOwnProperty.call(gapsBySeverity, gap.severity)) {
      gapsBySeverity[gap.severity] += 1;
    }
  });

  return {
    evidenceByCategory,
    gapsBySeverity,
    activeHolds: countActiveHoldsForRelease(version),
    totalEvidence: releaseEvidence.length,
    openGaps: openReleaseGaps.length,
  };
}

function buildBundleArtifacts(version, releaseEvidence, openGapsCount, activeHoldsCount, expectedHashes = {}) {
  const manifestObj = {
    schema: 'disclosure-pack-sample/v1',
    release: `v${version}`,
    generatedAt: new Date().toISOString(),
    counts: {
      evidenceItems: releaseEvidence.length,
      openGaps: openGapsCount,
      activeHolds: activeHoldsCount,
    },
    disclaimer: 'Readiness tooling, not legal advice.',
    isSample: true,
  };

  const evidenceIndexObj = releaseEvidence.map((item) => ({
    id: item.id,
    title: item.title,
    source: item.source,
    category: item.category,
    classification: item.classification,
    status: item.status,
    hash: item.hash,
  }));

  const hashListText = releaseEvidence
    .map((item) => {
      const recorded = expectedHashes[item.id] || item.hash || 'MISSING_HASH';
      return `${recorded}  ${item.id}  ${item.title}`;
    })
    .join('\n');

  return {
    manifest: JSON.stringify(manifestObj, null, 2),
    evidenceIndex: JSON.stringify(evidenceIndexObj, null, 2),
    hashList: hashListText,
  };
}

function buildMockIssueStatus(issueKey) {
  const matched = mockEvidenceItems.find((item) => item.id === issueKey);
  const matchingHold = matched
    ? mockHolds.find((hold) => hold.release === matched.release && hold.status === 'Active')
    : null;
  const matchingGaps = mockGaps.filter(
    (gap) => gap.relatedIssueKey === issueKey && gap.status === 'Open'
  ).length;

  const status = matched
    ? matched.status || (matched.hash ? 'hashed' : 'collected')
    : 'missing';

  const classification = matched
    ? matched.classification
    : mockIssueClassificationOverrides[issueKey] || 'None';

  return {
    issueKey,
    status,
    captured: Boolean(matched),
    release: matched ? matched.release : null,
    category: matched ? matched.category : 'Not found in the evidence checked',
    classification,
    hash: matched ? matched.hash : null,
    holdActive: Boolean(matchingHold),
    holdName: matchingHold ? matchingHold.name : null,
    holdNote: 'A hold preserves a snapshot and does not prevent deletion of the original issue.',
    openGapsCount: matchingGaps,
    isSample: true,
  };
}

export async function getMockContext() {
  const paramModule = getQueryParam('module');
  const requestedModule =
    paramModule && MODULE_CONTEXT_MAP[paramModule] ? paramModule : 'jira:projectPage';
  const base = MODULE_CONTEXT_MAP[requestedModule];

  if (requestedModule === 'jira:issuePanel') {
    const issueKeyParam = getQueryParam('issueKey');
    if (issueKeyParam) {
      return {
        ...base,
        extension: {
          ...base.extension,
          issue: { id: '10142', key: issueKeyParam },
        },
        siteUrl: 'https://sample-dev-mode.atlassian.net',
        environmentType: 'DEVELOPMENT',
        isDevMock: true,
      };
    }
  }

  if (requestedModule === 'confluence:contentBylineItem') {
    const contentIdParam = getQueryParam('contentId');
    if (contentIdParam) {
      return {
        ...base,
        extension: {
          ...base.extension,
          content: { id: contentIdParam, type: 'page' },
        },
        siteUrl: 'https://sample-dev-mode.atlassian.net',
        environmentType: 'DEVELOPMENT',
        isDevMock: true,
      };
    }
  }

  return {
    ...base,
    siteUrl: 'https://sample-dev-mode.atlassian.net',
    environmentType: 'DEVELOPMENT',
    isDevMock: true,
  };
}

export const view = {
  getContext: getMockContext,
};

export const router = {
  open: async (location) => ({ openedInDevMode: location }),
};

export async function invoke(functionKey, payload = {}) {
  const simulatedError = getQueryParam('simulateError');

  if (simulatedError === 'all') {
    throw new Error('Simulated error: unable to reach sample backend.');
  }

  switch (functionKey) {
    case 'getReleases':
      return mockReleases.map((rel) => {
        const stats = computeReleaseStats(rel.version);
        return {
          version: rel.version,
          label: rel.label,
          name: rel.name,
          status: rel.status,
          activeHolds: stats.activeHolds,
          totalEvidence: stats.totalEvidence,
          openGaps: stats.openGaps,
          isSample: rel.isSample,
        };
      });

    case 'getReleaseSummary': {
      const version = payload.version || mockReleases[0].version;
      const found = mockReleases.find((r) => r.version === version);
      if (!found) {
        return null;
      }
      return {
        ...found,
        ...computeReleaseStats(version),
      };
    }

    case 'getEvidence': {
      const version = payload.version || mockReleases[0].version;
      const filters = payload.filters || {};
      const source = filters.source || 'All';
      const category = filters.category || 'All';
      return mockEvidenceItems.filter((item) => {
        const matchesRelease = item.release === version;
        const matchesSource = source === 'All' || item.source === source;
        const matchesCategory = category === 'All' || item.category === category;
        return matchesRelease && matchesSource && matchesCategory;
      });
    }

    case 'getEvidenceDetail':
      return mockEvidenceItems.find((item) => item.id === payload.id) || null;

    case 'getGaps': {
      const version = payload.version || mockReleases[0].version;
      return mockGaps
        .filter((gap) => gap.release === version)
        .map((gap) => ({ ...gap }));
    }

    case 'acknowledgeGap': {
      if (simulatedError === 'gapAction') {
        throw new Error('Simulated error: unable to save gap acknowledgement.');
      }
      const reason = String(payload.reason || payload.note || '').trim();
      if (reason.length < 10) {
        throw new Error('Acknowledgement reason must be at least 10 characters.');
      }
      const gap = mockGaps.find((item) => item.id === payload.id);
      if (!gap) {
        throw new Error('Potential gap not found in the evidence checked.');
      }
      gap.status = 'Acknowledged';
      gap.acknowledgeReason = reason;
      gap.updatedAt = new Date().toISOString();
      return { ...gap };
    }

    case 'resolveGap': {
      if (simulatedError === 'gapAction') {
        throw new Error('Simulated error: unable to resolve potential gap.');
      }
      const note = String(payload.note || '').trim();
      const evidenceId = String(payload.evidenceId || '').trim();
      if (!note) {
        throw new Error('Resolution note is required.');
      }
      if (!evidenceId) {
        throw new Error('Linked evidence record is required.');
      }
      const gap = mockGaps.find((item) => item.id === payload.id);
      if (!gap) {
        throw new Error('Potential gap not found in the evidence checked.');
      }
      const evidenceMatch = mockEvidenceItems.find((item) => item.id === evidenceId);
      if (!evidenceMatch) {
        throw new Error('Selected evidence record was not found in the evidence checked.');
      }
      gap.status = 'Resolved';
      gap.resolutionNote = note;
      gap.resolvedEvidenceId = evidenceMatch.id;
      gap.relatedEvidenceId = evidenceMatch.id;
      gap.relatedEvidenceLabel = evidenceMatch.id;
      gap.updatedAt = new Date().toISOString();
      return { ...gap };
    }

    case 'getHolds':
      return payload.version
        ? mockHolds
            .filter((hold) => hold.release === payload.version)
            .map((hold) => ({ ...hold }))
        : mockHolds.map((hold) => ({ ...hold }));

    case 'createHold': {
      if (simulatedError === 'holdAction') {
        throw new Error('Simulated error: unable to create legal hold.');
      }
      const name = String(payload.name || '').trim();
      const release = String(payload.release || '').trim();
      const reason = String(payload.reason || '').trim();
      if (!name) {
        throw new Error('Hold name is required.');
      }
      if (!release || !mockReleases.some((r) => r.version === release)) {
        throw new Error('Select a valid release for the hold scope.');
      }
      if (reason.length < 10) {
        throw new Error('Hold reason must be at least 10 characters.');
      }
      const newHold = {
        id: `HOLD-${String(mockHolds.length + 1).padStart(2, '0')}`,
        name,
        scope: `Release v${release}`,
        scopeType: 'release',
        release,
        query: '',
        reason,
        status: 'Active',
        createdAt: new Date().toLocaleDateString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        }),
        releasedAt: null,
        note: 'A hold preserves a snapshot; it does not prevent deletion of the original Jira issue.',
        isSample: true,
      };
      mockHolds.unshift(newHold);
      return { ...newHold };
    }

    case 'releaseHold': {
      if (simulatedError === 'holdAction') {
        throw new Error('Simulated error: unable to release legal hold.');
      }
      const id = String(payload.id || '').trim();
      const hold = mockHolds.find((item) => item.id === id);
      if (!hold) {
        throw new Error('Hold not found in the evidence checked.');
      }
      hold.status = 'Released';
      hold.releasedAt = new Date().toLocaleDateString('en-GB', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
      return { ...hold };
    }

    case 'getBundles':
      return payload.version
        ? mockBundles
            .filter((b) => b.release === payload.version)
            .map((b) => ({ ...b }))
        : mockBundles.map((b) => ({ ...b }));

    case 'generateBundle': {
      if (simulatedError === 'bundleGenerate') {
        throw new Error('Simulated error: unable to generate disclosure bundle.');
      }
      const version = payload.version || mockReleases[0].version;
      const rel = mockReleases.find((r) => r.version === version);
      if (!rel) {
        throw new Error('Selected release was not found.');
      }
      const releaseEvidence = mockEvidenceItems.filter(
        (item) => item.release === rel.version
      );
      const stats = computeReleaseStats(rel.version);
      const existing = mockBundles.find((b) => b.release === rel.version);
      const expectedHashes =
        (existing && existing.expectedHashes) ||
        (rel.version === '2.4' ? { 'BIT-204': 'sample-hash-bit-204-original' } : {});

      const generatedBundle = {
        id: `BUNDLE-${rel.version}-SAMPLE`,
        release: rel.version,
        status: 'Generated (sample)',
        evidenceCount: stats.totalEvidence,
        openGapsCount: stats.openGaps,
        activeHoldsCount: stats.activeHolds,
        bundleHash: `sample-bundle-hash-${rel.version.replace('.', '-')}`,
        generatedAt: new Date().toISOString(),
        expectedHashes,
        artifacts: buildBundleArtifacts(
          rel.version,
          releaseEvidence,
          stats.openGaps,
          stats.activeHolds,
          expectedHashes
        ),
        isSample: true,
      };
      const existingIndex = mockBundles.findIndex((b) => b.release === rel.version);
      if (existingIndex >= 0) {
        mockBundles[existingIndex] = generatedBundle;
      } else {
        mockBundles.push(generatedBundle);
      }
      return { ...generatedBundle };
    }

    case 'verifyBundle': {
      if (simulatedError === 'bundleVerify') {
        throw new Error('Simulated error: bundle verification service unavailable.');
      }
      const id = payload.id || 'BUNDLE-2.4-SAMPLE';
      const bundle = mockBundles.find((b) => b.id === id) || mockBundles[0];
      const version = bundle ? bundle.release : mockReleases[0].version;
      const releaseEvidence = mockEvidenceItems.filter(
        (item) => item.release === version
      );
      const expectedHashes = (bundle && bundle.expectedHashes) || {};
      const items = releaseEvidence.map((item) => {
        const expectedHash = expectedHashes[item.id] || item.hash;
        if (!item.hash) {
          return {
            id: item.id,
            title: item.title,
            passed: false,
            status: 'fail',
            expectedHash: 'None recorded',
            actualHash: 'Not found in the evidence checked',
            detail: 'Cryptographic hash not found in the evidence checked.',
          };
        }
        if (expectedHash !== item.hash) {
          return {
            id: item.id,
            title: item.title,
            passed: false,
            status: 'fail',
            expectedHash,
            actualHash: item.hash,
            detail: 'Hash mismatch: item appears modified after bundle capture.',
          };
        }
        return {
          id: item.id,
          title: item.title,
          passed: true,
          status: 'pass',
          expectedHash,
          actualHash: item.hash,
          detail: 'Sample hash matched bundle manifest.',
        };
      });
      const allPassed = items.length > 0 && items.every((item) => item.passed);
      return {
        id,
        release: version,
        verified: allPassed,
        checkedAt: new Date().toISOString(),
        bundleHash: bundle ? bundle.bundleHash : `sample-bundle-hash-${version}`,
        items,
        note: allPassed
          ? 'All checked evidence hashes matched the sample bundle manifest.'
          : 'One or more evidence items failed verification (tampered or missing hash).',
        isSample: true,
      };
    }

    case 'getIssueEvidenceStatus': {
      const issueKey = payload.issueKey || 'MED-142';
      return buildMockIssueStatus(issueKey);
    }

    case 'updateIssueClassification': {
      if (simulatedError === 'classification') {
        throw new Error('Simulated error: unable to update classification.');
      }
      const { issueKey, classification } = payload;
      if (!issueKey) {
        throw new Error('Issue key is required.');
      }
      if (!TRADE_SECRET_CLASSIFICATIONS.includes(classification)) {
        throw new Error('Invalid trade-secret classification.');
      }
      const matched = mockEvidenceItems.find((item) => item.id === issueKey);
      if (matched) {
        matched.classification = classification;
      } else {
        mockIssueClassificationOverrides[issueKey] = classification;
      }
      return buildMockIssueStatus(issueKey);
    }

    case 'getPageTags': {
      const contentId = payload.contentId || 'DOC-01';
      const spaceKey = payload.spaceKey || 'ENG';
      const existing = mockPageTags.find((tag) => tag.contentId === contentId);
      if (existing) {
        return { ...existing };
      }
      return {
        contentId,
        spaceKey,
        classification: 'none',
        release: mockReleases[0].version,
        updatedAt: null,
        isSample: true,
      };
    }

    case 'savePageTags': {
      if (simulatedError === 'pageTags') {
        throw new Error('Simulated error: unable to save Confluence page tags.');
      }
      const contentId = String(payload.contentId || '').trim();
      const spaceKey = String(payload.spaceKey || 'ENG').trim();
      const classification = String(payload.classification || '').trim();
      const release = String(payload.release || '').trim();
      if (!contentId) {
        throw new Error('Confluence content ID is required.');
      }
      if (!PAGE_TAG_CLASSIFICATIONS.includes(classification)) {
        throw new Error('Select a valid page classification.');
      }
      if (!mockReleases.some((r) => r.version === release)) {
        throw new Error('Select a valid release version.');
      }
      const updated = {
        contentId,
        spaceKey,
        classification,
        release,
        updatedAt: new Date().toISOString(),
        isSample: true,
      };
      const existingIndex = mockPageTags.findIndex(
        (tag) => tag.contentId === contentId
      );
      if (existingIndex >= 0) {
        mockPageTags[existingIndex] = updated;
      } else {
        mockPageTags.push(updated);
      }
      return { ...updated };
    }

    case 'getSettings':
      return JSON.parse(JSON.stringify(currentMockSettings));

    case 'saveSettings': {
      if (simulatedError === 'settings') {
        throw new Error('Simulated error: unable to save settings.');
      }
      const sla = payload.slaThresholds || {};
      const checks = [
        ['highGapHours', sla.highGapHours],
        ['mediumGapDays', sla.mediumGapDays],
        ['lowGapDays', sla.lowGapDays],
      ];
      checks.forEach(([field, val]) => {
        const num = Number(val);
        const bounds = SLA_BOUNDS[field];
        if (!Number.isInteger(num) || num < bounds.min || num > bounds.max) {
          throw new Error(
            `Invalid ${field}: must be a whole number between ${bounds.min} and ${bounds.max}.`
          );
        }
      });

      currentMockSettings = {
        categoryMapping: {
          jiraIssueTypes: {
            ...currentMockSettings.categoryMapping.jiraIssueTypes,
            ...((payload.categoryMapping && payload.categoryMapping.jiraIssueTypes) || {}),
          },
          confluenceLabels: {
            ...((payload.categoryMapping && payload.categoryMapping.confluenceLabels) ||
              currentMockSettings.categoryMapping.confluenceLabels),
          },
        },
        scopeRules: {
          includeJiraProjects: Array.isArray(payload.scopeRules && payload.scopeRules.includeJiraProjects)
            ? payload.scopeRules.includeJiraProjects
            : currentMockSettings.scopeRules.includeJiraProjects,
          includeConfluenceSpaces: Array.isArray(
            payload.scopeRules && payload.scopeRules.includeConfluenceSpaces
          )
            ? payload.scopeRules.includeConfluenceSpaces
            : currentMockSettings.scopeRules.includeConfluenceSpaces,
          includeBitbucketRepos: Array.isArray(
            payload.scopeRules && payload.scopeRules.includeBitbucketRepos
          )
            ? payload.scopeRules.includeBitbucketRepos
            : currentMockSettings.scopeRules.includeBitbucketRepos,
        },
        ruleToggles: {
          ...currentMockSettings.ruleToggles,
          ...(payload.ruleToggles || {}),
        },
        slaThresholds: {
          highGapHours: Number(sla.highGapHours),
          mediumGapDays: Number(sla.mediumGapDays),
          lowGapDays: Number(sla.lowGapDays),
        },
        savedAt: new Date().toISOString(),
        isSample: true,
      };
      return JSON.parse(JSON.stringify(currentMockSettings));
    }

    default:
      throw new Error(`Unknown mock resolver key: ${functionKey}`);
  }
}
