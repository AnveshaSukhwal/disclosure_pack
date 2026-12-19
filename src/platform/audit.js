/**
 * Append-only Audit Logging Helper (M1 — Platform & Integration Lead).
 *
 * Records every privileged legal or administrative action (holds, classifications,
 * gap acknowledgements/resolutions, bundle generation, settings updates) so
 * Disclosure Pack maintains a defensible chain of custody.
 */

import { randomUUID } from 'node:crypto';

const AUDIT_PREFIX = 'audit:';

/**
 * Creates an audit logger bound to a storage driver.
 *
 * @param {ReturnType<import('./storageDriver.js').createInMemoryDriver>} driver
 */
export function createAuditLogger(driver) {
  if (!driver) {
    throw new Error('createAuditLogger requires a storage driver.');
  }

  return {
    /**
     * Writes an immutable audit event.
     *
     * @param {{ action: string, actor: string, targetId?: string|null, releaseId?: string|null, details?: Object }} entry
     */
    async record({ action, actor, targetId = null, releaseId = null, details = {} }) {
      const timestamp = new Date().toISOString();
      const id = randomUUID();
      const record = {
        id,
        action,
        actor: actor || 'system',
        targetId,
        releaseId,
        timestamp,
        details,
      };

      // Keyed with ISO timestamp so prefix queries return entries chronologically.
      await driver.set(`${AUDIT_PREFIX}${timestamp}:${id}`, record);
      return record;
    },

    /**
     * Lists audit entries chronologically with cursor pagination.
     */
    async list({ cursor = null, limit = 50 } = {}) {
      const page = await driver.queryByPrefix(AUDIT_PREFIX, { cursor, limit });
      return {
        items: page.results.map((r) => r.value),
        nextCursor: page.nextCursor,
      };
    },
  };
}
