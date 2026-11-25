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

The browser path does not provide server-only web search or tools. No prompt can
make an unavailable tool work. Applicable client document capabilities remain
part of the same prompt for every provider.

## Tests

```sh
npm run test:all
```

Provider integration tests use mock HTTPS responses and JSDOM. Cross-provider
memory tests exercise actual keyword indexing/retrieval and fake IndexedDB, not
live provider comprehension or real browser CORS.

## Large staged uploads

New UTF-8 text uploads are staged to IndexedDB in bounded slices, then FULL
requests use disk-backed adaptive map/reduce with provider rotation every ten
map/reduce calls. Non-text extraction remains parser-dependent; truncated
extraction blocks full-report generation. See [capacity limits and pipeline
behavior](docs/browser-rag.md#disk-backed-adaptive-synthesis-staged-chat-uploads).
This is not a guarantee of 200 MB browser usage, quota-free processing, or a
100%-complete AI report. Keep original files and check provider spending limits.
