#!/usr/bin/env node
/* Project E2E — the contract, end to end, with no network and no key.

   booted here:  mock OpenAI-compatible model  (test/mock-model.cjs)
                 the real server.js             (OR_BASE -> the mock)

   proven here:
     - a project is created through the real sheet
     - a real file is attached and its text is extracted in the page
     - a project chat sends  PROJECT CONTEXT + instructions + file text
     - the answer streams back into the thread
     - the title call carries the project block but is told not to copy it
     - a project chat never appears in the main chats list
     - everything survives a save -> localStorage round trip

   needs:  npm install jsdom@24   (dev-only; not a runtime dependency)
   run:    npm run test:projects
*/
/* jsdom is an optional dev dependency: without it the suite prints a clear
   skip instead of failing a machine that never installed it */
let JSDOM;
try {
  ({ JSDOM } = require("jsdom"));
} catch {
  console.log("skip  test-projects — jsdom is not installed");
  console.log("      npm install --no-save jsdom@24 && npm run test:projects");
  process.exit(0);
}
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT = __dirname;
const APP_PORT = Number(process.env.APP_PORT || 5311);
const MOCK_PORT = Number(process.env.MOCK_PORT || 5312);
const BASE = "http://127.0.0.1:" + APP_PORT;
const MOCK = "http://127.0.0.1:" + MOCK_PORT;

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const out = [];
let fails = 0;
const check = (name, ok, extra = "") => {
  if (!ok) fails += 1;
  out.push((ok ? "ok   " : "FAIL ") + name + (ok ? "" : " — " + extra));
};

function get(url, method = "GET") {
  return new Promise((resolve, reject) => {
    const r = http.request(url, { method }, (res) => {
      let b = "";
      res.on("data", (c) => (b += c));
      res.on("end", () => resolve(b));
    });
    r.on("error", reject);
    r.end();
  });
}

async function until(fn, tries = 80, every = 100) {
  for (let i = 0; i < tries; i += 1) {
    try {
      if (await fn()) return true;
    } catch {}
    await wait(every);
  }
  return false;
}

const children = [];
function boot(args, env) {
  const child = spawn(process.execPath, args, {
    cwd: ROOT,
    env: { ...process.env, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.on("data", () => {});
  child.stderr.on("data", (d) => {
    const s = String(d).trim();
    if (s) console.error("[boot] " + s.split("\n")[0]);
  });
  children.push(child);
  return child;
}
function shutdown(code) {
  for (const c of children) {
    try {
      c.kill("SIGTERM");
    } catch {}
  }
  process.exit(code);
}

(async () => {
  boot([path.join(ROOT, "test", "mock-model.cjs")], { MOCK_PORT: String(MOCK_PORT) });
  const okMock = await until(async () => (await get(MOCK + "/models")).includes("mock/free"));
  if (!okMock) {
    console.log("FAIL the mock model never came up on " + MOCK);
    shutdown(1);
  }

  boot([path.join(ROOT, "server.js")], {
    PORT: String(APP_PORT),
    HOST: "127.0.0.1",
    OR_BASE: MOCK,
    OPENROUTER_API_KEY: "mock-key",
  });
  const okApp = await until(async () => (await get(BASE + "/healthz")).length > 0);
  if (!okApp) {
    console.log("FAIL the app server never came up on " + BASE);
    shutdown(1);
  }

  const html = await get(BASE + "/");
  const dom = new JSDOM(html, { url: BASE + "/", runScripts: "outside-only", pretendToBeVisual: true });
  const { window } = dom;
  const doc = window.document;

  window.indexedDB = undefined; // the page runs on localStorage paths here
  window.TextDecoder = require("util").TextDecoder;
  window.TextEncoder = require("util").TextEncoder;
  window.AbortController = AbortController;
  window.ReadableStream = globalThis.ReadableStream;
  window.Blob = globalThis.Blob;
  window.File = globalThis.File;
  window.matchMedia = (q) => ({ matches: /min-width:860px/.test(q), addEventListener() {}, removeEventListener() {} });
  window.URL.createObjectURL = () => "blob:x";
  window.URL.revokeObjectURL = () => {};

  const errors = [];
  window.addEventListener("error", (e) => errors.push(e.message || String(e.error)));

  /* jsdom has no fetch: hand the page the real Node fetch, resolved against
     the server it was served from */
  window.fetch = (url, opts = {}) => {
    const abs = String(url).startsWith("http") ? String(url) : BASE + String(url);
    return fetch(abs, opts);
  };

  window.eval(fs.readFileSync(path.join(ROOT, "js/system-prompt-contracts.js"), "utf8"));
  let appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  /* jsdom cannot resolve a dynamic relative ESM import, so the extractor gets a
     faithful stand-in that returns the file's real text the way extract-text
     does — the page logic under test is untouched */
  appSrc = appSrc.replace(
    'const mod = await importAppModule("./js/extract.js");',
    'const mod = { routeForFile: async () => ({ toolId: "extract-text" }), extractAny: async (f) => ({ kind: "txt", text: await (typeof f.text === "function" ? f.text() : Promise.resolve("")), title: f.name, meta: { tool: "extract-text", truncated: false } }) };'
  );
  window.__ragStream = await import('./js/rag-stream.js');
  appSrc = appSrc.replaceAll('await importAppModule("./js/rag-stream.js")', 'window.__ragStream');
  window.eval(appSrc);
  await wait(900);

  const OC = window.OpenChat;
  const S = OC.S;
  const T = OC.__test;
  S.models = [{ id: "mock/free", name: "Mock model", ctx: 128000 }];
  S.settings.model = "mock/free";

  const ask = (content) => ({ role: "user", content });
  const fileTurn = OC.systemPrompt(
    { id: "prompt-test", msgs: [ask("Summarize the attached report")], project: null },
    { fileAgent: true, fileEvidence: true, history: [ask("Summarize the attached report")] }
  );
  check("turn prompt names only the active file-agent protocol", /Local chat-file agent: active/.test(fileTurn) && /read_file_chunk, search_files, store_fact, generate_report, answer/.test(fileTurn));
  check("turn prompt marks retrieved evidence read-only", /Retrieved-file evidence: active/.test(fileTurn));
  check("turn prompt does not claim inactive project context", !/Project context: active/.test(fileTurn));
  check("browser-vs-server distinction and file limits are present", /app-parsed/.test(fileTurn) && /8,000 bytes per call/.test(fileTurn));

  const pptRequest = OC.systemPrompt({ id: "ppt-test", msgs: [ask("Create a PowerPoint presentation about clean energy")], project: null });
  check("PowerPoint contract is injected only for an explicit deck request", /SEMANTIC POWERPOINT OUTPUT/.test(pptRequest) && /app-parsed `pptx` fence/.test(pptRequest) && !/app-parsed `pdf` fence/.test(pptRequest));
  const pptDiscussion = OC.systemPrompt({ id: "ppt-discussion", msgs: [ask("Explain how PowerPoint presentations are structured")], project: null });
  check("PowerPoint discussion does not activate file output", !/SEMANTIC POWERPOINT OUTPUT/.test(pptDiscussion));
  const wordRequest = OC.systemPrompt({ id: "word-test", msgs: [ask("Create a Word document about clean energy")], project: null });
  check("Word output does not promise unlimited continuations", /Word has no fixed renderer page-count cap/.test(wordRequest) && /at most 60 continuation rounds/.test(wordRequest));
  const pdfRequest = OC.systemPrompt({ id: "pdf-test", msgs: [ask("Create a PDF report about clean energy")], project: null });
  check("PDF output does not promise unlimited continuations", /renderer has no fixed page-count cap/.test(pdfRequest) && /at most 60 continuation rounds/.test(pdfRequest));

  const $ = (s, r = doc) => r.querySelector(s);
  const $$ = (s, r = doc) => Array.from(r.querySelectorAll(s));
  const click = (el) => el && el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  /* ---- create a project through the real sheet ---- */
  click($$(".tab").find((t) => t.dataset.section === "projects"));
  click($("#pEmptyNew") || $("#pAdd"));
  await wait(80);
  const nameField = $("#pjName");
  check("create sheet opens", !!nameField);
  nameField.value = "Acme Launch";
  nameField.dispatchEvent(new window.Event("input", { bubbles: true }));
  click($("#pjCreate"));
  const p = S.projects[0];
  check("project created through the sheet", !!p && p.name === "Acme Launch" && !p._draft, p && p.name);
  await wait(350);

  /* ---- attach a real file; the page extracts its text ---- */
  const file = new window.File(
    [new Blob(["Our brand voice: warm, precise, never salesy. Products: Acme Cloud, Acme Desk."])],
    "brand.txt",
    { type: "text/plain" }
  );
  await T.projAttachFiles(p, [file], { toast: false });
  check("file row created", p.files.length === 1);
  check("file text extracted in the page", /warm, precise/.test(p.files[0].text || ""), p.files[0].status + " / " + (p.files[0].note || ""));

  /* ---- standing instructions ---- */
  p.instructions = "Write like a senior editor. Short sentences.";

  /* ---- a chat inside the project ---- */
  click($$("#pjTabs button[data-t]").find((b) => b.dataset.t === "chats"));
  click($("#pjNewChat"));
  const chat = S.chats.find((c) => c.project === p.id);
  check("project chat opened", !!chat && S.activeChatId === chat.id);

  /* ---- send a real turn: composer -> server -> mock model ---- */
  await get(MOCK + "/__reset");
  const input = $("#input");
  input.value = "write the launch announcement, in our voice";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  $("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(2000);

  const seen = JSON.parse(await get(MOCK + "/__seen"));
  /* identify calls by their system prompt — the mock's reply text mentions a
     title, so matching on reply text would confuse the two calls */
  const chatCall = seen.find((x) => /OPENCHAT FEATURE CATALOG/.test(String(((x.messages || []).find((m) => m.role === "system") || {}).content || "")));
  check("the chat turn reached the model", !!chatCall, "calls=" + seen.length);

  const sys = chatCall ? String((chatCall.messages.find((m) => m.role === "system") || {}).content || "") : "";
  check("system prompt carries PROJECT CONTEXT", /PROJECT CONTEXT/.test(sys));
  check("system prompt marks project context active", /Project context: active/.test(sys));
  check("system prompt carries the project name", /Acme Launch/.test(sys));
  check("system prompt carries the standing instructions", /senior editor/.test(sys));
  const all = chatCall ? JSON.stringify(chatCall.messages) : "";
  check("the turn carries the extracted file text", /warm, precise/.test(all));
  check("the turn carries the user's request", /launch announcement/.test(all));
  check("answer streamed into the thread", /used the project files/.test($("#threadInner").textContent));

  /* ---- the AI title call ---- */
  await wait(1800);
  const seen2 = JSON.parse(await get(MOCK + "/__seen"));
  const tc = seen2.find((x) => /You name a chat/.test(String(((x.messages || [])[0] || {}).content || "")));
  check("AI title call was made", !!tc, "calls=" + seen2.length);
  if (tc) {
    const tsys = String(tc.messages[0].content);
    check("title call carries project context", /PROJECT CONTEXT/.test(tsys));
    check("title prompt forbids copying project wording", /Never copy their wording/.test(tsys));
    check("title prompt says never name the project", /never name the project/.test(tsys));
    check("title call asks only for the title", /Reply with the title ONLY/.test(tsys));
  }
  check("chat took the AI title", chat.title === "Q3 pricing deck for Acme", chat.title);

  /* ---- isolation: a project chat is never a main chat ---- */
  click($$(".tab").find((t) => t.dataset.section === "chats"));
  check("project chat absent from main chats", $$("#list .chat-row").length === 0, "rows=" + $$("#list .chat-row").length);
  click($("#btnNew"));
  await wait(80);
  check("a main chat is still visible", $$("#list .chat-row").length === 1);

  /* ---- persistence ---- */
  const saved = JSON.parse(window.localStorage.getItem("openchat.v1") || "{}");
  check("project persisted with its files", saved.projects && saved.projects[0].files[0].name === "brand.txt");
  check("chat persisted inside the project", !!saved.chats && saved.chats.find((c) => c.id === chat.id).project === p.id);

  console.log(out.join("\n"));
  console.log("\nfails: " + fails + " | page errors: " + (errors.length ? errors.slice(0, 4).join(" | ") : "none"));
  shutdown(fails ? 1 : 0);
})().catch((e) => {
  console.log("THROW: " + (e && e.stack));
  shutdown(1);
});
