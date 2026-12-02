# Browser-owned providers and state

## Run locally

Serve the repository on a trusted static HTTP(S) origin, then open `index.html`.
`npm ci && npm start` serves the app and its same-origin keyless web-search service for
development, **without setting any model API keys**. An ordinary static host can serve
the app for direct-provider chat and limited browser-direct Wikimedia search. The shipped HTML loads
`js/client-runtime.js` before `app.js`; model requests go directly to the browser-selected
provider. The legacy Node chat proxy remains for older clients/tests, but the new browser
path does not use its model credentials, chat proxy, or native fallback configuration.

Opening a file via `file://` is not a supported full-feature deployment: browsers restrict
module workers, module fetches, static templates and storage for opaque/file origins.
The classic-script onboarding can explain this, but use localhost/HTTPS for file extraction. Browser
CORS support at each provider must permit the app origin. CORS restrictions cannot be
bypassed by client JavaScript and have not been tested live in this sandbox.

## First run / key settings

On a new browser profile, a dismissible onboarding dialog asks for:

* OpenRouter: https://openrouter.ai/keys
* Groq: https://console.groq.com/keys
* Google Gemini: https://aistudio.google.com/apikey

Sending is blocked until all three fields contain at least 12 non-space characters.
This is a **format check, not proof the credentials are valid**. Providers authenticate
on actual catalog/completion requests; errors are visible. Saving refreshes the model
catalog. Reloading retains keys. Settings → Provider API keys → Manage masked keys
reopens password fields for replacement. Browsing remains possible without sending.

Keys are stored separately at `localStorage['openchat.keys']`. They are not included in
chat exports or the IndexedDB chat snapshot and are sent only to the matching provider's
HTTPS Authorization header. They never go to `/api/chat` or the app's Node server.
**localStorage is not encryption**: same-origin scripts, XSS, browser extensions, and
people with access to the browser profile may read it. Use a trusted host/device and
restrict provider key spending. Never upload real keys to Git or share browser exports
that contain localStorage dumps. Provider use may incur charges, including fallback use.

## Models and fallback

Catalogs come directly from OpenRouter and Groq's `/models` endpoints and Gemini's
native `https://generativelanguage.googleapis.com/v1beta/models` endpoint (including
all pagination). Gemini catalog authentication uses the `x-goog-api-key` header, never
a URL query key. Completion requests still use the OpenAI-compatible
`https://generativelanguage.googleapis.com/v1beta/openai` base and strip `models/`
from native catalog names. `localStorage['openchat.modelCatalog.v1']` caches model
metadata (not keys). Cached entries load immediately while a background boot refresh
updates the picker. Failed provider refreshes retain their cached entries; storage quota
errors do not prevent fetching. No provider model list is a hardcoded array. IDs are namespaced as
`provider::remote-model-id`; legacy unprefixed manual IDs are treated as OpenRouter IDs.

**Show Free Models Only** appears above the picker, defaults ON, and persists in settings.
It filters OpenRouter to `:free` IDs without truncating fetched catalogs. Groq and
Gemini entries are shown in full in both modes: their catalog APIs do not expose reliable
per-account free-tier eligibility. This is **not a zero-billing guard** for Groq/Gemini.
All usage is subject to account pricing, quotas and availability; check spending controls
at each provider. OFF additionally exposes paid OpenRouter entries. Native catalogs may
include non-chat models that completion endpoints reject. Preferred fallback IDs are
routing preferences only, not restrictions on which fetched models appear.
If a saved manual model is hidden after switching ON, sending is blocked with an explicit
error until a free model is chosen or the filter is disabled. Selection is not reset.

Manual selection sets `settings.autoModel = false` and `settings.modelId` to the exact ID.
Legacy `isAuto`/`model` aliases are migrated and synchronized. Reload preserves selection,
even if a catalog is temporarily unavailable. That model is tried first; failed requests
(including 429) trigger compatible provider fallbacks. For a manual OpenRouter model the
preferred chain is OpenRouter → Groq `llama-3.1-8b-instant` → Gemini `gemini-2.5-flash`.
Each fallback must be in the catalog, pass the free filter, and meet context/image checks;
if a preferred model is unavailable, another eligible compatible entry may be used.
Manual Groq/Gemini choices remain primary. All non-OK HTTP responses, including 400 and 429, and connection failures
advance to the next compatible provider. Only exhaustion returns an aggregate 503 error.
This may mask a primary validation error, so check browser console HTTP diagnostics. Stop aborts active requests; no mid-stream failover occurs after
partial output starts. Extraction's bounded retry handles incomplete streams.

Auto uses only eligible available models:

* Estimated input above 50,000 tokens → Gemini 2.5 Flash when its context fits (1,000,000
  token fallback metadata), otherwise the largest advertised context window.
* Ordinary and code chat → Groq Llama 3.1 8B instant when available, then an eligible model.

The status identifies the selection, e.g. `Auto-selected: Llama 3.1 8B (Groq)`, and the
provider actually being attempted, with notices such as “OpenRouter limit hit. Switched to Groq.” Existing Cerebras credentials are not repurposed as
Gemini keys: onboarding preserves OpenRouter/Groq fields and requests a Gemini key.
Saving replaces the old credential record with only the three current provider keys.

The size estimate is not a model-specific tokenizer, and no speed/quality guarantee is
claimed. The selected model/provider is displayed while connecting. A subsequent fallback
may use a different provider. Optional title/task calls use the same direct transport.

## Shared conversation and memory across providers

The browser owns the current chat history and builds a complete message snapshot for each turn. Switching models or using Auto does not create a new conversation: later requests include prior user/assistant turns and available extracted attachment text. A failed request can be retried with the same snapshot by a compatible fallback provider. Gemini may combine consecutive roles to match its API without discarding their content. A model receives context only through the request; providers do not share a remote account memory or persistent state with each other.

Enabled saved memories are local and provider-independent. Up to eight selected entries are included in the system context when global and per-chat memory use are enabled. Turning memory off stops including those entries but does not remove the current chat history. Separate chats do not automatically receive each other's transcripts. When regenerating an earlier answer, memory selection uses the history through that turn, not later messages. Switching providers discloses the included conversation, attachments and selected memories to each provider used, subject to its retention and pricing policies. Memory entries and non-incognito chat state survive reload in the same browser profile/origin, subject to storage failure or eviction; they are not synced across devices.

Provider context windows and attachment extraction limits still apply; no model can be guaranteed to retain an unlimited conversation. No hidden summarization or automatic continuation is performed. Fallback does not continue a partially streamed response: retry after an interrupted stream.

## Web search

Web search is off until explicitly enabled with the composer globe or Settings → AI & tools. Existing old settings are reset to off on upgrade because the previous version exposed no working search control. When on, each user message with text sends its first 500 characters as a query. Attachment contents, prior chat and model API keys are not included in the search query. Search snippets and source URLs are added as untrusted data to the AI request and the available links appear beneath the answer; the provider may still misinterpret snippets or omit/misstate citations. Disable search before sending anything you do not want shared.

When the same-origin Node search service is present, it sends the query to its configured keyless search provider. Search history/cache/counters may be retained by that local service; Settings → Data can clear them. Static hosts such as GitHub Pages instead search English Wikipedia and English Wikinews directly from the browser, without credentials. This is **not a general web search**, may not cover recent events, and sends queries to Wikimedia; snippets then go to the AI provider. Static search does not add to the local service's search count or cache. Both Wikimedia and the AI provider may retain requests. When the search destination changes between the server and static fallback, search is switched off until the user enables it again.

If search fails or produces no results, no model answer is requested and an actionable error is shown; turn search off to answer without it. Stop cancels browser requests and prevents the model request, but a server-side search already started may finish in the background. Search provider availability, accuracy and rate limits are outside OpenChat's control; it is not a page-reading or model-tool loop. Fallback providers get the same snippets, and may each receive conversation and memory context. Automatic reminders do not initiate web searches.

## History durability

`openchat-rag` IndexedDB is now schema version 2, with a `state` object store alongside
`chunks` and `files`. The complete chat/project/task/artifact/settings snapshot is written
there. Startup awaits hydration before rendering. Writes are serialized and initiated on
state changes, rather than shrinking large state to a ~1.1MB localStorage budget. Normal
history is not capped to 80 chats in this new path. Incognito chats remain intentionally
unpersisted. Newest/oldest ordering is preserved.

Existing `openchat.v1` localStorage state migrates on first boot if IndexedDB has no
snapshot. The legacy copy is left untouched as a migration safety copy. Settings → Data
Management offers exports and selective deletion. “Delete all data on this device” clears
the IndexedDB app snapshot, localStorage app/memory/provider state, attachment and project
file stores, RAG chunks/files, and—when the same-origin search service is available—the
local search count, permissions, feedback, jobs, and result cache. It cannot retract
exports or information already sent to a model/search provider. Storage failure is
reported; a failed hydration prevents overwriting the existing history with an empty
snapshot. Browser quota limits, storage eviction, private-mode restrictions and clearing
site data can still erase local data: export important chats.
Close old tabs if an IndexedDB upgrade is blocked. There is no cross-device sync or
multi-tab conflict resolver, and asynchronous writes cannot guarantee survival of an
immediate browser/process crash.

## Scope / limitations

Chat sends extracted attachment text directly in the user message. There is no file-agent or RAG pipeline. The browser transport does not issue model-directed web tool calls. Explicitly enabled web search performs one search before an answer as described below. Automatic AI title and memory reflection calls are paused. The simple prompt does not advertise document or task tool contracts. Existing local project and memory data remains; selected project context and memory may be sent with requests. Provider accounts control cost, retention and CORS. Provider fallback is still limited to compatible models and does not retry after partial streamed output.

Extraction has format and device limits. If it reports truncation or no usable text, sending is blocked. A conservative byte-based context estimate reserves output space; it is not an exact tokenizer and can reject inputs that might fit. See `docs/FILE-EXTRACTION.md`. Old stored chat snapshots and retrieval data are not deleted automatically. File and chat cleanup still clears old index stores when explicitly requested.

## Validation

`npm run test:all` covers provider onboarding, keys, fallback, model selection, history, and direct attachments using mocked providers and fake IndexedDB. Optional `test/simple-upload.browser.test.mjs` runs a real browser PDF extraction with mocked providers. No live-provider credentials, paid requests or cross-browser CORS verification are implied.
