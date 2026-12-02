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
  assert.equal(api.seen.some(r => r.url === '/api/chat'), false); // browser chat bypasses the local model proxy
  assert.ok(api.seen.some(r => r.url.startsWith('/api/websearch/'))); // local search-service capability probe
});
test('provider setup explains format, validates keys and keeps drafts masked when reopened', async t => {
  const ctx = await boot(); t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  const opener = w.document.createElement('button'); w.document.body.appendChild(opener); opener.focus();
  w.OpenChatClient.showKeys();
  const panel = w.document.querySelector('#providerKeys');
  const input = panel.querySelector('[data-provider="openrouter"]');
  assert.equal(panel.getAttribute('aria-modal'), 'true');
  assert.equal(w.document.activeElement, input);
  const firstControl = panel.querySelector('[data-close]');
  const lastControl = panel.querySelector('.provider-keys__later');
  firstControl.focus();
  firstControl.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
  assert.equal(w.document.activeElement, lastControl);
  lastControl.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
  assert.equal(w.document.activeElement, firstControl);
  assert.match(panel.textContent, /All three keys are needed/);
  assert.match(panel.querySelector('#providerKeysProgress').textContent, /0 of 3/);
  panel.querySelector('form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.match(panel.querySelector('#providerKeysError').textContent, /OpenRouter/);
  assert.equal(w.localStorage.getItem('openchat.keys'), null);
  input.value = goodKeys.openrouter; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.match(panel.querySelector('#providerKeysProgress').textContent, /1 of 3/);
  assert.match(panel.querySelector('#provider-key-openrouter-status').textContent, /Format looks ready/);
  const toggle = panel.querySelector('[data-toggle="openrouter"]'); toggle.click();
  assert.equal(input.type, 'text'); assert.equal(toggle.getAttribute('aria-pressed'), 'true');
  panel.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(panel.hidden, true); assert.equal(input.type, 'password');
  assert.equal(w.document.activeElement, opener);
  w.OpenChatClient.showKeys();
  assert.equal(panel.hidden, false); assert.equal(input.value, goodKeys.openrouter);
  assert.equal(toggle.getAttribute('aria-pressed'), 'false');
  for (const field of panel.querySelectorAll('input')) field.value = goodKeys[field.dataset.provider];
  panel.querySelector('form').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  assert.equal(w.document.querySelector('#providerKeys'), null);
  assert.equal(w.OpenChatClient.ready(), true);
  assert.equal(w.document.activeElement, opener);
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
test('browser web_search uses the local snippet service, then follows up with retrieved evidence', async t => {
  const api = fakeApi(); const original = api.fetch; const calls = [];
  api.fetch = async (url, options = {}) => {
    const path = String(url); calls.push({ url: path, options });
    if (path === '/api/websearch/context') {
      const body = JSON.parse(options.body);
      return Response.json({ query: body.query, text: 'Example result: https://example.test/current with a useful current fact.', provider: 'DuckDuckGo', results: 1, searches: 1 });
    }
    if (path.endsWith('/chat/completions')) {
      const body = JSON.parse(options.body);
      const isFollowUp = body.messages.some(message => message.role === 'tool');
      if (isFollowUp) return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: 'The current fact is supported by the search result.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
      return new Response([
        'data: ' + JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_web_1', type: 'function', function: { name: 'web_search', arguments: JSON.stringify({ query: 'OpenChat current release' }) } }] } }] }),
        'data: ' + JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] }),
        'data: [DONE]', '',
      ].join('\n\n'));
    }
    return original(url, options);
  };
  const ctx = await boot({ api }); t.after(() => ctx.dom.window.close());
  const client = ctx.w.OpenChatClient; client.saveKeys(goodKeys); await client.catalog();
  client.configure(() => ({ autoModel: false, modelId: 'openrouter::test/primary:free', freeModelsOnly: true, web: true }));
  const response = await client.request('/api/chat', { body: JSON.stringify({
    model: 'openrouter::test/primary:free', web: true, webQuery: 'current release', chatId: 'chat-1',
    messages: [{ role: 'system', content: 'Use the web tool only when needed.' }, { role: 'user', content: 'What is the current release?' }],
  }) });
  assert.equal(response.status, 200);
  const frames = await response.text();
  assert.match(frames, /"type":"tool_use","tool":"web_search"/);
  assert.match(frames, /"type":"web_search","state":"done"/);
  assert.match(frames, /The current fact is supported by the search result/);
  const initial = calls.find(call => call.url.includes('openrouter.ai') && call.url.endsWith('/chat/completions'));
  const followUp = calls.filter(call => call.url.includes('openrouter.ai') && call.url.endsWith('/chat/completions'))[1];
  const initialBody = JSON.parse(initial.options.body), followBody = JSON.parse(followUp.options.body);
  assert.equal(initialBody.tools[0].function.name, 'web_search');
  assert.equal(initialBody.tool_choice, 'auto');
  assert.equal(followBody.tools, undefined);
  assert.ok(followBody.messages.some(message => message.role === 'tool' && message.content.includes('https://example.test/current')));
  const search = calls.find(call => call.url === '/api/websearch/context');
  assert.equal(JSON.parse(search.options.body).query, 'OpenChat current release');
  assert.equal(JSON.parse(search.options.body).chatId, 'chat-1');
  assert.equal(search.options.headers.Authorization, undefined);
  assert.equal(JSON.stringify(search.options).includes(goodKeys.openrouter), false);
  assert.ok(calls.filter(call => call.url.endsWith('/chat/completions')).every(call => !call.options.body.includes(goodKeys.openrouter)));
});

test('the app composes web instructions and provider schemas from the request-level gate', { timeout: 15000 }, async t => {
  for (const decision of ['offline', 'defer']) {
    const api = fakeApi(); const original = api.fetch; const localCalls = [];
    api.fetch = async (url, options = {}) => {
      const path = String(url); localCalls.push({ path, options });
      if (path === '/api/websearch/config') return Response.json({ enabled: true });
      if (path === '/api/websearch/state') return Response.json({ searches: 0 });
      if (path === '/api/websearch/decide') return Response.json({ decision, explain: decision === 'offline' ? 'stable information' : 'may need current information' });
      return original(url, options);
    };
    const ctx = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
    t.after(() => ctx.dom.window.close());
    const { w } = ctx;
    assert.equal(w.OpenChat.S.webAvailable, true);
    w.document.querySelector('#input').value = 'What is the current status of this service?';
    w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => w.OpenChat.S.chats.some(chat => chat.msgs.some(message => message.role === 'assistant' && message.content.includes('Saved browser reply.'))));
    await until(() => !w.document.querySelector('.is-stream'));
    const request = api.seen.filter(call => call.url.endsWith('/chat/completions')).find(call =>
      JSON.parse(call.options.body).messages.some(message => message.role === 'user' && message.content.includes('current status')));
    assert.ok(request, 'the user turn reaches the selected provider');
    const body = JSON.parse(request.options.body);
    const system = body.messages.find(message => message.role === 'system').content;
    assert.equal(Array.isArray(body.tools) && body.tools[0]?.function?.name === 'web_search', decision === 'defer');
    assert.match(system, decision === 'offline' ? /Web search is off for this turn/ : /Browser-direct web search: eligible/);
    assert.equal(localCalls.some(call => call.path === '/api/websearch/decide'), true);
    assert.equal(localCalls.some(call => call.path === '/api/websearch/context'), false);
  }
});

test('empty chat prompts do not imply that a file was attached or read', { timeout: 15000 }, async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  const chat = { id: 'empty-chat', project: null, msgs: [{ id: 'hello', role: 'user', content: 'Hello' }] };
  const prompt = w.OpenChat.systemPrompt(chat, { web: false, history: chat.msgs });
  assert.doesNotMatch(prompt, /\bfiles?\b/i);

  const missingFileChat = { id: 'missing-file-chat', project: null, msgs: [{ id: 'request', role: 'user', content: 'Please summarize the mentioned file.' }] };
  const missingFilePrompt = w.OpenChat.systemPrompt(missingFileChat, { web: false, history: missingFileChat.msgs });
  assert.match(missingFilePrompt, /The user refers to a file, but no attachment or file-derived text is available/);
  assert.match(missingFilePrompt, /Do not pretend to have seen it/);

  w.OpenChat.S.projects = [{ id: 'empty-project', name: 'Empty project', files: [], instructions: '' }];
  const noProjectMaterial = w.OpenChat.__test.projectContextBlock({ id: 'project-chat', project: 'empty-project', projectNote: '' });
  assert.equal(noProjectMaterial, '');
  w.OpenChat.S.projects[0].instructions = 'Use concise language.';
  const instructionsOnly = w.OpenChat.__test.projectContextBlock({ id: 'project-chat', project: 'empty-project', projectNote: '' });
  assert.doesNotMatch(instructionsOnly, /files?|attachments?/i);
  assert.match(instructionsOnly, /Use concise language/);
});

test('browser Web setting can be enabled and disabled through the local service', { timeout: 15000 }, async t => {
  const api = fakeApi(); const original = api.fetch; const configChanges = [];
  api.fetch = async (url, options = {}) => {
    const path = String(url);
    if (path === '/api/websearch/config') {
      if (options.method === 'POST') configChanges.push(JSON.parse(options.body).enabled);
      return Response.json({ enabled: options.method === 'POST' ? JSON.parse(options.body).enabled : true });
    }
    if (path === '/api/websearch/state') return Response.json({ searches: 0 });
    return original(url, options);
  };
  const ctx = await boot({ app: true, api, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  assert.equal(w.OpenChat.S.webAvailable, true);
  assert.equal(w.OpenChat.S.settings.web, true);
  w.document.querySelector('#btnSettings').click();
  const toggle = w.document.querySelector('#swWeb');
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  toggle.click();
  await until(() => configChanges.length >= 2 && toggle.getAttribute('aria-checked') === 'false');
  assert.equal(w.OpenChat.S.settings.web, false);
  toggle.click();
  await until(() => configChanges.length >= 3 && toggle.getAttribute('aria-checked') === 'true');
  assert.deepEqual(configChanges, [true, false, true]);
  assert.equal(w.OpenChat.S.settings.web, true);
  assert.equal(toggle.getAttribute('aria-checked'), 'true');
  await w.OpenChat.__test.save();
});

test('Settings reflects a web-search service failure after enabling', { timeout: 15000 }, async t => {
  const api = fakeApi(); const original = api.fetch; let fail = false;
  api.fetch = async (url, options = {}) => {
    if (String(url) === '/api/websearch/config') {
      if (fail && options.method === 'POST' && JSON.parse(options.body).enabled) return new Response('', { status: 503 });
      return Response.json({ enabled: false });
    }
    if (String(url) === '/api/websearch/state') return Response.json({ searches: 0 });
    return original(url, options);
  };
  const ctx = await boot({ app: true, api, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  assert.equal(w.OpenChat.S.webAvailable, true);
  w.document.querySelector('#btnSettings').click();
  if (w.OpenChat.S.settings.web) {
    w.document.querySelector('#swWeb').click();
    await until(() => w.document.querySelector('#swWeb').getAttribute('aria-checked') === 'false');
  }
  fail = true;
  w.document.querySelector('#swWeb').click();
  await until(() => !w.OpenChat.S.webAvailable && /Unavailable/.test(w.document.querySelector('#webDescription').textContent));
  assert.equal(w.document.querySelector('#swWeb').getAttribute('aria-checked'), 'false');
  assert.match(w.document.querySelector('#webDescription').textContent, /Unavailable/);
});

test('Settings sections and accessible preferences work and persist', { timeout: 15000 }, async t => {
  const db = new IDBFactory();
  const ctx = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  const section = name => w.document.querySelector(`[data-settings-section="${name}"]`);
  w.document.querySelector('#btnSettings').click();
  assert.equal(w.document.querySelector('#settingsAssistant').hidden, false);
  assert.equal(w.document.querySelector('#settingsData').hidden, true);
  section('appearance').click();
  assert.equal(section('appearance').getAttribute('aria-pressed'), 'true');
  assert.equal(section('assistant').getAttribute('aria-pressed'), 'false');
  assert.equal(w.document.querySelector('#settingsAppearance').hidden, false);
  assert.equal(w.document.querySelector('#settingsAssistant').hidden, true);
  const theme = w.document.querySelector('#segTheme [data-v="dark"]'); theme.click();
  assert.equal(theme.getAttribute('aria-pressed'), 'true');
  assert.equal(w.OpenChat.S.settings.theme, 'dark');
  const accent = w.document.querySelector('#accentPicker button:not(.on)');
  accent.click(); assert.equal(w.OpenChat.S.settings.accent, accent.dataset.v);
  assert.equal(accent.getAttribute('aria-pressed'), 'true');
  const surface = w.document.querySelector('#surfacePicker button:not(.on)');
  surface.click(); assert.equal(w.OpenChat.S.settings.surface, surface.dataset.v);
  assert.equal(surface.getAttribute('aria-pressed'), 'true');
  const size = w.document.querySelector('#fsRange'); size.value = '18';
  size.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(w.document.querySelector('#fsVal').textContent, '18px');
  const code = w.document.querySelector('#csRange'); code.value = '15';
  code.dispatchEvent(new w.Event('input', { bubbles: true }));
  for (const [id, key] of [['swWrap', 'wrap'], ['swAnim', 'anim'], ['swSound', 'sounds']]) {
    const control = w.document.querySelector('#' + id);
    assert.equal(control.tagName, 'BUTTON'); assert.equal(control.getAttribute('role'), 'switch');
    assert.ok(w.document.getElementById(control.getAttribute('aria-labelledby')));
    const old = w.OpenChat.S.settings[key]; control.click();
    assert.equal(w.OpenChat.S.settings[key], !old);
    assert.equal(control.getAttribute('aria-checked'), String(!old));
  }
  section('assistant').click();
  const thinking = w.document.querySelector('#swThink');
  assert.equal(thinking.tagName, 'BUTTON');
  const oldThink = w.OpenChat.S.settings.think; thinking.click();
  assert.equal(thinking.getAttribute('aria-checked'), String(!oldThink));
  section('help').click();
  const disclosure = w.document.querySelector('#scHead'); disclosure.click();
  assert.equal(disclosure.getAttribute('aria-expanded'), 'true');
  assert.equal(w.document.querySelector('#shortcutList').hidden, false);
  disclosure.click(); assert.equal(w.document.querySelector('#shortcutList').hidden, true);
  section('data').click(); assert.equal(w.document.querySelector('#settingsData').hidden, false);
  assert.equal(w.document.querySelector('#settingsHelp').hidden, true);
  await w.OpenChat.__test.save();
  const saved = await w.OpenChatClient.loadState();
  assert.equal(saved.settings.theme, 'dark'); assert.equal(saved.settings.textSize, 18);
  assert.equal(saved.settings.codeSize, 15); assert.equal(saved.settings.accent, accent.dataset.v);
  assert.equal(saved.settings.surface, surface.dataset.v);
  const reload = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.S.settings.textSize, 18);
  assert.equal(reload.w.OpenChat.S.settings.surface, surface.dataset.v);
});

test('Settings provider, model, and about controls open existing flows', async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('#manageProviderKeys').click();
  assert.equal(w.document.querySelector('#sheetWrap').hidden, true);
  assert.ok(w.document.querySelector('#providerKeys'));
  w.document.querySelector('#providerKeys [data-close]').click();
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('#btnSheetModel').click();
  assert.match(w.document.querySelector('#sheetTitle').textContent, /model/i);
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="help"]').click();
  w.document.querySelector('#btnAbout').click();
  assert.equal(w.document.querySelector('#sheetTitle').textContent, 'About OpenChat');
});

test('Settings Data Management controls are wired; clearing chats preserves unrelated local data', { timeout: 15000 }, async t => {
  const db = new IDBFactory();
  const ctx = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.confirm = () => true; w.alert = message => { throw new Error(message); };
  w.OpenChat.S.chats = [{ id: 'chat-1', title: 'A saved chat', project: null, msgs: [{ id: 'msg-1', role: 'user', content: 'Keep the task.' }] }];
  w.OpenChat.S.tasks = [{ id: 'task-1', text: 'Keep this reminder', dueAt: 0, done: false }];
  w.OpenChat.S.artifacts = [{ id: 'artifact-1', chatId: 'chat-1', name: 'Chart' }];
  w.OpenChat.S.activeChatId = 'chat-1';
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  for (const id of ['btnExport', 'btnClearChats', 'btnClearFiles', 'btnManageProjects', 'btnClearProjects', 'btnManageTasks', 'btnManageMemory', 'btnRemoveProviderKeys', 'btnClearWebData', 'btnClear']) {
    assert.ok(w.document.querySelector('#' + id), `missing Settings control #${id}`);
  }
  const dataManagement = w.document.querySelector('.data-management');
  assert.ok(dataManagement, 'Data Management has a dedicated layout');
  assert.equal(dataManagement.querySelectorAll('.data-management-group').length, 3);
  assert.ok(dataManagement.querySelector('.data-overview'));
  assert.ok(dataManagement.querySelector('.data-danger-zone'));
  for (const button of dataManagement.querySelectorAll('button')) assert.equal(button.type, 'button');
  w.document.querySelector('#btnClearChats').click();
  await until(() => w.OpenChat.S.chats.length === 0 && w.OpenChat.S.artifacts.length === 0);
  const persisted = await w.OpenChatClient.loadState();
  assert.equal(persisted.chats.length, 0);
  assert.equal(persisted.artifacts.length, 0);
  assert.equal(persisted.tasks[0].text, 'Keep this reminder');
  assert.match(w.document.querySelector('#storedDataSummary').textContent, /0 chats/);
  assert.equal(w.document.querySelector('#dataChatCount').textContent, '0');
  assert.equal(w.document.querySelector('#dataTaskCount').textContent, '1');
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnRemoveProviderKeys').click();
  assert.equal(w.localStorage.getItem('openchat.keys'), null);
  assert.equal(w.OpenChatClient.ready(), false);
  assert.match(w.document.querySelector('#providerKeySummary').textContent, /No keys stored/);
  await pause(100); // let the provider-keys-changed refresh settle before closing JSDOM
});

test('Data Management export is scoped and destructive actions can be cancelled', { timeout: 15000 }, async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.OpenChat.S.chats = [{ id: 'chat-1', title: 'Conversation', project: null, msgs: [{ id: 'm1', role: 'user', content: 'Export this message' }] }];
  w.OpenChat.S.projects = [{ id: 'project-1', name: 'Study', instructions: 'Keep these instructions', files: [{ id: 'file-1', name: 'reference.txt', size: 10 }] }];
  w.OpenChat.S.tasks = [{ id: 'task-1', text: 'Private task', dueAt: 0, done: false }];
  let blob, filename;
  w.URL.createObjectURL = value => { blob = value; return 'blob:test'; };
  w.HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  assert.equal(w.document.querySelector('#dataChatCount').textContent, '1');
  assert.equal(w.document.querySelector('#dataProjectCount').textContent, '1');
  assert.match(w.document.querySelector('.data-management').textContent, /not include uploaded files, keys, tasks, memory or a restorable backup/i);
  w.document.querySelector('#btnExport').click();
  const content = await blob.text();
  assert.equal(filename, 'openchat-export.md');
  assert.match(content, /Export this message/);
  assert.match(content, /Keep these instructions/);
  assert.match(content, /reference.txt/);
  assert.doesNotMatch(content, /Private task/);
  assert.equal(content.includes(goodKeys.openrouter), false);
  let confirmations = 0;
  w.confirm = () => { confirmations++; return false; };
  for (const id of ['btnClearChats', 'btnClearFiles', 'btnClearProjects', 'btnRemoveProviderKeys', 'btnClearWebData', 'btnClear']) w.document.querySelector('#' + id).click();
  await pause(20);
  assert.equal(confirmations, 6);
  assert.equal(w.OpenChat.S.chats.length, 1);
  assert.equal(w.OpenChat.S.projects.length, 1);
  assert.equal(w.OpenChat.S.tasks.length, 1);
  assert.equal(w.OpenChatClient.ready(), true);
});

test('Data Management review actions open their existing workspace views', async t => {
  const ctx = await boot({ app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnManageTasks').click();
  assert.equal(w.document.querySelector('#sheetTitle').textContent, 'Tasks');
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnManageMemory').click();
  assert.match(w.document.querySelector('#sheetTitle').textContent, /Memory/);
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnManageProjects').click();
  assert.equal(w.OpenChat.S.section, 'projects');
  assert.equal(w.document.querySelector('#sheetWrap').hidden, true);
});

test('Data Management clears projects without deleting their chats and reports search service failure', { timeout: 15000 }, async t => {
  const api = fakeApi();
  const original = api.fetch;
  api.fetch = async (url, options) => String(url) === '/api/websearch/state' && options?.method === 'DELETE'
    ? new Response('', { status: 503 }) : original(url, options);
  const ctx = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.confirm = () => true; w.alert = message => { throw new Error(message); };
  w.OpenChat.S.chats = [{ id: 'chat-1', title: 'Project chat', project: 'project-1', projectNote: 'context', msgs: [] }];
  w.OpenChat.S.projects = [{ id: 'project-1', name: 'Project', instructions: 'Notes', files: [] }];
  w.OpenChat.S.webSearches = 7;
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnClearProjects').click();
  await until(() => w.OpenChat.S.projects.length === 0);
  assert.equal(w.OpenChat.S.chats[0].project, null);
  assert.equal(w.OpenChat.S.chats[0].projectNote, '');
  assert.equal(w.document.querySelector('#dataProjectCount').textContent, '0');
  w.document.querySelector('#btnClearWebData').click();
  await until(() => w.document.body.textContent.includes('Could not reach the local OpenChat search service'));
  assert.equal(w.OpenChat.S.webSearches, 7);
  assert.match(w.document.querySelector('#webDataSummary').textContent, /7 searches/);
});

test('Data Management removes all uploaded-file copies and indexes while preserving chat text and projects', { timeout: 15000 }, async t => {
  const db = new IDBFactory();
  const ctx = await boot({ db, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => ctx.dom.window.close());
  const { w } = ctx;
  w.confirm = () => true; w.alert = message => { throw new Error(message); };
  const openDb = (name, version, upgrade) => new Promise((resolve, reject) => {
    const request = w.indexedDB.open(name, version);
    request.onupgradeneeded = () => upgrade?.(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const write = (database, stores, records) => new Promise((resolve, reject) => {
    const tx = database.transaction(stores, 'readwrite');
    for (const [name, record] of records) tx.objectStore(name).put(record);
    tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error);
  });
  const readAll = (database, store) => new Promise((resolve, reject) => {
    const request = database.transaction(store).objectStore(store).getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const attachmentDb = await openDb('openchat-attachment-files', 1, database => database.createObjectStore('messages', { keyPath: 'id' }));
  await write(attachmentDb, ['messages'], [['messages', { id: 'msg-1', files: [{ fileId: 'chat-file-1', name: 'Chat.txt', type: 'text/plain', size: 4, file: new w.Blob(['chat']) }] }]]);
  const projectDb = await openDb('openchat-project-files', 1, database => database.createObjectStore('files', { keyPath: 'id' }));
  await write(projectDb, ['files'], [['files', { id: 'project-1:project-file-1', name: 'Project.txt', file: new w.Blob(['project']) }]]);
  const ragDb = await openDb('openchat-rag', 2);
  await write(ragDb, ['files', 'chunks'], [
    ['files', { id: 'chat-file-1', name: 'Chat.txt', text: 'chat extracted text' }],
    ['chunks', { id: 'chat-file-1:0', fileId: 'chat-file-1', text: 'chat indexed text' }],
  ]);
  w.OpenChat.S.chats = [{ id: 'chat-1', title: 'Keep the conversation', project: 'project-1', msgs: [{
    id: 'msg-1', role: 'user', content: 'Keep this text.', attachments: [{ name: 'Chat.txt', size: 4 }],
    files: [{ fileId: 'chat-file-1', name: 'Chat.txt', text: 'chat extracted text' }], images: ['data:image/png;base64,AA=='], ragInfo: 'retrieved evidence',
  }] }];
  w.OpenChat.S.projects = [{ id: 'project-1', name: 'Keep this project', instructions: 'Keep these instructions', files: [{ id: 'project-file-1', name: 'Project.txt', text: 'project extracted text' }] }];
  w.OpenChat.S.tasks = [{ id: 'task-1', text: 'Keep this task', dueAt: 0, done: false }];
  w.OpenChat.S.activeChatId = 'chat-1';
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('[data-settings-section="data"]').click();
  w.document.querySelector('#btnClearFiles').click();
  await until(() => w.OpenChat.S.projects[0].files.length === 0 && !w.OpenChat.S.chats[0].msgs[0].files);
  assert.equal(w.OpenChat.S.chats[0].msgs[0].content, 'Keep this text.');
  assert.equal(w.OpenChat.S.chats[0].msgs[0].attachments, undefined);
  assert.equal(w.OpenChat.S.chats[0].msgs[0].images, undefined);
  assert.equal(w.OpenChat.S.chats[0].msgs[0].ragInfo, undefined);
  assert.equal(w.OpenChat.S.projects[0].instructions, 'Keep these instructions');
  assert.equal(w.OpenChat.S.tasks[0].text, 'Keep this task');
  assert.equal((await readAll(attachmentDb, 'messages')).length, 0);
  assert.equal((await readAll(projectDb, 'files')).length, 0);
  assert.equal((await readAll(ragDb, 'files')).length, 0);
  assert.equal((await readAll(ragDb, 'chunks')).length, 0);
  assert.match(w.document.querySelector('#storedDataSummary').textContent, /0 uploaded files/);
  await pause(100);
  const persisted = await w.OpenChatClient.loadState();
  assert.equal(persisted.chats[0].msgs[0].content, 'Keep this text.');
  assert.equal(persisted.chats[0].msgs[0].attachments, undefined);
  assert.equal(persisted.projects[0].files.length, 0);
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
  assert.match(fallback.messages[0].content, /optional native `web_search` schema/);
  assert.match(fallback.messages[0].content, /Web search is off for this turn/);
  assert.doesNotMatch(fallback.messages[0].content, /WEB SEARCH \(browser-direct runtime\)/);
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

test('sidebar archive exposes project chats, options and return navigation without changing membership', async t => {
  const db = new IDBFactory();
  const ctx = await boot({ db, app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document, S = w.OpenChat.S;
  S.projects = [{ id: 'project-1', name: 'Research', files: [], instructions: '' }];
  S.chats = [
    { id: 'active', title: 'Active chat', msgs: [], updated: 3, project: null },
    { id: 'archived', title: 'Archived chat', msgs: [], updated: 2, project: null, archived: true },
    { id: 'project-chat', title: 'Project history', msgs: [], updated: 1, project: 'project-1', archived: true },
  ];
  w.OpenChat.__test.renderAll();
  assert.deepEqual(Array.from(d.querySelectorAll('.chat-row'), x => x.dataset.chatId), ['active']);
  const option = d.querySelector('.chat-row__options');
  assert.equal(option.tagName, 'BUTTON'); option.click();
  assert.equal(option.getAttribute('aria-expanded'), 'true');
  d.querySelector('#chatMenu').dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(d.activeElement, option);
  d.querySelector('#btnArchive').click();
  assert.equal(d.querySelector('#btnArchive').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(Array.from(d.querySelectorAll('.chat-row'), x => x.dataset.chatId), ['archived', 'project-chat']);
  assert.match(d.querySelector('[data-chat-id="project-chat"]').textContent, /Research/);
  const search = d.querySelector('#searchInput'); search.value = 'project'; search.dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.deepEqual(Array.from(d.querySelectorAll('.chat-row'), x => x.dataset.chatId), ['project-chat']);
  d.querySelector('[data-chat-id="project-chat"] .chat-row__options').click();
  d.querySelector('[data-cm-act="archive"]').click();
  assert.equal(S.chats.find(c => c.id === 'project-chat').project, 'project-1');
  assert.equal(S.chats.find(c => c.id === 'project-chat').archived, false);
  d.querySelector('#archiveReturn').click();
  assert.equal(d.querySelector('#btnArchive').getAttribute('aria-pressed'), 'false');
  assert.equal(d.querySelector('[data-section="chats"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(Array.from(d.querySelectorAll('.chat-row'), x => x.dataset.chatId), ['active']);
  d.querySelector('#btnArchive').click(); d.querySelector('[data-section="projects"]').click();
  assert.equal(d.querySelector('#btnArchive').getAttribute('aria-pressed'), 'false');
  assert.equal(search.disabled, true);
  d.querySelector('[data-section="chats"]').click();
  assert.equal(search.disabled, false); assert.equal(S.listFilter, 'active');
  await w.OpenChat.__test.save();
  const stored = await w.OpenChatClient.loadState();
  assert.equal(stored.chats.find(c => c.id === 'project-chat').project, 'project-1');
  assert.equal(stored.chats.find(c => c.id === 'project-chat').archived, false);
});

test('memory controls preserve entries, protect sensitive edits and confirm deletion across reload', async t => {
  const ctx = await boot({ app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: 'I prefer metric units' }, { op: 'append', path: 'goals', text: 'My goal is to learn piano' }], { source: 'manual' });
  d.querySelector('#btnMemory').click();
  assert.match(d.querySelector('#sheetBody').textContent, /may be sent to your provider/);
  assert.equal(d.querySelector('#mAuto').tagName, 'BUTTON');
  d.querySelector('#mAuto').click(); assert.equal(d.querySelector('#mAuto').getAttribute('aria-checked'), 'false');
  d.querySelector('#mReflect').click(); assert.match(d.querySelector('#mReflectStatus').textContent, /Turn on/);
  d.querySelector('#mFiles [data-f="prefs"]').click();
  assert.match(d.querySelector('#mFileTotal').textContent, /^1 item$/);
  w.prompt = () => 'My email is person@example.com';
  d.querySelector('.mem-row [data-a="edit"]').click();
  assert.equal(w.OpenChat.MEM.files.prefs.entries[0].text, 'I prefer metric units');
  w.confirm = () => false; d.querySelector('.mem-row [data-a="del"]').click();
  assert.equal(w.OpenChat.MEM.files.prefs.entries.length, 1);
  d.querySelector('#mfBack').click();
  const search = d.querySelector('#mSearch'); search.value = 'metric'; search.dispatchEvent(new w.Event('input', { bubbles: true }));
  d.querySelector('#mResults [data-a="del"]').click(); assert.equal(w.OpenChat.MEM.files.prefs.entries.length, 1);
  w.confirm = () => true; d.querySelector('#mResults [data-a="del"]').click();
  assert.equal(w.OpenChat.MEM.files.prefs.entries.length, 0);
  assert.equal(w.OpenChat.MEM.files.goals.entries.length, 1);
  const storage = { 'openchat.memory.v1': w.localStorage.getItem('openchat.memory.v1') };
  const reload = await boot({ storage, app: true }); t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.MEM.auto, false);
  assert.equal(reload.w.OpenChat.MEM.files.prefs.entries.length, 0);
  assert.equal(reload.w.OpenChat.MEM.files.goals.entries[0].text, 'My goal is to learn piano');
});

test('manual memory generation uses the current chat through the browser provider and reports the outcome', async t => {
  const api = fakeApi(), original = api.fetch;
  api.fetch = async (url, options = {}) => {
    if (String(url).endsWith('/chat/completions')) {
      api.seen.push({ url: String(url), options });
      return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: JSON.stringify({ memories: [{ file: '/memories/preferences.md', text: 'I prefer concise answers' }] }) }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
    }
    return original(url, options);
  };
  const ctx = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  w.OpenChat.S.chats = [{ id: 'reflect', title: 'Reflect', msgs: [{ role: 'user', content: 'Hello, please remember something.' }], updated: Date.now() }];
  w.OpenChat.S.activeChatId = 'reflect';
  w.OpenChat.__test.renderAll(); d.querySelector('#btnMemory').click(); d.querySelector('#mReflect').click();
  await until(() => d.querySelector('#mReflectStatus').textContent === 'Memory updated.');
  assert.equal(w.OpenChat.MEM.files.prefs.entries[0].text, 'I prefer concise answers');
  assert.ok(api.seen.some(r => r.url.endsWith('/chat/completions') && JSON.parse(r.options.body).messages.some(m => String(m.content).includes('Hello, please remember'))));
});

test('memory generation respects per-chat and incognito privacy and does not contact a provider', async t => {
  const api = fakeApi();
  const ctx = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  const chat = { id: 'private', title: 'Private', msgs: [{ role: 'user', content: 'I prefer a quiet workspace' }], updated: 1, memory: 'off' };
  w.OpenChat.S.chats = [chat]; w.OpenChat.S.activeChatId = chat.id; w.OpenChat.__test.renderAll();
  d.querySelector('#btnMemory').click(); d.querySelector('#mReflect').click();
  assert.match(d.querySelector('#mReflectStatus').textContent, /unavailable/);
  chat.memory = 'on'; chat.incognito = true; d.querySelector('#mReflect').click();
  assert.match(d.querySelector('#mReflectStatus').textContent, /incognito/);
  assert.equal(api.seen.some(r => r.url.endsWith('/chat/completions')), false);
  assert.equal(w.OpenChat.memEntries().length, 0);
});

test('a memory change during generation prevents a stale response from adding entries', async t => {
  const api = fakeApi(), original = api.fetch;
  let release, requested = false;
  const gate = new Promise(resolve => { release = resolve; });
  api.fetch = async (url, options = {}) => {
    if (!String(url).endsWith('/chat/completions')) return original(url, options);
    requested = true; await gate;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: '{"memories":[{"file":"/memories/preferences.md","text":"I prefer coffee"}]}' } }] })}\n\ndata: [DONE]\n\n`);
  };
  const ctx = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  w.OpenChat.S.chats = [{ id: 'race', title: 'Race', msgs: [{ role: 'user', content: 'Hello there' }], updated: 1 }];
  w.OpenChat.S.activeChatId = 'race'; w.OpenChat.__test.renderAll();
  d.querySelector('#btnMemory').click(); d.querySelector('#mReflect').click();
  await until(() => requested);
  d.querySelector('#mAuto').click(); release();
  await until(() => !d.querySelector('#mReflect').disabled);
  assert.match(d.querySelector('#mReflectStatus').textContent, /Nothing was added/);
  assert.equal(w.OpenChat.memEntries().length, 0);
});

test('memory generation reports provider failures without altering saved memory', async t => {
  const api = fakeApi(), original = api.fetch;
  api.fetch = async (url, options = {}) => String(url).endsWith('/chat/completions') ? Response.json({ error: 'unavailable' }, { status: 503 }) : original(url, options);
  const ctx = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, app: true }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  w.OpenChat.S.chats = [{ id: 'fail', title: 'Fail', msgs: [{ role: 'user', content: 'Hello' }], updated: 1 }];
  w.OpenChat.S.activeChatId = 'fail'; w.OpenChat.__test.renderAll();
  w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: 'I prefer tea' }], { source: 'manual' });
  d.querySelector('#btnMemory').click();
  assert.equal(d.activeElement, d.querySelector('#mAuto'));
  d.querySelector('#mReflect').click();
  await until(() => d.querySelector('#mReflectStatus').textContent.includes('Could not generate'));
  assert.equal(w.OpenChat.MEM.files.prefs.entries[0].text, 'I prefer tea');
});
