import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize, retryDelay, packTexts, tokens, resilient } from '../js/rag-synthesis.js';
import { needsAll } from '../js/rag-core.js';
test('comprehensive intents route to synthesis', () => {
  for (const q of ['summarize all 6 chapters', 'report from everything', 'combine all chapters', 'read all files']) assert.equal(needsAll(q), true);
  assert.equal(needsAll('What is the cake temperature?'), false);
});
test('429 pauses and retries the same batch without losing inputs', async () => {
  const waits = [], seen = [], statuses = []; let failed = false;
  const result = await synthesize(['alpha '.repeat(60), 'beta '.repeat(60)], {
    context: 3000, onStatus: s => statuses.push(s), wait: async ms => waits.push(ms),
    extract: async text => {
      seen.push(text);
      if (!failed) { failed = true; throw Object.assign(new Error('Rate limit'), { status: 429, headers: new Headers({ 'Retry-After': '15' }) }); }
      return 'facts';
    },
  });
  assert.equal(waits[0], 15000);
  assert.equal(seen[0], seen[1]);
  assert.ok(seen.join('').includes('alpha'));
  assert.ok(seen.join('').includes('beta'));
  assert.ok(statuses.some(s => s.includes('15 seconds')));
  assert.ok(result.master.includes('facts'));
});
test('headers and exponential fallback; exhaustion never returns partial evidence', async () => {
  assert.equal(retryDelay(new Headers(), 0), 2000);
  assert.equal(retryDelay(new Headers(), 2), 8000);
  assert.equal(retryDelay(new Headers({ 'X-RateLimit-Reset': '1700000015' }), 0, 1700000000000), 15000);
  assert.equal(retryDelay(new Headers({ 'Retry-After': new Date(1700000015000).toUTCString() }), 0, 1700000000000), 15000);
  let calls = 0;
  await assert.rejects(resilient(async () => { calls++; throw Object.assign(new Error('429'), { status: 429 }); }, { wait: async () => {} }), /429/);
  assert.equal(calls, 6);
});
test('token-bound packing preserves all data including non-ASCII', () => {
  const input = ['a'.repeat(1000), 'हिंदी data 😀'.repeat(80)];
  const batches = packTexts(input, 256);
  assert.ok(batches.every(b => tokens(b) <= 256));
  assert.equal(batches.join('').replaceAll('\n', ''), input.join(''));
});
test('cancellation interrupts waits', async () => {
  const ctrl = new AbortController();
  await assert.rejects(resilient(async () => { ctrl.abort(); throw new Error('stopped'); }, { signal: ctrl.signal }), /stopped/);
});
test('retrying a failed job reuses completed map batches', async () => {
  let fail = true; const seen = [];
  const options = { context: 3000, jobKey: 'resume-test', wait: async () => {}, extract: async text => {
    seen.push(text);
    if (text.includes('b') && fail) throw Object.assign(new Error('outage'), { status: 503 });
    return 'facts';
  } };
  await assert.rejects(synthesize(['a'.repeat(292), 'b'.repeat(292)], options), /outage/);
  const aCalls = seen.filter(t => t.includes('a')).length;
  fail = false;
  await synthesize(['a'.repeat(292), 'b'.repeat(292)], options);
  assert.equal(seen.filter(t => t.includes('a')).length, aCalls);
});
