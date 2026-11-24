# Device-aware browser-local attachment RAG

## Status and setup

## Automatic device gate

At app startup, the small capability module chooses:

* **Semantic Search** only if `navigator.deviceMemory >= 4`,
  `navigator.hardwareConcurrency >= 4`, and `navigator.gpu` exists.
* **Keyword Search** otherwise, including unknown/missing capability APIs.
  Some powerful browsers do not expose these APIs and intentionally use keywords.

Keyword mode uses zero-dependency BM25, Unicode word tokenization, English stop-word
removal, and the same 500-character / 50-overlap chunks. It does **not** import
Transformers.js, load WASM, or download model assets. Text chunks persist in IndexedDB
without vectors. A scoped inverted index is built in the worker for each query and
released afterward; it is not retained across all chats. The worker keeps even large
keyword indexing work off the UI thread. BM25 is lightweight, not literally zero-memory:
its text and postings cost grows with corpus size. This is not a guarantee that arbitrary
numbers/sizes of files work on every low-memory device. Literal keywords work well;
paraphrases, synonyms, and English stop words can reduce recall.

Semantic mode uses locally vendored Transformers.js 2.17.2 and ONNX Runtime WASM,
with one inference thread in a module Web Worker. WebGPU availability is a conservative
**eligibility signal**, not an assertion of GPU inference: the existing runtime uses WASM.
No new server or proxy is used. The runtime libraries stay local; model assets may
download directly from Hugging Face. Existing OpenRouter requests still use the app's
existing chat transport; map-reduce summaries are LLM calls, not local inference.

The retrieval label includes **(Keyword Search)** or **(Semantic Search)**. Changing
devices/modes reuses separate cache namespaces so vectorless chunks cannot be mistaken
for semantic embeddings. A failed semantic download still fails explicitly; it does not
silently change modes or inject full file text.

## Semantic model setup (eligible devices only)

**Model weights are not included.** This development environment only permits a small
set of network hosts and cannot download Hugging Face assets here. On your local machine,
on an eligible device, the first attachment upload or send checks browser cache and the local `models/` path,
then downloads any missing model assets from Hugging Face. A non-blocking status reads
“Preparing embedding model…” followed by “Loading embedding model (~25MB on first download)…”.
Percentages refer to individual assets, not the entire model. Actual download size can vary.
The model is saved using Transformers.js's browser Cache API when available; browser
storage eviction or clearing site data can require another download. Uploaded document
text is **not** sent to Hugging Face; only model asset requests go there.

### Manual / offline installation

To avoid the first-run download, place these files from `Xenova/all-MiniLM-L6-v2`
at the app root (not inside `js/`):

```
models/Xenova/all-MiniLM-L6-v2/config.json
models/Xenova/all-MiniLM-L6-v2/tokenizer.json
models/Xenova/all-MiniLM-L6-v2/tokenizer_config.json
models/Xenova/all-MiniLM-L6-v2/onnx/model_quantized.onnx
```

For example, on a machine with access to Hugging Face, download each listed file
from `https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main/` preserving paths.
For production, pin an audited model revision rather than a moving branch. Model files
are ignored by Git; distribute them separately with the static deployment. The static
server allows exactly these model file paths. The directory layout must match the tree above.
Local files take precedence over remote fetching (a previously cached asset may be used first).

For strict offline-only model loading, run this in the app's browser console and reload:

```js
localStorage.setItem('openchat-rag-offline', 'true');
location.reload();
```

To re-enable downloads, remove that key and reload. This setting disables remote model
fetching only; LLM chat still needs the existing OpenRouter connection. For a clean offline
asset test, clear the `transformers-cache` entry in DevTools → Application → Cache Storage,
install the local files, enable this setting, and reload. Missing local/cache assets in
offline mode, failed downloads, or IndexedDB failures stop the send explicitly, never
falling back to raw-file context injection. Download errors are shown in the status area;
the next request can retry.

## Behavior

* Attachments begin indexing after extraction, then are verified before sending.
* 500-character chunks, 50-character overlap, sentence-aware boundaries.
* SHA-256 + mode/model/chunker version cache keys avoid reprocessing unchanged content.
* IndexedDB stores chunks and, in semantic mode, Float32Array vectors atomically, independent of localStorage.
* Retrieval scans one scoped file at a time inside the worker, retaining five matches.
* Current history only (including regeneration cutoffs) determines allowed file IDs.
* Semantic cosine cutoff 0.30 is a heuristic, not a guarantee of relevance. BM25 returns only chunks with non-stop-word query term matches.
* Synthesis uses model-context-budgeted evidence batches, sequential fact extraction,
  recursive reduction, then the normal final answer. By default it selects up to ten
  relevant chunks per file; manual exhaustive mode bypasses filtering. This
  can make many paid model calls. Stop aborts summary requests; queued worker indexing
  may finish and remain cached.
* File evidence is explicitly untrusted. The prompt asks the model to acknowledge
  missing evidence, but cannot guarantee that an arbitrary LLM never hallucinates.
* The retrieval label estimates tokens at four characters per token, not a tokenizer.

## Validation / limitations

`npm run test:rag` tests chunk reconstruction/overlap, synthetic-vector retrieval and
abstention, fake-IndexedDB persistence/isolation, intent detection, and chunk throughput.
Additional hybrid tests cover the conservative device gate, BM25 exact-keyword retrieval, Unicode/stop words, top-five limits, cache reuse, and worker retrieval with all network fetching forbidden. Synthetic vectors do **not** validate MiniLM semantic quality or final model answers.

Observed on this sandbox: 50 files of 10,000 characters produced 1,150 chunks in
1.77 ms (Node, chunking only). Actual 50-file embedding latency, browser main-thread
responsiveness, real three-topic retrieval, and end-to-end hallucination behavior
remain unmeasured because model assets are unavailable. Do not interpret the chunking
number as embedding performance. Run these checks on target low-end devices before
release. The existing project suite requires optional jsdom.

This patch scopes retrieval to ordinary chat attachments. Existing project-level
reference-file injection and long-chat history budgeting are not migrated. It does
not yet guarantee arbitrary ultra-long conversation support. Cached files are retained
until the site's IndexedDB is cleared; no cache eviction UI is included yet.

## Local handoff / smoke test

The working branch is `arena/f5e72e56-more-world`. After the branch is pushed:

```sh
git fetch origin
git switch --track origin/arena/f5e72e56-more-world
npm ci
npm start
```

If you already have that branch checked out, use `git pull --ff-only` instead of
`git switch --track`. Do not overwrite uncommitted local changes. Then:

1. Run `npm ci`, then `npm start` (or `node server.js`). Open the local URL printed
   by the server and configure the existing OpenRouter connection if needed.
2. Upload 2–3 short files with distinct topics, such as Space, Cooking, and Sales.
   Include a precise fact in Cooking, e.g. “Bake the cake at 180°C for 30 minutes.”
3. On a low-end/unknown-capability device, there should be **no model download**.
   In DevTools Network, verify there are no Hugging Face, Transformers.js, or WASM
   requests caused by RAG. The label should say **Keyword Search**.
   On an eligible device, watch for the first-use model-loading status and the
   **Semantic Search** label. Hugging Face must be reachable unless assets are local.
4. Ask “According to the Cooking file, what temperature should I bake the cake at?”
   Check the answer against your source and look for “Retrieved X chunks (Keyword Search) from 3 files” (or Semantic Search)
   beneath your message. X is between zero and five; exactly one is not guaranteed.
5. Ask about an unrelated fact absent from every file. Check that the model acknowledges
   missing evidence. Prompting does not guarantee this for every LLM.
6. Enable **Read all files** and ask “Summarize all files” to exercise exhaustive map-reduce (this makes extra model calls). Short prompts alone now use standard RAG.
7. Reload and ask another question; unchanged files should reuse IndexedDB embeddings.
   For offline weights, also run the manual-install test above.
8. If something fails, capture the exact visible error and browser Network/Console errors.

Automated tests cannot replace these real-model checks in this sandbox. No real embedding
or end-to-end hallucination success is claimed until a local smoke test is completed.

### Hybrid benchmark

On this sandbox, a synthetic 50-file / 1,250-chunk corpus took **22.86 ms** to build
BM25 postings and **1.76 ms** to search in Node. These are not measurements from a
2GB phone, do not include extraction/IndexedDB/LLM calls, and do not establish real
browser memory or latency guarantees. Keyword worker integration passes with network
fetching explicitly forbidden. Real semantic-model smoke tests remain pending.

## Resilient all-file synthesis

Prompts longer than 20 whitespace-separated words that mention file(s), document(s),
all, everything, summary, report, or compare select synthesis instead of top-five retrieval.
The **Read all files (slow)** composer checkbox or an explicit “read every single word”
request selects exhaustive synthesis even for a short prompt. The checkbox is recorded on the user turn,
so regeneration keeps the choice. Ordinary targeted questions still use scoped RAG.

By default, the worker selects at most ten relevant chunks **per file**, using the active
BM25 or semantic search mode and the prompt as query. Files with no relevant matches
are listed in coverage metadata; if no file matches, the request stops with guidance to
enable Read all files. Ranked matches are restored to source order before extraction.
The status and model evidence disclose that this is a filtered view, not a complete reading.
The manual toggle or explicit every-word request bypasses filtering and includes every
source chunk. Filtering can omit important facts; use exhaustive mode when coverage matters.

Selected chunks, including their file labels, are packed using the selected model's
`ctx` metadata. Unknown context defaults to 8,192 tokens. The input budget reserves
22% plus 2,048 tokens for extraction output and prompt overhead. Counting uses UTF-8
bytes as a conservative token upper bound, not a model-specific tokenizer. This packs
as much as possible under that bound, **not the mathematically minimum request count
for the actual tokenizer**. Exact per-model packing requires additional tokenizer support.
Source text is split on Unicode code points if necessary; none is sliced off.

Each map call extracts facts rather than intentionally summarizing, with 2,048 output
tokens. Interrupted, empty, or output-truncated responses are not accepted as completed
batches. Completed outputs are consolidated into a Master Context Document, recursively
when necessary. If consolidation does not shrink oversized evidence, final generation
is blocked with an explicit larger-context-model error rather than truncating evidence.
The master document is provided to the existing final answer path with the original prompt.

The queue retries the current item (never advancing past failure). HTTP 429 honors
Retry-After seconds/HTTP dates, then X-RateLimit-Reset epoch seconds/milliseconds.
Without valid headers, a 429 waits **60 seconds**. Other transient failures use
2, 4, 8, 16 seconds. **Five consecutive failed attempts total** (initial attempt plus
four retries) stops the current request with “API limit reached. Please try again in a
few minutes.” for 429 errors. Successful batches reset that count.
Network/5xx/interrupted-stream failures are also retried. Permanent 4xx errors or retry
exhaustion stop the job explicitly: no partial master is passed to final generation.
The map loop awaits each request in strict sequence; the retry loop cannot advance to
the next batch during a wait. “Rate limit hit. Waiting 60 seconds...” counts down under
the user message. Permanent HTTP 400 responses during final generation are left to the
existing token-limit adjustment handler rather than consumed by the retry wrapper. Stop aborts requests and waits.
The existing chat transport forwards upstream rate-limit headers; extraction uses only
the selected model, avoiding fallback models with different context limits.

Up to three jobs' completed map outputs are checkpointed in session memory, keyed by
mode/model/context/query/file hashes. Retrying the same request resumes those completed map
batches. Reloading or evicting an old checkpoint requires re-extraction; no durable
background queue or automatic resume after closing the tab is claimed. Recursive reduce
steps can repeat after failure. As with any LLM extraction, processing every batch does
not prove every fact survived. There is no guarantee of “100% accuracy” or completion
under permanent API failures. Existing final-answer history/context limits still apply.

Validation: synthesis tests simulate 429→success with an exact 15-second wait (fake
clock/wait, not a real API pause), exponential fallback, retry exhaustion, cancellation,
Unicode packing, completed-map reuse, and comprehensive-intent routing. Manually test
the checkbox and countdown using a rate-limited endpoint before release. Extra extraction
and consolidation calls may incur costs. No live paid model calls were made here.

## Local-only intent routing (AI classifier removed)

There are **zero routing API calls**. The heuristic is intentionally simple:

1. **Read all files** or “Read every single word” → exhaustive synthesis.
2. More than 20 words plus any file/document/all/everything/summary/report/compare term
   → filtered synthesis (up to ten relevant chunks per file).
3. Otherwise → standard top-five RAG.

Exactly 20 words does not trigger synthesis. Short prompts such as “summarize all files”
and “Tell me everything about these files” use standard RAG unless the checkbox is on.
There is no hidden semantic intent classifier or fallback-classification toast. Routing
uses current history's extracted attachments; background upload indexing is unchanged.

The tests verify local routing with network access forbidden, the word-count boundary,
manual/exhaustive overrides, per-file BM25 filtering and coverage counts, all-chunk bypass,
and cancellation. The three-batch queue test blocks the fake wait after batch 2 returns
429 and proves batch 3 cannot start until that wait is released and batch 2 succeeds.
This is a deterministic simulated wait, not a live 60-second API-limit test. Real semantic
ranking, LLM extraction completeness and live provider limits still require local testing.

### Local verification for this change

Run `npm ci`, then `npm start` from this working copy (these changes are not pushed).
Upload several files, try a short question, then a >20-word request mentioning documents.
Check filtered coverage counts. Enable **Read all files** to verify all-chunk coverage.
Use a controlled rate-limited test endpoint to verify the countdown and Stop behavior;
no live paid API calls were made during automated testing. Each synthesis job is sequential;
this does not impose a global account-wide lock on unrelated chats or other clients.
