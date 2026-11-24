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
  // Respect longer upstream limits; never hammer an exhausted chain faster than 30 seconds.
  const after = headers?.get('retry-after');
  if (after != null) {
    const ms = /^\d+(\.\d+)?$/.test(after.trim()) ? Number(after) * 1000 : Date.parse(after) - now;
    if (Number.isFinite(ms)) return Math.max(30000, ms);
  }
  const reset = Number(headers?.get('x-ratelimit-reset'));
  if (reset > 0) return Math.max(30000, (reset > 1e12 ? reset : reset * 1000) - now);
  return 30000;
}
export function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException('Stopped', 'AbortError'));
    const abort = () => { clearTimeout(timer); reject(new DOMException('Stopped', 'AbortError')); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', abort); resolve(); }, ms);
    signal?.addEventListener('abort', abort, { once: true });
  });
}
export async function resilient(task, { signal, onStatus = () => {}, wait = sleep, now = Date.now } = {}) {
  for (let failures = 1; failures <= 5; failures++) {
    signal?.throwIfAborted();
    try { return await task(); }
    catch (error) {
      if (signal?.aborted || failures >= 5 || (error.status && error.status !== 429 && error.status < 500)) {
        if (error.status === 429 && !signal?.aborted) {
          error.message = 'API limit reached. Please try again in a few minutes.';
          onStatus(error.message);
        }
        throw error;
      }
      const delay = retryDelay(error.headers, failures - 1, now(), error.status);
      const deadline = now() + delay;
      const label = 'API limit reached.';
      onStatus(`${label} Waiting ${Math.ceil(delay / 1000)} seconds to resume...`);
      const ticker = setInterval(() => onStatus(`${label} Waiting ${Math.max(0, Math.ceil((deadline - now()) / 1000))} seconds to resume...`), 1000);
      try { await wait(delay, signal); } finally { clearInterval(ticker); }
    }
  }
}
const checkpoints = new Map();
export async function synthesize(texts, { context, extract, reduce = extract, signal, onStatus = () => {}, wait, now, jobKey }) {
  const budget = batchBudget(context);
  // One selected source chunk per map call. Split only an oversized chunk for safety;
  // never coalesce separate source chunks into a single extraction request.
  const batches = texts.flatMap(text => packTexts([text], budget));
  let results = jobKey && checkpoints.get(jobKey);
  if (!results) {
    results = [];
    if (jobKey) {
      checkpoints.set(jobKey, results);
      // Bound session memory; oldest jobs can be re-extracted, never silently omitted.
      if (checkpoints.size > 3) checkpoints.delete(checkpoints.keys().next().value);
    }
  }
  const run = text => resilient(() => extract(text), { signal, onStatus, wait, now });
  for (let i = results.length; i < batches.length; i++) {
    onStatus(`Extracting batch ${i + 1} of ${batches.length}…`);
    try {
      const facts = await run(batches[i]);
      signal?.throwIfAborted();
      if (typeof facts !== 'string' || !facts.trim()) throw new Error('Empty extracted facts; no partial report generated.');
      results.push(facts);
      onStatus(`Processed chunk ${i + 1} of ${batches.length}...`);
    }
    catch (error) { error.completed = results; error.pending = batches.slice(i); throw error; }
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
  onStatus(`All ${batches.length} batches processed. Generating report…`);
  return { master, batches: batches.length };
}
