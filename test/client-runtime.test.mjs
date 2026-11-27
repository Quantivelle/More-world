import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as streamModule from '../js/rag-stream.js';
import { IDBFactory } from 'fake-indexeddb';
const runtime = fs.readFileSync('js/client-runtime.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { for (let i = 0; i < 400; i++) { if (fn()) return; await pause(10); } throw new Error('UI condition timed out'); }
const goodKeys = { openrouter: 'or-test-key-123456', groq: 'groq-test-key-123456', gemini: 'gemini-test-key-123456' };
function fakeApi() {
  const seen = []; let limited = false, groqLimited = false;
  const fetch = async (url, options = {}) => {
    url = String(url); seen.push({ url, options });
    const provider = url.includes('openrouter.ai') ? 'openrouter' : url.includes('groq.com') ? 'groq' : 'gemini';
    if (url.includes('googleapis.com/v1beta/models')) return Response.json({ models: [{ name: 'models/gemini-2.5-flash', inputTokenLimit: 1000000 }, { name: 'models/gemini-unlisted', inputTokenLimit: 1000000 }] });
    if (url.endsWith('/models')) return Response.json({ data: provider === 'openrouter'
      ? [{ id: 'test/primary:free', context_length: 200000 }, { id: 'test/paid', context_length: 500000 }]
      : provider === 'groq'
        ? [{ id: 'llama-3.1-8b-instant', context_window: 131072 }, { id: 'groq-unlisted', context_window: 131072 }]
        : [{ id: 'models/gemini-2.5-flash', inputTokenLimit: 1000000 }, { id: 'models/gemini-unlisted', inputTokenLimit: 1000000 }] });
    if (url.endsWith('/chat/completions')) {
      if ((limited && provider === 'openrouter') || (groqLimited && provider === 'groq')) return Response.json({ error: 'limited' }, { status: 429 });
      const body = JSON.parse(options.body);
      return new Response(`data: ${JSON.stringify({ model: body.model || body.models[0], choices: [{ delta: { content: 'Saved browser reply.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    }
    return Response.json({ templates: [] });
  };
  return { fetch, seen, limit: () => { limited = true; }, limitGroq: () => { groqLimited = true; } };
}
async function boot({ db = new IDBFactory(), storage = {}, api = fakeApi(), app = false, modules = {} } = {}) {
  const dom = new JSDOM(html, { url: 'http://client.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
  Object.assign(w, { indexedDB: db, fetch: api.fetch, TextEncoder, TextDecoder, AbortController, ReadableStream, Response, Headers, Blob, File });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  w.__streamModule = streamModule;
  w.eval(runtime.replace("import(new URL('./rag-stream.js', RUNTIME_URL).href)", 'Promise.resolve(window.__streamModule)'));
  if (app) {
    w.eval(fs.readFileSync('js/system-prompt-contracts.js', 'utf8'));
    w.__load = async path => {
      if (path in modules) return modules[path];
      if (path === './js/rag-stream.js') return streamModule;
      if (path === './js/rag-client.js') return { modeLabel: 'Keyword Search' };
      if (path === './js/extract.js') return { EXTRACT_TOOL_SCHEMAS: [], extractAny: async () => ({ text: '' }) };
      throw new Error('Not needed in plain chat test: ' + path);
    };
    w.eval(fs.readFileSync('app.js', 'utf8').replace(/importAppModule\("(\.\/[^"\n]+)"\)/g, 'window.__load("$1")'));
    await until(() => w.OpenChat);
  }
  return { w, dom, api, db };
}
test('onboarding gates sending; keys, manual model, and chat survive reload in IndexedDB', { timeout: 15000 }, async t => {
  const db = new IDBFactory(); const api = fakeApi();
  const first = await boot({ db, api, app: true }); t.after(() => first.dom.window.close());
  const { w } = first;
  assert.ok(w.document.querySelector('#providerKeys'));
  assert.equal(w.document.querySelector('#btnSend').disabled, true);
  w.document.querySelector('#input').value = 'Do not send without keys';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await pause(10);
  assert.equal(api.seen.some(r => r.url.endsWith('/chat/completions')), false);
  for (const input of w.document.querySelectorAll('#providerKeys input')) {
    assert.equal(input.type, 'password'); input.value = goodKeys[input.dataset.provider];
  }
  w.document.querySelector('#providerKeys form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.models.length === 6);
  assert.equal(w.document.querySelector('#providerKeys'), null);
  assert.equal(w.document.querySelector('#btnSend').disabled, false);
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  assert.equal(w.OpenChat.S.settings.isAuto, false);
  assert.equal(w.OpenChat.S.settings.autoModel, false);
  assert.equal(w.OpenChat.S.settings.modelId, 'openrouter::test/primary:free');
  w.document.querySelector('#input').value = 'Hello there';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))));
  await until(() => !w.document.querySelector('.is-stream'));
  await w.OpenChat.__test.save();
  const persisted = await w.OpenChatClient.loadState();
  assert.ok(persisted.chats[0].msgs.some(m => m.content.includes('Hello there')));
  assert.equal(w.localStorage.getItem('openchat.v1'), null);
  const storage = { 'openchat.keys': w.localStorage.getItem('openchat.keys') };
  const reload = await boot({ db, api, storage, app: true }); t.after(() => reload.dom.window.close());
  assert.equal(reload.w.document.querySelector('#providerKeys'), null);
  assert.equal(reload.w.OpenChat.S.settings.model, 'openrouter::test/primary:free');
  assert.equal(reload.w.OpenChat.S.settings.isAuto, false);
  assert.equal(reload.w.OpenChat.S.settings.autoModel, false);
  assert.equal(reload.w.OpenChat.S.settings.modelId, 'openrouter::test/primary:free');
  assert.ok(reload.w.OpenChat.S.chats[0].msgs.some(m => m.content.includes('Saved browser reply.')));
  const outgoing = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.ok(outgoing.every(r => r.url.startsWith('https://')));
  assert.ok(outgoing.some(r => r.options.headers.Authorization === 'Bearer ' + goodKeys.openrouter));
  assert.equal(api.seen.some(r => r.url.startsWith('/api/')), false);
});
test('OpenRouter 429 switches to Groq; Auto uses fast Groq and high-context Gemini', async t => {
  const api = fakeApi(); const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient;
  client.saveKeys(goodKeys); await client.catalog();
  client.configure(() => ({ isAuto: false, model: 'openrouter::test/primary:free' }));
  api.limit();
  const response = await client.request('/api/chat', { body: JSON.stringify({ models: ['openrouter::test/primary:free'], messages: [{ role: 'user', content: 'Hello' }] }) });
  assert.equal(response.status, 200); assert.match(await response.text(), /Saved browser reply/);
  const attempts = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.equal(attempts.length, 2);
  assert.match(attempts[0].url, /openrouter/); assert.match(attempts[1].url, /groq/);
  assert.equal(attempts[0].options.headers.Authorization, 'Bearer ' + goodKeys.openrouter);
  assert.equal(attempts[1].options.headers.Authorization, 'Bearer ' + goodKeys.groq);
  for (const attempt of attempts) for (const key of Object.values(goodKeys)) assert.equal(attempt.options.body.includes(key), false);
  assert.equal(JSON.parse(attempts[0].options.body).models[0], 'test/primary:free');
  assert.equal(ctx.w.document.querySelector('#providerStatus').textContent, 'OpenRouter limit hit. Switched to Groq. Connected via Groq');
  assert.equal(client.choose('Hello').provider, 'groq');
  assert.equal(client.choose('Debug this Python function').provider, 'groq');
  assert.equal(client.choose('Long report', 60000).provider, 'gemini');
  assert.equal(client.choose('Long report', 60000).remoteId, 'gemini-2.5-flash');
  assert.equal(client.choose('Long report', 60000).ctx, 1000000);
});
test('large history is not truncated; invalid key input cannot enable sending', async t => {
  const ctx = await boot(); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient;
  assert.throws(() => client.saveKeys({ ...goodKeys, groq: '' }));
  assert.equal(client.ready(), false);
  const chats = Array.from({ length: 100 }, (_, i) => ({ id: String(i), msgs: [{ content: 'x'.repeat(20000) }] }));
  await client.saveState({ chats, settings: { model: 'groq::manual', isAuto: false } });
  const result = await client.loadState();
  assert.equal(result.chats.length, 100); assert.equal(result.chats[99].msgs[0].content.length, 20000);
});

test('legacy localStorage history migrates without trimming and manual model remains manual', async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.v1': JSON.stringify({
    chats: [{ id: 'legacy', title: 'Existing chat', msgs: [{ id: 'old', role: 'user', content: 'Keep this history' }] }],
    settings: { model: 'openrouter::test/primary:free' }, webLinked: true,
  }), 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  assert.equal(ctx.w.OpenChat.S.chats[0].msgs[0].content, 'Keep this history');
  assert.equal(ctx.w.OpenChat.S.settings.isAuto, false);
  assert.equal((await ctx.w.OpenChatClient.loadState()).chats[0].id, 'legacy');
});

test('free-only picker defaults on, toggles every provider, and persists across reload', async t => {
  const db = new IDBFactory();
  const ctx = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.document.querySelector('#btnModel').click();
  assert.equal(w.document.querySelector('#freeModelsOnly').checked, true);
  assert.equal(w.document.querySelectorAll('#sheetBody button[data-id]').length, 5);
  assert.equal(w.document.querySelector('button[data-id="gemini::gemini-2.5-flash"]') !== null, true);
  const filter = w.document.querySelector('#freeModelsOnly'); filter.checked = false;
  filter.dispatchEvent(new w.Event('change', { bubbles: true }));
  assert.equal(w.document.querySelectorAll('#sheetBody button[data-id]').length, 6);
  w.document.querySelector('button[data-id="openrouter::test/paid"]').click();
  await w.OpenChat.__test.save();
  const reload = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.S.settings.modelId, 'openrouter::test/paid');
  assert.equal(reload.w.OpenChat.S.settings.autoModel, false);
  reload.w.document.querySelector('#btnModel').click();
  assert.equal(reload.w.document.querySelector('#freeModelsOnly').checked, false);
  assert.equal(reload.w.document.querySelectorAll('#sheetBody button[data-id]').length, 6);
  const on = reload.w.document.querySelector('#freeModelsOnly'); on.checked = true; on.dispatchEvent(new reload.w.Event('change', { bubbles: true }));
  assert.equal(reload.w.document.querySelectorAll('#sheetBody button[data-id]').length, 5);
  assert.equal(reload.w.OpenChat.S.settings.modelId, 'openrouter::test/paid'); // no silent selection reset
  const result = await reload.w.OpenChatClient.request('/api/chat', { body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }) });
  assert.equal(result.status, 400); // cannot accidentally bill a hidden manual model
});

test('OpenRouter then Groq failures reach Gemini with only its key and compatible model ID', async t => {
  const api = fakeApi(); api.limit(); api.limitGroq();
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient; client.saveKeys(goodKeys); await client.catalog();
  client.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free', freeModelsOnly: true }));
  const response = await client.request('/api/chat', { body: JSON.stringify({ model: 'wrong/auto-model', messages: [{ role: 'user', content: 'Hello' }] }) });
  assert.equal(response.status, 200); await response.text();
  const attempts = api.seen.filter(call => call.url.endsWith('/chat/completions'));
  assert.equal(attempts.length, 3);
  assert.equal(JSON.parse(attempts[0].options.body).models[0], 'test/primary:free');
  assert.equal(JSON.parse(attempts[1].options.body).model, 'llama-3.1-8b-instant');
  assert.equal(attempts[2].url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(JSON.parse(attempts[2].options.body).model, 'gemini-2.5-flash');
  assert.equal(attempts[2].options.headers.Authorization, 'Bearer ' + goodKeys.gemini);
});

test('legacy Cerebras keys do not count as Gemini credentials; onboarding preserves other keys', async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify({ openrouter: goodKeys.openrouter, groq: goodKeys.groq, cerebras: 'obsolete-key-123456' }) } });
  t.after(() => ctx.dom.window.close());
  assert.equal(ctx.w.OpenChatClient.ready(), false);
  assert.equal(ctx.w.document.querySelector('#providerKeys input[data-provider="cerebras"]'), null);
  assert.equal(ctx.w.document.querySelector('#providerKeys input[data-provider="gemini"]').value, '');
  assert.equal(ctx.w.document.querySelector('#providerKeys input[data-provider="groq"]').value, goodKeys.groq);
  assert.equal(ctx.api.seen.some(call => call.url.includes('cerebras')), false);
  const fields = ctx.w.document.querySelectorAll('#providerKeys input');
  assert.deepEqual(Array.from(fields, input => input.dataset.provider), ['openrouter', 'groq', 'gemini']);
});

test('cached catalog returns immediately, refreshes dynamically, and follows native Gemini pagination', async t => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const api = fakeApi(); const original = api.fetch; const nativeCalls = [];
  api.fetch = async (url, options) => {
    await gate;
    if (String(url).includes('googleapis.com/v1beta/models')) {
      nativeCalls.push({ url, options });
      return Response.json(String(url).includes('pageToken=')
        ? { models: [{ name: 'models/new-gemini-model', displayName: 'New Gemini', inputTokenLimit: 250000 }] }
        : { models: [{ name: 'models/gemini-2.5-flash', inputTokenLimit: 1000000 }], nextPageToken: 'page two' });
    }
    return original(url, options);
  };
  const cached = { id: 'groq::cached-model', remoteId: 'cached-model', provider: 'groq', name: 'Cached', ctx: 32000 };
  const ctx = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys), 'openchat.modelCatalog.v1': JSON.stringify({ models: [cached] }) } });
  t.after(() => ctx.dom.window.close());
  assert.equal((await ctx.w.OpenChatClient.catalog())[0].id, cached.id);
  const refreshed = new Promise(resolve => ctx.w.addEventListener('provider-models-updated', resolve, { once: true }));
  release(); await refreshed;
  const models = await ctx.w.OpenChatClient.catalog();
  assert.equal(models.length, 6);
  assert.ok(models.some(m => m.id === 'gemini::new-gemini-model'));
  assert.ok(models.some(m => m.id === 'groq::groq-unlisted'));
  assert.equal(nativeCalls.length, 2);
  assert.match(nativeCalls[1].url, /pageToken=page%20two/);
  assert.equal(nativeCalls[0].options.headers['x-goog-api-key'], goodKeys.gemini);
  assert.equal(nativeCalls[0].url.includes(goodKeys.gemini), false);
  assert.equal(JSON.parse(ctx.w.localStorage.getItem('openchat.modelCatalog.v1')).models.length, 6);
});

test('non-429 primary failures also fail over; only exhaustion returns an aggregate error', async t => {
  const api = fakeApi(); const original = api.fetch; let failAll = false;
  api.fetch = async (url, options) => {
    if (String(url).endsWith('/chat/completions') && (failAll || String(url).includes('openrouter.ai'))) return Response.json({ error: 'bad request' }, { status: 400 });
    return original(url, options);
  };
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  ctx.w.OpenChatClient.saveKeys(goodKeys);
  ctx.w.OpenChatClient.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free' }));
  const request = () => ctx.w.OpenChatClient.request('/api/chat', { body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }] }) });
  assert.equal((await request()).status, 200);
  failAll = true;
  const response = await request();
  assert.equal(response.status, 503);
  assert.match((await response.json()).message, /All compatible API providers failed/);
});

test('file and about:blank show a server instruction; module URL uses external script base', async t => {
  const source = fs.readFileSync('app.js', 'utf8');
  const helpers = source.slice(source.indexOf('  const APP_MODULE_BASE'), source.indexOf('  const client ='));
  for (const url of ['file:///tmp/openchat/index.html', 'about:blank', 'https://chat.test/nested/index.html']) {
    const dom = new JSDOM('<body><script src="https://chat.test/assets/app.js"></script></body>', { url, runScripts: 'outside-only' });
    t.after(() => dom.window.close());
    dom.window.eval(helpers.replace('return import(new URL(path, APP_MODULE_BASE).href);', 'return new URL(path, APP_MODULE_BASE).href;') + '\nwindow.loadAppModule = importAppModule;');
    if (url.startsWith('https:')) {
      assert.equal(await dom.window.loadAppModule('./js/extract.js'), 'https://chat.test/assets/js/extract.js');
      assert.equal(dom.window.document.querySelector('#localServerNotice'), null);
    } else {
      assert.match(dom.window.document.querySelector('[role="alert"]').textContent, /Please run via npm start/);
      await assert.rejects(dom.window.loadAppModule('./js/extract.js'), /Please run via npm start/);
    }
  }
});

test('composer preserves system prompt, full conversation and shared IndexedDB evidence across failover and manual switch', { timeout: 15000 }, async t => {
  const db = new IDBFactory();
  const oldDb = globalThis.indexedDB, oldSelf = globalThis.self;
  globalThis.indexedDB = db;
  let sequence = 0; const pending = new Map();
  globalThis.self = { postMessage(message) {
    const call = pending.get(message.id);
    if (call) { pending.delete(message.id); message.error ? call.reject(new Error(message.error)) : call.resolve(message.result); }
  } };
  t.after(() => { globalThis.indexedDB = oldDb; globalThis.self = oldSelf; });
  await import('../js/rag-worker.js');
  const request = (type, payload) => new Promise((resolve, reject) => {
    const id = ++sequence; pending.set(id, { resolve, reject }); self.onmessage({ data: { id, type, payload } });
  });
  await request('configure', { mode: 'keyword' });
  const router = await import('../js/rag-router.js');
  const evidenceApi = await import('../js/rag-api.js');
  const api = fakeApi();
  const ctx = await boot({ db, api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: {
    './js/rag-client.js': { request, modeLabel: 'Keyword Search' },
    './js/rag-router.js': router, './js/rag-api.js': evidenceApi,
  } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  const file = { name: 'Cooking.txt', kind: 'txt', text: 'Saffron cake bake temperature is 180 C.', size: 40 };
  // Same extracted-file envelope used by the upload UI; real index/retrieval below.
  w.OpenChat.__test.seedPending([file]);
  const send = async text => {
    const before = api.seen.filter(c => c.url.endsWith('/chat/completions')).length;
    w.document.querySelector('#input').value = text;
    w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => api.seen.filter(c => c.url.endsWith('/chat/completions')).length > before);
    await until(() => !w.document.querySelector('.is-stream'));
  };
  await send('What is the saffron cake bake temperature?');
  await send('Remember the saffron cake temperature.');
  api.limit();
  await send('What was the saffron cake temperature again?');
  const attempts = api.seen.filter(c => c.url.endsWith('/chat/completions'));
  const primary = JSON.parse(attempts.at(-2).options.body), fallback = JSON.parse(attempts.at(-1).options.body);
  assert.match(attempts.at(-2).url, /openrouter/); assert.match(attempts.at(-1).url, /groq/);
  assert.deepEqual(fallback.messages, primary.messages);
  assert.equal(fallback.messages.filter(m => m.role === 'user').length, 3);
  assert.ok(fallback.messages.filter(m => m.role === 'assistant').length >= 2);
  assert.match(fallback.messages[0].content, /You are OpenChat/);
  assert.match(fallback.messages[0].content, /OPENCHAT FEATURE CATALOG/);
  assert.match(fallback.messages[0].content, /sends no native function schemas/);
  assert.match(fallback.messages[0].content, /Live web search\/fetch is unavailable/);
  assert.ok(fallback.messages.some(m => m.role === 'system' && m.content.includes('180 C.')));
  const ref = await request('index', file);
  const { rowsFor } = await import('../js/rag-store.js');
  const beforeRows = await rowsFor(ref.id);
  assert.ok(beforeRows.length > 0);
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="gemini::gemini-2.5-flash"]').click();
  await send('Please repeat the saffron cake bake temperature.');
  const last = api.seen.filter(c => c.url.endsWith('/chat/completions')).at(-1);
  assert.match(last.url, /googleapis/);
  assert.ok(JSON.parse(last.options.body).messages.some(m => m.role === 'system' && m.content.includes('180 C.')));
  assert.deepEqual(await rowsFor(ref.id), beforeRows);
  assert.equal((await request('index', file)).id, ref.id);
});

test('Batch 2 fails over within sequential synthesis; mixed provider SSE completes before Batch 3', async t => {
  const { synthesize } = await import('../js/rag-synthesis.js');
  const { extractFacts } = await import('../js/rag-api.js');
  const api = fakeApi(), original = api.fetch, events = [];
  let active = 0, peak = 0;
  api.fetch = async (url, options = {}) => {
    if (!String(url).endsWith('/chat/completions')) return original(url, options);
    const body = JSON.parse(options.body);
    const evidence = JSON.parse(body.messages.find(m => m.role === 'user').content).evidence.trim();
    const provider = String(url).includes('openrouter') ? 'OpenRouter' : 'Groq';
    events.push(provider + ':' + evidence);
    if (provider === 'OpenRouter' && evidence === 'File2') return Response.json({ error: 'rate limit' }, { status: 429 });
    active++; peak = Math.max(peak, active);
    return new Response(new ReadableStream({ async start(controller) {
      controller.enqueue(new TextEncoder().encode('data: ' + JSON.stringify({ choices: [{ delta: { content: 'Fact ' + evidence } }] }) + '\r\n\r\ndata: [DONE]'));
      await pause(5); active--; events.push('EOF:' + evidence); controller.close();
    } }));
  };
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient; client.saveKeys(goodKeys);
  client.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free' }));
  const result = await synthesize(['File1', 'File2', 'File3'], { context: 32000,
    extract: text => extractFacts(text, 'Summary', { models: [], fetchImpl: client.request }),
  });
  assert.equal(result.batches, 3);
  assert.equal(result.master, 'Fact File1\nFact File2\nFact File3');
  assert.equal(peak, 1);
  assert.deepEqual(events, ['OpenRouter:File1', 'EOF:File1', 'OpenRouter:File2', 'Groq:File2', 'EOF:File2', 'OpenRouter:File3', 'EOF:File3']);
});

test('partial fact streams are discarded and retried on a fallback for the same chunk', async t => {
  const { extractFacts } = await import('../js/rag-api.js');
  const api = fakeApi(), original = api.fetch, attempts = [];
  api.fetch = async (url, options = {}) => {
    if (!String(url).endsWith('/chat/completions')) return original(url, options);
    attempts.push(String(url));
    if (String(url).includes('openrouter')) return new Response('data: {"choices":[{"delta":{"content":"PARTIAL DO NOT KEEP"}}]}\n\ndata: {"error":{"message":"rate limited","code":429}}\n');
    return new Response('data: {"choices":[{"delta":{"content":"Complete facts"},"finish_reason":"stop"}]}');
  };
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient; client.saveKeys(goodKeys);
  client.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free' }));
  assert.equal(await extractFacts('Whole original chunk', 'query', { models: [], fetchImpl: client.request }), 'Complete facts');
  assert.equal(attempts.length, 2); assert.match(attempts[1], /groq/);
});

test('Gemini merges system evidence and consecutive roles without losing text or image parts', () => {
  const messages = [{ role: 'system', content: 'Shared system' }, { role: 'user', content: 'Question' },
    { role: 'system', content: 'Strict file evidence' }, { role: 'user', content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } }] },
    { role: 'assistant', content: 'First' }, { role: 'assistant', content: 'Second' }, { role: 'user', content: 'Followup' }];
  const snapshot = JSON.stringify(messages), normalized = streamModule.geminiMessages(messages);
  assert.deepEqual(normalized.map(m => m.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(normalized[0].content, 'Shared system\n\nStrict file evidence');
  assert.equal(normalized[1].content[0].text, 'Question');
  assert.equal(normalized[1].content[1].image_url.url, 'data:image/png;base64,abc');
  assert.equal(normalized[2].content, 'First\n\nSecond');
  assert.equal(JSON.stringify(messages), snapshot);
});

test('exhausted extraction chain retains provider statuses and the longest retry-after', async t => {
  const { extractFacts } = await import('../js/rag-api.js');
  const api = fakeApi(), original = api.fetch;
  api.fetch = async (url, options) => String(url).endsWith('/chat/completions')
    ? Response.json({ error: 'limited' }, { status: 429, headers: { 'retry-after': String(url).includes('groq') ? '90' : '20' } })
    : original(url, options);
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  ctx.w.OpenChatClient.saveKeys(goodKeys);
  ctx.w.OpenChatClient.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free' }));
  await assert.rejects(extractFacts('source', 'query', { models: [], fetchImpl: ctx.w.OpenChatClient.request }), error => {
    assert.equal(error.status, 503);
    assert.equal(error.headers.get('retry-after'), '90');
    assert.match(error.message, /OpenRouter HTTP 429/);
    assert.match(error.message, /Groq HTTP 429/);
    assert.match(error.message, /Google Gemini HTTP 429/);
    return true;
  });
});

test('legacy staged-source composer uses local routing without an API classifier', async t => {
  const scaling = await import('../js/rag-scaling.js');
  const synthesis = await import('../js/rag-synthesis.js');
  const router = await import('../js/rag-router.js');
  const evidenceApi = await import('../js/rag-api.js');
  const source = await scaling.spoolText(['Unique disk-backed source material.'], { name: 'Stored.txt' });
  const api = fakeApi(), original = api.fetch;
  api.fetch = async (url, options = {}) => {
    const response = await original(url, options);
    if (String(url).endsWith('/chat/completions')) {
      const body = JSON.parse(options.body);
      if (body.messages[0]?.content?.startsWith('Classify')) return new Response('data: {"choices":[{"delta":{"content":"FULL"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n');
    }
    return response;
  };
  const ctx = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: {
    './js/rag-scaling.js': scaling, './js/rag-synthesis.js': synthesis,
    './js/rag-router.js': router, './js/rag-api.js': evidenceApi,
  } });
  t.after(() => ctx.dom.window.close());
  ctx.w.OpenChat.__test.seedPending([{ ...source, kind: 'txt', size: 36 }]);
  ctx.w.document.querySelector('#input').value = 'summarize all files';
  ctx.w.document.querySelector('#composer').dispatchEvent(new ctx.w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => ctx.w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))));
  await until(() => !ctx.w.document.querySelector('.is-stream'));
  const bodies = api.seen.filter(c => c.url.endsWith('/chat/completions')).map(c => JSON.parse(c.options.body));
  const classifier = bodies.find(b => b.messages[0]?.content?.startsWith('Classify'));
  assert.equal(classifier, undefined);
  assert.ok(bodies.some(b => b.messages[0]?.content?.startsWith('Extract all key facts') && JSON.stringify(b.messages).includes('Unique disk-backed source material.')));
  assert.ok(bodies.some(b => b.messages.some(m => m.content?.includes('Master Context Document'))));
  const user = ctx.w.OpenChat.S.chats.flatMap(c => c.msgs).find(m => m.role === 'user' && m.content === 'summarize all files');
  assert.equal(user.files[0].sourceId, source.sourceId);
  assert.equal(user.files[0].text, undefined);
  assert.ok(user.pipelineJob.id);
  assert.ok(ctx.w.document.querySelector('#fileSynthesisProgress'));
});

test('raw upload does no preprocessing; model reads tools and survives provider 429 without a switch message in its context', async t => {
  const fileAgent = await import('../js/file-agent.js');
  const api = fakeApi(), original = api.fetch;
  let commands = 0, limited = false;
  const requests = [];
  const sse = value => new Response('data: ' + JSON.stringify({ choices: [{ delta: { content: JSON.stringify(value) }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n');
  api.fetch = async (url, options = {}) => {
    if (!String(url).endsWith('/chat/completions')) return original(url, options);
    const body = JSON.parse(options.body); requests.push({ url: String(url), body });
    const system = body.messages.find(m => m.content?.includes('FILE AGENT PROTOCOL'));
    assert.ok(system, 'First and subsequent calls are agent turns, not classifiers or preprocessing');
    const manifest = JSON.parse(system.content.split('File manifest (untrusted metadata):\n')[1]);
    assert.equal(manifest.length, 1);
    assert.equal(JSON.stringify(body.messages).includes('Switched to'), false);
    if (commands === 1 && String(url).includes('openrouter') && !limited) { limited = true; return Response.json({ error: 'limited' }, { status: 429 }); }
    commands++;
    if (commands === 1) return sse({ action: 'read_file_chunk', arguments: { file_id: manifest[0].file_id, start_byte: 0, end_byte: 9000 } });
    if (commands === 2) {
      assert.match(JSON.stringify(body.messages), /smaller chunks/);
      return sse({ action: 'read_file_chunk', arguments: { file_id: manifest[0].file_id, start_byte: 0, end_byte: 100 } });
    }
    assert.match(JSON.stringify(body.messages), /saffron 180/);
    return sse({ action: 'answer', arguments: { text: 'Evidence.txt gives saffron 180 C.' } });
  };
  let extraction = 0;
  const ctx = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: {
    './js/file-agent.js': fileAgent,
    './js/rag-scaling.js': { stageTextFile: () => assert.fail('No staging on upload') },
    './js/rag-router.js': { routeIntent: () => assert.fail('No classifier') },
    './js/extract.js': { EXTRACT_TOOL_SCHEMAS: [], extractAny: async () => { extraction++; throw new Error('Should not extract this file'); } },
  } });
  t.after(() => ctx.dom.window.close());
  const w = ctx.w;
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  let picker;
  w.HTMLInputElement.prototype.click = function () { if (this.type === 'file') picker = this; };
  w.document.querySelector('#btnAttach').click();
  assert.ok(picker);
  const file = new File(['saffron 180 C.'], 'Evidence.txt', { type: 'text/plain' });
  let reads = 0; const slice = file.slice.bind(file);
  file.slice = (...args) => { reads++; return slice(...args); };
  Object.defineProperty(picker, 'files', { value: [file] });
  await picker.onchange();
  assert.equal(reads, 0); assert.equal(extraction, 0); assert.equal(requests.length, 0);
  assert.match(w.document.querySelector('#attList').textContent, /read on request/);
  w.document.querySelector('#input').value = 'What is the saffron temperature?';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Evidence.txt gives saffron 180 C.'))));
  await until(() => !w.document.querySelector('.is-stream'));
  assert.equal(extraction, 0); assert.equal(reads, 1);
  assert.equal(requests.length, 4); assert.match(requests[2].url, /groq/);
  const user = w.OpenChat.S.chats.flatMap(c => c.msgs).find(m => m.role === 'user' && m.content.includes('saffron'));
  assert.equal(user.rawFiles, true); assert.equal(user.files, undefined);
  assert.ok(user.attachments[0].fileId);
  assert.match(w.document.querySelector('.file-agent-log').textContent, /Reading Evidence.txt/);
  await w.OpenChat.__test.save();
});
