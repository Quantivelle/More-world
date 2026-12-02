# OpenChat — complete repository architecture guide

**Audited:** 2026-12-02

**Product in this checkout:** browser-first OpenChat, with a Node.js local/static server and retained APIs. The Class 9 learning-platform concept is not implemented here.

> This is a categorized map of the tracked project, not a line-by-line API reference. For implementation details, follow the linked feature documentation and source. File names and actual code are authoritative.

## 1. Runtime overview

| Layer | Current implementation | Important boundary |
|---|---|---|
| App shell | `index.html`, `style.css`, `app.js` | Plain HTML/CSS/JS. The responsive chat grid shares its main row between the welcome and thread, centers content around the available sidebar/artifact space, and keeps the composer in its own row. Two deferred classic scripts load in order: `js/client-runtime.js`, then `app.js`. |
| Browser provider runtime | `js/client-runtime.js` | Browser-direct provider calls for OpenRouter, Groq, and Gemini. Keys are in `localStorage` (`openchat.keys`), not encrypted. |
| Browser app state | `app.js` and its local helpers | Large legacy IIFE owns broad UI, conversation state, settings and feature wiring. Keep changes narrow; new logic should be modular. |
| Local server | `server.js` (Node.js 18+, built-in HTTP/filesystem APIs) | Serves allowlisted static files and legacy/local endpoints. It is not a database and does not mean provider keys are always server-side. |
| Retrieval/files | `js/extract-*.js`, `js/attachment-context.js` | Browser-local extraction and direct attachment text; existing IndexedDB stores remain for compatibility. Limits and consent matter. |
| Output | `docx.js`, `pdf.js`, `app.js`, `tools/`, `templates/` | DOCX/PDF/PPTX-related generation and browser downloads/previews. |
| Tests | root `test-*.cjs`, `test/*.mjs` | Node scripts, Node test runner, mocks/JSDOM/fake IndexedDB as applicable. They do not prove real provider behavior or browser rendering. |

### Run locally

```sh
npm ci
npm start
```

The app expects a valid HTTP(S) origin; `file://` and `about:blank` do not support all module, worker, and storage paths. `server.js` defaults to `HOST=127.0.0.1` and `PORT=5173`; hosting outside this local setup may require environment overrides. Trusted static HTTP(S) hosting works for browser-supported features, but same-origin server endpoints are unavailable there. See `README.md` and `docs/client-providers.md`.

## 2. Repository map

```text
/
├── index.html, style.css, app.js       App shell, global styling, main UI/state IIFE
├── server.js                           Static allowlist + local/legacy API routes
├── static-resolve.cjs                  Static path resolution/security helper
├── js/browser-search.js                Static-host Wikimedia snippet search
├── websearch.js                        Server-side web-search implementation
├── webdecide.js                        Server-side search decision logic
├── webstate.js                         Server-side web-search configuration/state
├── model-fallback.cjs                  Server/model fallback helper
├── docx.js, pdf.js                     Document output entry points/helpers
├── js/                                  Browser modules (see module inventory below)
├── docs/                                Feature, provider, parser, and workflow guides
├── test/                                Node test-runner unit/integration tests
├── test-*.cjs                           Root pipeline/integration/security checks
├── tools/                               Template tools, verification and vendored libraries
├── templates/                           DOCX/PDF source templates and JSON catalogs
├── manifest.webmanifest, icon.svg       PWA metadata and vector app icon
├── sw.js                                Legacy service-worker cleanup logic; not active offline support
├── package.json, package-lock.json      Node scripts/dev test dependencies, lockfile
├── THIRD-PARTY-NOTICES.md               Third-party/license notices
├── README.md                            Setup and user-facing behavior overview
└── AGENTS.md, ARCHITECTURE.md, PROGRESS.md  Agent rules, map, and status
```

Additional tracked root files include `test_pdf.html`, `sanity_pdf.html`, `sanity_pptx_export.html` (manual/sanity pages), `vibe Aider activing.bat` (Windows helper), and test mocks. `.gitignore` excludes secrets/local state, dependencies, logs, workspace directories, and separately provisioned embedding model files. `node_modules/` is installed locally and is not project source.

## 3. Browser module inventory

| File/group | Responsibility |
|---|---|
| `js/client-runtime.js` | Provider selection/catalog/key handling and browser-owned request path; intentional `window.OpenChatClient` integration. |
| `js/attachment-context.js` | Labelled extracted text, conservative context check and read-only access to legacy staged text. |
| `js/provider-stream.js` | Shared SSE parsing and Gemini message adaptation. |
| `js/extract.js` | Extraction registry, schemas, routing and shared limits. |
| `js/extract-sniff.js` | File-type sniffing and extension/tool routing. |
| `js/extract-reader.js`, `js/extract-queue.js` | Bounded/chunked file reads and serialized extraction work. |
| `js/extract-text.js`, `js/extract-text-worker.js` | Text extraction, binary detection, worker-backed processing. |
| `js/extract-pdf.js` | PDF extraction with page/character bounds, using vendored ClawPDF. |
| `js/extract-office.js` | Office document parsing, using vendored officeParser. |
| `js/extract-image.js` | Image handling and consent/capability-gated OCR; OCR module is dynamically fetched from a CDN. |
| `js/package.json` | Defines browser module package boundary (`type: module`). |

There is no current `StorageManager.js`, `BYOKManager.js`, `QuizEngine.js`, `NoteTaker.js`, or `AIChatInterface.js`. The current storage/provider modules have different names and responsibilities; do not create duplicates without a reviewed design.

## 4. Data, request, and rendering flows

### Boot and chat

1. The browser loads the two deferred scripts in the `index.html` order above.
2. The runtime initializes the provider client; the app IIFE reads existing state, binds UI, draws chat/settings/workspace views, and lazily imports optional extraction modules. Provider setup is rendered by `js/client-runtime.js` and styled in `style.css`; it shows format-only key progress and privacy guidance while retaining the existing three-key requirement.
3. A user action is assembled into a turn using conversation history, settings, project context, a basic prompt and extracted attachment text where relevant. The local, provider-independent chat and selected enabled memory entries travel with manual/automatic model switches; retries use the same request snapshot. Regeneration scopes memory selection and history to the target turn. Providers receive the included content and have their own retention policies.
4. Default provider chat requests are made directly from the browser to the selected provider over HTTPS. Keys are retrieved from localStorage and sent to that provider. The user's provider account controls quotas, billing, retention, and CORS availability.
5. A distinct legacy/server path remains in `server.js`; it sends one streamed request with native OpenRouter model fallback and no tool loop. Its presence must not be conflated with browser-direct BYOK. See `docs/client-providers.md`, `docs/PROJECT-CONTEXT.md`, and `docs/TOOL-INSTRUCTIONS.md`.
6. The response is streamed/processed and rendered by the UI; generated file outputs are built or prepared client-side where supported.

### File paths

- Chat uploads are extracted locally using the existing adapters and included directly as labelled text in the user message. A conservative byte-based model-context check rejects oversized requests; parser truncation and unreadable files are rejected rather than silently sent.
- The file agent, RAG, embeddings and map/reduce engines have been removed. Legacy staged text can be read from the existing IndexedDB files store when available. Old raw files and saved extracted text remain in their existing storage.
- Text, PDF, Office and image paths have format-specific size, page and character limits. OCR can require consent and a download. See `docs/FILE-EXTRACTION.md`.
- Opt-in browser web search performs snippet-only search via the same-origin Node service before the answer. On static hosts it instead searches English Wikipedia and Wikinews directly (not the general web) with separate consent; no local search-service count or cache is used. The first 500 characters of the message go to the search provider; snippets also go to the AI provider, and source links are displayed. Search is off by default and fails visibly if the service fails. Model-directed web tool calling, automatic title and automatic memory reflection remain paused. The simple system prompt does not advertise structured document/task/artifact output contracts.

### Persistence inventory

| Data | Current location/notes |
|---|---|
| Main app/chat state | IndexedDB-backed snapshot path with compatibility/legacy localStorage state; details in `docs/PROJECT-CONTEXT.md` and `docs/client-providers.md`. |
| Provider keys | localStorage key `openchat.keys`; plaintext browser storage, not encrypted. |
| Model catalog/cache/settings | Browser localStorage and app/runtime-specific storage; inspect callers before altering. |
| Retrieval files/chunks/vectors | IndexedDB database `openchat-rag`, schema version 2. Legacy retrieval records remain in the shared database; do not rename or reset it casually. |
| Raw chat attachments | Separate IndexedDB database `openchat-attachment-files` (version 1 in the app path). |
| Project file bytes/extraction state | Separate project database, opened as `PROJECT_DB` from `app.js`; inspect exact schema before migration. |
| Server web-search config/state | Server-side local configuration/state files, ignored by Git (including `websearch.config.json`, `webstate.json`). Not browser account sync. |
| Local model weights | Old ignored model files may remain on disk; the app no longer downloads or uses embedding weights. |

The workspace drawer has labeled section navigation, searchable active chats and a separate archive view. The archive gathers archived main and project chats, labels their project context, and uses the existing chat menu/actions without changing project membership. Active project chats remain in their project. The Memory sheet manages the existing `openchat.memory.v1` localStorage schema: category editing, search, pinning and confirmed deletion retain the existing storage format. Selected memory can be included in provider prompts; manual generation sends recent messages from the current chat and existing memory to the configured provider via the existing `/api/chat` compatibility request (intercepted by the browser runtime). Generation requires both memory switches, and skips incognito and memory-off chats. Automatic reflection is paused. A memory change during an in-flight reflection prevents its stale results from being applied. Detection of sensitive content is heuristic, not a guarantee; local deletion cannot retract information already sent to a provider.

These data stores are origin- and browser-profile-local, subject to browser quotas/eviction. The Settings sheet groups existing controls into AI & tools, Appearance, Data, and Help sections; preference changes still use the existing app state and persistence path. Settings → Data → Data Management provides session counts, a Markdown conversation export, scoped deletion/review actions and a full local reset. The Markdown export includes visible chat text, project instructions and file metadata, but is not a restorable backup and does not include file bytes, keys, tasks or memory. Chat deletion also clears legacy retrieval indexes. The local search service has separate state; static-host Wikimedia searches do not use it. See `docs/browser-rag.md` for the deletion boundaries. Document and test any changes to deletion/export coverage.

## 5. Server and network endpoints

There are **no remote application API routes hosted by this project**, but the local Node server has routes. The following paths are registered in `server.js` (method restrictions apply; confirm source when changing):

| Route | Purpose |
|---|---|
| `GET /api/health`, `GET /healthz` | Health/runtime status. |
| `GET /api/about` | Build/deploy identity and app metadata. |
| `GET /api/models` | Legacy/server model listing/fallback information. |
| `/api/websearch/config` | Search configuration read/write path. |
| `POST /api/websearch`, `POST /api/websearch/context` | Server-side search/context operations. |
| `POST /api/websearch/decide` | Server-side search decision endpoint. |
| `POST /api/tool-approval` | Server-side tool approval workflow. |
| `GET|DELETE /api/websearch/state`, `GET /api/websearch/status` | Local search state/status/deletion. |
| `POST /api/chat` | Retained server-backed chat compatibility path. |
| Static paths | Served only through the allowlisted static resolver; traversal protection is tested. |

Browser-direct provider calls are external HTTPS `fetch` requests, not routes on this server. Optional OCR/CDN and model/weight downloads are also external. Static hosting without this Node service loses its same-origin endpoints. `server.js` may read secrets from environment or ignored local files for server-side legacy paths; never commit them. Keep the static allowlist and vendored-route tests synchronized when adding served assets.

## 6. Other project assets

- **`templates/`**: DOCX/PDF templates and `catalog.json` / `pdf_catalog.json`; catalogs drive template selection. Template names are numerous and intentionally inventoried in the directory rather than reproduced here.
- **`tools/clawpdf/`**: vendored browser PDF library/distribution, WASM and license notices.
- **`tools/officeParser/`**: vendored browser Office parser and license/README.
- **`tools/litert-ocr/`**: OCR license/notices and documentation; OCR runtime currently loads a pinned CDN module.
- **Template tools**: `tools/build-templates.js`, `tools/generate_pdf_templates.js`, `tools/verify-templates.js`, `tools/verify-ppt-app.mjs`.

Vendored distributions are third-party code: do not casually edit or regenerate them; honor included licenses and `THIRD-PARTY-NOTICES.md`.

## 7. Documentation and tests index

- `docs/PROJECT-CONTEXT.md`: key files, chat/prompt flow, current/legacy runtime distinction.
- `docs/client-providers.md`: provider keys, models/fallback, state durability and limitations.
- `docs/TOOL-INSTRUCTIONS.md`: simplified prompt and retired file-agent boundaries.
- `docs/browser-rag.md`: retrieval generations, current raw upload path, scaling, limits and deletion.
- `docs/FILE-EXTRACTION.md`: extraction registry, limits, OCR and debug surface.
- `docs/PROJECTS.md`: project workspace state/context/isolation.
- `docs/RESPONSE-PARSER.md`: fenced output parsing and compatibility.
- `docs/DOWNLOAD-CARD-UI.md`: generated output card lifecycle and UI wiring.

Optional real-browser alignment checks are in `test/layout.browser.test.mjs` (requires a running app, `playwright-core`, and the `OPENCHAT_LAYOUT_URL` and `OPENCHAT_CHROMIUM_PATH` environment variables). Root tests: `test-doc-pipeline.cjs`, `test-pptx-pipeline.cjs`, `test-extract.cjs`, `test-vendored-routes.cjs`, `test-projects.cjs`. `test/` contains provider/runtime, attachment-context and fallback tests. See `package.json` for commands. There is no `build`, lint, TypeScript, or general bundling script.

## 8. Planned educational expansion — not shipped

If explicitly approved later, add static lesson/curriculum content and local-first learning features in small independent modules. A notes feature, quiz engine, AI tutoring UI, learning progress dashboard, and Class 9 content are not present today. Before coding, define their data schema, accessibility, export/deletion, offline/error behavior, and integration with the existing storage and provider owners. AI provider usage remains optional BYOK and may still cost the user money; “free platform” cannot guarantee free external model inference. Do not add paid databases, duplicate key vaults, or claim that a browser-only local model/provider has no bandwidth or device-cost tradeoffs.
