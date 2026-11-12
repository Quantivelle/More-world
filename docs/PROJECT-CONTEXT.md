# Project Context — OpenChat, end to end

**What this is:** OpenChat — a zero-build, zero-runtime-dependency private
chat client. One static Node server + one large browser script. No
framework, no bundler, no database. Chats proxy to OpenRouter; files are
built **in the browser**; only pinned CDN libraries (jsDelivr) are fetched
at runtime. **Scope:** the HTML-to-PPTX rebuild (legacy template PPT
system deleted and replaced; `app.js` ≈ 8,370 lines).

Related docs: `TOOL-INSTRUCTIONS.md` (prompt docs), `RESPONSE-PARSER.md`
(fence extraction), `DOWNLOAD-CARD-UI.md` (file cards).

---

## 1. File map — every file, what it owns

| File | Role |
|---|---|
| `server.js` (1,280 lines) | Static server on a strict allowlist (`PUBLIC_FILES` + `TEMPLATE_FILE_RE` for `templates/*.docx\|.pdf\|.json` + `JS_FILE_RE`) and API proxy: `/api/health`, `/api/chat` (OpenRouter streaming + server-side continuation nudge), `/api/models`, web-search config/state. `HOST`/`PORT` env (default 127.0.0.1:5173). |
| `app.js` (~8,370 lines) | The entire SPA in one IIFE: state + localStorage, Markdown renderer, status/step system, audio cues, DOM builders, `systemPrompt` assembly, `send`/`stream` with continuations, artifact side-pane, sheets (settings/models/projects/tasks/memory), task + memory + artifact + PDF + DOC + PPTX tools, file pipelines, safety nets, export, command palette, `wire()` event binding, `init()` boot, `window.OpenChat` debug handle. |
| `index.html` / `style.css` / `manifest.webmanifest` / `icon.svg` | App shell (thread, composer, panes, sheets, SVG icon symbols), all styling incl. the `.doc-card` system, PWA manifest. |
| `docx.js` | ES module: fills `.docx` templates in-browser via the `easy-template-x` CDN (`generateDocxFromUrl`, `downloadBlob`). |
| `pdf.js` | ES module: draws unlimited-page PDFs in-browser via the `pdf-lib` CDN (`generateFilledPdf`); 15-palette theme system. |
| `templates/` (126 files) | 56 `.docx` designs + `.pdf` reference renders + `catalog.json` (Word) + `pdf_catalog.json` (PDF). DOCX rule: **2 data shapes only** (`document` / `invoice`) — a template id picks just the visual design. |
| `websearch.js` | DuckDuckGo/SearXNG search engine + guarded `web_fetch` (SSRF-safe, redirect + size caps). |
| `webdecide.js` | When-to-search decision policy (ported from the Claude app, stricter). |
| `webstate.js` | Tool-approval state (allow once/always/per-chat/per-site/deny) + over/under-trigger tuning signals. |
| `sw.js` | Network-first service worker; app-shell + CDN precache; cache `openchat-v37`. |
| `tools/build-templates.js` | Regenerates every `.docx` + `catalog.json` from code (zero-dep OOXML zip). |
| `tools/generate_pdf_templates.js` | Generates PDF reference renders + `pdf_catalog.json` (pdfkit/pdf-lib). |
| `tools/verify-templates.js` | Fills every template with fixture data, asserts tags replaced. |
| `tools/verify-ppt-app.mjs` | 56 checks: the legacy PPT system stays gone, the HTML/PPTX tool is wired, and DOC/PDF/boot still work (`npm run verify:ppt`). |
| `test-doc-pipeline.cjs` | Lifts DOC pipeline functions from `app.js` text, exercises them with DOM stubs. |
| `test-pptx-pipeline.cjs` | Lifts the PPTX parser/builder out of `app.js` text, exercises them with stubs, and asserts the download/preview wiring (`npm run test:pptx`, 255 checks, zero deps). |
| `test_pdf.html`, `sanity_pdf.html` | Manual browser QA pages. |
| `sanity_pptx_export.html` | Manual QA for the live PPTX engine: renders a hidden 960x540 slide, converts it with `dom-to-pptx`, and prints PASS/FAIL while downloading `sanity-test.pptx`. Open it with any static server (it is deliberately outside `PUBLIC_FILES`, like the other sanity pages). |
| `.github/skills/{document,pdf,pptx}-generation,web-search/SKILL.md` | Agent skill docs; `pptx-generation` teaches the HTML/`dom-to-pptx` pipeline. |
| `package.json` | Scripts: `start`, `check` (syntax gate over every JS file incl. the regression suite), `build:templates`, `verify:templates`, `generate:pdf-templates`, `verify:ppt`, `test:pptx`. DevDeps only: `easy-template-x`, `pdf-lib`, `pdfkit` — the runtime PowerPoint converter (`dom-to-pptx`) is a pinned CDN import, not a dependency. |
| `cmds.txt` | Local run/stop notes (contains secrets — do not commit further). |

---

## 2. Core flows

### 2a. Chat turn

`send()` → `stream()` builds messages with `systemPrompt()` → `/api/chat`
SSE → `paintFrame` live-renders (tool fences hidden, plan + skeleton
shown) → `finally` extracts ops in chain order **memory → task → pdf →
doc** (each stage strips from the previous stage's `clean`) →
`run*Ops` builds files → card swap-in → status `done`. Cut-off replies
auto-continue (≤60 rounds) via `continuationNudge()`. Thinking/reasoning
output never leaks into the bubble.

### 2b. File pipeline (the pattern the PPT rebuild must follow)

1. Prompt doc tells the model: short visible plan → exactly ONE fenced
   JSON block → 1–3 sentence note after.
2. Extractor returns `{ ops, clean, summary }`; `clean` is the visible
   chat text, `summary` the card note.
3. Builder (`buildDocument` / `buildPdf`) produces a blob + stashes
   `{template, filename, data, size, summary}` on the assistant message.
   The PPTX builder (`runPptxOps`) is the exception: it stashes
   `{filename, html, summary}` and converts to a file only on download.
4. Card (`docCardHtml` / `pdfCardHtml`) renders filename + sheet preview
   + Preview/Download buttons + note.
5. **Download regenerates the blob from the stashed `data`** (nothing is
   persisted; the old IndexedDB file cache was deleted with PPT).
6. Preview renders the same preview HTML into the `#artifactPane` side
   pane (`doc-full` class).

### 2c. Persistence

Chats, settings, tasks, task log, artifacts, memory, web state — all in
`localStorage` (single key, shape-tolerant loader). No server-side
storage. On reload, stored tool blocks are re-parsed so cards rebuild;
files themselves rebuild lazily on Download.

### 2d. Tools besides files

- **HTML artifacts** — sandboxed-iframe interactive pages (presentations,
  dashboards, games); ```` ```html ```` is their language (collision
  warning for the PPT parser — see `RESPONSE-PARSER.md` §9).
- **Task list** — reminders with parsing (`parseDueText`), firing
  scheduler, and a safety net that sets tasks even if the model skips
  the tool call.
- **Personal memory** — on-device memory store + auto-save policy.
- **Web search/fetch** — model-invoked, approval-gated per domain.
- **Projects, model picker, TTS dictation, themes, sounds, export.**

---

## 3. Conventions that new code must follow

- **Zero build:** no imports at `app.js` top level except dynamic
  `import("./docx.js")`-style module loads inside functions.
- **Never break the boot:** loaders are fire-and-forget, never awaited,
  never throw; `npm run check` (node --check over every JS file) must
  exit 0 after every change.
- **Machine data never renders:** every new fence needs the full
  treatment — `is*FenceLang` + `md()` skip + extractor + `clean` chain
  + `visibleDocumentText` + `visibleDocumentPlan` + `keepFileToolBlocks`.
- **One skeleton per live message:** each `show*Creating` removes the
  other tools' skeletons first.
- **Escape everything** from model/user with `esc()` before HTML.
- **Statuses:** new tool kinds need entries in `STATUS`, `STATUS_ICON`,
  and `STEP_INFO`.
- **Serving:** a new module must be added to `server.js` `PUBLIC_FILES`
  AND the `sw.js` precache (and bump `CACHE`), or it 404s in production.
  New template extensions need `TEMPLATE_FILE_RE` updates.

---

## 4. PPT state right now (the HTML pipeline, live)

The template/catalog filler system is **gone**; the replacement is a
model-authored HTML pipeline converted by `dom-to-pptx`. Both facts are
enforced by `tools/verify-ppt-app.mjs` (56 checks, `npm run verify:ppt`):
it asserts the legacy identifiers stay absent *and* that `PPT_TOOL_DOC`
is defined and pushed into the prompt.

**Removed for good:** `js/ppt.js`, `pptx.js`, `templates/*.pptx`,
`templates/ppt_catalog.json`, the template catalogs/loaders, every
fill-from-template function, and the deck-only IndexedDB cache.

**The live flow, end to end:**

0. **The design system** — the deck is not "whatever CSS the model felt
   like". `PPT_TOOL_DOC` carries it in full: **six professional palettes**
   (Academic Neutral, Vintage Olive, Midnight, Obsidian, Corporate Blue,
   Nature Green — each with background / text / secondary / accent /
   support), **two primary fonts** (Montserrat for every heading, Inter for
   every body element, with Arial as the CSS fallback) and **precise
   typography** (headings:
   `font-weight: bold; letter-spacing: -0.02em; line-height: 1.15`; body:
   `font-weight: normal; letter-spacing: 0; line-height: 1.45`) plus the
   sizes and supported bold/normal weights of all ten master layouts.
   The same six palettes live in `THEME_MAP` in `app.js`, so the app
   resolves the theme the plan named (`paletteFromSummary()`) and stray
   background, text, secondary, accent and support variables resolve to
   the deck's own colours. A test pins the prompt and the app map together
   so they cannot drift apart. The server-appended PPTX workspace skill uses
   the same font stacks and quote conventions.
   The example uses single-quoted family names inside **double-quoted**
   style attributes, with those outer quotes escaped in JSON. Using the
   same quote for both ends the attribute early; `normalizeSlideHtml()`
   repairs that specific mistake while preserving other attributes.
   `index.html` loads Montserrat + Inter from Google Fonts with
   `crossorigin="anonymous"`. `downloadPptx()` waits for fonts used by the
   off-screen slides before conversion, but requests `autoEmbedFonts: false`
   to avoid the memory and processing cost of embedding webfonts. After
   conversion it yields briefly before starting the download; recoverable
   memory errors suggest trying fewer slides and the temporary container and
   busy flag are cleaned up. A fatal browser crash cannot be caught by JS.
   The Arial fallback applies to browser rendering; `dom-to-pptx` records only
   the first CSS family in each PowerPoint text run, so without installed
   fonts the presentation viewer chooses its own substitute. Arial on the
   recipient's machine is not guaranteed.
1. `PPT_TOOL_DOC` (in `app.js`, next to `PDF_TOOL_DOC`) tells the model to
   write a short plan, then exactly ONE ` ```pptx ` fence holding
   `{"filename": "...", "html": "<div class='slide' …>…</div>"}`.
   `systemPrompt()` pushes it after `pdfToolDoc()`; `documentRequestNote()`
   routes `.pptx` / "PowerPoint" / "Presentation" here and nowhere else.
2. **Parser** — `isPptxFenceLang` + `isPptxOpPayload` (needs a non-empty
   `html`) + `extractPptxOps` + `PPTX_FENCE_RE`. A deck emitted under a
   generic label (` ```json `) is recovered via `looksLikeSlideDeck`, but
   ordinary chat JSON is left alone. The fence never renders: `md()`,
   `keepFileToolBlocks()`, `visibleDocumentText()` and
   `visibleDocumentPlan()` all treat it as machine data.
3. **Builder** — `runPptxOps()` does *not* convert anything. It normalises
   the filename (one `.pptx`, no path characters), stores
   `{filename, html, summary}` on the message as `assistant.pptx`, and
   refreshes the card. This is what survives a reload.
   It also runs the **runtime sanitizer** over the slide HTML, because a
   model that ignores the prompt must not be able to ship a broken deck:
   the markup is normalised first (a quoted font family inside a
   single-quoted style attribute is repaired), LaTeX is unwrapped
   (`\(25\%\)` → `25%`, including a missing escape before the closing
   delimiter), every slide gets `overflow: hidden` so nothing runs past its
   own box, and two welded words are split in text (`alliesReliant` →
   `allies. Reliant`) without changing attributes, CSS or scripts. A heading
   repeated at the head of its paragraph is dropped, and a paragraph that
   runs to a wall of words is cut back with an ellipsis. The heading and
   paragraph guards preserve quoted attributes, including those with `>`.
4. **Card** — `pptxCardHtml()` renders `figure.doc-card[data-pptx-card]`
   with filename, slide count, Preview/Download and the note;
   `showPptxCreating()` is the skeleton. Wired into `refreshDocCard()` and
   `msgNode()`.
5. **Preview** — `openPptxPreview()` sanitises the HTML, stacks the slides
   in `#artifactPane`, and scales them to the pane width. It is the pane's
   third occupant: `currentPptx` sits beside `currentDoc`/`currentPdf`, and
   each opener clears the others.
6. **Download** — `downloadPptx()` loads the library on demand
   (`https://esm.sh/dom-to-pptx@2.1.2`, jsDelivr bundle as fallback),
   renders the slides off-screen, and calls
   `exportToPptx(slides, { skipDownload: true, layout: "LAYOUT_16x9" })`.
   Three API facts are load-bearing and were verified against the package:
   - **one element per slide** — handing over the wrapper collapses the
     deck into a single slide;
   - `width`/`height` are **inches**, so 960/540 is invalid (the default
     16:9 layout is 10 × 5.625 in, which is exactly 960×540 at 96 dpi);
   - `skipDownload` defaults to **false** — the library would save its own
     `export.pptx` as well as ours.

   The model's HTML is sanitised before it enters the page (scripts,
   `on*` handlers and `javascript:` URLs are stripped). The file is built
   in the browser; nothing is uploaded.

**Statuses:** `pptx` / `pptxerror` in `STATUS`, `STATUS_ICON`, and
`STEP_INFO`. **Tests:** `npm run test:pptx` (255 checks).

## 5. Rebuild seams for dom-to-pptx — all DONE

Every row shipped; kept as a record of what the rebuild touched.

| Piece | State |
|---|---|
| `PPT_TOOL_DOC` + `systemPrompt` push + router update | ✅ shipped (raw push, no accessor needed) |
| `isPptxFenceLang` + `isPptxOpPayload` + `extractPptxOps` + clean-chain slot | ✅ shipped (plus a guarded wrong-label fallback) |
| `pptxCardHtml` + `showPptxCreating` + `refreshDocCard`/`msgNode`/action-row/handler slots | ✅ shipped |
| `runPptxOps` + `downloadPptx` + `openPptxPreview` + `STATUS`/`STATUS_ICON`/`STEP_INFO` | ✅ shipped (`buildPptx` was not needed — conversion happens on download) |
| New module in `server.js` `PUBLIC_FILES` + `sw.js` precache + `CACHE` bump | ✅ not needed: the library is a pinned CDN import fetched on demand, not a local module. No `.pptx` bytes are ever served. |
| `.pptx` bytes served? → `TEMPLATE_FILE_RE` + MIME decision | ✅ not needed: files are built in the browser |
| Verifier: extend `tools/verify-ppt-app.mjs` | ✅ done: the blanket "app.js contains no `ppt`" guards were replaced with legacy-identifier checks plus a positive "PPT_TOOL_DOC defined and wired" check |
