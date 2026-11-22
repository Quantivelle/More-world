/* OpenChat service worker.
   Network-first for the app shell so a new build is picked up immediately;
   cache is only a fallback for offline use. Bump CACHE when the shell changes.

   Precache: only the shell and the small js/extract-* modules. The large
   vendored libraries under tools/ (~12 MB of clawpdf/officeParser dist
   bundles) are never precached — they load on first extraction, lazily,
   network-first, and are cached at runtime subject to a size cap. OCR model
   files are fetched on first OCR use from the CDN, which is never cached by
   this worker. */
const CACHE = "openchat-v53";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./manifest.webmanifest",
  "./icon.svg",
  "./docx.js",
  "./pdf.js",
  /* the browser-local file-extraction tool modules (small). The large vendored
     libraries under the tools folder are dist bundles, not precached — they load
     on first extraction, network-first, like the other CDN modules. */
  "./js/extract-reader.js",
  "./js/extract-sniff.js",
  "./js/extract-queue.js",
  "./js/extract-pdf.js",
  "./js/extract-office.js",
  "./js/extract-text.js",
  "./js/extract-text-worker.js",
  "./js/extract-image.js",
  "./js/extract.js",
  /* the compression layer and its vendored engine: small (about 90 KB) and
     needed on the very first send, so they belong in the shell cache */
  "./js/compress.js",
  "./vendor/context-compression-engine/index.js",
  "./vendor/context-compression-engine/compress.js",
  "./vendor/context-compression-engine/classify.js",
  "./vendor/context-compression-engine/dedup.js",
  "./vendor/context-compression-engine/expand.js",
  "./vendor/context-compression-engine/summarizer.js",
  "./vendor/context-compression-engine/types.js",
  "./templates/catalog.json",
  "./templates/pdf_catalog.json",
];
/* Pinned third-party modules used by the document tools. Cache them one by
   one: one blocked CDN must not prevent the whole app shell from installing. */
const CDN_ASSETS = [
  "https://cdn.jsdelivr.net/npm/easy-template-x@7.0.1/+esm",
  "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm",
];
const CDN_URLS = new Set(CDN_ASSETS);

/* The lazy runtime cache cap. Vendored dist bundles are cached only when
   they are reasonably sized; big files that would push the cache past the
   cap are fetched but NOT cached — online use never depends on the cache. */
const RUNTIME_CAP_BYTES = 32 * 1024 * 1024;
let runtimeBytes = -1; // unknown until the first uncached fetch has measured

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        /* one by one: a single file the server does not have yet must not
           stop the rest of the shell from being cached for offline use */
        Promise.all(
          ASSETS.concat(CDN_ASSETS).map((url) => c.add(url).catch(() => {}))
        )
      )
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", (e) => {
  if (e.data && e.data.type === "SKIP_WAITING") self.skipWaiting();
});

/** Sum the byte size of everything currently in the runtime cache (best effort). */
async function totalCachedBytes(cache) {
  let total = 0;
  let keys = [];
  try {
    keys = await cache.keys();
  } catch {
    return 0;
  }
  for (const req of keys) {
    try {
      const res = await cache.match(req);
      if (!res) continue;
      const buf = await res.clone().arrayBuffer();
      total += buf.byteLength;
    } catch {
      // entry unreadable — ignore
    }
  }
  return total;
}

/** Lazily cache a fetched response, subject to the cap. */
async function cacheRuntimeResponse(request, body, headers) {
  try {
    if (runtimeBytes < 0) {
      const cache = await caches.open(CACHE);
      runtimeBytes = await totalCachedBytes(cache);
    }
    if (body.byteLength > RUNTIME_CAP_BYTES) return;
    if (runtimeBytes + body.byteLength > RUNTIME_CAP_BYTES) return;
    const cache = await caches.open(CACHE);
    const resp = new Response(body, { headers });
    await cache.put(request, resp);
    runtimeBytes += body.byteLength;
  } catch {
    // caching is best-effort, never fatal
  }
}

self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  const url = new URL(e.request.url);
  const sameOrigin = url.origin === location.origin;
  const cdnAsset = CDN_URLS.has(url.href);
  if (!sameOrigin && !cdnAsset) return;
  if (sameOrigin && url.pathname.startsWith("/api/")) return; // never cache API traffic

  // network first, bypassing the HTTP cache: always run the newest app code when online
  e.respondWith(
    fetch(e.request, { cache: "no-cache" })
      .then(async (res) => {
        try {
          if (res.type === "opaque") {
            // no-cors CDN response: cannot read the body, cache it as-is
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
          } else if (res.ok) {
            const copy = res.clone();
            const buf = await copy.arrayBuffer();
            // lazy runtime cache: cache the successful response (subject to cap)
            cacheRuntimeResponse(e.request, buf, res.headers).catch(() => {});
          }
        } catch {
          // a response we cannot read should still be served
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(e.request);
        if (hit) return hit;
        if (sameOrigin && e.request.mode === "navigate") {
          const shell = await caches.match("./index.html");
          if (shell) return shell;
        }
        // a script that never arrived must fail as a script, not as text:
        // a text/plain body turns into a confusing "failed to fetch module"
        const isScript = e.request.destination === "script" || /\.js(\?|$)/.test(url.pathname);
        if (isScript) {
          return new Response("/* offline */", {
            status: 503,
            statusText: "offline",
            headers: { "content-type": "text/javascript; charset=utf-8" },
          });
        }
        return new Response("offline", { status: 503, statusText: "offline" });
      })
  );
});
