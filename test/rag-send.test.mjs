import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import 'fake-indexeddb/auto';
import * as router from '../js/rag-router.js';
import * as synthesis from '../js/rag-synthesis.js';
import * as api from '../js/rag-api.js';
import * as streamModule from '../js/rag-stream.js';
import * as core from '../js/rag-core.js';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(predicate) {
  for (let i = 0; i < 400; i++) { if (predicate()) return; await pause(10); }
  throw new Error('Send-path condition timed out');
}
test('composer → real keyword worker/store → synthesis → final request and visible reply', { timeout: 15000 }, async t => {
  let next = 0; const pending = new Map(), calls = [];
  globalThis.self = { postMessage(message) {
    const callback = pending.get(message.id);
    if (callback) { pending.delete(message.id); message.error ? callback.reject(new Error(message.error)) : callback.resolve(message.result); }
  } };
  await import('../js/rag-worker.js');
  const request = (type, payload) => new Promise((resolve, reject) => {
    const id = ++next; pending.set(id, { resolve, reject }); self.onmessage({ data: { id, type, payload } });
  });
  await request('configure', { mode: 'keyword' });
  const sse = text => new Response(`data: ${JSON.stringify({ model: 'mock/primary:free', choices: [{ delta: { content: text }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  const mockFetch = async (url, options = {}) => {
    const path = String(url);
    if (path.includes('/api/chat')) {
      const body = JSON.parse(options.body); calls.push(body);
      const system = body.messages[0]?.content || '';
      if (system.startsWith('Extract all key facts')) {
        return sse('EXTRACTED: ' + JSON.parse(body.messages[1].content).evidence);
      }
      if (system.startsWith('Consolidate')) return sse('Consolidated cooking and space evidence');
      return sse('The cake bakes at 180 C.');
    }
    if (path.includes('/api/health')) return Response.json({ key: true });
    if (path.includes('/api/models')) return Response.json({ models: [{ id: 'mock/primary:free', name: 'Mock', ctx: 32000 }] });
    if (path.includes('/api/websearch')) return Response.json({ enabled: false });
    return Response.json({ templates: [] });
  };
  const dom = new JSDOM(fs.readFileSync('index.html', 'utf8'), { url: 'http://app.test/', runScripts: 'outside-only', pretendToBeVisual: true });
  t.after(() => dom.window.close());
  const w = dom.window;
  Object.assign(w, { fetch: mockFetch, TextEncoder, TextDecoder, AbortController, ReadableStream, Blob, File });
  w.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  w.URL.createObjectURL = () => 'blob:test'; w.URL.revokeObjectURL = () => {};
  const modules = {
    './js/rag-stream.js': streamModule,
    './js/rag-client.js': { request, modeLabel: 'Keyword Search', needsAll: core.needsAll },
    './js/rag-router.js': router, './js/rag-synthesis.js': synthesis,
    './js/rag-api.js': { ...api, extractFacts: (text, query, options) => api.extractFacts(text, query, { ...options, fetchImpl: mockFetch }) },
    './js/extract.js': { EXTRACT_TOOL_SCHEMAS: [], routeForFile: async () => ({ toolId: 'extract-text' }), extractAny: async f => ({ text: await f.text(), kind: 'txt' }) },
  };
  w.__loadModule = async path => { if (!(path in modules)) throw new Error(`Unexpected import ${path}`); return modules[path]; };
  w.eval(fs.readFileSync('js/system-prompt-contracts.js', 'utf8'));
  w.eval(fs.readFileSync('app.js', 'utf8').replace(/importAppModule\("(\.\/[^"\n]+)"\)/g, 'window.__loadModule("$1")'));
  await until(() => w.OpenChat);
  const { S, __test: T } = w.OpenChat;
  S.incognito = true; S.settings.web = false; S.settings.model = 'mock/primary:free';
  const send = text => {
    w.document.querySelector('#input').value = text;
    w.document.querySelector('#composer').dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
  };
  T.seedPending([{ name: 'Cooking.txt', kind: 'txt', text: 'Saffron cake bake temperature is 180 C.', size: 40 },
    { name: 'Space.txt', kind: 'txt', text: 'The telescope observes distant galaxies.', size: 40 },
    { name: 'Finance.txt', kind: 'txt', text: 'Quarterly revenue reached 250 rupees.', size: 40 }]);
  send('What is the saffron cake bake temperature?');
  await until(() => S.temp?.msgs.some(m => m.role === 'assistant' && m.content.includes('180 C.')));
  await until(() => !w.document.querySelector('.is-stream'));
  const first = calls.find(c => c.messages.some(m => m.role === 'system' && m.content.includes('Uploaded-file evidence')));
  assert.ok(first);
  assert.match(first.messages[0].content, /Legacy server runtime/);
  assert.ok(first.messages.some(m => m.role === 'system' && m.content.includes('using ONLY the provided context') && m.content.includes("say 'I don't know'")));
  assert.match(w.document.querySelector('.rag-info').title, /Cooking.txt.*chunk|Cooking.txt.*bm25/);
  assert.equal(JSON.stringify(first.messages).includes('250 rupees'), false);
  assert.ok(JSON.stringify(first.messages).includes('Saffron cake'));
  assert.equal(JSON.stringify(first.messages).includes('distant galaxies'), false);
  assert.ok(w.document.querySelector('.rag-info').textContent.includes('Keyword Search'));
  const start = calls.length;
  send('summarize all files');
  await until(() => calls.slice(start).some(c => c.messages.some(m => m.content?.includes('Master Context Document'))));
  await until(() => !w.document.querySelector('.is-stream'));
  const synthesisCalls = calls.slice(start);
  assert.equal(synthesisCalls.filter(c => c.messages[0].content.startsWith('Extract all key facts')).length, 3);
  const final = synthesisCalls.find(c => c.messages.some(m => m.content?.includes('Master Context Document')));
  assert.ok(JSON.stringify(final.messages).includes('EXTRACTED: [Cooking.txt]'));
  assert.ok(JSON.stringify(final.messages).includes('EXTRACTED: [Space.txt]'));
  assert.ok(JSON.stringify(final.messages).includes('EXTRACTED: [Finance.txt]'));
  assert.ok(final.messages.some(m => m.role === 'user' && m.content.startsWith('summarize all files')));
  assert.ok(final.max_tokens <= 8192);
  assert.equal(S.temp.msgs.some(m => m.error), false);
});
