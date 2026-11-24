import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeIntent, FALLBACK_NOTICE } from '../js/rag-router.js';
const response = word => new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: word } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
for (const [query, word] of [['Tell me everything about these files', 'FULL'], ['What is the date on page 4?', 'SPECIFIC']]) {
  test(`classifier routes: ${query}`, async () => {
    let calls = 0; const statuses = [];
    const result = await routeIntent(query, { model: 'active-model', onStatus: s => statuses.push(s), fetchImpl: async (url, options) => {
      calls++;
      const body = JSON.parse(options.body);
      assert.equal(url, '/api/chat'); assert.equal(body.max_tokens, 5); assert.equal(body.temperature, 0);
      assert.equal(body.model, 'active-model'); assert.equal(body.web, false);
      assert.equal(body.messages[1].content, query);
      return response(word);
    } });
    assert.equal(calls, 1); assert.equal(result, word);
    assert.equal(statuses[0], 'Determining best approach...');
    assert.equal(statuses.at(-1).includes(word === 'FULL' ? 'Deep analysis' : 'fast search'), true);
  });
}
test('manual override and heuristic fast-pass do not call classifier', async () => {
  const fetchImpl = () => { throw new Error('must not call'); };
  assert.equal(await routeIntent('What date?', { readAll: true, fetchImpl }), 'FULL');
  for (const query of ['summarize all files', 'compare all chapters', 'write a deep report']) {
    assert.equal(await routeIntent(query, { fetchImpl }), 'FULL');
  }
});
test('rate limits, network errors and malformed outputs fall back with toast', async () => {
  for (const fetchImpl of [async () => new Response('', { status: 429 }), async () => { throw new Error('network'); }, async () => response('I think FULL'), async () => new Response('data: {broken}\n')]) {
    const notices = [];
    assert.equal(await routeIntent('What date?', { fetchImpl, notify: n => notices.push(n) }), 'SPECIFIC');
    assert.deepEqual(notices, [FALLBACK_NOTICE]);
  }
});
test('timeout falls back; user cancellation does not start retrieval', async () => {
  const fetchImpl = (_, { signal }) => new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true }));
  assert.equal(await routeIntent('What date?', { fetchImpl, timeoutMs: 5 }), 'SPECIFIC');
  const ctrl = new AbortController();
  const pending = routeIntent('What date?', { signal: ctrl.signal, fetchImpl, notify: () => assert.fail('No fallback toast on user abort') });
  ctrl.abort(); await assert.rejects(pending, { name: 'AbortError' });
});
