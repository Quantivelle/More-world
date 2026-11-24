import { test } from 'node:test';
import assert from 'node:assert/strict';
import { synthesize } from '../js/rag-synthesis.js';
import { extractFacts, fileEvidenceMessage } from '../js/rag-api.js';

test('map waits for each full HTTP stream; final request carries every extracted fact and original prompt', async () => {
  const models = ['primary/free', 'backup/free'];
  const query = 'Read every single word and write a report.';
  const chunks = ['Source A', 'Source B', 'Source C'];
  const events = [], requests = [], progress = [];
  let active = 0, maxActive = 0, release, waiting;
  const enteredFirst = new Promise(resolve => { waiting = resolve; });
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
        if (index === 1) { waiting(); await new Promise(resolve => { release = resolve; }); }
        else await new Promise(resolve => setTimeout(resolve, 5));
        controller.enqueue(frame({ choices: [{ delta: {}, finish_reason: 'stop' }] }));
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
