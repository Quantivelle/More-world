/* Regression guard for the HTML-to-PPTX tool.
   Lifts the real functions out of app.js and exercises them with stubs for
   the DOM and the UI helpers they call, then asserts the download/preview
   wiring in place (that part needs a browser, so it is checked structurally).
   Zero dependencies. Run: npm run test:pptx */
const fs = require("fs");
const path = require("path");

const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");

let pass = 0;
const fails = [];
const check = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ok   " + name);
  } else {
    fails.push(name);
    console.log("  FAIL " + name + (extra !== undefined ? " — " + extra : ""));
  }
};

/* pull a top-level function (or `const name = ...`) out of app.js the same
   way test-doc-pipeline.cjs does: every helper is indented by two spaces and
   closes on a line that is just "  }". */
function extract(name) {
  let at = src.indexOf("\n  function " + name + "(");
  if (at < 0) at = src.indexOf("\n  async function " + name + "(");
  if (at < 0) at = src.indexOf("\n  const " + name + " = ");
  if (at < 0) throw new Error("not found in app.js: " + name);
  const arrow = src.indexOf("=>", at);
  const afterArrow = src.slice(arrow + 2).match(/^\s*(\S)/);
  if (!/function /.test(src.slice(at, at + 30)) && afterArrow && afterArrow[1] !== "{") {
    return src.slice(at + 1, src.indexOf(";", arrow) + 1);
  }
  const close = src.indexOf("\n  }", at);
  if (close < 0) throw new Error("no end marker: " + name);
  return src.slice(at + 1, src[close + 4] === ";" ? close + 5 : close + 4);
}

/* an object literal closes on "  };", not on "  }" */
function extractObject(name) {
  const at = src.indexOf("\n  const " + name + " = {");
  if (at < 0) throw new Error("not found in app.js: " + name + " (object)");
  const close = src.indexOf("\n  };", at);
  if (close < 0) throw new Error("no end marker: " + name);
  return src.slice(at + 1, close + 5);
}

/* ---------- the sandbox: real functions, stubbed neighbours ---------- */
const statuses = [];
const toasts = [];
const sandbox = new Function(
  "$", "setStatusFor", "toast", "refreshDocCard", "document",
  `
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (id, cls) => '<svg class="' + (cls || "ic") + '"><use href="#' + id + '"/></svg>';
const looksLikeToolCallCode = () => false;
const isTaskToolFenceLang = (l) => /^(?:task|tasks|reminder|todo|todos)$/.test(String(l || "").toLowerCase().trim());
const extractDocOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
${extractObject("THEME_MAP")}
const extractPdfOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
const stripToolCallCode = (t) => String(t == null ? "" : t);
const deriveDocumentPlan = () => "";
let lastDeckTheme = "";   // mirrors the module-scope memory in app.js
const inlineMd = (t) => String(t == null ? "" : t);
${[
  "isDocFenceLang",
  "isPdfFenceLang",
  "isPptxFenceLang",
  "findJsonValueEnd",
  "repairJson",
  "closeTruncatedJson",
  "parseOpsBody",
  "isPptxOpPayload",
  "looksLikeSlideDeck",
  "extractPptxOps",
  "visibleDocumentPlan",
  "condenseDocumentPlan",
  "stripPptxPayload",
  "visibleDocumentText",
  "stripThemeVars",
  "getRandomTheme",
  "paletteFromSummary",
  "md",
  "pptxCardHtml",
  "runPptxOps",
  "normalizeSlideHtml",
].map(extract).join("\n")}
return { isPptxFenceLang, extractPptxOps, visibleDocumentPlan, condenseDocumentPlan, stripPptxPayload, visibleDocumentText, stripThemeVars, getRandomTheme, paletteFromSummary, md, pptxCardHtml, runPptxOps, THEME_MAP, normalizeSlideHtml };
`
)(() => ({ querySelector: () => null }), (c, k, t) => statuses.push([k, t]), (t) => toasts.push(t), () => {}, {});

const { isPptxFenceLang, extractPptxOps, visibleDocumentPlan, condenseDocumentPlan, stripPptxPayload, visibleDocumentText, stripThemeVars, getRandomTheme, paletteFromSummary, md, pptxCardHtml, runPptxOps, THEME_MAP, normalizeSlideHtml } = sandbox;

/* ---------- fixtures ---------- */
const SLIDE1 = "<div class='slide' style='width: 960px; height: 540px; background: #111827;'><h1>Cats</h1></div>";
const SLIDE2 = "<div class='slide' style='width: 960px; height: 540px; background: #FFFFFF;'><h2>History</h2></div>";
const deck = (extra) => "```pptx\n" + JSON.stringify({ filename: "cats.pptx", html: SLIDE1 + SLIDE2 }) + "\n```\n" + (extra || "");
const reply = "Dark editorial deck, 2 slides, filename cats.pptx.\n\n" + deck("\nSlide one is a hero title; slide two lays out the timeline.");

/* ---------- 1. the fence label ---------- */
console.log("\nfence label");
check("accepts pptx", isPptxFenceLang("pptx"));
check("accepts pptx with spaces and case", isPptxFenceLang("  PowerPoint "));
check("rejects html", !isPptxFenceLang("html"));
check("rejects pdf", !isPptxFenceLang("pdf"));

/* ---------- 2. the parser ---------- */
console.log("\nparser");
const a = extractPptxOps(reply);
check("parses one operation", a.ops.length === 1, a.ops.length);
check("keeps the filename", a.ops[0] && a.ops[0].filename === "cats.pptx");
check("keeps the slide HTML", !!(a.ops[0] && a.ops[0].html.includes("<h1>") && a.ops[0].html.includes("History")));
check("keeps the plan visible", a.clean.startsWith("Dark editorial deck, 2 slides"));
check("captures the closing note as the summary", /Slide one is a hero title/.test(a.summary));
check("strips the fence from the visible text", !a.clean.includes("```") && !a.clean.includes('"filename"'));
check("counts both slides", (a.ops[0].html.match(/class='slide'/g) || []).length === 2);

const quoted = "<div class=\"slide\" style=\"width: 960px;\"><h1 class=\"t\">Hi</h1></div>";
const b = extractPptxOps("Plan.\n\n```pptx\n" + JSON.stringify({ filename: "q.pptx", html: quoted }) + "\n```\nDone.");
check("parses escaped double quotes", b.ops.length === 1 && b.ops[0].html.includes('class="slide"'));

const prose = extractPptxOps("Here is how a deck works:\n\n```pptx\nnot json at all\n```\n");
check("a prose block yields no operation", prose.ops.length === 0);
check("a prose block is left in the chat", prose.clean.includes("not json at all"));

const cut = extractPptxOps("Plan.\n\n```pptx\n" + JSON.stringify({ filename: "cut.pptx", html: SLIDE1 }));
check("recovers a block cut off mid-write", cut.ops.length === 1);
check("...without leaking it into the chat", cut.clean === "Plan.");

const payloadWithoutHtml = extractPptxOps("```pptx\n{\"filename\": \"x.pptx\"}\n```");
check("a payload without html is not an operation", payloadWithoutHtml.ops.length === 0);

/* ---------- 3. the generic-label fallback ---------- */
console.log("\nwrong-label fallback");
const asJson = extractPptxOps("Plan here.\n\n```json\n" + JSON.stringify({ filename: "cats.pptx", html: SLIDE1 + SLIDE2 }) + "\n```\n");
check("a deck under ```json is recovered", asJson.ops.length === 1);
check("recovered deck keeps its filename", asJson.ops[0] && asJson.ops[0].filename === "cats.pptx");
check("recovered payload leaves the chat", asJson.clean.startsWith("Plan here.") && !asJson.clean.includes('"filename"'));

const noExt = extractPptxOps("Plan.\n\n```json\n" + JSON.stringify({ filename: "cats", html: SLIDE1 + SLIDE2 }) + "\n```\n");
check("recovered even without the .pptx suffix (slide markup wins)", noExt.ops.length === 1);

/* the gate has three independent signals — pin each one */
const nameOnly = extractPptxOps("Plan.\n\n```json\n" + JSON.stringify({ filename: "slides.pptx", html: "<p>plain</p>" }) + "\n```\n");
check("a .pptx filename alone qualifies as a deck", nameOnly.ops.length === 1, nameOnly.ops.length);

const widthOnly = extractPptxOps("Plan.\n\n```json\n" + JSON.stringify({ filename: "untitled", html: "<div style='width: 960px'>x</div>" }) + "\n```\n");
check("the 960px marker alone qualifies as a deck", widthOnly.ops.length === 1, widthOnly.ops.length);

const chatJson = "Here is a config:\n\n```json\n{\"html\": \"<p>hello</p>\", \"id\": 7}\n```\n";
const j = extractPptxOps(chatJson);
check("unrelated chat JSON with an html key is NOT a deck", j.ops.length === 0);
check("...and stays visible", j.clean.includes("<p>hello</p>"));

const artifact = extractPptxOps("```html\n<!DOCTYPE html><html><body><div class='slide'>x</div></body></html>\n```");
check("an html artifact is not a deck", artifact.ops.length === 0);

/* ---------- 4. the renderer ---------- */
console.log("\nchat rendering");
const rendered = md(reply);
check("JSON never reaches the bubble", !rendered.includes('"html"') && !rendered.includes("&#39;slide&#39;"));
check("no slide markup in the bubble", !rendered.includes("<div class='slide'") && !rendered.includes("width: 960px"));
check("the plan still renders", rendered.includes("Dark editorial deck"));

/* ---------- 5. the card ---------- */
console.log("\npreview card");
const card = pptxCardHtml({ id: "m1", pptx: { filename: "cats.pptx", html: SLIDE1 + SLIDE2, summary: "Two clean slides." } });
check("carries data-pptx-card with the message id", card.includes('data-pptx-card="m1"'));
check("shows the filename", card.includes("cats.pptx"));
check("shows the slide count", card.includes("2 slides"));
check("has Preview and Download", card.includes("data-pptx-open") && card.includes("data-pptx-dl"));
check("has the placeholder line", card.includes("Presentation generated. Click to preview slides."));
check("uses the stashed summary", card.includes("Two clean slides."));
check("never leaks the html", !card.includes("<h1"));
check("no deck means no card", pptxCardHtml({ id: "m2" }) === "");

/* ---------- 6. the builder ---------- */
console.log("\nthe builder (runPptxOps)");
(async () => {
  const assistant = { id: "m1" };
  const built = await runPptxOps([{ filename: "cats", html: SLIDE1 }], { id: "c1" }, assistant, "Two clean slides.");
  check("returns the built deck", built && built.filename === "cats.pptx", built && built.filename);
  check("adds the missing extension", built.filename === "cats.pptx");
  check("stashes the html on the message", assistant.pptx && assistant.pptx.html.includes("<h1>Cats</h1>"), assistant.pptx && assistant.pptx.html);
  check("the stashed html is the sanitized one", assistant.pptx && /overflow: hidden;/.test(assistant.pptx.html), assistant.pptx && assistant.pptx.html);
  check("stashes the summary", assistant.pptx.summary === "Two clean slides.");
  check("moves the status to pptx", statuses.some(([k]) => k === "pptx"));
  check("toasts the filename", toasts.some((t) => t.includes("cats.pptx")));

  const weird = await runPptxOps([{ filename: "../../evil/name.pptx", html: SLIDE1 }], {}, { id: "m2" }, "");
  check("strips path traversal", !weird.filename.includes("/") && !weird.filename.includes(".."), weird.filename);
  check("keeps exactly one .pptx suffix", weird.filename.endsWith(".pptx") && !weird.filename.endsWith(".pptx.pptx"));
  check("falls back to a usable summary", weird.summary === "Your presentation is ready to download.");
  check("no operations means no build", (await runPptxOps([], {}, { id: "m3" }, "")) === null);

  /* ---------- 7. the download / preview wiring ----------
     These need a real DOM and the CDN, so they are asserted structurally:
     each one encodes a bug we already hit once. */
  console.log("\ndownload + preview wiring");
  const dl = extract("downloadPptx");
  const pv = extract("openPptxPreview");
  const load = extract("loadPptxExporter");

  check("downloads exactly once (skipDownload)", /skipDownload:\s*true/.test(dl));
  check("asks for the 16:9 layout", /layout:\s*"LAYOUT_16x9"/.test(dl));
  check("never passes inch-based width/height (960in is invalid)", !/\bwidth:\s*\d/.test(dl) && !/\bheight:\s*\d/.test(dl));
  check("sends one element per slide", /querySelectorAll\("\.slide"\)/.test(dl) && /Array\.isArray|targets\.length/.test(dl));
  check("strips scripts before the HTML enters the page", /sanitizeSlideHtml\(stripThemeVars\(pptx\.html, pptx\.palette\)\)/.test(dl));
  check("cleans the off-screen container in a finally", /finally\s*\{[\s\S]{0,200}removeChild/.test(dl));
  check("delays revokeObjectURL so Safari/Firefox keep the file", /setTimeout\(\(\)\s*=>\s*URL\.revokeObjectURL/.test(dl));
  check("guards against a second click mid-conversion", /pptxBusy/.test(dl));
  check("reports a failure instead of throwing", /Couldn't build the presentation/.test(dl));
  check("loads the library on demand from esm.sh", /esm\.sh\/dom-to-pptx@2\.1\.2/.test(load));
  check("falls back to the jsDelivr bundle", /cdn\.jsdelivr\.net\/npm\/dom-to-pptx@2\.1\.2/.test(src));

  /* Exercise the real download function with deferred fonts and a controlled
     50ms yield. Also simulate recoverable failures and cleanup errors. */
  let finishFonts;
  const fontReady = new Promise((resolve) => { finishFonts = resolve; });
  const events = [], yields = [], control = {};
  const fakeDocument = {
    fonts: { ready: fontReady },
    body: {
      appendChild(node) { node.parentNode = this; events.push("append"); },
      removeChild(node) {
        events.push("remove");
        if (control.cleanupFails) throw new Error("cleanup failed");
        node.parentNode = null;
      },
    },
    createElement() { return { click() { events.push("download"); }, remove() {} }; },
  };
  const { downloadPptx: runDownload, isBusy } = new Function("document", "events", "yields", "control", `
let pptxBusy = false;
const loadPptxExporter = async () => {
  if (control.loadFails) throw new Error("exporter unavailable");
  return async (targets, options) => {
    events.push("export"); control.options = options;
    if (control.failExport) throw control.exportError;
    return { size: 10 };
  };
};
const stripThemeVars = (html) => html;
const sanitizeSlideHtml = () => ({ style: {}, querySelectorAll: () => [{}], getBoundingClientRect: () => events.push("layout") });
const applyPptxStyles = (container) => { events.push("styles"); return container; };
const setStatusFor = (chat, kind, message) => events.push("status:" + kind + ":" + message), activeChat = () => null;
const toast = (message) => events.push("toast:" + message);
const performance = { now: () => 0 }, URL = { createObjectURL: () => "blob:test", revokeObjectURL: () => {} };
const setTimeout = (fn, ms) => { if (ms === 50) { events.push("yield"); yields.push(fn); } else events.push("revoke scheduled"); };
const console = { info: () => {}, error: () => events.push("error"), warn: () => events.push("cleanup warning") };
${dl}
return { downloadPptx, isBusy: () => pptxBusy };
`)(fakeDocument, events, yields, control);
  const waitForTimers = () => new Promise((resolve) => setImmediate(resolve));
  const resumeYield = () => { const resume = yields.shift(); if (resume) resume(); };
  const pendingDownload = runDownload({ filename: "font-test.pptx", html: "<div>test</div>" });
  await Promise.resolve();
  check("trusted styles are injected before the off-screen slides are attached", events.includes("styles") && events.indexOf("styles") < events.indexOf("append"));
  check("off-screen slides are laid out before waiting for fonts", events.includes("append") && events.includes("layout"));
  check("conversion waits for the slide fonts", !events.includes("export"));
  finishFonts();
  await waitForTimers();
  check("the converter is called with font embedding disabled", control.options && control.options.autoEmbedFonts === false, JSON.stringify(control.options));
  check("the UI is yielded after conversion and before download", events.includes("export") && events.includes("yield") && !events.includes("download"));
  await runDownload({ filename: "second.pptx", html: "<div>test</div>" });
  check("a second click is blocked while the first export is yielding", events.includes("toast:The presentation is still being prepared") && events.filter((e) => e === "export").length === 1);
  resumeYield();
  await pendingDownload;
  check("conversion resumes and downloads after fonts load", events.includes("export") && events.includes("download") && events.includes("remove") && !events.includes("error"));
  check("a successful export releases the busy flag", !isBusy());
  events.length = 0;
  fakeDocument.fonts = null;
  const noFonts = runDownload({ filename: "fallback.pptx", html: "<div>test</div>" });
  await waitForTimers();
  resumeYield();
  await noFonts;
  check("conversion works without the Font Loading API", events.includes("export") && events.includes("download") && !events.includes("error"));

  const tooLarge = "Presentation is too large to build. Try fewer slides.";
  control.failExport = true;
  for (const [label, error] of [
    ["out-of-memory", new Error("JavaScript heap out of memory")],
    ["browser crash", new Error("Aw, Snap!")],
    ["allocation", new RangeError("Array buffer allocation failed")],
    ["invalid buffer length", new RangeError("Invalid array buffer length")],
    ["insufficient-memory", new Error("Not enough memory")],
    ["named out-of-memory", Object.assign(new Error(), { name: "OutOfMemoryError" })],
    ["undefined", undefined],
  ]) {
    events.length = 0;
    control.exportError = error;
    await runDownload({ filename: "large.pptx", html: "<div>test</div>" });
    check(label + " errors show the size guidance and clean up", events.includes("toast:" + tooLarge) && events.includes("status:pptxerror:" + tooLarge) && events.includes("remove") && !events.includes("download") && !isBusy(), events.join(" | "));
  }
  events.length = 0;
  control.exportError = new Error("bad slide markup");
  await runDownload({ filename: "bad.pptx", html: "<div>test</div>" });
  check("non-memory errors keep their original details", events.includes("toast:Couldn't build the presentation: bad slide markup") && events.includes("remove") && !isBusy(), events.join(" | "));
  control.failExport = false;
  control.loadFails = true;
  events.length = 0;
  await runDownload({ filename: "unavailable.pptx", html: "<div>test</div>" });
  check("an exporter loading failure also releases the busy flag", events.includes("error") && !isBusy() && !events.includes("remove"));
  control.loadFails = false;
  control.cleanupFails = true;
  events.length = 0;
  const cleanupFailure = runDownload({ filename: "cleanup.pptx", html: "<div>test</div>" });
  await waitForTimers();
  resumeYield();
  await cleanupFailure;
  check("a cleanup exception cannot leave the busy flag set", events.includes("cleanup warning") && !isBusy(), events.join(" | "));
  control.cleanupFails = false;
  events.length = 0;
  const retry = runDownload({ filename: "retry.pptx", html: "<div>test</div>" });
  await waitForTimers();
  resumeYield();
  await retry;
  check("a new export can run after cleanup fails", events.includes("download") && events.includes("remove") && !isBusy(), events.join(" | "));

  check("preview tracks currentPptx", /currentPptx = \{ \.\.\.pptx \}/.test(pv));
  check("preview clears the doc/pdf state", /currentDoc = null/.test(pv) && /currentPdf = null/.test(pv));
  const paneShown = pv.indexOf('$("#artifactPane").hidden = false');
  const measured = pv.indexOf("clientWidth");
  check("pane is shown BEFORE it is measured", paneShown > -1 && measured > paneShown, paneShown + " vs " + measured);
  check("slides are scaled down", /style\.transform = `scale\(\$\{scale\}\)`/.test(pv));

  check("card download button is wired", /data-pptx-dl/.test(src));
  check("card preview button is wired", /data-pptx-open/.test(src));
  check("side-pane Download routes decks", /if \(currentPptx\) return downloadPptx\(currentPptx\)/.test(src));
  check("action row offers the deck download", /m\.pptx && m\.pptx\.filename/.test(src));

  const docAt = src.indexOf("const PPT_TOOL_DOC = `");
  const docSrc = src.slice(docAt, src.indexOf("`;", docAt));
  check("the tool doc demands JSON with filename + html", /"filename": "my-deck\.pptx"/.test(docSrc) && /"html":/.test(docSrc));
  const layoutNames = docSrc.match(/^LAYOUT \d+ — (?:COVER|AGENDA|SECTION DIVIDER|TWO-COLUMN|THREE-CARD|STATS\/HERO|QUOTE|TIMELINE|Q&A|CLOSING):/gm) || [];
  check("the tool doc ships all 10 exact master blueprints", layoutNames.length === 10, layoutNames.length + " layouts");
  const themeRows = docSrc.match(/^- [A-Za-z]+: #[0-9A-F]{6} \/ #[0-9A-F]{6} \/ #[0-9A-F]{6} \/ #[0-9A-F]{6}$/gm) || [];
  check("the prompt offers ten colour themes including card support", /=== THE THEME MATRIX ===/.test(docSrc) && /Choose ONE theme/.test(docSrc) && themeRows.length === 10, themeRows.length + " themes");
  check("the example uses real theme colours", /background:#111827;color:#F9FAFB/.test(docSrc) && /color:#3B82F6/.test(docSrc));
  check("the prompt asks for hex values instead of CSS variables", /Use hex values, not CSS variables/.test(docSrc));
  /* the deck may not carry an outside file: an <img> or an <svg> has no
     PowerPoint shape to become, so the runtime drops them instead */
  const sanitizeBody = extract("sanitizeSlideHtml");
  check("no external assets reach a slide", /img, svg/.test(sanitizeBody), sanitizeBody);
  /* a quoted family inside a single-quoted style attribute is repaired
     before the markup ever reaches the page */
  const normalizeBody = extract("normalizeSlideHtml");
  check("the slide markup is normalized before it is parsed", /normalizeSlideHtml\(html\)/.test(sanitizeBody), sanitizeBody);
  const quoted = normalizeSlideHtml("<div class='slide' style='font-family: 'Montserrat', sans-serif; color: #111827;'>x</div>");
  check("a quoted family inside a single-quoted style is repaired", quoted.includes("font-family: Montserrat, sans-serif"), quoted);
  check("the rest of the style survives the repair", quoted.includes("color: #111827"), quoted);
  check("an unquoted style is left alone", normalizeSlideHtml("<div style='font-family: Inter, sans-serif;'>x</div>") === "<div style='font-family: Inter, sans-serif;'>x</div>");
  const attributes = "<div style='color: red;' class='slide' title='keep' onclick='unsafe()'>x</div>";
  check("unrelated attributes are not consumed by normalization", normalizeSlideHtml(attributes) === attributes);
  const brokenWithAttributes = "<div style='font-family: 'Montserrat', sans-serif; color: red;' class='slide' title='keep' onclick='unsafe()'>x</div>";
  const fixedWithAttributes = normalizeSlideHtml(brokenWithAttributes);
  check("repair preserves attributes following the style", fixedWithAttributes === brokenWithAttributes.replace("'Montserrat'", "Montserrat"), fixedWithAttributes);
  check("repair is idempotent", normalizeSlideHtml(fixedWithAttributes) === fixedWithAttributes);
  const validDoubleQuotes = `<p style="font-family: 'Inter', sans-serif;" title='keep'>x</p>`;
  check("valid double-quoted styles are left alone", normalizeSlideHtml(validDoubleQuotes) === validDoubleQuotes);
  check("a quoted family at the end of a style is repaired", normalizeSlideHtml("<p style='font-family: 'Inter'' class='copy'>x</p>") === "<p style='font-family: Inter' class='copy'>x</p>");
  const brokenFallback = "<div style='font-family: 'Montserrat', 'Arial', sans-serif; color: red;' class='slide' title='keep' onclick='unsafe()'>x</div>";
  const fixedFallback = normalizeSlideHtml(brokenFallback);
  check("a single-quoted font stack is repaired without consuming attributes", fixedFallback === "<div style='font-family: Montserrat, Arial, sans-serif; color: red;' class='slide' title='keep' onclick='unsafe()'>x</div>", fixedFallback);
  check("font-stack repair is idempotent", normalizeSlideHtml(fixedFallback) === fixedFallback);
  const validFallback = `<p style="font-family: 'Inter', 'Arial', sans-serif;" title='keep'>x</p>`;
  check("valid double-quoted fallback stacks are untouched", normalizeSlideHtml(validFallback) === validFallback);
  check("an unquoted primary with a quoted fallback is repaired", normalizeSlideHtml("<p style='font-family: Inter, 'Arial', sans-serif;' title='keep'>x</p>") === "<p style='font-family: Inter, Arial, sans-serif;' title='keep'>x</p>");
  check("a double-quoted primary with a quoted fallback is repaired", normalizeSlideHtml(`<p style='font-family: "Inter", 'Arial', sans-serif;' title='keep'>x</p>`) === `<p style='font-family: "Inter", Arial, sans-serif;' title='keep'>x</p>`);
  check("a fallback at the end of a style is repaired", normalizeSlideHtml("<p style='font-family: 'Inter', 'Arial'' class='copy'>x</p>") === "<p style='font-family: Inter, Arial' class='copy'>x</p>");
  const rulesBlock = docSrc.slice(docSrc.indexOf("=== STRICT RULES ==="));
  const ruleCount = (rulesBlock.match(/^\d\. /gm) || []).length;
  check("the strict blueprint rules contain eight rules", ruleCount === 8, ruleCount + " rules");
  check("blueprint structure must be copied exactly", /Copy the layout blueprints EXACTLY\. Do not change the div structure/.test(rulesBlock));
  check("placeholders are replaced and braces removed", /Replace the \{\{curly brace\}\} placeholders/.test(rulesBlock) && /remove the braces/.test(rulesBlock));
  check("all four theme colours, including card support, are replaced", /#111827 \(background\).*#F9FAFB \(text\).*#3B82F6 \(accent\).*#1F2937 \(card support\)/.test(rulesBlock));
  check("Markdown and LaTeX are banned from slide text", /NEVER use Markdown \(##, \*\*\) or LaTeX/.test(rulesBlock));
  check("long paragraphs and duplicate headings are banned", /paragraph longer than 15 words/.test(rulesBlock) && /NEVER duplicate the heading inside its paragraph/.test(rulesBlock));
  check("three-card copy is short enough for its tight vertical layout", /THREE-CARD.*heading on one line.*body to one short line of at most 8 words/.test(rulesBlock));
  check("fixed slide counts are preserved", /Use only the number of slides requested/.test(rulesBlock) && /shorten text instead of adding slides/.test(rulesBlock));
  check("units and percentages are preserved", /preserve units and percent signs/.test(rulesBlock));
  check("JSON quotes and newlines must be escaped", /escape double quotes, backslashes, and newlines in JSON/.test(rulesBlock));
  check("the plan must name the chosen theme", /Theme: <name>/.test(docSrc));

  /* Evaluate the actual prompt. Parse every blueprint's element tree without
     browser dependencies, then pin its nested structure and inline spacing. */
  const runtimeDoc = new Function(docSrc + "`;\nreturn PPT_TOOL_DOC;")();
  const exampleText = (runtimeDoc.match(/```pptx\n([\s\S]*?)\n```/) || [])[1];
  let example = {};
  try { example = JSON.parse(exampleText); } catch (_) {}
  check("the prompt example is valid JSON with a title and subtitle", example.filename === "my-deck.pptx" && /<h1\b[^>]*>Deck Title<\/h1><p\b[^>]*>Subtitle here<\/p>/.test(example.html || ""));
  check("the example preserves the cover spacing", /font-size:56px;margin:0 0 20px 0/.test(example.html || ""));
  const blueprints = {};
  const bpRe = /^LAYOUT (\d+) — ([^\n:]+):\n([\s\S]*?)(?=\n\nLAYOUT \d+ —|\n\n=== STRICT RULES ===)/gm;
  let bp;
  while ((bp = bpRe.exec(runtimeDoc))) blueprints[Number(bp[1])] = { name: bp[2], html: bp[3] };
  const parseTree = (html) => {
    const root = { children: [] }, stack = [root];
    const tokens = String(html).match(/<\/?[a-z][^>]*>/gi) || [];
    for (const token of tokens) {
      const match = /^<(\/)?([a-z][a-z0-9-]*)\b/i.exec(token);
      if (!match) return null;
      const tag = match[2].toLowerCase();
      if (match[1]) { if (stack.length === 1 || stack.pop().tag !== tag) return null; }
      else { const node = { tag, open: token, children: [] }; stack[stack.length - 1].children.push(node); stack.push(node); }
    }
    return stack.length === 1 && root.children.length === 1 ? root.children[0] : null;
  };
  const tags = (node) => (node && node.children || []).map((n) => n.tag).join(",");
  const trees = Object.fromEntries(Object.entries(blueprints).map(([id, data]) => [id, parseTree(data.html)]));
  check("all ten blueprints contain one balanced slide root", Object.keys(blueprints).length === 10 && Object.values(trees).every((tree) => tree && tree.tag === "div" && /class="slide"/.test(tree.open)));
  check("every blueprint carries the required dimensions and padding", Object.values(trees).every((tree) => tree && /width:960px;height:540px;box-sizing:border-box;padding:60px;/.test(tree.open)));
  check("cover has distinct title and subtitle with a 20px gap", tags(trees[1]) === "h1,p" && /margin:0 0 20px 0/.test(trees[1].children[0].open));
  check("agenda has four separate number-and-text flex rows", tags(trees[2]) === "h2,div,div,div,div" && trees[2].children.slice(1).every((row) => tags(row) === "span,p" && /display:flex/.test(row.open) && /gap:20px/.test(row.open)));
  check("agenda keeps its title and row margins and bold numbers", /margin:0 0 40px 0/.test(trees[2].children[0].open) && trees[2].children.slice(1).every((row) => /margin-bottom:20px/.test(row.open) && /font-weight:bold/.test(row.children[0].open) && /margin:0/.test(row.children[1].open)));
  check("section divider has a number and title", tags(trees[3]) === "span,h1");
  check("section divider keeps its tight number line height and title margin", /line-height:1;/.test(trees[3].children[0].open) && /margin:20px 0 0 0/.test(trees[3].children[1].open));
  check("two-column blueprint has two independent heading-and-body columns", tags(trees[4]) === "h2,div" && /flex-direction:row;gap:40px/.test(trees[4].children[1].open) && tags(trees[4].children[1]) === "div,div" && trees[4].children[1].children.every((col) => tags(col) === "h3,p"));
  check("two columns retain heading margins and body line heights", trees[4].children[1].children.every((col) => /margin:0 0 12px 0/.test(col.children[0].open) && /line-height:1\.5/.test(col.children[1].open)));
  check("three-card blueprint has three rounded heading-and-body cards", tags(trees[5]) === "h2,div" && tags(trees[5].children[1]) === "div,div,div" && trees[5].children[1].children.every((card) => tags(card) === "h3,p" && /border-radius:8px/.test(card.open) && /background:#1F2937/.test(card.open)));
  check("three-card blueprint retains its gap, padding and heading margin", /margin:0 0 30px 0/.test(trees[5].children[0].open) && /gap:16px/.test(trees[5].children[1].open) && trees[5].children[1].children.every((card) => /padding:20px/.test(card.open) && /margin:0 0 8px 0/.test(card.children[0].open)));
  check("stats blueprint has a number with unit and separate explanation", tags(trees[6]) === "span,p" && blueprints[6].html.includes("{{73%}}") && /margin:20px 0 0 0/.test(trees[6].children[1].open));
  check("stats number keeps its explicit line height", /line-height:1;/.test(trees[6].children[0].open));
  check("quote and author are separate paragraphs", tags(trees[7]) === "p,p" && /font-style:italic/.test(trees[7].children[0].open) && /margin:0 0 30px 0/.test(trees[7].children[0].open) && /line-height:1\.4/.test(trees[7].children[0].open));
  check("timeline blueprint has three separate bordered cards", tags(trees[8]) === "h2,div" && /flex-direction:row;gap:20px/.test(trees[8].children[1].open) && tags(trees[8].children[1]) === "div,div,div" && trees[8].children[1].children.every((card) => tags(card) === "h4,p" && /border-top:4px solid #3B82F6/.test(card.open)));
  check("timeline keeps top padding and separate event margins", trees[8].children[1].children.every((card) => /padding-top:16px/.test(card.open) && /margin:0 0 8px 0/.test(card.children[0].open) && /margin:0/.test(card.children[1].open)));
  check("Q&A and closing use separate heading and body elements", tags(trees[9]) === "span,p" && tags(trees[10]) === "h1,p");
  check("Q&A and closing retain their 20px spacing", /margin:20px 0 0 0/.test(trees[9].children[1].open) && /margin:0 0 20px 0/.test(trees[10].children[0].open));
  const quotedBlueprint = blueprints[7].html.replace(/\{\{[^}]+\}\}/g, "example");
  const quotedJson = JSON.stringify({ filename: "quote.pptx", html: quotedBlueprint });
  const roundTrip = extractPptxOps("```pptx\n" + quotedJson + "\n```");
  check("blueprints with double quotes and newlines round-trip through the PPTX JSON parser", roundTrip.ops.length === 1 && roundTrip.ops[0].html === quotedBlueprint);

  const pptSkill = fs.readFileSync(path.join(__dirname, ".github", "skills", "pptx-generation", "SKILL.md"), "utf8");
  let skillExample = {};
  try { skillExample = JSON.parse((pptSkill.match(/```pptx\n([\s\S]*?)\n```/) || [])[1]); } catch (_) {}
  check("the server-loaded skill has a valid cover JSON example", typeof skillExample.html === "string" && /<h1\b/.test(skillExample.html) && /<p\b/.test(skillExample.html) && /margin:0 0 20px 0/.test(skillExample.html));
  check("the skill agrees that blueprint sizes and margins are copied", /Copy the inline sizes, weights, layout, and margins/.test(pptSkill) && !/Do not write font styles/.test(pptSkill));
  check("the skill preserves distinct timeline cards and units", /three separate card divs/.test(pptSkill) && /preserve their units/.test(pptSkill));
  check("the skill does not promise embedded fonts", /Fonts are not embedded\s+in the PPTX/.test(pptSkill));

  /* The actual injector adds a trusted stylesheet after model HTML is
     sanitized, scoped to its wrapper and reused by preview and export. */
  console.log("\nthe runtime design system");
  const injector = extract("applyPptxStyles");
  const fakeStyleDoc = { createElement(tag) { return { tagName: tag.toUpperCase(), textContent: "" }; } };
  const addStyles = new Function("document", injector + "\nreturn applyPptxStyles;")(fakeStyleDoc);
  const firstChild = {};
  const makeSlide = (style) => ({ style, classList: { names: [], add(name) { this.names.push(name); } } });
  const centered = makeSlide({ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" });
  const row = makeSlide({ display: "flex", flexDirection: "row", alignItems: "center", textAlign: "center" });
  const agenda = makeSlide({ display: "flex", flexDirection: "column", alignItems: "", textAlign: "" });
  const scope = {
    firstChild,
    classList: { names: [], add(name) { this.names.push(name); } },
    querySelectorAll(selector) { return selector === ".slide" ? [centered, row, agenda] : []; },
    insertBefore(node, before) { this.injected = node; this.before = before; },
  };
  check("the style injector returns its original container", addStyles(scope) === scope);
  check("the stylesheet is trusted and added before slide content", scope.injected.tagName === "STYLE" && scope.before === firstChild);
  check("the wrapper is scoped to PPTX rendering", scope.classList.names.includes("pptx-render-scope"));
  check("only centered flex columns get the font-substitution safeguard", centered.classList.names.includes("pptx-centered-content") && !row.classList.names.length && !agenda.classList.names.length);
  const css = scope.injected.textContent;
  check("headings use bold Montserrat with Arial fallback", /font-family: 'Montserrat', 'Arial', sans-serif !important/.test(css) && /font-weight: bold !important/.test(css));
  check("body text uses Inter with Arial fallback", /font-family: 'Inter', 'Arial', sans-serif !important/.test(css) && /font-weight: normal !important/.test(css));
  check("headings have the requested letter spacing and line height", /letter-spacing: -0\.02em !important/.test(css) && /line-height: 1\.15 !important/.test(css));
  check("body and span defaults preserve explicit inline line heights", /\.slide span \{[\s\S]*?font-family: 'Inter', 'Arial', sans-serif !important;[\s\S]*?line-height: 1\.45;/.test(css) && !/line-height: 1\.45 !important/.test(css));
  check("the injector never resets margins on headings, body or structural divs", !/\bmargin(?:-[a-z]+)?\s*:/.test(css));
  check("inline bold on blueprint number spans is not overridden", /\.slide span \{ font-weight: normal; \}/.test(css) && !/\.slide span \{ font-weight: normal !important/.test(css));
  check("centered direct text gets wider export boxes without overriding inline widths", /\.pptx-centered-content > h1,[\s\S]*?\.pptx-centered-content > p,[\s\S]*?\.pptx-centered-content > span \{ width: 100%; \}/.test(css) && !/width:\s*100%\s*!important/.test(css));
  check("default title sizes and number styles are supplied by the app", /\.slide h1 \{ font-size: 56px; \}/.test(css) && /\.slide h2 \{ font-size: 40px; \}/.test(css) && /\.slide \.pptx-number \{[\s\S]*?font-size: 72px;/.test(css));
  check("slide overflow is clipped within the scoped stylesheet", /\.slide \{[^}]*overflow: hidden !important/s.test(css));
  check("the default sizes do not override explicit inline sizes", !/font-size:[^;]*!important/.test(css));
  check("the styles target only scoped slides", css.split("\n").filter((line) => line.trim().startsWith(".pptx-render-scope")).length >= 9 && !/^\s*\.slide /m.test(css));
  check("model styles are removed before injection", /script, style, iframe/.test(sanitizeBody));
  check("download injects styles after sanitization", /applyPptxStyles\(sanitizeSlideHtml\(stripThemeVars\(pptx\.html, pptx\.palette\)\)\)/.test(dl));
  check("preview injects the same styles after sanitization", /sanitizeSlideHtml\(stripThemeVars\(pptx\.html, pptx\.palette\)\)/.test(pv) && /applyPptxStyles\(wrap\)/.test(pv));
  check("the trusted style element is never a fallback slide", /\.filter\(\(el\) => el\.tagName !== "STYLE"\)/.test(dl));

  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  check("the page loads Montserrat and Inter", /fonts\.googleapis\.com\/css2\?family=Inter:wght@400;500;600;700;800&family=Montserrat:wght@400;500;600;700;800/.test(html));
  check("font embedding remains disabled", /autoEmbedFonts:\s*false/.test(dl) && !/autoEmbedFonts:\s*true/.test(src));

  /* Match the ten new themes exactly, while retaining legacy palette names
     for presentations saved before the prompt was simplified. */
  const promptThemes = {};
  const themeRe = /^- ([A-Za-z]+): (#[0-9A-F]{6}) \/ (#[0-9A-F]{6}) \/ (#[0-9A-F]{6}) \/ (#[0-9A-F]{6})$/gm;
  let tm;
  while ((tm = themeRe.exec(runtimeDoc))) promptThemes[tm[1].toLowerCase()] = { bg: tm[2], text: tm[3], accent: tm[4], support: tm[5] };
  check("the matrix parses into ten named themes", Object.keys(promptThemes).length === 10, Object.keys(promptThemes).join(", "));
  const drift = Object.keys(promptThemes).filter((n) => !THEME_MAP[n] || ["bg", "text", "accent", "support"].some((k) => THEME_MAP[n][k] !== promptThemes[n][k]));
  check("the app and prompt agree on all ten palette colours", drift.length === 0, drift.join(", "));
  check("legacy palette names still resolve for saved decks", paletteFromSummary("Theme: Vintage Olive").bg === "#EDE6D1" && paletteFromSummary("Theme: Academic Neutral").bg === "#F4EAE4");

  /* ---------- 8. the streaming guard ----------
     The deck is written token by token, so its JSON never parses until the
     last brace lands. The guard must key off the fence label alone: a
     mid-stream `{"filename": ...` used to slip past and render as prose. */
  console.log("\nthe streaming guard (no deck code in the chat)");
  const PLAN = "Minimalist Luxury: Georgia serif, dark background, 6 slides, colour-psychology.pptx.";
  const streamView = (acc) => condenseDocumentPlan(visibleDocumentPlan(acc));
  const half = PLAN + "\n\n```pptx\n{\n  \"filename\": \"colour-psychology.pptx\",\n  \"html\": \"<div class='slide' style='width: 960px; height: 540px;'><h1>Colour is emotion</h1></div>";
  const newPlan = "Theme: Minimalist, Font: Calibri. Six slides, cats.pptx.";

  const mid = streamView(half);
  check("an unclosed ```pptx block is cut", !/```pptx/.test(mid), JSON.stringify(mid));
  check("no JSON keys reach the chat", !/filename|"html"/.test(mid), JSON.stringify(mid));
  check("no slide markup reaches the chat", !/<div|<h1/.test(mid), JSON.stringify(mid));
  check("the plan above the fence stays visible", mid === PLAN, JSON.stringify(mid));
  check("a finished deck is hidden too", !/filename/.test(streamView(deck(""))));
  check("```powerpoint is cut the same way", !/filename/.test(streamView(half.replace("```pptx", "```powerpoint"))));
  check("an answer with no deck is left alone", streamView("Just a plain answer, no deck.") === "Just a plain answer, no deck.");
  /* the frame that flips the turn has to test the deck fence on `acc`, or the
     skeleton card never replaces the raw text */
  check("streaming turns the deck on the moment the fence lands", /PPTX_FENCE_RE\.test\(acc\)/.test(src));

  /* ---------- 9. a deck cut short by an auto-continuation ----------
     The model hits its token limit mid-deck and the app asks it to carry on,
     so the fence can stay open for a whole round trip. Nothing in that
     payload may reach the clipboard, speech, an export or the chat. */
  console.log("\nan unclosed deck (auto-continuation)");
  const clipboard = visibleDocumentText(half);
  check("the visible text drops the payload", !/filename|"html"|<div/.test(clipboard), JSON.stringify(clipboard));
  check("the visible text keeps the plan", clipboard === PLAN, JSON.stringify(clipboard));
  check("no fence marker survives", !/```/.test(clipboard) && !stripPptxPayload(half).includes("```"));
  check("the sentences after a finished deck survive", visibleDocumentText(newPlan + "\n\n" + deck("\nSlide one is warm; slide two is cool.")) === newPlan + "\n\nSlide one is warm; slide two is cool.", JSON.stringify(visibleDocumentText(newPlan + "\n\n" + deck("\nSlide one is warm; slide two is cool."))));

  const inline = newPlan + "\n\n```pptx {\"filename\": \"x.pptx\", \"html\": \"<div class='slide'>hi</div>\"}";
  check("a deck fence with its payload on one line is hidden", !/filename|<div/.test(md(inline)), JSON.stringify(md(inline)));
  check("md hides an unclosed deck block", !/filename|<div|```/.test(md(half)), JSON.stringify(md(half).slice(0, 120)));
  check("md still shows the plan above it", /Minimalist Luxury/.test(md(half)), JSON.stringify(md(half)));
  check("md keeps the note after a finished deck", /Slide one is warm/.test(md(newPlan + "\n\n" + deck("\nSlide one is warm; slide two is cool."))));

  /* ---------- 10. the theme rotator ----------
     The model defaults to Midnight when it is left to choose, so the app
     picks from the deck's subject and hands the choice over. */
  console.log("\nthe theme rotator (getRandomTheme)");
  check("a tech topic picks Midnight", getRandomTheme("the future of space and data").name === "Midnight");
  check("a nature topic picks Nature Green", getRandomTheme("green energy and eco health").name === "Nature Green");
  check("a business topic picks Corporate Blue", getRandomTheme("quarterly finance for a corporate client").name === "Corporate Blue");
  check("a psychology topic picks Vintage Olive", getRandomTheme("the psychology of colour").name === "Vintage Olive");
  check("a luxury topic picks Obsidian", getRandomTheme("a luxury premium brand").name === "Obsidian");
  check("an academic topic picks Academic Neutral", getRandomTheme("a research paper for a university seminar").name === "Academic Neutral");
  check("the first matching rule wins", getRandomTheme("the future of AI in health care").name === "Midnight");
  check("an empty prompt still yields a whole theme", (() => {
    const t = getRandomTheme("");
    return !!(t && t.name && t.bg && t.text && t.accent && t.font);
  })());

  const realRandom = Math.random;
  let fallbackNames;
  try {
    fallbackNames = [0.05, 0.15, 0.25, 0.35, 0.45, 0.55, 0.65, 0.75, 0.85, 0.95]
      .map((r) => { Math.random = () => r; return getRandomTheme("a topic with no keywords at all").name; });
  } finally {
    Math.random = realRandom;
  }
  check("the fallback can reach every theme in the list", new Set(fallbackNames).size === 6, fallbackNames.join(" "));

  /* ---------- 11. one build, and only on a click ----------
     The deck is stashed when the stream ends and converted when the user
     asks; anything that converts while rendering doubles the wait. */
  console.log("\none build only (nothing converts while rendering)");
  const runOpsBody = extract("runPptxOps");
  const cardBody = extract("pptxCardHtml");
  const refreshBody = extract("refreshDocCard");
  const previewBody = extract("openPptxPreview");
  check("preparing a deck only stashes it", !/exportToPptx\s*\(/.test(runOpsBody) && !/downloadPptx\s*\(/.test(runOpsBody));
  check("the card render never converts", !/exportToPptx\s*\(/.test(cardBody) && !/downloadPptx\s*\(/.test(cardBody));
  check("refreshing a card never converts", !/exportToPptx\s*\(/.test(refreshBody) && !/downloadPptx\s*\(/.test(refreshBody));
  check("previewing never converts", !/exportToPptx\s*\(/.test(previewBody) && !/downloadPptx\s*\(/.test(previewBody));
  check("the app converts in exactly one place", (src.match(/await exportToPptx\(/g) || []).length === 1, (src.match(/await exportToPptx\(/g) || []).length + " calls");
  check("the stream prepares the deck exactly once", (src.match(/await runPptxOps\(/g) || []).length === 1);
  check("the download avoids the memory cost of embedding fonts", /autoEmbedFonts:\s*false/.test(dl));
  check("the side-pane button is a click handler", /on\(\$\("#btnApDownload"\), "click"/.test(src) && /if \(currentPptx\) return downloadPptx\(currentPptx\)/.test(src));

  /* ---------- 11b. the variable safety net ---------- */
  console.log("\nno unresolved variables reach the converter");
  const midnight = { bg: "#111827", text: "#F9FAFB", accent: "#3B82F6", font: "Arial" };
  const shorthand = "<div class='slide' style='background: var(--bg); color: var(--text); font-family: var(--font);'><h1 style='color: var(--accent)'>T</h1></div>";
  const resolved = stripThemeVars(shorthand, midnight);
  check("var(--bg) becomes the background", resolved.includes("background: #111827"));
  check("var(--text) becomes the text colour", resolved.includes("color: #F9FAFB"));
  check("var(--accent) becomes the accent", resolved.includes("color: #3B82F6"));
  check("var(--font) becomes the font", resolved.includes("font-family: Arial"));
  check("no variable survives", !/var\(--/.test(resolved), resolved);
  check("the forced palette wins over the default", stripThemeVars(shorthand, { bg: "#F0FDF4", text: "#14532D", accent: "#16A34A", font: "Verdana" }).includes("#F0FDF4"));
  const richerVars = "<p style='color: var(--secondary); border-color: var(--text-secondary); background: var(--support)'>x</p>";
  const richerResolved = stripThemeVars(richerVars, THEME_MAP.academic);
  check("secondary text variables use the chosen palette", (richerResolved.match(/#62596A/g) || []).length === 2, richerResolved);
  check("support variables use the chosen palette", richerResolved.includes("background: #D6BFB5"), richerResolved);
  check("missing secondary/support values fall back safely", stripThemeVars(richerVars, midnight).includes("#9CA3AF") && stripThemeVars(richerVars, midnight).includes("#1F2937"));
  check("a deck with no variables is left alone", stripThemeVars("<div class='slide' style='background: #fff'>x</div>", midnight) === "<div class='slide' style='background: #fff'>x</div>");
  check("a variable with a fallback is replaced too", stripThemeVars("<div style='background: var(--bg, #123456)'>x</div>", midnight).includes("#111827"));
  check("the download resolves before it sanitises", /sanitizeSlideHtml\(stripThemeVars\(pptx\.html, pptx\.palette\)\)/.test(src));

  /* ---------- 12. the theme the app hands over ---------- */
  console.log("\nthe theme rotator (kept, no longer injected)");
  check("systemPrompt forces no theme", !/CRITICAL INSTRUCTION/.test(src) && !/getRandomTheme\(lastUserMsg/.test(src));
  const spaceTheme = getRandomTheme("a presentation about space");
  check("the rotator hands over hex, not variables", spaceTheme.bg === "#111827" && spaceTheme.font === "Montserrat", JSON.stringify(spaceTheme));
  check("no var() reaches the instruction string", !/var\(--/.test([spaceTheme.bg, spaceTheme.text, spaceTheme.accent, spaceTheme.font].join("")));
  check("the palette is never remembered behind the model's back", !/lastForcedTheme/.test(src));

  const repeatRandom = Math.random;
  let pair;
  try {
    Math.random = () => 0;
    pair = [getRandomTheme("a topic with no keywords").name, getRandomTheme("a topic with no keywords").name];
  } finally {
    Math.random = repeatRandom;
  }
  check("the same pick never repeats back to back", pair[0] !== pair[1], pair.join(" then "));

  /* ---------- 12b. the sanitizer that runs before the cleaner ---------- */
  console.log("\nwhat the deck is scrubbed of (runPptxOps)");
  {
    const scrub = (html) => runPptxOps([{ filename: "s.pptx", html }], {}, { id: "m8" }, "");
    const B = String.fromCharCode(92);
    const latex = (await scrub("<div class='slide' style='width: 960px;'> <p>Growth is " + B + "(25" + B + "%) of the mix</p></div>")).html;
    check("LaTeX markup is stripped to plain text", latex.includes("Growth is 25% of the mix"), latex);
    const bracketed = (await scrub("<div class='slide' style='width: 960px;'><p>a " + B + "[x + y" + B + "] b</p></div>")).html;
    check("display-maths brackets are stripped too", bracketed.includes("a x + y b"), bracketed);
    const openClosers = (await scrub("<p>" + B + "(25" + B + "%) and " + B + "[x + y]</p>")).html;
    check("inline and display math also unwrap without an escaped closer", openClosers.includes("<p>25% and x + y</p>"), openClosers);
    const overflow = (await scrub("<div class='slide' style='width: 960px; height: 540px;'><p>plain</p></div>")).html;
    check("the slide is told not to overflow", /style='[^']*overflow: hidden;'/.test(overflow), overflow);
    check("the rule lands inside the style attribute, not after it", !/style='[^']*'\s*overflow/.test(overflow), overflow);
    const already = (await scrub("<div class='slide' style='width: 960px; overflow: hidden;'><p>plain</p></div>")).html;
    check("an existing overflow rule is not doubled", (already.match(/overflow: hidden/g) || []).length === 1, already);
    const unstyled = (await scrub("<div class='slide'><p>plain</p></div>")).html;
    check("a slide without a style gets overflow inside a new style", unstyled.includes("class='slide' style='overflow: hidden;'"), unstyled);
    check("adding overflow is idempotent", (await scrub(unstyled)).html === unstyled, (await scrub(unstyled)).html);
    const mashed = (await scrub("<div class='slide' style='width: 960px;'><p>alliesReliant on each other</p></div>")).html;
    check("a mashed sentence gains its full stop", mashed.includes("allies. Reliant on each other"), mashed);
    const attrs = (await scrub("<div class='slide' style='width: 960px;'><p data-x='fooBar'>plain</p></div>")).html;
    check("camel case inside an attribute is never touched", attrs.includes("data-x='fooBar'"), attrs);
    const quotedAttrs = (await scrub("<div class=\"slide\" data-note=\"large > fooBar\" style=\"width: 960px; --customColor: darkBlue;\"><p title=\"keep > fooBar\" style=\"font-family: 'Inter', sans-serif; --customColor: darkBlue;\">alliesReliant</p></div>")).html;
    check("splitting preserves quoted greater-than signs and inline CSS", quotedAttrs.includes('data-note="large > fooBar"') && quotedAttrs.includes('title="keep > fooBar"') && quotedAttrs.includes("--customColor: darkBlue;"), quotedAttrs);
    check("text still splits after a quoted greater-than sign", quotedAttrs.includes(">allies. Reliant</p>"), quotedAttrs);
    const rawMarkup = "<style data-note='a > fooBar'>.fooBar { --customColor: darkBlue; }</style><script>const fooBar = 'wordThing';</script><!-- keep > fooBar -->";
    const raw = (await scrub("<div class='slide'>" + rawMarkup + "<p>alliesReliant</p></div>")).html;
    check("splitting leaves style, script and comment contents intact", raw.includes(rawMarkup) && raw.includes("<p>allies. Reliant</p>"), raw);
    const combined = (await scrub("<div class='slide' style='width: 960px; font-family: 'Inter', sans-serif;' data-id='fooBar'>" +
      "<h3 style='font-family: 'Montserrat', sans-serif;' data-note='big > fooBar'>Drivers</h3>" +
      "<p style='font-family: 'Inter', sans-serif;' title='big > fooBar'>DriversHumans seek " + B + "(25" + B + "%" + B + ").</p></div>")).html;
    check("quote, LaTeX, welded text and styled-heading repairs work together", combined.includes("font-family: Montserrat, sans-serif;") && combined.includes("font-family: Inter, sans-serif;") && combined.includes("data-note='big > fooBar'") && combined.includes("title='big > fooBar'>Humans seek 25%.</p>") && (combined.match(/overflow: hidden/g) || []).length === 1, combined);
    check("the combined sanitizer is idempotent", (await scrub(combined)).html === combined, (await scrub(combined)).html);
  }

  /* ---------- 13. the runtime cleaner ----------
     The prompt bans a heading repeated at the head of its paragraph, but the
     slide is cleaned anyway: a duplicated word on a slide is always wrong. */
  console.log("\nthe duplicate-text guard (runPptxOps)");
  const slideWith = (inner) => "<div class='slide' style='width: 960px; height: 540px; padding: 60px;'>" + inner + "</div>";
  const build = (inner, summary) =>
    runPptxOps([{ filename: "behaviour.pptx", html: slideWith(inner) }], { id: "c9" }, { id: "m9" }, summary || "");

  const dup = await build("<h3>Motivational Drivers</h3><p>Motivational DriversHumans seek autonomy.</p>");
  check("the repeated heading leaves the paragraph", dup.html.includes("<p>Humans seek autonomy.</p>"), dup.html);
  check("the heading itself survives", dup.html.includes("<h3>Motivational Drivers</h3>"));

  const dupCase = await build("<h3>Growth</h3><p>growthGrowth mindset drives progress</p>");
  check("a bare repeat is caught whatever its case", dupCase.html.includes("<p>Growth mindset drives progress</p>"), dupCase.html);

  const dupTwice = await build("<h3>Ocean</h3><p>OceanOcean warms fastest.</p>");
  check("a doubled bare repeat collapses to one word", dupTwice.html.includes("<p>Ocean warms fastest.</p>"), dupTwice.html);

  /* the whole point of the narrow rule: prose that opens with its heading
     word keeps every word it was written with */
  const spaced = await build("<h3>Ocean</h3><p>Ocean temperatures are rising.</p>");
  check("a spaced repeat is left alone", spaced.html.includes("<h3>Ocean</h3><p>Ocean temperatures are rising.</p>"), spaced.html);

  const spacedStray = await build("<h3>Drivers</h3>\n  <p>  Drivers matter most</p>");
  check("whitespace between heading and word means prose", spacedStray.html.includes("<p>  Drivers matter most</p>"), spacedStray.html);

  const dupH2 = await build("<h2>Agenda</h2><p>AgendaToday we cover three things</p>");
  check("an h2 repeat is caught too", dupH2.html.includes("<p>Today we cover three things</p>"), dupH2.html);

  const legit = await build("<h3>Motivational Drivers</h3><p>Humans seek autonomy, mastery and purpose.</p>");
  check("an honest paragraph is left alone", legit.html.includes("<h3>Motivational Drivers</h3><p>Humans seek autonomy, mastery and purpose.</p>"), legit.html);

  const twoCards = await build("<h3>One</h3><p>OneFirst card</p><h3>Two</h3><p>TwoSecond card</p>");
  check("every card on a slide is cleaned", twoCards.html.includes("<p>First card</p>") && twoCards.html.includes("<p>Second card</p>"), twoCards.html);

  /* ---------- 13b. the runtime sanitizer ----------
     The prompt is strict about the HTML, but the model is not always
     obedient: LaTeX leaks into the copy, two words arrive welded
     together, and a long slide runs past its own box. All three are
     repaired in the app, so a broken deck never reaches the user. */
  console.log("\nthe runtime sanitizer (LaTeX, overflow, concatenation)");
  const latex = await build("<p>Conversion rose by \\(25\\%\\) last year.</p>");
  check("inline LaTeX is unwrapped", latex.html.includes("25%") && !/\\\(|\\%/.test(latex.html), latex.html);
  const latexBlock = await build("<p>\\[x = 5\\]</p>");
  check("display LaTeX is unwrapped too", latexBlock.html.includes("x = 5") && !/\\\[/.test(latexBlock.html), latexBlock.html);
  const bare = await build("<p>Growth was \\%12 year on year.</p>");
  check("a bare escaped percent is unescaped", bare.html.includes("%12") && !/\\%/.test(bare.html), bare.html);

  const overflow = await build("<h2>Title</h2>");
  check("every slide hides its overflow", /class='slide'[^>]*overflow: hidden;/.test(overflow.html), overflow.html);
  check("the rest of the slide style is untouched", /width: 960px; height: 540px; padding: 60px; overflow: hidden;/.test(overflow.html), overflow.html);

  const mashed = await build("<p>alliesReliant teams shipped early</p>");
  check("two welded words are split", mashed.html.includes("allies. Reliant teams shipped early"), mashed.html);
  const mashedHead = await build("<h3>Key Drivers</h3><p>alliesReliant teams shipped early</p>");
  check("a welded pair in a card is split too", mashedHead.html.includes("allies. Reliant teams shipped early"), mashedHead.html);

  const cleanText = await build("<p>Humans seek autonomy, mastery and purpose.</p>");
  check("honest prose is left alone", cleanText.html.includes("<p>Humans seek autonomy, mastery and purpose.</p>"), cleanText.html);

  /* every real slide carries inline styles, so the guards have to work on
     a styled heading and a styled paragraph - not on the bare tags */
  const styled = await build(
    "<h3 style='font-size: 28px; color: #D97706;'>Motivational Drivers</h3>" +
      "<p style='font-size: 18px; margin: 0;'>Motivational DriversHumans seek autonomy.</p>"
  );
  check("a styled heading loses the repeated words", styled.html.includes("Humans seek autonomy."), styled.html);
  check("the styled heading survives", styled.html.includes("<h3 style='font-size: 28px; color: #D97706;'>Motivational Drivers</h3>"), styled.html);
  check("the styled paragraph keeps its style", styled.html.includes("<p style='font-size: 18px; margin: 0;'>Humans seek autonomy.</p>"), styled.html);

  const longWords = "people always want autonomy and mastery and purpose and they keep looking for meaning in every small daily choice they make together with other people who want the same things and the same answers to the same questions about how to live a good life";
  const dump = await build("<p style='font-size: 18px;'>" + longWords + "</p>");
  const dumpWords = (dump.html.match(/<p[^>]*>([^<]*)<\/p>/)[1] || "").trim().split(/\s+/);
  check("a wall of text is cut back", dumpWords.length <= 40, dumpWords.length + " words left");
  check("the cut is marked with an ellipsis", /…<\/p>/.test(dump.html), dump.html);
  const dumpWithAttr = await build("<p title='Score > fooBar'>" + longWords + "</p>");
  const dumpWithAttrText = (dumpWithAttr.html.split("title='Score > fooBar'>")[1] || "").split("</p>")[0];
  check("the wall-of-text guard preserves quoted greater-than attributes", dumpWithAttrText.trim().split(/\s+/).length <= 40 && /…$/.test(dumpWithAttrText), dumpWithAttr.html);
  const short = await build("<p>Autonomy drives good work.</p>");
  check("a short paragraph is never touched", short.html.includes("<p>Autonomy drives good work.</p>"), short.html);

  /* ---------- 14. the palette follows the plan ---------- */
  console.log("\nthe palette fallback reads the plan");
  check("Theme: Nature resolves to the nature palette", paletteFromSummary("Theme: Nature Light, Font: Verdana").bg === "#F0FDF4");
  check("Theme: Corporate resolves to corporate", paletteFromSummary("Theme: Corporate, Font: Calibri").accent === "#0284C7");
  check("a plan with no theme falls back to midnight", paletteFromSummary("Six slides about behaviour").bg === "#111827");
  check("an invented theme name falls back to midnight", paletteFromSummary("Theme: Neon, Font: Arial").bg === "#111827");
  check("the deck keeps the palette its plan named", (await build("<h1>x</h1>", "Theme: Corporate Blue, Font: Montserrat. Five slides.")).palette.bg === "#F3F4F6");
  check("a two-word theme name resolves too", paletteFromSummary("Theme: Vintage Olive, Font: Montserrat").bg === "#EDE6D1");
  check("the academic palette resolves", paletteFromSummary("Theme: Academic Neutral, Font: Montserrat").bg === "#F4EAE4");
  check("the obsidian palette resolves", paletteFromSummary("Theme: Obsidian, Font: Montserrat").bg === "#000000");
  check("the nature palette resolves by its full name", paletteFromSummary("Theme: Nature Green, Font: Montserrat").accent === "#16A34A");
  check("a palette carries its secondary and support colours", paletteFromSummary("Theme: Midnight").secondary === "#9CA3AF" && paletteFromSummary("Theme: Midnight").support === "#1F2937");

  console.log("\n" + pass + " passed, " + fails.length + " failed");
  if (fails.length) {
    console.log("failed:");
    fails.forEach((f) => console.log("  - " + f));
  }
  process.exit(fails.length ? 1 : 0);
})();
