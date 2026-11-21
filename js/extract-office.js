/**
 * extract-office.js — office / ODF / EPUB / RTF / CSV extraction (officeParser).
 *
 * Browser-only: loads the vendored slim browser build of officeParser
 * (MIT, see tools/officeParser/) on first use. Handles DOCX, XLSX, PPTX, ODT,
 * ODS, ODP, RTF, EPUB and CSV and returns plain text (or Markdown) via the
 * library's AST.
 *
 * Memory: the library needs the whole file in memory (it unzips and parses),
 * so — like every full-buffer tool here — it enforces a hard size cap and
 * rejects gracefully past it. Note that the library has no "first sheet only"
 * or "limit rows" option; XLSX row limits are enforced by the size cap and by
 * the output cap, not by the parser.
 *
 * No OCR: the slim bundle ships with Tesseract stubbed out. OCR is the
 * image tool's job (litert-ocr).
 */

import { assertFileWithinLimits, computeSafeCap, formatBytes } from "./extract-reader.js";

export const DEFAULT_MAX_CHARS = 120_000;

/** Absolute ceiling used only for the explicit caller-facing 50 MB default. */
export const MAX_OFFICE_BYTES = 50 * 1024 * 1024;

/**
 * @param {File|Blob} file
 * @param {{ outputFormat?: "text" | "md", maxChars?: number, maxBytes?: number }} [options]
 * @returns {Promise<{ kind: "txt"|"md", text: string, title: string, meta: object }>}
 */
export async function extractOffice(file, options = {}) {
  assertFileWithinLimits(file);
  const outputFormat = options.outputFormat === "md" ? "md" : "text";
  const textFormat = outputFormat === "md" ? "md" : "text";
  const maxChars = Math.max(1000, Number.isInteger(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS);
  const maxBytes = options.maxBytes ?? computeSafeCap({ deviceMemory: options.deviceMemory, hardwareConcurrency: options.hardwareConcurrency });

  if (file.size > maxBytes) {
    throw new Error(
      `Extraction rejected: "${String(file.name || "file")}" is ${formatBytes(file.size)} — ` +
        `officeParser keeps the whole file in memory and the safe cap for this device is ` +
        `${formatBytes(maxBytes)}. Use a smaller file, raise maxBytes deliberately, or use a streaming-friendly tool.`
    );
  }

  let mod;
  try {
    mod = await import("../tools/officeParser/dist/officeparser.browser.slim.mjs");
  } catch (err) {
    throw new Error(
      `Could not load the vendored officeParser browser bundle: ${err && err.message ? err.message : String(err)}`
    );
  }

  // the slim bundle exports both parseOffice and the OfficeParser class; the
  // standalone helper is the documented entry point. It accepts a File/Blob
  // directly in the browser — no arrayBuffer, no extra copy.
  const parseOffice = mod.parseOffice ?? (mod.OfficeParser && mod.OfficeParser.parseOffice);
  if (typeof parseOffice !== "function") {
    throw new Error("Could not load the vendored officeParser browser bundle: no parseOffice export found");
  }

  let ast;
  try {
    ast = await parseOffice(file);
  } catch (err) {
    throw new Error(
      `Could not parse "${String(file.name || "file")}": ${err && err.message ? err.message : String(err)}`
    );
  }

  let text = "";
  try {
    const result = await ast.to(textFormat);
    text = String(result && result.value !== undefined ? result.value : "");
  } catch (err) {
    throw new Error(
      `Could not render "${String(file.name || "file")}" as ${textFormat === "md" ? "Markdown" : "plain text"}: ${err && err.message ? err.message : String(err)}`
    );
  }

  const truncated = text.length > maxChars;
  if (truncated) text = text.slice(0, maxChars);

  return {
    kind: outputFormat === "md" ? "md" : "txt",
    text,
    title: String(file.name || "file"),
    meta: {
      tool: "extract-office",
      source: "officeParser",
      bytes: file.size,
      bytesRead: file.size,
      totalBytes: file.size,
      chars: text.trim().length,
      textChars: text.trim().length,
      truncated,
      fallback: null,
    },
  };
}

export const OFFICE_EXTENSIONS = new Set([
  "docx", "xlsx", "pptx", "odt", "ods", "odp", "rtf", "epub", "csv", "tsv",
]);
