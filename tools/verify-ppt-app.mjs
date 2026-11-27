/**
 * verify-ppt-app.mjs — checks the current semantic-PPTX path and the older
 * document pipelines it shares with the prompt/parser architecture.
 *
 * The former template/catalog PPT filler is retired. The current prompt lives
 * in js/system-prompt-contracts.js, is injected conditionally by app.js, and
 * is mirrored by a conditional server workspace skill. Static routing is owned
 * by static-resolve.cjs, not server.js. Run: node tools/verify-ppt-app.mjs
 */
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(ROOT, rel), "utf8");
const require = createRequire(import.meta.url);
const { resolveStaticPath } = require("../static-resolve.cjs");
let checks = 0;
let failures = 0;

function check(label, actual, expected = true) {
  checks += 1;
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) {
    failures += 1;
    console.log(`FAIL  ${label}\n      expected ${JSON.stringify(expected)}\n      actual   ${JSON.stringify(actual)}`);
  } else console.log(`PASS  ${label}`);
}

/* Legacy template/catalog filler artifacts remain retired. */
for (const rel of [
  "tools/make_pptx_templates.mjs", "tools/verify-pptx-templates.mjs",
  "js/ppt.js", "pptx.js", "templates/ppt_catalog.json",
]) check(`retired legacy file absent: ${rel}`, existsSync(join(ROOT, rel)), false);
check("templates/: no generated .pptx templates", readdirSync(join(ROOT, "templates")).some((f) => f.endsWith(".pptx")), false);

const pkg = JSON.parse(read("package.json"));
check("package.json: no retired PPT template scripts", Object.keys(pkg.scripts).some((name) => /pptx-templates/i.test(name)), false);
check("package.json: semantic verifier is registered", typeof pkg.scripts["verify:ppt"], "string");
check("package.json: prompt tests are part of test:all", pkg.scripts["test:all"].includes("test:prompts"), true);

const app = read("app.js");
const index = read("index.html");
const promptDocs = read("js/system-prompt-contracts.js");
const server = read("server.js");
const skill = read(".github/skills/pptx-generation/SKILL.md");

check("app.js: legacy PPT template filler identifiers absent", /ppt_catalog|PPT_TEMPLATES|pptTemplateName|buildPptFromTemplate|make_pptx_templates|js\/ppt\.js/i.test(app), false);
check("prompt module defines semantic PowerPoint instructions", /const PPT_TOOL_DOC = \[/.test(promptDocs), true);
check("app.js loads shared prompt docs and injects PPTX only conditionally", /PROMPT_DOCS\.PPT_TOOL_DOC/.test(app) && /docNote && wantsPptxOutput && PPT_TOOL_DOC/.test(app), true);
check("index loads prompt contracts before app.js", index.indexOf("js/system-prompt-contracts.js") < index.indexOf("app.js"), true);
check("browser prompt contract distinguishes parsed fences from native calls", /not provider-native function calls/.test(promptDocs), true);
check("PowerPoint prompt describes exact filename/html schema", /exactly `filename` and `html`/.test(promptDocs), true);
check("PowerPoint prompt limits markup and defers conversion to Download", /No scripts, links, external assets/.test(promptDocs) && /only when the user presses Download/.test(promptDocs), true);
check("server conditionally loads the PPTX skill by detected output format", /pptx-generation/.test(server) && /requestedOutputFormat/.test(server), true);
check("PPTX skill identifies its text-fence protocol and browser equivalent", /app-parsed text protocol/.test(skill) && /PPT_TOOL_DOC/.test(skill), true);

/* The app parser and format router remain wired. */
for (const name of ["extractPptxOps", "validateSemanticPptxData", "validateSemanticPptx", "runPptxOps", "downloadPptx", "openPptxPreview", "pptxCardHtml"]) {
  check(`app.js: semantic PPTX pipeline includes ${name}`, app.includes(name), true);
}
check("final parsing removes PPTX before other output parsers", /extractPptxOps\(acc\)[\s\S]{0,1400}extractOps\(afterPptx\)/.test(app), true);
check("PowerPoint output intent routes to the pptx fence", /powerpoint\|pptx\|presentation\|slide deck\|slides/.test(app) && /pptx\/PowerPoint\/presentation\/slides → pptx/.test(app) && /pptx/.test(promptDocs), true);

/* Word/PDF generation remains intact and parser order is shared. */
for (const name of ["extractDocOps", "buildDocument", "runDocOps", "documentToolDoc", "extractPdfOps", "buildPdf", "runPdfOps", "pdfToolDoc"]) {
  check(`app.js: Word/PDF pipeline includes ${name}`, app.includes(name), true);
}
check("app prompt adds Word, PDF, and PPTX docs only for matching output", /docNote && wantsWordOutput/.test(app) && /docNote && wantsPdfOutput/.test(app) && /docNote && wantsPptxOutput/.test(app), true);

/* Exercise the current static resolver rather than scraping server.js. */
for (const rel of ["docx.js", "pdf.js", "js/system-prompt-contracts.js", "templates/catalog.json", "templates/pdf_catalog.json"]) {
  check(`static route serves ${rel}`, resolveStaticPath(ROOT, rel).status, 200);
}
check("static route rejects pptx template bytes", resolveStaticPath(ROOT, "templates/pitch-deck.pptx").status, 404);
check("static route rejects traversal", resolveStaticPath(ROOT, "../package.json").status, 403);

console.log(`\nchecks: ${checks}\nPASS: ${checks - failures}\nFAIL: ${failures}`);
process.exit(failures ? 1 : 0);
