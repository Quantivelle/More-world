/**
 * verify-ppt-app.mjs — proves the PowerPoint wiring inside app.js still works.
 *
 * The app has no build step and no test runner, so this script reads app.js as
 * text, lifts the PowerPoint functions out of it, and runs them against the
 * shapes a model really emits. No DOM, no network, no dependencies: it fails
 * loudly the moment a function is renamed or a guard is removed.
 *
 * What it covers:
 *   - isPptOpPayload / extractPptOps  — the block is found and stripped, and
 *     plain prose that merely mentions "pptx" is left alone
 *   - pptSlidesArray                  — array, object-keyed and index-less
 *     slides all reach the filler
 *   - pptTemplateKey                  — messy template ids resolve
 *   - pptxFilename                    — safe, readable file names
 *
 * Run:  node tools/verify-ppt-app.mjs
 */

import { verifyPptCatalog } from "./verify-ppt-catalog.mjs";
import { verifyPptOverflow } from "./verify-ppt-overflow.mjs";
import { measurePptAudit } from "./verify-ppt-audit.mjs";
import { verifyNewPptKinds } from "./verify-new-ppt-kinds.mjs";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

let source;
try {
  source = readFileSync(join(ROOT, "app.js"), "utf8");
} catch (error) {
  console.error("Cannot read app.js:", error.message);
  process.exit(1);
}

/** Lift one top-level `function name(...) { ... }` out of app.js by braces. */
function sliceFn(name) {
  let start = source.indexOf("  function " + name);
  if (start < 0) start = source.indexOf("  async function " + name);
  if (start < 0) throw new Error("app.js no longer defines " + name + "() — update this verifier.");
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    else if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unbalanced braces in " + name + "()");
}

/* The whole PowerPoint block: fence regexes, the payload test, the parser and
   the filename rule live together in app.js, so they are lifted as one unit. */
const BLOCK_START = source.indexOf("  const PPT_FENCE_RE =");
const BLOCK_END = source.indexOf("  /* the message node is never rebuilt");
if (BLOCK_START < 0 || BLOCK_END < 0) {
  console.error("app.js lost its PowerPoint block — update this verifier.");
  process.exit(1);
}
const pptBlock = source.slice(BLOCK_START, BLOCK_END);

/* A stand-in for app.js's own findJsonValueEnd: same job, kept here so this
   script depends on nothing but the text of app.js. */
const findJsonValueEnd = `function findJsonValueEnd(text, start) {
  let depth = 0, inString = false, quote = "";
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\\\") { i += 1; continue; }
      if (ch === quote) inString = false;
      continue;
    }
    if (ch === '"' || ch === "'") { inString = true; quote = ch; continue; }
    if (ch === "{" || ch === "[") depth += 1;
    else if (ch === "}" || ch === "]") { depth -= 1; if (depth === 0) return i + 1; }
  }
  return -1;
}`;

const api = new Function("PPT_TEMPLATES", `
  ${findJsonValueEnd}
  ${sliceFn("pptxFilename")}
  ${pptBlock}
  ${sliceFn("pptTemplateKey")}
  return { extractPptOps, isPptOpPayload, pptSlidesArray, pptTemplateKey, pptxFilename };
`)({
  "pitch-deck": "pitch-deck.pptx",
  "quarterly-review": "quarterly-review.pptx",
  "lesson-plan": "lesson-plan.pptx",
  "sales-deck": "sales-deck.pptx",
});

let checks = 0;
let failures = 0;

function check(label, actual, expected) {
  checks += 1;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures += 1;
    console.log(
      `FAIL  ${label}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`
    );
  } else {
    console.log(`PASS  ${label}`);
  }
}

const block = (payload, label) => "```" + (label || "pptx") + "\n" + JSON.stringify(payload) + "\n```";

/* ---------- the documented shape ---------- */
const documented = `Here is the plan for the deck.

${block({ template: "pitch-deck", filename: "acme-pitch.pptx", slides: [
  { index: 0, fields: { title: "Acme", subtitle: "Seed round", date: "Nov 2026" } },
  { index: 1, fields: { heading: "Problem", b1: "One", b2: "Two", b3: "Three", b4: "Four" } },
] })}

Thanks for reading.`;
let result = api.extractPptOps(documented);
check("documented shape: one op", result.ops.length, 1);
check("documented shape: template", result.ops[0] && result.ops[0].template, "pitch-deck");
check("documented shape: two slides", result.ops[0] && result.ops[0].slides.length, 2);
check("documented shape: block stripped", /```pptx/.test(result.clean), false);
check("documented shape: prose kept", /Here is the plan/.test(result.clean) && /Thanks for reading/.test(result.clean), true);

/* ---------- the shapes models actually emit ---------- */
check("json fence: accepted", api.extractPptOps(block({ template: "lesson-plan", slides: [{ index: 0, fields: { title: "Photosynthesis" } }] }, "json")).ops.length, 1);
check("bare marker: accepted", api.extractPptOps("pptx\n" + JSON.stringify({ template: "quarterly-review", slides: [{ index: 0, fields: { title: "Q3" } }] })).ops.length, 1);

const noIndex = block({ template: "lesson-plan", slides: [{ fields: { title: "Intro" } }, { fields: { heading: "Goals", b1: "One" } }] });
check("no index: accepted", api.extractPptOps(noIndex).ops.length, 1);
check("no index: payload stripped", /lesson-plan/.test(api.extractPptOps(noIndex).clean), false);

check("flat entry, no fields wrapper: accepted", api.extractPptOps(block({ template: "lesson-plan", slides: [{ index: 0, title: "Intro" }] })).ops.length, 1);
check("slides as an object: accepted", api.extractPptOps(block({ template: "lesson-plan", slides: { 0: { fields: { title: "Intro" } } } })).ops.length, 1);
check("deck used instead of template: accepted", api.extractPptOps(block({ deck: "sales-deck", slides: [{ index: 0, fields: { title: "Acme" } }] })).ops.length, 1);

/* ---------- prose and malformed input must be left alone ---------- */
const prose = "A `pptx` mention in prose, plus:\n\n```js\nconst a = 1;\n```\n\nNothing to build here.";
result = api.extractPptOps(prose);
check("prose: no ops", result.ops.length, 0);
check("prose: other fences intact", /```js/.test(result.clean), true);
check("malformed json: no ops", api.extractPptOps("```pptx\n{not json at all\n```\n").ops.length, 0);
/* A deck fence says what the block is: slides alone are enough, otherwise a
   model that leaves out the template gets its JSON printed on the screen. */
check("no template, deck fence: accepted", api.extractPptOps(block({ slides: [{ index: 0, fields: { title: "Acme" } }] })).ops.length, 1);
check("no template, deck fence: block stripped", /```pptx/.test(api.extractPptOps(block({ slides: [{ index: 0, fields: { title: "Acme" } }] })).clean), false);
check("a title instead of a template: accepted", api.extractPptOps(block({ title: "Acme pitch", slides: [{ index: 0, fields: { title: "Acme" } }] })).ops.length, 1);
check("a filename instead of a template: accepted", api.extractPptOps(block({ filename: "acme.pptx", slides: [{ index: 0, fields: { title: "Acme" } }] })).ops.length, 1);
/* inside any other fence the block has to name a file as well before it is
   taken, so ordinary JSON in the answer is left alone */
check("no template, json fence: no ops", api.extractPptOps(block({ slides: [{ index: 0, fields: { title: "Acme" } }] }, "json")).ops.length, 0);
check("no template but a filename, json fence: accepted", api.extractPptOps(block({ filename: "acme.pptx", slides: [{ index: 0, fields: { title: "Acme" } }] }, "json")).ops.length, 1);
check("powerpoint fence: accepted", api.extractPptOps(block({ template: "pitch-deck", slides: [{ index: 0, fields: { title: "Acme" } }] }, "powerpoint")).ops.length, 1);
check("empty slides: no ops", api.extractPptOps(block({ template: "pitch-deck", slides: [] })).ops.length, 0);
check("slide with no content: no ops", api.extractPptOps(block({ template: "pitch-deck", slides: [{ index: 0 }] })).ops.length, 0);

/* ---------- a deck the stream cut in half ---------- */
const wholeDeck = JSON.stringify({
  template: "pitch-deck",
  filename: "acme.pptx",
  slides: [
    { index: 0, fields: { title: "Acme", subtitle: "Seed round", date: "Nov 2026" } },
    { index: 1, fields: { heading: "Problem", b1: "One", b2: "Two" } },
    { index: 2, fields: { heading: "Solution", b1: "One", b2: "Two" } },
    { index: 3, fields: { heading: "Market", b1: "One", b2: "Two" } },
  ],
});
const cutOff = "Here is the deck.\n\n```pptx\n" + wholeDeck.slice(0, Math.floor(wholeDeck.length * 0.7));
const salvaged = api.extractPptOps(cutOff);
check("cut off mid-JSON: the deck is kept", salvaged.ops.length, 1);
check("cut off mid-JSON: whole slides survive", (salvaged.ops[0] && salvaged.ops[0].slides.length) > 0, true);
check("cut off mid-JSON: the last half-written slide is dropped", (salvaged.ops[0] && salvaged.ops[0].slides.length) < 4, true);
check("cut off mid-JSON: no JSON left on the screen", /```|"slides"/.test(salvaged.clean), false);
check("cut off mid-JSON: the words before it stay", /Here is the deck/.test(salvaged.clean), true);

/* ---------- template resolution ---------- */
check("key: exact", api.pptTemplateKey("pitch-deck"), "pitch-deck");
check("key: messy id", api.pptTemplateKey("Pitch_Deck.pptx"), "pitch-deck");
check("key: path stripped", api.pptTemplateKey("./templates/quarterly-review.pptx"), "quarterly-review");
check("key: spaced words", api.pptTemplateKey("quarterly review"), "quarterly-review");
check("key: unknown falls back", api.pptTemplateKey("banana-split"), "pitch-deck");
check("key: empty falls back", api.pptTemplateKey(""), "pitch-deck");

/* ---------- filenames ---------- */
check("filename: as given", api.pptxFilename("My Deck.pptx", "pitch-deck"), "My-Deck.pptx");
check("filename: derived from the template", api.pptxFilename("", "pitch-deck"), "pitch-deck.pptx");
check("filename: path escaped", api.pptxFilename("../../etc/passwd", "x"), "..-etc-passwd.pptx");
check("filename: dots only fall back", api.pptxFilename("..", "pitch-deck"), "pitch-deck.pptx");

/* ---------- the module loader: a missing js/ppt.js must degrade, not throw ---------- */
/* Node cannot resolve a browser-relative specifier, which is exactly the
   failure a stale server produces — so the real function is exercised. */
let filler;
try {
  filler = await new Function(`
    ${sliceFn("loadPptFiller")}
    return loadPptFiller();
  `)();
} catch (error) {
  filler = null;
  console.log("FAIL  loadPptFiller threw instead of degrading: " + error.message);
  failures += 1;
  checks += 1;
}
if (filler) {
  checks += 1;
  const ok = filler.fillPptTemplate === null && /could not be loaded/.test(filler.warning || "");
  if (!ok) failures += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  loadPptFiller degrades to a warning`);
  check("loadPptFiller tells the user what to do", /restart the app server/.test(filler.warning || ""), true);
}

/* ---------- the code fallback: the deck is still built ---------- */
const captured = { slides: null };
const inCodeSrc = sliceFn("buildPptxInCode").replace(
  'await import("./pptx.js")',
  'await globalThis.__pptGenerator()'
);
globalThis.__pptGenerator = async () => ({
  generatePptx: async (data) => {
    captured.slides = data.slides;
    return { blob: new Blob(["pptx-bytes"], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }), slides: data.slides.length };
  },
});
const buildInCode = new Function("PPT_TEMPLATES", `
  ${sliceFn("pptxFilename")}
  ${sliceFn("pptSlidesArray")}
  ${sliceFn("pptTemplateKey")}
  ${inCodeSrc}
  return buildPptxInCode;
`)({ "pitch-deck": "pitch-deck.pptx", "lesson-plan": "lesson-plan.pptx" });

try {
  const built = await buildInCode(
    { filename: "acme.pptx" },
    "pitch-deck",
    [
      { index: 0, fields: { title: "Acme Robotics", subtitle: "Seed round", date: "November 2026" } },
      { index: 1, fields: { heading: "The problem", b1: "Manual audits", b2: "Quarterly counts", b3: "Costly scanners", b4: "No trust" } },
    ],
    "js/ppt.js could not be loaded"
  );
  check("fallback: builds a file", built.blob && built.blob.size > 0, true);
  check("fallback: keeps the filename", built.filename, "acme.pptx");
  check("fallback: marked as not from a template", built.fromTemplate, false);
  check("fallback: explains itself", /js\/ppt\.js could not be loaded/.test(built.warnings[0] || ""), true);
  check("fallback: one slide per plan slide", captured.slides.length, 2);
  check("fallback: title comes from the heading", captured.slides[0].title, "Acme Robotics");
  check("fallback: bullets become the body", /Manual audits/.test(captured.slides[1].body) && /No trust/.test(captured.slides[1].body), true);
  check("fallback: subtitle is not repeated as a bullet", /Seed round/.test(captured.slides[0].body), false);
} catch (error) {
  checks += 1;
  failures += 1;
  console.log("FAIL  fallback build threw: " + error.message);
}

for (const [label, passed] of await verifyPptCatalog()) check(label, passed, true);

for (const [label, passed] of await verifyPptOverflow()) check(label, passed, true);

for (const [label, passed] of measurePptAudit().checks) check(label, passed, true);

for (const [label, passed] of await verifyNewPptKinds()) check(label, passed, true);

console.log(`\nchecks: ${checks}\nPASS: ${checks - failures}\nFAIL: ${failures}`);
process.exit(failures ? 1 : 0);
