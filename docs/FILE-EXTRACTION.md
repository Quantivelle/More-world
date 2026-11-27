# Browser-local file extraction

**Scope:** internal browser-side parsers used by project-file intake, selected older
text/RAG paths, and on-demand non-text reads by the chat file agent. This registry is not
itself a provider-native tool API. The actual chat attachment/file-agent protocol and
per-turn availability are documented in [`TOOL-INSTRUCTIONS.md`](./TOOL-INSTRUCTIONS.md).

## The extraction registry

`js/extract.js` exposes four schema-described adapters. App code calls them locally by
file type; the provider does not receive these IDs as callable function definitions.

| Adapter | Formats / behavior | Important constraints |
| --- | --- | --- |
| `extract-pdf` | Text-first PDF parsing with PDFium/WASM; does not render pages to images | Page and output limits apply. Scanned/image-only PDFs may return an OCR fallback hint. |
| `extract-office` | DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB, CSV to text/Markdown | Whole-file parsing; device-aware byte cap applies. OCR is not included. |
| `extract-text` | Text, code, CSV, config and similar via bounded `Blob.slice()` reads | Streams chunks; output is capped, default 120,000 characters. |
| `extract-image` | OCR of PNG, JPEG, GIF, WebP, BMP, AVIF with litert-ocr | Requires WebGPU and a consent-gated first-use model download of about 34 MB. OCR returns text, not visual interpretation. |

The adapter schemas and dispatch functions are in `js/extract.js`. `extractAny(file)`
chooses an adapter using magic bytes first and extension fallback. Every registry adapter
is subject to a 500 MB hard extraction ceiling. Full-buffer adapters default to
device-aware 50/100/150 MB caps; callers may override `maxBytes`. Plain-text extraction
streams instead of buffering the whole file and has a default 120,000-character output
cap. The limits are path-specific: they are not a universal chat-upload limit.

## Where extraction happens

### New chat attachments

The ordinary chat attach flow stores raw `File`/`Blob` references locally and does not
pre-read, classify, index, or OCR them. The first file-agent request receives a manifest
(name, type, size, ID), not file contents. The agent can request bounded byte reads or
search. For non-text formats, the file agent permits whole-document extraction only for
files at or below 5 MiB, then uses the local extraction wrapper. The local wrapper asks
for consent before OCR on an image or scanned PDF, and reports parser errors/limits.

Raw attachment bytes remain in browser storage; the selected file excerpts, extracted
text/facts, filenames, and chat prompt are sent directly to the configured model provider
when needed. Do not describe the full conversation or retrieved text as private from that
provider. See `js/file-agent.js` and `js/system-prompt-contracts.js` for the prompt and
action contract.

Images sent as `m.images` are a separate path: those images may be included as provider
image input, if the selected provider/model accepts it. They are not evidence that OCR was
run. OCR of an image file attachment is a local text-extraction path and requires consent.

### Project files and older extraction/RAG paths

Project-file intake calls the app's `extractFile(file)` wrapper, which routes through this
registry. Extracted text is stored in the browser and can later be included in a project
prompt. Older text-only/RAG chat snapshots can run the RAG retrieval and synthesis path,
which adds selected evidence excerpts to the provider prompt. These excerpts can be
filtered, capped, partial, or empty; check the status/metadata and never claim a complete
reading unless the path establishes full coverage.

## OCR and scanned PDFs

The app wrapper checks the first-use consent before downloading the OCR model files
(about 34 MB) from the pinned CDN. Consent is remembered for the browser session. OCR
requires WebGPU; the adapter fails explicitly when WebGPU or the network/model is
unavailable and has no silent CPU fallback. The OCR process reads images locally; however,
OCR text may then be sent to the model provider as part of a chat or project prompt.

A text-poor/scanned PDF can return `meta.fallback` pointing to `extract-image`. The app
wrapper follows this hint only after consent. If the user declines, the file is not OCR'd
and the result contains no extracted text; the assistant must not guess the contents.

## Debug/API surface

After the lazy module load, `window.OpenChat.extract` exposes the adapter schemas and
selected helper functions for local inspection. The app's internal `extractFile()` wrapper
is the consent-aware path used by project intake and file-agent extraction. Do not call
raw registry OCR helpers directly unless the caller has independently implemented the
consent and error handling.

```js
// Inspect registered formats/schemas in a running app.
window.OpenChat.extract.tools;
window.OpenChat.extract.getToolSchema("extract-pdf");

// The app wrapper is exposed separately for its consent-aware routed path.
window.OpenChat.extractFile(file);
```

The debug registry functions are developer surfaces, not chat tools. The model's file
agent must use the bounded JSON actions (`read_file_chunk`, `search_files`, `store_fact`,
`generate_report`, `answer`), not call `extract-pdf` or other registry IDs directly.

## Limits to communicate honestly

- Registry hard ceiling: 500 MB per extracted file. The chat file agent separately permits
  non-text whole-document extraction only at or below 5 MiB; plain text can use bounded
  source-byte reads.
- Default full-buffer cap: device-aware 50 MB on low/unknown devices, 100 MB on mid-tier,
  150 MB on strong devices; caller-specific `maxBytes` overrides may apply. The text
  adapter streams and is governed by chunk/output limits rather than this whole-buffer cap.
- Default extraction output cap: 120,000 characters. PDF page limits and parser behavior
  can also make an extraction partial.
- OCR: first-use consent, about 34 MB network download, WebGPU required; no silent fallback.
- A local parser result is not a claim that the model has seen the entire source. The model
  receives only the extracted or retrieved text added to its request.

See `docs/browser-rag.md` for retrieval/indexing behavior and `docs/TOOL-INSTRUCTIONS.md`
for active tool protocols.
