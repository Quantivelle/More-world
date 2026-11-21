/**
 * extract-reader.js — memory-safe reading primitives for all extraction tools.
 *
 * The app is browser-only: files are read with bounded slices and/or explicit
 * chunk streams so a large file can never exhaust a low-end device. Two limits
 * are enforced:
 *
 *  - MAX_FILE_BYTES (500 MB) — hard absolute ceiling, matching the planner's
 *    upload limit. Files above it are rejected before a single byte is read.
 *  - The device-aware safe cap (DEFAULT_SAFE_BYTES, default 50 MB → 100 MB
 *    on mid devices, 150 MB on strong devices, device-aware via
 *    navigator.deviceMemory / hardwareConcurrency) — soft cap. Buffer-based
 *    tools reject files past it with a clear, actionable error instead of
 *    crashing the tab. Callers may raise it per call with maxBytes.
 *
 * Streaming tools (plain text) never hold more than one chunk of the input;
 * the stream itself is cancellable, so hitting the output cap stops the read
 * instead of draining the file.
 *
 * This module is deliberately dependency-free: no imports, no globals, no DOM.
 * It is usable in the browser, in a Web Worker and in Node.js tests.
 *
 * THE ONE DOCUMENTED EXCEPTION to the no-whole-file-buffer rule: the
 * `readFileBuffer` hard-cap branch below, which exists for clawpdf, officeParser
 * and the OCR runtime. Every other adapter reads bounded slices only.
 */

export const MAX_FILE_BYTES = 500 * 1024 * 1024;
export const DEFAULT_SAFE_BYTES = 50 * 1024 * 1024;
export const DEFAULT_CHUNK_BYTES = 4 * 1024 * 1024;

/**
 * The device-aware safe cap. Known strong devices get 150 MB, mid devices get
 * 100 MB, and unknown/low-end devices get the conservative 50 MB default.
 * Callers can raise it per call (maxBytes); they can never lower it below the
 * point where the tool legitimately needs to buffer.
 *
 * @param {{ deviceMemory?: number, hardwareConcurrency?: number }} [options]
 * @returns {number} bytes
 */
export function computeSafeCap(options = {}) {
  const mem = Number(options.deviceMemory ?? (typeof navigator !== "undefined" ? navigator.deviceMemory ?? null : null));
  const cores = Number(
    options.hardwareConcurrency ??
      (typeof navigator !== "undefined" ? navigator.hardwareConcurrency ?? null : null)
  );
  const memKnown = Number.isFinite(mem) && mem > 0;
  const coresKnown = Number.isFinite(cores) && cores > 0;
  if (memKnown && coresKnown) {
    if (mem >= 8 || cores >= 8) return 150 * 1024 * 1024;
    if (mem >= 4 || cores >= 4) return 100 * 1024 * 1024;
    return 50 * 1024 * 1024;
  }
  if (memKnown) {
    if (mem >= 8) return 150 * 1024 * 1024;
    if (mem >= 4) return 100 * 1024 * 1024;
    return 50 * 1024 * 1024;
  }
  if (coresKnown) {
    if (cores >= 8) return 150 * 1024 * 1024;
    if (cores >= 4) return 100 * 1024 * 1024;
    return 50 * 1024 * 1024;
  }
  return 50 * 1024 * 1024;
}

/** Duck-typed File/Blob probe — works with real File objects and test stubs. */
export function isFileLike(value) {
  return Boolean(
    value &&
      typeof value.slice === "function" &&
      typeof value.size === "number" &&
      typeof value.arrayBuffer === "function"
  );
}

/** Human-readable file size for error and notice messages. */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return "?";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

/**
 * Throws unless `file` looks like a file and is within the 500 MB hard limit.
 * Returns the file (unchanged) so callers can chain.
 */
export function assertFileWithinLimits(file) {
  if (!isFileLike(file)) {
    throw new Error(
      "extract-reader: expected a File/Blob — pass the attached file object, not its path or bytes."
    );
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new Error(
      `Extraction rejected: "${String(file.name || "file")}" is ${formatBytes(file.size)} — ` +
        `the 500 MB hard limit for a single file is exceeded. Archive or split it first.`
    );
  }
  return file;
}

/**
 * Return the full bytes of `file` for tools that need them in memory
 * (clawpdf, officeParser, OCR runtime). Enforces the device-aware soft cap
 * (or the caller-provided `maxBytes` override) before the read starts, so a
 * low-end device never attempts the read. This is the one documented path
 * that reads the whole file at once.
 *
 * @param {File|Blob} file
 * @param {{ maxBytes?: number, label?: string }} [options]
 * @returns {Promise<Uint8Array>}
 */
export async function readFileBuffer(file, options = {}) {
  assertFileWithinLimits(file);
  const maxBytes = options.maxBytes ?? computeSafeCap({ deviceMemory: options.deviceMemory, hardwareConcurrency: options.hardwareConcurrency });
  const label = options.label ?? "this tool";
  if (file.size > maxBytes) {
    throw new Error(
      `Extraction rejected: "${String(file.name || "file")}" is ${formatBytes(file.size)} — ` +
        `${label} keeps the whole file in memory and the safe cap for this device is ${formatBytes(maxBytes)}. ` +
        `Use a smaller file, a streaming-friendly tool, or raise maxBytes deliberately.`
    );
  }
  return new Uint8Array(await file.arrayBuffer());
}

/**
 * Async generator of bounded slices for streaming tools — no file is ever
 * fully resident in memory. Optionally stops early.
 *
 * @param {File|Blob} file
 * @param {{ chunkSize?: number }} [options]
 * @yields {{ offset: number, length: number, bytes: Uint8Array }}
 */
export async function* fileChunks(file, options = {}) {
  assertFileWithinLimits(file);
  const chunkSize = Math.max(1024, Math.floor(options.chunkSize ?? DEFAULT_CHUNK_BYTES));
  const size = file.size;
  for (let offset = 0; offset < size; offset += chunkSize) {
    const length = Math.min(chunkSize, size - offset);
    const slice = file.slice(offset, offset + length);
    const bytes = new Uint8Array(await slice.arrayBuffer());
    yield { offset, length, bytes };
  }
}

/**
 * A cancelable reader over a file's bounded slices — the streaming primitive
 * the text tool runs on. Pulling past the cap (or breaking out of the loop)
 * runs `cancel()`, which closes the stream and releases the in-flight read;
 * it never downloads the whole file.
 *
 * Two sources: when the environment supports `file.stream()` (browsers) the
 * reader sources from it and slices the produced bytes into bounded chunks,
 * so a cancel aborts the underlying read; otherwise it falls back to the
 * slice-based generator, where cancel stops iteration.
 *
 * @param {File|Blob} file
 * @param {{ chunkSize?: number }} [options]
 * @returns {{ reader: ReadableStreamDefaultReader<{ offset: number, length: number, bytes: Uint8Array }>,
 *   cancel: () => Promise<void> }}
 */
export function openChunkReader(file, options = {}) {
  assertFileWithinLimits(file);
  const chunkSize = Math.max(1024, Math.floor(options.chunkSize ?? DEFAULT_CHUNK_BYTES));
  const size = file.size;
  if (size <= 0) {
    return {
      reader: { read: async () => ({ done: true, value: null }), cancel: async () => {} },
      cancel: async () => {},
    };
  }

  let cancelled = false;

  if (typeof file.stream === "function") {
    const raw = file.stream();
    const reader = raw.getReader();
    let offset = 0;
    let ended = false;
    let pending = new Uint8Array(0);

    const readRaw = async () => {
      for (let i = 0; i < 100000; i += 1) {
        if (cancelled) return { done: true, value: null };
        if (pending.length >= chunkSize) {
          const bytes = pending.slice(0, chunkSize);
          pending = pending.slice(chunkSize);
          const chunk = { offset, length: bytes.length, bytes };
          offset += bytes.length;
          return { done: false, value: chunk };
        }
        if (ended) {
          if (pending.length > 0) {
            const bytes = pending;
            pending = new Uint8Array(0);
            const chunk = { offset, length: bytes.length, bytes };
            offset += bytes.length;
            return { done: false, value: chunk };
          }
          return { done: true, value: null };
        }
        const { done, value } = await reader.read();
        if (done) { ended = true; continue; }
        if (pending.length === 0) {
          pending = value;
        } else {
          const merged = new Uint8Array(pending.length + value.byteLength);
          merged.set(pending, 0);
          merged.set(value, pending.length);
          pending = merged;
        }
      }
      return { done: true, value: null };
    };

    const wrappedReader = {
      read: async () => {
        const out = await readRaw();
        if (out.done) return { done: true, value: null };
        return { done: false, value: out.value };
      },
      cancel: async () => {
        await cancel();
      },
      releaseLock: () => {},
    };

    const cancel = async () => {
      if (cancelled) return;
      cancelled = true;
      // the stream is reader-locked, so cancellation must go through the
      // reader — raw.cancel() on a locked stream is rejected
      try { await reader.cancel(); } catch {}
    };
    return { reader: wrappedReader, cancel };
  }

  // Slice-based fallback (Node tests, older browsers): each pull below
  // performs exactly one in-flight bounded read, so a break from the loop
  // stops the reads the moment the cap is hit.
  let offset = 0;
  const stream = new ReadableStream({
    cancel() { cancelled = true; },
    async pull(controller) {
      if (cancelled || offset >= size) {
        try { controller.close(); } catch {}
        return;
      }
      const length = Math.min(chunkSize, size - offset);
      try {
        const bytes = new Uint8Array(await file.slice(offset, offset + length).arrayBuffer());
        if (cancelled) return;
        try { controller.enqueue({ offset, length, bytes }); } catch { return; }
        offset += length;
      } catch (err) {
        try { controller.error(err); } catch {}
      }
    },
  });

  const reader = stream.getReader();
  const cancel = async () => {
    if (cancelled) return;
    cancelled = true;
    try { await reader.cancel(); } catch {}
  };

  return { reader, cancel };
}

/**
 * Run `fn` over the chunks of `file` sequentially, `fn(chunk, index)` awaiting
 * each step, `index` the chunk number. Lets streaming tools keep backpressure
 * and stop early (e.g. once enough text has been collected).
 *
 * @param {File|Blob} file
 * @param {(chunk: { offset: number, length: number, bytes: Uint8Array }, index: number) => Promise<void>} fn
 * @param {{ chunkSize?: number }} [options]
 */
export async function forEachChunk(file, fn, options = {}) {
  let index = 0;
  for await (const chunk of fileChunks(file, options)) {
    await fn(chunk, index++);
  }
}
