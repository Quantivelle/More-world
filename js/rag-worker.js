import { chunkText, topK, VERSION } from './rag-core.js';
import { BM25 } from './rag-bm25.js';
import { readFile, writeFile, rowsFor } from './rag-store.js';
let extractor;
let offline = false;
let mode = 'keyword';
function status(state, message) { self.postMessage({ type: 'model-status', state, message }); }
async function embedUnsafe(text) {
  if (mode !== 'semantic') throw new Error('Embedding is disabled in Keyword Search mode');
  if (!extractor) {
    status('loading', 'Preparing embedding model (checking local files and browser cache)…');
    const { pipeline, env } = await import('../tools/transformers/dist/transformers.min.js');
    env.allowLocalModels = true;
    env.allowRemoteModels = !offline;
    env.useBrowserCache = typeof caches !== 'undefined';
    env.remoteHost = 'https://huggingface.co/';
    const modelDirectory = '../models/';
    env.localModelPath = new URL(modelDirectory, import.meta.url).href;
    const wasmDirectory = '../tools/transformers/dist/';
    env.backends.onnx.wasm.wasmPaths = new URL(wasmDirectory, import.meta.url).href;
    env.backends.onnx.wasm.numThreads = 1;
    try {
      extractor = await pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', {
        quantized: true,
        progress_callback: progress => {
          if (progress.status === 'download' || progress.status === 'progress') {
            // Transfers can be local, cached, or remote. Do not claim a cache hit is a download.
            const percent = Number.isFinite(progress.progress) ? ` ${Math.floor(progress.progress)}%` : '';
            status('loading', `Loading embedding model (~25MB on first download)…${percent}`);
          }
        },
      });
      status('ready', 'Embedding model ready');
    } catch (error) {
      status('error', 'Embedding model unavailable. Check your connection or install the local model files (see docs/browser-rag.md).');
      throw error;
    }
  }
  const output = await extractor(text, { pooling: 'mean', normalize: true });
  return new Float32Array(output.data);
}
async function embed(text) {
  try { return await embedUnsafe(text); }
  catch (error) { error.semanticFailure = true; throw error; }
}
async function index(file) {
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(file.text))))
    .map(n => n.toString(16).padStart(2, '0')).join('');
  const id = `${mode === 'semantic' ? VERSION : 'bm25-500-50-v1'}:${hash}`;
  if (!await readFile(id)) {
    const rows = [];
    for (const [i, text] of chunkText(file.text).entries()) {
      rows.push({ id: `${id}:${i}`, fileId: id, text, ...(mode === 'semantic' ? { vector: await embed(text) } : {}) });
    }
    await writeFile({ id, chars: file.text.length }, rows);
  }
  return { id, name: file.name, chars: file.text.length };
}
async function handle({ type, payload }) {
  if (type === 'configure') {
    offline = payload.offline === true;
    mode = payload.mode === 'semantic' ? 'semantic' : 'keyword';
    return;
  }
  if (type === 'index') return index(payload);
  if (type === 'retrieve') {
    if (mode === 'keyword') {
      const rows = [];
      for (const file of payload.files) {
        rows.push(...(await rowsFor(file.id)).map(r => ({ ...r, fileName: file.name })));
      }
      // Scoped to this request; release postings after retrieval instead of retaining every chat.
      return new BM25(rows).search(payload.query, 5);
    }
    const query = await embed(payload.query);
    let best = [];
    for (const file of payload.files) {
      const rows = (await rowsFor(file.id)).map(r => ({ ...r, fileName: file.name }));
      best = topK(query, [...best, ...rows]);
    }
    return best.map(({ vector, ...row }) => row);
  }
  if (type === 'synthesis-texts') {
    const texts = [], emptyFiles = [], sampledFiles = [];
    let total = 0, selected = 0;
    const vector = !payload.exhaustive && mode === 'semantic' ? await embed(payload.query) : null;
    for (const file of payload.files) {
      const rows = await rowsFor(file.id);
      total += rows.length;
      let matches = payload.exhaustive ? rows : mode === 'keyword'
        ? new BM25(rows).search(payload.query, 10) : topK(vector, rows, 10);
      // Broad summaries often contain no literal terms from a document. Include a
      // bounded, evenly-spaced sample rather than failing the entire synthesis.
      if (!matches.length && rows.length && !payload.exhaustive) {
        const count = Math.min(10, rows.length);
        matches = Array.from({ length: count }, (_, i) => rows[count === 1 ? 0 : Math.floor(i * (rows.length - 1) / (count - 1))]);
        sampledFiles.push(file.name);
      }
      selected += matches.length;
      if (!matches.length) emptyFiles.push(file.name);
      // Restore source order after relevance selection for coherent extraction.
      matches.sort((a, b) => Number(a.id.split(':').at(-1)) - Number(b.id.split(':').at(-1)));
      for (const row of matches) texts.push(`[${file.name}] ${row.text}`);
    }
    if (!texts.length) throw new Error('No relevant file chunks found. Ask to "read every single word" to bypass relevance filtering.');
    return { texts, selected, total, emptyFiles, sampledFiles };
  }
  if (type === 'texts') {
    const texts = [];
    for (const file of payload.files) {
      for (const row of await rowsFor(file.id)) texts.push(`[${file.name}] ${row.text}`);
    }
    return texts;
  }
  if (type === 'batches') {
    const batches = []; let batch = '';
    for (const file of payload.files) {
      for (const row of await rowsFor(file.id)) {
        const text = `\n[${file.name}] ${row.text}`;
        if (batch.length + text.length > 10000) { batches.push(batch); batch = ''; }
        batch += text;
      }
    }
    if (batch) batches.push(batch);
    return batches;
  }
  throw new Error('Unknown RAG operation');
}
// Serialize inference: low-memory devices must never load parallel sessions.
let queue = Promise.resolve();
self.onmessage = ({ data }) => {
  queue = queue.then(async () => {
    try { self.postMessage({ id: data.id, result: await handle(data) }); }
    catch (error) {
      if (error.semanticFailure && mode === 'semantic') {
        mode = 'keyword'; extractor = null;
        self.postMessage({ type: 'mode-change', mode, message: 'Semantic search unavailable. Using local Keyword Search; no file text is sent without retrieval.' });
        try { self.postMessage({ id: data.id, result: await handle(data) }); return; }
        catch (fallbackError) { error = fallbackError; }
      }
      const message = `Local retrieval failed: ${error.message}. ${mode === 'semantic' ? 'Check your connection or locally installed MiniLM model assets' : 'Check browser storage availability'} (docs/browser-rag.md).`;
      status('error', message);
      self.postMessage({ id: data.id, error: message });
    }
  });
};
