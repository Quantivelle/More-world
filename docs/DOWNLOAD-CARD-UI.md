# Download Card UI — the file card and its wiring

**Purpose:** copy-paste reference so the new PPT card looks and behaves
identically to the DOCX/PDF cards. **Scope:** `app.js` on post-removal
`main` (+ `style.css` classes). Line numbers refer to that revision.

---

## 1. `docCardHtml()` (`app.js` L6223, complete)

```js
function docCardHtml(m) {
    const doc = m && m.doc;
    if (!doc || !doc.filename) return "";
    const kb = Number(doc.size) > 0 ? Math.max(1, Math.round(Number(doc.size) / 1024)) + " KB" : "";
    return (
      `<figure class="doc-card" data-doc-card="${esc(m.id || "")}">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b>${esc(doc.filename)}</b>` +
      `<small>Word document${kb ? " &middot; " + kb : ""}</small></span>` +
      `<span class="grow"></span>` +
      `<button type="button" class="btn ghost" data-doc-open>Preview</button>` +
      `<button type="button" class="btn" data-doc-dl>Download</button>` +
      `</figcaption>` +
      `<div class="doc-sheet" data-doc-open title="Click to see the whole document">` +
      docPreviewHtml(doc) +
      `</div>` +
      `</figure>` +
      `<p class="body doc-after-summary" data-doc-summary>${esc(documentReadySummary(m))}</p>`
    );
}
```

## 2. `pdfCardHtml()` (`app.js` L6306, complete)

```js
function pdfCardHtml(m) {
    const pdf = m && m.pdf;
    if (!pdf || !pdf.filename) return "";
    const kb = Number(pdf.size) > 0 ? Math.max(1, Math.round(Number(pdf.size) / 1024)) + " KB" : "";
    const templateName = typeof pdfTemplateName === "function" ? pdfTemplateName(pdf.template || "form") : "PDF Form";
    return (
      `<figure class="doc-card pdf-card" data-pdf-card="${esc(m.id || "")}">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b>${esc(pdf.filename)}</b><small>${esc(templateName)}${kb ? " &middot; " + kb : ""}</small></span>` +
      `<span class="grow"></span>` +
      `<button type="button" class="btn ghost" data-pdf-open>Preview</button>` +
      `<button type="button" class="btn" data-pdf-dl>Download</button>` +
      `</figcaption>` +
      `<div class="doc-sheet pdf-sheet-preview" data-pdf-open title="Open the PDF preview">${pdfPreviewHtml(pdf)}</div>` +
      `</figure>` +
      `<p class="body doc-after-summary" data-pdf-summary>${esc(pdf.summary || "The AI-authored PDF is formatted, paginated, and ready to preview.")}</p>`
    );
}
```

## 3. Structure to clone

```
figure.doc-card[data-pptx-card=<msgId>]
├─ figcaption.doc-head
│  ├─ span.doc-badge            → icon("i-file", "ic sm")
│  ├─ span.doc-id               → <b>filename</b> + <small> subtitle · size </small>
│  ├─ span.grow                 → flex spacer
│  ├─ button.btn.ghost[data-pptx-open]  → "Preview"
│  └─ button.btn[data-pptx-dl]          → "Download"
├─ div.doc-sheet[data-pptx-open]        → clickable sheet preview (title tooltip)
└─ p.body.doc-after-summary[data-pptx-summary]  → note under the card
```

Rules: everything user/model-sourced goes through `esc()`; the card id
is the message id (`data-*-card="${esc(m.id)}"`) so delegated handlers
can find the message; the sheet preview div itself carries the `-open`
attribute so clicking the sheet opens the full preview.

`style.css` classes reused as-is: `doc-card`, `doc-head`, `doc-badge`,
`doc-id`, `grow`, `btn`, `ghost`, `doc-sheet`, `doc-after-summary`,
plus skeleton classes `is-skeleton`, `sk-line`, `sk-block` (§6) and
`doc-full` for the side-pane preview.

---

## 4. Card swap-in — `refreshDocCard()` (`app.js` L6328)

The message node is never rebuilt after the answer finishes, so the
real card replaces the skeleton in the live node once the file exists.
The PPT rebuild adds its own remove-lines + `pptxCardHtml(m)` entry:

```js
function refreshDocCard(m, node) {
    const host = node || $("#threadInner").querySelector('[data-id="' + (m && m.id) + '"]');
    if (!host) return;
    const old = host.querySelector("[data-doc-card]");
    if (old) old.remove();
    const oldPdf = host.querySelector("[data-pdf-card]");
    if (oldPdf) oldPdf.remove();
    host.querySelectorAll("[data-doc-summary]").forEach((el) => el.remove());
    host.querySelectorAll("[data-pdf-summary]").forEach((el) => el.remove());
    /* every file this answer carries gets its card, in the same order the
       thread renders them: a reply that built a document and a PDF shows
       both, not just the first one */
    const html = [docCardHtml(m), pdfCardHtml(m)].filter(Boolean).join("");
    if (html) {
      const body = host.querySelector(".body");
      if (body) body.insertAdjacentHTML("afterend", html);
    }
    /* the row under the message was built before the file existed: give it
       the Download button now, so both kinds behave the same */
    refreshActionRow(m, host);
}
```

Thread render (`msgNode()`, L1498–1501) inserts cards in the same order
for assistant messages:

```js
const docCard = m.role === "assistant" ? docCardHtml(m) : "";
if (docCard) col.insertAdjacentHTML("beforeend", docCard);
const pdfCard = m.role === "assistant" ? pdfCardHtml(m) : "";
if (pdfCard) col.insertAdjacentHTML("beforeend", pdfCard);
```

---

## 5. Action row + click handling

Permanent per-message Download buttons (`buildActionRow()`, L1432–1435):

```js
// a document built for this answer stays downloadable forever
if (m.doc && m.doc.filename)
    acts.appendChild(b("i-download", "Download " + m.doc.filename, () => downloadDocx(m.doc)));
if (m.pdf && m.pdf.filename)
    acts.appendChild(b("i-download", "Download " + m.pdf.filename, () => downloadPdf(m.pdf)));
```

Delegated clicks on `document` (`app.js` L7720–7743): find the card, read
its `data-*-card` message id, look the message up in the active chat,
then call Download or open Preview:

```js
if (e.target.closest("[data-doc-dl]")) {
    const dm = docMsgAt(e);
    if (dm && dm.doc) downloadDocx(dm.doc);
    return;
}
if (e.target.closest("[data-doc-open]")) {
    const dm = docMsgAt(e);
    if (dm && dm.doc) openDocPreview(dm);
    return;
}
if (e.target.closest("[data-pdf-dl]")) {
    const card = e.target.closest("[data-pdf-card]");
    const chat = activeChat();
    const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pdf-card")) : null;
    if (dm && dm.pdf) downloadPdf(dm.pdf);
    return;
}
if (e.target.closest("[data-pdf-open]")) {
    const card = e.target.closest("[data-pdf-card]");
    const chat = activeChat();
    const dm = card && chat ? chat.msgs.find((m) => m.id === card.getAttribute("data-pdf-card")) : null;
    if (dm && dm.pdf) openPdfPreview(dm.pdf);
    return;
}
```

The side-pane Download button (`#btnApDownload`, L7651) also routes to
`downloadDocx(currentDoc)` / `downloadPdf(currentPdf)` when a file is
open in the pane.

---

## 6. Skeleton while building

Same `figure.doc-card.is-skeleton` shell with `sk-line` / `sk-block`
shimmer bars. Exactly one skeleton per live message — each `show*Creating`
removes the other's card + summary first — plus a status line via
`setStatusFor`.

`docSkeletonHtml()` (`app.js` L6428):

```js
function docSkeletonHtml() {
    return (
      `<figure class="doc-card is-skeleton" data-doc-card="" aria-busy="true" aria-label="Creating your document">` +
      `<figcaption class="doc-head">` +
      `<span class="doc-badge">${icon("i-file", "ic sm")}</span>` +
      `<span class="doc-id"><b class="sk-line" style="width:170px"></b><small>Creating your document…</small></span>` +
      `<span class="grow"></span>` +
      `</figcaption>` +
      `<div class="doc-sheet">` +
      `<span class="sk-block" style="width:54%;height:17px"></span>` +
      `<span class="sk-block" style="width:33%;height:11px"></span>` +
      `<span class="sk-block" style="width:100%;height:11px"></span>` +
      `<span class="sk-block" style="width:94%;height:11px"></span>` +
      `<span class="sk-block" style="width:97%;height:11px"></span>` +
      `<span class="sk-block" style="width:58%;height:15px;margin-top:18px"></span>` +
      `<span class="sk-block" style="width:100%;height:76px;margin-top:10px"></span>` +
      `</div>` +
      `</figure>`
    );
}
```

`showPdfCreating()` (L6450) inlines the same shape with `data-pdf-card`
+ "Creating your PDF…"; `showDocCreating()` (L6469) inserts
`docSkeletonHtml()` after `.body` once, then:

```js
const steps = m.steps || [];
const last = steps[steps.length - 1];
if (!last || last.kind !== "document") {
    setStatusFor(chat || activeChat(), "document", "Creating your document — your content is being prepared in the background.");
}
```

PPT needs a `showPptxCreating()` twin (new `pptx` status kind + icon +
step-info entries in `STATUS` / `STATUS_ICON` / `STEP_INFO`).

---

## 7. Build → Download → Preview data flow

The pattern to copy — **op → build → stash `{filename, data…}` on the
message → refresh card → lazy rebuild on Download:**

| Step | DOCX | PDF | PPT must add |
|---|---|---|---|
| Build one op | `buildDocument(op)` L6587 | `buildPdf(op)` L6505 | `buildPptx(op)` |
| Run all ops, stash on message | `runDocOps` L6603 → `assistant.doc = {template, filename, data, size, summary}` | `runPdfOps` L6523 → `assistant.pdf = {...}` | `runPptxOps` → `assistant.pptx = {...}` |
| Card refresh | `refreshDocCard(assistant, live)` | same | same (+ pptx lines) |
| Download (lazy rebuild from `data`) | `downloadDocx(saved)` L6634 via dynamic `import("./docx.js")` | `downloadPdf(saved)` L6551 via dynamic `import("./pdf.js")` | `downloadPptx(saved)` |
| Full preview in side pane | `openDocPreview(m)` L6490 renders `docPreviewHtml` into `#apBody` | `openPdfPreview(saved)` L6566 renders `pdfPreviewHtml` | `openPptxPreview(saved)` |

`openDocPreview()` (the pane pattern both tools share):

```js
function openDocPreview(m) {
    const doc = m && m.doc;
    if (!doc || !doc.filename) return;
    currentDoc = doc;
    currentArtifact = null;
    $("#apName").textContent = doc.filename;
    $("#apMeta").textContent = docTemplateName(doc.template) + " · Word file";
    $("#apBody").innerHTML = `<div class="doc-sheet doc-full">${docPreviewHtml(doc)}</div>`;
    $("#btnApPrev").hidden = true;
    $("#btnApNext").hidden = true;
    $("#btnApCopy").hidden = true;
    $("#artifactPane").hidden = false;
    $("#app").classList.add("has-artifact");
    blip("tick");
}
```

Note: nothing is persisted — Download regenerates the blob from the
`data` stashed on the message (the old IndexedDB deck cache was deleted
with the legacy PPT system). If PPT blobs are expensive to rebuild, that
trade-off needs revisiting.

Sheet previews (`docPreviewHtml` L6134, `pdfPreviewHtml` L6245) render
the data as HTML for both the compact card and the full pane; the PPT
card needs a `pptxPreviewHtml` twin that draws slides from the deck
data.
