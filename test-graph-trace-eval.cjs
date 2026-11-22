#!/usr/bin/env node
/* ============================================================
   Graph, trace and evaluation — the tests
   ============================================================
   Run: npm run test:graph

   Covers the three features a planner asked for on top of the existing
   attachment pipeline:

     graph  keyword co-occurrence across attached files, as plain data
     trace  an in-memory log of what one answer actually did
     eval   a 1-5 quality rating from one extra model call (opt-in)

   The hard requirements the tests defend: graph and trace must stay under
   50ms, nothing may touch the network or a canvas, and a missing rating is
   always preferred to a wrong one.
*/
const path = require("path");
const { pathToFileURL } = require("url");
const fs = require("fs");

const ROOT = __dirname;
const url = (f) => pathToFileURL(path.join(ROOT, "js", f)).href;

let pass = 0;
let fail = 0;
const out = [];
function check(name, ok, extra = "") {
  if (ok) pass += 1;
  else fail += 1;
  out.push((ok ? "ok   " : "FAIL ") + name + (ok || !extra ? "" : " — " + extra));
}
function section(title) {
  out.push("\n— " + title + " " + "—".repeat(Math.max(0, 58 - title.length)));
}

/* ---- fixtures ------------------------------------------------------- */

const FILES = [
  {
    name: "q3-report.pdf",
    text: [
      "Quarterly Business Review — Q3",
      "Revenue: enterprise segment grew 34% to $12.4M across the northern region.",
      "Enterprise churn fell to 2.1% after the onboarding programme shipped.",
      "Segment outlook: enterprise renewal pipeline is $8.2M for Q4.",
    ].join("\n"),
  },
  {
    name: "cost-review.pdf",
    text: [
      "Cost Review — FY25",
      "Enterprise infrastructure spend reached $3.1M, up 9% year over year.",
      "Segment costs per enterprise account fell 4% after vendor consolidation.",
      "Revenue per enterprise seat improved from $410 to $455.",
    ].join("\n"),
  },
  {
    name: "board-minutes.pdf",
    text: [
      "Board Minutes — October",
      "Revenue is tracking ahead of plan; enterprise bookings exceed forecast.",
      "The board asked for a segment-level view of enterprise margins in Q4.",
      "Action: prepare enterprise pricing review before the January meeting.",
    ].join("\n"),
  },
];

const ONE_FILE = [{ name: "solo.pdf", text: "Revenue grew. Enterprise grew. Revenue again." }];

(async () => {
  const G = await import(url("graph.js"));
  const T = await import(url("trace.js"));
  const E = await import(url("evaluate.js"));

  /* ============================================================
     1. graph — shape, topics, and the ties between files
     ============================================================ */
  section("graph");

  const g = G.fgBuild(FILES);
  check("graph: returns an object", g && typeof g === "object");
  check("graph: no throw on empty input", (() => { try { G.fgBuild([]); return true; } catch { return false; } })());
  check("graph: empty input is reported as insufficient", G.fgBuild([]).insufficient === true);
  check("graph: one file is insufficient (a graph needs two)", G.fgBuild(ONE_FILE).insufficient === true);
  check("graph: three files produce a graph", g.insufficient === false);

  check("graph: every topic names the files it ties", Array.isArray(g.topics) && g.topics.length > 0);
  const ent = g.topics.find((t) => t.word === "enterprise");
  check("graph: 'enterprise' is a shared topic", !!ent, "topics=" + g.topics.map((t) => t.word).join(","));
  check("graph: 'enterprise' ties all three files", !!ent && ent.files.length === 3, ent ? ent.files.join("+") : "none");
  const rev = g.topics.find((t) => t.word === "revenue");
  check("graph: 'revenue' is also shared", !!rev && rev.files.length >= 2);
  check("graph: topics are sorted by how much they tie", g.topics.every((t, i, a) => i === 0 || a[i - 1].files.length >= t.files.length));

  check("graph: topics only list keywords seen in 2+ files", g.topics.every((t) => t.files.length >= 2));
  check("graph: node list covers the files", Array.isArray(g.nodes) && g.nodes.length >= 2);
  check("graph: edge weights are positive", Array.isArray(g.edges) && g.edges.every((e) => e.weight >= 1));
  check("graph: edges name two real files", g.edges.every((e) => FILES.some((f) => f.name === e.a) && FILES.some((f) => f.name === e.b)));
  check("graph: no self-edges", g.edges.every((e) => e.a !== e.b));

  /* stopwords and noise must never become topics */
  const noisy = G.fgKeywordsOf("The and for with that this from have will your about their there which would could should been they were");
  check("graph: stopwords are filtered out", noisy.length === 0, noisy.join(","));
  check("graph: short words are filtered out", !G.fgKeywordsOf("cat dog sun run").includes("cat"));

  /* a document attached twice is one document — it must never produce an
     edge from a file to itself, or a "shared topic" with itself */
  const dupe = G.fgBuild([FILES[0], FILES[0]]);
  check("graph: an exact duplicate is deduplicated", dupe.insufficient === true && dupe.duplicates === 1, JSON.stringify({ ins: dupe.insufficient, dup: dupe.duplicates }));
  const sameName = G.fgBuild([
    { name: "same.pdf", text: "revenue growth enterprise margin" },
    { name: "same.pdf", text: "cost control headcount enterprise" },
  ]);
  check("graph: same-named but different files are both kept", sameName.nodes.length === 2 && !sameName.insufficient);
  check("graph: no edge ever joins a file to itself", sameName.edges.every((e) => e.aId !== e.bId), JSON.stringify(sameName.edges));
  check("graph: three files never self-pair", G.fgBuild(FILES).edges.every((e) => e.aId !== e.bId));

  /* a script the tokeniser cannot segment must be reported, not treated as
     evidence that the documents are unrelated */
  const unread = G.fgBuild([
    { name: "scan.pdf", text: "企业营收增长 企业营收" },
    { name: "real.pdf", text: "revenue growth enterprise" },
    { name: "two.pdf", text: "revenue growth enterprise" },
  ]);
  check("graph: an unreadable file is named", Array.isArray(unread.unreadable) && unread.unreadable.includes("scan.pdf"), JSON.stringify(unread.unreadable));
  check("graph: readable files still produce topics", unread.topics.length > 0);
  check("graph: a fully unreadable set is not called 'unrelated'", (() => {
    const all = G.fgBuild([{ name: "a.pdf", text: "企业营收 企业营收" }, { name: "b.pdf", text: "企业营收 企业营收" }]);
    return all.topics.length === 0 && all.unreadable.length === 2;
  })());

  /* a heading outranks a word repeated in prose */
  const weighted = G.fgKeywordsOf("Quarterly Revenue Summary\n\nrevenue revenue revenue");
  check("graph: a heading word outranks repeated prose", weightOf(weighted, "quarterly") >= weightOf(weighted, "revenue"), JSON.stringify(weighted));

  function weightOf(list, w) {
    const hit = (list || []).find((x) => (typeof x === "string" ? x === w : x.word === w));
    return hit ? (typeof hit === "string" ? 1 : hit.weight) : 0;
  }

  /* ============================================================
     2. graph — the performance requirement
     ============================================================ */
  section("graph perf (≤50ms)");

  const big = Array.from({ length: 40 }, (_, i) => ({
    name: "file-" + i + ".pdf",
    text: FILES.map((f) => f.text).join("\n").repeat(6),
  }));
  /* Two measurements, because they answer different questions. A cold build
     pays to warm the stem cache once for the whole session; every later build
     is what the user actually experiences. Budgeting only the cold number
     would mean either a slower stemmer or a threshold that hides a real
     regression, so both are asserted. */
  const cold0 = Date.now();
  G.fgBuild(big);
  const coldMs = Date.now() - cold0;
  const t0 = Date.now();
  const gb = G.fgBuild(big);
  const graphMs = Date.now() - t0;
  check("graph perf: 40 large files build under 50ms once warm", graphMs <= 50, graphMs + "ms");
  check("graph perf: a cold build (first of the session) stays under 150ms", coldMs <= 150, coldMs + "ms");
  check("graph perf: the big build still finds topics", gb.topics.length > 0);

  /* ============================================================
     3. trace — the step log
     ============================================================ */
  section("trace");

  const tr = T.traceStart();
  check("trace: starts empty", tr.spans.length === 0);
  T.traceSpan(tr, "Prepare", "3 messages", "ok", 4);
  T.traceSpan(tr, "Compress", "2 turns shortened", "ok", 12);
  T.traceSpan(tr, "Send", "to the model", "ok", 0);
  T.traceSpan(tr, "Answer", "1800 chars", "ok", 940);
  check("trace: records every span", tr.spans.length === 4);
  check("trace: spans carry step, detail, status, ms", tr.spans.every((s) => typeof s.step === "string" && typeof s.detail === "string" && ["ok", "skip", "fail"].includes(s.status) && Number.isFinite(s.ms)));
  check("trace: an unknown status becomes ok", (() => { const t = T.traceStart(); T.traceSpan(t, "x", "", "banana", 1); return t.spans[0].status === "ok"; })());
  check("trace: total adds the spans", T.traceTotal(tr) === 956, String(T.traceTotal(tr)));
  check("trace: the summary reads as plain English", /4 steps · 956 ms/.test(T.traceSummary(tr)), T.traceSummary(tr));

  /* the real send path may omit ms; the span then measures itself */
  const timed = T.traceStart();
  await new Promise((r) => setTimeout(r, 12));
  T.traceSpan(timed, "Auto", "");
  check("trace: omitted ms is measured, not zero", timed.spans[0].ms >= 8, timed.spans[0].ms + "ms");

  /* traceDo times a real call */
  const done = T.traceStart();
  await T.traceDo(done, "Compress", "engine", async () => { await new Promise((r) => setTimeout(r, 8)); return 1; });
  check("traceDo: records a completed span", done.spans.length === 1 && done.spans[0].status === "ok");
  check("traceDo: measures the call", done.spans[0].ms >= 4, done.spans[0].ms + "ms");

  const boom = T.traceStart();
  let threw = false;
  try { await T.traceDo(boom, "Fail", "x", async () => { throw new Error("nope"); }); } catch { threw = true; }
  check("traceDo: rethrows so callers still behave", threw);
  check("traceDo: records the failure", boom.spans.length === 1 && boom.spans[0].status === "fail");

  /* the cap protects a runaway loop */
  const flood = T.traceStart();
  for (let i = 0; i < 200; i++) T.traceSpan(flood, "s" + i, "", "ok", 1);
  check("trace: spans are capped", flood.spans.length === T.TRACE_MAX_SPANS, String(flood.spans.length));

  /* freezing is what gets stored on the message, and it must be plain data */
  const frozen = T.traceFreeze(tr);
  check("trace: freeze keeps the steps", Array.isArray(frozen) && frozen.length === 4);
  check("trace: freeze drops internal timers", frozen.every((s) => !("at" in s) && !("end" in s)));
  check("trace: freeze of an empty trace is null", T.traceFreeze(T.traceStart()) === null);
  check("trace: freeze never throws on junk", T.traceFreeze(null) === null && T.traceFreeze({}) === null);
  check("trace: frozen data is JSON-safe", (() => { try { JSON.parse(JSON.stringify(frozen)); return true; } catch { return false; } })());

  const tf0 = Date.now();
  const spanTr = T.traceStart();
  for (let i = 0; i < 60; i++) T.traceSpan(spanTr, "s", "d", "ok", 1);
  const traceMs = Date.now() - tf0;
  check("trace perf: 60 spans under 50ms", traceMs <= 50, traceMs + "ms");

  /* ============================================================
     4. evaluation — the rubric and the parser
     ============================================================ */
  section("evaluation");

  const msgs = E.evalMessages({ question: "How did enterprise revenue move?", answer: "It grew 34% to $12.4M.", context: "Q3 review" });
  check("eval: builds a two-message request", Array.isArray(msgs) && msgs.length === 2);
  check("eval: the rubric is the system turn", msgs[0].role === "system" && /1 to 5/.test(msgs[0].content));
  check("eval: the question reaches the grader", /How did enterprise revenue move\?/.test(msgs[1].content));
  check("eval: the answer reaches the grader", /\$12\.4M/.test(msgs[1].content));
  check("eval: context is optional", E.evalMessages({ question: "q", answer: "a" })[1].content.includes("QUESTION:"));

  const longCtx = E.evalMessages({ question: "q", answer: "a", context: "x".repeat(50000) });
  check("eval: context is capped", longCtx[1].content.length < 20000, String(longCtx[1].content.length));

  check("eval: parses the canonical line", (() => { const r = E.evalParse("SCORE: 5 | WHY: fully answers"); return r && r.score === 5 && r.why === "fully answers"; })());
  check("eval: parses a lowercase score", E.evalParse("score: 3 | why: partial").score === 3);
  check("eval: parses a bare n/5", E.evalParse("4/5 good").score === 4);
  check("eval: parses 1 and 5 as the bounds", E.evalParse("SCORE: 1 | WHY: wrong").score === 1 && E.evalParse("SCORE: 5 | WHY: complete").score === 5);
  check("eval: refuses 0", E.evalParse("SCORE: 0 | WHY: bad") === null);
  check("eval: refuses 6", E.evalParse("SCORE: 6 | WHY: great") === null);
  check("eval: refuses a refusal", E.evalParse("I cannot grade this") === null);
  check("eval: refuses empty output", E.evalParse("") === null && E.evalParse(null) === null);
  check("eval: refuses prose with no score", E.evalParse("The answer looks fine to me overall.") === null);

  /* why must stay short and clean, since it rides in a tooltip */
  const why = E.evalParse("SCORE: 4 | WHY: " + "very long reason ".repeat(10));
  check("eval: the reason is truncated", why && why.why.length <= 40, why ? String(why.why.length) : "null");
  check("eval: trailing punctuation is stripped", E.evalParse("SCORE: 4 | WHY: mostly right.").why === "mostly right");

  check("eval: labels 1..5", [1, 2, 3, 4, 5].every((n) => E.evalLabel(n) === n + "/5"));
  check("eval: labels junk as empty", E.evalLabel(0) === "" && E.evalLabel(9) === "" && E.evalLabel("x") === "");

  /* ============================================================
     5. the constraints a reviewer cares about
     ============================================================ */
  section("constraints");

  const src = (f) => fs.readFileSync(path.join(ROOT, "js", f), "utf8");
  /* comments are allowed to name the things we refuse to use — only real
     code counts, so strip block and line comments before scanning */
  const codeOnly = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  for (const f of ["graph.js", "trace.js", "evaluate.js"]) {
    const s = src(f);
    const code = codeOnly(s);
    check("constraint: " + f + " imports nothing", !/\bimport\s+[^(]/.test(code) && !/require\s*\(/.test(code));
    check("constraint: " + f + " has no network call", !/\bfetch\s*\(|XMLHttpRequest|WebSocket/.test(code));
    check("constraint: " + f + " uses no canvas or WebGL", !/getContext|WebGL|<canvas|OffscreenCanvas/i.test(code));
    check("constraint: " + f + " ships the MIT header", /First-party, MIT/.test(s));
  }
  const evalSrc = src("evaluate.js");
  check("constraint: evaluation documents why it is opt-in", /opt-in/.test(evalSrc));

  const appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  check("wiring: evaluation is off unless the user turns it on", /evaluate:\s*false/.test(appSrc));
  check("wiring: the rating call is guarded by the setting", /S\.settings\.evaluate/.test(appSrc));
  check("wiring: the trace is frozen onto the message", /assistant\.trace\s*=\s*traceFreeze/.test(appSrc));
  check("wiring: the graph opens from the attachment popover", /attGraph/.test(appSrc));
  check("wiring: the trace panel renders the frozen spans", /function buildTracePanelHtml/.test(appSrc));

  /* the trace shims are called from the synchronous send path, so they must
     sit at app scope. A stray brace once nested them inside trModule() and
     `node --check` still passed — this catches that class of bug. */
  const bridgeBlock = appSrc.slice(appSrc.indexOf("let fgModulePromise"), appSrc.indexOf("let ccModulePromise"));
  const depth = [...bridgeBlock].reduce((d, c) => d + (c === "{" ? 1 : c === "}" ? -1 : 0), 0);
  check("wiring: the bridge block closes cleanly", depth === 0, "depth " + depth);
  check(
    "wiring: trace shims are declared at app scope",
    /^  function traceStart\(\)/m.test(appSrc) && /^  function traceSpan\(/m.test(appSrc) && /^  function traceFreeze\(/m.test(appSrc)
  );
  check(
    "wiring: trace shims are not nested inside a bridge",
    !/function trModule\(\) \{[\s\S]{0,200}function traceSpan\(/.test(appSrc)
  );

  /* Regression: the trace used to be frozen right after the model stopped
     writing, and the live DOM node was then replaced with a fresh one. That
     threw away every card and listener the tool phase went on to build, and
     hid the build work from the trace entirely. The freeze belongs at the
     end of the turn, and the meta row is repainted in place. */
  const freezeAt = appSrc.indexOf("assistant.trace = traceFreeze");
  const buildAt = appSrc.indexOf("runDocOps(docOps");
  check("regression: the trace is frozen after files are built", freezeAt > buildAt && buildAt > 0, freezeAt + " vs " + buildAt);
  check("regression: freezing does not replace the live message node", !/assistant\.trace[\s\S]{0,400}replaceWith\(msgNode/.test(appSrc));
  check("regression: the meta row is painted in place", /function paintMeta\(m\)/.test(appSrc) && /meta\.innerHTML = metaRowHtml\(m\)/.test(appSrc));
  check("regression: the meta row has one source of truth", (appSrc.match(/Context compressed ~/g) || []).length === 1);
  check("regression: build work is timed into the trace", /traceSpan\(\s*turnTrace,\s*"Build document"/.test(appSrc) && /traceSpan\(\s*turnTrace,\s*"Build PDF"/.test(appSrc));
  /* runDocOps swallows its own errors and returns null, so a traceDo() wrapper
     reported a failed build as "ok". The span must be derived from the RESULT. */
  check("regression: a failed build is recorded as a failure",
    /builtDoc && builtDoc\.filename \? "ok" : "fail"/.test(appSrc) &&
    /builtPdf && builtPdf\.filename \? "ok" : "fail"/.test(appSrc));
  check("regression: the build span is not wrapped in traceDo", !/traceDo\(turnTrace, "Build/.test(appSrc));

  /* Regression: a late rating repainted the whole thread, which destroyed an
     answer the user had already started streaming. It must repaint one row. */
  const rateBody = appSrc.slice(appSrc.indexOf("async function rateAnswer"), appSrc.indexOf("a deck's theme"));
  check("regression: a rating never rebuilds the thread", !/renderThread\(\)\s*;/.test(rateBody));
  check("regression: a rating repaints only its own meta row", /paintMeta\(msg\)/.test(rateBody));

  /* Regression: opening the popover never moved focus into it, so a keyboard
     user could not reach the Graph view button at all. */
  check("a11y: opening the popover moves focus inside it", /first\.focus\(\{ preventScroll: true \}\)/.test(appSrc));
  check("a11y: closing returns focus to the pill", /wasOpen && a && el\.contains\(a\)/.test(appSrc));

  /* Regression: sending clears the attachment list, so the graph used to be
     unreachable exactly when a summary question had been asked. */
  check("graph: a sent message can still open the graph", /function openGraphForMessage/.test(appSrc));
  check("graph: the meta row links the graph for a message with files", /data-fg=/.test(appSrc));
  check("graph: one panel builder serves both entry points", (appSrc.match(/function showGraphSheet/g) || []).length === 1);
  check("graph: both entry points call the shared builder", (appSrc.match(/showGraphSheet\(mod\.fgBuild\(files\)\)/g) || []).length === 2);

  /* Regression: the trace link and the stars lengthen the meta row, which was
     a nowrap flex line — it overflowed a phone screen instead of wrapping. */
  const css = fs.readFileSync(path.join(ROOT, "style.css"), "utf8");
  const metaRule = css.slice(css.indexOf(".msg .meta{"), css.indexOf("}", css.indexOf(".msg .meta{")));
  check("layout: the meta row wraps", /flex-wrap:\s*wrap/.test(metaRule), metaRule.slice(0, 80));
  check("layout: the rating never squashes", /\.tr-rating\{[^}]*flex:none/.test(css));
  check("layout: the trace link has a focus ring", /\.trace-link:focus-visible/.test(css));

  /* Regression: the separators were their own flex items, so once the row
     wrapped a "·" could start a line with nothing after it. Each entry is now
     one item holding its own bullet. */
  check("layout: a separator is bound to its value", /\.msep\{[^}]*margin:0 7px/.test(css));
  check("layout: entries are single flex items", /\.msg \.meta \.mi\{display:inline-flex/.test(css));
  check("layout: the row has no column gap to split bullets from values",
    /\.msg \.meta\{[^}]*column-gap:0/.test(css));

  /* Regression: "still reading" was inferred from empty text, so a file that
     legitimately extracted to nothing claimed to be reading forever. It must
     be driven by the settled flag on the extraction promise. */
  check("regression: still-reading uses the settled flag", /item\.ready\.settled !== true/.test(appSrc));
  check("regression: both extraction paths tag their promise", (appSrc.match(/item\.ready\.settled = true/g) || []).length === 2);
  check("regression: an empty extraction is named, not left hanging", /No text to compare/.test(appSrc));

  /* ============================================================
     5a2. the graph links spellings of the same subject
     ============================================================
     Files are prose: "margin" and "margins" are one subject. Without folding
     them the graph missed the thing the user was looking for and reported
     only the generic word instead. */
  section("graph stemming");

  check("stem: margin and margins are one word", G.fgStem("margins") === G.fgStem("margin"));
  check("stem: revenue and revenues are one word", G.fgStem("revenues") === G.fgStem("revenue"));
  check("stem: policies folds to policy", G.fgStem("policies") === "policy");
  check("stem: analyses folds to analysis", G.fgStem("analyses") === "analysis");
  check("stem: boxes folds to box", G.fgStem("boxes") === "box");
  check("stem: running folds to run", G.fgStem("running") === "run");
  check("stem: status is left alone", G.fgStem("status") === "status");
  check("stem: short words are untouched", G.fgStem("cost") === "cost" && G.fgStem("data") === "data");

  /* "margin" appears only once per file, so the significance rule (a single
     mention of a short word is noise) legitimately drops it. Repeat the words
     so the pair is meaningful, which is what a real document does. */
  const pluralGraph = G.fgBuild([
    { name: "q3.pdf", text: "Enterprise margins compressed. Margins fell while revenue revenue grew." },
    { name: "cost.pdf", text: "Enterprise margin recovery. Margin stabilised and revenue revenue held." },
  ]);
  const pluralWords = pluralGraph.topics.map((t) => t.word);
  check("graph: a plural/singular pair becomes one shared topic",
    pluralWords.includes("margin") || pluralWords.includes("margins"), JSON.stringify(pluralWords));
  check("graph: the other pair is found too",
    pluralWords.includes("revenue") || pluralWords.includes("revenues"), JSON.stringify(pluralWords));
  check("graph: one mention of a short word stays noise",
    !G.fgBuild([{ name: "a", text: "budget margin revenue" }, { name: "b", text: "budget margin cost" }])
      .topics.some((t) => ["budget", "margin", "cost"].includes(t.word)));

  /* ============================================================
     5a3. the strongest connection is ranked first
     ============================================================
     A word in every file is the weakest evidence there is; a word that
     bridges two of four is the pair it explains. The list used to sort by raw
     spread, so the generic word always led. */
  const ranked = G.fgBuild([
    { name: "a", text: "enterprise revenue revenue revenue margin growth" },
    { name: "b", text: "enterprise revenue margin margin cost control" },
    { name: "c", text: "enterprise cost control compliance audit" },
    { name: "d", text: "enterprise roadmap hiring plan" },
  ]);
  check("rank: every topic carries a strength", ranked.topics.every((t) => typeof t.strength === "number"));
  check("rank: the specific tie outranks the universal word",
    ranked.topics[0].files.length < ranked.nodes.length,
    ranked.topics.map((t) => t.word + ":" + t.files.length + "/" + t.strength.toFixed(2)).join(", "));
  check("rank: a word in every file ranks below a bridging one",
    (() => {
      const every = ranked.topics.find((t) => t.files.length === ranked.nodes.length);
      const some = ranked.topics.find((t) => t.files.length === 2);
      return !every || !some || some.strength > every.strength;
    })());

  /* The lead line and the topic list used to be ranked by different rules
     (edge weight vs topic strength) and could disagree about which pair is the
     closest. The lead pair is now the one whose shared topics carry the most
     combined strength — so it is always the strongest tie in the set. */
  check("rank: the lead pair is the strongest tie, not merely the widest",
    (() => {
      const r = G.fgBuild([
        { name: "a.pdf", text: "enterprise enterprise enterprise revenue revenue plan" },
        { name: "b.pdf", text: "enterprise enterprise enterprise cost control plan" },
        { name: "c.pdf", text: "revenue revenue margin margin forecast" },
        { name: "d.pdf", text: "revenue revenue margin margin budget" },
      ]);
      const strengthOf = (w) => (r.keywords.find((k) => k.word === w) || { strength: 0 }).strength;
      const total = (e) => e.shared.reduce((n, w) => n + strengthOf(w), 0);
      const max = Math.max(...r.edges.map(total));
      return Math.abs(total(r.edges[0]) - max) < 1e-9;
    })());
  check("rank: a pair tied by two real subjects outranks one tied by the generic word",
    (() => {
      const r = G.fgBuild([
        { name: "a.pdf", text: "enterprise enterprise enterprise revenue revenue plan" },
        { name: "b.pdf", text: "enterprise enterprise enterprise cost control plan" },
        { name: "c.pdf", text: "revenue revenue margin margin forecast" },
        { name: "d.pdf", text: "revenue revenue margin margin budget" },
      ]);
      return /^c\.pdf$/.test(r.edges[0].a) && /^d\.pdf$/.test(r.edges[0].b);
    })());

  /* ============================================================
     5b. corrupt input must not crash or leak
     ============================================================
     Trace spans and file entries are stored user data: they can be old,
     hand-edited or truncated. Neither may throw, and neither may print
     "undefined" or "[object Object]" onto the screen. */
  section("corrupt input");

  /* the graph, directly */
  check("graph: null file list is handled", (() => { try { G.fgBuild(null); return true; } catch { return false; } })());
  check("graph: anonymous files still compare by text",
    G.fgBuild([{ text: "enterprise revenue growth" }, { text: "enterprise margin cost control" }]).insufficient === false);
  check("graph: anonymous identical files are still duplicates",
    G.fgBuild([{ text: "enterprise revenue growth" }, { text: "enterprise revenue growth" }]).insufficient === true);

  /* the trace sanitiser, lifted from app.js and run for real */
  const sanitizeSrc = (() => {
    const start = appSrc.indexOf("  function sanitizeSpans(spans) {");
    let i = appSrc.indexOf("{", start), depth = 0, end = -1;
    for (; i < appSrc.length; i++) {
      if (appSrc[i] === "{") depth++;
      else if (appSrc[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    return appSrc.slice(start, end);
  })();
  const sanitize = new Function(sanitizeSrc + "\n return sanitizeSpans;")();
  check("trace: a null span is dropped", sanitize([null]).length === 0);
  check("trace: junk entries are dropped", sanitize(["nope", 5, true, []]).length === 0);
  check("trace: a missing step becomes 'step'", sanitize([{ ms: 5 }])[0].step === "step");
  check("trace: an object step never stringifies", sanitize([{ step: { a: 1 } }])[0].step === "step");
  check("trace: a bad duration becomes 0", sanitize([{ step: "a", ms: "NaN" }])[0].ms === 0);
  check("trace: a negative duration becomes 0", sanitize([{ step: "a", ms: -5 }])[0].ms === 0);
  check("trace: an unknown status becomes ok", sanitize([{ step: "a", status: "weird" }])[0].status === "ok");
  check("trace: valid spans survive untouched",
    JSON.stringify(sanitize([{ step: "Send", detail: "to the model", status: "ok", ms: 12 }])) ===
      JSON.stringify([{ step: "Send", detail: "to the model", status: "ok", ms: 12 }]));
  check("trace: an absurd number of spans is capped", sanitize(Array.from({ length: 5000 }, (_, i) => ({ step: "s" + i }))).length === 60);
  check("trace: no rendered value can be 'undefined'",
    !sanitize([{ ms: 1 }, { step: {} }]).some((x) => /undefined|\[object Object\]/.test(x.step + x.detail)));

  /* ============================================================
     5c. a rating is either honest or absent
     ============================================================
     The stars and the number beside them must never disagree, and a score
     that is not on the 1-5 scale must draw nothing at all. They used to:
     99 drew five lit stars with no label, "4.4" claimed "4.4/5". */
  section("ratings");

  const lifted = (name) => {
    const start = appSrc.indexOf("  function " + name + "(");
    if (start < 0) return null;
    let i = appSrc.indexOf("{", start), depth = 0, end = -1;
    for (; i < appSrc.length; i++) {
      if (appSrc[i] === "{") depth++;
      else if (appSrc[i] === "}") { depth--; if (depth === 0) { end = i + 1; break; } }
    }
    return appSrc.slice(start, end);
  };
  const ratingNs = new Function(
    lifted("ratingScore") + "\n" + lifted("stars") + "\n" + lifted("evalLabel") +
      "\n return { ratingScore, stars, evalLabel };"
  )();
  const lit = (s) => (ratingNs.stars(s).match(/class="on"/g) || []).length;

  for (const n of [1, 2, 3, 4, 5]) {
    check("rating " + n + ": stars match the label", lit(n) === n && ratingNs.evalLabel(n) === n + "/5");
  }
  check("rating: a string score is read", lit("4") === 4 && ratingNs.evalLabel("4") === "4/5");
  check("rating: 4.4 rounds to four stars and says 4/5", lit("4.4") === 4 && ratingNs.evalLabel("4.4") === "4/5");
  check("rating: 4.6 rounds to five stars and says 5/5", lit("4.6") === 5 && ratingNs.evalLabel("4.6") === "5/5");
  for (const bad of [0, -3, 99, "abc", null, undefined, NaN, Infinity, -Infinity]) {
    check("rating: " + String(bad) + " is not drawn",
      ratingNs.ratingScore(bad) === null && lit(bad) === 0 && ratingNs.evalLabel(bad) === "",
      String(bad));
  }
  check("rating: stars never exceed five", [9, 99, 1e9].every((v) => lit(v) <= 5));
  check("rating: the label is never a decimal", !/[.]/.test([1, "4.4", "4.6", 5].map((v) => ratingNs.evalLabel(v)).join("")));

  /* ============================================================
     6. the meta row structure, from the real renderer
     ============================================================
     A source check cannot prove the separators are bound correctly, so this
     runs the shipped function against three message shapes. */
  section("meta row");

  const metaHtml = (() => {
    /* metaRowHtml is a pure function of the message, so it can be lifted out
       and run: it depends only on esc/stars/evalLabel helpers declared above. */
    const start = appSrc.indexOf("  function metaRowHtml(m) {");
    /* brace-match, because the body contains nested blocks */
    let i = appSrc.indexOf("{", start), depth = 0, end = -1;
    for (; i < appSrc.length; i++) {
      if (appSrc[i] === "{") depth++;
      else if (appSrc[i] === "}") {
        depth--;
        if (depth === 0) { end = i + 1; break; }
      }
    }
    return appSrc.slice(start, end);
  })();
  const evalHelpers = `
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  ` + lifted("ratingScore") + "\n" + lifted("stars") + "\n" + lifted("evalLabel");
  const build = new Function(evalHelpers + metaHtml + "\n return metaRowHtml;")();

  const strip = (h) => h.replace(/<[^>]+>/g, "|").replace(/\|+/g, "|");
  const shapes = {
    full: { id: "a", role: "assistant", created: 0, steps: [1, 2, 3], compressed: { pct: 18 }, trace: [{ step: "x" }], rating: { score: 4, why: "ok" } },
    userWithFiles: { id: "u", role: "user", created: 0, files: [{ name: "q.pdf", text: "enterprise revenue" }] },
    bare: { id: "b", role: "assistant", created: 0 },
    failed: { id: "f", role: "assistant", created: 0, error: true, trace: [{ step: "x" }] },
  };
  for (const [label, msg] of Object.entries(shapes)) {
    const html = build(msg);
    const items = (html.match(/class="mi"/g) || []).length;
    const seps = (html.match(/class="msep"/g) || []).length;
    const leading = /^<span class="mi"><span class="msep"/.test(html);
    check("meta (" + label + "): the first item has no leading separator", !leading);
    check("meta (" + label + "): every later item carries exactly one separator", seps === Math.max(0, items - 1), items + " items, " + seps + " separators");
    check("meta (" + label + "): no empty items are emitted", !/class="mi"><span class="msep"[^>]*><\/span><\/span>/.test(html));
    out.push("     " + label + ": " + strip(html));
  }

  /* A blank space where a rating should be is indistinguishable from a
     broken switch. The row must say which of the three it is. */
  check("rating: a pending grade says so",
    /Grading/.test(build({ id: "p", role: "assistant", created: 0, ratingState: "pending" })));
  check("rating: a failed grade says so",
    /Not graded/.test(build({ id: "q", role: "assistant", created: 0, ratingState: "unavailable" })));
  check("rating: an opted-out answer says nothing",
    !/Grading|Not graded/.test(build({ id: "r", role: "assistant", created: 0 })));
  check("rating: a landed rating shows stars, not a state note",
    /★/.test(build({ id: "s", role: "assistant", created: 0, rating: { score: 4 } })) &&
      !/Grading|Not graded/.test(build({ id: "s", role: "assistant", created: 0, rating: { score: 4 } })));

  console.log(out.join("\n"));
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log("THROW: " + (e && e.stack));
  process.exit(1);
});
