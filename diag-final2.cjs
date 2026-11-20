/* diag-final2.cjs — static-serve the repo root on port 8000 (GitHub-Pages-like
   MIME types) and GET every asset the boot page loads, including the now-vendored
   guest kernel and initrd. Reports HTTP status, content-type and byte size.
   All dependencies are local — there is no REMOTE asset anymore.
   Run: node diag-final2.cjs   (exits 0 only if every asset is 200 and non-zero) */

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = __dirname;
const PORT = 8000;
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm",
  ".bin": "application/octet-stream",
  ".iso": "application/octet-stream",
};

const ASSETS = [
  "/sanity_sandbox_final.html",
  "/sandbox.js",
  "/toolSchema.js",
  "/assets/libv86.mjs",
  "/assets/v86.wasm",
  "/assets/bios/seabios.bin",
  "/assets/bios/vgabios.bin",
  "/assets/buildroot-bzimage.bin",
  "/assets/rootfs.bin",
];

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent(new URL(req.url, `http://localhost:${PORT}`).pathname);
  const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const filePath = path.resolve(ROOT, rel);
  if (!filePath.startsWith(ROOT + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404).end("not found"); return; }
    res.writeHead(200, { "content-type": MIME[path.extname(filePath).toLowerCase()] || "application/octet-stream" });
    res.end(data);
  });
});

server.listen(PORT, "127.0.0.1", async () => {
  let allOk = true;
  for (const asset of ASSETS) {
    try {
      const res = await fetch(`http://127.0.0.1:${PORT}${asset}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const ok = res.status === 200 && buf.length > 0;
      if (!ok) allOk = false;
      console.log(String(res.status).padEnd(4), String(res.headers.get("content-type") || "").padEnd(34), String(buf.length).padStart(9) + "B", asset);
    } catch (err) {
      allOk = false;
      console.log("ERR ", String((err && err.message) || err), asset);
    }
  }
  server.close(() => process.exit(allOk ? 0 : 1));
});
