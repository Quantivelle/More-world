/* Browser-local file-extraction tools — regression checks.
   Exercises the registry, the device-aware cap, the streaming reader, the
   plain-text adapter (incl. its cancel + worker-kill semantics), the
   magic-byte router, the path-traversal resolver, the no-buffer gate and the
   per-tool guards, plus two real end-to-end runs.
   Run: node test-extract.cjs */

const fs = require("node:fs");
const path = require("node:path");

let pass = 0;
const fails = [];
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fails.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
};

const TEMPLATE_PDF = path.join(__dirname, "templates", "academic-cv.pdf");
const TEMPLATE_DOCX = path.join(__dirname, "templates", "academic-cv.docx");

const DEC = (n) => Math.max(0, n | 0);

async function main() {
  /* ---- module loading + the independent-tool contract ------------------ */
  const reader = await import("./js/extract-reader.js");
  const { extractText, looksBinary } = await import("./js/extract-text.js");
  const { extractPdf } = await import("./js/extract-pdf.js");
  const { extractOffice } = await import("./js/extract-office.js");
  const registry = await import("./js/extract.js");
  const {
    EXTRACT_TOOL_SCHEMAS,
    getToolSchema,
    extractFileWithTool,
    extractAny,
    routeForFile,
    extractImage,
  } = registry;
  const { detectWebGpu } = await import("./js/extract-image.js");
  const { resolveStaticPath } = require("./static-resolve.cjs");
  const queue = await import("./js/extract-queue.js");

  check("registry exposes 4 independent tools", EXTRACT_TOOL_SCHEMAS.length === 4);
  for (const tool of EXTRACT_TOOL_SCHEMAS) {
    check(
      `tool ${tool.id} has id/name/description/source/runtime/input/output`,
      tool.id && tool.name && tool.description && tool.source && tool.runtime &&
        tool.input && tool.input.required && tool.input.required.includes("file") &&
        tool.output && tool.output.required && tool.output.required.includes("text") &&
        tool.output.required.includes("meta")
    );
  }

  /* getToolSchema returns the FULL OpenRouter wrapper */
  for (const tool of EXTRACT_TOOL_SCHEMAS) {
    const wrapper = getToolSchema(tool.id);
    check(
      `getToolSchema(${tool.id}) returns the OpenRouter wrapper`,
      wrapper.type === "function" &&
        wrapper.function &&
        wrapper.function.name === tool.id.replace(/-/g, "_") &&
        typeof wrapper.function.description === "string" &&
        wrapper.function.parameters &&
        wrapper.function.parameters.type === "object" &&
        Array.isArray(wrapper.function.parameters.required) &&
        wrapper.function.parameters.required.includes("file")
    );
  }
  check("getToolSchema rejects unknown ids with the available list", (() => {
    try { getToolSchema("extract-nonexistent"); return false; }
    catch (e) { return /Unknown extraction tool/.test(e.message) && e.message.includes("extract-pdf"); }
  })());

  /* ---- reader: limits and chunking ------------------------------------- */
  const big = new File([new Uint8Array(1)], "huge.bin");
  Object.defineProperty(big, "size", { value: 600 * 1024 * 1024 });
  check("over-500 MB files are rejected before any read", (() => {
    try { reader.assertFileWithinLimits(big); return false; }
    catch (e) { return /Extraction rejected/.test(e.message); }
  })());
  check("non-file values are rejected with a clear message", (() => {
    try { reader.assertFileWithinLimits("not a file"); return false; }
    catch (e) { return /expected a File/.test(e.message); }
  })());

  const smallFile = new File([new Uint8Array([65, 66, 67, 68, 69, 70, 71, 72])], "small.txt");
  check("small file is accepted and returned unchanged", reader.assertFileWithinLimits(smallFile) === smallFile);

  let chunkCount = 0;
  let chunkedBytes = 0;
  const multi = new File([new Uint8Array(12345)], "multi.bin");
  for await (const chunk of reader.fileChunks(multi, { chunkSize: 4096 })) {
    chunkCount += 1;
    chunkedBytes += chunk.bytes.byteLength;
  }
  check("chunked reader yields bounded slices and the right total", chunkCount === 4 && chunkedBytes === 12345);

  /* device-aware safe cap: navigator stub proves 50 → 100/150 MB branch */
  const realNavigator = globalThis.navigator;
  try {
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      get: () => ({ deviceMemory: 8, hardwareConcurrency: 8 }),
    });
    const strongCap = reader.computeSafeCap();
    check("strong device (8 GB / 8 cores) → 150 MB cap", strongCap === 150 * 1024 * 1024, `got ${strongCap}`);

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      get: () => ({ deviceMemory: 4, hardwareConcurrency: 4 }),
    });
    const midCap = reader.computeSafeCap();
    check("mid device (4 GB / 4 cores) → 100 MB cap", midCap === 100 * 1024 * 1024, `got ${midCap}`);

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      get: () => ({ deviceMemory: 2, hardwareConcurrency: 2 }),
    });
    const lowCap = reader.computeSafeCap();
    check("low device → 50 MB cap", lowCap === 50 * 1024 * 1024, `got ${lowCap}`);

    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      get: () => ({ deviceMemory: 4, hardwareConcurrency: 2 }),
    });
    const mixedCap = reader.computeSafeCap();
    check("mid-memory + low cores → 100 MB cap (memory wins either way)", mixedCap === 100 * 1024 * 1024, `got ${mixedCap}`);
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, get: () => realNavigator });
  }

  /* device cap affects behavior: a 70 MB file is rejected at the 50 MB
     default and accepted at the 100 MB mid-device cap */
  const eightyMB = new File([new Uint8Array(70 * 1024 * 1024)], "large.bin");
  let rejectedLow = false;
  try { await reader.readFileBuffer(eightyMB, { label: "test", deviceMemory: 2, hardwareConcurrency: 2 }); }
  catch (e) { rejectedLow = /safe cap/.test(e.message); }
  check("low device: a 70 MB file is rejected by the 50 MB cap", rejectedLow);
  try {
    await reader.readFileBuffer(eightyMB, { label: "test", deviceMemory: 4, hardwareConcurrency: 4 });
    check("mid device: a 70 MB file is accepted at the 100 MB cap", true);
  } catch (e) {
    check("mid device: a 70 MB file is accepted at the 100 MB cap", false, String((e && e.message) || e));
  }

  /* ---- structural tests: magic bytes before extensions ------------------ */
  const sniffMock = (head, size, ext) => ({
    name: ext ? `a.${ext}` : "a",
    type: "application/octet-stream",
    size,
    slice: (s, e) => {
      const start = Math.max(0, s | 0);
      const end = Math.min((e == null ? size : e) | 0, size);
      const len = Math.max(0, end - start);
      const seg = new Uint8Array(len);
      for (let i = 0; i < Math.min(len, head.length - start); i += 1) seg[i] = head[start + i];
      return { arrayBuffer: async () => seg.buffer };
    },
    arrayBuffer: async () => head.buffer,
  });

  const inconclusiveBinary = new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const sniffCases = [
    ["%PDF-1.4", "pdf", "extract-pdf"],
    ["\x89PNG\r\n\x1a\n", "png", "extract-image"],
    ["\xff\xd8\xff\xe0", "jpg", "extract-image"],
    ["GIF89a", "gif", "extract-image"],
    ["RIFF\x00\x00\x00\x00WEBP", "bin", "extract-image"],
    ["{\\rtf1", "rtf", "extract-office"],
    ["plain text hello", "bin", "extract-text"],
  ];
  for (const [head, ext, toolId] of sniffCases) {
    const bytes = new Uint8Array(head.length);
    for (let i = 0; i < head.length; i += 1) bytes[i] = head.charCodeAt(i) & 0x7f;
    // PNG bytes are written by the binary literals above; keep exact codes
    if (head === "\x89PNG\r\n\x1a\n") bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    if (head === "\xff\xd8\xff\xe0") bytes.set([0xff, 0xd8, 0xff, 0xe0]);
    if (head === "GIF89a") bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    if (head.startsWith("RIFF")) bytes.set([0x52, 0x49, 0x46, 0x46, 0x00, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
    const mock = sniffMock(bytes, Math.max(64, bytes.length), ext);
    const route = await routeForFile(mock);
    check(`sniff routes ${ext ? "." + ext : "(no ext)"} content (${JSON.stringify(head)}) → ${toolId}`, route.toolId === toolId, `got ${route.toolId}`);
  }

  // a ZIP-style file routes to the office tool (magic PK\x03\x04)
  const zipHead = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x00, 0x00, 0x00, 0x00]);
  const zipTailBytes = new Uint8Array([0x77, 0x6f, 0x72, 0x64, 0x2f, 0x64, 0x6f, 0x63, 0x75, 0x6d, 0x65, 0x6e, 0x74, 0x2f, 0x78, 0x6d, 0x6c]);
  const zipMock = {
    name: "archive.bin",
    type: "application/zip",
    size: 128,
    slice: (s, e) => {
      const start = Math.max(0, (s | 0));
      const end = Math.min((e == null ? 128 : e) | 0, 128);
      const len = Math.max(0, end - start);
      const seg = new Uint8Array(len);
      for (let i = 0; i < len; i += 1) seg[i] = i < zipHead.length ? zipHead[i] : zipTailBytes[(i - zipHead.length) % zipTailBytes.length];
      return { arrayBuffer: async () => seg.buffer };
    },
    arrayBuffer: async () => zipHead.buffer,
  };
  const zipRoute = await routeForFile(zipMock);
  check("sniff routes a ZIP-structure file → extract-office", zipRoute.toolId === "extract-office", `got ${zipRoute.toolId}`);

  // extension fallback when sniff is inconclusive and content looks textual
  const textFallback = sniffMock(new Uint8Array([0x0a, 0x0d, 0x0a]), 3, "weird", "application/octet-stream");
  const fallbackRoute = await routeForFile(textFallback);
  check("inconclusive sniff falls back to text for text-ish content", fallbackRoute.toolId === "extract-text");

  // truly binary + unknown extension → extension router rejects oversized
  const binaryUnknown = new File([new Uint8Array(4)], "data.weird");
  Object.defineProperty(binaryUnknown, "size", { value: 40 * 1024 * 1024 });
  let binaryFallbackRejected = false;
  try { await routeForFile(binaryUnknown); }
  catch (e) { binaryFallbackRejected = /Unsupported file type/.test(e.message); }
  check("binary + large + unknown extension → actionable error", binaryFallbackRejected);

  /* ---- upload redirect: chip → registry (app.js side) --------------------
     app.js is a browser IIFE, so the upload-path redirect is pinned two ways:
     honestly where it is executable (the routing + cap the redirect relies on)
     and honestly statically (the shape of the declined-consent envelope and
     the grep-gate that the old pdfText() path is gone). */

  const appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf8");

  // (i) routing: a 40 MB PDF goes through the registry (extract-pdf), never
  // through the deleted legacy pdfText() — and the device cap, not an app-side
  // 25 MB gate, decides whether the file is accepted.
  const pdfHeadBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]); // "%PDF-1.4\n"
  const fortyMBPdf = new File([pdfHeadBytes], "fake.pdf", { type: "application/pdf" });
  Object.defineProperty(fortyMBPdf, "size", { value: 40 * 1024 * 1024 });
  const pdfRoute = await routeForFile(fortyMBPdf);
  check("a 40 MB PDF is routed to extract-pdf by the registry (not the old pdfText path)",
    pdfRoute.toolId === "extract-pdf", `got ${pdfRoute.toolId}`);
  const midCap = reader.computeSafeCap({ deviceMemory: 4, hardwareConcurrency: 4 });
  const lowCap = reader.computeSafeCap({ deviceMemory: 2, hardwareConcurrency: 2 });
  check("a 40 MB PDF is under the registry cap on mid/low devices (the deleted 25 MB gate is gone)",
    40 * 1024 * 1024 < lowCap && 40 * 1024 * 1024 < midCap,
    `low=${lowCap} mid=${midCap}`);
  check("app.js has no pdfText() reference left anywhere (grep-gate)",
    !/pdfText/.test(appSrc));
  check("app.js routes uploads through the registry (lazy import + extractAny)",
    /await importAppModule\("\.\/js\/extract\.js"\)/.test(appSrc) && /mod\.extractAny\(/.test(appSrc));

  // (ii) an image over 2.5 MB routes to the registry's image tool, never the vision path
  const pngHeadBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const overVisionImage = new File([pngHeadBytes], "big.png", { type: "image/png" });
  Object.defineProperty(overVisionImage, "size", { value: 3 * 1024 * 1024 });
  const imageRoute = await routeForFile(overVisionImage);
  check("an image over 2.5 MB is routed to extract-image by the registry (not the vision path)",
    imageRoute.toolId === "extract-image", `got ${imageRoute.toolId}`);
  check("app.js keeps the ≤2.5 MB vision gate in the chip and drops the 25 MB text gate",
    /2\.5e6/.test(appSrc) && !/f\.size <= 25e6/.test(appSrc) && !/25e6/.test(appSrc));

  // (iii) a declined OCR consent is an honest envelope, not an error
  check("declined OCR consent returns meta.fallback: 'declined' and does not throw",
    /fallback: "declined"/.test(appSrc) && appSrc.includes("OCR declined") && appSrc.includes("ocrFirstRunConsent"));

  // no silent OCR: the app layer routes the file first and shows the
  // consent prompt before anything reaches mod.extractImage
  const extractFileBody = appSrc.slice(
    appSrc.indexOf("async function extractFile"),
    appSrc.indexOf("/* ---------- exporters")
  );
  check("app.js reaches OCR only after routing and consent-checking (no silent OCR)",
    /const route = await mod\.routeForFile\(file\)/.test(extractFileBody) &&
    /await ocrFirstRunConsent\(\)/.test(extractFileBody) &&
    extractFileBody.split("mod.extractImage(").length >= 2 &&
    extractFileBody.indexOf("routeForFile") < extractFileBody.indexOf("mod.extractImage("));


  /* ---- text adapter (Worker absent in Node → main-thread path) ---------- */
  const textFile = new File([new TextEncoder().encode("hello extraction world\n")], "hello.txt");
  const textResult = await extractText(textFile, { maxChars: 10000 });
  check("plain text extraction returns the file content", textResult.text.includes("hello extraction world"));
  check("plain text meta reports bytes read and honest truncation",
    textResult.meta.bytesRead > 0 && textResult.meta.totalBytes === textFile.size && textResult.meta.truncated === false && textResult.meta.tool === "extract-text");

  const bigText = new File([new TextEncoder().encode("x".repeat(200000))], "big.txt");
  const capped = await extractText(bigText, { maxChars: 10000 });
  check("text extraction respects the output cap", capped.text.length <= 10000);
  check("output cap is reported as truncated", capped.meta.truncated === true);

  const binary = new File([new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 0, 0, 0])], "bin.dat");
  let binaryRejected = false;
  try { await extractText(binary, { maxChars: 10000 }); }
  catch (e) { binaryRejected = /binary/i.test(e.message); }
  check("binary content is rejected with a clear error", binaryRejected);

  check("looksBinary flags control-byte-heavy slices", looksBinary(new Uint8Array(100).fill(1)) === true);

  /* ---- sequential extraction gate --------------------------------------- */
  const gateCalls = [];
  async function gateTask(tag, delay) {
    const entry = { tag, start: Date.now(), end: 0 };
    gateCalls.push(entry);
    await new Promise((r) => setTimeout(r, delay));
    entry.end = Date.now();
    return tag;
  }
  const gateResults = await Promise.all([
    queue.runExclusive(async () => gateTask("a", 40)),
    queue.runExclusive(async () => gateTask("b", 10)),
    queue.runExclusive(async () => gateTask("c", 1)),
  ]);
  let anyOverlap = false;
  for (let i = 0; i < gateCalls.length; i += 1) {
    for (let j = i + 1; j < gateCalls.length; j += 1) {
      // intervals [start, end) intersect → two tasks were in flight together
      if (gateCalls[i].start < gateCalls[j].end && gateCalls[j].start < gateCalls[i].end) anyOverlap = true;
    }
  }
  check("runExclusive runs tasks strictly sequentially (max 1 in flight)",
    gateCalls.length === 3 && gateResults.length === 3 && !anyOverlap,
    gateCalls.map((g) => `${g.tag}:${g.start}`).join(","));
  check("runExclusive reports the last result per caller", gateResults.join(",") === "a,b,c");

  const extractCalls = [];
  const smallExtract = new File([new TextEncoder().encode("x".repeat(5000))], "e.txt");
  // both go through runExclusive — verifying no unhandled concurrency
  const [r1, r2] = await Promise.all([
    extractFileWithTool(smallExtract, "extract-text", { maxChars: 1000 }),
    extractFileWithTool(smallExtract, "extract-text", { maxChars: 1000 }),
  ]);
  check("registry dispatches both calls through the sequential gate",
    r1.kind === "txt" && r2.kind === "txt");

  /* ---- no-buffer gate: no adapter touches .arrayBuffer() / .text() on
        File/Blob except the documented hard-cap branch in extract-reader.js ---- */
  {
    const adapters = [
      "js/extract-pdf.js",
      "js/extract-office.js",
      "js/extract-text.js",
      "js/extract-image.js",
      "js/extract-sniff.js",
    ];
    const noBuffer = adapters.every((f) => {
      const src = fs.readFileSync(path.join(__dirname, f), "utf8");
      // strip comments and string literals so we can't be fooled by a doc
      const stripped = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
      // The killer gate: whole-file reads via File/Blob instances. Bounded
      // slice reads (`slice.arrayBuffer()`) are the streaming pattern and do
      // not land here.
      const offenders = stripped.match(/\b(file|blob)\.\s*(arrayBuffer|text|json)\s*\(/gi) || [];
      return offenders.length === 0;
    });
    check("no adapter file touches File/Blob .arrayBuffer()/.text()/.json()", noBuffer);

    const readerSrc = fs.readFileSync(path.join(__dirname, "js/extract-reader.js"), "utf8");
    const strippedReader = readerSrc.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
    // Whole-File reads anywhere are only legal inside readFileBuffer
    const wholeFileReads = (strippedReader.match(/\b(file|blob)\.\s*(arrayBuffer|text|json)\s*\(/gi) || []);
    // Everything else in extract-reader must be bounded slices only
    const readFileBufferBlock = readerSrc.split("export async function readFileBuffer")[1].split("export async function")[0];
    const hardCapReads = (readFileBufferBlock.match(/\.arrayBuffer\(/g) || []).length;
    check("extract-reader.js keeps the single documented pooled read (readFileBuffer)",
      hardCapReads === 1 && wholeFileReads.length === 1, `found ${hardCapReads}/${wholeFileReads.length}`);
    check("extract-reader.js has no .text()/.json() File/Blob calls", !/\.text\s*\(|\.json\s*\(/.test(readerSrc));
  }

  /* ---- text relay + abort: hitting maxChars cancels the stream, kills the
        worker --- */
  {
    let pulls = 0;
    let cancelCalls = 0;
    // The stream-based reader sources from file.stream() — mock a file that
    // does exactly that, with a counting pull counter on the underlying stream.
    const mockFile = {
      name: "big.log",
      type: "text/plain",
      size: 3 * 1024 * 1024,
      slice: (s, e) => ({ arrayBuffer: async () => new ArrayBuffer(0) }),
      arrayBuffer: async () => new ArrayBuffer(0),
      stream: () => {
        let count = 0;
        return new ReadableStream({
          pull(controller) {
            pulls += 1;
            count += 1;
            if (count > 512) {
              controller.close();
              return;
            }
            controller.enqueue(new Uint8Array(32768).fill(0x78)); // 32 KB of 'x'
          },
          cancel() { cancelCalls += 1; },
        });
      },
    };

    // Stub the Worker so the worker path runs in Node and we can observe the kill
    const workerInstances = [];
    class WorkerStub {
      constructor() {
        this.terminated = false;
        this.handlers = new Map();
        workerInstances.push(this);
      }
      addEventListener(ev, fn) { this.handlers.set(ev, fn); }
      removeEventListener(ev) { this.handlers.delete(ev); }
      postMessage(data) {
        const len = (data.bytes && data.bytes.byteLength) || 0;
        setTimeout(() => {
          const fn = this.handlers.get("message");
          if (fn) fn({ data: { offset: data.offset, text: "x".repeat(Math.min(len, 32768)), done: !!data.isLast } });
        }, 0);
      }
      terminate() { this.terminated = true; }
    }
    const realWorker = globalThis.Worker;
    Object.defineProperty(globalThis, "Worker", { configurable: true, value: WorkerStub });
    try {
      const res = await extractText(mockFile, { maxChars: 10000, chunkSize: 32768 });
      check("text tool hits the output cap", res.meta.truncated === true && res.text.length <= 10000,
        `truncated=${res.meta.truncated} len=${res.text.length}`);
      check("hitting maxChars stopped the stream early (fewer than the backlog pulls)",
        pulls < 60, `pulls=${pulls}`);
      check("reader was cancelled and the worker was terminated",
        cancelCalls >= 1 && workerInstances.length === 1 && workerInstances[0].terminated === true,
        `cancel=${cancelCalls} terminated=${workerInstances.length && workerInstances[0].terminated}`);
    } finally {
      Object.defineProperty(globalThis, "Worker", { configurable: true, value: realWorker });
    }
  }

  /* the worker path with the cap below the file size must ALSO not read more
     than necessary — the stream cancels and the worker is killed */
  /* (covered by the same test above; the inline path never starts a worker) */

  /* ---- explicit tool dispatch + uniform envelope ----------------------- */
  const dispatched = await extractFileWithTool(smallFile, "extract-text", { maxChars: 1000 });
  check("explicit dispatch returns the tool envelope",
    dispatched.tool.id === "extract-text" && dispatched.kind === "txt" && typeof dispatched.text === "string");
  check("envelope meta carries the uniform shape {tool,bytes,chars,truncated,fallback}",
    dispatched.meta.tool === "extract-text" &&
      typeof dispatched.meta.bytes === "number" &&
      typeof dispatched.meta.chars === "number" &&
      typeof dispatched.meta.truncated === "boolean" &&
      "fallback" in dispatched.meta);

  let dispatchError = false;
  try { await extractFileWithTool(smallFile, "extract-does-not-exist", {}); }
  catch (e) { dispatchError = /Unknown extraction tool/.test(e.message); }
  check("unknown tool id surfaces a clear error", dispatchError);

  /* ---- routeForFile fallback (unknown ext) ------------------------------ */
  const unknownText = new File([new TextEncoder().encode("just some text")], "file.quantum");
  const routed = await routeForFile(unknownText);
  check("unknown extension routes text-ish content to text",
    routed.toolId === "extract-text", `got ${routed.toolId} (${routed.note})`);

  // a binary blob with an unknown extension + small size: the extension
  // fallback path (not the sniff path) must pick the text tool
  const unknownBinary = new File([new Uint8Array(24)], "blob.quark");
  const extFallbackRoute = await routeForFile(unknownBinary);
  check("unknown extension falls back to text for small files",
    extFallbackRoute.toolId === "extract-text" && /fallback/.test(extFallbackRoute.note),
    `got ${extFallbackRoute.toolId} (${extFallbackRoute.note})`);

  /* ---- image: OCR consent gate, WebGPU gate ---------------------------- */
  const img = new File([new Uint8Array([137, 80, 78, 71])], "shot.png");
  let imgRejected = false;
  try { await extractImage(img, { onConsentRequired: async () => true }); }
  catch (e) { imgRejected = /WebGPU|OCR is unavailable/i.test(e.message); }
  check("image tool: OCR is refused before loading the engine without WebGPU", imgRejected);

  let consentedRejected = false;
  try { await extractImage(img, { onConsentRequired: async () => false }); }
  catch (e) { consentedRejected = /OCR was not allowed/i.test(e.message); }
  check("image tool: OCR refuses to run without caller consent", consentedRejected);

  let progressEvents = 0;
  try {
    await extractImage(img, {
      onConsentRequired: async () => true,
      onProgress: () => { progressEvents += 1; },
    });
  } catch {}
  check("image tool: progress events fire through the real consent path", progressEvents >= 2, `got ${progressEvents}`);

  const gpuInfo = await detectWebGpu();
  check("detectWebGpu reports the missing-WebGPU reason in headless Node",
    gpuInfo.supported === false && /WebGPU/.test(gpuInfo.reason));

  /* ---- path-traversal gates (pure resolver) ------------------------------ */
  const ROOT = path.resolve(__dirname);
  const traversalCases = [
    ["tools/clawpdf/../officeParser/dist/officeparser.browser.slim.mjs", 403],
    ["tools/clawpdf/dist/../../server.js", 403],
    ["tools/clawpdf/dist/%2e%2e/%2e%2e/server.js", 403],
    ["../server.js", 403],
    ["js/extract.js", 200],
    ["/js/extract.js", 200], // leading slash/path is normalized
    ["js/../js/extract.js", 403],
    ["TOOLS/clawpdf/dist/browser.js", 404], // case variation must not serve
    ["tools/clawpdf/dist/browser.js", 200],
    ["tools/clawpdf/LICENSE", 404],          // not in the allowlist
    ["tools/officeParser/dist/officeparser.browser.slim.mjs", 200],
    ["tools/litert-ocr/NOTICE", 404],
    ["js/../app.js", 403],
    ["app.js", 200],
    ["templates/../app.js", 403],
    ["LICENSE", 404],
    ["server.js", 404],
    ["js/extract-queue.js", 200],
  ];
  for (const [requested, expected] of traversalCases) {
    const result = resolveStaticPath(ROOT, decoded(requested));
    check(`static resolver "${requested}" → ${expected}`, result.status === expected, `got ${result.status}`);
  }
  // null-byte and undecodable paths are 400
  const nullByte = resolveStaticPath(ROOT, "js/extract\0.js");
  check("null byte in the path is rejected (400 or 404)", nullByte.status === 400 || nullByte.status === 404, `got ${nullByte.status}`);
  // traversal via backslash on case-insensitive FS
  const backSlash = resolveStaticPath(ROOT, "js\\..\\app.js");
  check("backslash traversal is normalized to a 403", backSlash.status === 403, `got ${backSlash.status}`);

  // symlink escape — a symlink inside tools/ must not smuggle a file from outside
  {
    const tmp = path.join(__dirname, ".tmp-traversal-test");
    const root = path.join(tmp, "root");
    const toolsDir = path.join(root, "tools", "clawpdf", "dist");
    fs.mkdirSync(toolsDir, { recursive: true });
    const secret = path.join(tmp, "secret.txt");
    fs.writeFileSync(secret, "secret");
    fs.symlinkSync(secret, path.join(toolsDir, "evil.js"));
    const symlinked = resolveStaticPath(root, "tools/clawpdf/dist/evil.js");
    check("symlink inside tools/ cannot escape the root", symlinked.status === 403, `got ${symlinked.status}`);
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  /* ---- real end-to-end runs --------------------------------------------- */
  if (fs.existsSync(TEMPLATE_PDF)) {
    const bytes = fs.readFileSync(TEMPLATE_PDF);
    const pdf = new File([bytes], "academic-cv.pdf", { type: "application/pdf" });
    const pdfResult = await extractPdf(pdf, { maxPages: 2, maxChars: 5000 });
    check("PDF end-to-end extracts text from a real template PDF",
      pdfResult.text.length > 50 && pdfResult.kind === "md");
    check("PDF result is honest about pages processed and budget",
      pdfResult.meta.pagesProcessed >= 1 && pdfResult.meta.totalBytes === pdf.size);
    check("PDF envelope carries the uniform {tool,bytes,chars,truncated,fallback} shape",
      pdfResult.meta.tool === "extract-pdf" && typeof pdfResult.meta.bytes === "number" &&
        typeof pdfResult.meta.chars === "number" && typeof pdfResult.meta.truncated === "boolean" &&
        "fallback" in pdfResult.meta);
  }

  if (fs.existsSync(TEMPLATE_DOCX)) {
    const bytes = fs.readFileSync(TEMPLATE_DOCX);
    const docx = new File([bytes], "academic-cv.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    const officeResult = await extractOffice(docx, { maxChars: 5000 });
    check("DOCX end-to-end renders text from a real template document",
      officeResult.text.length > 20 && officeResult.kind === "txt");
    check("DOCX result reports honest bytes and truncation",
      officeResult.meta.totalBytes === docx.size && officeResult.meta.truncated === false);
    check("DOCX envelope carries the uniform shape",
      officeResult.meta.tool === "extract-office" && typeof officeResult.meta.bytes === "number" &&
        typeof officeResult.meta.chars === "number" && "fallback" in officeResult.meta);
  }

  /* ---- report ----------------------------------------------------------- */
  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) {
    console.log("failures: " + fails.join("; "));
    process.exit(1);
  }
}

function decoded(name) {
  try { return decodeURIComponent(name); } catch { return name; }
}

main().catch((err) => {
  console.error("unhandled test error:", err);
  process.exit(1);
});
