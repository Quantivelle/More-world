import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as streamModule from '../js/stream.js';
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
  w.eval(runtime.replace("import(new URL('./stream.js', RUNTIME_URL).href)", 'Promise.resolve(window.__streamModule)'));
  if (app) {
    w.__load = async path => {
      if (path in modules) return modules[path];
      if (path === './js/stream.js') return streamModule;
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


// Exercise the real composer upload event with a real PDF extractor, not an agent mock.
test('small PDF extracts on upload, sends raw text once, persists, and survives fallback', { timeout: 15000 }, async t => {
  const extract = await import('../js/extract.js');
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: { './js/extract.js': extract } });
  t.after(() => ctx.dom.window.close());
  const { w, api } = ctx;
  let picker;
  const click = w.HTMLInputElement.prototype.click;
  w.HTMLInputElement.prototype.click = function () { if (this.type === 'file') picker = this; else click.call(this); };
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  w.document.querySelector('#btnAttach').click();
  assert.ok(picker);
  const file = new File([fs.readFileSync('templates/academic-cv.pdf')], 'academic-cv.pdf', { type: 'application/pdf' });
  Object.defineProperty(picker, 'files', { value: [file] });
  await picker.onchange();
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
  api.limit(); api.limitGroq();
  w.document.querySelector('#input').value = 'What is this document about?';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))));
  await until(() => !w.document.querySelector('.is-stream'));
  const attempts = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.equal(attempts.length, 3);
  const messages = JSON.parse(attempts[0].options.body).messages;
  assert.match(messages[0].content, /You are a helpful AI assistant/);
  assert.match(messages.find(m => m.role === 'user').content, /\[Attached File: academic-cv.pdf\]\n[\s\S]{50}/);
  assert.deepEqual(JSON.parse(attempts[1].options.body).messages, messages);
  assert.deepEqual(JSON.parse(attempts[2].options.body).messages, messages);
  assert.equal(w.document.querySelector('.file-agent-log, .rag-info, progress'), null);
  await w.OpenChat.__test.save();
  const saved = await w.OpenChatClient.loadState();
  assert.ok(saved.chats[0].msgs.find(m => m.role === 'user').files[0].text.length > 50);
  await pause(100);
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 3);
  const reload = await boot({ db: ctx.db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => reload.dom.window.close());
  const rw = reload.w;
  rw.document.querySelector('#btnModel').click();
  rw.document.querySelector('button[data-id="gemini::gemini-2.5-flash"]').click();
  rw.document.querySelector('#input').value = 'Please tell me more about the file.';
  rw.document.querySelector('#composer').dispatchEvent(new rw.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => reload.api.seen.some(r => r.url.endsWith('/chat/completions')));
  const next = reload.api.seen.find(r => r.url.endsWith('/chat/completions'));
  assert.match(next.url, /googleapis/);
  const replay = JSON.parse(next.options.body).messages;
  assert.equal(replay.filter(m => m.role === 'user').length, 2);
  assert.ok(replay.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.')));
  assert.match(replay.find(m => m.role === 'user').content, /\[Attached File: academic-cv.pdf\]\n/);
  await until(() => !rw.document.querySelector('.is-stream'));
});

test('oversized raw attachment shows exact context error without model requests', async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w, api } = ctx;
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  w.OpenChat.__test.seedPending([{ name: 'large.txt', kind: 'txt', text: 'x'.repeat(700000), size: 700000 }]);
  w.document.querySelector('#input').value = 'Read this file';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.document.body.textContent.includes('This file is too large for the current model. Please upload a smaller file or switch to a model with a larger context window.'));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
  assert.equal(w.document.querySelector('.is-stream'), null);
});
