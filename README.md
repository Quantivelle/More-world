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
[simple file attachments](docs/browser-rag.md).

Enter your OpenRouter, Groq and Gemini keys in the app; server API keys are not
required for this browser path. Keys remain in browser localStorage, which is
**not encrypted**. Requests go directly to providers and are subject to their
CORS policies, pricing and quotas.

## Context and persistence

The app assembles one provider-independent system prompt per turn, including
applicable document instructions, persona/memory, project context and raw
file text. All fallback attempts receive the same message snapshot and
conversation history. Failed/empty assistant placeholders are omitted;
regeneration intentionally includes only the history up to the regenerated turn.

Existing `openchat-rag` IndexedDB v2 remains the database for chat/settings
snapshots so existing history is not orphaned. Its historical name is retained;
retrieval, chunk and embedding stores are no longer used by chat. Raw attachment
bytes remain in their separate database. Files are scoped to the current conversation
or project. Browser profiles/origins remain separate and data may be evicted.
Export important chats before clearing site data or changing deployment origins.

The browser path does not provide server-only web search or tools. No prompt can
make an unavailable tool work. Applicable client document capabilities remain
part of the same prompt for every provider.

## Tests

```sh
npm run test:all
```

Provider integration tests use mock HTTPS responses, JSDOM and fake IndexedDB.
They exercise real PDF extraction, raw attachment context, history persistence,
context-limit rejection and provider fallback, not live provider comprehension or CORS.

## Simple file attachments

Upload a file to extract its text with the existing PDF, Office, CSV/text or OCR
adapters. The next message includes the raw text as `[Attached File: name]` followed
by a newline and the text. No indexing, embeddings, classification, map/reduce,
file tools or agent loop runs. Images within the existing preview limit retain
normal vision support. OCR remains consent-gated.

The complete conversation and file text must fit the selected model's context.
A conservative token estimate plus an output reserve checks the context before
sending; it is not a model-specific tokenizer. Oversized context shows:

> This file is too large for the current model. Please upload a smaller file or switch to a model with a larger context window.

The extraction tools retain their existing device and output limits. Extraction
that reports truncation is rejected rather than silently sending partial text.
See [attachment behavior and limits](docs/browser-rag.md).
