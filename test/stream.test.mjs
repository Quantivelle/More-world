import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readSSE } from '../js/stream.js';

test('DONE cancels a provider socket without waiting for EOF or running another request', async () => {
  let cancelled = false;
  const body = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode('data: {"choices":[{"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n'));
      // Deliberately leave the network open, as some providers do.
    },
    cancel() { cancelled = true; },
  });
  const frames = [];
  for await (const frame of readSSE(body.getReader(), { idleTimeout: 100 })) frames.push(frame);
  assert.equal(frames[0].choices[0].delta.content, 'Hello');
  assert.equal(frames[1], null);
  assert.equal(cancelled, true);
});

test('provider stream errors are surfaced without a retry loop', async () => {
  const response = new Response('data: {"error":{"message":"Quota exceeded","code":429}}\n\n');
  await assert.rejects(async () => {
    for await (const frame of readSSE(response.body.getReader())) assert.fail(String(frame));
  }, error => error.status === 429 && error.message === 'Quota exceeded');
});
