import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

test('search context route returns snippets and source links and reports failure', { timeout: 15000 }, async t => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'openchat-search-test-'));
  const reservation = http.createServer();
  const port = await new Promise(resolve => reservation.listen(0, '127.0.0.1', () => resolve(reservation.address().port)));
  await new Promise(resolve => reservation.close(resolve));
  const child = spawn(process.execPath, ['--require', './test/websearch-stub.cjs', 'server.js'], { cwd: process.cwd(), env: {
    ...process.env, HOST: '127.0.0.1', PORT: String(port), OPENCHAT_STATE_FILE: path.join(temp, 'state.json'), RESPAN_API_KEY: '',
  }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { child.kill(); await new Promise(resolve => child.once('exit', resolve)); await rm(temp, { recursive: true, force: true }); });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server startup timed out')), 10000);
    child.on('exit', code => { clearTimeout(timer); reject(new Error('server exited ' + code)); });
    child.stdout.on('data', chunk => { if (/127\.0\.0\.1/.test(String(chunk))) { clearTimeout(timer); resolve(); } });
  });
  const post = query => fetch(`http://127.0.0.1:${port}/api/websearch/context`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query, chatId: 'test-chat' }) });
  const response = await post('latest news');
  assert.equal(response.status, 200); const data = await response.json();
  assert.equal(data.results, 1); assert.match(data.text, /example.com/);
  assert.deepEqual(data.sources, [{ title: 'Example', url: 'https://example.com/news' }]);
  assert.equal(data.searches, 1);
  assert.equal((await post('')).status, 400);
  const failure = await post('fail'); assert.equal(failure.status, 502); assert.equal((await failure.json()).error, 'web_search_failed');
});
