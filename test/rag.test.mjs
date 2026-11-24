import { test } from 'node:test';
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import 'fake-indexeddb/auto';
import { chunkText, topK, needsAll } from '../js/rag-core.js';
import { readFile, writeFile, rowsFor } from '../js/rag-store.js';

test('10,000 characters: bounded chunks, exact coverage and 50-character overlap', () => {
  for (const text of ['a'.repeat(10000), 'A sentence. Another sentence!\n'.repeat(400).slice(0, 10000)]) {
    const chunks = chunkText(text);
    assert.ok(chunks.length > 20);
    assert.ok(chunks.every(c => c.length <= 500));
    let reconstructed = chunks[0];
    for (let i = 1; i < chunks.length; i++) {
      assert.equal(chunks[i - 1].slice(-50), chunks[i].slice(0, 50));
      reconstructed += chunks[i].slice(50);
    }
    assert.equal(reconstructed, text);
  }
  assert.deepEqual(chunkText(''), []);
});
test('retrieval math: distinct synthetic topics returns only topic 2; unrelated returns none', () => {
  const rows = [0, 1, 2].map(i => ({ fileName: `File ${i + 1}`, vector: Float32Array.from([0, 1, 2, 3].map(n => +(n === i))) }));
  assert.deepEqual(topK([0, 1, 0, 0], rows).map(c => c.fileName), ['File 2']);
  assert.deepEqual(topK([0, 0, 0, 1], rows), []);
});
test('IndexedDB typed vectors persist and file scopes stay isolated', async () => {
  await writeFile({ id: 'a', chars: 4 }, [{ id: 'a:0', fileId: 'a', text: 'test', vector: new Float32Array([1, 0]) }]);
  assert.equal((await readFile('a')).chars, 4);
  const rows = await rowsFor('a');
  assert.ok(rows[0].vector instanceof Float32Array);
  assert.equal(rows[0].text, 'test');
  assert.deepEqual(await rowsFor('b'), []);
});
test('all-file intent', () => {
  assert.equal(needsAll('summary of all files'), false);
  assert.equal(needsAll('compare all files'), false);
  assert.equal(needsAll('what is topic 2?'), false);
});
test('50-file chunking benchmark (not embedding inference)', () => {
  const start = performance.now();
  let count = 0;
  for (let i = 0; i < 50; i++) count += chunkText('a'.repeat(10000)).length;
  console.log(`50 x 10,000-char files: ${count} chunks in ${(performance.now() - start).toFixed(2)} ms (Node; chunking only)`);
});
