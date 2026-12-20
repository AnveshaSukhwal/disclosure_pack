// Copied from /contracts/constants.js (Contracts v1). Only M1 changes the original.
export const EVIDENCE_CATEGORIES = [
  'Design and architecture',
  'Risk assessment and decisions',
  'Testing and verification',
  'Known defects and risk acceptance',
  'Security vulnerabilities and updates',
  'Field incidents and complaints',
  'Change and release history',
];

export const PROTECTED_INDEX_MARKER = 'Protected, pending counsel';

export const GAP_RULE_LABELS = {
  G1: 'Known defect shipped without documented risk acceptance',
  G2: 'No linked test or build evidence for completed work',
  G3: 'Vulnerability fixed after the SLA, or with no fix timeline',
  G4: 'No design or architecture document linked to release epics',
  G5: 'Evidence edited after release freeze',
  G6: 'Unclassified design or source-adjacent items',
  G7: 'Deletion or retention exposure while a hold is active',
  G8: 'Field incident not linked to a fix',
};

export const SLA_BOUNDS = {
  highGapHours: { min: 1, max: 168 },
  mediumGapDays: { min: 1, max: 90 },
  lowGapDays: { min: 1, max: 180 },
};