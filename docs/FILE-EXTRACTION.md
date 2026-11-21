# Browser-local file extraction (file-extraction toolset)

**Scope:** read an attached file in the browser and produce plain text (or
Markdown) — no server round-trip, no account, no network upload. Four
independent tools, one per file type, each a separate open-source tool with
its own JSON schema, plus one memory-safe streaming reader underneath them.

Uploads route through the registry: the app's `extractFile()` in `app.js` is
the single function the attach chip calls, and it routes through `js/extract.js`
(see §"Upload path"). The tools remain independently callable too.

## The tools

| Tool id | Backing library | Formats | Notes |
|---|---|---|---|
| `extract-pdf` | [openclaw/clawpdf](https://github.com/openclaw/clawpdf) (MIT, vendored in `tools/clawpdf/`) | PDF | text-first mode (`mode: "text"`), page-capped, plain text returned. Never renders pages to images. |
| `extract-office` | [harshankur/officeParser](https://github.com/harshankur/officeParser) (MIT, vendored slim bundle in `tools/officeParser/`) | DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB, CSV | single library for all formats; output is plain text (default) or Markdown. No row/sheet limit exists in the library — the device-aware size cap is the guard. |
| `extract-text` | native `File`/`Blob` slice API — no library | TXT, Markdown, JSON, code, XML, HTML, config | streams in bounded chunks (file.slice), decodes in a Web Worker when available, never holds the whole file. |
| `extract-image` | [john-rocky/litert-ocr](https://github.com/john-rocky/litert-ocr) (Apache-2.0, CDN-pinned at runtime) | PNG, JPEG, GIF, WebP, BMP, AVIF | OCR via PP-OCRv6-Small on LiteRT.js. WebGPU is required — probed first, error is explicit. First use downloads ~34 MB of model files and caches them; images never leave the device. |

Each tool's JSON schema lives in `js/extract.js` (`EXTRACT_TOOL_SCHEMAS`). The
schema describes the input (a `File`/`Blob` plus a small option set) and the
output envelope (`{ kind, text, title, meta }`).

## Memory policy (the "jugad")

- **Hard ceiling — 500 MB per file (transport limit).** Enforced by every
  tool before a single byte is read. Over-limit files are rejected with a
  clear error. The soft parse cap — 50 / 100 / 150 MB, device-aware,
  overridable per call — is separate and much smaller; see §"Known
  limitations".
- **Soft cap — 50 / 100 / 150 MB for full-buffer tools** (PDF, office,
  image), device-aware and overridable per call with `maxBytes`. These
  libraries need the whole file in memory, so files past the cap are
  rejected gracefully instead of crashing the tab. See §"Device-aware caps".
  (The 500 MB figure below is the transport ceiling, not the soft parse cap.)
- **Streaming for plain text.** The text tool reads the file in
  `file.slice(start, end)` chunks (default 4 MB) and decodes in a Web Worker
  when the file is larger than 2 MB (main-thread chunked fallback when
  Workers are unavailable). The stream stops as soon as the output cap is
  reached — a 500 MB code log never fills the tab.
- **Output cap — 120,000 characters** (default), matching the app's
  attachment convention, so extracted text cannot flood the chat context.
  All four tools accept `maxChars`.

## How the tools load

Nothing loads at import time. Each adapter dynamic-imports its library on
first use, so boot and extraction stay decoupled:

- `js/extract-pdf.js` → `import("../tools/clawpdf/dist/browser.js")`
  (vendored PDFium WASM, served same-origin).
- `js/extract-office.js` → `import("../tools/officeParser/dist/…slim.mjs")`
  (vendored, self-contained — no remote CDN URLs, no Tesseract).
- `js/extract-image.js` → `import("https://cdn.jsdelivr.net/npm/litert-ocr@0.2.2/+esm")`
  (CDN-pinned, same pattern as `docx.js`/`pdf.js`/`dom-to-pptx`).
- `js/extract-text.js` → no library at all; imports only `js/extract-reader.js`.

## How to call

From your app code (or the debug handle):

```js
// lazy — loaded after boot, like every other tool module
const { extractFile, extractWithTool, tools, getToolSchema } = window.OpenChat.extract;

// route by file type — magic bytes first, extension as fallback:
const result = await extractFile(file, { maxChars: 120000 });
// → { tool: { id, name, source }, kind, text, title, meta, routerNote }

// explicit — the LLM-style call; pick the tool by id:
const pdf = await extractWithTool(file, "extract-pdf", { maxPages: 5 });

// inspect a tool independently — getToolSchema returns the full OpenRouter wrapper:
const wrapper = getToolSchema("extract-image");
// → { type: "function", function: { name: "extract_image", description, parameters } }
// the inner registry shape (id/name/description/source/runtime/input/output)
// remains available through tools[] and EXTRACT_TOOL_SCHEMAS.

// OCR needs consent first — window.OpenChat.extract.extractImage is wrapped by
// the app layer with a consent prompt and progress toasts; images never leave
// the device, but the model files come from the CDN.
```

The per-tool functions (`extractPdf`, `extractOffice`, `extractText`,
`extractImage`) are exported from `js/extract.js` and from their own modules.

## Fallbacks worth knowing about

- **PDF with almost no text** (scanned or image-only): the `extract-pdf`
  result carries `meta.fallback = { tool: "extract-image", reason: ... }`.
  The caller (the model, or an integration) decides whether to run OCR.
- **Image OCR with no WebGPU**: the image tool throws a clear, explicit error
  before loading anything — it never falls back silently. The planner's
  fallback path (tesseract.js on CPU, or skip OCR and return image metadata)
  is documented as future work in `docs/FILE-EXTRACTION.md` — see §"Known
  limitations".
- **Unknown extension**: routers route small unknown files (≤ 5 MB) to the
  text tool; larger files are rejected with an actionable error.

## Known limitations

- OfficeParser has no row/sheet cap — the device-aware size cap
  (50 / 100 / 150 MB, overridable per call) is the only guard for
  XLSX-class files. Very large spreadsheets must be split outside the app.
- officeParser's slim bundle has no Tesseract OCR engine (deliberately —
  OCR is the image tool's job).
- litert-ocr downloads ~34 MB of model files plus the JS runtime on first use
  (jsDelivr / Hugging Face) and caches them in the browser; offline-first use
  requires one online visit. The first-run-fetch path is documented above;
  an offline bundle is future work.
- OCR speed on low-end devices is not benchmarked here; WebGPU with
  single-threaded device is the expected baseline.
- Framework-free worker decode is standard Web Worker semantics; a CSP that
  forbids workers falls back to main-thread chunked decode (slower, still
  memory-bounded).

## Upload path (what the button does today)

The attach chip calls one function — `extractFile(file)` in `app.js` — and it
routes through the registry. Images up to 2.5 MB still go to vision as data
URLs; every other file goes through the registry, which picks the adapter by
magic bytes (extension as fallback). The device-aware cap (50 / 100 / 150 MB,
see §"Device-aware caps") is the only size gate — there is no app-side 25 MB
cut-off; a file over the cap is rejected with the registry's clean error
message, surfaced in the chip (with the full message on the tooltip). A
scanned PDF comes back from the router carrying `meta.fallback` pointing at
`extract-image` — the app layer follows that hint with consent-gated OCR, and
if the user declines, the chip says so ("OCR declined") and the file is sent
with no text (the filename still reaches the model through the attachment
note). The model header continues to be `[Attached file: name]\n<text>` —
adding meta to the header is deliberately deferred.

One safety property worth stating explicitly: OCR is **never silent** in this
path. Any file the registry would route to `extract-image` — by magic bytes,
regardless of its name or MIME type — goes through the consent prompt first.
A declined consent returns an honest empty envelope whose `meta.fallback` is
`"declined"`; the chip says so and the text is not sent.

## What this is not

- Not a full chat-side LLM tool: the four tools are exposed as a registry with
  JSON schemas, callable from app code and the debug handle. System-prompt
  awareness (mentioning the extraction tools in the system prompt, adding
  their blocks to chat messages) is still deferred — the trigger for it is
  prompt-surface changes, which are high-risk the night before a device test.
  Wiring them into the chat pipeline (fences, cards, statuses) is future
  work — see §"Known limitations" — and would deliberately reuse the existing
  doc/pdf/pptx tool pattern without disturbing it.

## Device-aware caps (not a fixed 50 MB)

The 500 MB figure is the **transport ceiling** — the absolute limit for one
attached file, enforced before any byte is read. It is not the soft parse cap.
The soft cap for full-buffer tools (PDF, office, image) is device-aware:

| Device class | Device memory / cores | Cap |
|---|---|---|
| Low end | < 4 GB or < 4 cores | 50 MB |
| Mid | 4–8 GB or 4–8 cores | 100 MB |
| Strong | ≥ 8 GB and ≥ 8 cores | 150 MB |

The cap is computed from `navigator.deviceMemory` and `navigator.hardwareConcurrency`
(when present), and is overridable per call with `maxBytes` — an explicit
`maxBytes` always wins. The computed cap is the default, not a hard refusal:
a file rejected by the cap can be retried with an explicit `maxBytes` if the
caller is confident the device can hold it. The text tool has no size-based
soft cap at all (it streams and never buffers the whole file).

## Magic-byte routing

Route decisions come from the file's bytes, not its name. `routeForFile()`
sniffs first; if the sniff is inconclusive it falls back to the extension.

| Magic bytes | Tool | Notes |
|---|---|---|
| `%PDF` | `extract-pdf` | plain signature |
| `\x89PNG` | `extract-image` | PNG |
| `\xFF\xD8\xFF` | `extract-image` | JPEG |
| `GIF8` (87a / 89a) | `extract-image` | GIF |
| `RIFF…WEBP` | `extract-image` | WebP |
| `PK\x03\x04` (ZIP) | `extract-office` | Confirm office payload by tail central-directory entry names (`word/`, `xl/`, `ppt/`, `mimetype`, `META-INF/manifest.xml`, `content.xml`). Falls back to office on ZIP magic alone — the office tool will reject unrelated archives with a clear error. |
| `{\\rtf` | `extract-office` | RTF |
| *inconclusive* | `extract-text` | Text-ish content routes to text; a truly binary file with no signature and an unknown extension throws an actionable error |

## OCR consent and progress (extract-image)

The image tool is **not offline-first**. On first use, the browser downloads
~34 MB of model files (plus the JS runtime) from jsDelivr / Hugging Face. Nothing
in this app bundles those files today — they are fetched at first use and cached
by the browser. The app layer (see `app.js`) wraps the first call with:

1. A **consent prompt** — `window.confirm()` stating the ~34 MB download and
   that images never leave the device. The answer is remembered in
   `sessionStorage` for the current session only.
2. **Progress events** — `onProgress` fires with honest phase events
   (`consent` → `probe` → `load` → `model` → `ocr` → `done`) and phase-level
   messages. Byte-level progress is **not** reported: it is the library's
   internal state, and claiming a percent would be dishonest. Toasts surface
   these in the app.
3. **A clear failure mode** — if the CDN is unreachable the tool throws a
   message naming the failure ("Could not load the litert-ocr OCR engine from
   the CDN…"); the app toasts the same message so the failure is not silent.

This is the first-run-fetch path. The alternative — bundling the ~34 MB of
model files into the app so it works fully offline — is documented as a future
optional offline bundle. Until that lands, first use requires a network
connection.

## Uniform result envelope

Every adapter returns the same shape:

```js
{
  kind: "md" | "txt",               // see each tool's schema
  text: "…",                         // capped at maxChars
  title: "<filename>",
  meta: {
    tool: "extract-pdf" | "extract-office" | "extract-text" | "extract-image",
    bytes: <file size>,              // total bytes read
    chars: <trimmed text length>,
    truncated: <bool — output exceeded maxChars>,
    fallback: <object | null>,       // PDF: { tool, reason } hint for scanned PDFs
    // (tool-specific extras alongside)
  }
}
```

`extractWithTool()` wraps this in the same registry envelope and adds
`tool: { id, name, source }` and the `routerNote` from the route decision.
`getToolSchema(id)` returns the full OpenRouter wrapper
(`{ type: "function", function: { name, description, parameters } }`), while
`EXTRACT_TOOL_SCHEMAS` keeps the inner registry shape (`id`, `name`,
`description`, `source`, `runtime`, `input`, `output`).

## Sequential execution

Extractions are strictly sequential — `extractFile` / `extractWithTool` go
through a module-level queue, so attaching 20 files in one message runs 20
parses one at a time, never 20 at once. This is what keeps low-end devices
from being asked to hold 20 × 150 MB of files in memory at once.

## License table

See the root `THIRD-PARTY-NOTICES.md` for the full registry with source URLs.
Short form:

| Library | License | Vendored? |
|---|---|---|
| clawpdf | MIT | Yes — `tools/clawpdf/` (incl. PDFium 7902, BSD-3-Clause + Apache-2.0 — see `tools/clawpdf/PDFIUM-LICENSE`) |
| officeParser | MIT | Yes — `tools/officeParser/` |
| litert-ocr | Apache-2.0 | No — provenance only (`tools/litert-ocr/`); fetched at first use |
| LiteRT.js (`@litertjs/core`) | Apache-2.0 | No — CDN-pinned at first use |
| PP-OCRv6-Small-LiteRT (model) | Apache-2.0 | No — Hugging Face, fetched on first OCR use |
