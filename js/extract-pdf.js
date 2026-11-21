/**
 * extract-pdf.js — PDF text extraction (clawpdf / PDFium WASM).
 *
 * Browser-only: loads the vendored browser build of clawpdf (MIT, see
 * tools/clawpdf/) on first use and extracts text in text-first mode with a
 * hard page cap, so 500 MB-class PDFs still extract on low-end devices
 * without rendering pages to images. If the text comes back nearly empty the
 * PDF is treated as scanned and the result carries a fallback hint pointing
 * at the image (OCR) tool — the caller decides whether to follow it.
 *
 * Returns plain text (kind "md" | "txt") plus metadata. Images are never
 * rendered here.
 */

import { assertFileWithinLimits, computeSafeCap, formatBytes } from "./extract-reader.js";

export const DEFAULT_MAX_PAGES = 20;
export const DEFAULT_MAX_CHARS = 120_000;

/**
 * @param {File|Blob} file The PDF to read.
 * @param {{ maxPages?: number, maxChars?: number, maxBytes?: number, maxPagesTotal?: number }} [options]
 * @returns {Promise<{ kind: "md", text: string, title: string, meta: object }>}
 */
export async function extractPdf(file, options = {}) {
  assertFileWithinLimits(file);
  const maxPages = Math.max(1, Math.min(100, Number.isInteger(options.maxPages) ? options.maxPages : DEFAULT_MAX_PAGES));
  const maxChars = Math.max(1000, Number.isInteger(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS);

  const maxBytes = options.maxBytes ?? computeSafeCap({ deviceMemory: options.deviceMemory, hardwareConcurrency: options.hardwareConcurrency });

  // hard cap for the buffer-based clawpdf path — reject before reading
  if (file.size > maxBytes) {
    throw new Error(
      `Extraction rejected: "${String(file.name || "file")}" is ${formatBytes(file.size)} — ` +
        `PDF extraction keeps the whole file in memory and the safe cap for this device is ` +
        `${formatBytes(maxBytes)}. Use a smaller PDF, raise maxBytes deliberately, or use a streaming tool.`
    );
  }

  // load the vendored browser build lazily so a plain text extraction never
  // pays the module-load cost
  let clawpdf;
  try {
    clawpdf = await import("../tools/clawpdf/dist/browser.js");
  } catch (err) {
    throw new Error(
      `Could not load the vendored clawpdf browser build: ${err && err.message ? err.message : String(err)}`
    );
  }

  let result;
  try {
    result = await clawpdf.extractPdf(file, {
      mode: "text", // text-first: never render pages to images
      maxPages,
      maxTextChars: maxChars,
    });
  } catch (err) {
    throw new Error(`Could not extract text from "${String(file.name || "file")}": ${err && err.message ? err.message : String(err)}`);
  }

  const text = String(result && result.text ? result.text : "");
  const pagesProcessed = Array.isArray(result && result.pagesProcessed) ? result.pagesProcessed.length : 0;
  const truncated = Boolean(result && result.truncated && result.truncated.text);

  const meta = {
    tool: "extract-pdf",
    source: "clawpdf",
    bytes: file.size,
    bytesRead: file.size,
    totalBytes: file.size,
    chars: text.trim().length,
    textChars: text.trim().length,
    truncated,
    fallback: null,
    maxPages,
    pagesProcessed,
  };

  // scanned-PDF detection: a handful of text characters means this is almost
  // certainly scanned (or image-based). Surface a fallback hint instead of
  // pretending the extraction worked.
  if (text.trim().length < 10) {
    meta.fallback = {
      tool: "extract-image",
      reason: "almost no text found in the PDF — likely scanned; run OCR on the pages instead",
    };
  }

  return { kind: "md", text, title: String(file.name || "file"), meta };
}

export const PDF_EXTENSIONS = new Set(["pdf"]);
