import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { IDBFactory } from 'fake-indexeddb';
const runtime = fs.readFileSync('js/client-runtime.js', 'utf8');
const html = fs.readFileSync('index.html', 'utf8');
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn) { for (let i = 0; i < 400; i++) { if (fn()) return; await pause(10); } throw new Error('UI condition timed out'); }
const goodKeys = { openrouter: 'or-test-key-123456', groq: 'groq-test-key-123456', cerebras: 'cerebras-test-key-123456' };
function fakeApi() {
  const seen = []; let limited = false;
  const fetch = async (url, options = {}) => {
    url = String(url); seen.push({ url, options });
    const provider = url.includes('openrouter.ai') ? 'openrouter' : url.includes('groq.com') ? 'groq' : 'cerebras';
    if (url.endsWith('/models')) return Response.json({ data: provider === 'openrouter' ? [{ id: 'test/primary:free', context_length: 200000 }] : provider === 'groq' ? [{ id: 'llama-8b-instant', context_window: 131072 }] : [{ id: 'qwen-coder', context_window: 131072 }] });
    if (url.endsWith('/chat/completions')) {
      if (limited && provider === 'openrouter') return Response.json({ error: 'limited' }, { status: 429 });
      const body = JSON.parse(options.body);
      return new Response(`data: ${JSON.stringify({ model: body.model || body.models[0], choices: [{ delta: { content: 'Saved browser reply.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    }
    return Response.json({ templates: [] });
  };
  return { fetch, seen, limit: () => { limited = true; } };
}
async function boot({ db = new IDBFactory(), storage = {}, api = fakeApi(), app = false } = {}) {
  const dom = new JSDOM(html, { url: 'http://client.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  for (const [key, value] of Object.entries(storage)) w.localStorage.setItem(key, value);
  Object.assign(w, { indexedDB: db, fetch: api.fetch, TextEncoder, TextDecoder, AbortController, ReadableStream, Response, Headers, Blob, File });
  w.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  w.eval(runtime);
  if (app) {
    w.__load = async path => {
      if (path === './js/rag-client.js') return { modeLabel: 'Keyword Search' };
      if (path === './js/extract.js') return { EXTRACT_TOOL_SCHEMAS: [], extractAny: async () => ({ text: '' }) };
      throw new Error('Not needed in plain chat test: ' + path);
    };
    w.eval(fs.readFileSync('app.js', 'utf8').replace(/import\("(\.\/[^"\n]+)"\)/g, 'window.__load("$1")'));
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
  await until(() => w.OpenChat.S.models.length === 3);
  assert.equal(w.document.querySelector('#providerKeys'), null);
  assert.equal(w.document.querySelector('#btnSend').disabled, false);
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('button[data-id="openrouter::test/primary:free"]').click();
  assert.equal(w.OpenChat.S.settings.isAuto, false);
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
  assert.ok(reload.w.OpenChat.S.chats[0].msgs.some(m => m.content.includes('Saved browser reply.')));
  const outgoing = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.ok(outgoing.every(r => r.url.startsWith('https://')));
  assert.ok(outgoing.some(r => r.options.headers.Authorization === 'Bearer ' + goodKeys.openrouter));
  assert.equal(api.seen.some(r => r.url.startsWith('/api/')), false);
});
test('OpenRouter 429 switches to Groq; Auto uses available fast, coding and high-context models', async t => {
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
  assert.equal(ctx.w.document.querySelector('#providerStatus').textContent, 'Connected via Groq');
  assert.equal(client.choose('Hello').provider, 'groq');
  assert.equal(client.choose('Debug this Python function').provider, 'cerebras');
  assert.equal(client.choose('Long report', 60000).ctx, 200000);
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
