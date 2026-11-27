# Browser-owned providers and state

## Run locally

Serve the repository on a trusted static HTTP(S) origin, then open `index.html`.
`npm ci && npm start` serves the app and its same-origin keyless web-search service for
development, **without setting any model API keys**. An ordinary static host can serve
the app for direct-provider chat, but browser web search requires the local OpenChat
`/api/websearch/*` service to be reachable at the same origin. The shipped HTML loads
`js/client-runtime.js` before `app.js`; model requests go directly to the browser-selected
provider. The legacy Node chat proxy remains for older clients/tests, but the new browser
path does not use its model credentials, chat proxy, or native fallback configuration.

Opening a file via `file://` is not a supported full-feature deployment: browsers restrict
module workers, module fetches, static templates and storage for opaque/file origins.
The classic-script onboarding can explain this, but use localhost/HTTPS for RAG. Browser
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

The direct provider path supports streaming chat, the retained local RAG/map-reduce path
for legacy text-only data, and existing client-side document rendering/export. New raw
chat uploads use the bounded file-agent protocol instead of automatic indexing. Browser
direct mode can expose a native `web_search` function only when Web is enabled, the
same-origin OpenChat search service is available, and the local per-request decision gate
permits it. The query goes to that keyless service and returned snippets go back into the
provider conversation; browser-direct mode has no `web_fetch` or full-page reader. A
static host without the local endpoint leaves Web unavailable. Computer actions, page-read
approval endpoints, and server-installed skills are not provided by a static host;
unsupported server tools return an explicit error, not a fake success. Existing
document/extraction libraries and local model assets must still be served from valid paths;
this change does not bundle missing neural weights or guarantee provider CORS policies.
Model API keys are not transmitted to the local search service.

## Validation

Run `npm run test:all`. Runtime integration tests use mocked HTTPS providers, JSDOM and
fake IndexedDB. They cover first-run gating, masked key inputs, saving/reloading/removing
keys, manual selection across reload, composer-to-reply history reload, OpenRouter 429 →
Groq, Groq 429 → Gemini, non-429 failover and exhaustion, native Gemini pagination,
cached loading/background refresh, full dynamic catalogs, free/all filtering and
persistence, retired-key migration, correct Authorization separation, Auto routing, large
snapshots, invalid input, and legacy history migration. Web tests exercise the local
search-result/tool follow-up, prompt/schema request-level gating, and the Settings Web
toggle. Data Management tests verify wired controls, chat clearing, and preservation of
unrelated tasks. Existing RAG and server tests still run. No live key, paid API call, real
browser CORS test, or provider credential validation was performed in the sandbox.

Local smoke test: enter your keys, select a model manually, send a short message, reload,
and check both history and selection. Toggle Show Free Models Only OFF/ON and verify
all/free catalog entries and persistence after reload. Select Auto and try a short question. In Network,
confirm completion requests go to provider HTTPS origins, not `/api/chat`. Then attach
files and exercise targeted RAG and an all-file summary. Check the visible provider/mode
labels and report exact provider HTTP/CORS errors if a live request fails.

## Shared turn context and module origins

Local app modules resolve from the external `app.js` URL, not an eval wrapper's
module referrer. `file://` and `about:blank` show a server instruction and reject
upload extraction before importing modules. Run `npm start` and use its HTTP URL;
URL resolution does not override browser CORS policy.

`js/system-prompt-contracts.js` loads before `app.js`. The app combines its common core
with a request-specific capability inventory and only the relevant project, memory,
web, task, artifact, or document-format instructions. This inventory describes which
features are merely app support versus which action/protocol is actually active.
The direct browser provider sends an optional native `web_search` schema only for a
Web-enabled request allowed by the local service-availability and per-request decision
gates. It has no `web_fetch` schema. Raw-file access uses the local file-agent's JSON
dispatcher, and memory/task/document/PDF/PPTX fences are application-parsed text
protocols. Raw attachment bytes stay local, but requested excerpts, extracted facts,
relevant project context, selected memory, and (after a search) returned snippets can be
included in the provider prompt.

The transport snapshots all messages (including retrieved evidence and prior user/assistant
turns) before awaiting catalogs and sends that identical snapshot on each provider attempt.
No history is cleared on failover. Failed assistant messages are omitted and
regeneration deliberately stops history at the selected turn. Specialized
extraction/title requests retain their task-specific prompts, equally across
providers; they must not receive unrelated chat/document-generation instructions.

Chat state and RAG chunks/vectors share the existing provider-independent
`openchat-rag` v2 database. No rename/migration is needed for model switching.
Conversation file scoping remains intentional. Integration coverage verifies
three user turns and prior assistant replies survive 429 failover with identical
system/evidence messages, and a subsequent manual Gemini selection retrieves the
same indexed file without changing its chunk rows. Replies are mocked; this is
not a claim that a live model correctly answered or used a tool.
