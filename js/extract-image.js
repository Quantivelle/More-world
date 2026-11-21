/**
 * extract-image.js — image text extraction via litert-ocr (OCR).
 *
 * Browser-only. litert-ocr runs PP-OCRv6-Small on LiteRT.js in a worker, on
 * WebGPU — the rare extractor here that refuses to run where it cannot: that
 * is deliberate (a silent CPU-only OCR would hide slow, heavy work) and the
 * error message says so. The first use downloads ~34 MB of model files and
 * caches them; the image never leaves the device.
 *
 * First-run consent and progress: the wrapper does not ask for consent itself
 * (the app layer wires that — see docs/FILE-EXTRACTION.md); it reports honest
 * progress through `options.onProgress` and never pretends to know the byte
 * count of the model download, which is the library's internals.
 *
 * The wrapper loads the pinned published build from jsDelivr via a dynamic
 * import, exactly like every other CDN-pinned module in this app. A Tesseract
 * fallback is intentionally not built in — see docs/FILE-EXTRACTION.md.
 */

import { assertFileWithinLimits, formatBytes } from "./extract-reader.js";

export const DEFAULT_MAX_CHARS = 120_000;

/** Absolute ceiling for images in this tool (the device-aware cap may be
   larger; this is the absolute maximum this adapter accepts). */
export const MAX_IMAGE_BYTES = 100 * 1024 * 1024;

/** CDN + pin, matching the app's existing CDN-import pattern. */
const OCR_CDN_URL = "https://cdn.jsdelivr.net/npm/litert-ocr@0.2.2/+esm";

/** Default progress sink — the app passes a real one; tests get silence. */
function noProgress() {}

/**
 * Feature probe: WebGPU is required. Returns { supported, reason?, gpu? }.
 */
export async function detectWebGpu() {
  if (typeof navigator === "undefined" || !navigator.gpu) {
    return { supported: false, reason: "This browser exposes no navigator.gpu (WebGPU), which litert-ocr requires." };
  }
  try {
    const adapter = await navigator.gpu.requestAdapter();
    if (!adapter) {
      return { supported: false, reason: "navigator.gpu.requestAdapter() returned no adapter — WebGPU is unavailable on this device." };
    }
    return { supported: true, gpu: navigator.gpu, adapter };
  } catch (err) {
    return {
      supported: false,
      reason: `WebGPU request failed: ${err && err.message ? err.message : String(err)}`,
    };
  }
}

/**
 * Read the text in an image.
 *
 * @param {File|Blob} file The image file.
 * @param {{ maxChars?: number, maxBytes?: number, onConsentRequired?: () => Promise<boolean>,
 *   onProgress?: (event: object) => void, onError?: (message: string) => void }} [options]
 * @returns {Promise<{ kind: "txt", text: string, title: string, meta: object }>}
 */
export async function extractImage(file, options = {}) {
  assertFileWithinLimits(file);
  const maxChars = Math.max(1000, Number.isInteger(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS);
  const maxBytes = options.maxBytes ?? MAX_IMAGE_BYTES;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : noProgress;

  if (file.size > maxBytes) {
    throw new Error(
      `Extraction rejected: "${String(file.name || "file")}" is ${formatBytes(file.size)} — ` +
        `image OCR is capped at ${formatBytes(maxBytes)} per image. Use a smaller image or crop it first.`
    );
  }

  // First-run consent. The wrapper reports phase progress honestly but does
  // not download the model without the caller's explicit consent.
  if (typeof options.onConsentRequired === "function") {
    onProgress({ phase: "consent", percent: 0, message: "Requesting consent to download the OCR engine…" });
    const allowed = await options.onConsentRequired();
    if (!allowed) {
      throw new Error(
        "OCR was not allowed: the image tool downloads ~34 MB of model files on first use from a CDN. " +
          "The image never leaves the device, but the download needs the app's network access. Cancelled by the caller."
      );
    }
  }

  onProgress({ phase: "probe", percent: 5, message: "Probing WebGPU support…" });
  // the planner's hard gate: WebGPU first, never a silent fallback
  const gpu = await detectWebGpu();
  if (!gpu.supported) {
    throw new Error(
      `Image OCR is unavailable on this device: ${gpu.reason} OCR is skipped rather than running silently ` +
        `slow or heavy. Try a browser with WebGPU (Chrome/Edge 113+, latest Safari, or Firefox with ` +
        `webgpu.disabled = false), or attach a smaller/less dense image.`
    );
  }

  onProgress({ phase: "load", percent: 10, message: "Loading the OCR engine from the CDN…" });
  let mod;
  try {
    mod = await import(OCR_CDN_URL);
  } catch (err) {
    throw new Error(
      `Could not load the litert-ocr OCR engine from the CDN: ${err && err.message ? err.message : String(err)}`
    );
  }
  if (!mod || typeof mod.createWorker !== "function") {
    throw new Error("Could not load the litert-ocr OCR engine: the CDN module did not export createWorker");
  }

  onProgress({ phase: "model", percent: 20, message: "Preparing the OCR model (~34 MB on first use)…" });
  let worker;
  try {
    worker = await mod.createWorker("eng");
  } catch (err) {
    throw new Error(
      `Could not start the OCR worker: ${err && err.message ? err.message : String(err)}. ` +
        `First use downloads ~34 MB of model files and needs a network connection; ` +
        `the image never leaves the device.`
    );
  }

  onProgress({ phase: "ocr", percent: 60, message: "Reading the image…" });
  try {
    const { data } = await worker.recognize(file);
    onProgress({ phase: "done", percent: 100, message: "OCR complete" });
    const text = String((data && data.text) || "");
    const truncated = text.length > maxChars;
    return {
      kind: "txt",
      text: truncated ? text.slice(0, maxChars) : text,
      title: String(file.name || "file"),
      meta: {
        tool: "extract-image",
        source: "litert-ocr",
        bytes: file.size,
        bytesRead: file.size,
        totalBytes: file.size,
        chars: text.trim().length,
        textChars: text.trim().length,
        truncated,
        fallback: null,
        confidence: data && data.confidence != null ? data.confidence : null,
      },
    };
  } finally {
    try {
      if (worker && typeof worker.terminate === "function") await worker.terminate();
    } catch { /* terminate is best-effort */ }
  }
}

export const IMAGE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "gif", "webp", "bmp", "avif",
]);
