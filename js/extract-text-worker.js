/**
 * extract-text-worker.js — chunked UTF-8 decode for the plain-text tool.
 *
 * Self-contained by design (no imports, no globals beyond `self`): it is
 * loaded by the page as a `new Worker(new URL("extract-text-worker.js",
 * import.meta.url))`, which keeps it serving-compatible with the app's static
 * allowlist. The main thread reads the file in bounded slices and transfers
 * each one here; this worker owns the only persistent state — a streaming
 * TextDecoder — so a multi-byte character split across a chunk boundary is
 * decoded correctly. The main thread keeps the source of truth for ordering.
 *
 * Messages in:  { offset: number, bytes: ArrayBuffer, isLast: boolean }
 * Messages out: { offset: number, text: string, done: boolean }
 */
const decoder = typeof TextDecoder !== "undefined" ? new TextDecoder("utf-8") : null;

self.onmessage = (e) => {
  const data = e.data;
  if (!data || typeof data.offset !== "number" || !(data.bytes instanceof ArrayBuffer)) {
    self.postMessage({ offset: 0, text: "", done: true, error: "bad chunk message" });
    return;
  }
  let text = "";
  try {
    if (decoder) {
      // `stream: true` keeps a character split across chunks buffered inside
      // this decoder; the last chunk flushes it.
      text = decoder.decode(new Uint8Array(data.bytes), { stream: true });
      if (data.isLast) text += decoder.decode();
    } else {
      text = new TextDecoder("utf-8").decode(new Uint8Array(data.bytes));
    }
  } catch (err) {
    self.postMessage({ offset: data.offset, text, done: !!data.isLast, error: String(err && err.message || err) });
    return;
  }
  self.postMessage({ offset: data.offset, text, done: !!data.isLast });
};
