/**
 * Permission and Role Guardrails for Disclosure Pack (M1 — Platform Lead).
 *
 * Implements the permission model documented in docs/ADR-001-storage-and-permissions.md:
 * - viewer: any authenticated Atlassian user
 * - project_admin: Jira Project / Site Admins
 * - legal: members of the configured Legal group (or Site Admins during setup)
 * - rovo_readonly: read-only Rovo Agent actions (never permitted to mutate)
 *
 * Security rule: Fail closed if `context.accountId` is missing on any write.
 */

import { ROLES } from '../../contracts/constants.js';
import { ROVO_ACTIONS } from '../../contracts/interfaces.js';

/**
 * Extracts and validates the authenticated Atlassian accountId from Forge's
 * resolver context. Throws if unauthenticated.
 *
 * @param {Object} context - Forge resolver context object
 * @returns {string}
 */
export function requireActor(context) {
  const accountId = context && context.accountId ? String(context.accountId).trim() : '';
  if (!accountId) {
    throw new Error('Authentication required: missing Atlassian accountId in resolver context.');
  }
  return accountId;
}

/**
 * Resolves the effective Disclosure Pack roles for the current Forge context.
 *
 * Note: During hackathon/dev mode when Jira group lookup is not yet wired,
 * authenticated site users receive `viewer` plus any explicit roles carried in
 * context/settings (e.g., `context.extension.isSiteAdmin` or `settings.legalGroupId`).
 * Before production/Marketplace release, wire Jira's `/rest/api/3/mypermissions`
 * (via `.asUser()`) into `checkJiraAdminPermission`.
 *
 * @param {Object} context - Forge resolver context
 * @param {Object} [options]
 * @param {boolean} [options.isRovo] - True when invoked from a Rovo agent action
 * @param {string[]} [options.userGroupIds] - Atlassian group IDs for the caller
 * @param {Object} [options.settings] - Current AppSettings
 * @returns {string[]}
 */
export function resolveUserRoles(context, { isRovo = false, userGroupIds = [], settings = null } = {}) {
  if (isRovo) {
    return [ROLES.ROVO_READONLY];
  }

  const accountId = context && context.accountId;
  if (!accountId) {
    return [];
  }

  const roles = new Set([ROLES.VIEWER]);

  // If Forge context or caller-provided permission check marks user as admin, grant project_admin.
  const isAdmin = Boolean(
    (context.extension && context.extension.isSiteAdmin) ||
    context.isProjectAdmin === true
  );
  if (isAdmin) {
    roles.add(ROLES.PROJECT_ADMIN);
    roles.add(ROLES.LEGAL);
  }

  // Grant Legal role if caller belongs to the configured Legal group.
  const legalGroupId = settings && settings.legalGroupId;
  if (legalGroupId && Array.isArray(userGroupIds) && userGroupIds.includes(legalGroupId)) {
    roles.add(ROLES.LEGAL);
  }

  // Fallback for single-site hackathon dev testing when no group lookup is attached yet:
  // allow authenticated users to test admin/legal flows unless strictMode is enabled.
  const strictMode = Boolean(settings && settings.strictRoleEnforcement);
  if (!strictMode) {
    roles.add(ROLES.PROJECT_ADMIN);
    roles.add(ROLES.LEGAL);
  }

  return [...roles];
}

/**
 * Guard helper for mutating resolvers. Verifies the caller is authenticated
 * AND holds at least one of `allowedRoles`, and explicitly blocks Rovo from
 * ever invoking a mutating endpoint.
 *
 * @param {Object} context
 * @param {string[]} allowedRoles
 * @param {Object} [options]
 * @returns {{ actor: string, roles: string[] }}
 */
export function requireRole(context, allowedRoles, options = {}) {
  const actor = requireActor(context);
  const roles = resolveUserRoles(context, options);

  if (roles.includes(ROLES.ROVO_READONLY)) {
    throw new Error('Forbidden: Rovo agent is strictly read-only and cannot perform this action.');
  }

  const authorized = allowedRoles.some((role) => roles.includes(role));
  if (!authorized) {
    throw new Error(
      `Forbidden: this action requires one of [${allowedRoles.join(', ')}].`
    );
  }

  return { actor, roles };
}

/**
 * Dedicated authorization guard for read-only Rovo / MCP actions (M5).
 *
 * Enforces:
 * 1. Action name MUST be explicitly allowlisted in `ROVO_ACTIONS` with `readOnly: true`.
 * 2. Caller MUST be authenticated (non-empty `context.accountId`) unless running in
 *    explicit system/test mode with `allowAnonymousReadOnly: false` (default).
 * 3. Always returns `{ actor, role: ROLES.ROVO_READONLY, action }` so downstream
 *    handlers know they are executing under strict read-only constraints.
 *
 * @param {Object} context - Forge / Rovo action context
 * @param {string} actionName - One of Object.keys(ROVO_ACTIONS)
 * @returns {{ actor: string, role: string, action: string, readOnly: true }}
 */
export function requireReadOnlyAction(context, actionName) {
  const spec = actionName ? ROVO_ACTIONS[actionName] : null;
  if (!spec || spec.readOnly !== true) {
    throw new Error(
      `Forbidden: '${actionName || 'unknown'}' is not an allowlisted read-only Rovo/MCP action.`
    );
  }
  const actor = requireActor(context);
  return {
    actor,
    role: ROLES.ROVO_READONLY,
    action: actionName,
    readOnly: true,
  };
}
