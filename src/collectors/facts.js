/**
 * Evidence facts are explicit source fields, not conclusions inferred from prose.
 * Custom field IDs can be configured in settings.m2.customFields. Missing data
 * stays null so rules report what was not found rather than inventing an answer.
 */
export function extractJiraFacts(issue, settings = {}) {
  const fields = issue.fields ?? {};
  const mapping = settings.m2?.customFields ?? {};
  const value = name => /^customfield_\d+$/.test(mapping[name]) ? fields[mapping[name]] ?? null : null;
  const approver = value('riskApprover');
  const fixRelations = settings.m2?.fixLinkDescriptions ?? ['is fixed by', 'is resolved by'];
  const fixIssueKeys = [];
  const linkedIssueKeys = [];
  for (const link of fields.issuelinks ?? []) {
    for (const direction of ['inward', 'outward']) {
      const target = link[`${direction}Issue`];
      if (!target?.key) continue;
      linkedIssueKeys.push(target.key);
      const description = String(link.type?.[direction] ?? '').toLowerCase();
      if (fixRelations.some(relation => String(relation).toLowerCase() === description)) fixIssueKeys.push(target.key);
    }
  }
  return {
    issueKey: issue.key, issueType: fields.issuetype?.name ?? null,
    status: fields.status?.name ?? null, statusCategory: fields.status?.statusCategory?.key ?? null,
    resolution: fields.resolution?.name ?? null, resolvedAt: fields.resolutiondate ?? null,
    sourceCreatedAt: fields.created ?? null, sourceUpdatedAt: fields.updated ?? null,
    detectedAt: value('detectedAt') ?? fields.created ?? null,
    fixDueAt: value('fixDueAt') ?? fields.duedate ?? null,
    retentionExpiresAt: value('retentionExpiresAt'),
    riskAcceptance: { approver: typeof approver === 'string' ? approver : approver?.accountId ?? null,
      rationale: typeof value('riskRationale') === 'string' ? value('riskRationale') : null },
    labels: [...(fields.labels ?? [])].sort(), projectKey: fields.project?.key ?? null,
    parentKey: fields.parent?.key ?? null,
    linkedIssueKeys: [...new Set(linkedIssueKeys)].sort(), fixIssueKeys: [...new Set(fixIssueKeys)].sort(),
    subtasks: (fields.subtasks ?? []).map(item => ({ id: String(item.id), key: item.key })),
    devInfoStatus: 'not_verified_in_day1_spike',
  };
}
