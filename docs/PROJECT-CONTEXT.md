# Project Context — OpenChat

OpenChat is a framework-free, browser-first chat application. The shipped page sends
messages directly to OpenRouter, Groq, or Google Gemini through `js/client-runtime.js`;
the Node server remains useful for local static serving and a retained legacy API path.
Files and generated documents are handled in the browser. No real-provider or live-browser
validation is implied by the source map below.

Related references:

- [`TOOL-INSTRUCTIONS.md`](./TOOL-INSTRUCTIONS.md) — live prompt assembly, runtimes,
  callable actions, output fences, and limits.
- [`RESPONSE-PARSER.md`](./RESPONSE-PARSER.md) — app-parsed output protocols and parser order.
- [`FILE-EXTRACTION.md`](./FILE-EXTRACTION.md) — browser-local extraction adapters and scope.
- [`client-providers.md`](./client-providers.md) — provider keys, models, fallback, and privacy.
- Root `ARCHITECTURE.md`, `AGENTS.md`, `PROGRESS.md` — current system map, workflow rules,
  and verified status.

## Key source files

| File | Responsibility |
| --- | --- |
| `index.html` | App shell; loads `js/client-runtime.js`, `js/system-prompt-contracts.js`, then `app.js`. |
| `app.js` | Main SPA: state, UI, per-turn `systemPrompt()` assembly, chat stream, local file-agent/RAG routing, app-parsed output handling, cards/previews, projects, tasks, memory, and export. |
| `js/system-prompt-contracts.js` | Shared provider-independent system prompt, attachment/evidence limits, semantic PPTX contract, and turn-aware capability catalog. |
| `js/client-runtime.js` | Browser-owned provider keys, catalogs, direct requests, model selection/fallback, state bridge, and the gated `web_search` tool cycle. |
| `js/file-agent.js` | JSON action/argument protocol plus local bounded file read/search/fact/report dispatcher. |
| `js/rag-api.js`, `js/rag-*.js` | Evidence extraction, retrieval, indexing, streaming, chunking, and synthesis support for retained RAG paths. |
| `js/extract.js`, `js/extract-*.js` | Local extraction registry for PDF, Office, text, and consent-gated OCR. Internal adapter IDs are not model-callable function tools. |
| `server.js`, `websearch.js`, `webdecide.js`, `webstate.js` | Static/API server, same-origin keyless search-context/state endpoints, and retained server chat/web-search/page-approval path. |
| `docx.js`, `pdf.js`, `templates/` | Browser-side Word/PDF generation and template catalogs. |
| `.github/skills/` | Conditional skill instructions loaded by `server.js`; these do not reach browser-direct provider requests automatically. |
| `static-resolve.cjs` | Strict static path allowlist, traversal rejection, and realpath containment. JavaScript modules are served by its `JS_FILE_RE`. |

## Chat and prompt flow

1. `stream()` determines the actual current history, whether local raw-file agent mode is
   active, and whether retrieval produced a `ragBlock`.
2. `systemPrompt()` combines the shared core/capability contract with only the conditional
   project, memory, web, task, artifact, Word, PDF, and PowerPoint instructions needed for
   that request. The turn inventory distinguishes callable server functions from local
   dispatch and app-parsed text fences. Its inspection hook is `window.OpenChat.systemPrompt()`.
3. For raw chat attachments, the browser sends metadata first. The file agent receives
   `FILE_AGENT_PROMPT` and may request `read_file_chunk`, `search_files`, `store_fact`,
   `generate_report`, or `answer` via exactly one JSON command per agent turn. The loop
   is capped at 256 steps and does not guarantee exhaustive reading. The app dispatches
   these locally; provider-native function calling is not used for this path.
4. When a retained text/RAG path yields evidence, `fileEvidenceMessage()` adds a separate
   evidence-only system message. It is read-only context, not a tool, and may be filtered,
   partial, or empty.
5. The app parses structured output blocks in a fixed order: PPTX first, then memory,
   tasks, PDF, and Word. Successful blocks are removed from visible prose before local
   builders/cards run. HTML/SVG/Markdown fences may also appear in the chat's artifact list.

## Runtime distinction

### Browser-provider default

`client-runtime.js` sends chat messages directly to configured providers. It can attach
`web_search` only when the Web setting, same-origin local search service, and request-level
decision gate all allow it; queries and returned snippets pass through that keyless local
service. Browser-direct mode has no `web_fetch`/full-page reader and rejects other
unsupported server-only `/api/*` tools. The local file-agent JSON dispatcher and output
fences are app protocols, not provider-native calls. User-selected file excerpts, extracted
text/facts, project context, relevant memory, and web snippets can be included in provider
prompts. Raw chat-file bytes remain in browser storage; do not equate local storage with
withholding extracted text from the provider.

Image payloads in `m.images` are a separate provider input path and only support visual
analysis when the selected model accepts images. OCR of file attachments is local,
consent-gated text extraction and is not visual understanding.

### Retained server-backed compatibility path

When the browser provider runtime is absent, `server.js` can expose web functions only
when the Web flag and server feature are enabled and its per-request decision permits
search. It also recognizes the server's documented JSON text forms. A web page read may
need user approval. Server-loaded skills are conditional and are separate from the
browser's shared system-prompt module.

## Feature and privacy boundaries

- Memory and tasks are stored locally; relevant memory can still be sent in provider
  prompts when the user enables it. Task reminders use the app-local task list, not an
  external calendar/OS alarm integration.
- Settings → Data Management supports conversation export and selective/full cleanup of
  browser state, file copies/indexes, project data, memory, provider keys, and reachable
  local web-search state. Deletion cannot retract exports or data already sent to providers.
- Browser Web requests send only the query to the same-origin keyless search service; the
  returned snippets can be sent to the selected model. Browser-direct mode does not read
  full web pages.
- Project files are locally extracted and associated with project instructions; project
  context is included in requests for project chats.
- The extraction registry has its own limits and is used by project/legacy extraction and
  non-text file-agent reads. The new chat file agent separately caps on-demand whole-file
  extraction for non-text files at 5 MiB. See the detailed contracts above.
- DOCX (`document`), PDF (`pdf`), and PPTX (`pptx`) blocks are app-parsed text protocols.
  The app validates/builds previews locally; only a successful card means a file was
  generated. PPTX conversion occurs when the user presses Download; fonts are not embedded.
- HTML artifacts are sandboxed for preview. There is no shell, desktop-control, arbitrary
  code execution outside that sandbox, or unrestricted URL-fetch tool.

## Tests

- `npm run test:prompts` checks shared capability and runtime contracts.
- `npm run test:projects` includes real app system-prompt assembly assertions and project
  context integration against a mock model/server.
- RAG/client tests cover the browser `web_search` cycle and per-request gate, the Web
  setting, and Settings data-management handlers in addition to provider/state behavior.
- `npm run test:pptx`, `npm run test:extract`, and the RAG/client Node tests cover their
  respective local protocols and parsers.
- `npm run check` and `npm run test:all` are the repository-wide gates. Tests do not verify
  provider CORS, account billing, live model quality, real OCR hardware, or cross-viewer
  PowerPoint rendering.
