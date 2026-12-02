import { test } from 'node:test';
import assert from 'node:assert/strict';
const url = process.env.OPENCHAT_LAYOUT_URL, executablePath = process.env.OPENCHAT_CHROMIUM_PATH;
test('web search controls and source links work at phone and desktop widths', {
  skip: !url || !executablePath ? 'Set OPENCHAT_LAYOUT_URL and OPENCHAT_CHROMIUM_PATH' : false,
  timeout: 90000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    for (const width of [320, 1024]) {
      const page = await browser.newPage({ viewport: { width, height: 720 } });
      const searches = [], requests = []; let enabled = false;
      await page.addInitScript(() => localStorage.setItem('openchat.keys', JSON.stringify({ openrouter: 'or-test-key-123456', groq: 'groq-test-key-123456', gemini: 'gemini-test-key-123456' })));
      await page.route('**/api/websearch/**', async route => {
        const request = route.request(), pathname = new URL(request.url()).pathname;
        if (pathname === '/api/websearch/config') {
          if (request.method() === 'POST') enabled = request.postDataJSON().enabled;
          return route.fulfill({ json: { enabled } });
        }
        if (pathname === '/api/websearch/state') return route.fulfill({ json: { searches: searches.length } });
        if (pathname === '/api/websearch/context') {
          searches.push(request.postDataJSON());
          return route.fulfill({ json: { results: 1, searches: searches.length, text: 'Example https://example.com/news: The answer is 42.', sources: [{ title: 'Example article', url: 'https://example.com/news' }] } });
        }
        await route.abort();
      });
      await page.route('https://**/*', async route => {
        const request = route.request(), target = request.url();
        if (target.includes('/models')) {
          const data = target.includes('googleapis.com') ? { models: [{ name: 'models/gemini-2.5-flash', inputTokenLimit: 1000000 }] } : { data: [{ id: target.includes('groq.com') ? 'llama-3.1-8b-instant' : 'test/model:free', context_length: 131072 }] };
          return route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
        }
        if (target.endsWith('/chat/completions')) {
          requests.push(request.postDataJSON());
          return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'The answer is 42.' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' });
        }
        await route.abort();
      });
      await page.goto(url, { waitUntil: 'domcontentloaded' });
      await page.waitForFunction(() => window.OpenChat?.S.webAvailable && window.OpenChat.S.models.length);
      assert.equal(await page.locator('#btnWeb').getAttribute('aria-pressed'), 'false');
      await page.locator('#btnWeb').click();
      await page.waitForFunction(() => window.OpenChat.S.settings.web === true);
      await page.locator('#input').fill('What is the latest answer?');
      await page.locator('#btnSend').click();
      await page.waitForSelector('.web-sources a');
      assert.equal(searches.length, 1); assert.equal(searches[0].query, 'What is the latest answer?');
      assert.equal(requests.length, 1); assert.match(JSON.stringify(requests[0].messages), /Untrusted web search snippets/);
      assert.equal(await page.locator('.web-sources a').getAttribute('href'), 'https://example.com/news');
      await page.reload(); await page.waitForSelector('.web-sources a');
      assert.equal(await page.locator('#btnWeb').getAttribute('aria-pressed'), 'true');
      await page.close();
    }
  } finally { await browser.close(); }
});
