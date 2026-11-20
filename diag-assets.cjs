/* diag-assets.cjs — reachability probe for every asset the v86 boot page loads.
   Fetches each URL (20s timeout) and prints a table: status, contentType, bytes, CORS headers.
   Run: node diag-assets.cjs */
const ASSETS = [
  "https://cdn.jsdelivr.net/npm/v86@0.5.473+g315b2b0/build/libv86.mjs",
  "https://cdn.jsdelivr.net/npm/v86@0.5.473+g315b2b0/build/v86.wasm",
  "https://cdn.jsdelivr.net/gh/copy/v86@315b2b0b758703ef0e6cc7b4088d6068f83f3c20/bios/seabios.bin",
  "https://cdn.jsdelivr.net/gh/copy/v86@315b2b0b758703ef0e6cc7b4088d6068f83f3c20/bios/vgabios.bin",
  "https://i.copy.sh/buildroot-bzimage68.bin",
];

const fmt = (n) => (n >= 1048576 ? (n / 1048576).toFixed(2) + "MB" : (n / 1024).toFixed(1) + "KB");

(async () => {
  const rows = [];
  for (const url of ASSETS) {
    const t0 = Date.now();
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const res = await fetch(url, { signal: ctl.signal });
      const buf = Buffer.from(await res.arrayBuffer());
      rows.push({
        url,
        status: res.status,
        ok: res.ok,
        contentType: res.headers.get("content-type") || "",
        bytes: buf.length,
        cors: res.headers.get("access-control-allow-origin") || "(none)",
        elapsedMs: Date.now() - t0,
      });
    } catch (err) {
      rows.push({
        url,
        status: "ERR",
        ok: false,
        contentType: "",
        bytes: 0,
        cors: "",
        elapsedMs: Date.now() - t0,
        error: (err && err.cause && (err.cause.code || err.cause.message)) || (err && err.name) || String(err),
      });
    } finally {
      clearTimeout(timer);
    }
  }
  console.log("url".padEnd(95), "status".padEnd(7), "bytes".padEnd(10), "time".padEnd(7), "cors");
  console.log("-".repeat(140));
  for (const r of rows) {
    const label = r.url.length > 93 ? "…" + r.url.slice(-92) : r.url;
    const size = r.bytes ? fmt(r.bytes) : "";
    const time = (r.elapsedMs / 1000).toFixed(1) + "s";
    const err = r.error ? "  ERROR=" + r.error : "";
    console.log(label.padEnd(95), String(r.status).padEnd(7), String(size).padEnd(10), time.padEnd(7), r.cors + err);
  }
  process.exit(0);
})().catch((e) => { console.error("diag-assets crashed:", e); process.exit(1); });
