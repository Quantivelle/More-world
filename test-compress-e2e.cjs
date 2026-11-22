/* ============================================================
   Context compression — end to end, on the real send path
   ============================================================
   Run: npm run test:compress:e2e   (needs jsdom)

   Boots the mock model and the real server, drives the page, sends a long
   multi-turn chat and inspects what the model actually received.

   Does the compression layer actually sit on the real send path?
   Boots the mock model + the real server, drives the page with jsdom, sends a
   long multi-turn project chat, and inspects what the model actually received.
*/
let JSDOM;
try { ({ JSDOM } = require("jsdom")); }
catch { console.log("skip  test-compress-e2e — jsdom is not installed"); console.log("      npm install --no-save jsdom@24"); process.exit(0); }
const fs = require("fs"), path = require("path"), http = require("http");
const { spawn } = require("child_process");
const ROOT = __dirname;
const APP = Number(process.env.CC_APP_PORT || 5421), MOCK = Number(process.env.CC_MOCK_PORT || 5422);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function get(url) {
  return new Promise((res, rej) => {
    const r = http.request(url, (x) => { let b = ""; x.on("data", (c) => (b += c)); x.on("end", () => res(b)); });
    r.on("error", rej); r.end();
  });
}

const kids = [];
const boot = (args, env) => {
  const c = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  c.stdout.on("data", () => {});
  c.stderr.on("data", () => {});
  kids.push(c);
};
const done = (code) => { kids.forEach((c) => { try { c.kill("SIGTERM"); } catch {} }); process.exit(code); };

(async () => {
  boot([path.join(ROOT, "test", "mock-model.cjs")], { MOCK_PORT: String(MOCK) });
  for (let i = 0; i < 80; i++) { try { if ((await get(`http://127.0.0.1:${MOCK}/models`)).includes("mock")) break; } catch {} await wait(100); }
  boot([path.join(ROOT, "server.js")], { PORT: String(APP), HOST: "127.0.0.1", OR_BASE: `http://127.0.0.1:${MOCK}`, OPENROUTER_API_KEY: "k" });
  for (let i = 0; i < 80; i++) { try { if ((await get(`http://127.0.0.1:${APP}/healthz`)).length) break; } catch {} await wait(100); }

  const BASE = `http://127.0.0.1:${APP}`;
  const html = await get(BASE + "/");
  const dom = new JSDOM(html, { url: BASE + "/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom, doc = window.document;
  window.TextDecoder = require("util").TextDecoder;
  window.TextEncoder = require("util").TextEncoder;
  window.AbortController = AbortController;
  window.ReadableStream = globalThis.ReadableStream;
  window.Blob = globalThis.Blob; window.File = globalThis.File;
  window.matchMedia = (q) => ({ matches: /min-width:860px/.test(q), addEventListener() {}, removeEventListener() {} });
  window.URL.createObjectURL = () => "blob:x"; window.URL.revokeObjectURL = () => {};
  window.fetch = (u, o) => fetch(String(u).startsWith("http") ? String(u) : BASE + String(u), o);

  let src = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  /* jsdom resolves dynamic import() against Node's cwd, not the page URL, so
     the bridge gets a direct file:// URL here. The module under test is the
     real js/compress.js — only its resolution differs. */
  src = src.replace('import("./js/compress.js")', 'import("file://' + ROOT + '/js/compress.js")');
  src = src.replace('const mod = await import("./js/extract.js");',
    'const mod = { routeForFile: async () => ({toolId:"extract-text"}), extractAny: async (f) => ({kind:"txt",text: await (typeof f.text==="function"?f.text():Promise.resolve("")), title:f.name, meta:{tool:"extract-text",truncated:false}}) };');
  window.eval(src);
  await wait(900);

  const OC = window.OpenChat, S = OC.S;
  S.models = [{ id: "mock/free", name: "Mock", ctx: 128000 }];
  S.settings.model = "mock/free";

  /* a long chat: 10 completed turns of prose, then a send */
  const chat = { id: "c1", title: "Long chat", created: Date.now(), updated: Date.now(), project: null, msgs: [] };
  for (let i = 0; i < 10; i++) {
    chat.msgs.push({ id: "u" + i, role: "user", created: Date.now(), content: `Question ${i+1}: please walk through the operating cost position for each business unit and explain how the efficiency programme changed the picture this quarter. The board wants a clear view of where the savings came from and what remains exposed. Costs stayed broadly flat across every unit. Savings came from cloud contracts. Tooling was consolidated.` });
    chat.msgs.push({ id: "a" + i, role: "assistant", created: Date.now(), content: `Answer ${i+1}: the cost position stayed broadly flat, and the programme delivered savings in infrastructure and vendor management across every business unit, with the largest contributions coming from renegotiated cloud contracts and from consolidating duplicate tooling.`.repeat(3) });
  }
  S.chats.push(chat);
  S.activeChatId = chat.id;
  OC.__test.renderAll();
  await wait(100);

  const before = chat.msgs.reduce((n, m) => n + String(m.content || "").length, 0);

  await get(`http://127.0.0.1:${MOCK}/__reset`);
  const input = doc.querySelector("#input");
  input.value = "Now summarise all of that in five short bullets.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(2500);

  const seen = JSON.parse(await get(`http://127.0.0.1:${MOCK}/__seen`));
  const call = seen.find((x) => /TOOL SCOPE/.test(String(((x.messages || []).find((m) => m.role === "system") || {}).content || "")));

  const out = [];
  let fails = 0;
  const check = (n, ok, extra = "") => { if (!ok) fails++; out.push((ok ? "ok   " : "FAIL ") + n + (ok ? "" : " — " + extra)); };

  check("the turn reached the model", !!call, "calls=" + seen.length);
  if (call) {
    /* compare only the conversation turns — the system prompt is extra */
    const wireConvo = call.messages.filter((m) => m.role !== "system");
    const wireChars = wireConvo.reduce((n, m) => n + String(m.content || "").length, 0);
    const sys = call.messages.find((m) => m.role === "system");
    check("system prompt is first", call.messages[0].role === "system");
    check("system prompt was not compressed", !!sys && !String(sys.content).startsWith("[summary:"));
    out.push("     conversation turns on the wire: " + wireChars + " chars (raw history " + before + ")");
    check("the conversation on the wire is smaller than the raw history", wireChars < before, wireChars + " vs " + before);
    /* extraction marks each shortened message with […] and never rewrites it */
    check("a shortened message reached the model", JSON.stringify(call.messages).includes("[…]"));
    const tail = call.messages.slice(-4).map((m) => String(m.content));
    check("last 4 wire messages are untouched", !tail.some((t) => t.includes("[…]")));
  }
  check("the reply streamed in", /used the project files/.test(doc.querySelector("#threadInner").textContent));
  check("originals were stored on the chat", Array.isArray(chat.compressedOriginals) && chat.compressedOriginals.length > 0);
  if (chat.compressedOriginals && chat.compressedOriginals[0]) {
    const st = chat.compressedOriginals[0];
    check("stored original is the full array", Array.isArray(st.messages) && st.messages.length > 0);
    check("stored original still has the raw text", st.messages.some((m) => String(m.content || "").length > 400));
    out.push("     stored pct: " + st.pct + "% | ratio " + Number(st.ratio).toFixed(2) + "x");
  }
  const lastUser = [...chat.msgs].reverse().find((m) => m.role === "user");
  check("the user message carries the indicator", !!lastUser.compressed && lastUser.compressed.pct > 0);
  check("the indicator is in the rendered meta", /Context compressed/.test(doc.querySelector("#threadInner").textContent));

  console.log(out.join("\n"));
  console.log("\nfails: " + fails);
  done(fails ? 1 : 0);
})().catch((e) => { console.log("THROW: " + (e && e.stack)); done(1); });
