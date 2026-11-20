/* ============================================================
   sandbox.js — v86-based browser "AI computer" sandbox.
   ES module. Boots a real x86 VM entirely client-side via v86
   and drives it over the serial console. No COOP/COEP/
   SharedArrayBuffer required — v86 does not use them.

   Guest image: Linux (buildroot, uClibc busybox) extracted from the
   v86 project's linux.iso (VGA console by default). We boot the
   kernel directly with  init=/bin/sh  on  console=ttyS0  so the
   shell is reachable on the serial port with no login and no
   getty (the stock inittab would spawn one). The rootfs is an
   ext2 ramdisk image (assets/rootfs.bin). The image has no
   base64 applet — file ops therefore use  printf '%b'  (write)
   and  od -An -tx1  (read).

   Public API:
     bootSandbox([opts])  → handle | {error}
     exec(command)        → {stdout, stderr, exit} | {error}
     writeFile(path, s)   → {ok, path, bytes} | {error}
     readFile(path)       → {content, bytes} | {error}   (utf-8)
     listDir(path)        → {stdout} | {error}
     deleteFile(path)     → {ok} | {error}
     downloadFile(path)   → {ok, path, bytes} | {error}  (browser only)

   All methods resolve; they never throw. Errors come back as
   {error: string}.
   ============================================================ */

/* Self-hosted in the repo (assets/) — no runtime dependency on jsDelivr or i.copy.sh
   for the emulator, WASM or BIOS. Vendored from v86@0.5.473+g315b2b0 (build/) and the
   pinned copy/v86 commit 315b2b0 (bios/). */
const CDN_BASE = "./assets";
export const V86_CDN = CDN_BASE + "/libv86.mjs";
const WASM_URL = CDN_BASE + "/v86.wasm";
const BIOS_BASE = CDN_BASE + "/bios";
/* vendored guest kernel + ext2 ramdisk rootfs, extracted from copy/images linux.iso */
const KERNEL_URL = "./assets/buildroot-bzimage.bin";
const INITRD_URL = "./assets/rootfs.bin";
const KERNEL_CMDLINE = "console=ttyS0 init=/bin/sh rw ramdisk_size=8192";
const BOOT_PROBE = "__SBXBOOT__";
const PROBE_CMD = "echo " + BOOT_PROBE;

const MARKER_START = "__SBXSTART";
const MARKER_END = "__SBXEND";
const BOOT_TIMEOUT_MS = 240000;
const EXEC_TIMEOUT_MS = 30000;
const SOFT_CAP = 1024 * 1024;      /* trim buffer down to this after exec */
const HARD_CAP = 8 * 1024 * 1024;  /* emergency: never grow unbounded */

/* ---------------- state (module singleton) ---------------- */
let emulator = null;
let booted = false;
let bootedHandle = null;
let bootTimeMs = 0;
let buffer = "";
let pendingBoot = null;   /* {resolve, reject, timer} */
let currentExec = null;   /* {id, command, startTs, timer, resolve} */
let queue = Promise.resolve();
let execId = 0;
let serialTap = null; /* optional opts.onSerialText(chunk: string) hook */

const now = () => (globalThis.performance && performance.now ? performance.now() : Date.now());

const octalEscapes = (bytes) =>
  bytes.reduce((s, b) => s + "\\" + b.toString(8).padStart(3, "0"), "");
const esc = (p) => "'" + String(p).replace(/'/g, "'\\''") + "'";
const isAbs = (p) => typeof p === "string" && p.startsWith("/");
const dirname = (p) => {
  const i = String(p).lastIndexOf("/");
  return i > 0 ? String(p).slice(0, i) : (i === 0 ? "/" : "");
};

/* ---------------- serial plumbing ---------------- */

/* find lines whose ENTIRE text equals the marker (the terminal echo of our
   own input lines always carries an "echo " prefix, so exact-line matching
   unambiguously selects the shell's real marker output) */
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function tryFinishCurrentExec() {
  const cur = currentExec;
  if (!cur) return;

  const startRe = new RegExp("(^|\\n)(" + escapeRe(MARKER_START + cur.id + "__") + ")(\\n|$)");
  const ms = startRe.exec(buffer);
  if (!ms) return;
  const bodyStart = ms.index + ms[1].length + ms[2].length; /* right after the real start-marker line's text */

  const endRe = new RegExp("(^|\\n)(" + escapeRe(MARKER_END + cur.id + ":") + "([0-9]+)__)(\\n|$)");
  const me = endRe.exec(buffer.slice(bodyStart));
  if (!me) return;
  const exit = Number(me[3]);
  const endLineStart = bodyStart + me.index + me[1].length;
  const body = buffer.slice(bodyStart, bodyStart + me.index);
  buffer = buffer.slice(endLineStart + me[2].length);
  if (buffer.length > SOFT_CAP) buffer = buffer.slice(-SOFT_CAP);

  const kept = body.split("\n").filter((l) => {
    const t = l.trim();
    if (t === cur.command.trim()) return false;               /* terminal echo of the command line */
    if (t.startsWith("echo " + MARKER_END)) return false;      /* terminal echo of the end-marker line */
    return true;
  });
  const stdout = kept.join("\n").replace(/^\n+/, "").replace(/\s+$/, "");

  clearTimeout(cur.timer);
  currentExec = null;
  cur.resolve({ stdout, stderr: "", exit: Number.isFinite(exit) ? exit : null });
}

function onSerialByte(b) {
  const ch = String.fromCharCode(b);
  if (ch === "\r") return; /* normalize CRLF -> LF */
  buffer += ch;
  if (serialTap) { try { serialTap(ch); } catch (e) { /* never let the tap break the VM */ } }

  if (pendingBoot) {
    /* probe-based boot detection: works for any console profile, no prompt constant
       needed. The shell prints BOOT_PROBE on its own line once it is up; the terminal
       echo of our probe command carries an "echo " prefix so it never matches. */
    const probeRe = new RegExp("(^|\n)" + escapeRe(BOOT_PROBE) + "(\n|$)");
    if (probeRe.test(buffer)) {
      const pb = pendingBoot;
      pendingBoot = null;
      clearTimeout(pb.timer);
      clearInterval(pb.probeTimer);
      pb.resolve();
    }
  }
  tryFinishCurrentExec();

  if (buffer.length > HARD_CAP) buffer = buffer.slice(-SOFT_CAP);
}

/* ---------------- boot ---------------- */

async function loadV86(injected) {
  if (injected) return injected;
  const mod = await import(/* webpackIgnore: true */ V86_CDN);
  return mod.V86 || (mod.default && (mod.default.V86 || mod.default));
}

export async function bootSandbox(opts = {}) {
  if (booted && bootedHandle) return bootedHandle;
  emulator = null; booted = false; buffer = ""; currentExec = null;
  const t0 = now();
  serialTap = typeof opts.onSerialText === "function" ? opts.onSerialText : null;
  const timeoutMs = Number(opts.bootTimeoutMs) > 0 ? Number(opts.bootTimeoutMs) : BOOT_TIMEOUT_MS;

  try {
    const V86 = await loadV86(opts.V86);
    if (typeof V86 !== "function") throw new Error("v86 module did not export a V86 constructor");

    const bootDone = new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const err = new Error("boot timed out after " + timeoutMs + "ms — the shell never answered the boot probe (kernel/initrd fetch failed or the VM is stuck)");
        if (pendingBoot) clearInterval(pendingBoot.probeTimer);
        pendingBoot = null;
        reject(err);
      }, timeoutMs);
      pendingBoot = { resolve, reject, timer, probeTimer: null };
    });

    emulator = new V86({
      wasm_path: WASM_URL,
      memory_size: 256 * 1024 * 1024,
      vga_memory_size: 8 * 1024 * 1024,
      bios: { url: BIOS_BASE + "/seabios.bin" },
      vga_bios: { url: BIOS_BASE + "/vgabios.bin" },
      bzimage: { url: KERNEL_URL, async: false },
      initrd: { url: INITRD_URL, async: false },
      filesystem: {},
      cmdline: KERNEL_CMDLINE,
      autostart: true,
      disable_keyboard: true,
    });
    emulator.add_listener("serial0-output-byte", onSerialByte);

    /* kick the boot probe immediately and then every 2s until the shell answers.
       Kernel output can arrive before /bin/sh starts reading; bytes sent early sit
       in the serial FIFO and are consumed once the shell is up. */
    const startProbing = () => {
      try { emulator.serial0_send(PROBE_CMD + "\n"); } catch (e) {}
      if (pendingBoot) pendingBoot.probeTimer = setInterval(() => {
        try { emulator.serial0_send(PROBE_CMD + "\n"); } catch (e) {}
      }, 2000);
    };
    startProbing();

    await bootDone;
    bootTimeMs = Math.round(now() - t0);
    booted = true;

    /* best effort — a writable /workspace is where the agent works */
    await exec("mkdir -p /workspace").then((r) => {
      if (r && r.error) console.warn("mkdir /workspace:", r.error);
    });

    const handle = {
      exec, writeFile, readFile, listDir, deleteFile, downloadFile,
      bootTimeMs,
      get emulator() { return emulator; },
    };
    bootedHandle = handle;
    return handle;
  } catch (err) {
    const msg = err && err.message ? err.message : String(err);
    try { if (emulator && emulator.destroy) emulator.destroy(); } catch (e) {}
    emulator = null; booted = false; pendingBoot = null; serialTap = null;
    return { error: "bootSandbox failed: " + msg };
  }
}

/* ---------------- exec ---------------- */

export function exec(command, opts = {}) {
  if (!booted || !emulator) {
    return Promise.resolve({ error: "sandbox is not booted — call bootSandbox() first" });
  }
  if (typeof command !== "string" || !command.trim()) {
    return Promise.resolve({ error: "exec: command must be a non-empty string" });
  }
  if (/\n|\r/.test(command)) {
    return Promise.resolve({ error: "exec: command must be a single line" });
  }
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : EXEC_TIMEOUT_MS;
  const run = () => new Promise((resolve) => {
    const id = ++execId;
    const startMark = MARKER_START + id + "__";
    currentExec = {
      id,
      command: command.trim(),
      timer: setTimeout(() => {
        if (currentExec && currentExec.id === id) currentExec = null;
        resolve({ error: "exec timed out after " + timeoutMs + "ms: " + command.trim(), exit: null });
      }, timeoutMs),
      resolve,
    };
    try {
      emulator.serial0_send("echo " + startMark + "\n");
      emulator.serial0_send(command.trim() + "\n");
      emulator.serial0_send("echo " + MARKER_END + id + ":$?__\n");
    } catch (err) {
      clearTimeout(currentExec.timer);
      currentExec = null;
      resolve({ error: "exec: failed to send to serial console: " + (err && err.message ? err.message : String(err)) });
    }
  });
  const p = queue.then(run, run);
  queue = p.catch(() => {});
  return p;
}

/* ---------------- file operations (via the busybox shell) ---------------- */

export async function writeFile(path, content) {
  try {
    if (!isAbs(path)) return { error: "write_file: path must be absolute, got: " + path };
    const dir = dirname(path);
    if (dir && dir !== "/") {
      const r = await exec("mkdir -p " + esc(dir));
      if (r.error || (r.exit !== null && r.exit !== 0)) {
        return { error: "write_file: cannot create directory " + dir + ": " + (r.error || r.stdout) };
      }
    }
    const bytes = new TextEncoder().encode(content == null ? "" : String(content));
    if (bytes.length === 0) {
      const r = await exec(": > " + esc(path));
      if (r.error || (r.exit !== null && r.exit !== 0)) return { error: "write_file: " + (r.error || r.stdout) };
      return { ok: true, path, bytes: 0 };
    }
    const CHUNK = 512; /* keeps the escaped printf line comfortably small */
    for (let i = 0; i < bytes.length; i += CHUNK) {
      const part = bytes.slice(i, i + CHUNK);
      const r = await exec("printf '%b' '" + octalEscapes(part) + "' " + (i === 0 ? "> " : ">> ") + esc(path));
      if (r.error) return { error: "write_file: " + r.error };
      if (r.exit !== null && r.exit !== 0) return { error: "write_file: printf failed (exit " + r.exit + "): " + r.stdout };
    }
    return { ok: true, path, bytes: bytes.length };
  } catch (err) {
    return { error: "write_file: " + (err && err.message ? err.message : String(err)) };
  }
}

export async function readFile(path) {
  try {
    if (!isAbs(path)) return { error: "read_file: path must be absolute, got: " + path };
    const r = await exec("od -An -v -tx1 " + esc(path));
    if (r.error) return { error: "read_file: " + r.error };
    if (r.exit !== null && r.exit !== 0) return { error: "read_file: cannot read " + path + " (exit " + r.exit + "): " + r.stdout };
    const hex = r.stdout.replace(/[^0-9a-fA-F]/g, "");
    if (hex.length % 2 !== 0) return { error: "read_file: unexpected od output" };
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    const text = new TextDecoder().decode(bytes);
    return { content: text, bytes: bytes.length };
  } catch (err) {
    return { error: "read_file: " + (err && err.message ? err.message : String(err)) };
  }
}

export async function listDir(path) {
  try {
    if (!isAbs(path)) return { error: "list_dir: path must be absolute, got: " + path };
    const r = await exec("ls -la " + esc(path));
    if (r.error) return { error: "list_dir: " + r.error };
    if (r.exit !== null && r.exit !== 0) return { error: "list_dir: cannot list " + path + " (exit " + r.exit + "): " + r.stdout };
    return { stdout: r.stdout };
  } catch (err) {
    return { error: "list_dir: " + (err && err.message ? err.message : String(err)) };
  }
}

export async function deleteFile(path) {
  try {
    if (!isAbs(path)) return { error: "delete_file: path must be absolute, got: " + path };
    const r = await exec("rm " + esc(path));
    if (r.error) return { error: "delete_file: " + r.error };
    if (r.exit !== null && r.exit !== 0) return { error: "delete_file: cannot delete " + path + " (exit " + r.exit + "): " + r.stdout };
    return { ok: true, path };
  } catch (err) {
    return { error: "delete_file: " + (err && err.message ? err.message : String(err)) };
  }
}

export async function downloadFile(path) {
  try {
    const r = await readFile(path);
    if (r.error) return { error: "download_file: " + r.error };
    if (typeof document === "undefined" || typeof URL === "undefined" || !URL.createObjectURL) {
      return { error: "download_file: only available in a browser" };
    }
    const bytes = new TextEncoder().encode(r.content);
    const blob = new Blob([bytes], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = String(path).split("/").pop() || "download";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return { ok: true, path, bytes: bytes.length };
  } catch (err) {
    return { error: "download_file: " + (err && err.message ? err.message : String(err)) };
  }
}

/* test-only hook: drop all module state (used by test-sandbox-mock.cjs) */
export function __resetSandboxForTests() {
  emulator = null; booted = false; bootedHandle = null; bootTimeMs = 0;
  buffer = ""; pendingBoot = null; currentExec = null; queue = Promise.resolve(); execId = 0; serialTap = null;
}
