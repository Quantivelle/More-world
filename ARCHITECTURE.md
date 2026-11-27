# OpenChat — current architecture

**Last audited:** 2026-11-27

**Purpose:** source-of-truth map for the current working tree. The repository is a framework-free, browser-first chat application with a small Node.js static/API server and local document extraction and generation.

## At a glance

- **Frontend:** plain HTML, CSS, and browser JavaScript. No React, component framework, bundler, or compile-time build step.
- **Server:** Node.js 18+ built-in HTTP/filesystem APIs. The server serves a strict static-file allowlist and retains legacy API routes; it has no required runtime npm dependency. Optional Respan tracing initializes only when configured and the SDK is available.
- **Current chat transport:** `js/client-runtime.js` owns browser-side provider keys and sends requests directly to OpenRouter, Groq, or Google Gemini. The keys are in browser `localStorage` (not encrypted). The Node `/api/chat` proxy remains for the legacy/server path and tests; it is not the default browser transport.
- **Persistence:** browser IndexedDB for the main app snapshot, plus separate IndexedDB databases for raw chat attachments and project file bytes. Legacy state, the model-catalog cache, separate memory data, and provider keys use `localStorage`.
- **Generated output:** DOCX, PDF, and PPTX files are built in the browser. Template/source assets and a few vendored parsers are served locally; selected extraction/OCR libraries and weights load on demand.
- **Current size debt:** `app.js` remains a legacy oversized IIFE, and several other legacy logic files exceed the new 200-line rule. See `AGENTS.md` and `PROGRESS.md`; avoid expanding the monolith and split new responsibilities.

## Run and verify

```sh
npm ci
npm start
```

Open the HTTP URL printed by the server (normally `http://localhost:5173`). `server.js` defaults to `HOST=127.0.0.1` and `PORT=5173`; both can be overridden with environment variables. A trusted static HTTP(S) host can serve the browser app too. `file://` and `about:blank` are not supported for the full module, worker, and storage paths.

There is no general `build`, `lint`, or TypeScript/type-check command. `npm run check` performs JS syntax and several regression suites. `npm run test:all` runs `check`, project integration tests, and the client/provider tests. Template tooling has separate build/verify commands.

## Runtime and data flow

1. **Boot:** `index.html` defines the app shell and loads `js/client-runtime.js` before `app.js`. The runtime creates `window.OpenChatClient`; `app.js` hydrates and normalizes state, binds events, paints the interface, then lazily imports optional extraction modules.
2. **Chat:** `app.js` owns the conversation UI, prompt/context assembly, stream presentation, stop/edit/regenerate behavior, tool parsing, and artifact cards. Its transport wrapper delegates `/api/chat` and `/api/models` to `OpenChatClient`, which makes HTTPS requests directly to configured providers. Catalogs are fetched from those provider APIs and model IDs are namespaced by provider. Compatible fallbacks can handle initial request/HTTP/connection failures; ordinary streams do not fail over after partial output begins. Provider CORS, quotas, prices, and key validity remain provider/browser concerns.
3. **State:** the client runtime reads/writes the `openchat-rag` IndexedDB v2 `state` store and serializes writes. Existing `openchat.v1` localStorage state is a migration source. Incognito chats are intentionally not persisted. Provider keys (`openchat.keys`) and the model-catalog cache are separate localStorage entries.
4. **Chat uploads:** the existing extraction registry reads files on upload. Raw text is stored on the user message and sent as `[Attached File: name]\n<text>`, without chunking, embedding, retrieval or model-directed file tools. A context-size estimate rejects oversized requests with an actionable error. Raw bytes remain in `openchat-attachment-files` for attachment reuse/editing.
5. **Local extraction:** `js/extract.js` dispatches to the unchanged PDF, Office, text and consent-gated image/OCR adapters. Existing device/output caps remain. Reported truncation is rejected by the upload UI. `js/stream.js` contains shared SSE parsing and Gemini role normalization; the RAG/agent modules and semantic model assets have been deleted.
6. **Projects:** project files are locally extracted and associated with project instructions. Project chats stay isolated from the main chat list and receive project context in their system prompt. Original project file bytes are stored separately in `openchat-project-files`.
7. **Generated files/artifacts:** DOCX uses `docx.js` plus the template catalog; PDF generation uses `pdf.js`; PPTX uses app-owned semantic slide validation and `dom-to-pptx` on demand. The app displays previews/cards and creates downloadable files in the browser. HTML/code artifacts are sandboxed for preview in the artifact pane.
8. **Server-only legacy features:** `server.js`, `websearch.js`, `webdecide.js`, and `webstate.js` retain an OpenRouter proxy, native model fallback, and web-search/approval APIs. The current browser runtime disables the server web tools and returns an explicit unsupported response for unavailable server tools. Do not claim web search is live in the browser-only path.

## Technology and dependency map

| Area | Implementation |
| --- | --- |
| Page shell | `index.html`, inline SVG symbol sprite, `manifest.webmanifest` |
| Styling | `style.css`, one global stylesheet and CSS custom-property theme system |
| Main SPA | `app.js`, classic script/IIFE; no framework |
| Browser provider runtime | `js/client-runtime.js`, classic script; OpenRouter/Groq/Gemini catalogs, keys, streaming, model choice/fallback, state bridge |
| App server | `server.js`, Node core HTTP; static serving and legacy API routes |
| Static security | `static-resolve.cjs`, exact path allowlists, traversal/null-byte checks, realpath containment |
| Extraction | `js/extract*.js`; vendored clawpdf/PDFium and officeParser; on-demand LiteRT OCR; bounded text streaming/worker |
| DOCX/PDF/PPTX | `docx.js`, `pdf.js`, template assets, and `dom-to-pptx` loaded on demand |
| Test tooling | Node test runner, JSDOM, fake IndexedDB, mock model/server; no test framework required for all root scripts |

`package.json` has development/build-test dependencies (`easy-template-x`, `fake-indexeddb`, `jsdom`, `pdf-lib`, `pdfkit`). Browser libraries are also imported from pinned CDN URLs in the relevant code. `js/package.json` marks `js/*.js` as ES modules.

## Current repository map

```text
.
├── .github/skills/
│   ├── document-generation/SKILL.md
│   ├── pdf-generation/SKILL.md
│   ├── pptx-generation/SKILL.md
│   └── web-search/SKILL.md
├── docs/
│   ├── DOWNLOAD-CARD-UI.md
│   ├── FILE-EXTRACTION.md
│   ├── PROJECT-CONTEXT.md
│   ├── PROJECTS.md
│   ├── RESPONSE-PARSER.md
│   ├── TOOL-INSTRUCTIONS.md
│   ├── browser-rag.md
│   └── client-providers.md
├── js/                         # extraction/provider modules + package.json
│   ├── client-runtime.js, stream.js
│   ├── extract.js, extract-image.js, extract-office.js, extract-pdf.js
│   ├── extract-queue.js, extract-reader.js, extract-sniff.js
│   ├── extract-text.js, extract-text-worker.js
├── templates/                  # 126 files: 58 DOCX, 66 PDF, catalog.json, pdf_catalog.json
├── test/
│   ├── client-runtime.test.mjs
│   ├── mock-model.cjs
│   └── model-fallback.test.mjs, stream.test.mjs
├── tools/
│   ├── build-templates.js, generate_pdf_templates.js
│   ├── verify-templates.js, verify-ppt-app.mjs
│   ├── clawpdf/                 # vendored browser parser + PDFium WASM/licenses
│   ├── officeParser/            # vendored slim browser Office parser
│   └── litert-ocr/              # upstream/license/provenance notes; runtime/model not bundled
├── AGENTS.md
├── ARCHITECTURE.md
├── PROGRESS.md
├── README.md
├── THIRD-PARTY-NOTICES.md
├── app.js, server.js, style.css, index.html
├── docx.js, pdf.js, sw.js, manifest.webmanifest, icon.svg
├── webdecide.js, websearch.js, webstate.js
├── model-fallback.cjs, static-resolve.cjs
├── package.json, package-lock.json, .gitignore
├── test-doc-pipeline.cjs, test-extract.cjs, test-pptx-pipeline.cjs
├── test-projects.cjs, test-vendored-routes.cjs
├── test_pdf.html, sanity_pdf.html, sanity_pptx_export.html
└── vibe Aider activing.bat  # Windows Aider launcher; reads GEMINI_API_KEY from environment
```

Template filenames are intentionally summarized by inventory rather than repeated here; the exact current set is in `templates/`. `tools/clawpdf/dist` and `tools/officeParser/dist` contain the vendored distribution files. The optional `models/` directory is ignored by Git and is not present in this checkout.

## Feature inventory

Implemented in the current code (limitations are tracked in `PROGRESS.md`):

- Multi-chat interface with streaming, stop, editing, regeneration, model selection, Auto routing, provider fallback, export, and browser-local history.
- Settings and accessibility/presentation controls: theme/accent/surface, typography, animation/sound toggles, keyboard shortcuts, command palette, and responsive drawer/sheets.
- Project workspaces with instructions, local reference files, project-specific chats, and isolation from the main chat list.
- Simple attachments: local extraction, raw text in context, context-limit rejection and standard streaming replies.
- Device-local memory and task/reminder management; sandboxed HTML artifacts and an artifact side pane.
- Browser-generated DOCX, PDF, and editable PPTX output with preview/download cards and guarded parsers/validators.
- Browser-local PDF/Office/text extraction and consent-gated image OCR.

The shell uses a shared `#sheetWrap`/`openSheet()` sheet for many settings and workspace panels, plus dynamically created dialogs. There is no standalone user-profile modal/component in the current tree. `manifest.webmanifest` includes a share target, but `app.js` unregisters residual service workers; `sw.js` is legacy and does not provide active offline support.

## Documentation precedence and known boundaries

Some older feature notes describe historical server-proxy or retrieval designs.
Use `README.md`, `docs/client-providers.md` and `docs/browser-rag.md` for current
provider, state and simple attachment behavior. The database name `openchat-rag`
is retained only for history compatibility; no retrieval engine runs.

The Windows helper previously contained a credential-like literal. The working copy now expects `GEMINI_API_KEY` from the environment; the old value may remain in Git history and must be revoked/rotated by the owner. The repo history has not been rewritten.
