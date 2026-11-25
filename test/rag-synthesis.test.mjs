import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize, retryDelay, packTexts, tokens, resilient } from '../js/rag-synthesis.js';
import { needsAll } from '../js/rag-core.js';
test('comprehensive intents route to synthesis', () => {
  assert.equal(needsAll('Please review all the uploaded files and provide a detailed report with clear sections explaining the important facts and relationships between them'), true);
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
  assert.ok(statuses.some(s => s.includes('15s')));
  assert.ok(result.master.includes('facts'));
});
test('headers and chain-level retry delay; exhaustion never returns partial evidence', async () => {
  assert.equal(retryDelay(new Headers(), 0), 15000);
  assert.equal(retryDelay(new Headers(), 2), 15000);
  assert.equal(retryDelay(new Headers({ 'X-RateLimit-Reset': '1700000015' }), 0, 1700000000000), 15000);
  assert.equal(retryDelay(new Headers({ 'Retry-After': new Date(1700000015000).toUTCString() }), 0, 1700000000000), 15000);
  assert.equal(retryDelay(new Headers({ 'Retry-After': '90' }), 0), 90000);
  let calls = 0;
  await assert.rejects(resilient(async () => { calls++; throw Object.assign(new Error('429'), { status: 429 }); }, { wait: async () => {} }), /429/);
  assert.equal(calls, 3);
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
test('three-batch queue locks on batch 2 until the rate-limit wait completes', async t => {
  const events = [], statuses = [];
  let active = 0, maxActive = 0, secondAttempts = 0, releaseWait, enteredWait;
  const waiting = new Promise(resolve => { enteredWait = resolve; });
  t.after(() => releaseWait?.());
  const run = synthesize(['a'.repeat(292), 'b'.repeat(292), 'c'.repeat(292)], {
    context: 3000, onStatus: s => statuses.push(s),
    wait: async ms => {
      events.push(`wait:${ms}`); enteredWait();
      await new Promise(resolve => { releaseWait = resolve; });
      events.push('wait-finished');
    },
    extract: async text => {
      active++; maxActive = Math.max(active, maxActive);
      const name = text.trim()[0]; events.push(name);
      try {
        if (name === 'b' && secondAttempts++ === 0) throw Object.assign(new Error('429'), { status: 429 });
        return `facts-${name}`;
      } finally { active--; }
    },
  });
  await waiting;
  assert.deepEqual(events, ['a', 'b', 'wait:15000']);
  // A later microtask must not be able to advance to the next batch while locked.
  await Promise.resolve(); assert.equal(events.includes('c'), false);
  releaseWait();
  const result = await run;
  assert.deepEqual(events, ['a', 'b', 'wait:15000', 'wait-finished', 'b', 'c']);
  assert.equal(maxActive, 1);
  assert.equal(result.master, 'facts-a\nfacts-b\nfacts-c');
  assert.ok(statuses.includes('API limit hit. Waiting 15s before retrying chunk 2...'));
});

test('large master uses a separate consolidation phase, not fact extraction again', async () => {
  const stages = [];
  const result = await synthesize(['a', 'b'], { context: 3000,
    extract: async text => { stages.push('map'); return 'fact '.repeat(40); },
    reduce: async text => { stages.push('reduce'); return 'consolidated facts'; },
  });
  assert.deepEqual(stages.slice(0, 2), ['map', 'map']);
  assert.ok(stages.includes('reduce'));
  assert.ok(result.master.includes('consolidated facts'));
});

test('provider-aware map budgets preserve all input, cap Groq and Groq fallbacks at 6000 bytes', async () => {
  for (const options of [{ provider: 'groq' }, { provider: 'openrouter', fallbackProviders: ['groq', 'gemini'] }, { provider: 'gemini' }]) {
    const source = 'हिंदी 😀 source '.repeat(2400), batches = [];
    await synthesize([source], { context: 1000000, ...options, extract: async text => { batches.push(text); return 'facts'; } });
    const cap = options.provider === 'gemini' ? 20000 : 6000;
    assert.ok(batches.length > 1);
    assert.ok(batches.every(text => tokens(text) <= cap));
    assert.equal(batches.join('').replaceAll('\n', ''), source);
  }
});
