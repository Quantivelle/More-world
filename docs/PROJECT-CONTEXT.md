# Project Context — OpenChat, end to end

**What this is:** OpenChat — a zero-build, zero-runtime-dependency private
chat client. One static Node server + one large browser script. No
framework, no bundler, no database. Chats proxy to OpenRouter; files are
built **in the browser**; only pinned CDN libraries (jsDelivr) are fetched
at runtime. **Scope:** the data-only PPTX pipeline and on-demand HTML-to-PowerPoint export.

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
| `sw.js` | Network-first service worker; app-shell + CDN precache; cache `openchat-v41`. |
| `tools/build-templates.js` | Regenerates every `.docx` + `catalog.json` from code (zero-dep OOXML zip). |
| `tools/generate_pdf_templates.js` | Generates PDF reference renders + `pdf_catalog.json` (pdfkit/pdf-lib). |
| `tools/verify-templates.js` | Fills every template with fixture data, asserts tags replaced. |
| `tools/verify-ppt-app.mjs` | 56 checks: the legacy PPT system stays gone, the PPTX tool is wired, and DOC/PDF/boot still work (`npm run verify:ppt`). |
| `test-doc-pipeline.cjs` | Lifts DOC pipeline functions from `app.js` text, exercises them with DOM stubs. |
| `test-pptx-pipeline.cjs` | Lifts the PPTX parser/builder out of `app.js` text, exercises them with stubs, and asserts the blueprints and download/preview wiring (`npm run test:pptx`, zero deps). |
| `test_pdf.html`, `sanity_pdf.html` | Manual browser QA pages. |
| `sanity_pptx_export.html` | Manual QA for the live PPTX engine: renders a hidden 960x540 slide, converts it with `dom-to-pptx`, and prints PASS/FAIL while downloading `sanity-test.pptx`. Open it with any static server (it is deliberately outside `PUBLIC_FILES`, like the other sanity pages). |
| `.github/skills/{document,pdf,pptx}-generation,web-search/SKILL.md` | Agent skill docs; `pptx-generation` teaches the data-only/`dom-to-pptx` pipeline. |
| `package.json` | Scripts: `start`, `check` (syntax gate over every JS file incl. the regression suite), `build:templates`, `verify:templates`, `generate:pdf-templates`, `verify:ppt`, `test:pptx`. DevDeps only: `easy-template-x`, `pdf-lib`, `pdfkit` — the runtime PowerPoint converter (`dom-to-pptx`) is a pinned CDN import, not a dependency. |
| `cmds.txt` | Local run/stop notes (contains secrets — do not commit further). |

---

## 2. Core flows

### 2a. Chat turn

`send()` → `stream()` builds messages with `systemPrompt()` → `/api/chat`
SSE → `paintFrame` live-renders (tool fences hidden, plan + skeleton
shown) → `finally` extracts ops in chain order **pptx → memory → task → pdf →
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
   The PPTX builder (`runPptxOps`) is the exception: it validates slide
   data, renders app-owned HTML, stashes an HTML snapshot and converts to
   a file only on download.
4. Card (`docCardHtml` / `pdfCardHtml`) renders filename + sheet preview
   + Preview/Download buttons + note.
5. **Download regenerates the blob** from stashed Word/PDF data or the
   PPTX HTML snapshot (no generated file blob is persisted; the old
   IndexedDB file cache was deleted with the former PPT system).
6. Preview renders the same preview HTML into the `#artifactPane` side
   pane (`doc-full` class).

### 2c. Persistence

Chats, settings, tasks, task log, artifacts, memory, web state — all in
`localStorage` (single key, shape-tolerant loader). No server-side
storage. On reload, Word/PDF tool blocks can be recovered; PPTX cards use
the HTML snapshots already stored on their messages. An unprocessed deck
payload left by an interrupted stream is kept intact but is not auto-built,
and is removed from the input to Word/PDF recovery. Files themselves rebuild
lazily on Download.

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

## 4. PPT state: data-only generation, HTML snapshot, on-demand export

The old template/catalog PPT filler system remains removed (`js/ppt.js`,
`pptx.js`, `templates/*.pptx`, `templates/ppt_catalog.json`, and the
PPT-only IndexedDB cache). The live replacement has these stages:

1. **Prompt.** `systemPrompt()` supplies `PPT_TOOL_DOC`; the server-loaded
   `.github/skills/pptx-generation/SKILL.md` agrees with it. The model emits
   exactly one `pptx` fence with `{version: 1, filename, theme, slides}`.
   Ten named themes and ten named layouts are available. The skill and prompt
   document the required fields, array sizes and content limits. The model
   never supplies HTML, CSS, colours or arbitrary styles for a new deck.
2. **Parsing and validation.** `extractPptxOps()` uses `JSON.parse` without
   repair or truncated-JSON recovery, strips the payload even on failure,
   and recognizes clearly deck-shaped generic JSON fences. PPTX extraction
   runs *before* the more tolerant memory/task/PDF/DOC parsers, so slide data
   cannot be mistaken for another tool's call. `validatePptxData()` enforces
   the version, exact fields, known theme/layout, 1–50 slides, per-layout
   array sizes, nonempty single-line text and character/word limits. A bad
   fence, invalid JSON or invalid schema produces a persistent `pptxerror`
   and retryable message, not a card or a final `done` status.
3. **Code-owned design.** `renderPptxSlides()` builds escaped text nodes
   into the ten 960 × 540 layouts; `THEME_MAP` supplies the colours.
   `ensurePptxFits()` temporarily lays the slides out off-screen and reports
   obvious text or slide overflow instead of silently truncating content. It
   waits at most 1.5 seconds for fonts before measuring. Neither these
   limits nor browser measurements guarantee perfect layout in every font,
   language or PowerPoint viewer. `runPptxOps()` stores a stable generated
   HTML snapshot with `format: "slide-data-v1"`, palette and summary; no
   conversion or download occurs during creation. File build statuses are
   tied to their originating message so a later turn's status and Stop
   control remain intact while an earlier fit check finishes.
4. **Persistence and compatibility.** Older messages with `pptx.html` and
   no new format marker keep their preview and download actions. The shared
   `pptxRenderHtml()` resolves CSS variables for those old snapshots only;
   new slide text such as `var(--bg)` is never rewritten. Both paths use
   `sanitizeSlideHtml()` and trusted scoped `applyPptxStyles()` before DOM
   insertion. `normalizeSlideHtml()` remains for legacy font-quote repair.
5. **Card and preview.** `pptxCardHtml()` shows the filename, count and
   Preview/Download buttons; `showPptxCreating()` is temporary, and
   `refreshDocCard()` removes it on both success and failure.
   `openPptxPreview()` stacks and scales sanitized slides in the side pane.
6. **Download.** `downloadPptx()` lazily loads the pinned
   `dom-to-pptx@2.1.2` ESM build (jsDelivr bundle fallback), renders one
   element per slide off-screen and calls `exportToPptx` with
   `skipDownload: true`, `autoEmbedFonts: false` and `layout: "LAYOUT_16x9"`.
   It waits for browser fonts, yields once after conversion, and cleans up
   the temporary container and busy flag even on recoverable failure. PPTX
   bytes are built locally and are not sent to the server.

`applyPptxStyles()` uses Montserrat for headings and Inter for body text,
with CSS fallbacks; centered text boxes receive a width safeguard. Fonts are
not embedded in the file. The converter records the first CSS family, so a
viewer may substitute a different face and produce different line breaks. A
fatal browser crash cannot be caught by JavaScript. Tests: `npm run
check`, `npm run test:pptx`, `npm run verify:ppt`, and
`node test-doc-pipeline.cjs`; browser and presentation-viewer QA remain
important.


## 5. Rebuild seams for dom-to-pptx — all DONE

Every row shipped; kept as a record of what the rebuild touched.

| Piece | State |
|---|---|
| `PPT_TOOL_DOC` + `systemPrompt` push + router update | ✅ shipped (raw push, no accessor needed) |
| `isPptxFenceLang` + `extractPptxOps` + strict validator + clean-chain slot | ✅ shipped (with a guarded wrong-label fallback) |
| `pptxCardHtml` + `showPptxCreating` + `refreshDocCard`/`msgNode`/action-row/handler slots | ✅ shipped |
| `runPptxOps` + `downloadPptx` + `openPptxPreview` + `STATUS`/`STATUS_ICON`/`STEP_INFO` | ✅ shipped (`buildPptx` was not needed — conversion happens on download) |
| New module in `server.js` `PUBLIC_FILES` + `sw.js` precache + `CACHE` bump | ✅ not needed: the library is a pinned CDN import fetched on demand, not a local module. No `.pptx` bytes are ever served. |
| `.pptx` bytes served? → `TEMPLATE_FILE_RE` + MIME decision | ✅ not needed: files are built in the browser |
| Verifier: extend `tools/verify-ppt-app.mjs` | ✅ done: the blanket "app.js contains no `ppt`" guards were replaced with legacy-identifier checks plus a positive "PPT_TOOL_DOC defined and wired" check |
