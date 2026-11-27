> **Transport update:** The shipped browser entry now uses browser-owned provider keys and direct provider requests. See [client-providers.md](client-providers.md). Node proxy/native-fallback configuration below describes the retained legacy server path, not the default browser transport.
>
> **Current upload-path note:** the early sections below document the retained text-only RAG/index/synthesis pipeline and its historical automatic-extraction flow. New raw chat attachments are not indexed or extracted on upload; they use the model-directed JSON file agent described in the final “Agentic file tools (current raw-upload path)” section. That final section is authoritative for new chat attachments. Project files and older text-only snapshots may still use the extraction/RAG path.

# Device-aware browser-local attachment RAG

## Legacy text-only RAG status and setup

The device gate and model setup below apply to the retained keyword/semantic retrieval
pipeline for existing text/chunk data; they are not activated by uploading a new raw chat
attachment. The historical upload/index wording in this section refers only to callers of
that older pipeline. See the current file-agent contract at the end of this document.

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
for semantic embeddings. If semantic initialization/inference fails, the worker explicitly announces a switch to
Keyword Search and retries the local retrieval operation. It never injects full file text
into the prompt as a fallback. The visible mode label follows the effective worker mode.

## Semantic model setup (eligible devices only)

**Model weights are not included.** This development environment only permits a small
set of network hosts and cannot download Hugging Face assets here. For this retained
pipeline, a legacy caller requesting semantic indexing on an eligible device checks the
browser cache and local `models/` path, then downloads missing model assets from Hugging
Face. A non-blocking status reads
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
offline mode, failed downloads switch explicitly to keyword retrieval; IndexedDB failures still stop
the send with a visible retryable error, never falling back to raw-file context injection. Download errors are shown in the status area;
the next request can retry.

## Behavior

* For this retained path, existing extracted-text inputs are indexed and verified before sending; new raw chat attachments do not enter this pipeline automatically.
* 500-character chunks, 50-character overlap, sentence-aware boundaries.
* SHA-256 + mode/model/chunker version cache keys avoid reprocessing unchanged content.
* IndexedDB stores chunks and, in semantic mode, Float32Array vectors atomically, independent of localStorage.
* Retrieval scans one scoped file at a time inside the worker, retaining five matches.
* Current history only (including regeneration cutoffs) determines allowed file IDs.
* Semantic cosine cutoff 0.30 is a heuristic, not a guarantee of relevance. BM25 returns only chunks with non-stop-word query term matches.
* Synthesis processes one selected source chunk per request, with sequential fact extraction,
  recursive reduction, then the normal final answer. By default it selects up to ten
  relevant chunks per file; explicit every-word requests bypass filtering. This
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
release. jsdom is now a declared dev dependency so project and send-path integration tests run after npm ci.

The older automatic-indexing design documented in the sections above is not the active
new-upload path. New chat attachments use the model-directed file agent below; they do
not automatically enter the legacy chunk/embedding pipeline. Project references and
older text-only chat snapshots retain separate extraction/RAG paths. The file agent is
bounded and does not promise exhaustive reading or perfect reports.

## Current raw-chat attachment smoke test

Run `npm ci` and `npm start` from the current checkout, open the local HTTP URL, and
configure a provider key in the app. No branch-specific handoff is needed.

1. Create a small plain-text file with two or three distinct, verifiable facts and attach
   it to a new chat. Upload itself should store a local File/Blob reference; it should not
   display an automatic indexing or embedding-complete step.
2. Ask a question whose answer appears in the file. Compare the answer with the source,
   check the filename citation, and inspect the Agent Log for the file-agent actions the
   model actually requested. The protocol starts with metadata, not file contents; a
   model that cannot follow the JSON protocol may stop with a visible error.
3. Ask about a fact absent from the file. Verify the model does not treat a partial/no-match
   search as proof of absence; prompting is not a guarantee against hallucination.
4. Try a broad summary only with a small test file. The agent can store evidence and call
   `generate_report`, but the loop is capped at 256 steps and cannot guarantee full-source
   coverage. Check any partial-read/extraction notices and verify important statements.
5. In Network, confirm model requests go directly to the selected provider as described in
   [client-providers.md](client-providers.md). Do not expect a Keyword/Semantic Search label
   or automatic embedding download for a fresh raw chat attachment.
6. If something fails, capture the visible error and relevant browser Network/Console
   messages. Tests use mocked providers; no live-provider compliance or answer quality is
   claimed here.

The old keyword/semantic smoke procedure and benchmarks below describe the retained
text-only RAG path, not new raw chat uploads. They should be used only with an existing
legacy extracted-text/chunk fixture or where that specific path is still reachable.

### Hybrid benchmark

On this sandbox, a synthetic 50-file / 1,250-chunk corpus took **22.86 ms** to build
BM25 postings and **1.76 ms** to search in Node. These are not measurements from a
2GB phone, do not include extraction/IndexedDB/LLM calls, and do not establish real
browser memory or latency guarantees. Keyword worker integration passes with network
fetching explicitly forbidden. Real semantic-model smoke tests remain pending.

## Resilient all-file synthesis

Obvious synthesis prompts, including short requests such as “summarize all files”,
“compare all documents”, and “Tell me everything about these files”, select synthesis.
The >20-word document-term rule remains a fallback for longer prompts.
An explicit “read every single word” request selects exhaustive synthesis even for a short prompt.
The former composer checkbox and its stored-message override are no longer used. Ordinary targeted questions still use scoped RAG.

By default, the worker selects at most ten relevant chunks **per file**, using the active
BM25 or semantic search mode and the prompt as query. For a broad synthesis request with no query matches in a file, include up to ten
evenly spaced representative chunks from that file rather than stopping the entire job.
Sampled files and files without text are disclosed in coverage metadata. Ranked matches are restored to source order before extraction.
The status and model evidence disclose that this is a filtered view, not a complete reading.
An explicit every-word request bypasses filtering and includes every
source chunk. Filtering can omit important facts; use exhaustive mode when coverage matters.

Selected source chunks (normally 500 characters with 50-character overlap), including
their file labels, are sent **one at a time**. The map phase does not pack multiple source
chunks together even when they fit in a larger model window. An oversized single chunk
is split only if necessary for the selected model's input budget. This can create more
API calls and take substantially longer than packed batching.

The budget uses the selected model's `ctx` metadata (8,192 tokens when unknown),
reserving 22% plus 2,048 tokens for output/overhead. UTF-8 byte counts remain a conservative
token upper bound, not a model-specific tokenizer. Reduction still uses bounded packed
inputs when all extracted facts cannot fit in the final master document. No source text
is deliberately sliced off to fit; an unshrinkable oversized master fails explicitly.

Each map call extracts facts rather than intentionally summarizing, with 2,048 output
tokens. Interrupted, empty, or output-truncated responses are not accepted as completed
batches. Completed outputs are consolidated into a Master Context Document, recursively
when necessary. If consolidation does not shrink oversized evidence, final generation
is blocked with an explicit larger-context-model error rather than truncating evidence.
The master document is provided to the existing final answer path with the original prompt.

The queue retries the current item (never advancing past failure). HTTP 429 honors
Retry-After seconds/HTTP dates, then X-RateLimit-Reset epoch seconds/milliseconds.
When OpenRouter exhausts the native fallback chain, the sequential queue waits
**15 seconds** before retrying the same batch (or longer when rate-limit headers request
it). Three consecutive failed attempts total (initial plus two retries) stops explicitly.
Network/5xx/interrupted-stream failures use the same chain-level pause; there is no
per-model exponential-backoff loop. Permanent 4xx errors or retry
exhaustion stop the job explicitly: no partial master is passed to final generation.
The map loop awaits each request in strict sequence; the retry loop cannot advance to
the next batch during a wait. “API limit hit. Waiting 15s before retrying chunk X...” counts down under
the user message. Permanent HTTP 400 responses during final generation are left to the
existing token-limit adjustment handler rather than consumed by the retry wrapper. Stop aborts requests and waits.
The existing chat transport forwards upstream rate-limit headers; fallback candidates are restricted to models with context windows at least as large
as the selected model, avoiding smaller-context backups.

Up to three jobs' completed map outputs are checkpointed in session memory, keyed by
mode/chunk-strategy/model/context/query/file hashes. Retrying the same request resumes those completed map
batches. Reloading or evicting an old checkpoint requires re-extraction; no durable
background queue or automatic resume after closing the tab is claimed. Recursive reduce
steps can repeat after failure. As with any LLM extraction, processing every batch does
not prove every fact survived. There is no guarantee of “100% accuracy” or completion
under permanent API failures. Existing final-answer history/context limits still apply.

Validation: synthesis tests simulate 429→success with a simulated 15-second wait (fake
clock/wait, not a real API pause), header-aware chain retry, retry exhaustion, cancellation,
Unicode packing, completed-map reuse, and comprehensive-intent routing. Manually test
exhaustive prompts and the countdown using a rate-limited endpoint before release. Extra extraction
and consolidation calls may incur costs. No live paid model calls were made here.

## Local-only intent routing (AI classifier removed)

There are **zero routing API calls**. The heuristic is intentionally simple:

1. “Read every single word” → exhaustive synthesis.
2. An obvious summary/comparison/report/read request across files/documents/chapters,
   or a request to explain everything → filtered synthesis.
3. More than 20 words plus a file/document/all/everything/summary/report/compare term
   also selects filtered synthesis.
4. Otherwise → standard top-five RAG.

The length-only fallback requires more than 20 words, but explicit synthesis intent
works even on short prompts. There is no hidden semantic intent classifier or
fallback-classification toast. These rules describe the retained text-only RAG route;
new raw chat attachments use the file-agent protocol and are not automatically indexed
or routed through this classifier.

Automated tests for the retained route verify local routing with network access forbidden,
the word-count boundary, explicit every-word routing, per-file BM25 filtering, all-chunk
bypass, and cancellation. The three-batch queue test blocks a simulated wait after batch 2
returns 429 and proves batch 3 cannot start until batch 2 succeeds. This is not a live
15-second API-limit test. Real semantic ranking and LLM extraction completeness remain
unverified.

### Historical validation note

Older smoke instructions for uploading several files tested the former indexing and
map/reduce flow, not the current raw-upload path. Use the current file-agent smoke test
above for new attachments. Automated tests use mocks and do not establish live-provider
answer quality. Each retained synthesis job is sequential, not an account-wide lock across
unrelated chats or clients.


## Native OpenRouter model fallback

Chat generation and map/reduce extraction now send `models: [primary, backup, ...]`
instead of `model`. The existing server proxy forwards the validated list directly to
OpenRouter, which handles model-specific failover inside one request. The server no
longer loops over candidate models itself. The existing reasoning-parameter compatibility
retry and tool-round requests remain separate; this is not a promise of one upstream
request for an entire tool-assisted conversation.

Policy:

* The user's selected model stays first.
* Add one available **free** model, preferring a different provider. Backups must have
  a known context window at least as large as the primary, plus image/tool support when
  the request needs it. If no compatible free backup exists, the list can have one entry.
* A paid tertiary is **disabled by default**. To explicitly enable charges, set the server
  environment variable `OPENROUTER_PAID_FALLBACK_MODEL` to a currently available model ID
  whose pricing you have reviewed, then restart `npm start`. The model must be present
  in OpenRouter's catalog and pass the same compatibility checks. This variable is read
  from the process environment, not automatically from `.env`. No paid ID is hard-coded.
  A shorter compatible chain is used when candidates are unavailable. Arbitrary extra
  paid IDs supplied by a client are not accepted as backups.
* The catalog is cached for ten minutes. If it cannot be loaded, the explicit primary
  remains usable but no unverified backups are added. The regular model picker still
  lists only free models. Old clients that send `model` remain supported.

The browser sends at most one retryable batch at a time. If all candidates fail with a
transient error, the queue shows “API limit hit. Waiting 15s before retrying chunk X...”
and waits. Longer Retry-After/reset headers take precedence over the 15-second minimum.
Stop and session checkpoints still work. Permanent errors do not loop. Mid-stream errors
cannot reliably be failed over after a partial answer has begun; extraction detects
incomplete streams and the bounded job retry applies.

The answer label uses the model ID reported in streamed OpenRouter responses when
available, rather than continuing to label a fallback answer as the selected primary.
Native fallback cannot bypass account-wide rate limits, missing credit, or every provider
being down, and no “guaranteed report” or fixed paid price is claimed.

Tests use a local mock OpenRouter service: primary returns a simulated 429 internally,
secondary succeeds, and the proxy sends one `models` request, not separate per-model
requests. Another test exhausts the chain and verifies retry headers reach the browser.
The mock tests transport/routing mechanics; it does not prove live provider availability
or billing behavior. No real API key or paid request is used in the tests.


## Strict source-chunk sequencing

For each selected chunk, the map loop awaits the **entire streamed extraction**, validates
its finish reason and nonempty facts, stores the result, then announces
“Processed chunk X of Y...”. Only then can the next chunk begin. On a failed/truncated
stream the HTTP reader is cancelled and released before retry, so an abandoned stream
does not remain active while the next attempt starts. Map and reduce loops do not use
parallel API requests. This guarantee is per synthesis job, not an account-wide lock
across unrelated chats, tabs or users.

When the fallback chain fails, the job shows “API limit hit. Waiting 15s before retrying chunk X...” with a countdown (longer server retry headers still take precedence). It retries
the same chunk, never the next one. Stop remains available, and after three failed attempts
the job stops explicitly rather than retrying forever. Completed chunks are checkpointed
for retry in this session. All accepted facts form the Master Context Document used in
the final request alongside the original user prompt. Oversized masters still require
sequential consolidation under the context limit; no claim is made that LLM consolidation
preserves every fact perfectly.

The HTTP-boundary test holds the first mocked response stream open and verifies no second
map starts and no completion progress appears. It then finishes three responses, checks
maximum in-flight extraction count is one, and verifies the final request builder receives
all three fact sets plus the original prompt. A separate test checks stream cancellation
before a truncated extraction rejects. This tests pipeline/HTTP helpers, not a live browser
or provider. No paid API calls are made.

Sequential execution spaces requests by response duration but **does not eliminate rate
limits**, prevent all browser crashes, or guarantee complete factual reports. More small
requests can hit request-count limits sooner. Native fallback also cannot bypass shared
account quotas. Keep the retry UI and local smoke tests; this is not a guarantee of a
fixed 10–20-second runtime increase.


## Reliability repair and regression coverage

The recent pipeline audit fixed these concrete defects:

* Short all-file prompts previously went to snippet search; explicit synthesis intents
  now work without the removed checkbox or an AI classification request.
* Broad BM25 summaries could find zero shared words and fail entirely. They now use
  a disclosed representative sample (at most ten chunks per file); targeted question
  retrieval still abstains when there is no evidence, and exhaustive mode still includes
  all chunks. Sampling is not represented as full coverage.
* IndexedDB string IDs sorted chunk 10 before chunk 2. Reads now restore numeric
  source order for exhaustive extraction, not only for filtered matches.
* Stop previously left a queued indexing/search operation running. Send-path requests
  now pass the abort signal to the worker client; Stop terminates that worker and rejects
  its pending calls. A later request starts a fresh worker and can reuse saved chunks.
* Semantic model failures now announce a keyword fallback and update the visible mode.
  Model weights/inference are still unverified in this restricted environment.
* Oversized master documents used the same extract-only prompt in reduce calls and
  could never shrink. Reduction now uses a distinct consolidation prompt and still
  refuses an empty or unshrinkable result.
* Final output started at 131,072 tokens regardless of model context. It now starts
  within a smaller context-aware allowance, honors catalog output limits on the server,
  and can retry provider limits below 8,192. Detailed provider errors are no longer
  hidden by a generic message. Long answers still use existing continuation rounds.
* File-preparation failures now create a visible assistant error instead of only a
  fleeting toast, so the user can see the failure and retry.

`npm run test:all` includes a JSDOM composer/send integration test using the real keyword
worker message handler, fake IndexedDB, routing, synthesis, extraction-stream parser and
message builder. It attaches Cooking/Space text, verifies targeted evidence excludes the
other file, then submits “summarize all files” and checks both files' extracted facts reach
the final request and a reply renders. Network responses are mocked; dynamic browser
imports are bridged to the real Node modules because JSDOM lacks module workers. This
is broader send-path coverage, not a claim of live browser/model validation. Separate
regressions cover cancellation, numeric chunk order, consolidation and server output caps.


## Strict sequential blueprint repair

The map phase now explicitly uses an awaited `for` loop and an inner
`while (!success && retries < 3)` loop. A chunk becomes successful only after the
extraction HTTP helper has consumed the response until `reader.read().done === true`,
parsed SSE text, validated completion, and returned nonempty facts. The accepted facts
are checkpointed before the next map request. There is no asynchronous map or parallel
request fan-out in this loop.

Status text is “Processing chunk X of Y...”, then “Processed chunk X of Y...”.
Transient failures pause that same chunk for 15 seconds by default, honoring longer
Retry-After/reset instructions. After three failed attempts, status reads “Failed to
process chunk X after 3 attempts. Pausing.” and final generation is blocked. Stop and
permanent authentication/validation failures still exit promptly rather than repeating
requests that cannot succeed. The final status is “All chunks processed. Generating
final report...”. Cached map results still resume from the first incomplete chunk.

A proxy-side early-completion path was also removed for extraction requests: previously
finish_reason or [DONE] could trigger a response close after 25 ms. Requests marked
`extraction: true` now wait for the upstream transformed stream to reach EOF. They retain
a 120-second idle / five-minute total stream ceiling; timeout is an explicit retryable
SSE error, not successful completion. Normal interactive/tool streaming keeps its existing
logical-termination behavior for providers that leave sockets open after [DONE].

Regression tests cover a real local proxy held open *after* both stop and [DONE], an
extraction stream held open after logical completion, byte-by-byte UTF-8/SSE frames,
exactly three attempts on a failed second chunk, retained pending data, and the final
master containing all successful chunk facts. Mocked waits are not real provider tests.
Native `models` fallback remains catalog-validated; no retired IDs or automatic paid
backup is hard-coded. Sequential execution and failover still cannot guarantee freedom
from rate limits or perfect factual extraction.

## Browser multi-provider stream and retrieval diagnostics

Chat and fact extraction now share `js/rag-stream.js` for OpenAI-compatible SSE.
It handles CRLF/LF, fragmented UTF-8 and JSON frames, comments/usage-only frames,
`[DONE]` without a finish reason, or `finish_reason: stop` without `[DONE]`.
Fact extraction still waits for **network EOF** and rejects malformed JSON,
in-band errors, truncation, empty output and EOF without any completion marker.
An idle fact stream fails after 180 seconds. This does not treat an unexplained
socket close with partial text as success.

Browser fact calls are buffered and validated inside the provider chain. A
mid-stream extraction failure discards that provider's partial facts and tries
the same complete source batch on the next compatible provider. No next chunk
starts until the successful fact stream has fully closed. Normal interactive
chat is still streamed directly; it is not restarted after partial text.

Map and reduce payloads are capped at 6,000 UTF-8 bytes when Groq is primary or
an eligible fallback, otherwise 20,000 bytes, further bounded by the context
budget. Byte limits are conservative character limits. Source chunks remain
separate map requests; caps only split oversized inputs and never truncate.
Checkpoints include the effective budget so changing provider limits cannot
silently skip newly split batches. Fallbacks still require a compatible context
window; full chat history is not silently removed to force a small model to fit.

The existing three-attempt sequential queue retains a 15-second minimum wait,
not five seconds, and honors longer provider Retry-After values even when the
browser chain is exhausted. Chunk errors now include the failing chunk number,
underlying error/status and stage. Provider switches are logged with source,
destination and failure category/status, without keys or document content.
Gemini messages merge system instructions/evidence at the top and combine
adjacent same-role turns, preserving text/image parts and conversational order.

Targeted retrieval uses the top five **relevant** chunks; fewer than five are
returned when fewer matches exist. Unrelated chunks are not added to meet a
numeric quota. Hover the turn's retrieval status for source names, chunk IDs,
scores and full retrieved text. This diagnostic is stored locally with the
turn, not sent to a logging service. Worker indexing/retrieval failures appear
as visible stage-specific errors. Evidence is labeled untrusted and the system
instruction requires context-only answers or “I don't know.” Prompting cannot
guarantee that every live model obeys this instruction.

Regression coverage includes three uploaded-file envelopes through the real
keyword worker/store and report path, Batch 2 HTTP 429 fallback before Batch 3,
partial-stream fallback without partial facts, native Gemini role normalization,
Unicode batch limits, and stalled/malformed/marker variants. Upload envelopes and
provider replies are mocked in these integrations; no live-provider comprehension,
50-file real-browser performance, or perfect extraction claim is implied.

## Disk-backed adaptive synthesis (staged chat uploads)

New non-image chat uploads are staged **serially**. UTF-8 text/code/CSV/JSON files
are decoded in 64 KiB reads and saved as segment records in the existing
`openchat-rag` database. Chat history retains `sourceId`, name, size and character
count, not raw text. PDFs/Office documents still use their existing extractor
(one file at a time); its output is spooled and released. Those parsers may
materialize a whole file internally. A truncated extractor result is explicitly
marked and blocks full synthesis. Images retain the existing preview/OCR path.
Legacy chats/project attachments keep their prior representation and routing;
this change does not make pre-existing in-memory material disappear.

For staged uploads a five-output-token, temperature-zero provider request returns
exactly `FULL` or `SPECIFIC`. This replaces keyword routing on that path. Invalid
or failed classification is a visible error, not a silent guess. It consumes API
quota. The existing local classifier remains for legacy/non-browser callers.

FULL reads every staged source range (not only ten search hits). The input budget
is 70% of the active model's advertised context, less 4,096 units and a conservative
query/JSON reserve. UTF-8 bytes are used as a conservative token upper bound;
JSON escape expansion is reserved too. This is not an exact model tokenizer. A 1 MB payload ceiling bounds application
buffers even for very large context models. The original 500-character retrieval
index chunks are not used as map batches on this path.

A job starts with the selected eligible model, rotates OpenRouter → Groq → Gemini
at ten completed map/reduce requests on a provider, and switches immediately on
failure. Missing providers are skipped. Selected IDs come from eligible fetched
catalogs, preferring Groq instant and Gemini Flash; no retired OpenRouter ID is
invented. Routing preferences do not guarantee billing eligibility. The job's
active model/count is checkpointed after successful maps. Normal chat choices
are not overwritten. This is load distribution, **not** a way to bypass provider
quotas or an unlimited-service guarantee.

On a switch the next attempt reads the **same uncommitted source offset** using
the new model budget. Completed ranges are never re-chunked or discarded. Each
fact record is persisted before advancing the source offset; failures do not
advance it. Up to three provider attempts occur per range. Switching to a
different provider is immediate; retrying the same provider keeps the existing
15-second minimum wait. Exhaustion blocks final generation and shows the file
and offset. The UI shows file count, source-range progress and active model; a
range-based progress bar does not promise a fixed chunk count when sizes change.

Map facts and source-range coverage live in IndexedDB. Repeating an interrupted
identical prompt in the same turn/job can resume committed maps. Hierarchical
reduction also reads/writes bounded disk segments instead of joining all facts
in RAM. Reductions that do not shrink are errors, not truncation. Reduction passes
may be repeated after reload; they are not fully resumable. The final bounded
master is passed to the synthesis model without changing the saved manual choice.
The existing full conversation/system prompt is still included in final requests,
so a very long conversation can independently exceed a provider's context limit.

SPECIFIC scans staged segments through the existing worker sequentially and keeps
only the best five candidate matches. BM25 scores are local to each segment,
so cross-segment ranking is approximate, not a global-index relevance guarantee.
Raw document segments are never padded into model context to meet a quota.

### Capacity and honesty

There is no guaranteed 200 MB total browser memory ceiling: `performance.memory`
is browser-specific, incomplete, and not available in this Node test environment.
Tests verify bounded source reads/payloads and serial calls with 50 synthetic files;
they do not load 50 real 67 MB PDFs or measure a real browser heap. Browser parsers,
IndexedDB implementations, Blob storage and worker allocations can exceed the
application buffers. A single text source is limited to 500 MB; disk quota,
eviction, device capacity, provider quotas, and model output limits still apply.

Large source/fact records consume persistent storage until site data is cleared;
normal clear-history preserves RAG caches as before. Jobs are same-origin,
provider-independent and not synchronized across devices. Do not promise zero
loss: source-range coverage proves input was submitted, not that a model extracted
every fact or that semantic reduction preserved all details. Keep original files
and verify critical reports against them. Changing deployment origins separates
browser storage; a chat export with source references does not embed the raw source.

## Agentic file tools (current raw-upload path)

**This supersedes automatic staging/classification for new chat uploads described
above.** Upload stores a raw File/Blob reference and metadata only; there are no
FileReader calls, extraction, staging, chunking or embedding calls in the picker.
Raw attachments persist in `openchat-attachment-files`, with per-attachment IDs.
Only those IDs in the current chat/history are exposed. Restored older attachments
with available raw handles also use the agent; older text-only snapshots retain
local legacy routing. There is no intent-classification API call in the app path.
Static module imports at boot do not read uploaded file content.

The first model turn includes ordinary system/history context, a metadata manifest
and `FILE_AGENT_PROMPT`. The portable tool protocol is **one JSON object with
`action` and `arguments` per turn**, not provider-native function calling. The
allowlisted dispatcher never evaluates code, fetches model-supplied URLs, or reads
arbitrary local paths. Invalid protocol responses get at most three correction
attempts; models unable to follow JSON protocol produce a visible error.

Tools run serially, only when requested by the model:

* `read_file_chunk(file_id, start_byte, end_byte)` accepts end-exclusive UTF-8 byte
  ranges up to 8,000 bytes (plus up to three bytes to complete a UTF-8 character).
  Continue from returned `next_byte`; arbitrary mid-codepoint offsets are rejected.
* Text/code/CSV files use real source bytes, with no whole-file text buffer.
  PDF/Office/image inputs are different: arbitrary compressed byte slices cannot
  be parsed. A whole-document, on-demand extraction is allowed only below 5 MiB,
  with existing parser caps and OCR consent. Returned ranges then refer to
  **extracted UTF-8 bytes**, not original PDF bytes. Partial/scanned/capped results
  are labeled. Larger documents return a split/export-to-text error. Smaller byte
  requests cannot bypass a parser that needs the whole document. One extracted
  document is cached at a time, not all uploaded document texts.
* `search_files(query, cursor?)` lazily reads/indexes through the existing worker,
  scanning at most 512 KiB per call and retaining five relevant candidate chunks.
  `partial` and `next_cursor` require the model to continue when more coverage is
  needed. No matches does not prove absence in unscanned ranges. BM25 scores are
  segment-local; search near segment boundaries and semantic recall are not
  guaranteed. Each uploaded file remains scoped to this conversation.
* `store_fact(fact, file_id)` requires prior observed text from that file and saves
  a cited fact in provider-independent `openchat-rag` IndexedDB. Notes are at most
  2,000 characters, 500 facts per job. This validates provenance IDs, not the truth
  of a model-authored fact.
* `generate_report()` explicitly reads all stored facts and performs bounded
  hierarchical consolidation when needed. A missing fact row or non-converging
  reduction returns a tool error. Reports append mechanically tracked incomplete
  file-coverage/extraction notices outside the model's control. The tool returns
  the final report; ordinary specific answers use an `answer` action after a
  read/search. These tools do not prove every source fact reached the report.

A failed chunk/tool read becomes a structured observation in the next model
turn. The model may try a smaller valid range or disclose a limitation. Responses
from providers are fully consumed/validated before tool execution. HTTP 429 and
failed agent streams retry the same turn on compatible fallbacks, without adding
provider status to model messages. Provider status may still be shown to the
human. All-provider exhaustion is a visible stop, not an infinite loop.

Stop aborts requests; worker requests carry the same AbortSignal. The loop is
limited to 256 steps, three identical failed calls and three malformed replies.
Tool observations use an eight-message working window while original conversation
context stays intact; important notes must be stored. Facts remain in IndexedDB
on pause, but automatic end-to-end job resume is not implemented. The UI retains
up to 200 Agent Log entries with tool names/file ranges/counts, not raw document
text. Temporary fact records follow the existing RAG cache retention policy;
use Settings → Data Management → Uploaded files and indexes (or delete all local data)
to clear them. Chat exports do not contain raw attached files.

Tests mock the model's tool decisions and provider replies. Coverage includes no
upload-time reads/extraction/classification, oversized-range correction, 429
fallback during an agent turn, observed-evidence gating, durable facts, lazy
search, stop/repeated-error bounds, and mechanically disclosed partial coverage.
No live-provider tool compliance, real-browser large-file memory ceiling, native
PDF random access, unlimited processing or perfect report accuracy is claimed.

Editing/regenerating browser chats also restores raw handles without re-extracting
attachments. A finished agent turn is not automatically restarted by the legacy
long-document continuation loop; an unfinished generated format pauses with a
request to shorten/regenerate rather than multiplying the agent step budget.

## Local data removal

Settings → Data Management separates conversation, file, project, task, memory,
provider-key, and web-search cleanup. “Uploaded files and indexes” removes raw chat and
project file copies, local extracted file text and RAG chunks/facts; it removes file
references from chats but keeps chat text and prior assistant replies. “Chats and
artifacts” removes conversation history and chat attachments while keeping projects,
tasks, memory, and provider keys. Deleting projects removes their instructions and
project files but keeps project chats as regular chats. The full local reset also clears
provider keys/catalogs and, when reachable, the same-origin search-service count,
permissions, feedback, and result cache. These actions cannot remove exported files or
information already sent to model/search providers. Close other OpenChat tabs if an
IndexedDB operation is blocked; the UI reports storage failures rather than claiming a
successful full deletion.
