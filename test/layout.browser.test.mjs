// Optional real-browser layout regression: install playwright-core separately and set
// OPENCHAT_LAYOUT_URL and OPENCHAT_CHROMIUM_PATH to a running app and Chromium binary.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const url = process.env.OPENCHAT_LAYOUT_URL;
const executablePath = process.env.OPENCHAT_CHROMIUM_PATH;

test('chat layout stays usable and centered across viewport sizes and pane states', {
  skip: !url || !executablePath ? 'Set OPENCHAT_LAYOUT_URL and OPENCHAT_CHROMIUM_PATH to run browser layout checks' : false,
  timeout: 90000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    for (const [width, height] of [[320, 480], [320, 800], [360, 800], [768, 800], [860, 800], [1024, 800], [1440, 800]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await page.route('https://**/*', route => route.abort());
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => !!window.OpenChat);
        await page.locator('#providerKeys [data-close]').last().click();
        const geometry = () => page.evaluate(() => {
          const rect = selector => {
            const r = document.querySelector(selector).getBoundingClientRect();
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, center: r.left + r.width / 2 };
          };
          return { stage: rect('#stage'), thread: rect('#thread'), welcome: rect('#welcome'), composer: rect('#composer'), input: rect('#input'), send: rect('#btnSend'), drawer: rect('#drawer'), artifact: rect('#artifactPane'), threadInner: rect('#threadInner') };
        });
        const checkComposer = (g, description) => {
          assert.ok(g.composer.left >= -1 && g.composer.right <= width + 1, `${width} ${description}: composer outside viewport`);
          assert.ok(g.send.right <= g.composer.right + 1, `${width} ${description}: send button outside composer`);
          assert.ok(g.input.width >= 20, `${width} ${description}: input is too narrow`);
          assert.ok(g.composer.bottom <= height + 1, `${width} ${description}: composer below viewport`);
        };
        let g = await geometry();
        checkComposer(g, 'welcome');
        assert.ok(Math.abs(g.welcome.center - g.composer.center) < 1, `${width}: welcome/composer misaligned`);
        assert.ok(Math.abs(g.thread.top - g.welcome.top) < 1 && Math.abs(g.thread.bottom - g.welcome.bottom) < 1, `${width}: welcome is not in the conversation row`);
        if (width < 860) {
          assert.ok(Math.abs(g.composer.center - width / 2) < 1, `${width}: mobile is off-center`);
          await page.locator('#btnDrawer').click();
          assert.equal(await page.locator('#btnDrawer').getAttribute('aria-expanded'), 'true');
          await page.locator('#scrim').click({ position: { x: width - 2, y: 60 } });
          assert.equal(await page.locator('#btnDrawer').getAttribute('aria-expanded'), 'false');
        } else {
          assert.ok(g.composer.left >= g.drawer.right, `${width}: composer overlaps drawer`);
          const expected = Math.max(width / 2, g.drawer.right + 220);
          assert.ok(Math.abs(g.composer.center - expected) < 1, `${width}: desktop is not centered as space permits`);
          await page.locator('#btnDrawer').click();
          g = await geometry(); checkComposer(g, 'collapsed drawer');
          assert.ok(Math.abs(g.composer.center - width / 2) < 1, `${width}: collapsed layout is off-center`);
          await page.locator('#btnDrawer').click();
        }
        await page.evaluate(() => {
          const app = window.OpenChat;
          app.S.chats = [{ id: 'layout-chat', title: 'Layout', project: null, msgs: [{ id: 'layout-message', role: 'user', content: 'A long message to exercise the conversation layout. '.repeat(150) }] }];
          app.S.activeChatId = 'layout-chat';
          app.__test.renderAll();
        });
        assert.equal(await page.locator('#welcome').isVisible(), false);
        const scroll = await page.locator('#thread').evaluate(el => {
          el.scrollTop = 0;
          el.scrollTop = el.scrollHeight;
          return { top: el.scrollTop, height: el.scrollHeight, client: el.clientHeight };
        });
        assert.ok(scroll.height > scroll.client && scroll.top > 0, `${width}: conversation cannot scroll`);
        g = await geometry(); checkComposer(g, 'conversation');
        assert.ok(Math.abs(g.threadInner.center - g.composer.center) < 1, `${width}: conversation/composer misaligned`);
        assert.ok(g.thread.bottom <= g.composer.top + 1, `${width}: conversation overlaps composer`);
        await page.evaluate(() => {
          const app = window.OpenChat;
          app.S.projects = [{ id: 'layout-project', name: 'A long project name for the layout check', instructions: '', files: [] }];
          app.S.chats[0].project = 'layout-project';
          app.__test.renderAll();
        });
        assert.equal(await page.locator('#projBar').isVisible(), true);
        const projectBounds = await page.evaluate(() => {
          const bar = document.querySelector('#projBar').getBoundingClientRect();
          const leave = document.querySelector('#projBarExit').getBoundingClientRect();
          return { right: bar.right, leave: leave.right };
        });
        assert.ok(projectBounds.leave <= projectBounds.right + 1, `${width}: project controls overflow`);
        g = await geometry(); checkComposer(g, 'project');
        await page.evaluate(() => { document.querySelector('#artifactPane').hidden = false; document.querySelector('#app').classList.add('has-artifact'); });
        g = await geometry();
        if (width >= 1000) {
          checkComposer(g, 'split artifact');
          assert.ok(g.composer.right <= g.artifact.left + 1, `${width}: composer overlaps artifact pane`);
        } else {
          assert.ok(g.artifact.left === 0 && Math.abs(g.artifact.right - width) < 1, `${width}: artifact should use the full-screen layout`);
        }
        await page.locator('#btnApClose').click();
        g = await geometry(); checkComposer(g, 'after closing artifact');
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});

test('workspace navigation, archive and memory remain usable at narrow and short sizes', {
  skip: !url || !executablePath ? 'Set OPENCHAT_LAYOUT_URL and OPENCHAT_CHROMIUM_PATH to run browser layout checks' : false,
  timeout: 90000,
}, async () => {
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'] });
  try {
    for (const [width, height] of [[320, 480], [320, 800], [360, 800], [768, 800], [1024, 800]]) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: 'reduce' });
      try {
        await page.route('https://**/*', route => route.abort());
        await page.goto(url, { waitUntil: 'domcontentloaded' });
        await page.waitForFunction(() => !!window.OpenChat);
        await page.locator('#providerKeys [data-close]').last().click();
        await page.evaluate(() => {
          const S = window.OpenChat.S;
          S.chats = [{ id: 'layout-active', title: 'A chat with a very long title to test the available space', msgs: [], project: null, updated: 2 }, { id: 'layout-archived', title: 'Archived chat', msgs: [], project: null, archived: true, updated: 1 }];
          window.OpenChat.__test.renderAll();
        });
        if (width < 860) await page.locator('#btnDrawer').click();
        const checkBounds = async (selector, label) => {
          const r = await page.locator(selector).boundingBox();
          assert.ok(r && r.x >= -1 && r.x + r.width <= width + 1 && r.y >= -1 && r.y + r.height <= height + 1, `${width}×${height}: ${label} outside viewport ${JSON.stringify(r)}`);
        };
        await checkBounds('#btnArchive', 'archive button');
        await checkBounds('#btnMemory', 'memory button');
        await page.locator('.chat-row__options').click();
        assert.equal(await page.locator('#chatMenu').isVisible(), true);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('.chat-row__options').evaluate(el => el === document.activeElement), true);
        await page.locator('#btnArchive').click();
        await checkBounds('#archiveReturn', 'archive return');
        assert.equal(await page.locator('#archiveIntro').isVisible(), true);
        await page.locator('#archiveReturn').click();
        await page.locator('#btnMemory').click();
        assert.equal(await page.locator('#mAuto').getAttribute('role'), 'switch');
        await page.locator('#mAuto').focus(); await page.keyboard.press('Space');
        assert.equal(await page.locator('#mAuto').getAttribute('aria-checked'), 'false');
        await page.locator('#mFiles [data-f="prefs"]').click();
        assert.equal(await page.locator('#mfBack').isVisible(), true);
        await page.locator('#mfBack').click();
        const overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, viewport: innerWidth, sheet: document.querySelector('#sheetBody').scrollWidth, sheetWidth: document.querySelector('#sheetBody').clientWidth }));
        assert.ok(overflow.doc <= width + 1 && overflow.sheet <= overflow.sheetWidth + 1, `${width}×${height}: horizontal overflow ${JSON.stringify(overflow)}`);
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
});
