/**
 * extract-sniff.js — magic-byte routing for the file-extraction registry.
 *
 * The registry normally routes by file extension. Magic-byte sniffing is more
 * trustworthy: a `.bin` file that is actually a PDF should extract as a PDF.
 * This module reads the first few KB of the file (never the whole thing) plus
 * the tail of ZIP files to inspect the central directory, and returns a
 * routing decision. Files that sniff inconclusive fall back to the extension
 * router — the extension is a hint, never a guarantee.
 *
 * Routing table (magic byte → tool):
 *   %PDF                       → extract-pdf
 *   \x89PNG                    → extract-image
 *   \xFF\xD8\xFF               → extract-image
 *   GIF8 / GIF87a / GIF89a     → extract-image
 *   RIFF....WEBP               → extract-image
 *   PK\x03\x04 (ZIP)           → extract-office (docx/xlsx/pptx/epub/odt/ods/odp,
 *                                 confirmed by central-directory entry names)
 *   \x7b\\rtf / {\\rtf         → extract-office (RTF)
 *   anything inconclusive      → extract-text (if the content looks like text)
 *                                 or an explicit "unsupported" error
 *
 * Anything the byte patterns cannot classify routes through the extension
 * router as before. This module is dependency-free and works in the browser,
 * in a Web Worker and in Node.js (it reads a tiny prefix plus, at most, the
 * tail for ZIP central directories — never the whole file).
 */

const HEAD_BYTES = 16 * 1024;     // first 16 KB
const TAIL_BYTES = 64 * 1024;     // last 64 KB (ZIP central-directory window)

/** Read the first `n` bytes of a file (a tiny bounded read). */
async function readHead(file, n) {
  const length = Math.min(n, file.size);
  if (length <= 0) return new Uint8Array(0);
  const slice = file.slice(0, length);
  return new Uint8Array(await slice.arrayBuffer());
}

/** Read the last `n` bytes of a file (a bounded tail read). */
async function readTail(file, n) {
  const start = Math.max(0, file.size - n);
  const length = file.size - start;
  if (length <= 0) return new Uint8Array(0);
  const slice = file.slice(start, file.size);
  return new Uint8Array(await slice.arrayBuffer());
}

/** Byte-level substring scan over a Uint8Array (ASCII-safe). */
function containsBytes(haystack, needle) {
  outer: for (let i = 0; i + needle.length <= haystack.length; i += 1) {
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) continue outer;
    }
    return true;
  }
  return false;
}

function ascii(text) {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0x7f;
  return out;
}

/** Require the UTF-8 "text-like" heuristic: low control bytes, no NULs. */
function looksTextual(bytes) {
  if (!bytes || bytes.length === 0) return false;
  let control = 0;
  let zeros = 0;
  for (let i = 0; i < bytes.length; i += 1) {
    const b = bytes[i];
    if (b === 0x00) zeros += 1;
    if (!(b === 0x09 || b === 0x0a || b === 0x0d || b === 0x1a)) {
      if (b < 0x20 || b === 0x7f) control += 1;
    }
  }
  const badControl = control + zeros;
  return badControl / bytes.length < 0.15;
}

/**
 * Sniff a file and return a routing decision:
 *   { tool: "extract-pdf"|"extract-office"|"extract-image"|"extract-text"|null,
 *     note: string }
 *
 * `null` tool means "inconclusive" — fall back to the extension router.
 */
export async function sniffFile(file) {
  if (!file || typeof file.slice !== "function" || typeof file.size !== "number") {
    return { tool: null, note: "not-a-file" };
  }
  const head = await readHead(file, HEAD_BYTES);
  if (head.length === 0) {
    return { tool: null, note: "empty-file" };
  }

  // %PDF — plain signature
  if (head.length >= 5 &&
      head[0] === 0x25 && head[1] === 0x50 && head[2] === 0x44 && head[3] === 0x46 && head[4] === 0x2d) {
    return { tool: "extract-pdf", note: "magic:%PDF" };
  }

  // \x89PNG
  if (head.length >= 8 &&
      head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47 &&
      head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) {
    return { tool: "extract-image", note: "magic:PNG" };
  }

  // \xFF\xD8\xFF — JPEG
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) {
    return { tool: "extract-image", note: "magic:JPEG" };
  }

  // GIF8 — GIF87a / GIF89a
  if (head.length >= 6 &&
      head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38 &&
      (head[4] === 0x37 || head[4] === 0x39) && head[5] === 0x61) {
    return { tool: "extract-image", note: "magic:GIF" };
  }

  // RIFF....WEBP
  if (head.length >= 12 &&
      head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46 &&
      head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) {
    return { tool: "extract-image", note: "magic:WEBP" };
  }

  // PK\x03\x04 — ZIP. Route to the office tool, and confirm via the central
  // directory (which lives at the end of the file) that the payload is an
  // office package rather than an unrelated zip.
  if (head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    const tail = await readTail(file, TAIL_BYTES);
    const officeNames = ["word/", "xl/", "ppt/", "mimetype", "META-INF/manifest.xml", "content.xml"];
    const found = officeNames.find((n) => containsBytes(tail, ascii(n)));
    if (found) {
      return { tool: "extract-office", note: `magic:ZIP(${found})` };
    }
    // No office entry names found in the tail — a plain zip with no office
    // payload. Route to office only on the ZIP magic alone; the office tool
    // will reject it with a clear error, which is better than routing an
    // unrelated archive at the text tool and shredding it.
    return { tool: "extract-office", note: "magic:ZIP(unconfirmed-payload)" };
  }

  // {\\rtf — RTF ("{\\rtf1")
  if (head.length >= 5 &&
      head[0] === 0x7b && head[1] === 0x5c && head[2] === 0x72 && head[3] === 0x74 && head[4] === 0x66) {
    return { tool: "extract-office", note: "magic:RTF" };
  }

  // Inconclusive — fall back to a text/binary hint so the extension router
  // can pick the text tool for small text-ish files.
  if (looksTextual(head)) {
    return { tool: "extract-text", note: "inconclusive-textual" };
  }
  return { tool: null, note: "inconclusive-binary" };
}

/** Alias kept for callers that grep for `sniffImageLike` / routing helpers. */
export const ROUTE_TO_TOOL = {
  pdf: "extract-pdf",
  office: "extract-office",
  image: "extract-image",
  text: "extract-text",
};
