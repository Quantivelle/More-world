import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { buildFallbackModels } from '../model-fallback.cjs';
const catalog = [
  { id: 'llama/primary:free', ctx: 32000 },
  { id: 'mistral/backup:free', ctx: 32000 },
  { id: 'small/unsafe:free', ctx: 8000 },
  { id: 'paid/emergency', ctx: 64000 },
];
test('fallback policy: selected first, compatible free second, paid opt-in only', () => {
  const args = { requested: ['llama/primary:free', 'paid/emergency'], catalog };
  assert.deepEqual(buildFallbackModels(args), ['llama/primary:free', 'mistral/backup:free']);
  assert.deepEqual(buildFallbackModels({ ...args, paidModel: 'paid/emergency' }), ['llama/primary:free', 'mistral/backup:free', 'paid/emergency']);
  assert.deepEqual(buildFallbackModels({ ...args, vision: true }), ['llama/primary:free']);
  assert.deepEqual(buildFallbackModels({ requested: ['unknown/model'], catalog, paidModel: 'paid/emergency' }), ['unknown/model']);
});
function listen(server) { return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(server.address().port))); }
test('proxy sends native models array: mocked primary 429 falls back to secondary; whole-chain failure forwards headers', { timeout: 20000 }, async t => {
  const requests = [], attempts = []; let failAll = false, holdCompletion = false, releaseCompletion;
  t.after(() => releaseCompletion?.());
  const upstream = http.createServer(async (req, res) => {
    if (req.url === '/models') return res.end(JSON.stringify({ data: catalog.map(m => ({ id: m.id, context_length: m.ctx, top_provider: { max_completion_tokens: 1024 } })) }));
    let text = ''; for await (const chunk of req) text += chunk;
    const body = JSON.parse(text); requests.push(body);
    // Emulate OpenRouter's native fallback operation, not a client-side retry.
    for (const id of body.models || []) {
      attempts.push({ id, status: failAll || id === catalog[0].id ? 429 : 200 });
      if (failAll || id === catalog[0].id) continue;
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const output = `data: ${JSON.stringify({ model: id, choices: [{ delta: { content: 'Fallback answer' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`;
      if (holdCompletion) {
        res.write(output);
        await new Promise(resolve => { releaseCompletion = resolve; });
        return res.end();
      }
      return res.end(output);
    }
    res.writeHead(429, { 'retry-after': '45' }); res.end('All candidates rate-limited');
  });
  const upstreamPort = await listen(upstream);
  const reservation = http.createServer(); const port = await listen(reservation);
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ['server.js'], { cwd: process.cwd(), env: {
    ...process.env, HOST: '127.0.0.1', PORT: String(port), OR_BASE: `http://127.0.0.1:${upstreamPort}`,
    OPENROUTER_API_KEY: 'test-only-key', OPENROUTER_PAID_FALLBACK_MODEL: 'paid/emergency', RESPAN_API_KEY: '',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { child.kill(); upstream.closeAllConnections(); await new Promise(resolve => upstream.close(resolve)); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server startup timed out')), 10000);
    child.on('exit', code => { clearTimeout(timer); reject(new Error(`Server exited ${code}`)); });
    child.stdout.on('data', bytes => { if (/localhost|127\.0\.0\.1/.test(String(bytes))) { clearTimeout(timer); resolve(); } });
  });
  const call = (synthesis, extraction = false) => fetch(`http://127.0.0.1:${port}/api/chat`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ models: ['llama/primary:free', 'mistral/backup:free'], synthesis, extraction, web: false, max_tokens: 10000,
      messages: [{ role: 'user', content: 'Explain the provided evidence.' }] }) });
  for (const synthesis of [true, false]) {
    const response = await call(synthesis);
    assert.equal(response.status, 200);
    assert.match(await response.text(), /Fallback answer/);
    assert.deepEqual(requests.at(-1).models, ['llama/primary:free', 'mistral/backup:free', 'paid/emergency']);
    assert.equal('model' in requests.at(-1), false);
    assert.equal(requests.at(-1).stream, true);
    assert.equal(requests.at(-1).max_tokens, 1024);
    assert.deepEqual(attempts.slice(-2).map(a => a.status), [429, 200]);
  }
  assert.equal(requests.length, 2); // one upstream request per browser call, not per candidate
  failAll = true;
  const failed = await call(true);
  assert.equal(failed.status, 429); assert.equal(failed.headers.get('retry-after'), '45');
  assert.match(await failed.text(), /All models are currently busy/);
  assert.equal(requests.length, 3);
  failAll = false; holdCompletion = true;
  const response = await call(true, true);
  let closed = false;
  const reading = response.text().then(text => { closed = true; return text; });
  try {
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(closed, false, 'Proxy must not close an extraction on stop/DONE markers before upstream EOF');
  } finally { releaseCompletion(); }
  assert.match(await reading, /Fallback answer/);
  assert.equal(closed, true);
});
