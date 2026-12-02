import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';

const url = process.env.OPENCHAT_LAYOUT_URL;
const executablePath = process.env.OPENCHAT_CHROMIUM_PATH;
test('a real small PDF is extracted and included in one direct provider turn', {
  skip: !url || !executablePath ? 'Set OPENCHAT_LAYOUT_URL and OPENCHAT_CHROMIUM_PATH' : false,
  timeout: 90000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const pdf = await PDFDocument.create();
  const pagePdf = pdf.addPage();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  pagePdf.drawText('The invoice total is 42 dollars and is due on May 7.', { x: 60, y: 700, size: 14, font });
  const bytes = Buffer.from(await pdf.save());
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    const page = await browser.newPage();
    const requests = [];
    await page.addInitScript(() => localStorage.setItem('openchat.keys', JSON.stringify({ openrouter: 'or-test-key-123456', groq: 'groq-test-key-123456', gemini: 'gemini-test-key-123456' })));
    await page.route('https://**/*', async route => {
      const request = route.request(), target = request.url();
      if (target.includes('/models')) {
        const data = target.includes('googleapis.com') ? { models: [{ name: 'models/gemini-2.5-flash', inputTokenLimit: 1000000 }] } : { data: [{ id: target.includes('groq.com') ? 'llama-3.1-8b-instant' : 'test/model:free', context_length: 131072 }] };
        return route.fulfill({ json: data, headers: { 'access-control-allow-origin': '*' } });
      }
      if (target.endsWith('/chat/completions')) {
        requests.push(request.postDataJSON());
        return route.fulfill({ status: 200, contentType: 'text/event-stream', headers: { 'access-control-allow-origin': '*' }, body: 'data: ' + JSON.stringify({ choices: [{ delta: { content: 'The invoice total is 42 dollars.' }, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n' });
      }
      await route.abort();
    });
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.OpenChat && window.OpenChat.S.models.length > 0);
    const chooser = page.waitForEvent('filechooser');
    await page.locator('#btnAttach').click();
    await (await chooser).setFiles({ name: 'invoice.pdf', mimeType: 'application/pdf', buffer: bytes });
    await page.locator('#input').fill('What is the invoice total?');
    await page.locator('#btnSend').click();
    await page.waitForFunction(() => window.OpenChat.S.chats.some(c => c.msgs.some(m => m.role === 'assistant' && m.content.includes('42 dollars'))));
    await page.waitForTimeout(3500);
    assert.equal(requests.length, 1, 'no automatic continuation, extraction, title or memory requests');
    assert.match(JSON.stringify(requests[0].messages), /\[Attached File: invoice.pdf\]/);
    assert.match(JSON.stringify(requests[0].messages), /The invoice total is 42 dollars/);
    assert.equal(requests[0].tools, undefined);
    assert.equal(await page.locator('.file-agent-log, .rag-info, #fileSynthesisProgress').count(), 0);
    await page.reload();
    await page.waitForFunction(() => window.OpenChat && window.OpenChat.S.chats.some(c => c.msgs.some(m => m.files?.some(f => f.text.includes('invoice total')))));
    await page.close();
  } finally { await browser.close(); }
});
