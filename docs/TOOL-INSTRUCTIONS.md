# Tool Instructions — how DOCX/PDF prompt docs reach the model

**Purpose:** reference for writing the new HTML-specific `PPT_TOOL_DOC` for the
dom-to-pptx replacement. Shows the exact pattern the surviving tools use.
**Scope:** `app.js` on post-removal `main` (7,991 lines). Line numbers below
refer to that revision.

---

## 1. The pattern (three pieces per tool)

1. A `const XXX_TOOL_DOC` template literal with a `__CATALOG__`-style slot.
2. A `xxxToolDoc()` accessor that injects the live catalog text.
3. A `parts.push(xxxToolDoc())` line in `systemPrompt()`.

A separate `documentRequestNote()` string acts as the always-on per-turn
format router (docx-vs-pdf arbitration).

Static docs with no runtime data (e.g. `ARTIFACT_TOOL_DOC`) skip the
accessor and are pushed raw.

---

## 2. `systemPrompt()` — assembly point (`app.js` L1567–1595)

```js
function systemPrompt(chat, extra, taskNote) {
    const parts = [];
    if (!(chat && chat.memory === "off")) {
      // project instructions, user memory, MEM block, think-mode line
      ...
    }
    parts.push(webToolDoc());
    // the assistant can always manage the task list
    parts.push(taskSystemBlock());
    // the assistant can create HTML artifacts (presentations, dashboards, etc.)
    parts.push(ARTIFACT_TOOL_DOC);
    // the assistant can hand back a finished Word file
    parts.push(documentToolDoc());
    // the assistant can hand back a filled PDF form
    parts.push(pdfToolDoc());
    // only when this turn's message really asks for a file
    const docNote = documentRequestNote(chat);
    if (docNote) parts.push(docNote);
    ...
    if (!parts.length) return "";
    return parts.join("\n\n");
}
```

The new PPT tool plugs in as `parts.push(pptToolDoc())` right after
`pdfToolDoc()` — exactly where the deleted lines were.

---

## 3. `PDF_TOOL_DOC` (`app.js` L3899, complete)

Short-form doc. Note the fence-embedding trick: `${"```"}` instead of
literal backticks so the outer template literal never terminates.

```js
const PDF_TOOL_DOC = `You can generate a real premium PDF (.pdf) for the user. Before the PDF block, write a short 2-5 line plan describing the PDF purpose, the document style, the visual theme, and the filename. Emit exactly one fenced block using the label pdf:

${"```"}pdf
{"template":"research-report","filename":"human-evolution-and-psychology.pdf","data":{"title":"Human Evolution and Psychology","subtitle":"A Research Report","date":"2026-11-01","author":"Research Brief","intro":"Executive summary of the topic.","sections":[{"heading":"Origins","body":"Detailed, well-sourced-style prose written for the intended audience."},{"heading":"Key Findings","body":"Clear findings with a coherent paragraph structure."},{"heading":"Conclusion","body":"A concise, evidence-aware conclusion."}],"closing":"Prepared for practical review"}}
${"```"}

Choose the document category and visual direction from this catalog by intent, purpose, audience, document type, requested tone, and preferred colour. Templates select a professional category style only; the PDF is then authored and drawn from scratch from your content. You decide independently when a PDF is appropriate; do not wait for the word "template" if the user clearly wants a PDF. For ordinary conversation, do not emit a PDF block.

__PDF_CATALOG__

Use lowercase document-style data keys: title, subtitle, date, author, intro, sections[{heading, body}], and closing. Do not emit padded placeholder text, generic labels, repeated filler, form labels, or box-style field names.
Write the PDF as a complete real document. Use complete sentences, a logical title, a precise audience, and clearly named major sections. Put substantial prose into sections[]; add as many meaningful sections as the request requires. The page count is unlimited and must not be chosen or capped by the app.
For invoices use title, number, date, from, to, items[{description,quantity,unitPrice,amount}], subtotal, tax, total, notes; keep money fields and calculations consistent. For every other document use title, subtitle, date, author, intro, sections[], and closing.
Do not put the PDF JSON in chat prose. Do not claim the PDF is ready before the app card appears. Nothing downloads automatically; the card provides Preview and Download.

Use PDF only when a completed PDF document is the appropriate deliverable. After the card, add 1-3 concise sentences explaining the authored content and practical value.`;
```

---

## 4. `DOCUMENT_TOOL_DOC` (`app.js` L3916, complete)

Long-form doc (~90 lines). DOCX escapes fences as `` \` `` instead of
`${"```"}` — both styles work. Sections: WHEN TO USE IT / HOW TO USE IT /
PROFESSIONAL OUTSIDE-PROSE STYLE / TEMPLATE CATALOG (`__CATALOG__` slot) /
invoice-shape spec / document-shape spec / LONG DOCUMENTS / PROFESSIONAL
STRUCTURE / RULES / NEVER DO THIS.

```js
const DOCUMENT_TOOL_DOC = `You can generate real Word files (.docx) for the user. Dozens of templates ship with this app — the catalog below lists every one of them: you choose the id that best fits the request, supply the values, and the app fills the template in the browser. The finished file appears on a card under your reply with Preview and Download buttons — nothing downloads by itself; the user presses Download whenever they want it, and the card keeps the file for later. The user never has to copy, paste or open Word.

=== WHEN TO USE IT ===
Use it when you decide from the user's intent, purpose, and context that a real file is the appropriate deliverable. This includes direct requests and indirect requests where a document is the natural outcome: letters, reports, resumes, proposals, invoices, certificates, plans, minutes, checklists, exports, submissions, and similar keepable or shareable work. Do not decide by matching a fixed list of keywords. Ordinary conversation about documents, formats, templates, or an existing topic does not automatically require a file. When uncertain, infer whether the request describes a completed artifact or merely information to discuss.

=== HOW TO USE IT ===
This is a single-turn workflow. In the same reply:
1. Write a very short plan in normal chat prose (about 2-5 lines) describing the document type, visual style, likely sections, and the user's stated goal.
2. Do not ask for a second confirmation when the request is clear enough to create. Infer reasonable defaults for names, dates, tone, and structure.
3. Immediately emit exactly ONE fenced document block containing the complete document:

\`\`\`document
{"template":"document","filename":"report.docx","data":{...}}
\`\`\`

The plan stays visible before the preview. The block is stripped from chat and the document appears on a card. After the card, the app adds a separate short content summary in normal chat style.
Never repeat the JSON, paste the document body into the chat, ask the user to confirm creation, or explain how the file was generated.

=== PROFESSIONAL OUTSIDE-PROSE STYLE ===
Both pieces of visible prose must sound polished, systematic, and natural.

Before the document:
- Write 2-4 short, complete lines with one clear idea per line.
- State the document type and purpose first.
- Cover the audience and tone, key structure, and filename only when useful.
- Use confident, concise language such as "Purpose: ..." or "Structure: ...". Do not use casual narration, hidden reasoning, template comparisons, or phrases such as "Let me" or "I need to".

After the document:
- Write 1-3 concise sentences as one normal paragraph immediately after the document block.
- Explain the actual subject, important sections, and practical value of the document.
- Match the requested audience and tone; write as a senior professional, editor, or subject-matter expert would.
- Do not say "Document is ready", repeat the plan, restate boilerplate, describe code, or invent unsupported facts.

=== TEMPLATE CATALOG — choose ONE id ===
The catalog below lists every available template: id — what it is for. Money documents (invoice, receipt, quotation, order, statement, bill) use an "invoice"-shape id; everything else uses a "document"-shape id — pick the id whose category and style match this request (reports, letters, CVs, proposals, minutes, agendas, plans, briefs, certificates, memos, notices and checklists each have their own designs). Match the style word to the tone the user expresses (elegant, formal, bold, modern, minimal). When unsure, use "document". The id only picks the visual design — the data fields stay exactly as documented in the two sections below.

__CATALOG__

=== TEMPLATE "invoice" — money documents ===
invoice, receipt, quotation, quote, order, statement, bill.

\`\`\`document
{"template":"invoice","filename":"invoice-acme.docx","data":{"title":"Invoice","number":"INV-2026-014","date":"29 October 2026","from":"Fulxa Studio\\nhello@fulxa.dev","to":"Acme Corp\\n12 Market Street","items":[{"description":"Design work","quantity":"10","unitPrice":"$80.00","amount":"$800.00"},{"description":"Development","quantity":"25","unitPrice":"$90.00","amount":"$2,250.00"}],"subtotal":"$3,050.00","tax":"$610.00","total":"$3,660.00","payment":"Due within 14 days.","notes":"Thank you for your business."}}
\`\`\`

fields — title, number, date, from, to, items[] of {description, quantity, unitPrice, amount} (at least one), subtotal, tax (leave it out when there is none), total, payment, notes.

=== TEMPLATE "document" — everything else ===
letters, cover letters, CVs, resumes, reports, briefs, proposals, notes, minutes.

\`\`\`document
{"template":"document","filename":"cover-letter.docx","data":{"title":"Cover Letter","subtitle":"Senior Engineer position","date":"29 October 2026","author":"Maya Chen","intro":"Opening paragraph of the letter.","sections":[{"heading":"Experience","body":"First paragraph.\\nSecond paragraph."},{"heading":"Availability","body":"Available from 15 November."}],"closing":"Sincerely,\\nMaya Chen"}}
\`\`\`

fields — title, subtitle (optional), date, author (optional), intro (optional), sections[] of {heading, body} (at least one), closing (optional).

=== LONG DOCUMENTS ===
A document is not limited to an app-defined page count — Word flows across as many pages as the requested scope requires. Put all substantial content into sections[]: one entry for a clearly named major section, with well-structured paragraphs separated by a line break.

=== PROFESSIONAL DOCUMENT STRUCTURE ===
Before generating the payload, design the document for its audience and purpose:
- Begin with title context, scope, audience, and a concise introduction or executive overview when appropriate.
- Organize major content into a logical argument or information journey; every section should answer a distinct reader question.
- Use specific, meaningful headings rather than generic filler headings.
- Give substantial sections at least several focused paragraphs, supporting examples, comparisons, evidence, implications, risks, or recommendations as relevant.
- End with a genuine conclusion, recommendations, next steps, limitations, or acknowledgement of the source facts.
- Prefer precise, formal but readable prose. Use varied sentence length, strong topic sentences, logical transitions, and consistent terminology.
- Do not pad with repetition, filler, generic lists, or unsupported claims. Do not reuse the same structure for unrelated topics.
- Use the user's requested length when specific. A request for 25+ pages means develop 25+ pages of complete, coherent content rather than repeatedly using one section or summary paragraph.

=== RULES ===
- pick an "invoice"-shape id for money documents; otherwise choose the best-matching id from the catalog above ("document" is the safe default).
- filename ends in .docx and contains no path; spaces become "-".
- amounts are plain formatted strings — do the arithmetic yourself before writing the block.
- "\\n" inside any string becomes a new line in the file.
- fill every field the template lists; use "" only for a line you deliberately want left blank.
- emit the block whenever the user asked for a file, even when the request was casual or short.

=== NEVER DO THIS ===
- Never expose chain-of-thought, hidden analysis, template-selection reasoning, or a first-person debugging process in chat.
- Never write phrases such as "Let me", "I need to", "Actually", "Wait", or "looking at the template" as visible reasoning; show only the user's requested short final plan.
- Never write "copy this into Word", "paste it into a document", "File > Save As", "save it as ... in Word", or any numbered steps to export by hand. That is a wrong answer — the app builds the .docx itself, on the user's device, and the card under your reply carries the Preview and Download buttons.
- Never answer with a Markdown table or a code block as a substitute for the file.
- Never say you cannot create files. You can — through this block.`;
```

---

## 5. Catalog injection

Fallback text (used before the fetch completes) + accessor:

```js
// app.js L4003
let DOC_CATALOG_TEXT =
    "- invoice — money documents (invoice, receipt, quotation, bill, statement)\n" +
    "- document — a plain, classic design for anything else";
function documentToolDoc() {                                    // L4006
    return DOCUMENT_TOOL_DOC.replace("__CATALOG__", DOC_CATALOG_TEXT);
}
```

```js
// app.js L~4023 / L4079 — PDF equivalent
let PDF_CATALOG_TEXT =
    "- form — general professional document\n" +
    "- invoice-premium — premium business invoice\n" +
    "- research-report — scholarly research report";
...
function pdfToolDoc() {
    return PDF_TOOL_DOC.replace("__PDF_CATALOG__", PDF_CATALOG_TEXT);
}
```

The `*_CATALOG_TEXT` strings are rebuilt at boot by `loadDocCatalog()`
(L5909) and `loadPdfCatalog()` (L4052), which fetch
`./templates/catalog.json` / `./templates/pdf_catalog.json` (`{cache:
"no-cache"}`) and format entries into prompt lines. Boot calls both:

```js
loadDocCatalog();   // app.js L~7914
loadPdfCatalog();
```

Full `loadDocCatalog()` (the formatting pattern to copy):

```js
async function loadDocCatalog() {
    try {
      const r = await fetch("./templates/catalog.json", { cache: "no-cache" });
      if (!r.ok) return;
      const j = await r.json();
      if (!j || !Array.isArray(j.templates) || !j.templates.length) return;
      DOC_CATALOG = j;
      const map = { document: "./templates/document-template.docx", invoice: "./templates/invoice-template.docx" };
      j.templates.forEach((t) => {
        if (t && t.id && t.file) map[t.id] = "./templates/" + t.file;
      });
      DOC_TEMPLATES = map;
      const money = j.templates.filter((t) => t && t.shape === "invoice");
      const rest = j.templates.filter((t) => t && t.shape !== "invoice");
      const byCat = {};
      rest.forEach((t) => {
        const c = (t.category || "other").toString();
        (byCat[c] = byCat[c] || []).push(t);
      });
      DOC_CATALOG_TEXT =
        "money documents -> " + (money.length ? money.map((t) => t.id).join(", ") : "invoice") + "\n" +
        "everything else -> pick the closest category:\n" +
        Object.keys(byCat)
          .sort()
          .map((c) => "  " + c + ": " + byCat[c].map((t) => t.id + (t.style ? " — " + t.style : "")).join(", "))
          .join("\n");
    } catch {}
}
```

Key rules the loaders obey: never throw (a failed load keeps the
fallback text), never block boot (fire-and-forget, not awaited), and the
prompt always works even with zero network.

---

## 6. The seam where `PPT_TOOL_DOC` was

`pdfToolDoc()` is now immediately followed by the safety-net section.
The new `PPT_TOOL_DOC` + `pptToolDoc()` (+ loader, if it needs runtime
data) slots naturally between them:

```js
function pdfToolDoc() {
    return PDF_TOOL_DOC.replace("__PDF_CATALOG__", PDF_CATALOG_TEXT);
}

/* ---------------------------------------------------------
     the safety net — read the request ourselves
     ... (task auto-detection)
```

If the new PPT doc needs no runtime data, it can be pushed raw like
`ARTIFACT_TOOL_DOC` (no accessor, no catalog slot).

---

## 7. `documentRequestNote()` — the per-turn router (`app.js`)

Appended after the tool docs on every turn. It routes `.pptx` /
"PowerPoint" / "Presentation" requests to the PPTX HTML tool, alongside the
existing `.pdf` and `.docx` routes. This is the state shipped in step 2:

```js
function documentRequestNote() {
    return (
      "For each user message, choose the deliverable format from the user's explicit request and intent: .pdf means use the PDF tool and PDF catalog only; .docx or 'Word document' means use the Word document tool and Word catalog only; .pptx or 'PowerPoint' or 'Presentation' means use the PPTX HTML tool only. " +
      "Never route a PDF request through the Word document tool, and never answer a request for a file with an HTML artifact, a Markdown outline, or instructions to build it by hand. An unspecified file request lets you decide from the purpose. " +
      "If the user asks for ordinary conversation, explanation, comparison, rewriting, or code without requesting a file, answer normally without a file tool block. " +
      "Use this skill-level judgment every turn. When you decide that a file is appropriate, complete planning and creation in one reply with exactly one tool block for that format. Keep the brief plan visible and let the application render the preview and summary."
    );
}
```

---

## 8. Checklist for the new HTML-specific `PPT_TOOL_DOC` — all DONE

1. ✅ **Done** — `const PPT_TOOL_DOC` lives directly above
   `PDF_TOOL_DOC`. No `__PLACEHOLDER__`: the doc carries no runtime data,
   so there is nothing to splice at boot.
2. ✅ **Done** — pushed raw (like `ARTIFACT_TOOL_DOC`); no `pptToolDoc()`
   accessor and no catalog loader were needed.
3. ✅ **Done (step 2)** — `parts.push(PPT_TOOL_DOC);` in
   `systemPrompt()`, immediately after `pdfToolDoc()`.
4. ✅ **Done (step 2)** — `documentRequestNote()` routes `.pptx` /
   "PowerPoint" / "Presentation" to the PPTX HTML tool (see §7).
5. ✅ **Not needed** — no boot loader: the tool description is a constant
   and the conversion library is imported on demand at download time, so
   boot never waits on the network.
6. ✅ **Kept** — the single-turn contract still holds: short visible plan
   → exactly ONE ` ```pptx ` fence carrying `{"filename", "html"}` → 1–3
   sentence note. `extractPptxOps()` and `pptxCardHtml()` rely on it.
7. ✅ **Done** — `test-pptx-pipeline.cjs` (`npm run test:pptx`, zero
   dependencies) lifts the real parser/builder out of `app.js` and checks
   the ten HTML blueprints, spacing rules, and download/preview wiring. It
   is also syntax-gated by `npm run check`; visual rendering still needs a
   browser and a presentation viewer.
