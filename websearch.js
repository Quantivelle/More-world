"use strict";
/* ============================================================
   websearch.js — the engine behind the "Web search in answers" toggle.

   Ported from the MalikClaw Go agent. The shipped Windows binary
   (malikclaw_Windows_arm64/malikclaw.exe, sha256
   930f56c7b14b5842a819e7cd48dc10cd73d214561414e2224af3dfa13d74af85,
   Go 1.25.7, GOARCH=arm64, module
   github.com/AbdullahMalik17/malikclaw v0.2.3+dirty) was read with
   REA and gave the following ground truth, all of it reproduced here:

     - pkg/tools/web.go: the DuckDuckGo endpoint
       https://html.duckduckgo.com/html/?q= and the two result regexes
       that pull the result anchors and the snippets out of the
       returned HTML, plus the uddg= redirect decoding;
     - the SearXNG endpoint <base>/search?q=..&format=json and the
       "Results for: <query> (via <provider>)" output format;
     - the web_fetch guard: http/https only, no private or local
       hosts, five redirect hops, a 10 MB body limit and a 50k
       character cap on the extracted text;
     - the exact desktop User-Agent the agent sends.

   The headless browser of pkg/tools/browser.go (Playwright) is the
   second half of the clone. Playwright is free, open source and needs
   no key, so it is used whenever it is present: it renders pages that
   plain JavaScript-only, and it renders the search page itself when
   the plain request comes back empty. When it is not installed the
   plain HTTP path does the same job, so the feature never needs a
   download and behaves the same on every device.

   NOTHING HERE NEEDS AN API KEY. The search runs on DuckDuckGo's
   keyless HTML endpoint, with a self-hosted SearXNG (also keyless) as
   an optional second source. The paid cloud search APIs that the Go
   agent also knew about (Brave, Tavily, Perplexity, GLM Search) were
   dropped on purpose: they are the only part of that stack that ever
   asked for a key, and the keyless path is enough.

   Everything runs in the background: a search job is started, the
   caller polls /api/websearch/status and the heavy work (provider
   calls, page reads, extraction) keeps going without blocking the
   chat request.
   ============================================================ */

const http = require("node:http");
const https = require("node:https");
const dns = require("node:dns");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");

/* ---------- constants cloned from pkg/tools/web.go ---------- */
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const SEARCH_TIMEOUT = 10000; // the search endpoints
const FETCH_TIMEOUT = 60000; // page reads
const DEFAULT_MAX_CHARS = 50000; // defaultMaxChars
const MAX_REDIRECTS = 5; // maxRedirects
const FETCH_LIMIT_BYTES = 10 * 1024 * 1024; // 10 MB

/* the same pre-compiled regexes the Go agent uses */
const RE_SCRIPT = /<script[\s\S]*?<\/script>/gi;
const RE_STYLE = /<style[\s\S]*?<\/style>/gi;
const RE_TAGS = /<[^>]+>/g;
const RE_WHITESPACE = /[^\S\n]+/g;
const RE_BLANK_LINES = /\n{3,}/g;
const RE_DDG_LINK = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
const RE_DDG_SNIPPET = /<a class="result__snippet[^"]*".*?>([\s\S]*?)<\/a>/g;
/* the lite endpoint uses a table instead of the result__* classes */
const RE_LITE_LINK = /<a[^>]*class="[^"]*result-link[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g;
const RE_LITE_SNIPPET = /<td[^>]*class="[^"]*result-snippet[^"]*"[^>]*>([\s\S]*?)<\/td>/g;
/* bing wraps every result in a click id that carries the real url */
const RE_BING_BLOCK = /<li class="b_algo"[\s\S]*?(?=<li class="b_algo"|<\/ol>)/g;
const RE_BING_TITLE = /<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/;
const RE_BING_ANYLINK = /<a[^>]*href="(https?:[^"]+)"[^>]*>([\s\S]{0,300}?)<\/a>/;
const RE_BING_SNIPPET = /<p[^>]*>([\s\S]*?)<\/p>/;

const CONFIG_FILE = path.join(__dirname, "websearch.config.json");const CACHE_TTL = 10 * 60 * 1000; // 10 minutes
const CACHE_MAX = 120;
const JOB_TTL = 5 * 60 * 1000;

/* ---------- small helpers ---------- */
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowMs = () => Date.now();

function stripTags(s) {
  return String(s == null ? "" : s).replace(RE_TAGS, "");
}

function decodeEntities(s) {
  return String(s == null ? "" : s)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16) || 32))
    .replace(/&amp;/g, "&");
}

function cleanText(s) {
  return decodeEntities(stripTags(s))
    .replace(/\s+/g, " ")
    .trim();
}

/* the Go extractText(): strip scripts, styles and tags, then tidy the
   whitespace so the model gets readable prose */
function extractText(html) {
  let out = String(html || "").replace(RE_SCRIPT, "").replace(RE_STYLE, "");
  out = stripTags(out);
  out = out.replace(/[^\S\n]+/g, " ").replace(/\n{3,}/g, "\n\n");
  return out
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .join("\n");
}

/* ---------- SSRF guard (clone of the Go private-host checks) ---------- */
function isPrivateOrRestrictedIP(ip) {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return (
      p[0] === 10 ||
      p[0] === 127 ||
      p[0] === 0 ||
      (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) ||
      (p[0] === 169 && p[1] === 254) ||
      (p[0] === 100 && p[1] >= 64 && p[1] <= 127)
    );
  }
  if (net.isIPv6(ip)) {
    const v = ip.toLowerCase();
    if (v === "::1" || v === "::") return true;
    if (v.startsWith("fc") || v.startsWith("fd")) return true; // unique local fc00::/7
    if (v.startsWith("fe80")) return true; // link local
    if (v.startsWith("2002:")) {
      // 6to4: check the embedded IPv4
      const hex = v.slice(5).split(":")[0];
      const bytes = hex.match(/.{2}/g).map((h) => parseInt(h, 16));
      return isPrivateOrRestrictedIP(bytes.join("."));
    }
    if (v.startsWith("2001:0:") || v.startsWith("2001:0000:")) return true; // Teredo
    const mapped = v.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateOrRestrictedIP(mapped[1]);
    return false;
  }
  return true;
}

function isObviousPrivateHost(host) {
  const h = String(host || "").toLowerCase().trim().replace(/\.$/, "");
  if (!h) return true;
  if (h === "localhost" || h.endsWith(".localhost")) return true;
  if (net.isIP(h)) return isPrivateOrRestrictedIP(h);
  return false;
}

/* the DNS check runs at connect time, so a hostname that flips to a
   private address between the check and the connection is still caught */
function safeLookup(hostname, options, callback) {
  const opts = typeof options === "object" && options ? options : {};
  dns.lookup(hostname, { all: true, verbatim: true, family: opts.family || 0 }, (err, addrs) => {
    if (err) return callback(err);
    const list = Array.isArray(addrs) ? addrs : [];
    const ok = list.filter((a) => !isPrivateOrRestrictedIP(a.address));
    if (!ok.length) return callback(new Error("all resolved addresses for " + hostname + " are private or restricted"));
    if (opts.all) return callback(null, ok);
    return callback(null, ok[0].address, ok[0].family);
  });
}

const AGENTS = {
  "http:": new http.Agent({ keepAlive: true, lookup: safeLookup, maxSockets: 16 }),
  "https:": new https.Agent({ keepAlive: true, lookup: safeLookup, maxSockets: 16 }),
};

/* ---------- HTTP with redirect + size guards ---------- */
function rawRequest(urlStr, { method = "GET", headers = {}, body = null, timeout = SEARCH_TIMEOUT, maxBytes = FETCH_LIMIT_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(urlStr);
    } catch {
      return reject(new Error("invalid URL: " + urlStr));
    }
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      return reject(new Error("only http/https URLs are allowed"));
    }
    if (isObviousPrivateHost(u.hostname)) {
      return reject(new Error("fetching private or local network hosts is not allowed"));
    }
    const lib = u.protocol === "https:" ? https : http;
    const req = lib.request(
      u,
      {
        method,
        headers,
        agent: AGENTS[u.protocol],
        timeout,
      },
      (res) => {
        const chunks = [];
        let size = 0;
        res.on("data", (c) => {
          size += c.length;
          if (size > maxBytes) {
            res.destroy();
            req.destroy();
            return reject(new Error("size exceeded " + maxBytes + " bytes limit"));
          }
          chunks.push(c);
        });
        res.on("end", () =>
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            body: Buffer.concat(chunks),
            url: u.toString(),
          })
        );
        res.on("error", reject);
      }
    );
    req.on("timeout", () => {
      req.destroy(new Error("request timed out after " + timeout + "ms"));
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function request(urlStr, opts = {}) {
  let current = urlStr;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await rawRequest(current, opts);
    const loc = res.headers && res.headers.location;
    if (res.status >= 300 && res.status < 400 && loc) {
      if (hop === MAX_REDIRECTS) throw new Error("stopped after " + MAX_REDIRECTS + " redirects");
      const next = new URL(loc, current).toString();
      const nu = new URL(next);
      if (nu.protocol !== "http:" && nu.protocol !== "https:") throw new Error("only http/https URLs are allowed");
      if (isObviousPrivateHost(nu.hostname)) throw new Error("redirect target is private or local network host");
      /* a permission for one website is not a permission for another */
      if (opts.allowedHost && hostOf(next) !== opts.allowedHost) {
        throw new Error("the page redirected to a different website (" + hostOf(next) + ") - not read without permission");
      }
      current = next;
      continue;
    }
    return res;
  }
  throw new Error("stopped after " + MAX_REDIRECTS + " redirects");
}

/* ---------- the headless browser (clone of tools/browser.go) ----------
   Playwright is free, open source and needs no key, so it is used
   whenever it is installed. One browser is started and reused for the
   whole run - starting Chromium for every page would be far too slow. */
let browserState = { checked: false, available: false, reason: "not checked" };
let browserPromise = null;
let installPromise = null;

/* the Go agent calls playwright.Install() itself before the first run, so
   the browser is there when it is needed. The same happens here, but only
   the browser itself is fetched - the playwright package is never
   downloaded behind the user's back. */
function installChromium() {
  if (installPromise) return installPromise;
  installPromise = new Promise((resolve) => {
    let done = false;
    const finish = (ok, message) => {
      if (done) return;
      done = true;
      browserState.checked = false; // the answer may have changed
      browserAvailability();
      resolve({ ok, message });
    };
    // the local playwright package only - no package download
    let cli = "";
    try {
      cli = path.join(path.dirname(require.resolve("playwright")), "cli.js");
    } catch {}
    if (!cli || !fs.existsSync(cli)) {
      finish(false, "the playwright package is not installed - the plain HTTP fetch is used instead");
      return;
    }
    try {
      const proc = spawn(process.execPath, [cli, "install", "chromium"], {
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      const collect = (c) => {
        out += c.toString();
        if (out.length > 4000) out = out.slice(-4000);
      };
      proc.stdout.on("data", collect);
      proc.stderr.on("data", collect);
      const timer = setTimeout(() => {
        try {
          proc.kill();
        } catch {}
      }, 15 * 60 * 1000);
      proc.on("error", (e) => {
        clearTimeout(timer);
        finish(false, "the browser install could not be started: " + e.message);
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        finish(code === 0, code === 0 ? "the headless browser is ready" : "the browser install failed (exit " + code + ")");
      });
    } catch (e) {
      finish(false, "the browser install could not be started: " + e.message);
    }
  });
  return installPromise;
}

function playwrightModule() {
  for (const name of ["playwright", "playwright-core"]) {
    try {
      // optional dependency: the feature works without it
      return require(name);
    } catch {}
  }
  return null;
}

function browserAvailability() {
  if (!browserState.checked) {
    const mod = playwrightModule();
    browserState.checked = true;
    if (!mod) {
      browserState.available = false;
      browserState.reason = "Playwright is not installed - the plain HTTP fetch is used (free, no key either way)";
    } else {
      let exe = "";
      try {
        exe = mod.chromium.executablePath();
      } catch {}
      browserState.available = !!exe && fs.existsSync(exe);
      browserState.reason = browserState.available
        ? "Playwright is ready - the headless browser renders the pages (free, no key)"
        : "Playwright is installed but Chromium is missing - run: npx playwright install chromium";
    }
  }
  return browserState;
}

async function withBrowser(fn, job) {
  const mod = playwrightModule();
  if (!mod) throw new Error("playwright is not installed");
  for (let attempt = 0; attempt < 2; attempt++) {
    if (!browserPromise) {
      browserPromise = mod.chromium
        .launch({ headless: true })
        .catch((e) => {
          browserPromise = null;
          throw e;
        });
    }
    const browser = await browserPromise.catch((e) => {
      browserPromise = null;
      throw e;
    });
    try {
      return await fn(browser);
    } catch (e) {
      // a dead browser is dropped so the next call starts a fresh one
      browserPromise = null;
      const missing = /Executable doesn't exist|please run the following command/i.test(String(e && e.message));
      if (attempt === 0 && missing && config.installBrowser) {
        // the browser itself is missing - install it once, like the Go agent does
        if (job) job.event("browser", "Installing the headless browser (one-off, free, no key)…");
        const res = await installChromium();
        if (job) job.event(res.ok ? "browser" : "warn", res.message);
        if (!res.ok) throw e;
        continue;
      }
      throw e;
    }
  }
}

/* the rendered HTML of a page */
async function renderPage(urlStr, { timeout = SEARCH_TIMEOUT, job } = {}) {
  return withBrowser(async (browser) => {
    const context = await browser.newContext({ userAgent: USER_AGENT, javaScriptEnabled: true });
    const page = await context.newPage();
    try {
      await page.goto(urlStr, { timeout, waitUntil: "domcontentloaded" });
      return { html: await page.content(), url: page.url() };
    } finally {
      try {
        await context.close();
      } catch {}
    }
  }, job);
}

async function renderHtml(urlStr, opts) {
  return (await renderPage(urlStr, opts)).html;
}

/* render a page with the headless browser when one is available; the
   returned text is the same readable extraction the HTTP path gives */
async function renderWithBrowser(urlStr, { maxChars = DEFAULT_MAX_CHARS, job } = {}) {
  const page = await renderPage(urlStr, { timeout: FETCH_TIMEOUT, job });
  const text = extractText(page.html).slice(0, maxChars);
  return { text, renderer: "playwright", finalUrl: page.url };
}

/* close the browser when the server stops */
async function stopBrowser() {
  if (!browserPromise) return;
  const p = browserPromise;
  browserPromise = null;
  try {
    const browser = await p;
    await browser.close();
  } catch {}
}

/* ---------- providers ---------- */
function formatResults(header, results, count) {
  const lines = [header];
  results.slice(0, count).forEach((r, i) => {
    lines.push(`${i + 1}. ${r.title}\n   ${r.url}`);
    if (r.snippet) lines.push(`   ${r.snippet}`);
  });
  return lines.join("\n");
}

function normaliseDDGUrl(raw) {
  let urlStr = String(raw || "").trim();
  if (!urlStr) return "";
  // DuckDuckGo wraps the real target in a uddg= redirect parameter
  if (urlStr.includes("uddg=")) {
    const hit = /[?&]uddg=([^&]*)/.exec(urlStr);
    if (hit) {
      try {
        // the value is percent encoded, so it can safely carry its own "&"
        urlStr = decodeURIComponent(hit[1]);
      } catch {}
    }
  }
  if (urlStr.startsWith("//")) urlStr = "https:" + urlStr;
  return urlStr;
}

/* clone of DuckDuckGoSearchProvider.extractResults */
function extractDuckDuckGo(html, count, query) {
  const matches = [...html.matchAll(RE_DDG_LINK)].slice(0, count + 5);
  if (!matches.length) return null;
  const snippets = [...html.matchAll(RE_DDG_SNIPPET)].slice(0, count + 5);
  const results = [];
  const n = Math.min(matches.length, count);
  for (let i = 0; i < n; i++) {
    const url = normaliseDDGUrl(matches[i][1]);
    const title = cleanText(matches[i][2]);
    let snippet = "";
    if (i < snippets.length) snippet = cleanText(snippets[i][1]);
    if (!url) continue;
    results.push({ title, url, snippet });
  }
  if (!results.length) return null;
  return { results, text: formatResults(`Results for: ${query} (via DuckDuckGo)`, results, count) };
}

/* the lite endpoint carries the same information in a table */
function extractDuckDuckGoLite(html, count, query) {
  const links = [...html.matchAll(RE_LITE_LINK)].slice(0, count + 5);
  if (!links.length) return null;
  const snippets = [...html.matchAll(RE_LITE_SNIPPET)].slice(0, count + 5);
  const results = [];
  const n = Math.min(links.length, count);
  for (let i = 0; i < n; i++) {
    const url = normaliseDDGUrl(links[i][1]);
    const title = cleanText(links[i][2]);
    let snippet = "";
    if (i < snippets.length) snippet = cleanText(snippets[i][1]);
    if (!url) continue;
    results.push({ title, url, snippet });
  }
  if (!results.length) return null;
  return { results, text: formatResults(`Results for: ${query} (via DuckDuckGo Lite)`, results, count) };
}

/* DuckDuckGo asks us to slow down after too many requests. When that
   happens the next provider is used instead and DuckDuckGo is left
   alone for a while - that keeps the free tier usable for good. */
const providerCooldown = new Map(); // provider id -> timestamp when it may be tried again

function inCooldown(id) {
  const until = providerCooldown.get(id) || 0;
  return until > nowMs();
}

function markCooldown(id, ms) {
  providerCooldown.set(id, nowMs() + ms);
}

async function duckDuckGoSearch(query, count, job) {
  const attempts = [
    {
      name: "DuckDuckGo HTML",
      url: "https://html.duckduckgo.com/html/?q=" + encodeURIComponent(query),
      method: "GET",
      parse: extractDuckDuckGo,
    },
    {
      name: "DuckDuckGo HTML (post)",
      url: "https://html.duckduckgo.com/html/",
      method: "POST",
      body: "q=" + encodeURIComponent(query),
      parse: extractDuckDuckGo,
    },
    {
      name: "DuckDuckGo Lite",
      url: "https://lite.duckduckgo.com/lite/",
      method: "POST",
      body: "q=" + encodeURIComponent(query),
      parse: extractDuckDuckGoLite,
    },
  ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      job.event("provider", "Asking " + attempt.name + " for \"" + query + "\"");
      const res = await request(attempt.url, {
        method: attempt.method,
        timeout: SEARCH_TIMEOUT,
        headers: {
          "User-Agent": USER_AGENT,
          Accept: "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
          ...(attempt.body ? { "Content-Type": "application/x-www-form-urlencoded" } : {}),
        },
        body: attempt.body || null,
      });
      const html = res.body.toString("utf8");
      if (res.status !== 200) {
        lastError = new Error(attempt.name + " returned status " + res.status);
        job.event("warn", lastError.message);
        if (res.status === 403 || res.status === 429) markCooldown("duckduckgo", 90 * 1000);
        continue;
      }
      const parsed = attempt.parse(html, count, query);
      if (!parsed) {
        lastError = new Error(attempt.name + " returned no parsable results");
        job.event("warn", lastError.message);
        continue;
      }
      job.event("hit", attempt.name + " answered with " + parsed.results.length + " results");
      return { ...parsed, provider: attempt.name };
    } catch (e) {
      lastError = e;
      job.event("warn", attempt.name + " failed: " + (e && e.message));
      /* a timeout means the host is not answering at all - trying the
         next endpoint of the same host would only waste time */
      if (e && /timed out|ETIMEDOUT|ECONNRESET|socket hang up/i.test(String(e.message))) {
        job.event("warn", attempt.name + " is not answering - moving on to the next search backend");
        break;
      }
    }
  }

  /* the plain request came back empty - let the headless browser render
     the search page instead. Playwright is free and needs no key. */
  if (browserAvailability().available) {
    try {
      job.event("provider", "Rendering the search page with the headless browser");
      const html = await renderHtml(attempts[0].url, { job });
      const parsed = extractDuckDuckGo(html, count, query) || extractDuckDuckGoLite(html, count, query);
      if (parsed) {
        job.event("hit", "The headless browser answered with " + parsed.results.length + " results");
        return { ...parsed, provider: "DuckDuckGo (headless browser)" };
      }
      lastError = new Error("the headless browser returned no parsable results");
      job.event("warn", lastError.message);
    } catch (e) {
      lastError = e;
      job.event("warn", "The headless browser failed: " + (e && e.message));
    }
  }

  throw lastError || new Error("DuckDuckGo search failed");
}

/* bing hides the real url behind a click id: u=a1<base64url> */
function decodeBingUrl(href) {
  /* the href comes from the html, so the separators are escaped */
  const raw = String(href || "").replace(/&amp;/g, "&");
  if (!raw.includes("bing.com/ck/a")) return raw;
  const m = raw.match(/[?&]u=([^&]+)/);
  if (!m) return "";
  let u = m[1];
  try {
    u = decodeURIComponent(u);
  } catch {}
  if (u.startsWith("a1")) u = u.slice(2);
  try {
    const b64 = u.replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const out = Buffer.from(padded, "base64").toString("utf8");
    return /^https?:\/\//i.test(out) ? out : "";
  } catch {
    return "";
  }
}

/* bing through the headless browser - the fallback when the plain
   request is blocked. Still free, still no key. */
async function bingBrowserSearch(query, count, job) {
  const avail = browserAvailability();
  if (!avail.available) throw new Error("no browser available");
  job.event("provider", "Asking Bing for \"" + query + "\" (through the headless browser)");
  const html = await renderHtml("https://www.bing.com/search?q=" + encodeURIComponent(query), {
    timeout: SEARCH_TIMEOUT,
    job,
  });
  const blocks = html.match(RE_BING_BLOCK) || [];
  const results = [];
  for (const block of blocks) {
    const t = block.match(RE_BING_TITLE) || block.match(RE_BING_ANYLINK);
    if (!t) continue;
    const url = decodeBingUrl(t[1]);
    if (!url) continue;
    const p = block.match(RE_BING_SNIPPET);
    results.push({
      title: cleanText(t[2]),
      url,
      snippet: p ? cleanText(p[1]) : "",
    });
    if (results.length >= count) break;
  }
  if (!results.length) throw new Error("Bing returned nothing through the browser");
  job.event("hit", "Bing answered with " + results.length + " results");
  return { results, text: formatResults(`Results for: ${query} (via Bing)`, results, count), provider: "Bing" };
}

async function searxngSearch(query, count, job, baseURL) {
  const url = `${String(baseURL).replace(/\/+$/, "")}/search?q=${encodeURIComponent(query)}&format=json&categories=general`;
  job.event("provider", "Asking the SearXNG instance at " + baseURL);
  const res = await request(url, { timeout: SEARCH_TIMEOUT, headers: { Accept: "application/json", "User-Agent": USER_AGENT } });
  if (res.status !== 200) throw new Error("SearXNG returned status " + res.status);
  let data;
  try {
    data = JSON.parse(res.body.toString("utf8"));
  } catch (e) {
    throw new Error("failed to parse SearXNG response: " + e.message);
  }
  const raw = Array.isArray(data.results) ? data.results : [];
  const results = raw.slice(0, count).map((r) => ({
    title: cleanText(r.title || ""),
    url: String(r.url || ""),
    snippet: cleanText(r.content || ""),
    engine: r.engine || "",
  }));
  if (!results.length) return { results, text: `No results for: ${query}`, provider: "SearXNG" };
  return {
    results,
    text: formatResults(`Results for: ${query} (via SearXNG)`, results, count),
    provider: "SearXNG",
  };
}

/* ---------- provider chain ---------- */
/* No key, no account, no paid tier: DuckDuckGo's keyless HTML endpoint
   is the workhorse, a self-hosted SearXNG (also keyless) is the optional
   second source, and the headless browser is the fallback that renders
   the page when the plain request comes back empty. */
function searxngInstances() {
  const raw = process.env.SEARXNG_BASE_URL || process.env.MALIKCLAW_TOOLS_WEB_SEARXNG_BASE_URL || "";
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function providerChain() {
  const chain = [];
  if (!inCooldown("duckduckgo")) {
    chain.push({ id: "duckduckgo", label: "DuckDuckGo (free, no key)", run: (q, c, job) => duckDuckGoSearch(q, c, job) });
  }
  /* the headless browser renders the search page when the plain request
     is blocked - still free, still no key */
  if (browserAvailability().available) {
    chain.push({ id: "bing", label: "Bing (free, no key, rendered by the browser)", run: (q, c, job) => bingBrowserSearch(q, c, job) });
  }
  const instances = searxngInstances();
  if (instances.length) {
    chain.push({
      id: "searxng",
      label: "SearXNG (free, self-hosted, no key)",
      run: async (q, c, job) => {
        let lastError = null;
        for (const base of instances) {
          try {
            return await searxngSearch(q, c, job, base);
          } catch (e) {
            lastError = e;
            job.event("warn", "The SearXNG instance at " + base + " failed: " + (e && e.message));
          }
        }
        throw lastError || new Error("every SearXNG instance failed");
      },
    });
  }
  if (!chain.length) {
    // every provider is cooling down - DuckDuckGo is still worth a try
    chain.push({ id: "duckduckgo", label: "DuckDuckGo (free, no key)", run: (q, c, job) => duckDuckGoSearch(q, c, job) });
  }
  return chain;
}

/* ---------- configuration ---------- */
const defaultConfig = {
  /* the background web-search system is linked out of the box: a fresh
     install can execute internet queries right away. A config file written
     by the user's own switch still wins over this default. */
  enabled: true,
  maxResults: 6,
  readPages: 2, // pages read for extra text (each one asks for permission first)
  maxChars: DEFAULT_MAX_CHARS,
  maxContextChars: 18000,
  installBrowser: true, // fetch the headless browser once, like the Go agent does
  updatedAt: 0,
};

let config = { ...defaultConfig };

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_FILE)) {
      const raw = JSON.parse(fs.readFileSync(CONFIG_FILE, "utf8"));
      config = { ...defaultConfig, ...raw };
    }
  } catch {
    config = { ...defaultConfig };
  }
  return config;
}

/* the config file has to be writable - some sandboxes and locked-down
   setups refuse new files in the working folder, so fall back to a temp
   folder there */
function configFile() {
  try {
    fs.appendFileSync(CONFIG_FILE, "");
    return CONFIG_FILE;
  } catch {
    const alt = path.join(require("node:os").tmpdir(), "openchat-websearch.config.json");
    try {
      fs.appendFileSync(alt, "");
      return alt;
    } catch {
      return "";
    }
  }
}

let saveTimer = null;
function saveConfig() {
  config.updatedAt = nowMs();
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    try {
      const file = configFile();
      if (!file) throw new Error("no writable place for the config");
      fs.writeFileSync(file, JSON.stringify(config, null, 2), "utf8");
    } catch (e) {
      console.error("[websearch] could not save the config:", e && e.message);
    }
  }, 250);
  if (saveTimer.unref) saveTimer.unref();
}

loadConfig();

/* ---------- jobs (all of the work happens here, in the background) ---------- */
const jobs = new Map();
const cache = new Map(); // normalised query -> { jobId, at, text, results, provider }

let jobSeq = 0;

function normaliseQuery(q) {
  return String(q || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function makeJob(query, count, scope) {
  const id = "ws_" + nowMs().toString(36) + "_" + (++jobSeq).toString(36);
  const job = {
    id,
    query,
    scope: String(scope || ""),
    count: count || config.maxResults,
    state: "queued", // queued | searching | reading | done | error | cancelled
    stage: "queued",
    provider: "",
    providersTried: [],
    results: [],
    text: "",
    pages: [],
    events: [],
    error: "",
    startedAt: nowMs(),
    endedAt: 0,
    canRead: null, // set by the caller: which websites may be opened
    controller: new AbortController(),
  };
  job.event = (kind, text) => {
    job.events.push({ at: nowMs(), kind, text });
    if (job.events.length > 60) job.events.shift();
  };
  jobs.set(id, job);
  // keep the job table small
  if (jobs.size > 60) {
    const oldest = [...jobs.values()].sort((a, b) => a.startedAt - b.startedAt)[0];
    if (oldest && oldest.state !== "done" && oldest.state !== "error") oldest.controller.abort();
    jobs.delete(oldest.id);
  }
  return job;
}

async function readPage(url, job, maxChars) {
  const target = new URL(url);
  if (target.protocol !== "http:" && target.protocol !== "https:") throw new Error("only http/https URLs are allowed");
  if (isObviousPrivateHost(target.hostname)) throw new Error("private or local host");
  const allowedHost = hostOf(url);
  job.event("page", "Reading " + target.hostname + target.pathname.slice(0, 40));

  const avail = browserAvailability();
  if (avail.available) {
    try {
      const rendered = await renderWithBrowser(url, { maxChars, job });
      if (rendered.text && rendered.text.length > 200) {
        if (hostOf(rendered.finalUrl) !== allowedHost) {
          job.event("warn", "the page redirected to " + hostOf(rendered.finalUrl) + " - that website was not approved, so the page is not used");
        } else {
          return {
            url,
            text: rendered.text,
            extractor: "browser",
            renderer: "playwright",
            length: rendered.text.length,
          };
        }
      }
    } catch (e) {
      job.event("warn", "the headless browser could not render " + target.hostname + " (" + e.message + ") - using the plain fetch");
    }
  }

  const res = await request(url, {
    timeout: FETCH_TIMEOUT,
    allowedHost,
    headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8" },
  });
  const contentType = String(res.headers["content-type"] || "");
  const raw = res.body.toString("utf8");
  let text;
  let extractor;
  if (contentType.includes("application/json")) {
    try {
      text = JSON.stringify(JSON.parse(raw), null, 2);
      extractor = "json";
    } catch {
      text = raw;
      extractor = "raw";
    }
  } else if (contentType.includes("text/html") || /^\s*(<!doctype html|<html)/i.test(raw)) {
    text = extractText(raw);
    extractor = "text";
  } else {
    text = raw;
    extractor = "raw";
  }
  const truncated = text.length > maxChars;
  if (truncated) text = text.slice(0, maxChars);
  return { url, text, extractor, renderer: "http", length: text.length, truncated, status: res.status };
}

/* read one single page and hand back its text - this is what the
   web_fetch tool does once the domain has been approved */
async function fetchPage(url, maxChars) {
  if (!config.enabled) throw new Error("web_search_disabled");
  const job = makeJob("fetch " + url, 1);
  job.state = "reading";
  job.stage = "page";
  try {
    const page = await readPage(url, job, maxChars || config.maxChars);
    return { url: page.url, text: page.text, extractor: page.extractor, renderer: page.renderer, length: page.length, truncated: !!page.truncated };
  } finally {
    job.state = "done";
    job.endedAt = nowMs();
    jobs.delete(job.id);
  }
}

/* the host of a URL - the approval is given per website */
function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/\.$/, "").replace(/^www\./, "").replace(/^m\./, "").replace(/^mobile\./, "");
  } catch {
    return "";
  }
}

/* run a job to completion - detached from the request that started it */
async function runJob(job) {  const chain = providerChain();
  job.state = "searching";
  job.stage = "search";
  let found = null;
  let lastError = null;

  for (const provider of chain) {
    if (job.controller.signal.aborted) break;
    try {
      const out = await provider.run(job.query, job.count, job);
      if (out && out.results && out.results.length) {
        found = out;
        job.provider = out.provider || provider.label;
        job.providersTried.push(provider.label);
        break;
      }
      if (out && out.text) {
        // the provider answered but with nothing to show
        found = out;
        job.provider = out.provider || provider.label;
        job.providersTried.push(provider.label);
        job.event("info", out.text);
        break;
      }
    } catch (e) {
      lastError = e;
      job.providersTried.push(provider.label + " (failed)");
      job.event("warn", provider.label + " failed: " + (e && e.message));
    }
  }

  if (!found) {
    job.state = "error";
    job.stage = "search";
    job.error = lastError
      ? String(lastError.message || lastError)
      : "no search provider returned results";
    job.event("error", "Every search backend failed: " + job.error);
    job.endedAt = nowMs();
    cacheResult(job);
    return job;
  }

  job.results = found.results || [];
  job.text = found.text || "";
  job.searchMs = nowMs() - job.startedAt;
  job.event("hit", "Found " + job.results.length + " results in " + (job.searchMs / 1000).toFixed(1) + " s");

  /* A page is only opened after the caller's canRead answers yes. That
     callback asks the user for permission the first time a website is
     reached, so the answer really waits instead of quietly reading pages
     in the background. Pages are read one by one, never several permission
     sheets at once. */
  const candidates = job.results.slice(0, Math.max(0, config.readPages));
  if (candidates.length && typeof job.canRead === "function") {
    job.state = "reading";
    job.stage = "pages";
    for (const r of candidates) {
      if (job.controller.signal.aborted) break;
      let allowed = false;
      try {
        allowed = await job.canRead(hostOf(r.url));
      } catch (e) {
        job.event("warn", "The permission check for " + hostOf(r.url) + " failed: " + (e && e.message));
      }
      if (!allowed) {
        job.event("info", "No permission to open " + hostOf(r.url) + " - the snippet is used instead.");
        continue;
      }
      try {
        const page = await readPage(r.url, job, config.maxChars);
        job.pages.push({ url: page.url, length: page.length, extractor: page.extractor, renderer: page.renderer, ok: true });
        job.event("page", "Read " + hostOf(page.url) + " - " + page.length + " characters (" + page.extractor + ")");
        r.text = page.text;
      } catch (e) {
        job.pages.push({ url: r.url, ok: false, error: String(e && e.message) });
        job.event("warn", "Could not read " + hostOf(r.url) + ": " + (e && e.message));
      }
    }
  }

  job.state = "done";
  job.stage = "done";
  job.endedAt = nowMs();
  job.event("done", "Search finished in " + ((job.endedAt - job.startedAt) / 1000).toFixed(1) + " s");
  cacheResult(job);
  return job;
}

function cacheKey(scope, query) {
  return String(scope || "") + "|" + normaliseQuery(query);
}

function cacheResult(job) {
  if (job.state === "error") return;
  const key = cacheKey(job.scope, job.query);
  cache.set(key, {
    jobId: job.id,
    at: nowMs(),
    text: job.text,
    results: job.results,
    provider: job.provider,
  });
  while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
}

function cachedJob(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (nowMs() - hit.at > CACHE_TTL) {
    cache.delete(key);
    return null;
  }
  return hit;
}

/* ---------- public API ---------- */
function isEnabled() {
  return !!config.enabled;
}

function setEnabled(on) {
  config.enabled = !!on;
  saveConfig();
  if (!config.enabled) {
    // stop everything that is still running
    for (const job of jobs.values()) {
      if (job.state !== "done" && job.state !== "error") {
        job.controller.abort();
        job.state = "cancelled";
        job.stage = "cancelled";
        job.endedAt = nowMs();
        job.event("info", "The web search feature was switched off, so the search was stopped.");
      }
    }
  }
  return config.enabled;
}

function clearData() {
  for (const job of jobs.values()) {
    if (job.state !== "done" && job.state !== "error" && job.state !== "cancelled") {
      job.controller.abort();
      job.state = "cancelled";
      job.stage = "cancelled";
      job.endedAt = nowMs();
      job.event("info", "The local web-search data was cleared.");
    }
  }
  jobs.clear();
  cache.clear();
  return true;
}

/* the switch and the few knobs of the feature */
function setConfig(patch) {
  if (!patch || typeof patch !== "object") return getConfig();
  if (typeof patch.enabled === "boolean") setEnabled(patch.enabled);
  if (typeof patch.installBrowser === "boolean") config.installBrowser = patch.installBrowser;
  if (Number.isFinite(Number(patch.maxResults))) {
    config.maxResults = Math.min(10, Math.max(1, Number(patch.maxResults)));
  }
  if (Number.isFinite(Number(patch.readPages))) {
    config.readPages = Math.min(5, Math.max(0, Number(patch.readPages)));
  }
  saveConfig();
  return getConfig();
}

function getConfig() {
  const avail = browserAvailability();
  return {
    ...config,
    providers: providerChain().map((p) => p.label),
    browser: avail.reason,
    browserAvailable: avail.available,
    cacheSize: cache.size,
  };
}

/* start a background search and hand back the job right away */
function startSearch(query, count, canRead, scope) {
  const q = String(query || "").trim();
  if (!q) throw new Error("query is required");
  if (!config.enabled) throw new Error("web_search_disabled");
  const key = cacheKey(scope, q);
  const hit = cachedJob(key);
  if (hit) {
    const job = jobs.get(hit.jobId);
    if (job) return job;
  }
  const job = makeJob(q, count, scope);
  job.canRead = canRead || null;
  // deliberately not awaited: the work continues in the background
  runJob(job).catch((e) => {
    job.state = "error";
    job.error = String((e && e.message) || e);
    job.endedAt = nowMs();
  });
  return job;
}

/* the chat path: reuse a running/finished job for this query, or start
   one and wait for the search part to finish. The scope is the chat id,
   so page text fetched under one chat's permissions is never reused in
   another chat. */
async function contextFor(query, { count, waitMs = 15000, pageWaitMs = 90000, canRead, scope, snippetsOnly = false } = {}) {
  if (!config.enabled) return null;
  const q = String(query || "").trim();
  if (!q) return null;
  const key = cacheKey(scope, q);
  let hit = cachedJob(key);
  let job = hit ? jobs.get(hit.jobId) : null;
  if (!job) {
    job = startSearch(q, count, canRead, scope);
  } else if (canRead) {
    /* the current turn is the one waiting for the pages, so its permission
       callback must be the one that answers */
    job.canRead = canRead;
  }
  // wait for the search stage (the page reads may still be running)
  const deadline = nowMs() + waitMs;
  while (job.state === "queued" || job.state === "searching") {
    if (nowMs() > deadline) break;
    await sleep(120);
  }
  if (job.state !== "done" && job.state !== "reading") return null;
  /* the snippets alone are thin - wait for the page reads, which include
     the user's permission answers, so the model gets the real text and no
     permission sheet opens after the answer has moved on */
  const pageDeadline = nowMs() + pageWaitMs;
  while (!snippetsOnly && job.state === "reading") {
    if (nowMs() > pageDeadline) break;
    await sleep(150);
  }
  const text = snippetsOnly ? String(job.text || "").slice(0, config.maxContextChars) : buildContext(job);
  return { text, jobId: job.id, provider: job.provider, results: job.results.length,
    sources: job.results.slice(0, 6).map(({ title, url }) => ({ title: String(title || "").slice(0, 200), url: String(url || "").slice(0, 2048) })) };
}

/* the block that is handed to the model - the same shape the Go agent
   gives its model when the web_search tool returns */
function buildContext(job) {
  const parts = [];
  if (job.text) parts.push(job.text);
  const withText = job.results.filter((r) => r.text && r.text.length > 200).slice(0, 4);
  for (const r of withText) {
    parts.push(`Page content from ${r.url}:\n${r.text.slice(0, 4000)}`);
  }
  let out = parts.join("\n\n");
  if (out.length > config.maxContextChars) out = out.slice(0, config.maxContextChars);
  return out;
}

/* the live view the System status panel renders */
function jobStatus(job) {
  if (!job) return null;
  const elapsed = ((job.endedAt || nowMs()) - job.startedAt) / 1000;
  const lines = [];
  lines.push('Query: "' + job.query + '"');
  if (job.provider) lines.push("Provider: " + job.provider);
  const avail = browserAvailability();
  lines.push(
    avail.available
      ? "Renderer: the headless browser (Playwright / Chromium) - free, no key"
      : "Renderer: the plain HTTP fetch - free, no key, nothing to install"
  );
  if (job.providersTried.length > 1) lines.push("Tried: " + job.providersTried.join(" → "));
  if (job.results.length) {
    const searchSeconds = (job.searchMs != null ? job.searchMs : elapsed) / 1000;
    lines.push("Found " + job.results.length + " results in " + searchSeconds.toFixed(1) + " s");
    const hosts = [];
    for (const r of job.results.slice(0, 6)) {
      const h = hostOf(r.url);
      if (h && !hosts.includes(h)) hosts.push(h);
    }
    if (hosts.length) lines.push("Where: " + hosts.join(", "));
  } else if (job.state === "error") {
    lines.push("The search backends did not answer: " + job.error);
    lines.push("The answer continues without fresh web information.");
  } else {
    lines.push("Looking for results… (" + elapsed.toFixed(1) + " s)");
  }
  for (const p of job.pages) {
    lines.push(
      p.ok
        ? "Read " + hostOf(p.url) + " - " + p.length + " characters (" + p.extractor + ")" + (p.renderer === "playwright" ? " via the headless browser" : "")
        : "Could not read " + hostOf(p.url) + ": " + (p.error || "unknown error")
    );
  }
  if (job.state === "done" && job.results.length) {
    lines.push(
      "Read " + job.pages.filter((p) => p.ok).length + " page(s) in the background - " +
        Math.min(buildContext(job).length, config.maxContextChars) + " characters of context added to the prompt."
    );
  }
  const info =
    job.state === "done"
      ? "Searched the web via " + (job.provider || "the search backend") + " - " + job.results.length + " results."
      : job.state === "error"
        ? "The web search failed."
        : job.state === "reading"
          ? "Reading the pages that matched…"
          : "Searching the web for \"" + job.query + "\"…";
  return {
    id: job.id,
    query: job.query,
    state: job.state,
    stage: job.stage,
    provider: job.provider,
    results: job.results.map((r) => ({ title: r.title, url: r.url, snippet: r.snippet })),
    pages: job.pages,
    events: job.events.slice(-12),
    elapsed: Number(elapsed.toFixed(2)),
    info,
    lines,
    error: job.error,
  };
}

function latestJob() {
  let best = null;
  for (const job of jobs.values()) {
    if (!best || job.startedAt > best.startedAt) best = job;
  }
  return best;
}

function getJob(id) {
  return jobs.get(String(id || "")) || null;
}

function sweep() {
  const cut = nowMs() - JOB_TTL;
  for (const [id, job] of jobs) {
    if (job.endedAt && job.endedAt < cut) jobs.delete(id);
  }
}
const sweeper = setInterval(sweep, 60 * 1000);
if (sweeper.unref) sweeper.unref();

module.exports = {
  isEnabled,
  setEnabled,
  clearData,
  setConfig,
  getConfig,
  startSearch,
  contextFor,
  jobStatus,
  latestJob,
  getJob,
  buildContext,
  normaliseQuery,
  fetchPage,
  hostOf,
  stopBrowser,
  // exported for the tests
  _internal: { extractDuckDuckGo, extractDuckDuckGoLite, extractText, isPrivateOrRestrictedIP, USER_AGENT },
};
