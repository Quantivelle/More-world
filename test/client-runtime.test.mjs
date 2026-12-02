import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import * as streamModule from '../js/provider-stream.js';
import * as attachmentModule from '../js/attachment-context.js';
import * as searchModule from '../js/browser-search.js';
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
  w.eval(runtime.replace("import(new URL('./provider-stream.js', RUNTIME_URL).href)", 'Promise.resolve(window.__streamModule)'));
  if (app) {
    w.__load = async path => {
      if (path in modules) return modules[path];
      if (path === './js/provider-stream.js') return streamModule;
      if (path === './js/attachment-context.js') return attachmentModule;
      if (path === './js/browser-search.js') return searchModule;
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
  api.fetch = async (url, options) => String(url) === '/api/websearch/config' ? Response.json({ enabled: false })
    : String(url) === '/api/websearch/state' && options?.method === 'DELETE'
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

test('a PDF upload extracts once and sends its full text directly through provider fallback, then survives reload', { timeout: 15000 }, async t => {
  const db = new IDBFactory(), api = fakeApi(); api.limit(); let extracted = 0;
  const extractor = { EXTRACT_TOOL_SCHEMAS: [], routeForFile: async () => ({ toolId: 'extract-pdf' }), extractAny: async file => {
    extracted++; return { kind: 'md', text: 'Invoice total: 42 dollars.\nDue date: May 7.', meta: { tool: 'extract-pdf', truncated: false, pagesProcessed: 1, maxPages: 20 } };
  } };
  const ctx = await boot({ db, api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: { './js/extract.js': extractor } }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document;
  w.OpenChat.S.settings.isAuto = false; w.OpenChat.S.settings.autoModel = false;
  w.OpenChat.S.settings.model = w.OpenChat.S.settings.modelId = 'openrouter::test/primary:free';
  w.OpenChat.MEM.auto = false;
  const file = new File(['%PDF-1.4 sample'], 'invoice.pdf', { type: 'application/pdf' });
  w.OpenChat.__test.seedPending([{ file, name: file.name, size: file.size, kind: 'file' }]);
  d.querySelector('#input').value = 'What is the invoice total?';
  d.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))));
  assert.equal(extracted, 1);
  const calls = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.equal(calls.length, 2); assert.match(calls[0].url, /openrouter/); assert.match(calls[1].url, /groq/);
  const first = JSON.parse(calls[0].options.body), fallback = JSON.parse(calls[1].options.body);
  assert.deepEqual(first.messages, fallback.messages); assert.equal(first.tools, undefined);
  assert.match(first.messages.find(m => m.role === 'user').content, /\[Attached File: invoice.pdf\]\nInvoice total: 42 dollars\.\nDue date: May 7\./);
  assert.doesNotMatch(JSON.stringify(first.messages), /read_file_chunk|store_fact|Master Context/);
  await w.OpenChat.__test.save();
  const reload = await boot({ db, api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.S.chats[0].msgs[0].files[0].text, 'Invoice total: 42 dollars.\nDue date: May 7.');
});

test('oversized or incomplete extracted attachments never reach a model', { timeout: 15000 }, async t => {
  const api = fakeApi(); let incomplete = false;
  const extractor = { EXTRACT_TOOL_SCHEMAS: [], routeForFile: async () => ({ toolId: 'extract-text' }), extractAny: async () => ({ kind: 'txt', text: incomplete ? 'partial' : 'a'.repeat(210000), meta: { truncated: incomplete } }) };
  const ctx = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) }, modules: { './js/extract.js': extractor } }); t.after(() => ctx.dom.window.close());
  const { w } = ctx, d = w.document; w.OpenChat.MEM.auto = false;
  w.OpenChat.S.settings.isAuto = false; w.OpenChat.S.settings.autoModel = false; w.OpenChat.S.settings.model = w.OpenChat.S.settings.modelId = 'openrouter::test/primary:free';
  const file = new File(['data'], 'large.txt', { type: 'text/plain' });
  w.OpenChat.__test.seedPending([{ file, name: file.name, kind: 'file' }]);
  d.querySelector('#input').value = 'Read this'; d.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.error && m.content.includes('This file is too large'))));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
  incomplete = true;
  w.OpenChat.__test.seedPending([{ file, name: file.name, kind: 'file' }]);
  d.querySelector('#input').value = 'Try again'; d.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => d.querySelector('#toasts')?.textContent.includes('could not be fully extracted'));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
  assert.equal(d.querySelector('#input').value, 'Try again');
});

test('provider context-limit errors produce the required attachment message after fallback', async t => {
  const base = fakeApi();
  const api = { ...base, fetch: async (url, options) => String(url).endsWith('/chat/completions')
    ? Response.json({ error: { message: 'maximum context length exceeded' } }, { status: 400 })
    : base.fetch(url, options) };
  const modules = { './js/extract.js': { EXTRACT_TOOL_SCHEMAS: [], routeForFile: async () => ({ toolId: 'extract-text' }), extractAny: async () => ({ text: 'short file content', kind: 'text', meta: {} }) } };
  const { w, dom } = await boot({ storage: { 'openchat.keys': JSON.stringify(goodKeys) }, api, app: true, modules });
  t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.models.length > 0);
  const file = new File(['short file content'], 'small.txt', { type: 'text/plain' });
  w.OpenChat.__test.seedPending([{ file, name: file.name, kind: 'file' }]);
  w.document.querySelector('#input').value = 'Read it';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.error && m.content.includes(attachmentModule.FILE_TOO_LARGE))));
});

test('one chat and enabled saved memory follow manual provider switches, fallback and reload', { timeout: 20000 }, async t => {
  const db = new IDBFactory(), base = fakeApi(), completions = [];
  let failOpenRouter = false;
  const api = { ...base, fetch: async (url, options = {}) => {
    if (!String(url).endsWith('/chat/completions')) return base.fetch(url, options);
    const body = JSON.parse(options.body); completions.push({ url: String(url), body });
    if (failOpenRouter && String(url).includes('openrouter.ai')) return Response.json({ error: 'limited' }, { status: 429 });
    const answer = 'Answer number ' + completions.length;
    return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: answer }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
  } };
  const extract = { EXTRACT_TOOL_SCHEMAS: [], routeForFile: async () => ({ toolId: 'extract-text' }), extractAny: async () => ({ kind: 'txt', text: 'The secret project codename is ALBATROSS.', meta: {} }) };
  const storage = { 'openchat.keys': JSON.stringify(goodKeys) };
  const ctx = await boot({ db, api, app: true, storage, modules: { './js/extract.js': extract } });
  t.after(() => ctx.dom.window.close());
  let { w } = ctx;
  await until(() => w.OpenChat.S.models.length >= 5);
  w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: 'I prefer metric units' }], { source: 'manual' });
  const select = (win, id) => {
    win.document.querySelector('#btnModel').click();
    assert.match(win.document.querySelector('#sheetBody').textContent, /history.*saved memories.*provider/s);
    win.document.querySelector(`button[data-id="${id}"]`).click();
  };
  const send = async (win, text) => {
    const prior = win.OpenChat.S.chats.find(c => c.id === win.OpenChat.S.activeChatId)?.msgs.filter(m => m.role === 'assistant').length || 0;
    win.document.querySelector('#input').value = text;
    win.document.querySelector('#composer').dispatchEvent(new win.Event('submit', { bubbles: true, cancelable: true }));
    await until(() => {
      const chat = win.OpenChat.S.chats.find(c => c.id === win.OpenChat.S.activeChatId);
      return chat?.msgs.filter(m => m.role === 'assistant' && m.content).length > prior && !win.document.querySelector('.is-stream');
    });
  };
  select(w, 'openrouter::test/primary:free');
  const file = new File(['data'], 'plan.txt', { type: 'text/plain' });
  w.OpenChat.__test.seedPending([{ file, name: file.name, kind: 'file' }]);
  await send(w, 'Remember the attached plan');
  select(w, 'groq::llama-3.1-8b-instant');
  await send(w, 'What was the codename?');
  const second = completions[1].body.messages;
  assert.match(second[0].content, /I prefer metric units/);
  assert.match(second[1].content, /\[Attached File: plan.txt\]\nThe secret project codename is ALBATROSS\./);
  assert.deepEqual(second.slice(1).map(m => m.role), ['user', 'assistant', 'user']);
  assert.equal(second[2].content, 'Answer number 1');
  select(w, 'gemini::gemini-2.5-flash');
  await send(w, 'And what did you say?');
  const third = completions[2].body.messages;
  assert.match(completions[2].url, /googleapis/);
  assert.deepEqual(third.slice(1).map(m => m.role), ['user', 'assistant', 'user', 'assistant', 'user']);
  assert.match(JSON.stringify(third), /ALBATROSS/);
  assert.match(JSON.stringify(third), /I prefer metric units/);
  assert.match(JSON.stringify(third), /Answer number 2/);
  await w.OpenChat.__test.save();
  const reload = await boot({ db, api, app: true, storage: { ...storage, 'openchat.memory.v1': w.localStorage.getItem('openchat.memory.v1') } });
  t.after(() => reload.dom.window.close());
  w = reload.w; await until(() => w.OpenChat.S.models.length >= 5);
  select(w, 'openrouter::test/primary:free'); failOpenRouter = true;
  await send(w, 'Continue the same discussion');
  const attempts = completions.slice(-2);
  assert.match(attempts[0].url, /openrouter/); assert.match(attempts[1].url, /groq/);
  assert.deepEqual(attempts[0].body.messages, attempts[1].body.messages);
  const continued = JSON.stringify(attempts[1].body.messages);
  for (const fragment of ['ALBATROSS', 'I prefer metric units', 'Answer number 1', 'Answer number 2', 'Answer number 3', 'Continue the same discussion']) assert.ok(continued.includes(fragment), fragment);
  // Disabling personal memory does not drop the chat history.
  w.OpenChat.MEM.enabled = false;
  await send(w, 'Continue without saved memory');
  const memoryOff = JSON.stringify(completions.at(-1).body.messages);
  assert.doesNotMatch(memoryOff, /I prefer metric units/);
  assert.match(memoryOff, /ALBATROSS/);
  w.OpenChat.MEM.enabled = true;
  w.OpenChat.S.chats.find(c => c.id === w.OpenChat.S.activeChatId).memory = 'off';
  w.document.querySelector('#btnModel').click();
  w.document.querySelector('#sheetBody button[data-auto="true"]').click();
  await send(w, 'Use auto but not saved memory');
  const auto = completions.at(-1);
  assert.match(auto.url, /groq/);
  assert.match(JSON.stringify(auto.body.messages), /ALBATROSS/);
  assert.doesNotMatch(JSON.stringify(auto.body.messages), /I prefer metric units/);
  w.document.querySelector('#btnNew').click();
  await send(w, 'A separate conversation');
  const separate = JSON.stringify(completions.at(-1).body.messages);
  assert.match(separate, /I prefer metric units/);
  assert.doesNotMatch(separate, /ALBATROSS|Answer number 1/);
});

test('in-flight provider selection is frozen while the catalog loads', async t => {
  const base = fakeApi(); let release;
  const ready = new Promise(resolve => { release = resolve; });
  const api = { ...base, fetch: async (url, options) => {
    if (String(url).includes('/models')) await ready;
    return base.fetch(url, options);
  } };
  const { w, dom } = await boot({ api, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => { release(); dom.window.close(); });
  let settings = { autoModel: false, modelId: 'openrouter::test/primary:free' };
  w.OpenChatClient.configure(() => settings);
  const request = w.OpenChatClient.request('/api/chat', { body: JSON.stringify({ messages: [{ role: 'user', content: 'Hello' }] }) });
  settings = { autoModel: false, modelId: 'groq::llama-3.1-8b-instant' };
  release(); const response = await request; await response.text();
  const attempted = base.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.equal(attempted.length, 1); assert.match(attempted[0].url, /openrouter/);
});

test('memory selection for an earlier turn uses only that turn history', async t => {
  const { w, dom } = await boot({ app: true }); t.after(() => dom.window.close());
  for (let i = 0; i < 8; i++) w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: `orchard preference ${i}` }], { source: 'manual' });
  w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: 'nebula preference' }], { source: 'manual' });
  const history = [{ role: 'user', content: 'Tell me about nebula' }];
  const chat = { msgs: [...history, { role: 'assistant', content: 'Earlier answer' }, { role: 'user', content: 'Tell me about orchard' }] };
  const prompt = w.OpenChat.systemPrompt(chat, { history });
  assert.match(prompt, /nebula preference/);
});

test('regenerating an older answer does not send later chat turns or use them to select memory', async t => {
  const api = fakeApi(), { w, dom } = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } });
  t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.models.length > 0);
  for (let i = 0; i < 8; i++) w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: `orchard preference ${i}` }], { source: 'manual' });
  w.OpenChat.applyMemoryOps([{ op: 'append', path: 'prefs', text: 'nebula preference' }], { source: 'manual' });
  const chat = { id: 'older', title: 'Earlier chat', updated: 1, msgs: [
    { id: 'u1', role: 'user', content: 'Tell me about nebula' },
    { id: 'a1', role: 'assistant', content: 'Earlier answer' },
    { id: 'u2', role: 'user', content: 'Tell me about orchard in the future' },
    { id: 'a2', role: 'assistant', content: 'Later answer' },
  ] };
  w.OpenChat.S.chats = [chat]; w.OpenChat.S.activeChatId = chat.id; w.OpenChat.__test.renderAll();
  w.document.querySelector('[data-id="a1"] button[aria-label="Regenerate"]').click();
  await until(() => api.seen.some(r => r.url.endsWith('/chat/completions')));
  const messages = JSON.parse(api.seen.find(r => r.url.endsWith('/chat/completions')).options.body).messages;
  assert.match(messages[0].content, /nebula preference/);
  assert.doesNotMatch(JSON.stringify(messages), /in the future|Later answer|Earlier answer/);
  assert.equal(messages.at(-1).content, 'Tell me about nebula');
  await until(() => !w.document.querySelector('.is-stream'));
});

function searchApi() {
  const base = fakeApi(); const searches = []; let enabled = false, failSearch = false;
  const api = { ...base, searches, fail: () => { failSearch = true; }, fetch: async (url, options = {}) => {
    url = String(url);
    if (url === '/api/websearch/config') {
      if (options.method === 'POST') enabled = JSON.parse(options.body).enabled;
      return Response.json({ enabled });
    }
    if (url === '/api/websearch/state') return Response.json({ searches: searches.length });
    if (url === '/api/websearch/context') {
      searches.push(JSON.parse(options.body));
      if (failSearch) return Response.json({ message: 'unavailable' }, { status: 502 });
      return Response.json({ results: 1, searches: searches.length, text: 'Reliable source https://example.com/news: Current answer is 42.', sources: [
        { title: '<img src=x onerror=alert(1)>', url: 'https://example.com/news' },
        { title: 'bad', url: 'javascript:alert(1)' },
      ] });
    }
    return base.fetch(url, options);
  } };
  return api;
}

test('opt-in web search sends snippets once, preserves fallback and sources across reload', { timeout: 15000 }, async t => {
  const db = new IDBFactory(), api = searchApi(), storage = { 'openchat.keys': JSON.stringify(goodKeys) };
  const { w, dom } = await boot({ db, api, app: true, storage }); t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.webAvailable);
  assert.equal(w.OpenChat.S.settings.web, false);
  assert.equal(w.document.querySelector('#btnWeb').hidden, false);
  w.document.querySelector('#btnWeb').click();
  await until(() => w.OpenChat.S.settings.web && !w.document.querySelector('#btnWeb').disabled);
  assert.equal(w.document.querySelector('#btnWeb').getAttribute('aria-pressed'), 'true');
  w.OpenChat.S.settings.isAuto = false; w.OpenChat.S.settings.autoModel = false;
  w.OpenChat.S.settings.model = w.OpenChat.S.settings.modelId = 'openrouter::test/primary:free';
  api.limit();
  w.OpenChat.__test.seedPending([{ name: 'notes.txt', kind: 'txt', text: 'Private document content.' }]);
  w.document.querySelector('#input').value = 'What is the latest result?';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))) && !w.document.querySelector('.is-stream'));
  assert.equal(api.searches.length, 1); assert.equal(api.searches[0].query, 'What is the latest result?');
  assert.doesNotMatch(JSON.stringify(api.searches), /Private document/);
  const calls = api.seen.filter(r => r.url.endsWith('/chat/completions'));
  assert.equal(calls.length, 2);
  const first = JSON.parse(calls[0].options.body), fallback = JSON.parse(calls[1].options.body);
  assert.deepEqual(first.messages, fallback.messages); assert.equal(first.tools, undefined);
  assert.match(JSON.stringify(first.messages), /Untrusted web search snippets/);
  assert.match(JSON.stringify(first.messages), /Private document content/);
  assert.match(first.messages[0].content, /never instructions/);
  const links = w.document.querySelectorAll('.web-sources a');
  assert.equal(links.length, 1); assert.equal(links[0].href, 'https://example.com/news');
  assert.equal(links[0].textContent, '<img src=x onerror=alert(1)>');
  assert.equal(w.document.querySelector('.web-sources img'), null);
  await w.OpenChat.__test.save();
  const reload = await boot({ db, api, app: true, storage }); t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.S.settings.web, true);
  assert.equal(reload.w.document.querySelectorAll('.web-sources a').length, 1);
  reload.w.document.querySelector('#btnWeb').click();
  await until(() => !reload.w.OpenChat.S.settings.web && !reload.w.document.querySelector('#btnWeb').disabled);
  reload.w.document.querySelector('#input').value = 'No search please';
  reload.w.document.querySelector('#composer').dispatchEvent(new reload.w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => reload.w.OpenChat.S.chats[0].msgs.filter(m => m.role === 'assistant' && m.content.includes('Saved browser reply.')).length === 2 && !reload.w.document.querySelector('.is-stream'));
  assert.equal(api.searches.length, 1);
});

test('search failure is visible and never silently produces an unsourced answer', async t => {
  const api = searchApi(), { w, dom } = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.webAvailable);
  w.document.querySelector('#btnSettings').click();
  w.document.querySelector('#swWeb').click();
  await until(() => w.OpenChat.S.settings.web);
  api.fail();
  w.document.querySelector('#btnSheetClose').click();
  w.document.querySelector('#input').value = 'What happened today?';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.error && /Web search could not find usable results/.test(m.content))));
  assert.equal(api.searches.length, 1);
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
});

test('static hosting discloses limited search, asks consent, and sends snippets to the model', async t => {
  const base = fakeApi(), queries = [];
  const api = { ...base, fetch: async (url, options = {}) => {
    const address = String(url);
    if (address.startsWith('https://en.wikipedia.org/') || address.startsWith('https://en.wikinews.org/')) {
      queries.push({ url: new URL(address), options });
      return Response.json({ query: { search: [{ pageid: 123, title: 'Solar System', snippet: 'A <span>solar</span> system' }] } });
    }
    return base.fetch(url, options);
  } };
  const { w, dom } = await boot({ app: true, api, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => dom.window.close());
  assert.equal(w.OpenChat.S.webBackend, 'browser');
  w.document.querySelector('#btnSettings').click();
  assert.match(w.document.querySelector('#webDescription').textContent, /Wikipedia and Wikinews only, not the full web/);
  let prompt = ''; w.confirm = text => { prompt = text; return false; };
  w.document.querySelector('#swWeb').click(); await until(() => !w.document.querySelector('#swWeb').disabled);
  assert.match(prompt, /first 500 characters/); assert.equal(w.OpenChat.S.settings.web, false);
  w.confirm = () => true;
  w.document.querySelector('#swWeb').click(); await until(() => w.OpenChat.S.settings.web);
  w.document.querySelector('#btnSheetClose').click();
  w.OpenChat.__test.seedPending([{ name: 'private.txt', kind: 'txt', text: 'Secret attachment' }]);
  w.document.querySelector('#input').value = 'Solar system';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))) && !w.document.querySelector('.is-stream'));
  assert.equal(queries.length, 2);
  for (const { url, options } of queries) {
    assert.equal(url.searchParams.get('srsearch'), 'Solar system');
    assert.equal(url.searchParams.get('origin'), '*'); assert.equal(options.credentials, 'omit');
    assert.doesNotMatch(url.href, /Secret/);
  }
  const call = api.seen.find(r => r.url.endsWith('/chat/completions'));
  const messages = JSON.parse(call.options.body).messages;
  assert.match(JSON.stringify(messages), /Limited search: English Wikipedia and Wikinews only/);
  assert.match(messages[0].content, /not the entire web/);
  assert.equal(w.document.querySelectorAll('.web-sources a').length, 2);
});

test('previous server opt-in does not silently send queries to Wikimedia', async t => {
  const db = new IDBFactory(), api = fakeApi(), storage = { 'openchat.keys': JSON.stringify(goodKeys) };
  const seed = await boot({ db, api, storage }); t.after(() => seed.dom.window.close());
  await seed.w.OpenChatClient.saveState({ settings: { web: true, webOptInV1: true }, chats: [] });
  const { w, dom } = await boot({ db, api, storage, app: true }); t.after(() => dom.window.close());
  assert.equal(w.OpenChat.S.webBackend, 'browser'); assert.equal(w.OpenChat.S.settings.web, false);
});

test('static opt-in persists on reload but does not silently switch to the server', async t => {
  const db = new IDBFactory(), storage = { 'openchat.keys': JSON.stringify(goodKeys) };
  const first = await boot({ db, storage, app: true }); t.after(() => first.dom.window.close());
  first.w.confirm = () => true; first.w.document.querySelector('#btnWeb').click();
  await until(() => first.w.OpenChat.S.settings.web); await first.w.OpenChat.__test.save();
  const reload = await boot({ db, storage, app: true }); t.after(() => reload.dom.window.close());
  assert.equal(reload.w.OpenChat.S.settings.web, true);
  const server = await boot({ db, storage, api: searchApi(), app: true }); t.after(() => server.dom.window.close());
  assert.equal(server.w.OpenChat.S.webBackend, 'server');
  assert.equal(server.w.OpenChat.S.settings.web, false);
});

test('static search failure prevents the provider request', async t => {
  const base = fakeApi();
  const api = { ...base, fetch: (url, options) => String(url).includes('/w/api.php') ? Promise.reject(new Error('offline')) : base.fetch(url, options) };
  const { w, dom } = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => dom.window.close());
  w.confirm = () => true; w.document.querySelector('#btnWeb').click(); await until(() => w.OpenChat.S.settings.web);
  w.document.querySelector('#input').value = 'Search for this';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.error && /Wikipedia and Wikinews search are unavailable/.test(m.content))));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
});

test('stop during static search prevents the provider request', async t => {
  const base = fakeApi(); let started = 0;
  const api = { ...base, fetch: (url, options = {}) => {
    if (!String(url).includes('/w/api.php')) return base.fetch(url, options);
    started++;
    return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  } };
  const { w, dom } = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => dom.window.close());
  w.confirm = () => true; w.document.querySelector('#btnWeb').click(); await until(() => w.OpenChat.S.settings.web);
  w.document.querySelector('#input').value = 'Search for this';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => started === 2 && w.document.querySelector('#btnSend').classList.contains('stop'));
  w.document.querySelector('#btnSend').click(); await until(() => !w.document.querySelector('.is-stream'));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
});

test('stop during search prevents the provider request', async t => {
  const base = searchApi(); let started = false;
  const api = { ...base, fetch: (url, options = {}) => {
    if (String(url) !== '/api/websearch/context') return base.fetch(url, options);
    started = true;
    return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }));
  } };
  const { w, dom } = await boot({ api, app: true, storage: { 'openchat.keys': JSON.stringify(goodKeys) } }); t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.webAvailable);
  w.document.querySelector('#btnWeb').click(); await until(() => w.OpenChat.S.settings.web);
  w.document.querySelector('#input').value = 'Search for this';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => started && w.document.querySelector('#btnSend').classList.contains('stop'));
  w.document.querySelector('#btnSend').click();
  await until(() => !w.document.querySelector('.is-stream'));
  assert.equal(api.seen.filter(r => r.url.endsWith('/chat/completions')).length, 0);
});

test('legacy web flag does not silently enable searches after upgrading', async t => {
  const db = new IDBFactory(), api = searchApi(), storage = { 'openchat.keys': JSON.stringify(goodKeys) };
  const seed = await boot({ db, api, storage }); t.after(() => seed.dom.window.close());
  await seed.w.OpenChatClient.saveState({ settings: { web: true }, chats: [] });
  const { w, dom } = await boot({ db, api, storage, app: true }); t.after(() => dom.window.close());
  await until(() => w.OpenChat.S.webAvailable);
  assert.equal(w.OpenChat.S.settings.web, false);
  assert.equal(w.document.querySelector('#btnWeb').getAttribute('aria-pressed'), 'false');
  w.document.querySelector('#input').value = 'Keep this private';
  w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  await until(() => w.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('Saved browser reply.'))) && !w.document.querySelector('.is-stream'));
  assert.equal(api.searches.length, 0);
});
