/* Regression tests for data-only PPTX generation and saved HTML decks.
   Exercises the real app.js functions with small DOM/UI stubs. Run:
   npm run test:pptx. Browser/viewer rendering still needs separate QA. */
const fs = require("fs");
const path = require("path");
const src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
let pass = 0;
const fails = [];
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fails.push(name); console.log("  FAIL " + name + (extra !== undefined ? " — " + extra : "")); }
};

/* Helpers in app.js close at the top-level two-space indentation. */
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
function extractObject(name) {
  const at = src.indexOf("\n  const " + name + " = {");
  if (at < 0) throw new Error("not found in app.js: " + name);
  const close = src.indexOf("\n  };", at);
  if (close < 0) throw new Error("no end marker: " + name);
  return src.slice(at + 1, close + 5);
}

const statuses = [], toasts = [];
const sandbox = new Function("$", "setStatusFor", "toast", "refreshDocCard", "document", `
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (id, cls) => '<svg class="' + (cls || "ic") + '"><use href="#' + id + '"/></svg>';
const looksLikeToolCallCode = () => false;
const isTaskToolFenceLang = (l) => /^(?:task|tasks|reminder|todo|todos)$/.test(String(l || "").toLowerCase().trim());
const extractDocOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
const extractPdfOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
const stripToolCallCode = (t) => String(t == null ? "" : t);
const deriveDocumentPlan = () => "";
const inlineMd = (t) => String(t == null ? "" : t);
const ensurePptxFits = async () => {};
let lastDeckTheme = "";
${extractObject("THEME_MAP")}
${extractObject("PPTX_LAYOUT_SCHEMAS")}
${extractObject("PPTX_THEME_KEYS")}
${[
  "isDocFenceLang", "isPdfFenceLang", "isPptxFenceLang", "looksLikeSlideDeck",
  "looksLikeSlideDeckText", "findPptxFenceClose", "extractPptxOps", "unfinishedWork",
  "visibleDocumentPlan", "condenseDocumentPlan", "stripPptxPayload", "visibleDocumentText",
  "stripThemeVars", "pptxRenderHtml", "getRandomTheme", "paletteFromSummary", "md", "pptxCardHtml",
  "validatePptxData", "renderPptxSlide", "renderPptxSlides", "safePptxName", "runPptxOps", "normalizeSlideHtml",
].map(extract).join("\n")}
return { isPptxFenceLang, extractPptxOps, unfinishedWork, visibleDocumentPlan, condenseDocumentPlan,
  stripPptxPayload, visibleDocumentText, stripThemeVars, pptxRenderHtml, getRandomTheme, paletteFromSummary,
  md, pptxCardHtml, validatePptxData, renderPptxSlide, renderPptxSlides, safePptxName, runPptxOps,
  THEME_MAP, PPTX_LAYOUT_SCHEMAS, PPTX_THEME_KEYS, normalizeSlideHtml };
`)(() => ({ querySelector: () => null }), (c, k, t) => statuses.push([k, t]), (t) => toasts.push(t), () => {}, {});
const { isPptxFenceLang, extractPptxOps, unfinishedWork, visibleDocumentPlan, condenseDocumentPlan,
  stripPptxPayload, visibleDocumentText, stripThemeVars, pptxRenderHtml, getRandomTheme, paletteFromSummary,
  md, pptxCardHtml, validatePptxData, renderPptxSlides, safePptxName, runPptxOps,
  THEME_MAP, PPTX_LAYOUT_SCHEMAS, PPTX_THEME_KEYS, normalizeSlideHtml } = sandbox;

const SLIDES = [
  { layout: "cover", title: "Energy for Tomorrow", subtitle: "A practical overview" },
  { layout: "agenda", title: "Agenda", items: ["The challenge", "Clean generation", "Grid solutions", "Next steps"] },
  { layout: "section", number: "02", title: "A cleaner grid" },
  { layout: "two-column", title: "Options", columns: [{ heading: "Solar", body: "Sunlight powers the grid." }, { heading: "Wind", body: "Turbines turn moving air into electricity." }] },
  { layout: "three-card", title: "Priorities", cards: [{ heading: "Generate", body: "Expand renewable power." }, { heading: "Store", body: "Balance supply and demand." }, { heading: "Connect", body: "Modernize the grid." }] },
  { layout: "stat", value: "73%", description: "A sample statistic with its unit." },
  { layout: "quote", quote: "Energy choices shape our future.", author: "Example author" },
  { layout: "timeline", title: "Milestones", events: [{ heading: "2025", body: "Plan the transition." }, { heading: "2030", body: "Expand the grid." }, { heading: "2040", body: "Review progress." }] },
  { layout: "qa", title: "Q&A", prompt: "What questions remain?" },
  { layout: "closing", title: "Thank you", message: "Let's build a cleaner future." },
];
const DATA = { version: 1, filename: "energy.pptx", theme: "Nature", slides: SLIDES };
const clone = (value) => JSON.parse(JSON.stringify(value));
const fence = (value, label = "pptx") => "```" + label + "\n" + JSON.stringify(value) + "\n```";
const deck = (extra) => fence(DATA) + "\n" + (extra || "");
const reply = "Theme: Nature. Ten slides.\n\n" + deck("\nA concise overview of the transition.");
const SLIDE1 = "<div class='slide' style='width: 960px; height: 540px; background: var(--bg);'><h1>Cats</h1></div>";
const SLIDE2 = "<div class='slide' style='width: 960px; height: 540px; background: #FFFFFF;'><h2>History</h2></div>";

console.log("\nfences and strict parsing");
check("accepts pptx", isPptxFenceLang("pptx"));
check("accepts PowerPoint with case and spaces", isPptxFenceLang("  PowerPoint "));
check("rejects HTML and PDF labels", !isPptxFenceLang("html") && !isPptxFenceLang("pdf"));
const parsed = extractPptxOps(reply);
check("parses one complete data object", parsed.ops.length === 1 && !parsed.error && parsed.ops[0].slides.length === 10);
check("keeps filename and theme", parsed.ops[0].filename === "energy.pptx" && parsed.ops[0].theme === "Nature");
check("removes the payload but retains the plan and closing prose", parsed.clean.startsWith("Theme: Nature") && parsed.clean.endsWith("A concise overview of the transition.") && !parsed.clean.includes('"slides"'));
check("captures the summary after the block", parsed.summary === "A concise overview of the transition.");
check("does not expose JSON in the chat bubble", !md(reply).includes('"slides"') && md(reply).includes("Theme: Nature"));
for (const [name, body] of [
  ["trailing comma", '{"version":1,}'],
  ["single quotes", "{'version':1}"],
  ["comment", '{"version":1 /* no */}'],
  ["two JSON values", '{"version":1}{"version":1}'],
  ["prose", 'not JSON'],
  ["truncated value", '{"version":1,"slides":['],
  ["raw newline inside a string", '{"title":"one\ntwo"}'],
]) {
  const r = extractPptxOps("Plan\n```pptx\n" + body + "\n```\nFinished.");
  check(name + " is rejected, hidden, and not repaired", !r.ops.length && /Invalid JSON/.test(r.error) && !r.clean.includes(body) && r.clean.includes("Finished."), JSON.stringify(r));
}
const missingFence = extractPptxOps("Plan\n```pptx\n" + JSON.stringify(DATA));
check("a missing closing fence never becomes a deck", !missingFence.ops.length && /incomplete/.test(missingFence.error) && missingFence.clean === "Plan");
check("an unfinished deck requests continuation", /left open/.test(unfinishedWork("Plan\n```pptx\n" + JSON.stringify(DATA))));
const withTicks = clone(DATA);
withTicks.slides[0].subtitle = "A ``` marker and a \"quote\"";
const ticksReply = "Plan\n" + fence(withTicks) + "\nDone.";
check("backticks inside JSON strings are not mistaken for a fence", extractPptxOps(ticksReply).ops[0].slides[0].subtitle === withTicks.slides[0].subtitle && !unfinishedWork(ticksReply));
const incompleteQuote = extractPptxOps('Plan\n```pptx\n{"title":"unfinished\n```\nDone.');
check("a malformed quoted string still ends at a standalone closing fence", /Invalid JSON/.test(incompleteQuote.error) && incompleteQuote.clean === "Plan\n\nDone.", JSON.stringify(incompleteQuote));
const two = extractPptxOps(fence(DATA) + "\n" + fence(DATA));
check("two deck blocks are rejected without a partial deck", !two.ops.length && /one presentation block/.test(two.error));
const mixed = extractPptxOps(fence(DATA) + "\n```pptx\n{bad}\n```");
check("a valid block followed by an invalid block never builds a partial deck", !mixed.ops.length && /one presentation block/.test(mixed.error));
const big = extractPptxOps("```pptx\n" + " ".repeat(100001) + "\n```");
check("oversized JSON is rejected", !big.ops.length && /too large/.test(big.error));
const generic = extractPptxOps("Plan\n" + fence(DATA, "json") + "\nDone.");
check("a clearly deck-shaped generic JSON fence is recognized", generic.ops.length === 1 && generic.summary === "Done." && !generic.clean.includes('"slides"'));
const invalidGeneric = extractPptxOps('Plan\n```json\n{"filename":"a.pptx","slides":[],}\n```\nDone.');
check("malformed deck-shaped generic JSON is rejected strictly", !invalidGeneric.ops.length && /Invalid JSON/.test(invalidGeneric.error) && invalidGeneric.clean === "Plan\n\nDone.");
const partialGeneric = extractPptxOps('Plan\n```json\n{"filename":"a.pptx",');
check("an incomplete generic deck is hidden and rejected", !partialGeneric.ops.length && /incomplete/.test(partialGeneric.error) && partialGeneric.clean === "Plan");
check("unrelated JSON remains visible", extractPptxOps('```json\n{"html":"<p>hello</p>","id":7}\n```').clean.includes('"id"'));
check("an HTML artifact remains an artifact", extractPptxOps("```html\n<div class='slide'>x</div>\n```").clean.includes("```html"));
const oldModel = { filename: "old.pptx", html: SLIDE1 };
check("old HTML-shaped model output is detected for rejection", extractPptxOps(fence(oldModel, "json")).ops.length === 1);

/* Exercise the actual tolerant file parsers after the strict PPTX parser. */
const fileParsers = new Function(`
${["isDocOpPayload", "findJsonValueEnd", "repairJson", "closeTruncatedJson", "parseOpsBody", "normalizeDocumentSummary", "extractPdfOps", "extractDocOps"].map(extract).join("\n")}
return { extractPdfOps, extractDocOps };
`)();
const pdfData = { filename: "report.pdf", template: "form", data: { title: "PDF report" } };
const docData = { filename: "report.docx", template: "document", data: { title: "Word report" } };
for (const parts of [
  [fence(DATA), fence(pdfData, "pdf"), fence(docData, "document")],
  [fence(docData, "document"), fence(pdfData, "pdf"), fence(DATA)],
]) {
  const ppt = extractPptxOps(parts.join("\n"));
  const pdf = fileParsers.extractPdfOps(ppt.clean);
  const doc = fileParsers.extractDocOps(pdf.clean);
  check("mixed PPTX/PDF/Word blocks remain independent in either order", ppt.ops.length === 1 && !ppt.error && pdf.ops.length === 1 && doc.ops.length === 1 && !/```/.test(doc.clean));
}
const mixedInvalidDeck = extractPptxOps(fence(pdfData, "pdf") + '\n```pptx\n{"version":1,}\n```');
check("a malformed deck is not repaired by the PDF parser", /Invalid JSON/.test(mixedInvalidDeck.error) && fileParsers.extractPdfOps(mixedInvalidDeck.clean).ops[0].filename === "report.pdf");

console.log("\nschema validation and code-owned layouts");
const rejected = (name, payload, pattern) => {
  let error = "";
  try { validatePptxData(payload); } catch (e) { error = e.message; }
  check(name, !!error && (!pattern || pattern.test(error)), error);
};
check("the full ten-layout fixture validates", validatePptxData(DATA) === DATA);
for (const [name, change, pattern] of [
  ["wrong version", (d) => { d.version = 2; }, /version/],
  ["string version", (d) => { d.version = "1"; }, /version/],
  ["missing filename", (d) => { delete d.filename; }, /filename/],
  ["non-string filename", (d) => { d.filename = {}; }, /filename/],
  ["overlong filename", (d) => { d.filename = "a".repeat(101); }, /100 characters/],
  ["unknown theme", (d) => { d.theme = "Neon"; }, /theme/],
  ["prototype theme", (d) => { d.theme = "__proto__"; }, /theme/],
  ["no slides", (d) => { d.slides = []; }, /1-50/],
  ["too many slides", (d) => { d.slides = Array(51).fill(clone(SLIDES[0])); }, /1-50/],
  ["slides must be an array", (d) => { d.slides = {}; }, /1-50/],
  ["unknown top-level field", (d) => { d.notes = "x"; }, /unsupported field/],
  ["model HTML on a new deck", (d) => { d.html = SLIDE1; }, /unsupported field/],
  ["missing layout", (d) => { delete d.slides[0].layout; }, /layout/],
  ["unknown layout", (d) => { d.slides[0].layout = "html"; }, /layout/],
  ["prototype layout", (d) => { d.slides[0].layout = "__proto__"; }, /layout/],
  ["extra slide field", (d) => { d.slides[0].style = "color:red"; }, /unsupported field/],
  ["non-object slide", (d) => { d.slides[0] = []; }, /layout/],
  ["extra card field", (d) => { d.slides[4].cards[0].html = "<b>x</b>"; }, /unsupported field/],
]) {
  const bad = clone(DATA); change(bad); rejected(name, bad, pattern);
}
rejected("old {filename, html} model payload is rejected", oldModel, /version/);
rejected("a parsed array is not a presentation object", [DATA], /must be an object/);
const injectedKey = JSON.parse(JSON.stringify(DATA).replace(/^\{/, '{"__proto__":{"polluted":true},'));
rejected("prototype keys are not accepted as presentation fields", injectedKey, /unsupported field/);
check("one-slide decks are allowed", !!validatePptxData({ ...clone(DATA), slides: [clone(SLIDES[0])] }));
check("fifty-slide decks are allowed", !!validatePptxData({ ...clone(DATA), slides: Array.from({length: 50}, () => clone(SLIDES[0])) }));
check("theme names accept casing without adding custom palettes", !!validatePptxData({ ...clone(DATA), theme: "nAtUrE" }));

/* Exercise the bounds on every text field, including every nested item type. */
const setPath = (obj, keys, value) => { const last = keys.pop(); let at = obj; for (const key of keys) at = at[key]; at[last] = value; };
function testTextRule(index, keys, rule, label) {
  const update = (value) => { const d = clone(DATA); setPath(d.slides[index], keys.slice(), value); return d; };
  let error = "";
  try { validatePptxData(update("x".repeat(rule.chars))); } catch (e) { error = e.message; }
  check(label + " accepts its character limit", !error, error);
  rejected(label + " rejects excess characters", update("x".repeat(rule.chars + 1)), /characters/);
  rejected(label + " rejects empty text", update("  "), /nonempty/);
  rejected(label + " rejects newlines", update("one\ntwo"), /single line/);
  rejected(label + " rejects non-text", update(7), /text string/);
  const tooManyWords = Array(rule.words + 1).fill("a").join(" ");
  rejected(label + " rejects excess words", update(tooManyWords), /words/);
}
SLIDES.forEach((slide, i) => {
  const schema = PPTX_LAYOUT_SCHEMAS[slide.layout];
  for (const [key, rule] of Object.entries(schema)) {
    const label = slide.layout + "." + key;
    if (rule.chars) testTextRule(i, [key], rule, label);
    else {
      const low = clone(DATA); low.slides[i][key] = low.slides[i][key].slice(0, rule.min - 1);
      rejected(label + " rejects too few items", low, /must contain/);
      const high = clone(DATA); while (high.slides[i][key].length <= rule.max) high.slides[i][key].push(clone(high.slides[i][key][0]));
      rejected(label + " rejects too many items", high, /must contain/);
      const wrong = clone(DATA); wrong.slides[i][key] = "not an array";
      rejected(label + " rejects a non-array", wrong, /must contain/);
      if (rule.text) testTextRule(i, [key, 0], rule.text, label + "[1]");
      else {
        const badItem = clone(DATA); badItem.slides[i][key][0] = null;
        rejected(label + " rejects a non-object item", badItem, /must be an object/);
        for (const [nested, nestedRule] of Object.entries(rule.fields)) testTextRule(i, [key, 0, nested], nestedRule, label + "[1]." + nested);
      }
    }
  }
});
const unicode = clone(DATA); unicode.slides[0].title = "😀".repeat(44);
check("character limits count Unicode code points", !!validatePptxData(unicode));
unicode.slides[0].title += "😀";
rejected("the 45th emoji exceeds the cover title limit", unicode, /44 characters/);
const invalidUnicode = clone(DATA); invalidUnicode.slides[0].title = "\ud800";
rejected("isolated Unicode surrogates are rejected", invalidUnicode, /invalid Unicode/);

const renderedSlides = renderPptxSlides(DATA);
check("renders exactly ten slide roots", (renderedSlides.match(/class="slide"/g) || []).length === 10);
check("all roots use fixed 960x540 slides", (renderedSlides.match(/width:960px;height:540px;box-sizing:border-box;padding:60px;/g) || []).length === 10);
check("all slides use the chosen background and text colours", (renderedSlides.match(/background:#F0FDF4;color:#14532D/g) || []).length === 10);
check("the cards use the theme's support colour", (renderedSlides.match(/background:#DCFCE7;padding:20px/g) || []).length === 3);
check("statistics keep their unit", renderedSlides.includes(">73%</span>"));
check("section numbers keep leading zeroes", renderedSlides.includes(">02</span>"));
check("timeline events remain independent", (renderedSlides.match(/border-top:4px solid #16A34A/g) || []).length === 3);
check("two columns preserve their own headings and body", /<h3[^>]*>Solar<\/h3><p[^>]*>Sunlight powers/.test(renderedSlides) && /<h3[^>]*>Wind<\/h3><p[^>]*>Turbines turn/.test(renderedSlides));
check("quote and author are separate text elements", /&ldquo;Energy choices shape our future\.&rdquo;<\/p><p[^>]*>— Example author<\/p>/.test(renderedSlides));
check("timeline heading/body, three-card spacing, and column line heights are retained", /font-size:20px;margin:0 0 8px 0;">2025<\/h4><p/.test(renderedSlides) && /gap:16px/.test(renderedSlides) && /line-height:1\.5/.test(renderedSlides));
check("all ten themes exist in the app and generate the correct colours", Object.keys(PPTX_THEME_KEYS).length === 10 && Object.keys(PPTX_THEME_KEYS).every((key) => {
  const d = { ...clone(DATA), theme: key, slides: [clone(SLIDES[4])] };
  const h = renderPptxSlides(d), t = THEME_MAP[key];
  return h.includes("background:" + t.bg + ";color:" + t.text) && h.includes("color:" + t.accent) && h.includes("background:" + t.support);
}));
const injected = clone(DATA);
injected.slides[0].title = "<script>evil()</script>";
injected.slides[4].cards[0].body = '<img src=x onerror="boom()">';
injected.slides[8].prompt = "</p><script>bad()</script>";
const escaped = renderPptxSlides(injected);
check("HTML-like text is escaped and cannot become elements or handlers", escaped.includes("&lt;script&gt;evil()&lt;/script&gt;") && escaped.includes("&lt;img src=x onerror=&quot;boom()&quot;&gt;") && !/<script|<img|<\/p><script/i.test(escaped));
check("injection does not change the slide count", (escaped.match(/class="slide"/g) || []).length === 10);
const originalText = clone(DATA); originalText.slides[0].title = "alliesReliant"; originalText.slides[0].subtitle = "var(--bg) & 25%";
const unchangedHtml = renderPptxSlides(originalText);
check("new slide text is not silently rewritten or truncated", unchangedHtml.includes(">alliesReliant</h1>") && unchangedHtml.includes("var(--bg) &amp; 25%"));
check("new-deck rendering does not interpolate variables in text", pptxRenderHtml({ format: "slide-data-v1", html: unchangedHtml, palette: THEME_MAP.nature }) === unchangedHtml);
check("saved legacy HTML still resolves theme variables", pptxRenderHtml({ html: SLIDE1, palette: THEME_MAP.nature }).includes("background: #F0FDF4"));
check("legacy quote normalization is retained", normalizeSlideHtml("<p style='font-family: 'Inter', sans-serif;'>x</p>").includes("font-family: Inter, sans-serif;"));

(async () => {
  console.log("\nbuilder and saved deck card");
  const assistant = { id: "m1" };
  const built = await runPptxOps([DATA], { id: "c1" }, assistant, "Ten slides.");
  check("builds and stashes an app-generated snapshot", built === assistant.pptx && built.filename === "energy.pptx" && built.html === renderedSlides && built.format === "slide-data-v1");
  check("the selected theme, not the plan, sets the palette", built.palette === THEME_MAP.nature && built.summary === "Ten slides.");
  check("build success reports the filename", statuses.some(([k, t]) => k === "pptx" && t.includes("energy.pptx")) && toasts.some((t) => t.includes("energy.pptx")));
  const unsafeName = { ...clone(DATA), filename: "../../evil/name.pptx" };
  const weird = await runPptxOps([unsafeName], {}, { id: "m2" }, "");
  check("filenames cannot escape the download directory", !/[\\/]/.test(weird.filename) && !weird.filename.includes("..") && weird.filename.endsWith(".pptx"), weird.filename);
  check("a missing extension is supplied once", safePptxName("cats") === "cats.pptx" && safePptxName("cats.pptx") === "cats.pptx");
  check("empty operations do not build anything", await runPptxOps([], {}, { id: "m3" }, "") === null);
  /* Exercise the real browser-fit guard with controllable geometry. */
  const fitEvents = [];
  const bounds = { left: 0, top: 0, right: 960, bottom: 540 };
  const textBox = { clientWidth: 800, scrollWidth: 800, clientHeight: 30, scrollHeight: 30, getBoundingClientRect: () => ({ left: 60, top: 60, right: 860, bottom: 90 }) };
  const fitSlide = { clientWidth: 960, scrollWidth: 960, clientHeight: 540, scrollHeight: 540, getBoundingClientRect: () => bounds, querySelectorAll: () => [textBox] };
  const fitContainer = { style: {}, setAttribute() {}, getBoundingClientRect() {}, querySelectorAll: () => [fitSlide], remove: () => fitEvents.push("remove") };
  const fit = new Function("document", "sanitizeSlideHtml", "applyPptxStyles", "getComputedStyle", extract("ensurePptxFits") + "\nreturn ensurePptxFits;")(
    { body: { appendChild: () => fitEvents.push("append") } }, () => fitContainer, (c) => c, () => ({ fontSize: "18px" })
  );
  await fit("app-owned markup");
  check("a fitting slide is measured off-screen and cleaned up", fitEvents.join(",") === "append,remove");
  fitEvents.length = 0; textBox.scrollWidth = 1000; let fitError = "";
  try { await fit("app-owned markup"); } catch (e) { fitError = e.message; }
  check("too-wide text is rejected with a slide number and cleaned up", /Slide 1.*does not fit/.test(fitError) && fitEvents.join(",") === "append,remove");
  fitEvents.length = 0; textBox.scrollWidth = 800; fitSlide.scrollHeight = 600; fitError = "";
  try { await fit("app-owned markup"); } catch (e) { fitError = e.message; }
  check("vertical overflow is rejected and cleaned up", /Slide 1.*does not fit/.test(fitError) && fitEvents.join(",") === "append,remove");
  check("the builder checks fit before stashing a new deck", extract("runPptxOps").indexOf("await ensurePptxFits(html)") < extract("runPptxOps").indexOf("assistant.pptx = built"));
  const invalidAssistant = { id: "m4" }; let buildError = "";
  try { await runPptxOps([oldModel], {}, invalidAssistant, ""); } catch (e) { buildError = e.message; }
  check("a model HTML payload cannot build or stash a deck", !!buildError && !invalidAssistant.pptx);
  let multiError = "";
  try { await runPptxOps([DATA, DATA], {}, invalidAssistant, ""); } catch (e) { multiError = e.message; }
  check("the builder refuses multiple payloads too", /one presentation block/.test(multiError) && !invalidAssistant.pptx);
  const card = pptxCardHtml({ id: "m5", pptx: built });
  check("new cards show ten slides and both actions", card.includes("10 slides") && card.includes("data-pptx-open") && card.includes("data-pptx-dl"));
  const legacyCard = pptxCardHtml({ id: "old", pptx: { filename: "old.pptx", html: SLIDE1 + SLIDE2, summary: "Saved earlier." } });
  check("saved HTML decks still get a preview/download card", legacyCard.includes("2 slides") && legacyCard.includes("old.pptx") && legacyCard.includes("data-pptx-open") && legacyCard.includes("data-pptx-dl"));
  check("card HTML never embeds slide markup", !card.includes("<h1") && !legacyCard.includes("<h1"));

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
  check("strips scripts before the HTML enters the page", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\)\)/.test(dl));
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
const pptxRenderHtml = (pptx) => pptx.html;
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

  console.log("\nprompt and skill contract");
  const docAt = src.indexOf("const PPT_TOOL_DOC = `");
  const docSrc = src.slice(docAt, src.indexOf("`;", docAt));
  const runtimeDoc = new Function(docSrc + "`;\nreturn PPT_TOOL_DOC;")();
  const exampleText = (runtimeDoc.match(/```pptx\n([\s\S]*?)\n```/) || [])[1];
  let example = {};
  try { example = JSON.parse(exampleText); } catch (_) {}
  let promptValid = true;
  try { validatePptxData(example); } catch (_) { promptValid = false; }
  check("the actual system prompt contains a valid data-only example", promptValid && !Object.hasOwn(example, "html"));
  check("the prompt documents all ten supported layouts", Object.keys(PPTX_LAYOUT_SCHEMAS).every((name) => runtimeDoc.includes("- " + name + ":")));
  check("the prompt lists all ten supported themes", Object.keys(PPTX_THEME_KEYS).every((name) => runtimeDoc.includes(THEME_MAP[name].name)));
  check("the prompt forbids model markup and demands strict JSON", /Do not write HTML, CSS/.test(runtimeDoc) && /never use trailing commas/.test(runtimeDoc) && !/"html"\s*:/.test(runtimeDoc));
  check("the prompt states the version and slide count bounds", /version \(the number 1\)/.test(runtimeDoc) && /1-50 slide objects/.test(runtimeDoc));
  const pptSkill = fs.readFileSync(path.join(__dirname, ".github", "skills", "pptx-generation", "SKILL.md"), "utf8");
  let skillExample = {};
  try { skillExample = JSON.parse((pptSkill.match(/```pptx\n([\s\S]*?)\n```/) || [])[1]); } catch (_) {}
  let skillValid = true;
  try { validatePptxData(skillExample); } catch (_) { skillValid = false; }
  check("the server-loaded skill contains a valid data-only example", skillValid && !Object.hasOwn(skillExample, "html"));
  check("the skill documents each layout", Object.keys(PPTX_LAYOUT_SCHEMAS).every((name) => pptSkill.includes("`" + name + "`")));
  for (const [name, schema] of Object.entries(PPTX_LAYOUT_SCHEMAS)) {
    const promptLine = runtimeDoc.split("\n").find((line) => line.startsWith("- " + name + ":")) || "";
    const skillLine = pptSkill.split("\n").find((line) => line.startsWith("| `" + name + "`")) || "";
    const limits = [];
    for (const rule of Object.values(schema)) {
      if (rule.chars) limits.push(rule.chars + "/" + rule.words);
      else if (rule.text) limits.push(rule.text.chars + "/" + rule.text.words);
      else for (const nested of Object.values(rule.fields)) limits.push(nested.chars + "/" + nested.words);
    }
    check(name + " limits agree across schema, prompt and skill", limits.every((limit) => promptLine.includes(limit) && skillLine.includes(limit)), limits.join(", "));
  }
  check("the skill explains errors, legacy decks and unembedded fonts", /visible error/.test(pptSkill) && /Existing saved HTML decks remain/.test(pptSkill) && /Fonts are not embedded/.test(pptSkill));
  const sanitizeBody = extract("sanitizeSlideHtml");
  check("legacy slide markup is normalized and sanitized before use", /normalizeSlideHtml\(html\)/.test(sanitizeBody) && /script, style, iframe/.test(sanitizeBody) && /img, svg/.test(sanitizeBody));

  /* Pin the exact structural baseline for every app-owned layout. */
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
  const trees = SLIDES.map((slide) => parseTree(renderPptxSlides({ ...clone(DATA), slides: [clone(slide)] })));
  check("each layout creates exactly one balanced slide", trees.every((tree) => tree && tree.tag === "div" && /class="slide"/.test(tree.open)));
  check("cover has separate title and subtitle", tags(trees[0]) === "h1,p" && /margin:0 0 20px 0/.test(trees[0].children[0].open));
  check("agenda has four independent numbered rows", tags(trees[1]) === "h2,div,div,div,div" && trees[1].children.slice(1).every((row) => tags(row) === "span,p"));
  check("section has a number and title", tags(trees[2]) === "span,h1");
  check("two columns have independent headings and paragraphs", tags(trees[3]) === "h2,div" && trees[3].children[1].children.every((col) => tags(col) === "h3,p"));
  check("three cards have independent headings and paragraphs", tags(trees[4]) === "h2,div" && trees[4].children[1].children.length === 3 && trees[4].children[1].children.every((card) => tags(card) === "h3,p"));
  check("stat has a value and explanation", tags(trees[5]) === "span,p");
  check("quote has a quote and author", tags(trees[6]) === "p,p");
  check("timeline has three event cards", tags(trees[7]) === "h2,div" && trees[7].children[1].children.length === 3 && trees[7].children[1].children.every((event) => tags(event) === "h4,p"));
  check("Q&A and closing have separate text elements", tags(trees[8]) === "span,p" && tags(trees[9]) === "h1,p");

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
  check("download injects styles after sanitization", /applyPptxStyles\(sanitizeSlideHtml\(pptxRenderHtml\(pptx\)\)\)/.test(dl));
  check("preview injects the same styles after sanitization", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\)\)/.test(pv) && /applyPptxStyles\(wrap\)/.test(pv));
  check("the trusted style element is never a fallback slide", /\.filter\(\(el\) => el\.tagName !== "STYLE"\)/.test(dl));

  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  check("the page loads Montserrat and Inter", /fonts\.googleapis\.com\/css2\?family=Inter:wght@400;500;600;700;800&family=Montserrat:wght@400;500;600;700;800/.test(html));
  check("font embedding remains disabled", /autoEmbedFonts:\s*false/.test(dl) && !/autoEmbedFonts:\s*true/.test(src));

  console.log("\nstreaming, errors and legacy compatibility");
  const plan = "Theme: Nature. Ten slides.";
  const half = plan + '\n\n```pptx\n{"version":1,"filename":"energy.pptx","theme":"Nature","slides":[';
  check("the live plan hides an unclosed presentation block", condenseDocumentPlan(visibleDocumentPlan(half)) === plan);
  check("clipboard/speech/export text excludes incomplete data", visibleDocumentText(half) === plan && !md(half).includes('"filename"'));
  check("a completed deck is removed from visible text but leaves its note", visibleDocumentText(reply) === plan + "\n\nA concise overview of the transition.");
  check("malformed slide JSON is removed from visible text", !visibleDocumentText('Plan\n```pptx\n{"filename":"bad.pptx",}\n```\nDone').includes("bad.pptx"));
  const genericPartial = plan + '\n```json\n{"filename":"energy.pptx",';
  check("an identifiable incomplete generic deck is hidden in the live plan", condenseDocumentPlan(visibleDocumentPlan(genericPartial)) === plan);
  const streamSource = extract("stream");
  check("the stream extracts PPTX before the tolerant tool parsers", streamSource.indexOf("const pptxResult") < streamSource.indexOf("extractOps(afterPptx)") && streamSource.indexOf("extractOps(afterPptx)") < streamSource.indexOf("extractTaskOps(afterMem)"));
  check("the stream recognises a malformed deck during painting", /pptxParsed\.ops\.length > 0 \|\| !!pptxParsed\.error/.test(streamSource));
  check("presentation errors set persistent retryable failure state", /assistant\.error = true/.test(streamSource) && /assistant\.retryable = true/.test(streamSource) && /setStatusFor\(chat, "pptxerror"/.test(streamSource));
  check("presentation errors discard any partial card and success prose", /delete assistant\.pptx/.test(streamSource) && /The presentation could not be created:/.test(streamSource));
  check("presentation errors cannot be replaced by Answer ready", /lastKind !== "pptxerror"/.test(streamSource) && /if \(presentationFailure && !stopped\)/.test(streamSource));
  check("the final card refresh clears a skeleton", /refreshDocCard\(assistant, liveNode\)/.test(streamSource) && /oldPptx\.remove\(\)/.test(extract("refreshDocCard")));
  check("network failures cannot render in-flight deck JSON as an error", /if \(hasPendingDeck\)/.test(streamSource) && /visibleDocumentPlan\(acc\)/.test(streamSource));
  check("a stopped incomplete turn is not turned into a fake deck", /if \(!stopped && !presentationFailure && pptxOps\.length\)/.test(streamSource));
  check("new and old decks share the same sanitized preview/export path", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\)\)/.test(dl) && /sanitizeSlideHtml\(pptxRenderHtml\(pptx\)\)/.test(pv));

  /* A second turn may start during the async browser fit check. Its status
     and stop button must not be overwritten by the older build finishing. */
  const liveStatus = new Map(), statusEvents = [];
  const firstMessage = { id: "first" }, secondMessage = { id: "second" };
  const statusChat = { id: "same-chat", msgs: [firstMessage, secondMessage] };
  const setFileStatus = new Function("liveStreams", "logStep", "currentStatusMsg", "STATUS", extract("setStatusFor") + "\nreturn setStatusFor;")(
    liveStatus, (m, kind, label, detail) => statusEvents.push([m.id, kind, detail]), () => secondMessage, { pptx: { text: "Creating" }, done: { text: "Ready" } }
  );
  liveStatus.set(statusChat.id, { msgId: secondMessage.id, status: "writing" });
  setFileStatus(statusChat, "pptx", "first deck", firstMessage);
  check("an older build reports to its own message, not a newer stream", statusEvents[0][0] === "first" && liveStatus.get(statusChat.id).status === "writing");
  setFileStatus(statusChat, "done", "second reply", secondMessage);
  check("the active turn can still update its own status", statusEvents[1][0] === "second" && liveStatus.get(statusChat.id).status === "done");
  liveStatus.clear();
  setFileStatus(statusChat, "done", "first deck", firstMessage);
  check("an older build still finishes when the newer turn has ended", statusEvents[2][0] === "first" && !liveStatus.has(statusChat.id));
  check("a completed build does not clear a later active stream", /if \(!streams\.has\(chat\.id\)\) setBusy\(false, chat\.id\)/.test(streamSource) && /liveStreams\.get\(chat\.id\).*msgId === assistant\.id/.test(streamSource));
  check("PPTX build and error statuses name the originating message", /setStatusFor\(chat, "pptx",[^\n]*assistant\)/.test(extract("runPptxOps")) && /setStatusFor\(chat, "pptxerror",[^\n]*assistant\)/.test(streamSource));

  /* Reloading an interrupted message must not let DOC/PDF's tolerant
     recovery turn slide JSON into some other file, or lose a saved deck. */
  const loadMessages = new Function("storedMessages", "extractPptxOps", "extractPdfOps", "extractDocOps", `
const CFG = { storeKey: "test" }, defaults = {}, localStorage = { getItem: () => JSON.stringify({ chats: [{ id: "chat", msgs: storedMessages }], webLinked: true }) };
const S = { settings: {} }, parseDueText = () => null;
const safeDocxName = (name) => name, docTemplateKey = (name) => name;
const condenseDocumentPlan = (text) => text, deriveDocumentPlan = () => "Document";
${extract("load")}
load(); return S.chats[0].msgs;
`);
  const docShapedDeck = { ...clone(DATA), template: "document", data: { title: "Not a Word operation" } };
  const rawDeck = "Plan.\n" + fence(docShapedDeck);
  const rawLegacy = "Old plan.\n" + fence(oldModel);
  const rawMixedDoc = fence(DATA) + "\n" + fence(docData, "document");
  const rawMixedPdf = '```pptx\n{"version":1,}\n```\n' + fence(pdfData, "pdf");
  const restored = loadMessages([
    { role: "assistant", content: rawDeck },
    { role: "assistant", content: rawDeck, pptx: { filename: "saved.pptx", html: SLIDE1 } },
    { role: "assistant", content: rawMixedDoc },
    { role: "assistant", content: rawMixedPdf },
    { role: "assistant", content: fence(docData, "document") },
    { role: "assistant", content: fence(pdfData, "pdf") },
    { role: "assistant", content: rawLegacy },
  ], extractPptxOps, fileParsers.extractPdfOps, fileParsers.extractDocOps);
  check("an interrupted deck is preserved and cannot be recovered as Word", restored[0].content === rawDeck && !restored[0].doc && !restored[0].pptx);
  check("a saved legacy deck survives even alongside doc-shaped raw slide data", restored[1].content === rawDeck && restored[1].pptx.html === SLIDE1 && !restored[1].doc);
  check("a separate Word block can still be recovered beside a saved raw deck", restored[2].doc.filename === "report.docx" && restored[2].content === rawMixedDoc && !restored[2].pptx);
  check("a separate PDF block can still be recovered beside a malformed deck", restored[3].pdf.filename === "report.pdf" && restored[3].content === rawMixedPdf && !restored[3].pptx);
  check("ordinary Word and PDF recovery still works", restored[4].doc.filename === "report.docx" && restored[5].pdf.filename === "report.pdf");
  check("old raw HTML without a saved card is retained, not built as a new deck", restored[6].content === rawLegacy && !restored[6].pptx && !restored[6].doc);

  const reloadedLegacy = JSON.parse(JSON.stringify({ filename: "saved.pptx", html: SLIDE1 + SLIDE2, palette: THEME_MAP.midnight }));
  check("a saved legacy deck survives serialization and is preview/download ready", pptxCardHtml({ id: "reload", pptx: reloadedLegacy }).includes("2 slides") && pptxRenderHtml(reloadedLegacy).includes("background: #111827"));
  const reloadedNew = JSON.parse(JSON.stringify(built));
  check("a new deck survives serialization without changing its generated markup", reloadedNew.format === "slide-data-v1" && pptxRenderHtml(reloadedNew) === built.html);
  check("legacy secondary and support palette variables are preserved", stripThemeVars("var(--secondary) var(--support)", THEME_MAP.academic) === "#62596A #D6BFB5");
  check("legacy theme names continue to resolve", paletteFromSummary("Theme: Vintage Olive").bg === "#EDE6D1" && paletteFromSummary("Theme: Academic Neutral").bg === "#F4EAE4");
  check("the existing subject theme selector remains available", getRandomTheme("space technology").name === "Midnight" && getRandomTheme("nature and ecology").name === "Nature Green");
  check("conversion remains on-demand and occurs in one place", !/exportToPptx\s*\(/.test(extract("runPptxOps")) && (src.match(/await exportToPptx\(/g) || []).length === 1);
  check("service-worker cache was bumped for the changed shell", /openchat-v41/.test(fs.readFileSync(path.join(__dirname, "sw.js"), "utf8")));

  console.log("\n" + pass + " passed, " + fails.length + " failed");
  if (fails.length) fails.forEach((f) => console.log("  - " + f));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
