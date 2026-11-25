// A byte count is a conservative token upper bound, not a model-specific tokenizer.
export const tokens = text => new TextEncoder().encode(text).length;
export function batchBudget(context = 8192) {
  return Math.max(256, Math.floor((Number(context) || 8192) * 0.78) - 2048);
}
export function packTexts(texts, budget) {
  if (budget < 1) throw new Error('Invalid token budget');
  const batches = []; let current = '', used = 0;
  for (const text of texts) {
    // Split oversized items without dropping Unicode code points.
    for (const point of text) {
      const size = tokens(point);
      if (used + size > budget) { batches.push(current); current = ''; used = 0; }
      current += point; used += size;
    }
    if (used + 1 <= budget) { current += '\n'; used++; }
  }
  if (current) batches.push(current);
  return batches;
}
export function retryDelay(headers, attempt, now = Date.now()) {
  // Respect longer upstream limits; never hammer an exhausted chain faster than 15 seconds.
  const after = headers?.get('retry-after');
  if (after != null) {
    const ms = /^\d+(\.\d+)?$/.test(after.trim()) ? Number(after) * 1000 : Date.parse(after) - now;
    if (Number.isFinite(ms)) return Math.max(15000, ms);
  }
  const reset = Number(headers?.get('x-ratelimit-reset'));
  if (reset > 0) return Math.max(15000, (reset > 1e12 ? reset : reset * 1000) - now);
  return 15000;
}
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Stopped', 'AbortError'));
    const abort = () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
function shouldStop(error, signal) {
  return signal?.aborted || error.name === 'AbortError' ||
    (error.status && error.status !== 429 && error.status !== 408 && error.status < 500);
}
async function pauseRetry(error, retries, { signal, onStatus = () => {}, wait = sleep, now = Date.now, chunkNumber } = {}) {
  const delay = retryDelay(error.headers, retries - 1, now());
  const deadline = now() + delay;
  const update = seconds => onStatus(`API limit hit. Waiting ${seconds}s before retrying${chunkNumber ? ` chunk ${chunkNumber}` : ''}...`);
  update(Math.ceil(delay / 1000));
  const timer = setInterval(() => update(Math.max(0, Math.ceil((deadline - now()) / 1000))), 1000);
  try { await wait(delay, signal); } finally { clearInterval(timer); }
}
export async function resilient(task, options = {}) {
  const { signal, onStatus = () => {} } = options;
  let retries = 0;
  while (retries < 3) {
    signal?.throwIfAborted();
    try { return await task(); }
    catch (error) {
      retries++;
      if (shouldStop(error, signal) || retries === 3) {
        if (!signal?.aborted) onStatus('Request failed after ' + retries + ' attempt(s). Pausing.');
        throw error;
      }
      await pauseRetry(error, retries, options);
    }
  }
}
const checkpoints = new Map();
export async function synthesize(texts, { context, extract, reduce = extract, signal, onStatus = () => {}, wait, now, jobKey, provider, fallbackProviders = [] }) {
  // Bound every possible fallback, not just the primary's advertised context.
  // Bytes conservatively bound characters too (including non-ASCII text).
  const cap = [provider, ...fallbackProviders].includes('groq') ? 6000 : 20000;
  const budget = Math.min(batchBudget(context), cap);
  // One selected source chunk per map call. Split only an oversized chunk for safety;
  // never coalesce separate source chunks into a single extraction request.
  const batches = [];
  for (const text of texts) {
    for (const batch of packTexts([text], budget)) batches.push(batch);
  }
  const checkpointKey = jobKey && JSON.stringify([jobKey, budget]);
  let results = checkpointKey && checkpoints.get(checkpointKey);
  if (!results) {
    results = [];
    if (jobKey) {
      checkpoints.set(checkpointKey, results);
      // Bound session memory; oldest jobs can be re-extracted, never silently omitted.
      if (checkpoints.size > 3) checkpoints.delete(checkpoints.keys().next().value);
    }
  }
  for (let i = results.length; i < batches.length; i++) {
    onStatus(`Processing chunk ${i + 1} of ${batches.length}...`);
    let success = false;
    let retries = 0;
    while (!success && retries < 3) {
      signal?.throwIfAborted();
      try {
        // extract resolves only after the HTTP stream closes and validates.
        const facts = await extract(batches[i]);
        signal?.throwIfAborted();
        if (typeof facts !== 'string' || !facts.trim()) throw new Error('Empty extracted facts');
        results.push(facts);
        success = true;
        onStatus(`Processed chunk ${i + 1} of ${batches.length}...`);
      } catch (error) {
        retries++;
        error.completed = results;
        error.pending = batches.slice(i);
        if (shouldStop(error, signal) || retries === 3) {
          if (!signal?.aborted) {
            error.userMessage = `Failed to process chunk ${i + 1} after ${retries} attempt${retries === 1 ? '' : 's'}: ${error.message}. Pausing.`;
            onStatus(error.userMessage);
          }
          throw error;
        }
        await pauseRetry(error, retries, { signal, onStatus, wait, now, chunkNumber: i + 1 });
      }
    }
  }
  let master = results.join('\n');
  // No truncation: recursively consolidate, or fail explicitly if the model cannot reduce.
  while (tokens(master) > budget) {
    onStatus('Consolidating all extracted evidence…');
    const reduced = [];
    for (const batch of packTexts([master], budget)) {
      const facts = await resilient(() => reduce(batch), { signal, onStatus, wait, now });
      if (typeof facts !== 'string' || !facts.trim()) throw new Error('Consolidation returned no evidence.');
      reduced.push(facts);
    }
    const next = reduced.join('\n');
    if (tokens(next) >= tokens(master)) throw new Error('Evidence exceeds model context and could not be consolidated. No final report generated. Use a larger-context model.');
    master = next;
  }
  onStatus('All chunks processed. Generating final report...');
  return { master, batches: batches.length };
}
