# OpenChat

Browser-owned multi-provider chat with local document extraction.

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
[local document extraction](docs/FILE-EXTRACTION.md).

Enter your OpenRouter, Groq and Gemini keys in the app; server API keys are not
required for this browser path. Keys remain in browser localStorage, which is
**not encrypted**. Requests go directly to providers and are subject to their
CORS policies, pricing and quotas.

## Chat and attachments

Attach a PDF, Office document, text or CSV file and send a question. OpenChat extracts text locally and includes it in the user message as `[Attached File: name]` followed by the extracted text. The text and conversation are sent to the selected model provider. No file-agent, retrieval, embedding, map/reduce or intent-classification pipeline is used.

Extraction has device and format safety limits: text is capped at 120,000 characters and PDF extraction defaults to 20 pages. Files that hit these limits or cannot be read are rejected rather than silently sent as complete. The model-context preflight uses a conservative UTF-8 byte estimate, not the provider's exact tokenizer; it may reject a file that would fit. PDFs at the page limit are conservatively rejected because the extractor does not expose total page count. Image input depends on the provider's vision support. OCR for scanned PDFs requires consent and a compatible device.

Manual and automatic model selection and compatible provider fallback remain. Provider keys are stored unencrypted in browser localStorage; requests and included text go to the selected external provider, which controls its own retention, pricing and CORS behavior. Web search is an explicit opt-in in the composer or Settings. When on, the first 500 characters of each message are sent to a search provider; returned snippets and links are sent to the AI provider and sources are shown under the reply. The local OpenChat server provides general web search. On static hosts such as GitHub Pages, a separate opt-in enables browser-direct search of English Wikipedia and Wikinews only—not the full web or a complete source of current news. Wikimedia receives the query. Search may fail if external services are blocked or unavailable. Turn it off for messages you do not want searched. Automatic memory learning and automatic AI chat titles are paused; existing memory and chats are retained, and manual memory generation remains available. The basic prompt no longer advertises document-generation or other structured tool contracts.

Chat history remains in the existing `openchat-rag` IndexedDB database; old retrieval records are not deleted automatically. Some older attachments can be recovered from saved file bytes or staged text; unavailable or incomplete originals must be reattached. Browser data may be evicted: export important chats. See [file extraction](docs/FILE-EXTRACTION.md) and [provider setup](docs/client-providers.md).

## Tests

```sh
npm run test:all
```

Provider tests use mocks; live provider credentials and CORS are not verified by them. Optional Chromium tests require `playwright-core` and the `OPENCHAT_LAYOUT_URL` and `OPENCHAT_CHROMIUM_PATH` environment variables.
