/* Checks the document pipeline that runs in the browser, by extracting the
   real functions from app.js and exercising them with stubs for the DOM and
   the markdown helpers they call. Run: node test-doc-pipeline.cjs */
const fs = require("fs");
const path = require("path");

let src = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");
let pass = 0;
const fails = [];
const check = (name, cond, extra) => {
  if (cond) {
    pass++;
    console.log("  ok   " + name);
  } else {
    fails.push(name + (extra ? " — " + extra : ""));
    console.log("  FAIL " + name + (extra ? " — " + extra : ""));
  }
};

/* pull a top-level function (or `const name = ...`) out of the file: every
   helper here is indented by two spaces and closes on a line that is just
   "  }", so the closing line is the reliable end marker (braces inside
   strings and regexes make counting them unreliable). */
function extract(name) {
  const fnAt = src.indexOf("\n  function " + name + "(");
  const arrowAt = src.indexOf("\n  const " + name + " = ");
  const at = fnAt >= 0 ? fnAt : arrowAt;
  if (at < 0) throw new Error("not found in app.js: " + name);
  const arrow = src.indexOf("=>", at);
  const afterArrow = src.slice(arrow + 2).match(/^\s*(\S)/);
  if (fnAt < 0 && afterArrow && afterArrow[1] !== "{") {
    return src.slice(at + 1, src.indexOf(";", arrow) + 1);
  }
  const close = src.indexOf("\n  }", at);
  if (close < 0) throw new Error("no end marker: " + name);
  const tail = src[close + 4] === ";" ? 5 : 4;
  return src.slice(at + 1, close + tail);
}

const parts = [
  "isDocFenceLang",
  "isPdfFenceLang",
  "isPptxFenceLang",
  "isTaskToolFenceLang",
  "looksLikeToolCallCode",
  "mdSplitCells", "mdIsTableStart", "mdRenderList", "mdIsHr", "md",
  "docTemplateKey",
  "countPptxSlideClasses",
  "looksLikeSlideDeck",
  "isDocOpPayload",
  "findJsonValueEnd",
  "parseOpsBody",
  "repairJson",
  "closeTruncatedJson",
  "extractDocOps",
  "visibleDocumentPlan",
  "condenseDocumentPlan",
  "normalizeDocumentSummary",
  "deriveDocumentPlan",
];
const body = parts.map(extract).join("\n");
const sandbox = new Function(
  "DOC_TEMPLATES",
  "DOC_CATALOG",
  `const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
   const inlineMd = (s) => esc(s);
   const icon = () => "";
   const highlight = (s) => esc(s);
   ${body}
   return { isDocFenceLang, md, docTemplateKey, extractDocOps, visibleDocumentPlan, condenseDocumentPlan, deriveDocumentPlan };`
);

/* the map loadDocCatalog() really builds */
const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, "templates/catalog.json"), "utf8"));
const DOC_TEMPLATES = { document: "./templates/document-template.docx", invoice: "./templates/invoice-template.docx" };
catalog.templates.forEach((t) => {
  if (t && t.id && t.file) DOC_TEMPLATES[t.id] = "./templates/" + t.file;
});
const api = sandbox(DOC_TEMPLATES, catalog);

console.log("\n1. template ids the model may write");
for (const t of catalog.templates) {
  const k = api.docTemplateKey(t.id);
  check(t.id + " -> " + k, k === t.id && DOC_TEMPLATES[k] && fs.existsSync(path.join(__dirname, DOC_TEMPLATES[k].replace("./", ""))));
}
for (const [written, want] of [
  ["Executive Summary", "executive-summary"],
  ["executivesummary", "executive-summary"],
  ["coverletter", "cover-letter"],
  ["CV_Resume", "cv-resume"],
  ["cv resume", "cv-resume"],
  ["modern-invoice", "modern-invoice"],
  ["./templates/report.docx", "report"],
  ["invoice", "invoice"],
  ["receipt", "receipt"],
  ["Word Document", "document"],
  ["something-invented", "document"],
]) {
  const got = api.docTemplateKey(written);
  check(JSON.stringify(written) + " -> " + got, got === want && !!DOC_TEMPLATES[got], "wanted " + want);
}

console.log("\n2. document calls are taken out of the reply");
const reply1 =
  'Here is your report.\n\n```document\n{"template":"research-report","filename":"study.docx","data":{"title":"Study","sections":[{"heading":"Intro","body":"Text"}]}}\n```\n';
let r = api.extractDocOps(reply1);
check("labelled block -> one op", r.ops.length === 1 && r.ops[0].template === "research-report");
check("block removed from the visible reply", !/```|"template"/.test(r.clean) && /Here is your report/.test(r.clean), JSON.stringify(r.clean));

const reply2 = 'All set.\n\n```json\n{"template":"cover-letter","filename":"letter.docx","data":{"title":"Cover","sections":[{"heading":"Hi","body":"Text"}]}}\n```\n';
r = api.extractDocOps(reply2);
check("json-labelled document call is still a document", r.ops.length === 1 && r.ops[0].filename === "letter.docx");
check("json block removed from the visible reply", !/"template"/.test(r.clean) && /All set/.test(r.clean), JSON.stringify(r.clean));

const reply3 = '```json\n{"ok":true,"rows":[1,2]}\n```';
r = api.extractDocOps(reply3);
check("a plain json answer is left alone", r.ops.length === 0 && /"ok"/.test(r.clean));

const reply4 =
  'Writing it now.\n\n```document\n{"template":"work-report","filename":"long.docx","data":{"title":"Long","sections":[{"heading":"One","body":"First part"},{"heading":"Two","body":"Second pa';
r = api.extractDocOps(reply4);
check("a block cut off mid-write is salvaged", r.ops.length === 1 && r.ops[0].data.sections.length >= 1, JSON.stringify(r.ops[0] || null));
check("nothing of the cut-off block is left visible", !/"sections"/.test(r.clean));

const reply5 =
  'Plan:\n- Formal report\n- Three focused sections\n\ndocument\n{"template":"report","filename":"formal-report.docx","data":{"title":"Formal Report","sections":[{"heading":"Overview","body":"Complete text"}]}}\n';
r = api.extractDocOps(reply5);
check("plain document marker creates one document op", r.ops.length === 1 && r.ops[0].filename === "formal-report.docx");
check("plain document marker keeps only the short plan visible", /Formal report/.test(r.clean) && !/"template"/.test(r.clean), JSON.stringify(r.clean));

const reply6 =
  'Brief plan.\n\n```text\n{"template":"project-plan","filename":"jarvis-project-plan.docx","data":{"title":"JARVIS Project Plan","sections":[{"heading":"Scope","body":"Project scope text."}]}}\n```\n';
r = api.extractDocOps(reply6);
check("generic fence label with document payload creates a document op", r.ops.length === 1 && r.ops[0].filename === "jarvis-project-plan.docx");
check("generic document fence is removed and its plan stays visible", r.clean === "Brief plan.", JSON.stringify(r.clean));

const replyAfter =
  'Short plan.\n\n```document\n{"template":"document","filename":"earth-project.docx","data":{"title":"Earth and Humans","sections":[{"heading":"Overview","body":"Natural systems and human activity."}]}}\n```\nThe document explains how humans depend on, adapt to, and change Earth.';
r = api.extractDocOps(replyAfter);
check("prose after the document block becomes the normal post-preview summary", r.summary === "The document explains how humans depend on, adapt to, and change Earth.", JSON.stringify(r.summary));

const reply7 =
  'Short plan.\n\n```json\n{"template":"document","filename":"second.docx","data":{"title":"Second Document","sections":[{"heading":"Summary","body":"Complete text';
r = api.extractDocOps(reply7);
check("generic unclosed fence salvages a streaming document", r.ops.length === 1 && r.ops[0].filename === "second.docx");

const leakedReasoning =
  'The user wants me to create both documents. Let me compare templates:\n' +
  'Actually, looking at the catalog more carefully, I need to choose a cover-letter design.\n' +
  'Plan:\n- Create one formal cover letter\n- Prepare a polished school project report\n\n' +
  '```document\n{"template":"cover-letter","filename":"cover-letter.docx","data":{"title":"Cover Letter","sections":[]}}\n```';
r = api.extractDocOps(leakedReasoning);
const plan = api.condenseDocumentPlan(api.visibleDocumentPlan(r.clean));
check("internal document reasoning is removed from the visible plan", !/Let me|Actually|looking at the catalog|The user wants/i.test(plan), JSON.stringify(plan));
check("the useful short plan remains visible", /Create one formal cover letter/.test(plan), JSON.stringify(plan));

const fallback = api.deriveDocumentPlan({
  template: "document",
  filename: "second-browser-test.docx",
  data: { title: "Second Browser Test", sections: [{ heading: "Implementation", body: "Complete." }] },
});
check("a model that omits its plan gets a short professional derived plan", /^Document:/.test(fallback) && /Structure: Implementation/.test(fallback) && /Filename:/.test(fallback), fallback);

console.log("\n3. the block never renders in the chat");
const html1 = api.md(reply1);
check("doc fence hidden in finished text", !/research-report|"template"/.test(html1) && /Here is your report/.test(html1), html1);
const stream = 'On it.\n\n```docu\n{"template":"work-report","filename":"x.docx","data":{"title":"X","sections":[{"heading":"A","body":"B"}]}}';
const html2 = api.md(stream);
check("half-written fence label hidden while streaming", !/work-report|"template"|"sections"/.test(html2), html2);
const html3 = api.md('```json\n{"a":1}\n```');
check("ordinary json still renders", /class="code-block"/.test(html3) && /&quot;a&quot;/.test(html3), html3);
const htmlPptx = api.md('Plan.\n\n```pptx\n{"filename":"slides.pptx","html":"<div class=slide>Secret payload</div>"}\n```');
check("PPTX fences remain hidden in shared markdown", /Plan\./.test(htmlPptx) && !/Secret payload|slides\.pptx/.test(htmlPptx), htmlPptx);

console.log("\n4. live AI and skill linkage");
const serverSource = fs.readFileSync(path.join(__dirname, "server.js"), "utf8");
check("server loads the canonical .github/skills folder", /loadWorkspaceSkills/.test(serverSource) && /\.github/.test(serverSource) && /skills/.test(serverSource));
check("server adds workspace skills to the system context", /WORKSPACE SKILL/.test(serverSource) && /sys\.content \+=/.test(serverSource));
const skillSource = fs.readFileSync(path.join(__dirname, ".github", "skills", "document-generation", "SKILL.md"), "utf8");
check("skill makes document decisions from user intent, not keyword-only matching", /Decide whether to use the document tool from the user's purpose/.test(skillSource) && /Do not trigger solely because a document-related noun/.test(skillSource));
check("skill requires professional prose before and after the document",
  /Professional Chat Writing/.test(skillSource) &&
  /Before the Preview/.test(skillSource) &&
  /After the Preview/.test(skillSource) &&
  /normal chat paragraph/.test(skillSource));
check("skill states finite continuation limits and requires professional structure",
  /renderer has no fixed page-count cap/i.test(skillSource) &&
  /up to 60 continuation rounds/i.test(skillSource) &&
  /provider errors, repeated non-progress, context limits, or user cancellation/.test(skillSource) &&
  /professional information architecture/i.test(skillSource));
const pdfSkillSource = fs.readFileSync(path.join(__dirname, ".github", "skills", "pdf-generation", "SKILL.md"), "utf8");
check("PDF skill distinguishes renderer page capacity from finite generation limits",
  /renderer has no fixed page-count cap/i.test(pdfSkillSource) &&
  /at most 60 continuation rounds/i.test(pdfSkillSource) &&
  !/unlimited continuation rounds/i.test(pdfSkillSource));
check("request output uses a context-aware initial budget with continuations",
  /max_tokens.*131072/.test(serverSource) &&
  /let maxOut = Math.min\(8192/.test(src));
check("truncated document answers continue for many provider rounds",
  /for\s*\(\s*\;\s*\;\s*\)/.test(src) &&
  /finishReason !== "length"/.test(src) &&
  !/round === 79/.test(src));
check("document status finishes as Answer ready", src.includes('"done"') && src.includes("Answer ready — ") && !src.includes('"document",\n          "Your document is ready'));
check("card rendering includes the persistent post-preview summary",
  /doc-after-summary/.test(src) &&
  /data-doc-summary/.test(src) &&
  /documentReadySummary\(m\)/.test(src));
check("summary is not limited to a live-only inserted paragraph", /data-doc-summary/.test(src) && /docCardHtml/.test(src));

console.log("\n" + pass + " passed, " + fails.length + " failed");
if (fails.length) {
  fails.forEach((f) => console.log("  - " + f));
  process.exit(1);
}
