import { test } from 'node:test';
import assert from 'node:assert/strict';
import { routeIntent, wantsEveryWord } from '../js/rag-router.js';
const long = 'Please carefully review the uploaded documents and provide a detailed breakdown of the evidence with clear explanations and useful observations for me';
test('local routing: over 20 words plus a document term; no API calls', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = () => assert.fail('Routing must never call an API');
  try {
    assert.equal(await routeIntent(long), 'FULL');
    assert.equal(await routeIntent('Tell me everything about these files'), 'FULL');
    assert.equal(await routeIntent('summarize all files'), 'FULL');
    for (const text of ['What is the date on page 4?']) {
      assert.equal(await routeIntent(text), 'SPECIFIC');
    }
    assert.equal(await routeIntent('unrelated '.repeat(21)), 'SPECIFIC');
    assert.equal(await routeIntent('file ' + 'word '.repeat(19)), 'SPECIFIC');
    assert.equal(await routeIntent('file ' + 'word '.repeat(20)), 'FULL');
  } finally { globalThis.fetch = original; }
});
test('every-word requests still work; removed checkbox options cannot override routing', async () => {
  // Stale callers/options from before removal must not enable exhaustive mode.
  assert.equal(await routeIntent('What date?', { readAll: true }), 'SPECIFIC');
  assert.equal(await routeIntent('Read every single word'), 'FULL');
  assert.equal(wantsEveryWord('Read all the words in these files'), true);
  assert.equal(wantsEveryWord('find the word cake'), false);
});
test('local routing feedback and cancellation', async () => {
  const statuses = [];
  await routeIntent(long, { onStatus: text => statuses.push(text) });
  assert.deepEqual(statuses, ['Preparing file synthesis...']);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(routeIntent(long, { signal: controller.signal }), { name: 'AbortError' });
});
