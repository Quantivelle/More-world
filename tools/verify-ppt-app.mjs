/**
 * verify-ppt-app.mjs — proves the legacy PowerPoint system is gone and the
 * rest of the app still stands.
 *
 * The template/catalog/filler PPT system was removed to clear the way for a
 * complete replacement (dom-to-pptx). This script now asserts two things:
 *
 *   1. REMOVAL — every legacy PPT file is deleted and no dangling reference
 *      to it survives in app.js, server.js, sw.js or package.json.
 *   2. CORE INTACT — the chat interface's document pipelines (Word + PDF),
 *      the boot sequence, and the surviving catalogs are untouched.
 *
 * No DOM, no network, no dependencies. Run:  node tools/verify-ppt-app.mjs
 */

import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");

let checks = 0;
let failures = 0;

function check(label, actual, expected = true) {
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

/* ---------- 1. legacy PPT files are deleted ---------- */
for (const rel of [
  "tools/make_pptx_templates.mjs",
  "tools/verify-pptx-templates.mjs",
  "js/ppt.js",
  "pptx.js",
  "templates/ppt_catalog.json",
]) {
  check(`deleted: ${rel}`, existsSync(join(ROOT, rel)), false);
}
const leftoverPptx = readdirSync(join(ROOT, "templates")).filter((f) => f.endsWith(".pptx"));
check("templates/: no .pptx files remain", leftoverPptx, []);
check("templates/: directory itself still exists", existsSync(join(ROOT, "templates")), true);

/* ---------- 2. package.json no longer mentions the old system ---------- */
const pkg = JSON.parse(read("package.json"));
check("package.json: no generate:pptx-templates script", "generate:pptx-templates" in pkg.scripts, false);
check("package.json: no verify:pptx-templates script", "verify:pptx-templates" in pkg.scripts, false);
check(
  "package.json: check script references no deleted file",
  /pptx\.js|js\/ppt\.js|make_pptx_templates|verify-pptx-templates/i.test(pkg.scripts.check || ""),
  false
);
check("package.json: verify:ppt entry point still exists", typeof pkg.scripts["verify:ppt"], "string");

/* ---------- 3. no dangling references in the shipped code ---------- */
const app = read("app.js");
const server = read("server.js");
const sw = read("sw.js");

/* The dom-to-pptx rebuild legitimately reintroduces the words pptx and
   PowerPoint, so the old blanket "app.js must not contain 'ppt'" proxies are
   retired. What must stay gone is the template/catalog machinery itself —
   these checks now target the legacy identifiers directly, and assert that
   the data-only tool and its app-owned slide renderer are defined and wired. */
check(
  "app.js: legacy template PPT system absent",
  /ppt_catalog|PPT_TEMPLATES|pptTemplateName|buildPptFromTemplate|data-ppt-card|deck-card|make_pptx_templates|js\/ppt\.js/i.test(
    app
  ),
  false
);
check(
  "app.js: PPT_TOOL_DOC defined and wired into the prompt",
  /const PPT_TOOL_DOC = `/.test(app) && /parts\.push\(PPT_TOOL_DOC\);/.test(app),
  true
);
check("server.js: no ppt reference of any kind", /ppt/i.test(server), false);
check("sw.js: no ppt reference of any kind", /ppt/i.test(sw), false);

/* The template-file gate must still serve docx/pdf/json — and only those. */
const reMatch = server.match(/const TEMPLATE_FILE_RE = (\/.*?\/);/);
check("server.js: TEMPLATE_FILE_RE still defined", !!reMatch, true);
if (reMatch) {
  const re = new Function(`return (${reMatch[1]});`)();
  check("server.js: gate serves .docx", re.test("templates/report.docx"), true);
  check("server.js: gate serves .pdf", re.test("templates/report.pdf"), true);
  check("server.js: gate serves catalog .json", re.test("templates/catalog.json"), true);
  check("server.js: gate rejects .pptx", re.test("templates/pitch-deck.pptx"), false);
}

/* ---------- 4. the Word pipeline is intact ---------- */
for (const name of [
  "extractDocOps",
  "DOC_FENCE_RE",
  "buildDocument",
  "runDocOps",
  "downloadDocx",
  "openDocPreview",
  "docCardHtml",
  "showDocCreating",
  "documentToolDoc",
  "documentRequestNote",
  "loadDocCatalog",
]) {
  check(
    `app.js: DOC pipeline still defines ${name}`,
    new RegExp(`(?:function ${name}|const ${name}|async function ${name})\\b`).test(app),
    true
  );
}

/* ---------- 5. the PDF pipeline is intact ---------- */
for (const name of [
  "extractPdfOps",
  "PDF_FENCE_RE",
  "buildPdf",
  "runPdfOps",
  "downloadPdf",
  "openPdfPreview",
  "pdfCardHtml",
  "showPdfCreating",
  "pdfToolDoc",
  "loadPdfCatalog",
]) {
  check(
    `app.js: PDF pipeline still defines ${name}`,
    new RegExp(`(?:function ${name}|const ${name}|async function ${name})\\b`).test(app),
    true
  );
}

/* ---------- 6. the boot sequence still wires both tools ---------- */
check("boot: loads the Word catalog", app.includes("loadDocCatalog();"), true);
check("boot: loads the PDF catalog", app.includes("loadPdfCatalog();"), true);
check("boot: prompt wires the Word tool doc", app.includes("parts.push(documentToolDoc());"), true);
check("boot: prompt wires the PDF tool doc", app.includes("parts.push(pdfToolDoc());"), true);
check("boot: init() still runs", /\n  init\(\);/.test(app), true);

/* ---------- 7. the surviving catalogs and modules ---------- */
for (const [rel, label] of [["templates/catalog.json", "Word"], ["templates/pdf_catalog.json", "PDF"]]) {
  let count = -1;
  try {
    const catalog = JSON.parse(read(rel));
    count = Array.isArray(catalog.templates) ? catalog.templates.length : -1;
  } catch {}
  check(`${label} catalog parses with a non-empty template list`, count > 0, true);
}
for (const rel of ["docx.js", "pdf.js"]) {
  check(`${rel} module still ships`, existsSync(join(ROOT, rel)), true);
}
check("server.js: still serves docx.js", server.includes('"docx.js"'), true);
check("server.js: still serves pdf.js", server.includes('"pdf.js"'), true);
check("sw.js: still precaches docx.js", sw.includes('"./docx.js"'), true);
check("sw.js: still precaches pdf.js", sw.includes('"./pdf.js"'), true);
check("sw.js: still precaches the Word catalog", sw.includes('"./templates/catalog.json"'), true);
check("sw.js: still precaches the PDF catalog", sw.includes('"./templates/pdf_catalog.json"'), true);

console.log(`\nchecks: ${checks}\nPASS: ${checks - failures}\nFAIL: ${failures}`);
process.exit(failures ? 1 : 0);
