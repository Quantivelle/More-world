/* No longer registered by the app — retained for legacy cleanup only.
   OpenChat service worker.
   Network-first for the app shell so a new build is picked up immediately;
   cache is only a fallback for offline use. Bump CACHE when the shell changes. */
const CACHE = "openchat-v49";
const ASSETS = [
  "./",
  "./index.html",
  "./style.css",
  "./app.js",
  "./sandbox.js",
  "./toolSchema.js",
  "./ai-computer-tools.js",
  "./sanity_ai_system.html",
  "./sanity_final.html",
  "./manifest.webmanifest",
  "./icon.svg",
  "./docx.js",
  "./pdf.js",
  "./sandbox-worker.js",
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
      .then((res) => {
        if (res.ok || res.type === "opaque") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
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
