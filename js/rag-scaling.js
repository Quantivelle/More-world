import { readFile, writeFile } from './rag-store.js';
import { resilient, sleep } from './rag-synthesis.js';
import { tokens } from './rag-synthesis.js';

const SEGMENT = 65536;
const key = () => 'pipeline:' + crypto.randomUUID();
const record = async value => { await writeFile(value, []); return value; };
// Raw text and facts live in the existing provider-independent IndexedDB database.
// Never getAll an entire source or all map results.
export async function spoolText(parts, { name = 'File', signal, incomplete = false } = {}) {
  const id = key(); let buffer = '', index = 0, chars = 0;
  const flush = async text => {
    chars += text.length;
    await record({ id: `${id}:${index++}`, text });
  };
  for await (const part of parts) {
    signal?.throwIfAborted();
    buffer += part;
    while (buffer.length >= SEGMENT) { await flush(buffer.slice(0, SEGMENT)); buffer = buffer.slice(SEGMENT); }
  }
  if (buffer) await flush(buffer);
  return record({ id, sourceId: id, name, chars, segments: index, incomplete });
}
export async function stageTextFile(file, options = {}) {
  async function* decode() {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    for (let offset = 0; offset < file.size; offset += SEGMENT) {
      options.signal?.throwIfAborted();
      const bytes = new Uint8Array(await file.slice(offset, offset + SEGMENT).arrayBuffer());
      if (bytes.includes(0)) throw new Error('Binary or UTF-16 input: convert this file to UTF-8 text first.');
      yield decoder.decode(bytes, { stream: true });
    }
    yield decoder.decode();
  }
  return spoolText(decode(), { ...options, name: file.name });
}
export async function sourceRange(source, offset, budget) {
  if (!Number.isFinite(budget) || budget < 4) throw new Error('Model has insufficient input budget');
  let input = '', cursor = offset;
  const target = Math.min(source.chars, offset + budget + 2);
  while (cursor < target) {
    const row = await readFile(`${source.sourceId}:${Math.floor(cursor / SEGMENT)}`);
    if (!row) throw new Error('Stored source segment is missing; please reattach ' + source.name);
    const start = cursor % SEGMENT, text = row.text.slice(start, start + target - cursor);
    if (!text.length) throw new Error('Invalid stored source range');
    input += text; cursor += text.length;
  }
  let text = '', used = 0;
  for (const point of input) {
    const size = tokens(JSON.stringify(point)) - 2; // Reserve JSON escape expansion too.
    if (used + size > budget) break;
    text += point; used += size;
  }
  return { text, end: offset + text.length };
}
export function contextBudget(model, query = '') {
  // A UTF-8 byte is a conservative token upper bound, NOT a tokenizer estimate.
  // Reserve system/JSON/citation overhead, output tokens, and a hard 1MB buffer ceiling.
  const reserve = 4096 + tokens(query) * 6;
  const budget = Math.min(1000000, Math.floor(Number(model.ctx || 8192) * 0.7) - reserve);
  if (budget < 256) throw new Error('Prompt is too large for ' + model.name + '; shorten it or select a larger model.');
  return budget;
}
export function providerSchedule(models, initialId, threshold = 10, saved) {
  const order = ['openrouter', 'groq', 'gemini'];
  const preferred = { groq: 'llama-3.1-8b-instant', gemini: 'gemini-2.5-flash' };
  const choices = order.map(provider => models.find(m => m.id === initialId && m.provider === provider) ||
    models.find(m => m.provider === provider && m.remoteId === preferred[provider]) ||
    models.filter(m => m.provider === provider).sort((a, b) => b.ctx - a.ctx)[0]).filter(Boolean);
  if (!choices.length) throw new Error('No eligible provider models available');
  let index = Math.max(0, choices.findIndex(m => m.id === (saved?.model || initialId)));
  let requests = Math.max(0, Math.min(threshold - 1, Number(saved?.requests) || 0));
  return {
    current: () => choices[index],
    size: choices.length,
    snapshot: () => ({ model: choices[index].id, requests }),
    used: () => { requests++; if (requests >= threshold) { index = (index + 1) % choices.length; requests = 0; } },
    fail: () => { index = (index + 1) % choices.length; requests = 0; },
  };
}

export async function scaleSynthesize(sources, { models, initialId, query, extract, signal, onStatus = () => {}, onProgress = () => {}, wait, jobId = key() }) {
  let state = await readFile(jobId) || { id: jobId, file: 0, offset: 0, facts: 0, complete: false };
  const schedule = providerSchedule(models, initialId, 10, state.schedule);
  // Each committed range has a durable fact row. A failed chunk never advances offset.
  const run = async (source, offset, phase, fileIndex, totalFiles) => {
    let accepted, switchedProvider = false;
    await resilient(async () => {
      const model = schedule.current(), budget = contextBudget(model, query);
      const range = await sourceRange(source, offset, budget);
      if (!range.text.length) throw new Error('Empty source range');
      onStatus(`Reading File ${fileIndex + 1} of ${totalFiles}... Extracting range ${offset}-${range.end} of ${source.chars}. Active: ${model.name}`);
      onProgress({ file: fileIndex + 1, files: totalFiles, offset, end: range.end, chars: source.chars, model: model.id });
      try {
        const facts = await extract(`[${source.name}] ${range.text}`, model, phase);
        signal?.throwIfAborted();
        if (typeof facts !== 'string' || !facts.trim()) throw new Error('Empty extracted facts');
        accepted = { ...range, facts };
        schedule.used();
      } catch (error) {
        schedule.fail();
        switchedProvider = model.provider !== schedule.current().provider;
        onStatus(`${model.name} failed. Switched to ${schedule.current().name}. ${error.message}`);
        console.log(`Switching from ${model.provider} to ${schedule.current().provider} due to: HTTP ${error.status || 'stream/network'}`);
        // Retry on a new model means re-read/re-chunk the UNPROCESSED range.
        throw Object.assign(error, { status: error.status === 429 ? 429 : 503 });
      }
    }, { signal, onStatus: status => { if (!switchedProvider) onStatus(status); }, wait: wait || (async (ms, abortSignal) => {
      abortSignal?.throwIfAborted();
      if (!switchedProvider) await sleep(ms, abortSignal);
    }) });
    return accepted;
  };
  for (let fileIndex = state.file; fileIndex < sources.length; fileIndex++) {
    const source = sources[fileIndex];
    if (source.incomplete) throw new Error(source.name + ': extraction was truncated. A complete report is blocked.');
    let offset = fileIndex === state.file ? state.offset : 0;
    while (offset < source.chars) {
      signal?.throwIfAborted();
      let output;
      try { output = await run(source, offset, 'map', fileIndex, sources.length); }
      catch (error) { error.userMessage = `Failed to process ${source.name} at character ${offset}: ${error.message}. No final report generated.`; throw error; }
      await record({ id: `${jobId}:fact:${state.facts}`, text: output.facts, source: source.sourceId, start: offset, end: output.end });
      state = await record({ ...state, file: fileIndex, offset: output.end, facts: state.facts + 1, schedule: schedule.snapshot() });
      offset = output.end;
    }
    state = await record({ ...state, file: fileIndex + 1, offset: 0 });
  }
  async function* factRows(prefix, count) {
    for (let i = 0; i < count; i++) {
      const row = await readFile(`${prefix}:${i}`);
      if (!row) throw new Error('Missing persisted facts. No final report generated.');
      yield row.text + '\n';
    }
  }
  let master = await spoolText(factRows(`${jobId}:fact`, state.facts), { name: 'Extracted facts', signal });
  let generation = 0;
  // Disk-backed hierarchical reduction: never concatenate all source facts in RAM.
  while (master.chars > 0) {
    const budget = contextBudget(schedule.current(), query);
    const range = await sourceRange(master, 0, budget);
    if (range.end === master.chars) {
      await record({ ...state, complete: true });
      return { master: range.text, batches: state.facts, jobId, model: schedule.current().id };
    }
    let offset = 0, count = 0;
    const prefix = `${jobId}:reduce:${generation++}`;
    while (offset < master.chars) {
      const output = await run(master, offset, 'reduce', 0, 1);
      await record({ id: `${prefix}:${count++}`, text: output.facts });
      offset = output.end;
    }
    const reduced = await spoolText(factRows(prefix, count), { name: 'Consolidated evidence', signal });
    if (reduced.chars >= master.chars) throw new Error('Evidence did not shrink. No final report generated; use a larger context model.');
    master = reduced;
  }
  throw new Error('No readable evidence found. No final report generated.');
}
