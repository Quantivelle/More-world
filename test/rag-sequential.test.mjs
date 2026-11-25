import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize } from '../js/rag-synthesis.js';
import { extractFacts, fileEvidenceMessage } from '../js/rag-api.js';

test('map waits for EOF even after stop and DONE markers; final request carries all facts', async t => {
  const models = ['primary/free', 'backup/free'];
  const query = 'Read every single word and write a report.';
  const chunks = ['Source A', 'Source B', 'Source C'];
  const events = [], requests = [], progress = [];
  let active = 0, maxActive = 0, release, waiting;
  const enteredFirst = new Promise(resolve => { waiting = resolve; });
  t.after(() => release?.());
  const encoder = new TextEncoder();
  const frame = data => encoder.encode(`data: ${JSON.stringify(data)}\n\n`);
  const fetchImpl = async (_, options) => {
    const body = JSON.parse(options.body); requests.push(body);
    if (body.messages.some(m => m.content.includes('Master Context Document'))) {
      assert.equal(active, 0);
      events.push('generate');
      return new Response('Final report');
    }
    const index = requests.length;
    active++; maxActive = Math.max(active, maxActive); events.push(`start:${index}`);
    return new Response(new ReadableStream({
      async start(controller) {
        controller.enqueue(frame({ choices: [{ delta: { content: `Fact ${index}` } }] }));
        controller.enqueue(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
        controller.enqueue(encoder.encode('data: [DONE]\n\n'));
        if (index === 1) { waiting(); await new Promise(resolve => { release = resolve; }); }
        else await new Promise(resolve => setTimeout(resolve, 5));
        active--; events.push(`end:${index}`); controller.close();
      },
    }));
  };
  const pending = synthesize(chunks, { context: 32000,
    extract: text => extractFacts(text, query, { models, fetchImpl }),
    onStatus: status => progress.push(status),
  });
  await enteredFirst; await Promise.resolve();
  assert.deepEqual(events, ['start:1']);
  assert.equal(progress.some(s => s.startsWith('Processed chunk')), false);
  release();
  const { master, batches } = await pending;
  assert.equal(batches, 3); // Not one packed batch, even though all three fit the context.
  assert.equal(master, 'Fact 1\nFact 2\nFact 3');
  const messages = [fileEvidenceMessage(`Master Context Document\n${master}`), { role: 'user', content: query }];
  await fetchImpl('/api/chat', { body: JSON.stringify({ models, messages }) });
  assert.equal(maxActive, 1);
  assert.deepEqual(events, ['start:1', 'end:1', 'start:2', 'end:2', 'start:3', 'end:3', 'generate']);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(requests[i].models, models);
    assert.equal(requests[i].extraction, true);
    assert.equal(JSON.parse(requests[i].messages[1].content).evidence.trim(), chunks[i]);
    assert.ok(requests.at(-1).messages[0].content.includes(`Fact ${i + 1}`));
    assert.ok(progress.includes(`Processed chunk ${i + 1} of 3...`));
  }
  assert.equal(requests.at(-1).messages[1].content, query);
});

test('truncated extraction cancels its stream before rejecting', async () => {
  let cancelled = false;
  const response = new Response(new ReadableStream({ start(controller) {
    controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"partial"},"finish_reason":"length"}]}\n\n'));
  }, async cancel() {
    await new Promise(resolve => setTimeout(resolve, 5)); cancelled = true;
  } }));
  await assert.rejects(extractFacts('source', 'query', { models: ['primary/free'], fetchImpl: async () => response }), /truncated/);
  assert.equal(cancelled, true);
});

test('a permanent map failure prevents master completion and final generation', async () => {
  let generate = false;
  await assert.rejects((async () => {
    await synthesize(['one', 'two'], { extract: async () => { throw Object.assign(new Error('Forbidden'), { status: 403 }); } });
    generate = true;
  })(), /Forbidden/);
  assert.equal(generate, false);
});

test('SSE frames and UTF-8 codepoints split across network reads decode correctly', async () => {
  const text = 'Facts: हिंदी café 😀';
  const bytes = new TextEncoder().encode(': keepalive\r\ndata: ' + JSON.stringify({ choices: [{ delta: { content: text } }] }) + '\r\n\r\ndata: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] }) + '\r\n\r\ndata: [DONE]');
  let cursor = 0;
  const response = new Response(new ReadableStream({ pull(controller) {
    if (cursor === bytes.length) return controller.close();
    controller.enqueue(bytes.slice(cursor, ++cursor));
  } }));
  assert.equal(await extractFacts('source', 'query', { models: ['primary/free'], fetchImpl: async () => response }), text);
});

test('exactly three failed map attempts retain pending chunks and never generate', async () => {
  const statuses = [], attempts = [], waits = [];
  let final = false;
  await assert.rejects((async () => {
    await synthesize(['one', 'two', 'three'], {
      extract: async text => {
        attempts.push(text.trim());
        if (text.trim() === 'two') throw Object.assign(new Error('rate limited'), { status: 429 });
        return 'accepted fact';
      },
      wait: async ms => waits.push(ms), onStatus: text => statuses.push(text),
    });
    final = true;
  })(), error => {
    assert.deepEqual(error.completed, ['accepted fact']);
    assert.deepEqual(error.pending.map(t => t.trim()), ['two', 'three']);
    return true;
  });
  assert.deepEqual(attempts, ['one', 'two', 'two', 'two']);
  assert.deepEqual(waits, [15000, 15000]);
  assert.equal(final, false);
  assert.ok(statuses.includes('Processing chunk 1 of 3...'));
  assert.equal(statuses.at(-1), 'Failed to process chunk 2 after 3 attempts: rate limited. Pausing.');
});

test('OpenAI-compatible extraction accepts DONE without finish_reason and stop without DONE', async () => {
  for (const ending of ['\ndata: [DONE]', '\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}']) {
    const body = 'data: {"choices":[{"delta":{"content":"Verified evidence"}}]}' + ending;
    assert.equal(await extractFacts('source', 'query', { models: [], fetchImpl: async () => new Response(body) }), 'Verified evidence');
  }
});

test('malformed, in-band error, missing completion and empty streams fail instead of accepting partial facts', async () => {
  for (const body of [
    'data: {not json}\n',
    'data: {"error":{"message":"Provider quota exhausted","code":429}}\n',
    'data: {"choices":[{"delta":{"content":"partial"}}]}\n',
    'data: [DONE]\n',
  ]) {
    await assert.rejects(extractFacts('source', 'query', { models: [], fetchImpl: async () => new Response(body) }), /Malformed|quota exhausted|incomplete/);
  }
});

test('stalled fact stream times out and cancels before a retry can start', async () => {
  const { readCompletion } = await import('../js/rag-stream.js');
  let cancelled = false;
  const body = new ReadableStream({ cancel() { cancelled = true; } });
  await assert.rejects(readCompletion(body, { idleTimeout: 5 }), /idle timeout/);
  assert.equal(cancelled, true);
});
