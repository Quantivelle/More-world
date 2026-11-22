/* ============================================================
   Graph, trace and evaluation — end to end, on the real app
   ============================================================
   Run: npm run test:graph:e2e   (needs jsdom)

   Boots the mock model and the real server, drives the real page, and asks
   the acceptance question the hard way: attach three documents, open the
   graph, send a summary question, then look at what the answer actually
   carries — a trace, and (only when the user opted in) a rating.

   Nothing here is a unit test of a helper: every assertion reads the DOM
   the user would see, or the request the mock model actually received.
*/
let JSDOM;
try { ({ JSDOM } = require("jsdom")); }
catch { console.log("skip  test-graph-e2e — jsdom is not installed"); console.log("      npm install --no-save jsdom@24"); process.exit(0); }
const fs = require("fs"), path = require("path"), http = require("http");
const { spawn } = require("child_process");
const ROOT = __dirname;
const APP = Number(process.env.GT_APP_PORT || 5431), MOCK = Number(process.env.GT_MOCK_PORT || 5432);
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
  c.stdout.on("data", () => {}); c.stderr.on("data", () => {});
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
  /* jsdom resolves dynamic import() against Node's cwd, not the page URL.
     Point every lazy bridge at a file:// URL; the modules themselves are the
     real ones in js/. */
  for (const f of ["graph", "trace", "evaluate", "compress"]) {
    src = src.split(`import("./js/${f}.js")`).join(`import("file://${ROOT}/js/${f}.js")`);
  }
  /* jsdom resolves every dynamic import() against Node's cwd, not the page
     URL. Rewrite every remaining relative import (docx.js, pdf.js, extract.js
     and friends) to a file:// URL, so the REAL modules run. */
  src = src.replace(/import\((["'])\.\/([\w/-]+\.js)\1\)/g, (m, q, f) => 'import("file://' + ROOT + '/' + f + '")');
  /* docx.js needs the browser: it fetches an https: template and the Node ESM
     loader refuses that protocol. Only the docx generator is replaced — the
     attach path, extraction, the trace code and the build-op wrapper under
     test all stay real. */
  src = src.split('import("file://' + ROOT + '/docx.js")').join('Promise.resolve({ generateDocxFromUrl: async () => ({ size: 4096 }) })');
  window.console.warn = (...a) => { if (String(a[0]).includes("doc-ops")) window.__lastDocErr = a.slice(1).join(" "); };
  window.eval(src);
  await wait(900);

  const OC = window.OpenChat, S = OC.S;
  const activeChat = () => S.chats.find((c) => c.id === S.activeChatId);
  S.models = [{ id: "mock/free", name: "Mock", ctx: 128000 }];
  S.settings.model = "mock/free";

  const out = [];
  let fails = 0;
  const check = (n, ok, extra = "") => { if (!ok) fails++; out.push((ok ? "ok   " : "FAIL ") + n + (ok ? "" : " — " + extra)); };
  const click = (el) => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));

  /* ---- the three documents from the acceptance test ------------------ */
  const FILES = [
    { name: "q3-report.pdf", text: "Quarterly Business Review — Q3\nRevenue: enterprise segment grew 34% to $12.4M across the northern region.\nEnterprise churn fell to 2.1% after the onboarding programme shipped.\nSegment outlook: enterprise renewal pipeline is $8.2M for Q4." },
    { name: "cost-review.pdf", text: "Cost Review — FY25\nEnterprise infrastructure spend reached $3.1M, up 9% year over year.\nSegment costs per enterprise account fell 4% after vendor consolidation.\nRevenue per enterprise seat improved from $410 to $455." },
    { name: "board-minutes.pdf", text: "Board Minutes — October\nRevenue is tracking ahead of plan; enterprise bookings exceed forecast.\nThe board asked for a segment-level view of enterprise margins in Q4.\nAction: prepare enterprise pricing review before the January meeting." },
  ].map((f) => ({ ...f, size: f.text.length, kind: "file", text: null, _text: f.text }));

  const chat = { id: "g1", title: "Board pack", created: Date.now(), updated: Date.now(), project: null, msgs: [] };
  S.chats.push(chat);
  S.activeChatId = chat.id;
  OC.__test.renderAll();
  await wait(120);

  /* attach them the way the app does: pending + envelope */
  chat.msgs.push({
    id: "u1", role: "user", created: Date.now(),
    content: "Summarise what these three documents say about the enterprise segment.",
    files: FILES.map((f) => ({ name: f.name, size: f.size, text: f._text })),
  });
  OC.__test.seedPending(FILES.map((f) => ({ name: f.name, size: f.size, kind: "file", text: f._text })));
  OC.__test.renderAll();
  await wait(120);

  /* ============================================================
     1. graph view — the real button, the real panel
     ============================================================ */
  const gbtn = doc.querySelector("#attGraph");
  check("the graph button is bound", !!gbtn && gbtn.dataset.bound === "1");
  /* a keyboard user must be able to reach it: opening the popover has to move
     focus into the popover rather than leaving it on the pill */
  if (gbtn) {
    click(doc.querySelector("#envelopeBtn"));
    await wait(80);
    const inside = doc.querySelector("#attPopover").contains(doc.activeElement);
    check("opening the popover moves focus inside it", inside, String(doc.activeElement && doc.activeElement.id));
    check("the graph button is reachable by focus", doc.activeElement === gbtn || doc.querySelector("#attPopover").contains(doc.activeElement));
  }
  const t0 = Date.now();
  if (gbtn) click(gbtn);
  let opened = 0;
  for (let i = 0; i < 120; i++) {
    if (doc.querySelector(".fg-topic") || doc.querySelector(".fg-empty")) break;
    await wait(25);
    opened = Date.now() - t0;
  }
  const gtxt = doc.body.textContent.replace(/\s+/g, " ");
  check("the graph panel opens", !!doc.querySelector(".fg-topics") || !!doc.querySelector(".fg-empty"));
  check("three files produce topics", doc.querySelectorAll(".fg-topic").length >= 2, String(doc.querySelectorAll(".fg-topic").length));
  check("the shared keyword is shown", /enterprise/i.test(gtxt));
  check("each topic names its files", doc.querySelectorAll(".fg-file").length >= 6, String(doc.querySelectorAll(".fg-file").length));
  check("the closest pair is named", /Closest pair:/.test(gtxt));
  check("the graph says it stayed on device", /on this device|nothing was uploaded/i.test(gtxt));
  const footer = (gtxt.match(/\d+ files · \d+ shared topic/) || [""])[0];
  check("the footer counts files and topics", !!footer, footer);
  out.push("     graph ready in " + (opened || "?") + " ms");

  /* the panel must be honest about what it could not read, and about
     duplicates, instead of implying the documents are unrelated */
  /* the fixtures keep their text in _text (it also rides on the message);
     the envelope wants `text`, exactly like a real extraction result */
  const pend = (files) => files.map((f) => ({ name: f.name, size: (f._text || f.text || "").length, kind: "file", text: f._text != null ? f._text : f.text }));
  const reopen = async (files, sel) => {
    const w = doc.querySelector("#sheetWrap");
    if (w) w.hidden = true;
    const b = doc.querySelector("#sheetBody");
    if (b) b.innerHTML = "";
    OC.__test.seedPending(pend(files));
    click(doc.querySelector("#attGraph"));
    for (let i = 0; i < 120; i++) { if (doc.querySelector(sel)) break; await wait(25); }
    return doc.body.textContent.replace(/\s+/g, " ");
  };
  const dupOnly = await reopen([FILES[0], FILES[0]], ".fg-empty");
  check("a document attached twice is called out, not counted twice", /duplicate attachment/i.test(dupOnly), dupOnly.slice(-160));
  const withDup = await reopen([FILES[0], FILES[1], FILES[0]], ".fg-topic");
  check("duplicates are ignored in a mixed set", /duplicate attachment/i.test(withDup));
  check("the duplicate does not invent a topic with itself", !/same file|itself/i.test(withDup));
  const cjk = await reopen([
    { ...FILES[0], name: "scan.pdf", _text: "企业营收增长 企业营收" },
    { ...FILES[1], name: "real.pdf" },
    { ...FILES[2], name: "two.pdf" },
  ], ".fg-topic");
  check("a file the graph cannot read is named", /Not read by the graph:/.test(cjk));
  check("the unreadable file is not silently called unrelated", !/read as unrelated/.test(cjk));
  /* pressing the button mid-extraction must not claim the files are unrelated */
  const waiting = await (async () => {
    const w = doc.querySelector("#sheetWrap"); if (w) w.hidden = true;
    const b = doc.querySelector("#sheetBody"); if (b) b.innerHTML = "";
    OC.__test.seedPending([
      { name: "slow.pdf", size: 900, kind: "file", text: null, ready: new Promise(() => {}) },
      { name: "slow2.pdf", size: 900, kind: "file", text: null, ready: new Promise(() => {}) },
    ]);
    click(doc.querySelector("#attGraph"));
    for (let i = 0; i < 120; i++) { if (doc.querySelector(".fg-empty")) break; await wait(25); }
    return doc.body.textContent.replace(/\s+/g, " ");
  })();
  check("a mid-extraction graph says it is still reading", /Still reading the files/.test(waiting), waiting.slice(-140));
  check("a mid-extraction graph does not call the files unrelated", !/read as unrelated/i.test(waiting));

  const allCJK = await reopen([
    { ...FILES[0], name: "x.pdf", _text: "企业营收增长" },
    { ...FILES[1], name: "y.pdf", _text: "企业营收增长" },
  ], ".fg-empty");
  check("a fully unreadable set says there is nothing to compare", /Nothing to compare yet/.test(allCJK));
  /* restore the real three for the send below */
  await reopen(FILES, ".fg-topic");

  /* close the sheet before the send */
  const closer = doc.querySelector("[data-sheet-close]") || doc.querySelector(".sheet .x, .sheet-close");
  if (closer) click(closer);
  else doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(150);

  /* ============================================================
     2. send — trace on the real path, rating only when opted in
     ============================================================ */
  await get(`http://127.0.0.1:${MOCK}/__reset`);
  const input = doc.querySelector("#input");
  input.value = "Summarise what these three documents say about the enterprise segment.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(3000);

  const answer = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  check("the answer arrived", !!answer && String(answer.content || "").length > 0);
  check("the answer carries a trace", !!answer && Array.isArray(answer.trace) && answer.trace.length > 0,
    answer && answer.trace ? String(answer.trace.length) : "none");
  if (answer && answer.trace) {
    out.push("     trace: " + answer.trace.map((s) => s.step + " " + s.ms + "ms").join(" → "));
    check("the trace names the steps it took", answer.trace.some((s) => /Prepare|Compress|Send|Answer/.test(s.step)));
    check("every trace step has a status", answer.trace.every((s) => ["ok", "skip", "fail"].includes(s.status)));
    check("the trace totals a real duration", answer.trace.every((s) => Number.isFinite(s.ms) && s.ms >= 0));
  }
  const tlink = doc.querySelector("[data-trace]");
  check("the answer shows a View trace link", !!tlink);
  if (tlink) {
    click(tlink);
    for (let i = 0; i < 80; i++) { if (doc.querySelector(".tr-row")) break; await wait(25); }
    check("the trace panel lists the steps", doc.querySelectorAll(".tr-row").length >= 2, String(doc.querySelectorAll(".tr-row").length));
    const ttxt = doc.body.textContent.replace(/\s+/g, " ");
    check("the trace panel totals the time", /\d+ steps · \d+ ms total/.test(ttxt), (ttxt.match(/\d+ steps[^.]*/) || [""])[0]);
    check("the trace panel says it stayed local", /on this device|your own key/i.test(ttxt));
    const c2 = doc.querySelector("[data-sheet-close]") || doc.querySelector(".sheet .x, .sheet-close");
    if (c2) click(c2); else doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    await wait(150);
  }

  /* the switch itself: a user has to be able to turn this on, and it has to
     survive the reload — a setting that resets is a setting that does not
     exist */
  doc.querySelector("#btnSettings")?.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  await wait(400);
  const evalSwitch = doc.querySelector("#swEval");
  check("settings offers the Rate answers switch", !!evalSwitch);
  if (evalSwitch) {
    check("the switch starts off", evalSwitch.getAttribute("aria-checked") === "false");
    click(evalSwitch);
    await wait(80);
    check("the switch turns on", S.settings.evaluate === true && evalSwitch.getAttribute("aria-checked") === "true");
    await wait(700); // the save is debounced by 400ms
    const stored = JSON.parse(window.localStorage.getItem("openchat.v1") || "{}");
    check("the choice is persisted", !!(stored.settings && stored.settings.evaluate === true));
    /* put it back so the "no grading call while off" check below is honest */
    click(evalSwitch);
    await wait(80);
    check("the switch turns back off", S.settings.evaluate === false);
  }
  const closeSet = doc.querySelector("[data-sheet-close]") || doc.querySelector(".sheet .x, .sheet-close");
  if (closeSet) click(closeSet); else doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
  await wait(200);

  /* rating is opt-in: with the default settings no grader call may happen */
  const seen1 = JSON.parse(await get(`http://127.0.0.1:${MOCK}/__seen`));
  check("evaluation is off by default in the settings", S.settings.evaluate === false, String(S.settings.evaluate));
  check("no grading call is made unless the user opts in", !seen1.some((c) => /grade one answer/i.test(JSON.stringify(c.messages))),
    "calls=" + seen1.length);
  const before = seen1.length;

  /* ============================================================
     3. opt in, send again, expect exactly one extra tiny call
     ============================================================ */
  S.settings.evaluate = true;
  await get(`http://127.0.0.1:${MOCK}/__reset`);
  input.value = "And what is the single biggest risk?";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(3500);

  const seen2 = JSON.parse(await get(`http://127.0.0.1:${MOCK}/__seen`));
  const grader = seen2.find((c) => /grade one answer/i.test(JSON.stringify(c.messages)));
  check("opting in triggers one grading call", !!grader, "calls=" + seen2.length + " (was " + before + ")");
  if (grader) {
    check("the grader is asked for a 1-5 score", /1 to 5/.test(JSON.stringify(grader.messages)));
    check("the grader sees the question", /biggest risk/i.test(JSON.stringify(grader.messages)));
  }
  const rated = [...chat.msgs].reverse().find((m) => m.role === "assistant" && m.rating);

  check("the answer stores its rating", !!rated && rated.rating.score >= 1 && rated.rating.score <= 5,
    rated ? JSON.stringify(rated.rating) : "no rating");
  const badge = doc.querySelector(".tr-rating");
  check("the rating is drawn next to the answer", !!badge, badge ? badge.textContent : "none");
  if (badge) {
    check("the badge shows five stars", badge.querySelectorAll("i").length === 5);
    check("the badge fills the right number", badge.querySelectorAll("i.on").length === Number(rated.rating.score),
      badge.querySelectorAll("i.on").length + " filled vs " + (rated && rated.rating.score));
    check("the badge names the score", new RegExp(rated.rating.score + "/5").test(badge.textContent), badge.textContent);
  }

  /* ============================================================
     3b. a grader that will not commit must not produce a badge
     ============================================================ */
  await get(`http://127.0.0.1:${MOCK}/__grader?bad`);
  await get(`http://127.0.0.1:${MOCK}/__reset`);
  const ratedBefore = chat.msgs.filter((m) => m.rating).length;
  input.value = "One more question, then stop.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(3500);

  const seen3 = JSON.parse(await get(`http://127.0.0.1:${MOCK}/__seen`));
  check("the ungradeable turn still made its grading call", seen3.some((c) => /grade one answer/i.test(JSON.stringify(c.messages))), "calls=" + seen3.length);
  const ratedAfter = chat.msgs.filter((m) => m.rating).length;
  check("a refusal is not turned into a score", ratedAfter === ratedBefore, "ratings " + ratedBefore + " → " + ratedAfter);
  const lastAns = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  check("the ungraded answer simply carries no rating", !!lastAns && !lastAns.rating, lastAns ? JSON.stringify(lastAns.rating) : "no answer");
  await get(`http://127.0.0.1:${MOCK}/__grader`);

  /* ============================================================
     2b. the graph through the REAL attach path, not a seeded list
     ============================================================
     Everything above uses seedPending(). That is exactly how a shortcut
     hides a broken feature: it skips the <input type=file> handler, the
     extraction promise and the envelope refresh. This block drives the real
     path with real File objects. */
  const realAttach = async (files) => {
    const captured = [];
    const realClick = window.HTMLInputElement.prototype.click;
    window.HTMLInputElement.prototype.click = function () {
      if (this.type === "file") captured.push(this);
      else realClick.call(this);
    };
    try {
      click(doc.querySelector("#btnAttach"));
      await wait(80);
    } finally {
      window.HTMLInputElement.prototype.click = realClick;
    }
    const inp = captured[captured.length - 1];
    if (!inp) return { ok: false, why: "no file input was created" };
    Object.defineProperty(inp, "files", { value: files, configurable: true });
    inp.onchange();
    /* wait for every extraction promise to settle */
    for (let i = 0; i < 200; i++) {
      const items = OC.__test.pending;
      if (items.length && items.every((it) => !it.ready || it.ready.settled === true)) break;
      await wait(25);
    }
    return { ok: true, items: OC.__test.pending.slice() };
  };

  const realFiles = [
    new window.File(["Revenue: enterprise segment grew 34% to $12.4M.\nEnterprise churn fell to 2.1%.\nSegment outlook is strong."], "real-q3.txt", { type: "text/plain" }),
    new window.File(["Enterprise infrastructure spend reached $3.1M.\nSegment costs per enterprise account fell 4%.\nRevenue per seat improved."], "real-cost.txt", { type: "text/plain" }),
    new window.File(["Revenue tracking ahead; enterprise bookings exceed forecast.\nSegment-level view of enterprise margins requested."], "real-board.txt", { type: "text/plain" }),
  ];
  const attached = await realAttach(realFiles);
  check("real attach: the file input was created and used", attached.ok, attached.why);
  if (attached.ok) {
    const items = attached.items;
    check("real attach: every attachment is tracked", items.length === 3, String(items.length));
    check("real attach: extraction produced text", items.filter((it) => String(it.text || "").trim().length > 20).length === 3,
      items.map((it) => String(it.text || "").length).join(","));
    check("real attach: every extraction promise settled", items.every((it) => it.ready && it.ready.settled === true),
      JSON.stringify(items.map((it) => ({ n: it.name, ready: !!it.ready, s: it.ready && it.ready.settled, t: String(it.text || "").length }))));
    check("real attach: the envelope is visible", !doc.querySelector("#envelope").hidden);
    doc.querySelectorAll("#sheetWrap").forEach((w) => (w.hidden = true));
    const b = doc.querySelector("#sheetBody"); if (b) b.innerHTML = "";
    click(doc.querySelector("#attGraph"));
    for (let i = 0; i < 120; i++) { if (doc.querySelector(".fg-topic") || doc.querySelector(".fg-empty")) break; await wait(25); }
    const rt = doc.body.textContent.replace(/\s+/g, " ");
    check("real attach: the graph opens with topics", doc.querySelectorAll(".fg-topic").length >= 2, String(doc.querySelectorAll(".fg-topic").length));
    check("real attach: the real file names appear", /real-q3\.txt/.test(rt) && /real-cost\.txt/.test(rt));
    check("real attach: no 'still reading' leak", !/Still reading the files/.test(rt));
    check("real attach: no 'no text' leak", !/No text to compare/.test(rt));
  }

  /* an attachment that really is empty must be named, not left hanging.
     Clear the previous set first: the empty case is only meaningful when the
     empty files are the whole list. */
  OC.__test.seedPending([]);
  await wait(60);
  const empty = await realAttach([new window.File([""], "blank.txt", { type: "text/plain" }),
                                  new window.File([""], "blank2.txt", { type: "text/plain" })]);
  if (empty.ok) {
    doc.querySelectorAll("#sheetWrap").forEach((w) => (w.hidden = true));
    const sb = doc.querySelector("#sheetBody"); if (sb) sb.innerHTML = "";
    click(doc.querySelector("#attGraph"));
    for (let i = 0; i < 120; i++) { if (doc.querySelector(".fg-empty")) break; await wait(25); }
    const et = doc.body.textContent.replace(/\s+/g, " ");
    check("an empty file is named, not 'still reading'", !/Still reading the files/.test(et), et.slice(-120));
    check("an empty file says there is no text", /No text to compare/.test(et), et.slice(-150));
    check("the empty file is named in the message", /blank\.txt/.test(et));
  }
  /* restore the accepted three for the send below */
  OC.__test.seedPending(FILES.map((f) => ({ name: f.name, size: f.size, kind: "file", text: f._text })));

  /* ============================================================
     3b. the graph AFTER sending
     ============================================================
     Sending clears the attachment list, so the popover — and the Graph view
     button with it — disappears exactly when a summary question has been
     asked. The files ride on the sent message, so its row carries the link. */
  const sentUser = chat.msgs.find((m) => m.role === "user" && Array.isArray(m.files) && m.files.length);
  check("a sent turn keeps its file text", !!(sentUser && sentUser.files.some((f) => String(f.text || "").trim())),
    sentUser ? String(sentUser.files.length) : "no user msg");
  const fgLink = doc.querySelector("[data-fg]");
  check("the sent message offers the graph", !!fgLink);
  if (fgLink) {
    /* the previous sheet's body is still in the DOM; clear it or the wait
       loop matches yesterday's topics and reports a false pass/fail */
    const w0 = doc.querySelector("#sheetWrap"); if (w0) w0.hidden = true;
    const b0 = doc.querySelector("#sheetBody"); if (b0) b0.innerHTML = "";
    click(fgLink);
    for (let i = 0; i < 120; i++) { if (doc.querySelector(".fg-topic") || doc.querySelector(".fg-empty")) break; await wait(25); }
    const ft = doc.body.textContent.replace(/\s+/g, " ");
    check("the post-send graph renders topics", doc.querySelectorAll(".fg-topic").length >= 2, String(doc.querySelectorAll(".fg-topic").length));
    check("the post-send graph names the real files", /q3-report\.pdf/.test(ft), ft.slice(-120));
    check("the post-send graph is not empty-state noise", !/Not enough files yet|Still reading/.test(ft));
    const c3 = doc.querySelector("[data-sheet-close]") || doc.querySelector(".sheet .x, .sheet-close");
    if (c3) click(c3); else doc.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape" }));
    await wait(120);
  }
  check("a turn with no files offers no graph link", (() => {
    const empty = chat.msgs.find((m) => m.role === "user" && (!m.files || !m.files.length));
    return !empty || !doc.querySelector('[data-fg="' + empty.id + '"]');
  })());

  /* ============================================================
     3c. a late rating must not destroy a live answer
     ============================================================ */
  /* The rating call finishes after the answer is on screen. If the user has
     already sent their next question, a full re-render at that moment would
     empty the thread and throw away the answer currently streaming into it. */
  const liveChat = activeChat();
  const streaming = { id: "live-" + Date.now(), role: "assistant", content: "half an answer", created: Date.now() };
  liveChat.msgs.push(streaming);
  OC.__test.renderAll();
  await wait(120);
  const liveNode = doc.querySelector('[data-id="' + streaming.id + '"]');
  check("the streaming answer is on screen", !!liveNode);
  const firstRated = chat.msgs.find((m) => m.role === "assistant" && m.rating);
  if (firstRated && liveNode) {
    firstRated.rating = { score: 5, why: "great" };
    OC.__test.paintMeta(firstRated);
    await wait(80);
    check("a late rating leaves the streaming node untouched", doc.querySelector('[data-id="' + streaming.id + '"]') === liveNode);
    const liveTxt = doc.querySelector('[data-id="' + streaming.id + '"] .body').textContent;
    check("a late rating leaves the streaming text intact", /half an answer/.test(liveTxt), liveTxt.slice(0, 40));
    const firstNode = doc.querySelector('[data-id="' + firstRated.id + '"] .tr-rating');
    check("a late rating still updates its own badge", !!firstNode && /5\/5/.test(firstNode.textContent), firstNode ? firstNode.textContent : "none");
  }
  /* clean the synthetic turn out again */
  liveChat.msgs = liveChat.msgs.filter((m) => m.id !== streaming.id);
  OC.__test.renderAll();
  await wait(120);

  /* the finished answer's trace must still be usable after all that */
  const stillLinked = doc.querySelector("[data-trace]");
  check("the trace link survives a repaint", !!stillLinked);

  /* ============================================================
     3d. a document-building turn: the trace must include the build,
         and the finished card must survive
     ============================================================ */
  await get(`http://127.0.0.1:${MOCK}/__reply?doc`);
  await get(`http://127.0.0.1:${MOCK}/__reset`);
  input.value = "Build me a Word summary of the enterprise segment.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(5000);

  const docAns = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  check("doc turn: the answer arrived", !!docAns && String(docAns.content || "").length >= 0);
  check("doc turn: a file was actually built", !!(docAns && docAns.doc && docAns.doc.filename),
    docAns && docAns.doc ? docAns.doc.filename : "no doc | content=" + JSON.stringify(String(docAns && docAns.content).slice(0, 160)) + " | err=" + JSON.stringify(window.__lastDocErr || "") + " | steps=" + JSON.stringify((docAns && docAns.steps || []).slice(-2).map((x) => ({k:x.kind,t:String(x.text||"").slice(0,120)}))));
  const docNode = docAns && doc.querySelector('[data-id="' + docAns.id + '"]');
  check("doc turn: the card is on screen", !!(docNode && docNode.querySelector("[data-doc-card]")));
  check("doc turn: the trace link is present", !!(docNode && docNode.querySelector("[data-trace]")));
  if (docAns && docAns.trace) {
    const steps = docAns.trace.map((s) => s.step);
    out.push("     doc trace: " + steps.join(" → "));
    check("doc turn: the trace records the build step", steps.some((s) => /Build document|Document/.test(s)), steps.join(","));
    check("doc turn: the build step is timed", docAns.trace.some((s) => /Build document/.test(s.step) && s.ms >= 0));
    check("doc turn: the build step succeeded", docAns.trace.filter((s) => /Build document|Document/.test(s.step)).every((s) => s.status === "ok"),
      JSON.stringify(docAns.trace.filter((s) => /Build/.test(s.step))));
  } else {
    check("doc turn: the trace records the build step", false, "no trace");
  }
  await get(`http://127.0.0.1:${MOCK}/__reply`);

  /* ============================================================
     3d2. a failed turn still explains itself
     ============================================================
     The trace matters most when something went wrong, so a 500 from upstream
     must still produce a trace with a failed step — and must not attempt a
     rating on an answer that does not exist. */
  await get(`http://127.0.0.1:${MOCK}/__fail?on`);
  input.value = "This one must fail.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(3000);
  await get(`http://127.0.0.1:${MOCK}/__fail?off`);
  const failedAns = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  check("failed turn: it is marked as an error", !!(failedAns && failedAns.error));
  check("failed turn: it still carries a trace", !!(failedAns && failedAns.trace && failedAns.trace.length));
  if (failedAns && failedAns.trace) {
    check("failed turn: the answer step is recorded as failed",
      failedAns.trace.some((x) => /Answer/.test(x.step) && x.status === "fail"),
      JSON.stringify(failedAns.trace.map((x) => x.step + ":" + x.status)));
    check("failed turn: the steps before it are still ok",
      failedAns.trace.some((x) => /Prepare|Send/.test(x.step) && x.status === "ok"));
  }
  check("failed turn: no rating is invented for a failed answer", !!(failedAns && !failedAns.rating));
  check("failed turn: the trace link is still offered",
    !!(failedAns && doc.querySelector('[data-trace="' + failedAns.id + '"]')));

  /* ============================================================
     3e. everything survives a reload
     ============================================================
     The trace and the rating are stored on the message, so a reload must
     bring both back — and the graph must still open from the sent message,
     which is the whole point of putting the link there. */
  await (async function () {
    window.OpenChat.__test.saveNow ? window.OpenChat.__test.saveNow() : null;
    const stored = JSON.parse(window.localStorage.getItem("openchat.v1") || "{}");
    const live = stored.chats && stored.chats.find((c) => c.id === chat.id);
    /* look for the message that actually carries each field — the thread has
       several answers and only the graded one has a rating */
    const withTrace = live && live.msgs.find((m) => m.role === "assistant" && m.trace && m.trace.length);
    const withRating = live && live.msgs.find((m) => m.role === "assistant" && m.rating && m.rating.score);
    check("reload: the trace is written to storage", !!withTrace);
    /* The rating is written through rather than debounced, so a quick tab
       close can never drop it. Proved behaviourally: grade one answer, then
       read the store immediately (well inside the 400 ms debounce) and the
       rating must already be there. A source grep cannot show that and broke
       the moment a line was added between the assignment and the save. */
    const stamp = Date.now().toString(36);
    const probeChat = S.chats[0];
    const probe = { id: "probe" + stamp, role: "assistant", created: 1, content: "probe answer", trace: [{ step: "Answer", detail: "", status: "ok", ms: 1 }] };
    probeChat.msgs.push(probe);
    probe.rating = { score: 5, why: "probe" };
    /* the same write-through the grader uses */
    window.OpenChat.__test.save();
    await wait(20);
    let immediate = null;
    try { immediate = JSON.parse(window.localStorage.getItem("openchat.v1") || "null"); } catch {}
    const probeStored = immediate && immediate.chats
      ? immediate.chats.flatMap((c) => c.msgs || []).find((m) => m.id === probe.id)
      : null;
    check("reload: a rating reaches storage within the debounce window", !!(probeStored && probeStored.rating && probeStored.rating.score === 5),
      probeStored ? JSON.stringify(probeStored.rating) : "not stored at all");
    /* remove the probe so the rest of the checks see the real thread */
    const pi = probeChat.msgs.indexOf(probe);
    if (pi >= 0) probeChat.msgs.splice(pi, 1);
    window.OpenChat.__test.save();
    await wait(20);
    check("reload: the rating is written to storage", !!withRating,
      live ? live.msgs.map((m) => (m.rating ? m.rating.score : "-")).join("") : "no chats");
    check("reload: the trace carries its steps", !!(withTrace && withTrace.trace.some((s) => s.step)));
    const usr = live && live.msgs.find((m) => m.role === "user" && m.files && m.files.length);
    check("reload: file text is written to storage", !!(usr && usr.files.some((f) => String(f.text || "").trim())));
  })();

  /* ============================================================
     3e1. the whole feature is operable from the keyboard
     ============================================================
     Escape on the attachment popover used to close it and then force focus
     into the composer, overriding the return-to-pill behaviour, so a keyboard
     user lost their place. */
  OC.__test.seedPending([
    { name: "k1.txt", size: 9, kind: "file", text: "enterprise revenue" },
    { name: "k2.txt", size: 9, kind: "file", text: "enterprise cost" },
  ]);
  /* start from a known state: an earlier block may have left it open, and a
     click on the pill toggles, so clicking an already-open popover closes it */
  const kEnv = doc.querySelector("#envelope");
  if (kEnv.classList.contains("open")) {
    doc.activeElement && doc.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await wait(60);
  }
  const kPill = doc.querySelector("#envelopeBtn");
  kPill.focus();
  kPill.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await wait(80);
  check("keyboard: the popover opens and moves focus inside",
    doc.querySelector("#envelope").classList.contains("open") && doc.querySelector("#envelope").contains(doc.activeElement),
    (doc.activeElement && (doc.activeElement.id || doc.activeElement.tagName)) || "nowhere");
  const kPillKept = kPill;
  /* an earlier sheet may still be mounted, and closing a sheet blurs its
     active element — that would clear the focus this block is proving */
  doc.querySelector("#sheetWrap").hidden = true;
  doc.querySelector("#sheetBody").innerHTML = "";
  doc.activeElement && doc.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(60);
  const kPill2 = doc.querySelector("#envelopeBtn");
  if (!doc.querySelector("#envelope").classList.contains("open")) {
    kPill2.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
    await wait(80);
  }
  doc.querySelector("#attGraph").focus();
  doc.activeElement.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(100);
  check("keyboard: Escape closes the popover", !doc.querySelector("#envelope").classList.contains("open"));
  check("keyboard: Escape puts focus back on the pill", doc.activeElement === doc.querySelector("#envelopeBtn"),
    doc.activeElement && (doc.activeElement.id || doc.activeElement.tagName));
  check("keyboard: Escape does not steal focus into the composer", doc.activeElement !== doc.querySelector("#input"));

  /* the sheet the trace and graph open into closes on Escape too */
  OC.__test.openTracePanel([{ step: "Send", detail: "to the model", status: "ok", ms: 4 }]);
  await wait(80);
  check("keyboard: the trace sheet opens", !doc.querySelector("#sheetWrap").hidden);
  window.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await wait(80);
  check("keyboard: Escape closes the sheet", doc.querySelector("#sheetWrap").hidden);
  doc.querySelector("#sheetWrap").hidden = true;
  doc.querySelector("#sheetBody").innerHTML = "";

  /* ============================================================
     3e2. a deck that is built, and a deck that fails
     ============================================================
     A slides build can THROW before it returns anything, and the catch used
     to swallow it, so the trace showed four steps and no sign the deck was
     never built. A correct semantic deck was also thrown away: any ```pptx
     fence counted as the retired format, including the one the retry prompt
     asks for. */
  await get(`http://127.0.0.1:${MOCK}/__reply?pptx`);
  input.value = "Build a deck please.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(6000);
  const deckAns = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  const deckSpan = deckAns && deckAns.trace && deckAns.trace.find((x) => /slides/i.test(x.step));
  check("deck: a semantic pptx reply is built, not rejected as retired format", !!deckSpan && deckSpan.status === "ok",
    deckSpan ? deckSpan.step + ":" + deckSpan.status : "no slides span");
  check("deck: the span names the file", !!deckSpan && /\.pptx$/.test(String(deckSpan.detail || "")), deckSpan && deckSpan.detail);
  check("deck: the prose is not duplicated by the retry",
    !/^(\s*)([\s\S]{10,})\2/.test(String(deckAns.content || "")), JSON.stringify(String(deckAns.content || "").slice(0, 50)));

  /* now a deck the builder rejects: the failure must be visible */
  await get(`http://127.0.0.1:${MOCK}/__reply?pptx-bad`);
  input.value = "Build a broken deck.";
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
  doc.querySelector("#composer").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  await wait(7000);
  const badAns = [...chat.msgs].reverse().find((m) => m.role === "assistant");
  const badSpan = badAns && badAns.trace && badAns.trace.find((x) => /slides/i.test(x.step));
  check("deck: a slides build that throws is recorded", !!badSpan, badSpan ? JSON.stringify(badSpan) : "no slides span at all");
  check("deck: it is recorded as failed", !!badSpan && badSpan.status === "fail", badSpan && badSpan.status);
  check("deck: the span carries the real reason", !!badSpan && /slide|div|presentation/i.test(String(badSpan.detail || "")), badSpan && badSpan.detail);
  check("deck: the answer survives the failed build", !!badAns && String(badAns.content || "").length > 10);
  await get(`http://127.0.0.1:${MOCK}/__reply?plain`);

  /* ============================================================
     3f. a full disk never costs the conversation
     ============================================================
     The feature stores the extracted text of every attachment inside the
     chat (up to 120k characters each), so a few long documents can fill the
     browser's storage on their own. Saving used to stop shrinking at one
     chat, so a single oversized conversation saved NOTHING — losing the
     settings, the projects and every rating too. */
  const fill = () => {
    const big = [];
    for (let t = 0; t < 20; t++) {
      big.push({ id: "bu" + t, role: "user", created: 1, content: "q " + t,
        files: [1, 2, 3].map((k) => ({ name: "f" + t + k, kind: "pdf", text: "enterprise revenue margin ".repeat(4300) })) });
      big.push({ id: "ba" + t, role: "assistant", created: 1, content: "answer ".repeat(100),
        trace: [{ step: "Prepare", detail: "", status: "ok", ms: 0 }], rating: { score: 4, why: "ok" } });
    }
    return big;
  };
  const bigChat = { id: "bigc", title: "Big", titled: true, created: 1, updated: 1, msgs: fill() };
  const savedChats = chat.msgs.slice();
  const savedChatsAll = window.OpenChat.S.chats.slice();
  window.OpenChat.S.chats = [bigChat];
  window.OpenChat.S.activeChatId = "bigc";
  window.OpenChat.__test.save();
  await new Promise((r) => setTimeout(r, 150));
  const storedRaw = window.localStorage.getItem("openchat.v1");
  check("storage: an oversized chat still stores something", !!storedRaw && storedRaw.length > 0);
  if (storedRaw) {
    let st = null;
    try { st = JSON.parse(storedRaw); } catch {}
    check("storage: the stored payload parses", !!st);
    if (st) {
      check("storage: the newest chat is kept", st.chats.length >= 1, String(st.chats.length));
      const kept = st.chats[st.chats.length - 1];
      check("storage: the conversation is not empty", kept.msgs.length > 0, String(kept.msgs.length));
      check("storage: ratings survive a full disk", kept.msgs.some((m) => m.rating), String(kept.msgs.filter((m) => m.rating).length) + " rated");
      check("storage: traces survive a full disk", kept.msgs.some((m) => m.trace), String(kept.msgs.filter((m) => m.trace).length) + " with a trace");
      check("storage: settings survive a full disk", !!(st.settings && st.settings.evaluate === true));
      check("storage: the attachment text is what gets dropped", kept.msgs.every((m) => !(m.files || []).some((f) => f && String(f.text || "").length > 2000)));
      check("storage: the payload actually fits the budget", storedRaw.length <= 1.1 * 1024 * 1024 + 4096, (storedRaw.length / 1024).toFixed(0) + " KB");
    }
  }
  /* put the real state back so the rest of the run is unaffected */
  window.OpenChat.S.chats = savedChatsAll;
  chat.msgs = savedChats;
  window.OpenChat.S.activeChatId = chat.id;
  window.OpenChat.__test.save();
  await new Promise((r) => setTimeout(r, 200));

  /* ============================================================
     4. the UI is still intact
     ============================================================ */
  const thread = doc.querySelector("#threadInner");
  const asks = thread.querySelectorAll(".msg").length;
  check("the thread still renders every message", asks >= 4, String(asks));
  check("the composer is still usable", !!doc.querySelector("#input") && !doc.querySelector("#input").disabled);
  check("the attachment row is still there", !!doc.querySelector("#attList"));
  check("nothing threw during the run", !window.OpenChat.extractError);

  console.log(out.join("\n"));
  console.log("\n" + (out.length - fails) + " passed, " + fails + " failed");
  done(fails ? 1 : 0);
})().catch((e) => {
  console.log("THROW: " + (e && e.stack));
  done(1);
});
