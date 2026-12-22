import api, { route } from '@forge/api';
import { requireActor } from '../platform/permissions.js';

/**
 * Enqueueing grants an app-context worker access to project evidence. Check
 * actual product permissions as the caller, rather than trusting payload roles
 * or the prototype's permissive role fallback.
 */
export async function authorizeBackfill(context, settings) {
  const actor = requireActor(context);
  const projects = settings.scopeRules?.includeJiraProjects ?? [];
  if (!projects.length) throw new Error('Configure allowed Jira projects before starting backfill.');
  for (const project of projects) {
    const response = await api.asUser().requestJira(
      route`/rest/api/3/mypermissions?projectKey=${project}&permissions=ADMINISTER_PROJECTS`,
    );
    if (!response.ok) {
  throw new Error(`Unable to verify permission for project ${project}: HTTP ${response.status}`);
}
    const result = await response.json();
    if (!result.permissions?.ADMINISTER_PROJECTS?.havePermission) throw new Error('Project administrator permission is required for every configured project.');
  }
  return actor;
}

/** Changing the project allowlist requires Jira global administration. */
export async function authorizeEngineConfiguration(context) {
  const actor = requireActor(context);
  const response = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!response.ok) throw new Error(`Unable to verify administrator permission: HTTP ${response.status}`);
  const result = await response.json();
  if (!result.permissions?.ADMINISTER?.havePermission) throw new Error('Jira administrator permission is required to configure evidence capture.');
  return actor;
}
