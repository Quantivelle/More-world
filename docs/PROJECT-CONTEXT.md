# Project Context — OpenChat, end to end

**What this is:** OpenChat — a zero-build, zero-runtime-dependency private
chat client. One static Node server + one large browser script. No
framework, no bundler, no database. Chats proxy to OpenRouter; files are
built **in the browser**; only pinned CDN libraries (jsDelivr) are fetched
at runtime. **Scope:** post-removal `main` (legacy template-based PPT
system deleted; `app.js` = 7,991 lines).

Related docs: `TOOL-INSTRUCTIONS.md` (prompt docs), `RESPONSE-PARSER.md`
(fence extraction), `DOWNLOAD-CARD-UI.md` (file cards). Historical:
`PPT-TOOL-CONTEXT.md` (describes the DELETED template PPT system —
do not follow it), `PPT-BARCHART-LIMIT.md`, `PPT-COLORED-BLOCK-LIMIT.md`.

---

## 1. File map — every file, what it owns

| File | Role |
|---|---|
| `server.js` (1,280 lines) | Static server on a strict allowlist (`PUBLIC_FILES` + `TEMPLATE_FILE_RE` for `templates/*.docx\|.pdf\|.json` + `JS_FILE_RE`) and API proxy: `/api/health`, `/api/chat` (OpenRouter streaming + server-side continuation nudge), `/api/models`, web-search config/state. `HOST`/`PORT` env (default 127.0.0.1:5173). |
| `app.js` (7,991 lines) | The entire SPA in one IIFE: state + localStorage, Markdown renderer, status/step system, audio cues, DOM builders, `systemPrompt` assembly, `send`/`stream` with continuations, artifact side-pane, sheets (settings/models/projects/tasks/memory), task + memory + artifact + PDF + DOC tools, file pipelines, safety nets, export, command palette, `wire()` event binding, `init()` boot, `window.OpenChat` debug handle. |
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
| `tools/verify-ppt-app.mjs` | 56 checks proving PPT removal + DOC/PDF/boot integrity (`npm run verify:ppt`). |
| `tools/make-pptx-sample.mjs` | Leftover PPT fixture builder (kept; needs the `@office-open/pptx` devDep). |
| `tools/verify-ppt-{catalog,overflow,audit,grid,hierarchy}.mjs`, `verify-new-ppt-kinds.mjs` | Orphaned PPT verifiers — inert unless run directly; delete when convenient. |
| `test-doc-pipeline.cjs` | Lifts DOC pipeline functions from `app.js` text, exercises them with DOM stubs. |
| `test_pdf.html`, `sanity_pdf.html`, `sanity_ppt_*.html`, `sanity_pptx_import.html` | Manual browser QA pages (`ppt` ones are dead until the replacement lands). |
| `.github/skills/{document,pdf,pptx}-generation,web-search/SKILL.md` | Agent skill docs (`pptx-generation` is stale — describes the deleted system). |
| `package.json` | Scripts: `start`, `check` (syntax gate over every JS file), `build:templates`, `verify:templates`, `generate:pdf-templates`, `verify:ppt`. DevDeps only: `easy-template-x`, `pdf-lib`, `pdfkit`, `@office-open/pptx` (leftover). |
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

## 4. PPT state right now (the clean slate)

Fully removed, enforced by `tools/verify-ppt-app.mjs` (fails the build
signal if any of this regresses):

- Deleted: `js/ppt.js`, `pptx.js`, `tools/make_pptx_templates.mjs`,
  `tools/verify-pptx-templates.mjs`, all 92 `templates/*.pptx`,
  `templates/ppt_catalog.json`; `js/` directory is gone.
- Deleted from `app.js`: `PPT_TOOL_DOC`, catalog loader, all
  extract/plan/preview/build/download/preview functions, deck
  detection regexes + request note, `pptx`/`pptxerror` statuses, card
  HTML + handlers, skeleton, boot wiring, debug-handle exports, and the
  deck-only IndexedDB file cache.
- `server.js`: `pptx.js`/`js/ppt.js` dropped from `PUBLIC_FILES`;
  `TEMPLATE_FILE_RE` is now `.docx|.pdf|.json` only.
- `sw.js`: PPT assets + both PPT CDN entries dropped from precache;
  cache bumped to `openchat-v37`.
- `package.json`: `generate:pptx-templates` / `verify:pptx-templates`
  scripts and their `--check` entries removed.
- Prompts reworded so nothing promises a PowerPoint tool
  (`ARTIFACT_TOOL_DOC`, `webToolDoc`, `documentRequestNote`).
- Verified: `npm run check` exits 0; verifier 56/56; boot test 12/12
  with zero console errors/warnings; DOCX+PDF functional tests pass; a
  legacy ```pptx fence is fully inert (0 ops).

## 5. Rebuild seams for dom-to-pptx

| Piece | Builds on | Doc |
|---|---|---|
| `PPT_TOOL_DOC` + `pptToolDoc()` + `systemPrompt` push + router update | `PDF_TOOL_DOC`, `documentToolDoc()`, `documentRequestNote()` | `TOOL-INSTRUCTIONS.md` |
| `HTML_FENCE_RE` + `extractHtmlOps` + `isHtmlDeckPayload` guard + `clean`-chain slot (before artifact scan) | `extractPdfOps`, `isDocOpPayload`, `parseOpsBody` | `RESPONSE-PARSER.md` |
| `pptxCardHtml` + `pptxPreviewHtml` + skeleton + `refreshDocCard`/`msgNode`/action-row/handler slots | `pdfCardHtml`, `showPdfCreating` | `DOWNLOAD-CARD-UI.md` |
| `buildPptx` + `runPptxOps` + `downloadPptx` + `openPptxPreview` + `STATUS`/`STATUS_ICON`/`STEP_INFO` entries | `buildPdf`, `runPdfOps`, `downloadPdf` | `DOWNLOAD-CARD-UI.md` §7 |
| New module in `server.js` `PUBLIC_FILES` + `sw.js` precache + `CACHE` bump | — | §3 above |
| `.pptx` bytes served? → `TEMPLATE_FILE_RE` + MIME decision in `server.js` | — | §3 above |
| Verifier: extend `tools/verify-ppt-app.mjs` with HTML-deck parser checks | existing 56 checks | this file §4 |
