import { test } from 'node:test';
import assert from 'node:assert/strict';
import { browserSearch } from '../js/browser-search.js';

test('browser search sanitizes snippets, bounds queries and accepts partial project failures', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push({ url: new URL(url), opts });
    if (url.includes('wikinews')) throw new Error('offline');
    return Response.json({ query: { search: [
      { pageid: 42, title: 'Example', snippet: '<span class="searchmatch">hello</span> &amp; world' },
      { pageid: 'https://evil.test', title: 'bad', snippet: 'bad' },
    ] } });
  };
  const result = await browserSearch('x'.repeat(600), { fetchImpl });
  assert.equal(result.results, 1); assert.equal(result.incomplete, true);
  assert.equal(result.sources[0].url, 'https://en.wikipedia.org/?curid=42');
  assert.match(result.text, /hello & world/); assert.doesNotMatch(result.text, /<span/);
  assert.ok(seen.every(x => x.url.searchParams.get('srsearch').length === 500 && x.opts.referrerPolicy === 'no-referrer'));
});

test('empty or invalid results do not produce search context', async () => {
  await assert.rejects(browserSearch('test', { fetchImpl: async () => Response.json({ query: { search: [] } }) }), /No Wikipedia or Wikinews results/);
  await assert.rejects(browserSearch('test', { fetchImpl: async () => Response.json({ error: { code: 'ratelimited' } }) }), /unavailable/);
});

test('timeouts do not hang and stop aborts both searches', async () => {
  const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('Aborted', 'AbortError'));
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
  });
  await assert.rejects(browserSearch('test', { fetchImpl, timeoutMs: 10 }), /unavailable/);
  const ctrl = new AbortController(); const pending = browserSearch('test', { fetchImpl, signal: ctrl.signal }); ctrl.abort();
  await assert.rejects(pending, { name: 'AbortError' });
});
