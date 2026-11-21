/**
 * extract.js — the browser-local file-extraction registry and dispatcher.
 *
 * Each file type is handled by a separate, open-source tool with its own JSON
 * schema, so the LLM (or a caller) can invoke each independently:
 *
 *   extract-pdf    — clawpdf (PDFium WASM): PDF text extraction, text-first
 *   extract-office — officeParser: DOCX/XLSX/PPTX/ODT/ODS/ODP/RTF/EPUB/CSV
 *   extract-text   — no library: native file.slice() chunked decode
 *   extract-image  — litert-ocr: OCR (WebGPU-gated)
 *
 * The registry re-exports the per-tool functions and the schemas. Callers can
 * route explicitly via `extractFileWithTool(file, toolId, opts)` (recommended
 * for the LLM — pick by file type) or use the router `extractAny(file, opts)`,
 * which sniffs the bytes first and falls back to the extension.
 *
 * Memory policy (planner's "jugad"): plain-text files stream in bounded chunks
 * and never hold the whole file; buffer-based tools enforce a device-aware
 * soft cap (50 / 100 / 150 MB by device class — overridable per call with
 * maxBytes); every tool is bounded by a 500 MB absolute ceiling. Extractions
 * are strictly sequential — 20 files attached in one message never mean 20
 * concurrent parses.
 *
 * Nothing in this file loads a library or touches the network at import time —
 * each tool is loaded lazily on first use.
 */

import { extractPdf, PDF_EXTENSIONS } from "./extract-pdf.js";
import { extractOffice, OFFICE_EXTENSIONS } from "./extract-office.js";
import { extractText, TEXT_EXTENSIONS } from "./extract-text.js";
import { extractImage, IMAGE_EXTENSIONS } from "./extract-image.js";
import { sniffFile } from "./extract-sniff.js";
import { runExclusive } from "./extract-queue.js";

export { extractPdf, extractOffice, extractText, extractImage };
export { runExclusive };

export const MAX_FILE_BYTES = 500 * 1024 * 1024;

/** The four extraction tools, as independent, schema-described units. */
export const EXTRACT_TOOL_SCHEMAS = [
  {
    id: "extract-pdf",
    name: "Extract text from a PDF",
    description:
      "Reads a PDF's text layer in the browser with clawpdf (PDFium WebAssembly; " +
      "zero runtime dependencies; text-first mode with a page cap). Never renders pages " +
      "to images. Returns Markdown-flavored plain text. If the PDF has almost no text " +
      "layer (scanned or image-only), meta.fallback points at the image tool — follow it.",
    source: "openclaw/clawpdf",
    runtime: "browser",
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "object", description: "a File/Blob in a browser" },
        maxPages: { type: "integer", default: 20, minimum: 1, maximum: 100 },
        maxChars: { type: "integer", default: 120000, minimum: 1000, maximum: 500000 },
        maxBytes: { type: "integer", description: "override the device-aware size cap (bytes)" },
      },
    },
    output: {
      type: "object",
      required: ["kind", "text", "title", "meta"],
      properties: {
        kind: { type: "string", enum: ["md", "txt"] },
        text: { type: "string" },
        title: { type: "string" },
        meta: { type: "object" },
      },
    },
  },
  {
    id: "extract-office",
    name: "Extract text from office and document files",
    description:
      "Parses DOCX, XLSX, PPTX, ODT, ODS, ODP, RTF, EPUB and CSV into a rich AST " +
      "(officeParser, MIT) and renders it as plain text (default) or Markdown. Browser-only, " +
      "self-contained; Tesseract/OCR is deliberately not bundled here. Files past the " +
      "device-aware cap are rejected gracefully — the library has no row/sheet limit, so the " +
      "size cap is the guard.",
    source: "harshankur/officeParser",
    runtime: "browser",
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "object", description: "a File/Blob in a browser" },
        outputFormat: { type: "string", enum: ["text", "md"], default: "text" },
        maxChars: { type: "integer", default: 120000, minimum: 1000, maximum: 500000 },
        maxBytes: { type: "integer", description: "override the device-aware size cap (bytes)" },
      },
    },
    output: {
      type: "object",
      required: ["kind", "text", "title", "meta"],
      properties: {
        kind: { type: "string", enum: ["txt", "md"] },
        text: { type: "string" },
        title: { type: "string" },
        meta: { type: "object" },
      },
    },
  },
  {
    id: "extract-text",
    name: "Extract text from a plain-text or code file",
    description:
      "Reads TXT, Markdown, JSON, HTML, code files and anything else genuinely text — " +
      "no library at all. Streams the file in bounded chunks (via file.slice) and decodes " +
      "in a Web Worker when available, so low-end devices never hold the whole file. " +
      "Output is capped at maxChars; once the cap is reached the stream is cancelled, " +
      "so a 500 MB log cannot dump into memory or into the chat.",
    source: "native",
    runtime: "browser",
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "object", description: "a File/Blob in a browser" },
        maxChars: { type: "integer", default: 120000, minimum: 1000, maximum: 500000 },
        chunkSize: { type: "integer", default: 4194304, minimum: 1048576, maximum: 16777216 },
      },
    },
    output: {
      type: "object",
      required: ["kind", "text", "title", "meta"],
      properties: {
        kind: { type: "string", enum: ["txt"] },
        text: { type: "string" },
        title: { type: "string" },
        meta: { type: "object" },
      },
    },
  },
  {
    id: "extract-image",
    name: "Extract text from an image (OCR)",
    description:
      "Reads text in PNG/JPEG/GIF/WebP/BMP/AVIF images in the browser with litert-ocr " +
      "(PP-OCRv6-Small on LiteRT.js, Apache-2.0). WebGPU is required — the device is " +
      "probed first and the error is explicit when it is missing. First use downloads " +
      "~34 MB of model files and caches them; images never leave the device. OCR is a " +
      "separate concern and never doubles as a document parser here. The caller must " +
      "gate the first download with its own consent before invoking this tool.",
    source: "john-rocky/litert-ocr",
    runtime: "browser",
    input: {
      type: "object",
      required: ["file"],
      properties: {
        file: { type: "object", description: "a File/Blob in a browser" },
        maxChars: { type: "integer", default: 120000, minimum: 1000, maximum: 500000 },
        maxBytes: { type: "integer", description: "override the 100 MB image-size cap (bytes)" },
      },
    },
    output: {
      type: "object",
      required: ["kind", "text", "title", "meta"],
      properties: {
        kind: { type: "string", enum: ["txt"] },
        text: { type: "string" },
        title: { type: "string" },
        meta: { type: "object" },
      },
    },
  },
];

/** Look up a tool by id. Throws a clear error for an unknown id. */
function innerTool(toolId) {
  const tool = EXTRACT_TOOL_SCHEMAS.find((t) => t.id === toolId);
  if (!tool) {
    throw new Error(
      `Unknown extraction tool "${String(toolId)}". Available: ${EXTRACT_TOOL_SCHEMAS.map((t) => t.id).join(", ")}.`
    );
  }
  return tool;
}

/**
 * Return the full OpenRouter function-tool wrapper for a tool.
 *
 * Shape: { type: "function", function: { name, description, parameters } }.
 * The inner registry shape (id/name/description/source/runtime/input/output)
 * remains available through EXTRACT_TOOL_SCHEMAS.
 */
export function getToolSchema(toolId) {
  const tool = innerTool(toolId);
  return {
    type: "function",
    function: {
      name: tool.id.replace(/-/g, "_"),
      description: tool.description,
      parameters: tool.input,
    },
  };
}

/**
 * The same id → inner shape, kept for internal dispatch.
 */
export function getInnerTool(toolId) {
  return innerTool(toolId);
}

const TOOL_RUNNERS = {
  "extract-pdf": extractPdf,
  "extract-office": extractOffice,
  "extract-text": extractText,
  "extract-image": extractImage,
};

/**
 * Pure routing decision for a file — the call path is:
 *   magic bytes first, extension as fallback when inconclusive.
 * Exported so the routing table is testable without loading a heavy tool.
 *
 * @returns {Promise<{ toolId: string, note: string }>}
 */
export async function routeForFile(file) {
  const sniff = file && typeof file === "object" && typeof file.slice === "function"
    ? await sniffFile(file)
    : { tool: null, note: "not-a-file" };
  if (sniff.tool) {
    return { toolId: sniff.tool, note: `sniff:${sniff.note}` };
  }
  // inconclusive sniff — extension fallback
  const ext = extensionOf(file);
  if (PDF_EXTENSIONS.has(ext)) return { toolId: "extract-pdf", note: "extension:pdf" };
  if (OFFICE_EXTENSIONS.has(ext)) return { toolId: "extract-office", note: "extension:office" };
  if (IMAGE_EXTENSIONS.has(ext)) return { toolId: "extract-image", note: "extension:image" };
  if (TEXT_EXTENSIONS.has(ext)) return { toolId: "extract-text", note: "extension:text" };
  // Unknown extension — if it looks like text (small enough) route to text
  const size = file && typeof file.size === "number" ? file.size : 0;
  if (size <= 5 * 1024 * 1024) {
    return { toolId: "extract-text", note: "unknown-extension-fallback-to-text" };
  }
  throw new Error(
    `Unsupported file type ".${ext || "?"}" (${String(file && (file.type || file.name) || "unknown")}) — ` +
      `this file is larger than the 5 MB text fallback and has no specialized tool. ` +
      `Pass the tool id explicitly (extract-pdf, extract-office, extract-text, extract-image).`
  );
}

/**
 * Invoke a specific tool explicitly. Runs strictly sequentially — 20 files
 * attached in one message never mean 20 concurrent parses.
 *
 * @param {File|Blob} file
 * @param {string} toolId One of the EXTRACT_TOOL_SCHEMAS ids.
 * @param {object} [opts]
 * @returns {Promise<{ tool: object, kind: string, text: string, title: string, meta: object }>}
 */
export async function extractFileWithTool(file, toolId, opts = {}) {
  const schema = innerTool(toolId);
  const run = TOOL_RUNNERS[schema.id];
  if (typeof run !== "function") {
    throw new Error(`Tool "${schema.id}" has no runner.`);
  }
  return runExclusive(async () => {
    const result = await run(file, opts);
    const meta = result.meta || {};
    return {
      tool: { id: schema.id, name: schema.name, source: schema.source },
      kind: result.kind,
      text: result.text,
      title: result.title,
      meta: {
        ...meta,
        tool: schema.id,
        // Uniform result envelope — every adapter returns this shape:
        //   { tool, bytes, chars, truncated, fallback }.
        bytes: typeof meta.bytes === "number" ? meta.bytes : Number(file && file.size) || 0,
        chars: typeof meta.chars === "number" ? meta.chars : String(result.text || "").trim().length,
        truncated: Boolean(meta.truncated),
        fallback: meta.fallback ?? null,
      },
    };
  });
}

/**
 * Route by magic bytes (then extension) and extract with the matching tool.
 *
 * @param {File|Blob} file
 * @param {object} [opts]
 * @returns {Promise<{ tool: object, kind: string, text: string, title: string, meta: object, routerNote: string }>}
 */
export async function extractAny(file, opts = {}) {
  const { toolId, note } = await routeForFile(file);
  const result = await extractFileWithTool(file, toolId, opts);
  return { ...result, routerNote: note };
}

function extensionOf(file) {
  const name = String(file && file.name || "");
  const ext = (name.match(/\.([a-z0-9]+)$/) || [])[1];
  return (ext || "").toLowerCase();
}

/**
 * Throw unless `file` is within the 500 MB hard limit.
 * Kept as a thin export for callers that check size without mutating the file.
 */
export function assertFileWithinLimits(file) {
  const size = file && typeof file.size === "number" ? file.size : 0;
  if (size > MAX_FILE_BYTES) {
    throw new Error(
      `Extraction rejected: "${String(file && file.name || "file")}" is over the 500 MB hard limit.`
    );
  }
  return file;
}
