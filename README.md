# OpenChat

Browser-owned multi-provider chat with local document extraction and retrieval.

## Run using a server (required)

Install Node.js 18 or newer, then run in this directory:

```sh
npm ci
npm start
```

Open the **HTTP URL printed in the terminal** (normally `http://localhost:5173`).
Do not double-click `index.html` or open it through `file://` or an `about:blank`
wrapper. Upload extraction, dynamic modules and module workers require a valid
HTTP(S) origin. Unsupported origins show **“Please run via npm start”**; an
absolute module URL alone cannot bypass browser file-origin CORS restrictions.
Trusted static HTTP(S) hosting is also supported. See
[provider setup and security](docs/client-providers.md) and
[local document retrieval](docs/browser-rag.md).

Enter your OpenRouter, Groq and Gemini keys in the app; server API keys are not
required for this browser path. Keys remain in browser localStorage, which is
**not encrypted**. Requests go directly to providers and are subject to their
CORS policies, pricing and quotas.

## Context and persistence

The app assembles one provider-independent system prompt per turn, including
applicable document instructions, persona/memory, project context and retrieved
file evidence. All fallback attempts receive the same message snapshot and
conversation history. Failed/empty assistant placeholders are omitted;
regeneration intentionally includes only the history up to the regenerated turn.

Existing `openchat-rag` IndexedDB v2 is the shared database for chat/settings
snapshots, file records, chunks and embedding vectors. It is **not** keyed by
provider or model. It is intentionally not renamed to `openchat_db`, which would
orphan existing users' data. Retrieval remains scoped to files in the current
conversation/project; global storage does not expose every chat's files to every
request. Browser profiles/origins remain separate and data may be evicted.
Export important chats before clearing site data or changing deployment origins.

When `npm start` is serving the app, browser-direct chat can optionally use the local
keyless web-search service. A same-origin request-level gate controls whether the provider
receives `web_search`; the search query goes to the local service and returned snippets
can be included in the provider conversation. Browser-direct mode has no full-page reader
(`web_fetch`). A static host without the local search endpoint leaves Web unavailable;
other server-only tools remain unavailable. No prompt can make an unavailable tool work.
Settings → Data Management provides conversation export and selective/full local deletion.
Applicable client document capabilities remain part of the same prompt for every provider.

## Tests

```sh
npm run test:all
```

Provider integration tests use mock HTTPS responses and JSDOM. Cross-provider
memory tests exercise actual keyword indexing/retrieval and fake IndexedDB, not
live provider comprehension or real browser CORS.

## Agent-directed file access

New chat uploads store raw file references only. Sending does not wait for text
extraction, indexing, embeddings, or an intent-classification API call. The first
model request receives the conversation, file metadata and a JSON tool protocol.
The model decides when to call `read_file_chunk`, `search_files`, `store_fact`,
`generate_report`, or answer from observed evidence. The expandable **Agent Log**
shows actual local tool activity. Stop aborts model requests and pending worker work.

Plain UTF-8 files support bounded byte-range reads. PDF/Office/image ranges are
not independently parseable: small files are extracted on demand, with explicit
partial-extraction flags; whole-document formats over 5 MiB return an actionable
error rather than pretending that smaller arbitrary byte slices will work.
This does **not** make a 67 MB PDF range-readable. Export/split such documents first.

Provider fallback replays the same agent turn on another compatible provider;
no provider-switch instruction is inserted into the model's conversation. Exhausted
providers still pause visibly. Loops are bounded (256 tool/model steps, three repeated
identical tool failures); an unlimited retry loop would risk runaway API spending.

See [agentic file tools and limits](docs/browser-rag.md#agentic-file-tools-current-raw-upload-path).
Legacy text-only snapshots retain their old RAG path without an API classifier.
The prior adaptive map/reduce helpers remain for those snapshots but are no longer
run automatically for new uploads. There is no guarantee of zero loss, a 200 MB
browser ceiling, quota-free processing, or a 100%-complete AI report.
