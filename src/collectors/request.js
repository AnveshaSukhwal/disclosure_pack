/**
 * Bounded REST retries for background capture. Deadline checks also run between
 * pagination requests, leaving time for the worker to checkpoint. A failure is
 * surfaced rather than persisting a partial snapshot as complete evidence.
 */
export async function requestJson(request, { deadline = Infinity, clock = Date.now,
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), maxAttempts = 3 } = {}) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (clock() >= deadline) throw new Error('Capture time budget exhausted; resume from checkpoint.');
    const response = await request();
    if (response.ok) return response.json();
    const error = new Error(`Source HTTP ${response.status}`);
    error.status = response.status;
    if (![429, 502, 503, 504].includes(response.status) || attempt + 1 === maxAttempts) throw error;
    const header = response.headers?.get('retry-after');
    const seconds = header && /^\d+(\.\d+)?$/.test(header) ? Number(header) * 1000 : Date.parse(header) - clock();
    const delay = Number.isFinite(seconds) ? Math.max(0, seconds) : 500 * 2 ** attempt;
    if (delay > 30000 || clock() + delay >= deadline) throw error;
    await sleep(delay);
  }
  throw new Error('No REST attempts available.');
}
