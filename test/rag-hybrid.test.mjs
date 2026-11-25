import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import 'fake-indexeddb/auto';
import { BM25, tokenize } from '../js/rag-bm25.js';
import { selectRagMode } from '../js/rag-device.js';
import { chunkText } from '../js/rag-core.js';
import { rowsFor } from '../js/rag-store.js';

test('conservative gate: RAM, CPU, GPU must all qualify', () => {
  for (const device of [{}, { deviceMemory: 2, hardwareConcurrency: 8, gpu: {} },
    { deviceMemory: 8, hardwareConcurrency: 8 }, { deviceMemory: 8, hardwareConcurrency: 2, gpu: {} },
    { hardwareConcurrency: 8, gpu: {} }]) assert.equal(selectRagMode(device), 'keyword');
  assert.equal(selectRagMode({ deviceMemory: 4, hardwareConcurrency: 4, gpu: {} }), 'semantic');
});
test('BM25 exact terms, stop words, Unicode, empty results and top-five bound', () => {
  const rows = [{ text: 'Astronomy telescope galaxies', fileName: 'Space' },
    { text: 'Bake cake at 180°C. Saffron cake recipe.', fileName: 'Cooking' },
    { text: 'Sales revenue in rupees', fileName: 'Sales' }];
  const index = new BM25(rows);
  assert.deepEqual(index.search('What is the saffron recipe?').map(c => c.fileName), ['Cooking']);
  assert.deepEqual(index.search('dinosaurs'), []);
  assert.deepEqual(index.search('the and of'), []);
  assert.deepEqual(new BM25([]).search('cake'), []);
  assert.deepEqual(tokenize('CAFÉ café हिंदी'), ['café', 'café', 'हिंदी']);
  assert.equal(new BM25(Array.from({ length: 10 }, () => ({ text: 'cake' }))).search('cake').length, 5);
  assert.deepEqual(index.search('cake', 0), []);
});
test('keyword worker indexes, persists, scopes and retrieves without any model fetch', async () => {
  let calls = 0, id = 0;
  const waiting = new Map();
  globalThis.fetch = async () => { calls++; throw new Error('Network forbidden in keyword test'); };
  globalThis.self = { postMessage(data) {
    if (waiting.has(data.id)) { waiting.get(data.id)(data); waiting.delete(data.id); }
  } };
  await import('../js/rag-worker.js');
  async function request(type, payload) {
    const current = ++id;
    const result = new Promise(resolve => waiting.set(current, resolve));
    self.onmessage({ data: { id: current, type, payload } });
    const response = await result;
    assert.equal(response.error, undefined);
    return response.result;
  }
  await request('configure', { mode: 'keyword' });
  const cooking = await request('index', { name: 'Cooking', text: 'Bake the saffron cake at 180 C.' });
  const space = await request('index', { name: 'Space', text: 'The telescope observes galaxies.' });
  const again = await request('index', { name: 'Cooking', text: 'Bake the saffron cake at 180 C.' });
  assert.equal(cooking.id, again.id);
  const rows = await rowsFor(cooking.id);
  assert.equal('vector' in rows[0], false);
  assert.equal(rows[0].text, 'Bake the saffron cake at 180 C.');
  assert.deepEqual((await request('retrieve', { query: 'saffron', files: [space, cooking] })).map(c => c.fileName), ['Cooking']);
  assert.deepEqual(await request('retrieve', { query: 'saffron', files: [space] }), []);
  assert.equal((await request('batches', { files: [space, cooking] })).join('').includes('180 C'), true);
  const many = await request('index', { name: 'Many', text: ('saffron recipe ' + 'x'.repeat(470) + '.').repeat(30) });
  const second = await request('index', { name: 'Second', text: ('saffron cake ' + 'y'.repeat(470) + '.').repeat(25) });
  assert.equal((await request('retrieve', { query: 'saffron', files: [many, second, space] })).length, 5);
  const selection = await request('synthesis-texts', { files: [many, second, space], query: 'saffron', exhaustive: false });
  assert.equal(selection.selected, 21);
  assert.equal(selection.texts.filter(t => t.startsWith('[Many]')).length, 10);
  assert.equal(selection.texts.filter(t => t.startsWith('[Second]')).length, 10);
  assert.deepEqual(selection.emptyFiles, []);
  assert.deepEqual(selection.sampledFiles, ['Space']);
  assert.ok(selection.total > selection.selected);
  const all = await request('synthesis-texts', { files: [many, second, space], query: 'saffron', exhaustive: true });
  assert.equal(all.selected, all.total);
  assert.ok(all.texts.some(t => t.startsWith('[Space]')));
  const ordered = await request('synthesis-texts', { files: [many], query: 'saffron', exhaustive: true });
  const numericRows = await rowsFor(many.id);
  assert.deepEqual(numericRows.map(r => Number(r.id.split(':').at(-1))), numericRows.map((_, i) => i));
  assert.equal(ordered.selected, numericRows.length);
  assert.equal(calls, 0);
});
test('synthetic 50-file BM25 indexing/search benchmark (not a low-end browser measurement)', () => {
  const rows = Array.from({ length: 50 }, (_, file) => chunkText(('Document ' + file + ' astronomy cooking sales data. ').repeat(250))
    .map(text => ({ text, fileName: `File ${file}` }))).flat();
  const start = performance.now();
  const index = new BM25(rows);
  const indexed = performance.now();
  index.search('cooking sales');
  console.log(`BM25 ${rows.length} chunks / 50 synthetic files: build ${(indexed - start).toFixed(2)} ms; search ${(performance.now() - indexed).toFixed(2)} ms (Node)`);
});
