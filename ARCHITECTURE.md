# OpenChat — current architecture

**Last audited:** 2026-11-27

**Purpose:** source-of-truth map for the current working tree. The repository is a framework-free, browser-first chat application with a small Node.js static/API server and substantial local document/retrieval tooling.

## At a glance

- **Frontend:** plain HTML, CSS, and browser JavaScript. No React, component framework, bundler, or compile-time build step.
- **Server:** Node.js 18+ built-in HTTP/filesystem APIs. The server serves a strict static-file allowlist and retains legacy API routes; it has no required runtime npm dependency. Optional Respan tracing initializes only when configured and the SDK is available.
- **Current chat transport:** `js/client-runtime.js` owns browser-side provider keys and sends requests directly to OpenRouter, Groq, or Google Gemini. The keys are in browser `localStorage` (not encrypted). The Node `/api/chat` proxy remains for the legacy/server path and tests; it is not the default browser transport.
- **Persistence:** browser IndexedDB for the main app snapshot and retrieval data, plus separate IndexedDB databases for raw chat attachments and project file bytes. Legacy state, the model-catalog cache, separate memory data, and provider keys use `localStorage`.
- **Generated output:** DOCX, PDF, and PPTX files are built in the browser. Template/source assets and a few vendored parsers are served locally; selected libraries/model weights load from pinned CDNs or Hugging Face on demand.
- **Current size debt:** `app.js` is an approximately 11k-line IIFE, and several other legacy logic files exceed the new 200-line rule. See `AGENTS.md` and `PROGRESS.md`; avoid expanding the monolith and split new responsibilities.

## Run and verify

```sh
npm ci
npm start
```

Open the HTTP URL printed by the server (normally `http://localhost:5173`). `server.js` defaults to `HOST=127.0.0.1` and `PORT=5173`; both can be overridden with environment variables. A trusted static HTTP(S) host can serve the browser app too. `file://` and `about:blank` are not supported for the full module, worker, and storage paths.

There is no general `build`, `lint`, or TypeScript/type-check command. `npm run check` performs JS syntax and several regression suites. `npm run test:all` runs `check`, project integration/prompt-assembly tests, prompt-contract tests, and the RAG/client tests. Template tooling has separate build/verify commands.

## Runtime and data flow

1. **Boot:** `index.html` loads `js/client-runtime.js`, `js/system-prompt-contracts.js`, then `app.js`. The runtime creates `window.OpenChatClient`; the shared prompt module publishes the provider-independent core/file limits/PPTX contract; `app.js` hydrates state, binds events, paints the interface, and lazily imports optional extraction modules.
2. **Chat and prompt:** `app.js` builds a request-specific `systemPrompt()` with only the capabilities, output protocols, and context active for that turn. It distinguishes app-parsed fences and local JSON dispatch from provider-native function schemas. In the shipped browser path, `/api/chat` and `/api/models` go through `OpenChatClient`, which makes HTTPS requests directly to configured providers. A native `web_search` schema is added only when Web is enabled, the same-origin search service is available, and the local per-request gate returns `search` or `defer`; the query goes to that service and returned snippets are sent back to the provider. Browser-direct mode has no `web_fetch`. The retained server path may append conditional workspace skills and web functions. Catalogs are fetched from provider APIs and model IDs are namespaced by provider. Compatible fallbacks can handle initial request/HTTP/connection failures; ordinary streams do not fail over after partial output begins. Bounded agent/extraction streams validate before committing and can retry the same request. Provider CORS, quotas, prices, and key validity remain provider/browser concerns.
3. **State:** the client runtime reads/writes the `openchat-rag` IndexedDB v2 `state` store and serializes writes. Existing `openchat.v1` localStorage state is a migration source. Incognito chats are intentionally not persisted. Provider keys (`openchat.keys`) and the model-catalog cache are separate localStorage entries. Settings → Data Management exposes export and selective cleanup; full local reset removes app state, attachment/project files, RAG chunks/files, local keys/memory/catalog, and reachable same-origin web-search state/cache. Exported files and data already sent to providers are outside local deletion.
4. **New chat uploads:** ordinary chat attachments are saved as raw Blob/File references in `openchat-attachment-files`; upload does not pre-read, extract, classify, or embed their contents. When attachments are in the active conversation history, the first model request includes metadata and the JSON protocol from `js/file-agent.js`. The model may request bounded `read_file_chunk`, lazy `search_files`, evidence-backed `store_fact`, `generate_report`, or `answer` operations. File-agent turns are bounded and stoppable. Older text-only snapshots retain the legacy RAG flow.
5. **Local retrieval/extraction:** `js/rag-*` contains chunking, BM25/semantic retrieval, IndexedDB storage, workers, streaming, and bounded synthesis. `js/extract.js` dispatches to PDF, Office, text, or image/OCR adapters. Extraction is lazy and mainly supports project files and older/explicit extraction paths; PDF/Office/image formats cannot be randomly read as compressed byte ranges. Semantic embedding weights are not committed and may need a first-use download.
6. **Projects:** project files are locally extracted and associated with project instructions. Project chats stay isolated from the main chat list and receive project context in their system prompt. Original project file bytes are stored separately in `openchat-project-files`.
7. **Generated files/artifacts:** DOCX uses `docx.js` plus the template catalog; PDF generation uses `pdf.js`; PPTX uses app-owned semantic slide validation and `dom-to-pptx` on demand. The app displays previews/cards and creates downloadable files in the browser. HTML/code artifacts are sandboxed for preview in the artifact pane.
8. **Local web-search service and legacy features:** `server.js`, `websearch.js`, `webdecide.js`, and `webstate.js` provide keyless same-origin search, request decisions, cached search state, and the retained legacy server web functions. Browser-direct mode uses only the search-context endpoint for snippets; full-page reads/approvals remain legacy-server-only. Other unsupported server tools return an explicit error.

## Technology and dependency map

| Area | Implementation |
| --- | --- |
| Page shell | `index.html`, inline SVG symbol sprite, `manifest.webmanifest` |
| Styling | `style.css`, one global stylesheet and CSS custom-property theme system |
| Main SPA | `app.js`, classic script/IIFE; no framework |
| Prompt contracts | `js/system-prompt-contracts.js`, classic script; shared system prompt, attachment limits, semantic PPTX contract, and turn-aware capability inventory |
| Browser provider runtime | `js/client-runtime.js`, classic script; OpenRouter/Groq/Gemini catalogs, keys, streaming, model choice/fallback, state bridge |
| App server | `server.js`, Node core HTTP; static serving and legacy API routes |
| Static security | `static-resolve.cjs`, exact path allowlists, traversal/null-byte checks, realpath containment |
| File-agent protocol | `js/file-agent.js`, JSON action/argument loop with per-job evidence/facts in IndexedDB (`openchat-rag`) |
| Retrieval | `js/rag-*.js`, browser workers, IndexedDB, BM25, optional MiniLM embeddings via vendored Transformers.js/ONNX runtime |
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
├── js/                         # browser modules + package.json
│   ├── client-runtime.js
│   ├── system-prompt-contracts.js
│   ├── extract.js, extract-image.js, extract-office.js, extract-pdf.js
│   ├── extract-queue.js, extract-reader.js, extract-sniff.js
│   ├── extract-text.js, extract-text-worker.js
│   ├── file-agent.js
│   └── rag-api.js, rag-bm25.js, rag-client.js, rag-core.js, rag-device.js,
│       rag-router.js, rag-scaling.js, rag-store.js, rag-stream.js,
│       rag-synthesis.js, rag-worker.js
├── templates/                  # 126 files: 58 DOCX, 66 PDF, catalog.json, pdf_catalog.json
├── test/
│   ├── client-runtime.test.mjs
│   ├── file-agent.test.mjs
│   ├── mock-model.cjs
│   ├── model-fallback.test.mjs
│   ├── system-prompt-contracts.test.mjs
│   ├── rag-client.test.mjs, rag-hybrid.test.mjs, rag-router.test.mjs
│   ├── rag-scaling.test.mjs, rag-send.test.mjs, rag-sequential.test.mjs
│   ├── rag-synthesis.test.mjs, rag.test.mjs
│   └── (13 files total)
├── tools/
│   ├── build-templates.js, generate_pdf_templates.js
│   ├── verify-templates.js, verify-ppt-app.mjs
│   ├── clawpdf/                 # vendored browser parser + PDFium WASM/licenses
│   ├── officeParser/            # vendored slim browser Office parser
│   ├── transformers/            # vendored JS + ONNX Runtime WASM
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

Template filenames are intentionally summarized by inventory rather than repeated here; the exact current set is in `templates/`. `tools/clawpdf/dist`, `tools/officeParser/dist`, and `tools/transformers/dist` contain the vendored distribution files. The optional `models/` directory is ignored by Git and is not present in this checkout.

## Feature inventory

Implemented in the current code (limitations are tracked in `PROGRESS.md`):

- Multi-chat interface with streaming, stop, editing, regeneration, model selection, Auto routing, provider fallback, export, and browser-local history.
- Settings and accessibility/presentation controls: theme/accent/surface, typography, animation/sound toggles, keyboard shortcuts, command palette, and responsive drawer/sheets.
- Project workspaces with instructions, local reference files, project-specific chats, and isolation from the main chat list.
- Raw chat attachments with model-directed file access, bounded byte reads, scoped search, evidence/fact storage, report generation, and an Agent Log; plus the older/local RAG and extraction paths.
- Device-local memory and task/reminder management; sandboxed HTML artifacts and an artifact side pane.
- Browser-generated DOCX, PDF, and editable PPTX output with preview/download cards and guarded parsers/validators.
- Browser-local PDF/Office/text extraction and consent-gated image OCR; optional keyword/semantic retrieval.

The shell uses a shared `#sheetWrap`/`openSheet()` sheet for many settings and workspace panels, plus dynamically created dialogs. There is no standalone user-profile modal/component in the current tree. `manifest.webmanifest` includes a share target, but `app.js` unregisters residual service workers; `sw.js` is legacy and does not provide active offline support.

## Documentation precedence and known boundaries

Some older feature notes describe earlier server-proxy or pre-agent upload designs. Use the current implementation and `README.md` for the high-level behavior, `docs/client-providers.md` for provider/state semantics, and the final current raw-upload section in `docs/browser-rag.md` for chat attachments. `docs/PROJECT-CONTEXT.md`, `docs/PROJECTS.md`, and early RAG sections may preserve historical details and should be checked against code before relying on storage or transport descriptions.

The Windows helper previously contained a credential-like literal. The working copy now expects `GEMINI_API_KEY` from the environment; the old value may remain in Git history and must be revoked/rotated by the owner. The repo history has not been rewritten.
