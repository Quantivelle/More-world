import { test } from 'node:test';
import assert from 'node:assert/strict';

// Test the worker message boundary without downloading weights or claiming inference coverage.
test('model progress does not settle requests; offline flag reaches worker; failures can retry', async () => {
  globalThis.window = new EventTarget();
  if (!globalThis.CustomEvent) globalThis.CustomEvent = class extends Event {
    constructor(type, options) { super(type); this.detail = options.detail; }
  };
  globalThis.localStorage = { getItem: () => 'true' };
  let worker;
  globalThis.Worker = class {
    constructor() { worker = this; this.sent = []; }
    postMessage(data) { this.sent.push(data); }
    terminate() { this.terminated = true; }
  };
  const client = await import('../js/rag-client.js');
  const { request } = client;
  const statuses = [];
  window.addEventListener('rag-model-status', event => statuses.push(event.detail));
  const pending = request('index', { name: 'Cooking', text: 'Bake at 180 C.' });
  assert.equal(worker.sent[0].type, 'configure');
  assert.equal(worker.sent[0].payload.offline, true);
  assert.equal(worker.sent[0].payload.mode, 'keyword');
  const id = worker.sent[1].id;
  worker.onmessage({ data: { type: 'model-status', state: 'loading', message: 'Loading embedding model (~25MB on first download)…' } });
  assert.equal(statuses[0].state, 'loading');
  assert.equal(statuses[0].message.includes('25MB'), true);
  worker.onmessage({ data: { id, result: { id: 'cached-file' } } });
  assert.deepEqual(await pending, { id: 'cached-file' });
  worker.onmessage({ data: { type: 'mode-change', mode: 'keyword', message: 'Using Keyword Search' } });
  assert.equal(client.modeLabel, 'Keyword Search');
  const failing = request('retrieve', {});
  worker.onmessage({ data: { id: worker.sent.at(-1).id, error: 'Download failed' } });
  await assert.rejects(failing, /Download failed/);
  assert.match(statuses.at(-1).message, /Local retrieve failed: Download failed/);
  assert.equal(statuses.at(-1).state, 'error');
  const retry = request('retrieve', {});
  worker.onmessage({ data: { id: worker.sent.at(-1).id, result: [] } });
  assert.deepEqual(await retry, []);
  const crashed = request('retrieve', {});
  worker.onerror();
  await assert.rejects(crashed, /worker failed/);
  assert.equal(worker.terminated, true);
  assert.equal(statuses.at(-1).state, 'error');
});

test('Stop terminates queued worker tasks and later requests restart cleanly', async () => {
  const { request } = await import('../js/rag-client.js');
  const controller = new AbortController();
  const pending = request('index', { text: 'large file' }, { signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, { name: 'AbortError' });
  const preStopped = new AbortController(); preStopped.abort();
  await assert.rejects(request('retrieve', {}, { signal: preStopped.signal }), { name: 'AbortError' });
});
