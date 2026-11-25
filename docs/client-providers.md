# Browser-owned providers and state

## Run locally

Serve the repository on a trusted static HTTP(S) origin, then open `index.html`.
`npm ci && npm start` still serves the app for development, **without setting any server
API keys**; any ordinary static host can serve it instead. The shipped HTML loads
`js/client-runtime.js` before `app.js`. That runtime handles browser requests directly.
The legacy Node API code remains for older clients/tests, but the new browser path does
not use its environment credentials, chat proxy, or native fallback configuration.

Opening a file via `file://` is not a supported full-feature deployment: browsers restrict
module workers, module fetches, static templates and storage for opaque/file origins.
The classic-script onboarding can explain this, but use localhost/HTTPS for RAG. Browser
CORS support at each provider must permit the app origin. CORS restrictions cannot be
bypassed by client JavaScript and have not been tested live in this sandbox.

## First run / key settings

On a new browser profile, a dismissible onboarding dialog asks for:

* OpenRouter: https://openrouter.ai/keys
* Groq: https://console.groq.com/keys
* Cerebras: https://cloud.cerebras.ai/platform/api-keys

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

Catalogs come directly from the three providers' `/models` endpoints. OpenRouter entries
are restricted to `:free` models; Groq/Cerebras models use those providers' own billing
and availability. No potentially retired model IDs are hard-coded. IDs are namespaced as
`provider::remote-model-id` so a model from one service cannot be accidentally sent to
another service. Legacy unprefixed manual IDs are treated as OpenRouter IDs.

Manual selection sets `settings.isAuto = false` and immediately saves the exact model ID.
Reload does not replace it with Auto, even if a catalog is temporarily unavailable.
That model is tried first; only a failed connection/request triggers a provider fallback.
400 validation/token errors are returned for normal error recovery, not silently hidden.
The chain is the selected provider, then remaining OpenRouter/Groq/Cerebras providers in
that order, one compatible available model per provider. Images require a vision-capable
backup and context checks use the current request size, not the primary's advertised
maximum. Stop aborts active completion requests. There is no automatic mid-stream failover
after partial output starts. Extraction's bounded retry remains responsible for incomplete
streams. “Connected via Groq” (or another provider) appears near the composer.

Auto mode uses only the models available in the loaded catalogs:

* Estimated input above 50,000 tokens → largest advertised context window.
* Code-like requests → an available coder/Qwen model, preferring Cerebras.
* Ordinary chat → a Groq 8B/instant model when available, then another available model.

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
snapshot. The legacy copy is left untouched as a migration safety copy. Clear-all deletes
the IndexedDB app snapshot and the legacy state. It does not remove provider keys or RAG
caches. Storage failure is reported; a failed hydration prevents overwriting the existing
history with an empty snapshot. Browser quota limits, storage eviction, private-mode
restrictions and clearing site data can still erase local data: export important chats.
Close old tabs if an IndexedDB upgrade is blocked. There is no cross-device sync or
multi-tab conflict resolver, and asynchronous writes cannot guarantee survival of an
immediate browser/process crash.

## Scope / limitations

The direct provider path supports streaming chat, local RAG and map/reduce, and existing
client-side document rendering/export. Server-only web search, computer actions, approval
endpoints, and server-installed skills are not provided by a static host. The web button
is disabled; unsupported server tools return an explicit error, not a fake success.
Existing document/extraction libraries and local model assets must still be served from
valid paths; this change does not bundle missing neural weights or guarantee provider
CORS policies. No application keys are transmitted to a server to restore those tools.

## Validation

Run `npm run test:all`. Runtime integration tests use mocked HTTPS providers, JSDOM and
fake IndexedDB. They cover first-run gating, masked key inputs, saving/reloading keys,
manual selection across reload, composer-to-reply history reload, OpenRouter 429 → Groq,
correct Authorization separation, Auto routing, large snapshots, invalid input, and legacy
history migration. Existing RAG and server tests still run. No live key, paid API call,
real browser CORS test, or provider credential validation was performed in the sandbox.

Local smoke test: enter your keys, select a model manually, send a short message, reload,
and check both history and selection. Select Auto and try a code question. In Network,
confirm completion requests go to provider HTTPS origins, not `/api/chat`. Then attach
files and exercise targeted RAG and an all-file summary. Check the visible provider/mode
labels and report exact provider HTTP/CORS errors if a live request fails.
