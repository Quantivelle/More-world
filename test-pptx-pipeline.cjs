/* PPTX semantic-HTML, parsing, safety, persistence and export regressions.
   Uses a small test DOM for validation and UI stubs, so it has no npm runtime
   dependencies. Real browser and PowerPoint-viewer QA are still necessary. */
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

/* A deliberately small fixture DOM, not a replacement for a browser HTML
   parser. It implements the DOM operations used by validateSemanticPptx for
   balanced test snippets, including text, comments, attributes and entities. */
const unescapeHtml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (_, entity) => {
  const key = entity.toLowerCase();
  if (key[0] === "#") return String.fromCodePoint(key[1] === "x" ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10));
  return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" }[key];
});
const escapeHtml = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
class TestNode {
  constructor(type, tag, text) { this.nodeType = type; this.tagName = tag ? tag.toUpperCase() : undefined; this.text = text || ""; this.childNodes = []; this.parentNode = null; this.attrs = {}; }
  append(node) { node.parentNode = this; this.childNodes.push(node); return node; }
  get children() { return this.childNodes.filter((n) => n.nodeType === 1); }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get previousElementSibling() {
    if (!this.parentNode) return null;
    const siblings = this.parentNode.children, i = siblings.indexOf(this);
    return i > 0 ? siblings[i - 1] : null;
  }
  get textContent() { return this.nodeType === 3 ? this.text : this.childNodes.filter((n) => n.nodeType !== 8).map((n) => n.textContent).join(""); }
  get classList() {
    const tokens = String(this.attrs.class || "").split(/\s+/).filter(Boolean);
    tokens.contains = (s) => tokens.includes(s);
    return tokens;
  }
  get attributes() { return Object.entries(this.attrs).map(([name, value]) => ({ name, value })); }
  getAttribute(name) { return Object.hasOwn(this.attrs, name) ? this.attrs[name] : null; }
  setAttribute(name, value) { this.attrs[name] = String(value); }
  querySelectorAll(selector) {
    if (selector !== "*") throw new Error("unexpected test selector: " + selector);
    const out = [];
    const visit = (n) => n.children.forEach((child) => { out.push(child); visit(child); });
    visit(this); return out;
  }
}
function testParseHtml(html) {
  const fragment = new TestNode(11), stack = [fragment];
  const tokens = String(html).match(/<!--[\s\S]*?-->|<\/?[a-zA-Z][^>]*>|[^<]+|</g) || [];
  const voidTags = new Set(["IMG", "BR", "META", "LINK", "INPUT", "SOURCE", "TRACK"]);
  for (const token of tokens) {
    const parent = stack[stack.length - 1];
    if (token.startsWith("<!--")) { parent.append(new TestNode(8, null, token.slice(4, -3))); continue; }
    const closing = /^<\/([a-z][\w-]*)\s*>$/i.exec(token);
    if (closing) {
      if (stack.length < 2 || stack[stack.length - 1].tagName !== closing[1].toUpperCase()) throw new Error("unbalanced fixture HTML");
      stack.pop(); continue;
    }
    const opening = /^<([a-z][\w-]*)([\s\S]*?)\/?\s*>$/i.exec(token);
    if (opening) {
      const node = parent.append(new TestNode(1, opening[1]));
      const re = /([^\s=/'"<>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
      for (const m of opening[2].matchAll(re)) node.attrs[m[1].toLowerCase()] = unescapeHtml(m[2] ?? m[3] ?? m[4] ?? "");
      if (!voidTags.has(node.tagName) && !/\/>$/.test(token)) stack.push(node);
      continue;
    }
    parent.append(new TestNode(3, null, unescapeHtml(token)));
  }
  if (stack.length !== 1) throw new Error("unbalanced fixture HTML");
  return fragment;
}
function testSerialize(node) {
  if (node.nodeType === 3) return escapeHtml(node.text);
  if (node.nodeType === 8) return "<!--" + node.text + "-->";
  const content = node.childNodes.map(testSerialize).join("");
  if (node.nodeType === 11) return content;
  const attrs = Object.entries(node.attrs).map(([k, v]) => " " + k + '="' + escapeHtml(v).replace(/"/g, "&quot;") + '"').join("");
  return "<" + node.tagName.toLowerCase() + attrs + ">" + content + "</" + node.tagName.toLowerCase() + ">";
}
const testDocument = {
  createElement(tag) {
    if (tag !== "template") throw new Error("unexpected test element: " + tag);
    return {
      content: null,
      set innerHTML(value) { this.content = testParseHtml(value); },
      get innerHTML() { return testSerialize(this.content); },
    };
  },
};

const statuses = [], toasts = [], fitCalls = [];
const sandbox = new Function("$", "setStatusFor", "toast", "refreshDocCard", "document", "fitCalls", `
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (id, cls) => '<svg class="' + (cls || "ic") + '"><use href="#' + id + '"/></svg>';
const looksLikeToolCallCode = () => false;
const isTaskToolFenceLang = (l) => /^(?:task|tasks|reminder|todo|todos)$/.test(String(l || "").toLowerCase().trim());
const extractDocOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
const extractPdfOps = (t) => ({ ops: [], clean: String(t == null ? "" : t) });
const stripToolCallCode = (t) => String(t == null ? "" : t);
const deriveDocumentPlan = () => "";
const inlineMd = (t) => String(t == null ? "" : t);
const ensurePptxFits = async (...args) => { fitCalls.push(args); };
let lastDeckTheme = "";
${extractObject("THEME_MAP")}
${extractObject("PPTX_THEME_KEYS")}
${[
  "isDocFenceLang", "isPdfFenceLang", "isPptxFenceLang", "countPptxSlideClasses", "looksLikeSlideDeck",
  "looksLikeSlideDeckText", "findPptxFenceClose", "extractPptxOps", "unfinishedWork",
  "visibleDocumentPlan", "condenseDocumentPlan", "stripPptxPayload", "visibleDocumentText",
  "stripThemeVars", "pptxRenderHtml", "getRandomTheme", "paletteFromSummary", "md", "pptxCardHtml",
  "requestedPptxSlideCount", "hasInvalidPptxCharacters", "validateSemanticPptxData", "parsePptxColorStyle", "hasPptxMarkdown", "validateSemanticPptx",
  "safePptxName", "runPptxOps", "normalizeSlideHtml",
].map(extract).join("\n")}
return { isPptxFenceLang, countPptxSlideClasses, extractPptxOps, unfinishedWork, visibleDocumentPlan, condenseDocumentPlan,
  stripPptxPayload, visibleDocumentText, stripThemeVars, pptxRenderHtml, getRandomTheme, paletteFromSummary,
  md, pptxCardHtml, requestedPptxSlideCount, validateSemanticPptxData, parsePptxColorStyle, validateSemanticPptx,
  safePptxName, runPptxOps, THEME_MAP, PPTX_THEME_KEYS, normalizeSlideHtml };
`)(() => ({ querySelector: () => null }), (c, k, t) => statuses.push([k, t]), (t) => toasts.push(t), () => {}, testDocument, fitCalls);
const { isPptxFenceLang, countPptxSlideClasses, extractPptxOps, unfinishedWork, visibleDocumentPlan, condenseDocumentPlan,
  stripPptxPayload, visibleDocumentText, stripThemeVars, pptxRenderHtml, getRandomTheme, paletteFromSummary,
  md, pptxCardHtml, requestedPptxSlideCount, validateSemanticPptxData, parsePptxColorStyle, validateSemanticPptx,
  safePptxName, runPptxOps, THEME_MAP, PPTX_THEME_KEYS, normalizeSlideHtml } = sandbox;

const root = (body, centered = false, style = "background:#F0FDF4;color:#14532D;") =>
  `<div class='slide${centered ? " center" : ""}'${style == null ? "" : ` style='${style}'`}>${body}</div>`;
const SLIDES = [
  root("<h1 style='color:#16A34A;'>Energy for Tomorrow</h1><p>A practical overview</p>", true),
  root("<h2>Agenda</h2><div class='cards'><div class='card'><h3>1. The challenge</h3></div><div class='card'><h3>2. Generation</h3></div><div class='card'><h3>3. Grid solutions</h3></div></div>"),
  root("<span class='huge'>02</span><h1>A cleaner grid</h1>", true),
  root("<h2>Options</h2><div class='row'><div class='col'><h3>Solar</h3><p>Sunlight powers the grid.</p></div><div class='col'><h3>Wind</h3><p>Turbines turn moving air into electricity.</p></div></div>"),
  root("<h2>Priorities</h2><div class='cards'><div class='card'><h3>Generate</h3><p>Expand renewable power.</p></div><div class='card'><h3>Store</h3><p>Balance supply and demand.</p></div><div class='card'><h3>Connect</h3><p>Modernize the grid.</p></div></div>"),
  root("<span class='hero-number'>73%</span><p>A sample statistic with its unit.</p>", true),
  root("<p class='quote'>Energy choices shape our future.</p><p>— Example author</p>", true),
  root("<h2>Milestones</h2><div class='timeline'><div style='border-top-color:#16A34A;'><h4>2025</h4><p>Plan the transition.</p></div><div style='border-top-color:#16A34A;'><h4>2030</h4><p>Expand the grid.</p></div><div style='border-top-color:#16A34A;'><h4>2040</h4><p>Review progress.</p></div></div>"),
  root("<span class='huge'>Q&amp;A</span><p>What questions remain?</p>", true),
  root("<h1>Thank you</h1><p>Let's build a cleaner future.</p>", true),
];
const DATA = { filename: "energy.pptx", html: SLIDES.join("") };
const EXPECTED_THEMES = {
  midnight: ["#111827", "#F9FAFB", "#3B82F6"], obsidian: ["#000000", "#FFFFFF", "#FBBF24"],
  ocean: ["#0F172A", "#E2E8F0", "#0EA5E9"], crimson: ["#2A0A0A", "#FEF2F2", "#EF4444"],
  minimal: ["#FFFFFF", "#111827", "#6366F1"], vintage: ["#FDF6E3", "#334155", "#D97706"],
  pastel: ["#FDF2F8", "#4C0519", "#EC4899"], corporate: ["#F3F4F6", "#111827", "#0284C7"],
  nature: ["#F0FDF4", "#14532D", "#16A34A"], slate: ["#1E293B", "#F1F5F9", "#10B981"],
};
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
check("parses one complete semantic object", parsed.ops.length === 1 && !parsed.error && parsed.ops[0].html === DATA.html);
check("keeps the filename", parsed.ops[0].filename === "energy.pptx");
check("removes the payload but retains plan and prose", parsed.clean.startsWith("Theme: Nature") && parsed.clean.endsWith("A concise overview of the transition.") && !parsed.clean.includes('"html"'));
check("captures the summary after the block", parsed.summary === "A concise overview of the transition.");
check("does not expose JSON in the chat bubble", !md(reply).includes('"html"') && md(reply).includes("Theme: Nature"));
for (const [name, body] of [
  ["trailing comma", '{"filename":"x.pptx",}'],
  ["single quotes", "{'filename':'x.pptx'}"],
  ["comment", '{"filename":"x.pptx" /* no */}'],
  ["two JSON values", '{"filename":"x"}{"filename":"y"}'],
  ["prose", 'not JSON'],
  ["truncated value", '{"filename":"x.pptx","html":'],
  ["raw newline inside a string", '{"html":"one\ntwo"}'],
]) {
  const r = extractPptxOps("Plan\n```pptx\n" + body + "\n```\nFinished.");
  check(name + " is rejected, hidden, and not repaired", !r.ops.length && /Invalid JSON/.test(r.error) && !r.clean.includes(body) && r.clean.includes("Finished."), JSON.stringify(r));
}
const missingFence = extractPptxOps("Plan\n```pptx\n" + JSON.stringify(DATA));
check("a missing closing fence never becomes a deck", !missingFence.ops.length && /incomplete/.test(missingFence.error) && missingFence.clean === "Plan");
check("an unfinished deck requests continuation", /left open/.test(unfinishedWork("Plan\n```pptx\n" + JSON.stringify(DATA))));
const withTicks = clone(DATA); withTicks.html = withTicks.html.replace("A practical overview", 'A ``` marker and a "quote"');
const ticksReply = "Plan\n" + fence(withTicks) + "\nDone.";
check("backticks inside JSON strings are not mistaken for a fence", extractPptxOps(ticksReply).ops[0].html === withTicks.html && !unfinishedWork(ticksReply));
const incompleteQuote = extractPptxOps('Plan\n```pptx\n{"html":"unfinished\n```\nDone.');
check("a malformed quoted string still ends at a standalone closing fence", /Invalid JSON/.test(incompleteQuote.error) && incompleteQuote.clean === "Plan\n\nDone.", JSON.stringify(incompleteQuote));
const two = extractPptxOps(fence(DATA) + "\n" + fence(DATA));
check("two deck blocks are rejected without a partial deck", !two.ops.length && /one presentation block/.test(two.error));
const mixed = extractPptxOps(fence(DATA) + "\n```pptx\n{bad}\n```");
check("a valid block followed by an invalid block never builds a partial deck", !mixed.ops.length && /one presentation block/.test(mixed.error));
const big = extractPptxOps("```pptx\n" + " ".repeat(100001) + "\n```");
check("oversized JSON is rejected", !big.ops.length && /too large/.test(big.error));
const generic = extractPptxOps("Plan\n" + fence(DATA, "json") + "\nDone.");
check("a deck-shaped generic JSON fence is recognized", generic.ops.length === 1 && generic.summary === "Done." && !generic.clean.includes('"html"'));
const genericCentered = { filename: "deck", html: "<div class='center slide'><h1>Title</h1></div>" };
check("generic decks recognize slide class tokens in either order", extractPptxOps(fence(genericCentered, "json")).ops.length === 1);
const invalidGeneric = extractPptxOps('Plan\n```json\n{"filename":"a.pptx","html":"x",}\n```\nDone.');
check("malformed deck-shaped generic JSON is rejected strictly", !invalidGeneric.ops.length && /Invalid JSON/.test(invalidGeneric.error) && invalidGeneric.clean === "Plan\n\nDone.");
const partialGeneric = extractPptxOps('Plan\n```json\n{"filename":"a.pptx",');
check("an incomplete generic deck is hidden and rejected", !partialGeneric.ops.length && /incomplete/.test(partialGeneric.error) && partialGeneric.clean === "Plan");
const htmlFirstPartial = extractPptxOps('Plan\n```json\n{"html":"<div class=\\"slide center\\">');
check("a generic semantic payload is hidden when HTML precedes its filename", /incomplete/.test(htmlFirstPartial.error) && htmlFirstPartial.clean === "Plan");
check("unrelated JSON remains visible", extractPptxOps('```json\n{"html":"<p>hello</p>","id":7}\n```').clean.includes('"id"'));
check("an HTML artifact remains an artifact", extractPptxOps("```html\n<div class='slide'>x</div>\n```").clean.includes("```html"));
const oldModel = { filename: "old.pptx", html: SLIDE1 };
check("legacy-looking markup is detected even under a generic label", extractPptxOps(fence(oldModel, "json")).ops.length === 1);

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
const mixedInvalidDeck = extractPptxOps(fence(pdfData, "pdf") + '\n```pptx\n{"filename":"broken.pptx",}\n```');
check("a malformed deck is not repaired by the PDF parser", /Invalid JSON/.test(mixedInvalidDeck.error) && fileParsers.extractPdfOps(mixedInvalidDeck.clean).ops[0].filename === "report.pdf");

console.log("\nsemantic schema and HTML validation");
const rejected = (name, payload, pattern, expected, plan = "Theme: Nature") => {
  let error = "";
  try { validateSemanticPptx(payload, expected, plan); } catch (e) { error = e.message; }
  check(name, !!error && (!pattern || pattern.test(error)), error);
};
const replaceHtml = (from, to) => ({ ...clone(DATA), html: DATA.html.replace(from, to) });
const oneSlide = (body, centered = false, style) => ({ filename: "one.pptx", html: root(body, centered, style) });
check("the exact two-field data contract validates", validateSemanticPptxData(DATA) === DATA);
for (const [name, payload, pattern] of [
  ["a parsed array is not a deck", [DATA], /must be an object/],
  ["a null payload is not a deck", null, /must be an object/],
  ["missing filename", { html: DATA.html }, /filename/],
  ["missing html", { filename: "x.pptx" }, /html/],
  ["non-string filename", { ...DATA, filename: {} }, /filename/],
  ["blank filename", { ...DATA, filename: " " }, /filename/],
  ["overlong filename", { ...DATA, filename: "a".repeat(101) }, /100 characters/],
  ["filename control characters", { ...DATA, filename: "a\nb.pptx" }, /one line/],
  ["non-string html", { ...DATA, html: [] }, /markup/],
  ["empty html", { ...DATA, html: "  " }, /markup/],
  ["oversized html", { ...DATA, html: "a".repeat(100001) }, /too large/],
  ["extra top-level field", { ...DATA, notes: "x" }, /unsupported field/],
  ["data-only new model response", { version: 1, filename: "x.pptx", theme: "Nature", slides: [] }, /filename and html/],
  ["legacy inline sizing in a new response", oldModel, /permitted|style/],
  ["HTML control characters", { ...DATA, html: DATA.html + "\u0001" }, /invalid character/],
  ["XML noncharacters", { ...DATA, html: DATA.html + "\ufffe" }, /invalid character/],
  ["encoded control character in slide text", oneSlide("<h1>Bad&#1;Text</h1>"), /invalid character/],
  ["encoded control character in an attribute", oneSlide("<h1 style='color:&#1;#16A34A'>Title</h1>"), /invalid character/],
  ["isolated high surrogate", { ...DATA, filename: "bad\ud800.pptx" }, /invalid character/],
  ["isolated low surrogate", { ...DATA, html: DATA.html + "\udc00" }, /invalid character/],
  ["surrogates cannot be paired across fields", { filename: "bad\ud800", html: "\udc00" + DATA.html }, /invalid character/],
]) rejected(name, payload, pattern);
const injectedKey = JSON.parse(JSON.stringify(DATA).replace(/^\{/, '{"__proto__":{"polluted":true},'));
rejected("prototype keys cannot be presentation fields", injectedKey, /unsupported field/);
check("Unicode pairs are accepted", !!validateSemanticPptx(oneSlide("<h1>Energy 😀</h1>"), 1, "Theme: Nature"));
const validated = validateSemanticPptx(DATA, 10, "Theme: Nature");
check("the complete ten-layout fixture validates", validated.slideCount === 10 && validated.palette === THEME_MAP.nature);
check("validation preserves content and the selected theme", validated.html.includes("Energy for Tomorrow") && validated.html.includes("73%") && validated.html.includes("#F0FDF4"));
check("validation does not mutate model input", DATA.html === SLIDES.join(""));
check("one-slide decks are allowed", validateSemanticPptx({ ...DATA, html: SLIDES[0] }, 1, "Theme: Nature").slideCount === 1);
check("fifty-slide decks are allowed", validateSemanticPptx({ ...DATA, html: SLIDES[0].repeat(50) }, 50, "Theme: Nature").slideCount === 50);
rejected("no slide roots", { ...DATA, html: "ordinary text" }, /top level|slides/);
rejected("too many slides", { ...DATA, html: SLIDES[0].repeat(51) }, /1-50/);
rejected("a slide cannot contain excessive elements", oneSlide("<span>x</span>".repeat(501)), /too many elements/);
rejected("deeply nested markup is bounded", oneSlide("<span>".repeat(22) + "x" + "</span>".repeat(22)), /nested elements/);
rejected("explicit requested count must match", DATA, /Expected 6 slides/, 6);
for (const [text, expected] of [
  ["Make a 6-slide deck about renewable energy", 6], ["Create six slides", 6],
  ["I need 10 slides", 10], ["Plan for 6 slides", 6], ["Make one slide", 1],
  ["Make between 4 and 6 slides", null], ["Make 4-6 slides", null],
  ["Make four to six slides", null], ["Make five or six slides", null], ["Create about 6 slides", null],
  ["Create roughly 6 slides", null], ["Create ~6 slides", null], ["Create at most 6 slides", null],
  ["Show 6 slides per page", null], ["Turn these 6 slides into a shorter deck", null],
  ["Not 6 slides", null], ["Convert 2 slides into 6 slides", null], ["Create a deck", null],
]) check("requested slide count: " + text, requestedPptxSlideCount(text) === expected, requestedPptxSlideCount(text));
for (const [name, css, kind, good] of [
  ["root colours", "background: #f0fdf4; color: #14532d;", "slide", true],
  ["background-color alias", "background-color: #F0FDF4", "slide", true],
  ["heading colour", "color:#16A34A", "heading", true],
  ["timeline border colour", "border-top-color:#16A34A;", "event", true],
  ["url", "background:url(https://example.invalid/a)", "slide", false],
  ["dimensions", "width:960px", "slide", false],
  ["CSS variable", "color:var(--accent)", "heading", false],
  ["non-hex colour", "color:red", "heading", false],
  ["short hex", "color:#fff", "heading", false],
  ["important override", "color:#16A34A !important", "heading", false],
  ["duplicate colour", "color:#16A34A;color:#14532D", "heading", false],
  ["event cannot set its background", "background:#F0FDF4", "event", false],
  ["plain div cannot have a colour", "color:#16A34A", "other", false],
]) {
  let ok = true; try { parsePptxColorStyle(css, kind); } catch (_) { ok = false; }
  check("inline style " + name + (good ? " is permitted" : " is rejected"), ok === good);
}
for (const [name, html, pattern] of [
  ["text outside slide roots", "Hello" + SLIDES[0], /top level/],
  ["top-level comment", "<!--x-->" + SLIDES[0], /top level/],
  ["root must be a slide div", "<div><h1>Title</h1></div>", /top-level slide/],
  ["empty slide", root(""), /empty/],
  ["nested slide", root("<div class='slide'><h1>Nested</h1></div>"), /nested|misplaced/],
  ["script tag", root("<h1>Title</h1><script>evil()</script>"), /unsupported HTML tag/],
  ["image tag", root("<h1>Title</h1><img src='https://example.invalid/a'>"), /unsupported HTML tag/],
  ["link tag", root("<a href='https://example.invalid/a'>Title</a>"), /unsupported HTML tag/],
  ["foreign SVG", root("<svg><text>Title</text></svg>"), /unsupported HTML tag/],
  ["iframe", root("<iframe src='https://example.invalid'></iframe><h1>Title</h1>"), /unsupported HTML tag/],
  ["inline event handler", root("<h1 onclick='evil()'>Title</h1>"), /unsupported HTML attribute/],
  ["unknown attribute", root("<h1 id='x'>Title</h1>"), /unsupported HTML attribute/],
  ["unknown class", root("<h1 class='other'>Title</h1>"), /unsupported CSS class/],
  ["misplaced center class", root("<h1 class='center'>Title</h1>"), /misplaced/],
  ["layout class on a heading", root("<h1 class='row'>Title</h1>"), /misplaced/],
  ["conflicting text classes", root("<span class='huge hero-number'>73%</span>"), /misplaced/],
  ["root has a layout class", "<div class='slide row'><h1>Title</h1></div>", /root class/],
  ["column without row", root("<div class='col'><h3>Title</h3></div>"), /misplaced/],
  ["card without cards group", root("<div class='card'><h3>Title</h3></div>"), /misplaced/],
  ["row requires two columns", root("<div class='row'><div class='col'><h3>One</h3></div></div>"), /exactly two/],
  ["row cannot contain stray flex text", root("<div class='row'><div class='col'><h3>One</h3></div>Stray<div class='col'><h3>Two</h3></div></div>"), /outside its layout items/],
  ["cards group requires cards", root("<div class='cards'><div><h3>One</h3></div></div>"), /1-4 cards/],
  ["timeline requires events", root("<div class='timeline'><div><h4>One</h4></div></div>"), /2-4 timeline/],
  ["arbitrary layout CSS", root("<h1>Title</h1>", false, "width:960px;background:#F0FDF4;color:#14532D"), /permitted/],
  ["remote CSS", root("<h1>Title</h1>", false, "background:url(https://example.invalid/a)"), /permitted/],
  ["wrong root background", root("<h1>Title</h1>", false, "background:#112233;color:#14532D"), /supported theme/],
  ["wrong root text colour", root("<h1>Title</h1>", false, "background:#F0FDF4;color:#111827"), /chosen theme/],
  ["wrong heading accent", root("<h1 style='color:#3B82F6'>Title</h1>"), /outside the chosen theme/],
  ["wrong timeline accent", root("<div class='timeline'><div style='border-top-color:#3B82F6'><h4>One</h4></div><div><h4>Two</h4></div></div>"), /outside the chosen theme/],
  ["heading colour on h4", root("<h4 style='color:#16A34A'>Title</h4>"), /unsupported inline style/],
  ["Markdown heading", root("<h1>## Title</h1>"), /Markdown/],
  ["single-hash Markdown heading", root("<h1>Title</h1><p># Subheading</p>"), /Markdown/],
  ["Markdown bold", root("<p>**Title**</p>"), /Markdown/],
  ["Markdown italic", root("<p>A *highlight* here</p>"), /Markdown/],
  ["Markdown code span", root("<p>A `code` sample</p>"), /Markdown/],
  ["Markdown link", root("<p>[Link](https://example.invalid)</p>"), /Markdown/],
  ["paragraph above 15 words", root("<p>" + Array(16).fill("word").join(" ") + "</p>"), /15 words/],
  ["a heading repeated as its paragraph", root("<h1>Title</h1><p>  TITLE  </p>"), /repeats a heading/],
]) rejected(name, { filename: "bad.pptx", html }, pattern);
check("fifteen-word paragraphs are allowed", !!validateSemanticPptx(oneSlide("<p>" + Array(15).fill("word").join(" ") + "</p>"), 1, "Theme: Nature"));
check("long runs of unmatched brackets do not cause Markdown-regex backtracking", !!validateSemanticPptx(oneSlide("<p>" + "[".repeat(10000) + "</p>"), 1, "Theme: Nature"));
check("plain lists and escaped HTML text are supported", validateSemanticPptx(oneSlide("<h2>Facts</h2><ul><li>A &amp; B</li><li>1 &lt; 2</li></ul>"), 1, "Theme: Nature").html.includes("&lt;"));
check("missing root colours are filled from the plan", validateSemanticPptx(oneSlide("<h1 style='color:#16A34A'>Title</h1>", true, null), 1, "Theme: Nature").palette === THEME_MAP.nature);
check("an unsupported legacy theme in the plan falls back to Midnight", validateSemanticPptx(oneSlide("<h1>Title</h1>", true, null), 1, "Theme: Academic Neutral").palette === THEME_MAP.midnight);
check("an unknown plan theme cannot clobber the palette", validateSemanticPptx(oneSlide("<h1>Title</h1>", true, null), 1, "Theme: Constructor").palette === THEME_MAP.midnight);
check("all ten themes match the required colour matrix", Object.keys(PPTX_THEME_KEYS).length === 10 && Object.entries(EXPECTED_THEMES).every(([key, colors]) => {
  const t = THEME_MAP[key]; return t && [t.bg, t.text, t.accent].join(",") === colors.join(",");
}));
check("all ten themes accept their own background, text and accent", Object.keys(PPTX_THEME_KEYS).every((key) => {
  const t = THEME_MAP[key];
  return validateSemanticPptx({ filename: "x.pptx", html: `<div class='slide' style='background:${t.bg};color:${t.text};'><h1 style='color:${t.accent};'>Title</h1></div>` }, 1, "").palette === t;
}));
check("card counts recognize combined slide classes", countPptxSlideClasses("<div class='center slide'>x</div><div class='slide center'>y</div>") === 2);
check("class-like text and data-class do not create fake slide counts", countPptxSlideClasses("<div data-class='slide'>class='slide'</div>") === 0);
check("new semantic text is not rewritten as legacy variables", pptxRenderHtml({ format: "semantic-html-v1", html: "<p>var(--bg) &amp; 25%</p>", palette: THEME_MAP.nature }) === "<p>var(--bg) &amp; 25%</p>");
check("saved slide-data-v1 text is not rewritten either", pptxRenderHtml({ format: "slide-data-v1", html: "<p>var(--bg)</p>", palette: THEME_MAP.nature }) === "<p>var(--bg)</p>");
check("saved legacy HTML still resolves theme variables", pptxRenderHtml({ html: SLIDE1, palette: THEME_MAP.nature }).includes("background: #F0FDF4"));
check("legacy quote normalization is retained", normalizeSlideHtml("<p style='font-family: 'Inter', sans-serif;'>x</p>").includes("font-family: Inter, sans-serif;"));

(async () => {
  console.log("\nbuilder and saved deck card");
  const assistant = { id: "m1" };
  const built = await runPptxOps([DATA], { id: "c1" }, assistant, "Ten slides.", "Make 10 slides", "Theme: Nature");
  check("builds and stashes a validated semantic snapshot", built === assistant.pptx && built.filename === "energy.pptx" && built.html === validated.html && built.format === "semantic-html-v1");
  check("the snapshot records its actual slide count and palette", built.slideCount === 10 && built.palette === THEME_MAP.nature && built.summary === "Ten slides.");
  check("the fit guard receives semantic format and selected palette", fitCalls[0][0] === built.html && fitCalls[0][1] === built.format && fitCalls[0][2] === built.palette);
  check("build success reports the filename", statuses.some(([k, t]) => k === "pptx" && t.includes("energy.pptx")) && toasts.some((t) => t.includes("energy.pptx")));
  const unsafeName = { ...clone(DATA), filename: "../../evil/name.pptx" };
  const weird = await runPptxOps([unsafeName], {}, { id: "m2" }, "");
  check("filenames cannot escape the download directory", !/[\\/]/.test(weird.filename) && !weird.filename.includes("..") && weird.filename.endsWith(".pptx"), weird.filename);
  check("a missing extension is supplied once", safePptxName("cats") === "cats.pptx" && safePptxName("cats.pptx") === "cats.pptx");
  check("empty operations do not build anything", await runPptxOps([], {}, { id: "m3" }, "") === null);
  /* Exercise the real browser-fit guard with controllable geometry. */
  const fitEvents = [], fitStyleArgs = [], fitSanitizeArgs = [];
  const bounds = { left: 0, top: 0, right: 960, bottom: 540 };
  const textBox = { clientWidth: 800, scrollWidth: 800, clientHeight: 30, scrollHeight: 30, getBoundingClientRect: () => ({ left: 60, top: 60, right: 860, bottom: 90 }) };
  const fitSlide = { clientWidth: 960, scrollWidth: 960, clientHeight: 540, scrollHeight: 540, getBoundingClientRect: () => bounds, querySelectorAll: () => [textBox] };
  const fitContainer = { style: {}, setAttribute() {}, getBoundingClientRect() {}, querySelectorAll: () => [fitSlide], remove: () => fitEvents.push("remove") };
  const fit = new Function("document", "sanitizeSlideHtml", "applyPptxStyles", "getComputedStyle", extract("ensurePptxFits") + "\nreturn ensurePptxFits;")(
    { body: { appendChild: () => fitEvents.push("append") } }, (html, format) => { fitSanitizeArgs.push(format); return fitContainer; },
    (c, format, palette) => { fitStyleArgs.push([format, palette]); return c; }, () => ({ fontSize: "18px" })
  );
  await fit("semantic markup", "semantic-html-v1", THEME_MAP.nature);
  check("a fitting slide is measured off-screen and cleaned up", fitEvents.join(",") === "append,remove");
  check("fit uses the same semantic sanitizer, styles and palette as export", fitSanitizeArgs[0] === "semantic-html-v1" && fitStyleArgs[0][0] === "semantic-html-v1" && fitStyleArgs[0][1] === THEME_MAP.nature);
  fitEvents.length = 0; textBox.scrollWidth = 1000; let fitError = "";
  try { await fit("semantic markup"); } catch (e) { fitError = e.message; }
  check("too-wide text is rejected with a slide number and cleaned up", /Slide 1.*does not fit/.test(fitError) && fitEvents.join(",") === "append,remove");
  fitEvents.length = 0; textBox.scrollWidth = 800; fitSlide.scrollHeight = 600; fitError = "";
  try { await fit("semantic markup"); } catch (e) { fitError = e.message; }
  check("vertical overflow is rejected and cleaned up", /Slide 1.*does not fit/.test(fitError) && fitEvents.join(",") === "append,remove");
  const builderSource = extract("runPptxOps");
  check("the builder checks fit before stashing a new deck", builderSource.indexOf("await ensurePptxFits(html, format, palette)") < builderSource.indexOf("assistant.pptx = built"));
  check("the fit guard includes list items", /h1,h2,h3,h4,p,span,li/.test(extract("ensurePptxFits")));
  const invalidAssistant = { id: "m4" }; let buildError = "";
  try { await runPptxOps([{ ...DATA, html: root("<script>evil()</script><h1>Title</h1>") }], {}, invalidAssistant, ""); } catch (e) { buildError = e.message; }
  check("unsafe model markup cannot build or stash a deck", !!buildError && !invalidAssistant.pptx);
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
  check("strips scripts before the HTML enters the page", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\), pptx\.format\)/.test(dl));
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
  let example = {}, promptValid = true;
  try { example = JSON.parse(exampleText); validateSemanticPptx(example, 1, "Theme: Midnight"); } catch (_) { promptValid = false; }
  check("the runtime prompt has a valid {filename, html} example", promptValid && Object.keys(example).sort().join(",") === "filename,html");
  check("the prompt includes semantic slide, card and row examples", ["class='slide'", "class='card'", "class='row'"].every((text) => runtimeDoc.includes(text)));
  check("the prompt has no long inline layout blueprints", !/style=['"][^'"]*(?:width|height|padding|display|font-size|position)\s*:/i.test(runtimeDoc));
  check("the prompt lists all ten themes and their exact colours", Object.keys(PPTX_THEME_KEYS).every((key) => {
    const t = THEME_MAP[key]; return [t.name, t.bg, t.text, t.accent].every((part) => runtimeDoc.includes(part));
  }));
  for (const name of ["COVER", "AGENDA", "SECTION", "TWO-COL", "THREE-CARD", "STATS", "QUOTE", "TIMELINE", "Q&A", "CLOSING"]) {
    check("the prompt documents " + name, runtimeDoc.includes(name + ":"));
  }
  check("the prompt demands a plan, one fence and a short explanation", /2-4 line plan/.test(runtimeDoc) && /exactly ONE fenced block/.test(runtimeDoc) && /1-3 concise sentences/.test(runtimeDoc));
  check("the prompt bans Markdown and duplicate headings and limits paragraphs", /Markdown/.test(runtimeDoc) && /at most 15 words/.test(runtimeDoc) && /Do not duplicate a heading/.test(runtimeDoc));
  check("the prompt limits model CSS to theme colours", /background and color on each slide root/.test(runtimeDoc) && /border-top-color on timeline/.test(runtimeDoc) && /Never write sizing, font, positioning/.test(runtimeDoc));
  check("the prompt requires valid JSON with exactly two keys", /exactly "filename" and "html" keys/.test(runtimeDoc) && /Never use trailing commas/.test(runtimeDoc));
  check("the request router refers to semantic HTML rather than slide data", /PPTX semantic-HTML tool/.test(extract("documentRequestNote")) && !/PPTX slide-data tool/.test(extract("documentRequestNote")));
  const pptSkill = fs.readFileSync(path.join(__dirname, ".github/skills/pptx-generation/SKILL.md"), "utf8");
  const skillExampleText = (pptSkill.match(/```pptx\n([\s\S]*?)\n```/) || [])[1];
  let skillExample = {}, skillValid = true;
  try { skillExample = JSON.parse(skillExampleText); validateSemanticPptx(skillExample, 1, "Theme: Nature"); } catch (_) { skillValid = false; }
  check("the server-loaded skill has a valid semantic example", skillValid && Object.keys(skillExample).sort().join(",") === "filename,html");
  check("the skill lists all ten themes with correct colours", Object.keys(PPTX_THEME_KEYS).every((key) => {
    const t = THEME_MAP[key]; return [t.name, t.bg, t.text, t.accent].every((part) => pptSkill.includes(part));
  }));
  check("the skill explains invalid output, compatibility and unembedded fonts", /visible error/.test(pptSkill) && /slide-data-v1/.test(pptSkill) && /legacy HTML decks remain/.test(pptSkill) && /Fonts are not embedded/.test(pptSkill));
  const sanitizeBody = extract("sanitizeSlideHtml");
  check("slide HTML is parsed in an inert template before insertion", /createElement\("template"\)/.test(sanitizeBody) && /template\.content/.test(sanitizeBody) && /appendChild\(content\)/.test(sanitizeBody));
  check("the sanitizer removes active tags and external assets", /script, style, iframe/.test(sanitizeBody) && /img, svg/.test(sanitizeBody) && /form, input/.test(sanitizeBody));
  check("the sanitizer allowlists attributes and removes remote CSS", /const allowed =/.test(sanitizeBody) && /el\.removeAttribute/.test(sanitizeBody) && /image-set/.test(sanitizeBody) && /url\\s/.test(sanitizeBody));
  let sanitizedInput = "", repairs = 0;
  const sanitizerDocument = { createElement(tag) {
    if (tag === "template") return { content: { querySelectorAll: () => [] }, set innerHTML(value) { sanitizedInput = value; } };
    return { appendChild() {} };
  } };
  const sanitize = new Function("document", "normalizeSlideHtml", sanitizeBody + "\nreturn sanitizeSlideHtml;")(
    sanitizerDocument, (value) => { repairs++; return "repaired " + value; }
  );
  const literalText = "<p>style='font-family: 'Inter', sans-serif;'</p>";
  sanitize(literalText, "semantic-html-v1");
  check("semantic snapshots bypass legacy quote repair", sanitizedInput === literalText && repairs === 0);
  sanitize(literalText, "slide-data-v1");
  check("saved slide-data snapshots also retain literal text", sanitizedInput === literalText && repairs === 0);
  sanitize(literalText);
  check("unmarked legacy snapshots still receive quote repair", sanitizedInput === "repaired " + literalText && repairs === 1);

  /* The actual injector adds trusted, scoped styles after model HTML is
     sanitized. Both preview and export must choose the same design branch. */
  console.log("\nthe runtime design system");
  const injector = extract("applyPptxStyles");
  const fakeStyleDoc = { createElement(tag) { return { tagName: tag.toUpperCase(), textContent: "" }; } };
  const addStyles = new Function("document", "THEME_MAP", injector + "\nreturn applyPptxStyles;")(fakeStyleDoc, THEME_MAP);
  const firstChild = {};
  const makeSlide = (style) => ({ style, classList: { names: [], add(name) { this.names.push(name); } } });
  const centered = makeSlide({ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center" });
  const noncenter = makeSlide({ display: "flex", flexDirection: "row", alignItems: "center", textAlign: "center" });
  const makeScope = () => ({
    firstChild,
    classList: { names: [], add(name) { this.names.push(name); } },
    querySelectorAll(selector) { return selector === ".slide" ? [centered, noncenter] : []; },
    insertBefore(node, before) { this.injected = node; this.before = before; },
  });
  const scope = makeScope();
  check("the style injector returns the original container", addStyles(scope, "semantic-html-v1", THEME_MAP.nature) === scope);
  check("the stylesheet is trusted and inserted before slides", scope.injected.tagName === "STYLE" && scope.before === firstChild);
  check("the wrapper is scoped to PPTX rendering", scope.classList.names.includes("pptx-render-scope"));
  const css = scope.injected.textContent;
  for (const name of ["slide", "center", "card", "cards", "row", "col", "timeline", "hero-number", "huge", "quote"]) {
    check("semantic CSS defines ." + name, new RegExp("\\." + name + "(?:[\\s.{,:>]|$)").test(css));
  }
  check("slides are 960x540 with 60px padding and flex columns", /width: 960px; height: 540px; box-sizing: border-box; padding: 60px/.test(css) && /display: flex; flex-direction: column/.test(css));
  check("centered slides have centered flex and text alignment", /\.slide\.center \{[^}]*justify-content: center; text-align: center; align-items: center/s.test(css));
  check("headings use bold Montserrat and body text uses Inter", /font-family: 'Montserrat', 'Arial', sans-serif; font-weight: bold/.test(css) && /font-family: 'Inter', 'Arial', sans-serif/.test(css));
  check("columns have 40px gaps and flexible widths", /\.row \{[^}]*gap: 40px/s.test(css) && /\.col \{ flex: 1;/.test(css));
  check("row styles reset conflicting app list-row styles", /\.row \{[^}]*padding: 0;[^}]*background: transparent;[^}]*color: inherit; font-size: inherit/s.test(css));
  check("cards stack with 16px gaps and translucent backgrounds", /\.cards \{[^}]*flex-direction: column; gap: 16px/s.test(css) && /\.card \{[^}]*border: 0;[^}]*rgba\(255,255,255,0\.08\)/s.test(css));
  check("timelines are horizontal with themed borders", /\.timeline \{[^}]*flex-direction: row/s.test(css) && /border-top: 4px solid; border-top-color: #16A34A/.test(css));
  check("hero and section numbers use 120px and 96px", /\.hero-number \{ font-size: 120px/.test(css) && /\.huge \{ font-size: 96px/.test(css));
  check("quotes use 32px italic text", /\.quote \{ font-size: 32px; font-style: italic/.test(css));
  check("the styles target scoped slides", css.split("\n").filter((line) => line.trim().startsWith(".pptx-render-scope")).length >= 10 && !/^\s*\.slide /m.test(css));
  const fallbackScope = makeScope(); addStyles(fallbackScope, "semantic-html-v1", { accent: "#fff; color:red" });
  check("an unsafe saved palette cannot inject CSS", !fallbackScope.injected.textContent.includes("color:red") && fallbackScope.injected.textContent.includes(THEME_MAP.midnight.accent));
  const legacyScope = makeScope(); addStyles(legacyScope, "slide-data-v1", THEME_MAP.nature);
  check("saved legacy and slide-data styles retain their centered safeguard", centered.classList.names.includes("pptx-centered-content") && !noncenter.classList.names.length);
  check("legacy snapshots are not restyled with the new layout classes", !/\.slide \.cards/.test(legacyScope.injected.textContent) && /font-family: 'Montserrat', 'Arial', sans-serif !important/.test(legacyScope.injected.textContent));
  check("download injects semantic styles after sanitization", /applyPptxStyles\(sanitizeSlideHtml\(pptxRenderHtml\(pptx\), pptx\.format\), pptx\.format, pptx\.palette\)/.test(dl));
  check("preview injects the same format and palette after sanitization", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\), pptx\.format\)/.test(pv) && /applyPptxStyles\(wrap, pptx\.format, pptx\.palette\)/.test(pv));
  check("the trusted style element is never a fallback slide", /\.filter\(\(el\) => el\.tagName !== "STYLE"\)/.test(dl));
  const html = fs.readFileSync(path.join(__dirname, "index.html"), "utf8");
  check("the page loads Montserrat and Inter", /fonts\.googleapis\.com\/css2\?family=Inter:wght@400;500;600;700;800&family=Montserrat:wght@400;500;600;700;800/.test(html));
  check("font embedding remains disabled", /autoEmbedFonts:\s*false/.test(dl) && !/autoEmbedFonts:\s*true/.test(src));

  console.log("\nstreaming, errors and legacy compatibility");
  const plan = "Theme: Nature. Ten slides.";
  const half = plan + '\n\n```pptx\n{"filename":"energy.pptx","html":"<div';
  check("the live plan hides an unclosed presentation block", condenseDocumentPlan(visibleDocumentPlan(half)) === plan);
  check("clipboard/speech/export text excludes incomplete data", visibleDocumentText(half) === plan && !md(half).includes('"filename"'));
  check("a completed deck is removed from visible text but leaves its note", visibleDocumentText(reply) === plan + "\n\nA concise overview of the transition.");
  check("malformed slide JSON is removed from visible text", !visibleDocumentText('Plan\n```pptx\n{"filename":"bad.pptx",}\n```\nDone').includes("bad.pptx"));
  const genericPartial = plan + '\n```json\n{"filename":"energy.pptx",';
  check("an identifiable incomplete generic deck is hidden in the live plan", condenseDocumentPlan(visibleDocumentPlan(genericPartial)) === plan);
  const streamSource = extract("stream");
  check("the stream extracts PPTX before the tolerant tool parsers", streamSource.indexOf("const pptxResult") < streamSource.indexOf("extractOps(afterPptx)") && streamSource.indexOf("extractOps(afterPptx)") < streamSource.indexOf("extractTaskOps(afterMem)"));
  check("the originating request and plan are passed to the deck builder", /const requestText =/.test(streamSource) && /runPptxOps\(pptxOps, chat, assistant, pptxSummary, requestText, afterPptx\)/.test(streamSource));
  check("the stream recognises a malformed deck during painting", /pptxParsed\.ops\.length > 0 \|\| !!pptxParsed\.error/.test(streamSource));
  check("presentation errors set persistent retryable failure state", /assistant\.error = true/.test(streamSource) && /assistant\.retryable = true/.test(streamSource) && /setStatusFor\(chat, "pptxerror"/.test(streamSource));
  check("presentation errors discard any partial card and success prose", /delete assistant\.pptx/.test(streamSource) && /The presentation could not be created:/.test(streamSource));
  check("presentation errors cannot be replaced by Answer ready", /lastKind !== "pptxerror"/.test(streamSource) && /if \(presentationFailure && !stopped\)/.test(streamSource));
  check("the final card refresh clears a skeleton", /refreshDocCard\(assistant, liveNode\)/.test(streamSource) && /oldPptx\.remove\(\)/.test(extract("refreshDocCard")));
  check("network failures cannot render in-flight deck JSON as an error", /if \(hasPendingDeck\)/.test(streamSource) && /visibleDocumentPlan\(acc\)/.test(streamSource));
  check("a stopped incomplete turn is not turned into a fake deck", /if \(!stopped && !presentationFailure && pptxOps\.length\)/.test(streamSource));
  check("new and old decks share the same sanitized preview/export path", /sanitizeSlideHtml\(pptxRenderHtml\(pptx\), pptx\.format\)/.test(dl) && /sanitizeSlideHtml\(pptxRenderHtml\(pptx\), pptx\.format\)/.test(pv));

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
  const rawMixedPdf = '```pptx\n{"filename":"bad.pptx",}\n```\n' + fence(pdfData, "pdf");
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
  check("a new semantic deck survives serialization without changing its validated markup", reloadedNew.format === "semantic-html-v1" && pptxRenderHtml(reloadedNew) === built.html);
  check("legacy secondary and support palette variables are preserved", stripThemeVars("var(--secondary) var(--support)", THEME_MAP.academic) === "#62596A #D6BFB5");
  check("legacy theme names continue to resolve", paletteFromSummary("Theme: Vintage Olive").bg === "#EDE6D1" && paletteFromSummary("Theme: Academic Neutral").bg === "#F4EAE4");
  check("the existing subject theme selector remains available", getRandomTheme("space technology").name === "Midnight" && getRandomTheme("nature and ecology").name === "Nature Green");
  check("conversion remains on-demand and occurs in one place", !/exportToPptx\s*\(/.test(extract("runPptxOps")) && (src.match(/await exportToPptx\(/g) || []).length === 1);
  check("service-worker cache was bumped for the changed shell", /openchat-v42/.test(fs.readFileSync(path.join(__dirname, "sw.js"), "utf8")));

  console.log("\n" + pass + " passed, " + fails.length + " failed");
  if (fails.length) fails.forEach((f) => console.log("  - " + f));
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
