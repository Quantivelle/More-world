/* Live-server HTTP regression test — the vendored module routes the app
   actually imports.

   Boots the repo's own server.js on an ephemeral port and GETs every
   root-relative URL the app dynamically imports — enumerated from the
   source, never a hard-coded list — and asserts a 200, a JS/wasm MIME and
   a non-empty body. Also asserts the SPA fallback never swallows /tools/**:
   a deliberately nonexistent path must 404, not 200 + HTML.

   This is the class of bug where the browser reports "failed to load the
   module" because the route is wrong — the app boots fine and every other
   surface looks green, so the only honest check is the request itself.

   Run: node test-vendored-routes.cjs */

const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const net = require("node:net");
const { spawn } = require("node:child_process");

const ROOT = __dirname;
const JAVASCRIPT_MIMES = ["text/javascript", "application/javascript", "application/x-javascript"];
const WASM_MIME = "application/wasm";

let pass = 0;
const fails = [];
const check = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok   " + name); }
  else { fails.push(name); console.log("  FAIL " + name + (extra ? " — " + extra : "")); }
};

/* ---- derive the URL list from source (never a hard-coded mirror) -------- */

function rootRelativeFor(fromFile, spec) {
  // spec is what the source hands to import() or new URL(); resolve it
  // relative to the importing file and treat it as root-relative.
  const resolved = path.posix.normalize(
    path.posix.join(path.posix.dirname(fromFile), spec)
  );
  if (resolved.startsWith("..")) return null;
  return "/" + resolved;
}

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function dynamicImportSpecs(src) {
  const specs = [];
  for (const m of src.matchAll(/(?:import|importAppModule)\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);
  for (const m of src.matchAll(/new URL\(\s*["']([^"']+)["']\s*,\s*import\.meta\.url/g)) specs.push(m[1]);
  return specs;
}

const urls = new Set();

// 1. the app's own lazy imports (app.js + the js/* modules)
for (const file of ["app.js", ...fs.readdirSync(path.join(ROOT, "js")).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`)]) {
  const src = fs.readFileSync(path.join(ROOT, file), "utf8");
  for (const spec of dynamicImportSpecs(src)) {
    if (/^https?:\/\//.test(spec)) continue; // CDN-pinned — not served same-origin
    const rel = rootRelativeFor(file, spec);
    if (rel) urls.add(rel);
  }
}

// 2. the vendored clawpdf graph — every relative import + every new URL()
//    inside the vendored sources (browser.js's siblings and the wasm)
const clawpdfDist = path.join(ROOT, "tools", "clawpdf", "dist");
for (const file of walkFiles(clawpdfDist)) {
  if (!file.endsWith(".js")) continue;
  const src = fs.readFileSync(file, "utf8");
  const fromRoot = path.relative(ROOT, file).split(path.sep).join("/");
  for (const spec of dynamicImportSpecs(src)) {
    if (spec.startsWith("node:")) continue; // node builtins / dynamic node imports
    const rel = rootRelativeFor(fromRoot, spec);
    if (rel) urls.add(rel);
  }
  for (const m of src.matchAll(/from\s*["'](\.[^"']+)["']/g)) {
    const rel = rootRelativeFor(fromRoot, m[1]);
    if (rel) urls.add(rel);
  }
}

const sortedUrls = [...urls].sort();

// cross-check every derived URL against the on-disk tree — a renamed or
// deleted vendored file fails loudly here, before the server boots
check("every dynamic-import URL resolves inside the repo root", sortedUrls.length > 0);
for (const url of sortedUrls) {
  const rel = url.replace(/^\//, "");
  const onDisk = path.join(ROOT, rel);
  check(`source-derived URL exists on disk: ${rel}`,
    fs.existsSync(onDisk) && fs.statSync(onDisk).isFile(),
    `missing ${rel}`);
}

/* ---- boot the repo server on an ephemeral port ---------------------------- */

function getFreePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer();
    s.unref();
    s.on("error", reject);
    s.listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
}

async function get(port, urlPath) {
  return new Promise((resolve, reject) => {
    const req = http.get({
      host: "127.0.0.1",
      port,
      path: urlPath,
      headers: { accept: "*/*" },
    }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.setTimeout(10000, () => req.destroy(new Error("timeout")));
  });
}

async function boot() {
  const port = await getFreePort();
  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", RESPAN_API_KEY: "" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out = "";
  const wait = (needle, timeoutMs) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for "${needle}"; got: ${out.slice(0, 400)}`)), timeoutMs);
    child.stdout.on("data", (d) => {
      out += d.toString();
      if (out.includes(needle)) { clearTimeout(timer); resolve(); }
    });
    child.on("exit", () => { clearTimeout(timer); reject(new Error(`server exited early; got: ${out.slice(0, 400)}`)); });
  });
  await wait(`http://127.0.0.1:${port}`, 30000);
  // a couple of warm-up probes — the first request spins up the static path
  await get(port, "/index.html").catch(() => {});
  return { child, port };
}

async function main() {
  const { child, port } = await boot();
  try {
    for (const url of sortedUrls) {
      const rel = url.replace(/^\//, "");
      const ext = path.extname(rel).toLowerCase();
      let res;
      try { res = await get(port, url); }
      catch (e) { check(`GET ${url}`, false, String(e.message)); continue; }
      check(`GET ${url} → 200`, res.status === 200, `got ${res.status}`);
      check(`GET ${url} → non-empty body`, res.body.length > 0, `got ${res.body.length} bytes`);
      check(`GET ${url} → non-HTML content-type`,
        !/text\/html/i.test(String(res.headers["content-type"] || "")),
        `got ${res.headers["content-type"]}`);
      if (ext === ".js" || ext === ".mjs") {
        check(`GET ${url} → JS MIME`, JAVASCRIPT_MIMES.some((m) => String(res.headers["content-type"] || "").startsWith(m)),
          `got ${res.headers["content-type"]}`);
      } else if (ext === ".wasm") {
        check(`GET ${url} → application/wasm`,
          String(res.headers["content-type"] || "").startsWith(WASM_MIME),
          `got ${res.headers["content-type"]}`);
      }
    }

    // the SPA fallback must never swallow /tools/** — a deliberately
    // nonexistent path must 404, not return index.html
    const missing = await get(port, "/tools/clawpdf/dist/definitely-nonexistent.js");
    check("nonexistent path under tools/ → 404 (not index.html)",
      missing.status === 404,
      `got ${missing.status} with ${missing.headers["content-type"]}`);
    check("nonexistent path body is NOT the SPA index.html",
      !/<\s*html/i.test(missing.body.toString("utf8").slice(0, 4096)),
      "body looks like index.html");
  } finally {
    child.kill("SIGTERM");
    await new Promise((resolve) => {
      const t = setTimeout(() => { child.kill("SIGKILL"); resolve(); }, 3000);
      child.once("exit", () => { clearTimeout(t); resolve(); });
    });
  }

  console.log(`\n${pass} passed, ${fails.length} failed`);
  if (fails.length) {
    console.log("failures: " + fails.join("; "));
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("unhandled test error:", err);
  process.exit(1);
});
