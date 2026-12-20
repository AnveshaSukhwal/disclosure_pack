/**
 * Async Job Pattern, Idempotency Guard, and 429 Backoff Helper (M1 — Platform Lead).
 *
 * Why this exists:
 * - Forge interactive resolvers time out at 25 seconds.
 * - Forge Async Event consumers (`@forge/events`) get up to 900 seconds.
 * - Release backfill (M2) and bundle assembly (M3) MUST therefore run as
 *   chunked, cursor-based, resumable jobs with idempotency keys and 429 backoff.
 */

import { createAsyncJobPayload } from '../../contracts/interfaces.js';

const JOB_PREFIX = 'job:';
const IDEM_PREFIX = 'idem:';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries a Jira/Confluence API call when rate-limited (HTTP 429) or hitting
 * transient 5xx responses, using exponential backoff with jitter.
 *
 * @template T
 * @param {() => Promise<T>} fn - Async operation returning a Fetch-like response or value
 * @param {{ maxAttempts?: number, baseDelayMs?: number }} [options]
 * @returns {Promise<T>}
 */
export async function withRetry429(fn, { maxAttempts = 4, baseDelayMs = 500 } = {}) {
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const result = await fn();

      // Support Fetch-like responses returned by @forge/api requestJira / requestConfluence.
      if (result && typeof result.status === 'number') {
        if (result.status === 429 || (result.status >= 500 && result.status < 600)) {
          if (attempt === maxAttempts) {
            return result;
          }
          const retryAfterHeader = result.headers && typeof result.headers.get === 'function'
            ? Number(result.headers.get('retry-after'))
            : NaN;
          const delayMs = Number.isFinite(retryAfterHeader) && retryAfterHeader > 0
            ? retryAfterHeader * 1000
            : baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
          await sleep(delayMs);
          continue;
        }
      }

      return result;
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts) {
        throw err;
      }
      const delayMs = baseDelayMs * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
      await sleep(delayMs);
    }
  }

  throw lastError;
}

/**
 * Creates a resumable, idempotent async job runner backed by M1's storage driver.
 *
 * @param {{
 *   driver: ReturnType<import('./storageDriver.js').createInMemoryDriver>,
 *   handlers: Object<string, (job: import('../../contracts/interfaces.js').AsyncJobPayload) => Promise<{ done: boolean, nextCursor?: string|null, summary?: Object }>>,
 *   enqueueNextChunk?: (payload: import('../../contracts/interfaces.js').AsyncJobPayload) => Promise<void>
 * }} config
 */
export function createJobRunner({ driver, handlers = {}, enqueueNextChunk = null }) {
  if (!driver) {
    throw new Error('createJobRunner requires a storage driver.');
  }

  return {
    /**
     * Registers or enqueues a new job while preventing duplicates via idempotencyKey.
     */
    async enqueue(input) {
      const payload = createAsyncJobPayload(input);
      const idemKey = `${IDEM_PREFIX}${payload.idempotencyKey}`;
      const existingJobId = await driver.get(idemKey);

      if (existingJobId) {
        const existingJob = await driver.get(`${JOB_PREFIX}${existingJobId}`);
        if (existingJob) {
          // Recover an enqueue failure: replay is safe and uses durable state.
          if (existingJob.status !== 'completed' && typeof enqueueNextChunk === 'function') {
            await enqueueNextChunk(createAsyncJobPayload(existingJob));
          }
          return { deduplicated: true, job: existingJob };
        }
      }

      const jobState = {
        ...payload,
        status: 'queued',
        updatedAt: new Date().toISOString(),
        summary: null,
        error: null,
      };

      await driver.set(`${JOB_PREFIX}${payload.jobId}`, jobState);
      await driver.set(idemKey, payload.jobId);

      if (typeof enqueueNextChunk === 'function') {
        await enqueueNextChunk(payload);
      }

      return { deduplicated: false, job: jobState };
    },

    /**
     * Processes one chunk of an async job. If the handler returns `done: false`
     * with a `nextCursor`, automatically schedules the next chunk so long jobs
     * stay safely within Forge's runtime limits.
     */
    async processEvent(rawPayload) {
      const payload = createAsyncJobPayload(rawPayload);
      const handler = handlers[payload.jobType];

      if (typeof handler !== 'function') {
        throw new Error(`No async job handler registered for jobType '${payload.jobType}'.`);
      }

      const jobKey = `${JOB_PREFIX}${payload.jobId}`;
      const current = (await driver.get(jobKey)) || payload;
      if (current.status === 'completed') return current;
      // Old deliveries must resume the saved cursor, not rewind to their payload.
      const effectivePayload = createAsyncJobPayload({ ...payload, ...current });

      await driver.set(jobKey, {
        ...current,
        status: 'in_progress',
        cursor: effectivePayload.cursor,
        updatedAt: new Date().toISOString(),
      });

      let latestState = current;
      try {
        const outcome = await handler(effectivePayload);
        const nextStatus = outcome && outcome.done ? 'completed' : 'in_progress';

        const updatedState = {
          ...current,
          status: nextStatus,
          cursor: outcome ? outcome.nextCursor ?? null : null,
          summary: outcome ? outcome.summary ?? null : null,
          error: null,
          updatedAt: new Date().toISOString(),
        };
        await driver.set(jobKey, updatedState);
        latestState = updatedState;

        // If more chunks remain, enqueue the continuation with the new cursor.
        if (!outcome.done && outcome.nextCursor && typeof enqueueNextChunk === 'function') {
          await enqueueNextChunk({
            ...effectivePayload,
            cursor: outcome.nextCursor,
            attempt: 1,
          });
        }

        return updatedState;
      } catch (err) {
        const failedState = {
          ...latestState,
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
          updatedAt: new Date().toISOString(),
        };
        await driver.set(jobKey, failedState);
        throw err;
      }
    },

    async getJobStatus(jobId) {
      return driver.get(`${JOB_PREFIX}${jobId}`);
    },
  };
}
