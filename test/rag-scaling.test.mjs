import { test } from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import { stageTextFile, spoolText, sourceRange, scaleSynthesize, providerSchedule, contextBudget } from '../js/rag-scaling.js';
import { readFile } from '../js/rag-store.js';
import { routeIntent } from '../js/rag-router.js';
const models = [
  { id: 'openrouter::small:free', provider: 'openrouter', remoteId: 'small:free', ctx: 8192, name: 'Small (OpenRouter)' },
  { id: 'groq::llama-3.1-8b-instant', provider: 'groq', remoteId: 'llama-3.1-8b-instant', ctx: 16000, name: 'Llama (Groq)' },
  { id: 'gemini::gemini-2.5-flash', provider: 'gemini', remoteId: 'gemini-2.5-flash', ctx: 1000000, name: 'Flash (Gemini)' },
];
test('streamed UTF-8 source persists bounded slices and exact Unicode range coverage', async () => {
  const text = ('हिंदी 😀 café abc\n').repeat(12000);
  const blob = new Blob([text]); blob.name = 'Large.txt';
  let largestRead = 0;
  const file = { size: blob.size, name: blob.name, slice(start, end) { largestRead = Math.max(largestRead, end - start); return blob.slice(start, end); } };
  const source = await stageTextFile(file);
  assert.ok(largestRead <= 65536);
  let reconstructed = '', offset = 0;
  while (offset < source.chars) { const range = await sourceRange(source, offset, 3001); reconstructed += range.text; offset = range.end; }
  assert.equal(reconstructed, text);
  assert.equal('text' in source, false);
});
test('rotation at ten requests and immediate failure selects next eligible provider', () => {
  const rotation = providerSchedule(models, models[0].id);
  for (let i = 0; i < 9; i++) { assert.equal(rotation.current().provider, 'openrouter'); rotation.used(); }
  assert.equal(rotation.current().provider, 'openrouter'); rotation.used();
  assert.equal(rotation.current().provider, 'groq'); rotation.fail();
  assert.equal(rotation.current().provider, 'gemini');
  assert.ok(contextBudget(rotation.current(), 'question') > contextBudget(models[0], 'question'));
});
test('three files process serially, facts are durable before the next request, and job resumes without repeated map work', async () => {
  const sources = await Promise.all(['A', 'B', 'C'].map(name => spoolText([name.repeat(300)], { name })));
  let active = 0, maxActive = 0, requests = 0; const seen = [];
  const jobId = 'test-job-sequential';
  const options = { jobId, models, initialId: models[0].id, query: 'Report', extract: async text => {
    active++; maxActive = Math.max(active, maxActive);
    if (requests) assert.ok(await readFile(`${jobId}:fact:${requests - 1}`));
    requests++; seen.push(text.slice(0, 3)); await new Promise(resolve => setTimeout(resolve, 1)); active--;
    return 'facts';
  } };
  const result = await scaleSynthesize(sources, options);
  assert.equal(result.batches, 3); assert.equal(maxActive, 1); assert.deepEqual(seen, ['[A]', '[B]', '[C]']);
  assert.equal((await readFile(jobId)).complete, true);
  await scaleSynthesize(sources, options); assert.equal(requests, 3);
});
test('429 on a small context re-chunks only the uncommitted range for a larger provider', async () => {
  const source = await spoolText(['x'.repeat(15000)], { name: 'Big' });
  const seen = []; let fail = true;
  const result = await scaleSynthesize([source], { models, initialId: models[0].id, query: 'Report',
    extract: async (text, model) => {
      seen.push({ size: text.length, provider: model.provider });
      if (fail) { fail = false; throw Object.assign(new Error('429 limit'), { status: 429 }); }
      return 'evidence';
    } });
  assert.equal(seen[0].provider, 'openrouter'); assert.equal(seen[1].provider, 'groq');
  assert.ok(seen[1].size > seen[0].size);
  assert.ok(result.master.includes('evidence'));
  let offset = 0;
  for (let i = 0; i < result.batches; i++) {
    const fact = await readFile(`${result.jobId}:fact:${i}`);
    assert.equal(fact.start, offset); offset = fact.end;
  }
  assert.equal(offset, source.chars);
});
test('50 mock files retain only bounded active request payloads, not all text/facts in application arrays', async () => {
  const sources = [];
  for (let i = 0; i < 50; i++) sources.push(await spoolText(['x'.repeat(10000)], { name: 'File ' + i }));
  let maxPayload = 0;
  const result = await scaleSynthesize(sources, { models, initialId: models[2].id, query: 'Report',
    extract: async text => { maxPayload = Math.max(maxPayload, new TextEncoder().encode(text).length); return 'facts'; } });
  assert.ok(result.batches >= 50); assert.ok(maxPayload <= 1000000 + 100);
  assert.equal(sources.some(source => 'text' in source), false);
  // This is a buffering invariant, not a fabricated performance.memory measurement.
});
test('classifier path is independent of keywords and invalid results stop visibly', async () => {
  assert.equal(await routeIntent('tiny prompt', { classify: async () => 'FULL' }), 'FULL');
  assert.equal(await routeIntent('summarize all files', { classify: async () => 'SPECIFIC' }), 'SPECIFIC');
  await assert.rejects(routeIntent('query', { classify: async () => 'maybe' }), /invalid answer/);
});
test('truncated sources cannot produce a complete report', async () => {
  const source = await spoolText(['partial'], { name: 'Truncated.pdf', incomplete: true });
  await assert.rejects(scaleSynthesize([source], { models, query: 'Report', extract: () => assert.fail() }), /truncated/);
});

 test('missing durable source records fail explicitly rather than returning an empty range', async () => {
  await assert.rejects(sourceRange({ sourceId: 'missing', chars: 200, name: 'Missing.txt' }, 0, 100), /missing; please reattach/);
});
