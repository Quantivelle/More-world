# Project Context — OpenChat, end to end

**What this is:** OpenChat — a zero-build private chat client with no
server-side runtime package dependencies. One static Node server + one
large browser script. No framework, bundler, or database. Chats proxy to
OpenRouter; files are built **in the browser**; pinned CDN dependencies and
the Python Micro-OS libraries are fetched at runtime. **Scope:** the semantic-HTML PPTX pipeline,
on-demand HTML-to-PowerPoint export, and worker-based Python execution.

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
| `sandbox-worker.js` | Module worker hosting Pyodide + QuickJS and document/data analysis libraries. Request-ID upload messages stream selected `File` objects in chunks into `/uploads/`, report progress every 5 MiB, verify byte counts and PDF signatures, and remove source uploads after each Python run; malformed PDFs fail early with an actionable error. Generated root-level outputs are transferred and cleaned after capture. |
| `sanity_wasm_sandbox.html` | Manual browser QA page for worker initialization, Python execution, file transfer, and sandbox checks. |
| Analyzer upload path (`app.js` + `sandbox-worker.js`) | Attachment UI keeps `File` references (avoids eager reads above 25 MiB), displays filename/size chips in the user chat bubble, and includes an attachment manifest in the user content sent to the model; attachment-only sends are supported. Before Python execution the main thread streams every selected file to `/uploads/`. Progress is surfaced in the sandbox status, large analyses get bounded extended timeouts, and VFS uploads are cleaned after execution. `test-sandbox-analyzer.cjs` covers prompt routing, upload iteration/progress, chunk writes, duplicate names, and cleanup. |
| `coi-serviceworker.js` | Self-hosted COI service worker at the repository root; required for the cross-origin-isolated runtime features used by the sandbox. |
| `sw.js` | Network-first service worker; app-shell + CDN precache; cache `openchat-v44`. |
| `tools/build-templates.js` | Regenerates every `.docx` + `catalog.json` from code (zero-dep OOXML zip). |
| `tools/generate_pdf_templates.js` | Generates PDF reference renders + `pdf_catalog.json` (pdfkit/pdf-lib). |
| `tools/verify-templates.js` | Fills every template with fixture data, asserts tags replaced. |
| `tools/verify-ppt-app.mjs` | 56 checks: the legacy PPT system stays gone, the PPTX tool is wired, and DOC/PDF/boot still work (`npm run verify:ppt`). |
| `test-doc-pipeline.cjs` | Lifts DOC pipeline functions from `app.js` text, exercises them with DOM stubs. |
| `test-pptx-pipeline.cjs` | Exercises the PPTX parser, semantic validation, scoped design styles, compatibility and export wiring with test DOM/UI stubs (`npm run test:pptx`, zero deps). |
| `test_pdf.html`, `sanity_pdf.html` | Manual browser QA pages. |
| `sanity_pptx_export.html` | Manual QA for the live PPTX engine: renders a hidden 960x540 slide, converts it with `dom-to-pptx`, and prints PASS/FAIL while downloading `sanity-test.pptx`. Open it with any static server (it is deliberately outside `PUBLIC_FILES`, like the other sanity pages). |
| `.github/skills/{document,pdf,pptx}-generation,web-search,universal-file-analysis/SKILL.md` | Workspace skills are loaded by `server.js` into every model system context. `universal-file-analysis` defines the Python fence handoff, attachment access, full-page PDF coverage, and large-file streaming rules. |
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
   The PPTX builder (`runPptxOps`) is the exception: it validates semantic
   slide HTML, stashes a styled-on-render HTML snapshot and converts to a
   file only on download.
4. Card (`docCardHtml` / `pdfCardHtml`) renders filename + sheet preview
   + Preview/Download buttons + note.
5. **Download regenerates the blob** from stashed Word/PDF data or the
   PPTX HTML snapshot (no generated file blob is persisted; the old
   IndexedDB file cache was deleted with the former PPT system).
6. Preview renders the same preview HTML into the `#artifactPane` side
   pane (`doc-full` class).

### 2c. Python Micro-OS sandbox

- **Runtime files:** `sandbox-worker.js` is the module worker that initializes Pyodide/QuickJS and executes Python away from the UI thread. `sanity_wasm_sandbox.html` is the manual sandbox QA page. Both live at the repository root.
- **COI requirement:** `coi-serviceworker.js` must remain self-hosted at the repository root and be served by the app; the runtime relies on cross-origin isolation.
- **Installed Python libraries:** `python-pptx` (import as `pptx`), `python-docx` (`docx`), `pandas`, `matplotlib`, `reportlab`, `fpdf2` (import as `fpdf`), and `openpyxl`. The prompt publishes the supported import allow-list.
- **Files and VFS cleanup:** after a successful run, supported root-level outputs (`.pptx`, `.docx`, `.pdf`, `.xlsx`, `.png`, `.csv`) are copied from Pyodide's VFS to the message's in-memory file card, then unlinked from the VFS—including outputs beyond transfer caps—so they are not offered again on the next run. Binary message attachments are deliberately not serialized into localStorage and do not survive a page reload.
- **Timeout policy:** first code execution gets 45 seconds; later executions get 10 seconds. First-time runtime/dependency initialization has a separate 180-second startup allowance and displays a loading state.
- **Known limitation:** Python `ModuleNotFoundError` and `SyntaxError` errors are reported in the terminal with correction hints; automatic model retry is not wired, so the user must ask the assistant to rewrite and rerun. A python-pptx `NoneType`/`.text` error usually means the chosen layout has no title placeholder; use `slide.shapes.add_textbox()` or check placeholders before access.

### 2d. Persistence

Chats, settings, tasks, task log, artifacts, memory, web state — all in
`localStorage` (single key, shape-tolerant loader). No server-side
storage. On reload, Word/PDF tool blocks can be recovered; PPTX cards use
the HTML snapshots already stored on their messages. An unprocessed deck
payload left by an interrupted stream is kept intact but is not auto-built,
and is removed from the input to Word/PDF recovery. Files themselves rebuild
lazily on Download.

### 2e. Tools besides files

- **HTML artifacts** — sandboxed-iframe interactive pages (dashboards,
  games, tools); ```` ```html ```` is their language (collision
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

## 4. PPT state: semantic HTML, app-owned CSS, on-demand export

The old template/catalog PPT filler system remains removed (`js/ppt.js`,
`pptx.js`, `templates/*.pptx`, `templates/ppt_catalog.json`, and the
PPT-only IndexedDB cache). The current pipeline has these stages:

1. **Prompt.** `systemPrompt()` supplies `PPT_TOOL_DOC`; the server-loaded
   `.github/skills/pptx-generation/SKILL.md` describes the same contract.
   The model emits exactly one `pptx` fence containing `{filename, html}` and
   a brief plan and closing note. The HTML uses ten semantic layout patterns
   and one of ten palettes. The app, not the model, supplies typography,
   sizing, spacing and layout CSS; inline styles are limited to theme colours.
2. **Parsing and validation.** `extractPptxOps()` uses `JSON.parse` without
   repair or truncated-JSON recovery, strips the payload even on failure,
   and recognizes clearly deck-shaped generic JSON fences. PPTX extraction
   runs *before* the more tolerant memory/task/PDF/DOC parsers, so slide HTML
   cannot be mistaken for another tool's call. `validateSemanticPptxData()`
   checks the two fields, types and size, while `validateSemanticPptx()`
   parses in an inert template and validates 1–50 separate slide roots,
   supported tags/classes/attributes, bounded element count/nesting, layout
   group sizes, theme colours and paragraph limits. It also checks decoded
   character references before export. The colour-style allowlist includes
   the timeline event's accent border; arbitrary CSS and remote assets are
   rejected.
   Missing root colours are filled from the plan's supported theme or
   Midnight. An unambiguous requested slide count is checked against the
   actual roots. A bad fence, unsafe markup or invalid layout produces a
   persistent `pptxerror` and retryable message, not a partial card.
3. **App-owned design.** `applyPptxStyles()` supplies scoped 960 × 540 slide
   styles, centered slides, rows/columns, cards, timelines and large/quoted
   text. Both preview and download pass the same format and palette to this
   helper. `ensurePptxFits()` applies those same styles off-screen and reports
   obvious overflow instead of silently truncating content. It waits at most
   1.5 seconds for fonts. Browser measurements cannot guarantee perfect fit
   with every font, language or viewer. `runPptxOps()` stores a validated
   `semantic-html-v1` HTML snapshot, palette, slide count and summary; no
   conversion occurs during creation. File-build statuses remain tied to
   their originating message when a later turn starts during a fit check.
4. **Persistence and compatibility.** Previously saved `slide-data-v1` and
   unmarked HTML snapshots retain their original CSS branch and actions.
   `pptxRenderHtml()` resolves theme variables only for unmarked legacy decks;
   text in new and `slide-data-v1` snapshots is not rewritten. Preview and
   download both use `sanitizeSlideHtml()` on an inert template to remove
   active/remote content before DOM insertion. `normalizeSlideHtml()` remains
   for legacy font-quote repair.
5. **Card and preview.** `pptxCardHtml()` shows the filename, slide count and
   Preview/Download buttons; `showPptxCreating()` is temporary, and
   `refreshDocCard()` removes it on success or failure.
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
fatal browser crash cannot be caught by JavaScript. Tests: `npm run check`,
`npm run test:pptx`, `npm run verify:ppt`, and `node test-doc-pipeline.cjs`;
browser and presentation-viewer QA remain important.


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
