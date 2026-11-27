# Simple file attachments (RAG rollback, 2026-11-27)

The former RAG, embeddings, intent classifier, map/reduce and file-agent engines
have been removed. This page retains its URL for existing documentation links.

## Current flow

1. Upload a file. The existing local extraction registry reads PDF, DOCX, CSV/text
   and other supported formats. OCR still requires consent. Small image uploads
   retain their normal vision preview path.
2. Send a question. Sending waits only for local extraction to finish, never an
   indexing, model download or classification phase.
3. Each file's raw extracted text is appended to its user message:

   ```text
   [Attached File: name]
   <text>
   ```

4. The normal streaming request answers using this conversation context. Provider
   fallback remains bounded to available compatible providers. There are no file
   tool calls, retrieval workers, evidence batches, progress bars or Agent Logs.

## Limits and persistence

The existing extraction tools retain their device-aware memory/output limits.
If they report truncation, the attachment is rejected rather than knowingly
sending partial text. The app estimates total context size (including history,
file text and output reserve); this is not an exact model-specific tokenizer.
If context is too large, it shows:

> This file is too large for the current model. Please upload a smaller file or switch to a model with a larger context window.

Chat history and extracted text persist in the unchanged IndexedDB state store.
The historical `openchat-rag` database name is intentionally retained to avoid
orphaning existing history. Old retrieval data is not read or migrated and does
not run background jobs. Raw file bytes retain their separate attachment store.
Older raw-only or staged-source messages may need their original files reattached;
there is no attempt to reconstruct their deleted retrieval indices.

## Verification

`npm run test:client` covers a real small PDF through upload, extraction, composer,
raw-text context, mocked OpenRouter → Groq → Gemini fallback, persistence and no
extra completion requests after settling. It also checks exact context-limit
rejection, onboarding, model choice and history reload. `npm run test:all` adds
extraction, document, project and static-route regressions. Live provider/CORS
behavior and real-key answers require a user browser smoke test.
