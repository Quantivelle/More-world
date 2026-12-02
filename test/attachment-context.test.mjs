import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attachmentText, fitsContext, FILE_TOO_LARGE } from '../js/attachment-context.js';

test('includes every extracted character under a sanitized filename', () => {
  assert.equal(attachmentText([{ name: 'sample\n.txt', text: 'First line\nSecond line' }]), '\n\n[Attached File: sample .txt]\nFirst line\nSecond line');
  assert.equal(attachmentText([]), '');
});
test('refuses missing or known-incomplete extracted text instead of presenting it as complete', () => {
  assert.throws(() => attachmentText([{ name: 'lost.pdf' }]), /reattach/);
  assert.throws(() => attachmentText([{ name: 'partial.pdf', text: 'only part', incomplete: true }]), /reattach/);
});
test('context preflight includes serialized history and a response reserve', () => {
  assert.equal(fitsContext([{ role: 'user', content: 'small' }], 8192), true);
  assert.equal(fitsContext([{ role: 'user', content: 'x'.repeat(9000) }], 8192), false);
  assert.equal(fitsContext([{ role: 'user', content: 'small' }], 0), false);
  assert.match(FILE_TOO_LARGE, /switch to a model with a larger context window/);
});

test('legacy staged source is read without changing the shared state store', async () => {
  const { IDBFactory } = await import('fake-indexeddb');
  const { readLegacySource } = await import('../js/attachment-context.js');
  const idb = new IDBFactory();
  const db = await new Promise((resolve, reject) => {
    const r = idb.open('openchat-rag', 2);
    r.onupgradeneeded = () => { r.result.createObjectStore('state'); r.result.createObjectStore('files', { keyPath: 'id' }); };
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
  await new Promise((resolve, reject) => {
    const tx = db.transaction(['state', 'files'], 'readwrite');
    tx.objectStore('state').put({ chats: ['preserved'] }, 'app');
    tx.objectStore('files').put({ id: 'pipeline:old', chars: 10, segments: 1 });
    tx.objectStore('files').put({ id: 'pipeline:old:0', text: 'Saved text' });
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
  });
  assert.equal(await readLegacySource({ sourceId: 'pipeline:old', chars: 10 }, 8192, idb), 'Saved text');
  const state = await new Promise((resolve, reject) => { const r = db.transaction('state').objectStore('state').get('app'); r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
  assert.deepEqual(state, { chats: ['preserved'] });
  await assert.rejects(readLegacySource({ sourceId: 'pipeline:old', chars: 10000 }, 8192, idb), /too large/);
  db.close();
});
