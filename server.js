#!/usr/bin/env node
/* ============================================================
   OpenChat proxy — zero dependencies, Node 18+.
   Holds the OpenRouter key server-side so it never reaches the page.

   Run:  node server.js            (then open http://localhost:5173)
   Key:  set OPENROUTER_API_KEY, or drop it in ./openrouter-key.txt
   ============================================================ */

const http = require("node:http");
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { URL } = require("node:url");
const webSearch = require("./websearch.js");
const webdecide = require("./webdecide.js");
const webstate = require("./webstate.js");
const { buildFallbackModels } = require("./model-fallback.cjs");
const { resolveStaticPath } = require("./static-resolve.cjs");

/* Respan tracing — server-side only, and off until RESPAN_API_KEY is set.
   The SDK reads the key (and the optional RESPAN_BASE_URL) from the
   environment; it observes calls to supported LLM SDKs and never changes how
   this server talks to a model. */
let respan = null;
const respanReady = (async () => {
  if (!process.env.RESPAN_API_KEY) return null;
  try {
    const { Respan } = await import("@respan/respan");
    const client = new Respan({
      apiKey: process.env.RESPAN_API_KEY,
      baseURL: process.env.RESPAN_BASE_URL,
      appName: "openchat",
    });
    await client.initialize();
    respan = client;
    console.log("Respan tracing: on");
    return client;
  } catch (e) {
    console.error("[respan] tracing off ->", (e && e.message) || e);
    return null;
  }
})();

const ROOT = __dirname;

/* The deploy identity, read once at boot — compare with `git log --oneline -1`
   (or curl /healthz) when a server is suspected stale. "unknown" when .git is
   absent (e.g. a zip download) or git is unavailable. */
let BOOT_COMMIT = "unknown";
try {
  BOOT_COMMIT = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim() || "unknown";
} catch {
  BOOT_COMMIT = "unknown";
}
const STARTED_AT = new Date().toISOString();
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "127.0.0.1";
/* OR_BASE lets a test (or a private gateway) point the proxy at another
   OpenAI-compatible endpoint without touching the shipped default. */
const OR = process.env.OR_BASE || "https://openrouter.ai/api/v1";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
};

function readKey() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  try {
    const f = path.join(ROOT, "openrouter-key.txt");
    if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  } catch {}
  try {
    const env = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
    const m = env.match(/^OPENROUTER_API_KEY\s*=\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {}
  return "";
}
let API_KEY = readKey();

/* ---------- model cache ---------- */
let modelCache = { at: 0, list: [] };
async function catalogModels() {
  if (Date.now() - modelCache.at < 10 * 60 * 1000 && modelCache.list.length) return modelCache.list;
  const r = await fetch(`${OR}/models`, { headers: { Authorization: `Bearer ${API_KEY}` } });
  if (!r.ok) throw new Error(`models ${r.status}`);
  const j = await r.json();
  const list = (j.data || [])
    .filter((m) => typeof m.id === "string")
    .map((m) => ({
      id: m.id,
      name: (m.name || m.id).replace(/:free$/i, "").trim(),
      ctx: m.context_length || 0,
      maxOutput: m.top_provider?.max_completion_tokens || 0,
      desc: (m.description || "").slice(0, 180),
      vision: ((m.architecture && m.architecture.input_modalities) || []).includes("image"),
      tools: Array.isArray(m.supported_parameters) && m.supported_parameters.includes("tools"),
    }))
    .sort((a, b) => b.ctx - a.ctx);
  modelCache = { at: Date.now(), list };
  return list;
}

async function freeModels() {
  return (await catalogModels()).filter(m => m.id.endsWith(":free"));
}

/* ---------- helpers ---------- */
const json = (res, code, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (c) => {
      b += c;
      if (b.length > 4e6) {
        reject(new Error("payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(b));
    req.on("error", reject);
  });

/* Only the files the app really needs are public. Resolution lives in
   ./static-resolve.cjs — exact-case allowlists, traversal and symlink
   detection, null-byte rejection. */

function serveStatic(req, res, urlPath) {
  let rel = "";
  try {
    rel = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return json(res, 400, { error: "bad path" });
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  const requestedName = rel.replace(/^[/\\]+/, "").replace(/\\/g, "/");
  const resolved = resolveStaticPath(ROOT, requestedName);
  if (resolved.status !== 200) {
    if (resolved.status === 400) return json(res, 400, { error: "bad path" });
    if (resolved.status === 403) return json(res, 403, { error: "forbidden" });
    return json(res, 404, { error: "not found" });
  }
  const file = resolved.filePath;
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, { error: "not found" });
    const ext = path.extname(file).toLowerCase();
    const etag = `"${st.size.toString(16)}-${st.mtimeMs.toString(16)}"`;
    // always revalidate: a stale app.js is the single most annoying bug here
    res.setHeader("cache-control", "no-cache");
    res.setHeader("etag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304);
      return res.end();
    }
    res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* the last thing the user said - used as the web search query */
/* ---------- chat: one OpenRouter stream with native model fallback ---------- */
async function chat(req, res) {
  if (!API_KEY) return json(res, 503, { error: "no_api_key", message: "Set OPENROUTER_API_KEY on the server." });
  let payload;
  try { payload = JSON.parse((await readBody(req)) || "{}"); }
  catch { return json(res, 400, { error: "bad_json" }); }
  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (!messages.length) return json(res, 400, { error: "no_messages" });
  const requested = Array.isArray(payload.models) ? payload.models.filter(id => typeof id === "string").slice(0, 3) : typeof payload.model === "string" ? [payload.model] : [];
  let catalog = [];
  try { catalog = await catalogModels(); } catch {}
  const chain = buildFallbackModels({ requested, catalog,
    paidModel: process.env.OPENROUTER_PAID_FALLBACK_MODEL || "",
    vision: messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === "image_url")),
  });
  if (!chain.length) return json(res, 503, { error: "no_models", message: "No model is selected or available." });
  const body = { models: chain, messages, stream: true,
    temperature: typeof payload.temperature === "number" ? payload.temperature : 0.7,
    max_tokens: payload.max_tokens || 131072,
  };
  const outputLimits = chain.map(id => catalog.find(m => m.id === id)?.maxOutput).filter(n => Number.isFinite(n) && n > 0);
  if (outputLimits.length) body.max_tokens = Math.min(body.max_tokens, ...outputLimits);
  if (payload.top_p) body.top_p = payload.top_p;
  const controller = new AbortController();
  const abort = () => controller.abort();
  res.on("close", abort);
  let upstream;
  try {
    upstream = await fetch(`${OR}/chat/completions`, {
      method: "POST", signal: controller.signal,
      headers: { Authorization: `Bearer ${API_KEY}`, "Content-Type": "application/json", "HTTP-Referer": "http://localhost:" + PORT, "X-Title": "OpenChat" },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (!res.destroyed) return json(res, 502, { error: "upstream_failed", message: "Could not reach the model provider.", detail: error.message });
    return;
  }
  if (!upstream.ok) {
    const retry = upstream.headers.get("retry-after"), reset = upstream.headers.get("x-ratelimit-reset");
    if (retry) res.setHeader("Retry-After", retry);
    if (reset) res.setHeader("X-RateLimit-Reset", reset);
    let detail = ""; try { detail = (await upstream.text()).slice(0, 400); } catch {}
    return json(res, upstream.status, { error: "upstream_failed", message: upstream.status === 429 ? "All models are currently busy. Retrying in 30 seconds..." : "No model in the fallback chain could serve this request. Retry in a moment.", detail });
  }
  res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache, no-transform", connection: "keep-alive", "x-accel-buffering": "no", "x-openchat-model": chain[0] });
  const reader = upstream.body.getReader();
  let timer;
  const resetTimer = () => { clearTimeout(timer); timer = setTimeout(() => { controller.abort(); res.end(); }, 300000); };
  resetTimer();
  try {
    let pending = "";
    const decoder = new TextDecoder();
    while (!res.destroyed) {
      const { value, done } = await reader.read();
      if (done) break;
      resetTimer();
      const text = decoder.decode(value, { stream: true });
      res.write(text);
      pending = (pending + text).slice(-8192);
      if (/^data:\s*\[DONE\]\s*$/m.test(pending)) break;
    }
  } catch (error) {
    if (!res.destroyed) res.write("data: " + JSON.stringify({ error: { code: 502, message: "Upstream stream interrupted" } }) + "\n\n");
  } finally {
    clearTimeout(timer); controller.abort();
    if (!res.destroyed) res.end();
  }
}

/* ---------- server ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const p = url.pathname;

  if (p === "/api/health") {
    return json(res, 200, { ok: true, key: !!API_KEY, node: process.version });
  }
  if (p === "/healthz") {
    // cheap, unauthenticated, no secrets — "is this server stale?" answered by curl
    return json(res, 200, { ok: true, commit: BOOT_COMMIT, startedAt: STARTED_AT, pid: process.pid });
  }
  if (p === "/api/about") {
    return json(res, 200, {
      name: "OpenChat",
      components: [{ name: "MalikClaw web search (ported)", license: "MIT" }],
      privacy:
        "Only the conversation is sent to the model service you chose. Web searches run from this device against keyless public endpoints.",
    });
  }
  if (p === "/api/models") {
    if (!API_KEY) return json(res, 503, { error: "no_api_key" });
    try {
      const list = await freeModels();
      return json(res, 200, { models: list });
    } catch (e) {
      return json(res, 502, { error: "models_failed", detail: String(e.message || e) });
    }
  }
  if (p === "/api/websearch/config") {
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const cfg = webSearch.setConfig(body);
      return json(res, 200, { enabled: cfg.enabled, config: cfg });
    }
    return json(res, 200, { enabled: webSearch.isEnabled(), config: webSearch.getConfig() });
  }
  if (p === "/api/websearch" && req.method === "POST") {
    // the feature is off -> it really does nothing
    if (!webSearch.isEnabled()) {
      return json(res, 403, { error: "web_search_disabled", message: "The web search feature is switched off." });
    }
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) return json(res, 400, { error: "query_required", message: "query is required" });
    try {
      const job = webSearch.startSearch(query, Number(body.count) || undefined);
      return json(res, 202, { jobId: job.id, job: webSearch.jobStatus(job) });
    } catch (e) {
      return json(res, 500, { error: "web_search_failed", message: String((e && e.message) || e) });
    }
  }
  if (p === "/api/websearch/context" && req.method === "POST") {
    if (!webSearch.isEnabled()) {
      return json(res, 403, { error: "web_search_disabled", message: "The web search feature is switched off." });
    }
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const query = typeof body.query === "string" ? body.query.trim().slice(0, 500) : "";
    if (!query) return json(res, 400, { error: "query_required", message: "query is required" });
    const chatId = typeof body.chatId === "string" ? body.chatId.slice(0, 160) : "";
    try {
      // Browser-direct provider calls use the keyless local search service for
      // snippets only. Deep page reads remain behind the legacy approval gate.
      const result = await webSearch.contextFor(query, { count: 6, waitMs: 30000, scope: chatId, snippetsOnly: true });
      if (!result || !result.results || !result.text) return json(res, 502, { error: "web_search_failed", message: "Search did not return usable results. Please try again." });
      const searches = webstate.addSearch();
      const toolId = "browser_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      webstate.setToolState(toolId, "web_search", query, "searched");
      return json(res, 200, {
        query,
        text: String((result && result.text) || "No results found."),
        provider: String((result && result.provider) || ""),
        results: Number((result && result.results) || 0),
        sources: result.sources || [],
        searches,
      });
    } catch (e) {
      return json(res, 502, { error: "web_search_failed", message: String((e && e.message) || e) });
    }
  }
  if (p === "/api/websearch/decide" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const text = typeof body.text === "string" ? body.text : "";
    const d = webdecide.decide(text, {
      lastTurnSearched: !!body.lastTurnSearched,
      feedback: webstate.decisionProfile(),
    });
    return json(res, 200, {
      search: d.decision === "search",
      decision: d.decision,
      score: d.score,
      reasons: d.reasons,
      trigger: d.trigger,
      explain: webdecide.explain(d),
      query: d.decision === "search" ? webdecide.buildQuery(text) : "",
      copy: webdecide.COPY,
    });
  }
  if (p === "/api/tool-approval" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const id = typeof body.id === "string" ? body.id : "";
    const approved = body.approved === true;
    const option = typeof body.option === "string" ? body.option : webstate.APPROVAL_OPTIONS.ONCE;
    const ok = webstate.resolveApproval(id, approved, option);
    return json(res, ok ? 200 : 404, {
      ok,
      error: ok ? undefined : "no_pending_approval",
      pending: webstate.pendingApprovals(),
    });
  }
  if (p === "/api/websearch/state" && req.method === "DELETE") {
    webstate.clear();
    webSearch.clearData();
    return json(res, 200, { ok: true, searches: webstate.searchCount(), allowedDomains: [] });
  }
  if (p === "/api/websearch/state" && req.method === "GET") {
    return json(res, 200, {
      copy: webdecide.COPY,
      tools: webdecide.TOOLS,
      toolRowKinds: webdecide.TOOL_ROW_KINDS,
      approvalOptions: webstate.APPROVAL_OPTIONS,
      feedbackTypes: webstate.FEEDBACK_TYPES,
      allowedDomains: webstate.allowedDomains(),
      pending: webstate.pendingApprovals(),
      feedback: webstate.feedbackProfile(),
      searches: webstate.searchCount(),
    });
  }
  if (p === "/api/websearch/status") {
    const id = url.searchParams.get("job");
    const job = id ? webSearch.getJob(id) : webSearch.latestJob();
    return json(res, 200, {
      enabled: webSearch.isEnabled(),
      job: job ? webSearch.jobStatus(job) : null,
      config: webSearch.getConfig(),
    });
  }
  if (p === "/api/chat" && req.method === "POST") {
    try {
      return await chat(req, res);
    } catch (e) {
      if (!res.headersSent) return json(res, 500, { error: "server", detail: String(e.message || e) });
      res.end();
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "method" });
  return serveStatic(req, res, p);
});

/* A port already in use is the one failure that stops the app before it ever
   serves a page: without this the error surfaces as a bare stack trace and a
   process that answers nothing, which looks exactly like a crashed app. */
server.on("error", (e) => {
  if (e && e.code === "EADDRINUSE") {
    console.error(
      `Port ${PORT} is already in use — OpenChat is very likely already running in another window or tab.\n` +
        `Close that one and start again, or run it on another port: PORT=5174 node server.js`
    );
  } else {
    console.error("[server]", (e && e.message) || e);
  }
  process.exit(1);
});

/* Listen once tracing has either started or been skipped, so no model call is
   made before Respan is ready. Without a key this resolves immediately. */
respanReady.then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`OpenChat  ->  http://${HOST}:${PORT}  (openchat server ${BOOT_COMMIT})`);
    console.log(API_KEY ? "OpenRouter key: loaded (server-side only)" : "OpenRouter key: MISSING  ->  set OPENROUTER_API_KEY");
  });
});

/* A stray error must never take the server down mid-session. */
process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", (e && e.message) || e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", (e && e.message) || e));

process.on("SIGINT", async () => {
  webSearch.stopBrowser();
  if (respan) {
    try {
      await respan.flush();
      await respan.shutdown();
    } catch {}
  }
  server.close(() => process.exit(0));
});
