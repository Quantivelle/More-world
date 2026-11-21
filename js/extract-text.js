/**
 * extract-text.js — plain-text / code / JSON / HTML extraction (streaming).
 *
 * No third-party library: files are read with bounded slices (via the chunk
 * reader in extract-reader.js) and decoded as UTF-8. For files larger than
 * the worker threshold the decode happens in a dedicated Web Worker
 * (js/extract-text-worker.js), so the main thread never blocks and never holds
 * more than one chunk of the input. On devices without Worker support (or
 * Workers blocked by CSP) the same chunked loop runs in the main thread —
 * memory stays bounded either way, only responsiveness differs.
 *
 * Output is capped at `maxChars` characters: as soon as enough text has been
 * collected the reader is cancelled and the worker (if any) is terminated, so
 * a 500 MB log can never dump into memory or into the chat.
 *
 * Binary-looking content (lots of control bytes) is rejected with a clear
 * error instead of dumping garbage at the model.
 */

import {
  assertFileWithinLimits,
  openChunkReader,
  formatBytes,
} from "./extract-reader.js";

/** Above this size, prefer the Web Worker path — small files decode faster inline. */
export const WORKER_THRESHOLD_BYTES = 2 * 1024 * 1024;
/** Default cap on the returned text, matching the app's attachment convention. */
export const DEFAULT_MAX_CHARS = 120_000;

/** Heuristic: is this slice probably binary rather than UTF-8 text? */
export function looksBinary(bytes, sampleBytes = 8192) {
  const n = Math.min(bytes.byteLength || bytes.length, sampleBytes);
  if (n === 0) return false;
  let control = 0;
  for (let i = 0; i < n; i += 1) {
    const b = bytes[i];
    if (b === 0x09 || b === 0x0a || b === 0x0d || b === 0x1a) continue; // \t \n \r \x1a
    if (b < 0x20 || b === 0x7f) control += 1;
  }
  return control / n > 0.15;
}

function isBinaryFileError(message, fileName) {
  return new Error(
    `"${String(fileName || "file")}" ${message} — ` +
      `try the image tool for images, or another extractor for binary formats.`
  );
}

function createWorker() {
  if (typeof Worker !== "function") return null;
  try {
    const worker = new Worker(new URL("./extract-text-worker.js", import.meta.url));
    return worker;
  } catch {
    return null;
  }
}

/**
 * Send one chunk to the worker and await its decoded text.
 * Awaits a single response because the caller processes chunks sequentially.
 */
function sendToWorker(worker, { offset, bytes, isLast }) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("worker response timed out"));
    }, 30000);
    let done = false;
    const onMessage = (e) => {
      const msg = e.data;
      if (done) return;
      done = true;
      cleanup();
      if (msg && msg.error) reject(new Error(msg.error));
      else resolve(msg && msg.text ? msg.text : "");
    };
    const onError = () => {
      if (done) return;
      done = true;
      cleanup();
      reject(new Error("worker error"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      worker.removeEventListener("message", onMessage);
      worker.removeEventListener("error", onError);
    };
    worker.addEventListener("message", onMessage);
    worker.addEventListener("error", onError);
    try {
      worker.postMessage({ offset, bytes: bytes.buffer, isLast }, [bytes.buffer]);
    } catch (err) {
      done = true;
      cleanup();
      reject(err);
    }
  });
}

function makeMeta(file, bytesRead, truncated, usedWorker, usedChunkReader) {
  return {
    tool: "extract-text",
    source: "native",
    bytes: file.size,
    bytesRead,
    totalBytes: file.size,
    chars: 0,
    truncated,
    fallback: null,
    usedWorker,
    usedChunkReader,
  };
}

/**
 * Extract plain text from a file, streaming in bounded chunks.
 *
 * @param {File|Blob} file
 * @param {{ maxChars?: number, chunkSize?: number, useWorker?: boolean }} [options]
 * @returns {Promise<{ kind: "txt", text: string, title: string,
 *   meta: { tool: string, source: string, bytes: number, bytesRead: number,
 *     totalBytes: number, chars: number, truncated: boolean, fallback: object|null,
 *     usedWorker: boolean, usedChunkReader: boolean } }>}}
 */
export async function extractText(file, options = {}) {
  assertFileWithinLimits(file);
  const maxChars = Math.max(1000, Number.isInteger(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS);
  const chunkSize = Math.max(1024, Math.floor(options.chunkSize ?? 4 * 1024 * 1024));

  // Decide whether the Web Worker path is worth it for this file size.
  // (The worker is actually created inside readTextWithWorker — creating one
  // here just to test whether it exists would leak a dead worker per call.)
  const useWorker = options.useWorker !== false && file.size > WORKER_THRESHOLD_BYTES && typeof Worker === "function";
  if (useWorker) {
    return readTextWithWorker(file, { maxChars, chunkSize });
  }
  return readTextInline(file, { maxChars, chunkSize });
}

/** Main-thread chunked path (also the Worker failure path). */
async function readTextInline(file, { maxChars, chunkSize }) {
  const { reader, cancel } = openChunkReader(file, { chunkSize });
  const decoder = new TextDecoder("utf-8");
  let text = "";
  let bytesRead = 0;
  let truncated = false;
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      if (bytesRead === 0 && looksBinary(chunk.bytes)) {
        throw isBinaryFileError("looks like a binary file, not UTF-8 text", file.name);
      }
      text += decoder.decode(chunk.bytes, { stream: true });
      bytesRead += chunk.length;
      if (text.length >= maxChars) {
        truncated = true;
        break;
      }
    }
    text += decoder.decode(); // flush the buffered tail bytes
  } finally {
    await cancel(); // close the stream no matter where we leave the loop
  }
  if (text.length > maxChars) {
    text = text.slice(0, maxChars);
    truncated = true;
  }
  const meta = makeMeta(file, bytesRead, truncated, false, true);
  meta.chars = text.trim().length;
  return { kind: "txt", text, title: String(file.name || "file"), meta };
}

/** Worker path: main thread reads + sends chunks; the worker owns decoding. */
async function readTextWithWorker(file, { maxChars, chunkSize }) {
  const { reader, cancel } = openChunkReader(file, { chunkSize });
  const worker = createWorker();
  if (!worker) {
    await cancel();
    return readTextInline(file, { maxChars, chunkSize });
  }
  let text = "";
  let bytesRead = 0;
  let truncated = false;
  let usedWorker = true;
  let done = false;
  try {
    for (;;) {
      const { done: streamDone, value: chunk } = await reader.read();
      if (streamDone) { done = true; break; }
      if (bytesRead === 0 && looksBinary(chunk.bytes)) {
        throw isBinaryFileError("looks like a binary file, not UTF-8 text", file.name);
      }
      // isLast flushes the worker's decoder tail on the final chunk
      const isLast = bytesRead + chunk.length >= file.size;
      const part = await sendToWorker(worker, { offset: bytesRead, bytes: chunk.bytes, isLast });
      text += part;
      bytesRead += chunk.length;
      if (text.length >= maxChars) {
        truncated = true;
        break;
      }
    }
  } catch (err) {
    // worker failed (CSP, URL, crash) or a binary file — fall back to the
    // inline chunked reader, which is the honest synchronous fallback
    usedWorker = false;
    try { worker.terminate(); } catch {}
    await cancel();
    return await readTextInline(file, { maxChars, chunkSize });
  } finally {
    if (!done) await cancel();
    try { worker.terminate(); } catch {}
  }
  if (text.length > maxChars) {
    text = text.slice(0, maxChars);
    truncated = true;
  }
  const meta = makeMeta(file, bytesRead, truncated, usedWorker, true);
  meta.chars = text.trim().length;
  return { kind: "txt", text, title: String(file.name || "file"), meta };
}

/**
 * The set of extensions this tool handles. Shared with the registry's router
 * so both stay in lockstep.
 */
export const TEXT_EXTENSIONS = new Set([
  "txt", "md", "markdown", "json", "json5", "xml", "html", "htm",
  "css", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "go", "rs",
  "java", "c", "cpp", "h", "hpp", "sh", "bash", "zsh", "fish", "yml", "yaml",
  "toml", "ini", "cfg", "conf", "log", "sql", "dockerfile", "gitignore", "env",
  "lock", "text", "txt",
]);

/* Note on deliberate exclusions: csv/tsv route to the office tool, rtf to the
   office tool, pdf to the pdf tool, images to the image tool. Plain text is
   for anything else that is genuinely text without a specialized parser. */
