/**
 * Pluggable key-value storage driver abstraction for Disclosure Pack.
 *
 * Why a driver abstraction?
 * - In deployed Forge apps, we pass in `@forge/kvs` (the official Forge KVS SDK).
 * - In local unit tests, CI, or fixture mode (before `@forge/kvs` is installed),
 *   we use `createInMemoryDriver()` with identical cursor-based pagination semantics.
 *
 * Governance: Owned by M1. Feature modules (M2, M3, M4, M5) should NEVER use
 * this driver directly; they must go through `src/platform/repository.js`.
 */

/**
 * Creates an in-memory key-value driver that mirrors `@forge/kvs` prefix queries
 * and cursor pagination. Used for local tests and fixture fallback.
 */
export function createInMemoryDriver() {
  const store = new Map();

  return {
    name: 'in-memory',

    async get(key) {
      if (!store.has(key)) {
        return null;
      }
      // Deep-clone on read so callers cannot accidentally mutate stored state.
      return JSON.parse(JSON.stringify(store.get(key)));
    },

    async set(key, value) {
      store.set(key, JSON.parse(JSON.stringify(value)));
    },

    async setMany(entries) {
      // Clone before mutating so a serialization error cannot half-commit.
      const prepared = entries.map(([key, value]) => [key, JSON.parse(JSON.stringify(value))]);
      for (const [key, value] of prepared) store.set(key, value);
    },

    /**
     * Queries keys starting with `prefix` in deterministic lexicographical order,
     * returning `{ results: [{ key, value }], nextCursor }`.
     */
    async queryByPrefix(prefix, { cursor = null, limit = 50 } = {}) {
      const matchingKeys = [...store.keys()]
        .filter((k) => k.startsWith(prefix))
        .sort();

      const startIndex = cursor ? Math.max(0, Number(cursor) || 0) : 0;
      const pageKeys = matchingKeys.slice(startIndex, startIndex + limit);
      const nextIndex = startIndex + pageKeys.length;
      const nextCursor = nextIndex < matchingKeys.length ? String(nextIndex) : null;

      return {
        results: pageKeys.map((key) => ({
          key,
          value: JSON.parse(JSON.stringify(store.get(key))),
        })),
        nextCursor,
      };
    },
  };
}

/**
 * Wraps the official `@forge/kvs` module (and `WhereConditions.beginsWith`)
 * into the same driver interface used by `src/platform/repository.js`.
 *
 * Example usage once `@forge/kvs` is installed:
 *   import { kvs, WhereConditions } from '@forge/kvs';
 *   const driver = createForgeKvsDriver({ kvs, WhereConditions });
 *
 * @param {{ kvs: Object, WhereConditions: Object }} forgeKvsModule
 */
export function createForgeKvsDriver({ kvs, WhereConditions }) {
  if (!kvs || !WhereConditions) {
    throw new Error('createForgeKvsDriver requires { kvs, WhereConditions } from @forge/kvs.');
  }

  return {
    name: 'forge-kvs',

    async get(key) {
      const val = await kvs.get(key);
      return val === undefined ? null : val;
    },

    async set(key, value) {
      await kvs.set(key, value);
    },

    async setMany(entries) {
      if (entries.length > 25) throw new Error('KVS transaction exceeds 25 operations.');
      let transaction = kvs.transact();
      for (const [key, value] of entries) transaction = transaction.set(key, value);
      await transaction.execute();
    },

    async queryByPrefix(prefix, { cursor = null, limit = 50 } = {}) {
      let q = kvs
        .query()
        .where('key', WhereConditions.beginsWith(prefix))
        .limit(limit);

      if (cursor) {
        q = q.cursor(cursor);
      }

      const response = await q.getMany();
      return {
        results: response.results || [],
        nextCursor: response.nextCursor || null,
      };
    },
  };
}
