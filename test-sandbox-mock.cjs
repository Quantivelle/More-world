/* test-sandbox-mock.cjs — Node mock test for sandbox.js (no browser).
   Simulates the v86 VM: serial output bytes, a fake busybox-ish shell with
   a small in-memory filesystem, and the echo/protocol the serial console
   produces. Verifies boot, exec markers, file ops, and error paths.

   Run: node test-sandbox-mock.cjs   (exit 0 = all pass, 1 = failure) */

const fs = require("fs");
const path = require("path");
const assert = require("node:assert/strict");

(async () => {
  const results = [];
  const check = (name, fn) => results.push({ name, fn });

  /* import the ESM module via data: URL (it has no node_modules deps) */
  const src = fs.readFileSync(path.join(__dirname, "sandbox.js"), "utf8");
  const mod = await import("data:text/javascript;base64," + Buffer.from(src).toString("base64"));
  const {
    bootSandbox, exec, writeFile, readFile, listDir, deleteFile,
    __resetSandboxForTests,
  } = mod;

  /* ---------- fake v86 ---------- */
  class FakeV86 {
    constructor(options) {
      this.options = options;
      this.listeners = {};
      this.files = new Map();               /* path -> string content */
      this.dirs = new Set(["/"]);
      this.lastExit = 0;
      if (FakeV86.mode === "construct-throws") {
        throw new Error("simulated V86 construction failure");
      }
      if (FakeV86.mode !== "silent") {
        setTimeout(() => this._feed("\nWelcome to Buildroot 2024.02 (ttyS0)\n\n~% "), 0);
      }
    }
    add_listener(ev, cb) { (this.listeners[ev] = this.listeners[ev] || []).push(cb); }
    serial0_send(str) {
      if (FakeV86.mode === "silent") return;
      this._handleLine(String(str).replace(/\n$/, ""));
    }
    _feed(text) {
      const cbs = this.listeners["serial0-output-byte"] || [];
      for (const ch of text) {
        const byte = ch.charCodeAt(0);
        for (const cb of cbs) cb(byte);
      }
    }
    _handleLine(line) {
      this._feed(line + "\n"); /* terminal echo */
      let m;
      if ((m = /^echo (__SBXSTART\d+__)$/.exec(line))) { this._feed(m[1] + "\n"); return; }
      if ((m = /^echo (__SBXEND)(\d+):\$\?__$/.exec(line))) { this._feed("__SBXEND" + m[2] + ":" + this.lastExit + "__\n~% "); this.lastExit = 0; return; }
      if (line === "mkdir -p /workspace" || line === "mkdir -p /workspace ") { this.dirs.add("/workspace"); this.lastExit = 0; return; }
      if ((m = /^mkdir -p '(.+)'$/.exec(line))) { this.dirs.add(m[1]); this.lastExit = 0; return; }
      if (line === "uname -a") { this._feed("Linux buildroot 6.8.0 #1 SMP i686 GNU/Linux\n"); this.lastExit = 0; return; }
      if (line === ": > '/workspace/empty.txt'") { this.files.set("/workspace/empty.txt", ""); this.lastExit = 0; return; }
      if ((m = /^printf '%b' '((?:\\[0-7]{3})*)' (>|>>) '(.+)'$/.exec(line))) {
        const octs = m[1].match(/\\[0-7]{3}/g) || [];
        const buf = Buffer.from(octs.map((o) => parseInt(o.slice(1), 8)));
        const prev = m[2] === ">>" ? (this.files.get(m[3]) || "") : "";
        this.files.set(m[3], prev + buf.toString("binary"));
        this.lastExit = 0; return;
      }
      if ((m = /^od -An -v -tx1 '(.+)'$/.exec(line))) {
        if (this.files.has(m[1])) {
          const buf = Buffer.from(this.files.get(m[1]), "binary");
          let out = "";
          for (let i = 0; i < buf.length; i += 16) {
            out += Array.from(buf.slice(i, i + 16)).map((b) => b.toString(16).padStart(2, "0")).join(" ") + "\n";
          }
          this._feed(out + "\n"); this.lastExit = 0;
        } else { this._feed("od: " + m[1] + ": No such file or directory\n"); this.lastExit = 1; }
        return;
      }
      if ((m = /^ls -la '(.+)'$/.exec(line))) {
        if (!this.dirs.has(m[1])) { this._feed(m[1] + ": not found\n"); this.lastExit = 1; return; }
        const names = [...this.files.keys()]
          .filter((f) => path.posix.dirname(f) === m[1])
          .map((f) => path.posix.basename(f));
        let out = "drwxr-xr-x 1 root root 40 Jan  1 00:00 .\ndrwxr-xr-x 1 root root 40 Jan  1 00:00 ..\n";
        if (names.includes("a.txt")) out += "-rw-r--r-- 1 root root 13 Jan  1 00:00 a.txt\n";
        this._feed(out); this.lastExit = 0; return;
      }
      if ((m = /^rm '(.+)'$/.exec(line))) { this.files.delete(m[1]); this.lastExit = 0; return; }
      if ((m = /^echo (.+)$/.exec(line))) { this._feed(m[1] + "\n"); this.lastExit = 0; return; }
      this.lastExit = 0;
    }
  }
  FakeV86.mode = "ok";

  const fresh = () => { FakeV86.mode = "ok"; __resetSandboxForTests(); };

  check("T1 happy path: boot → uname → write/read → list → delete/verify", async () => {
    fresh();
    const handle = await bootSandbox({ V86: FakeV86, bootTimeoutMs: 2000 });
    assert.ok(!handle.error, "boot failed: " + handle.error);
    const u = await exec("uname -a");
    assert.equal(u.exit, 0);
    assert.match(u.stdout, /Linux buildroot/);
    const w = await writeFile("/workspace/a.txt", "openchat-v86");
    assert.ok(w.ok, "write failed: " + JSON.stringify(w));
    const r = await readFile("/workspace/a.txt");
    assert.equal(r.content, "openchat-v86");
    const l = await listDir("/workspace");
    assert.match(l.stdout, /a\.txt/);
    const d = await deleteFile("/workspace/a.txt");
    assert.ok(d.ok);
    const r2 = await readFile("/workspace/a.txt");
    assert.ok(r2.error, "expected error reading deleted file");
  });

  check("T2 bootSandbox returns {error} (never throws) when V86 constructor fails", async () => {
    FakeV86.mode = "construct-throws";
    __resetSandboxForTests();
    const handle = await bootSandbox({ V86: FakeV86 });
    assert.ok(handle.error, "expected error handle");
    assert.match(handle.error, /bootSandbox failed/);
  });

  check("T3 bootSandbox returns {error} on timeout when VM never prompts", async () => {
    FakeV86.mode = "silent";
    __resetSandboxForTests();
    const handle = await bootSandbox({ V86: FakeV86, bootTimeoutMs: 150 });
    assert.ok(handle.error, "expected error handle");
    assert.match(handle.error, /timed out/);
  });

  check("T4 exec before boot returns {error} (never throws)", async () => {
    fresh();
    const r = await exec("echo hi");
    assert.ok(r.error);
    assert.match(r.error, /not booted/);
  });

  check("T5 exec rejects multi-line commands", async () => {
    fresh();
    await bootSandbox({ V86: FakeV86, bootTimeoutMs: 2000 });
    const r = await exec("echo a\necho b");
    assert.ok(r.error);
    assert.match(r.error, /single line/);
  });

  check("T6 toolSchema exposes exactly the 5 expected tools with valid shapes", async () => {
    const tsrc = fs.readFileSync(path.join(__dirname, "toolSchema.js"), "utf8");
    const tmod = await import("data:text/javascript;base64," + Buffer.from(tsrc).toString("base64"));
    const schema = tmod.SANDBOX_TOOL_SCHEMA || tmod.default;
    assert.ok(Array.isArray(schema));
    assert.deepEqual(schema.map((t) => t.function.name), ["exec", "read_file", "write_file", "list_dir", "download"]);
    for (const tool of schema) {
      assert.equal(tool.type, "function");
      assert.ok(tool.function.description.length > 20, tool.function.name + " description too short");
      assert.equal(tool.function.parameters.type, "object");
      assert.ok(Array.isArray(tool.function.parameters.required));
      for (const req of tool.function.parameters.required) {
        assert.ok(tool.function.parameters.properties[req], tool.function.name + " requires missing property: " + req);
      }
    }
    assert.ok(!schema.some((t) => /upload/i.test(t.function.name)), "no upload tool allowed");
  });

  let passed = 0;
  for (const { name, fn } of results) {
    try {
      await fn();
      passed += 1;
      console.log("PASS " + name);
    } catch (err) {
      console.error("FAIL " + name);
      console.error("     " + (err && err.stack ? err.stack.split("\n").join("\n     ") : err));
    }
  }
  console.log("\ntest-sandbox-mock: " + passed + "/" + results.length + " tests passed");
  process.exit(passed === results.length ? 0 : 1);
})().catch((err) => {
  console.error("test-sandbox-mock crashed:", err && err.stack ? err.stack : err);
  process.exit(1);
});
