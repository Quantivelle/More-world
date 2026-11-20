/* Browser-local Pyodide AI Computer. No server or COI headers required. */
(function (root, factory) {
  const api = factory(root);
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) {
    root.aiComputerSandbox = api;
    root.aiSystem = api.aiSystem;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (root) {
  "use strict";

  const CDN_BASE = "https://cdn.jsdelivr.net/pyodide/v314.0.8/full/";
  const SCRIPT_URL = CDN_BASE + "pyodide.js";
  const BOOT_TIMEOUT_MS = 240000;
  const RUN_TIMEOUT_MS = 30000;
  const BUILTIN_PRELOAD = ["numpy", "pandas", "micropip", "Pillow"];
  const OPTIONAL_PRELOAD = ["openpyxl"];
  let pyodide = null;
  let bootPromise = null;
  let persistenceAvailable = false;
  let micropipReady = false;
  let preloadPromise = Promise.resolve();

  const asError = (error) => ({ error: error && error.message ? error.message : String(error || "Unknown error") });
  const timeout = (promise, ms, label) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label + " timed out after " + Math.round(ms / 1000) + " seconds")), ms);
    Promise.resolve(promise).then((value) => { clearTimeout(timer); resolve(value); }, (error) => { clearTimeout(timer); reject(error); });
  });

  function ensureWorkspacePath(path) {
    const raw = String(path == null ? "" : path).replace(/\\/g, "/");
    const normalized = raw.startsWith("/") ? raw : "/workspace/" + raw;
    if (normalized !== "/workspace" && !normalized.startsWith("/workspace/")) {
      throw new Error("Path must be inside /workspace");
    }
    if (normalized.split("/").includes("..")) throw new Error("Path traversal is not allowed");
    return normalized || "/workspace";
  }

  function syncFs(populate) {
    return new Promise((resolve, reject) => {
      try {
        pyodide.FS.syncfs(!!populate, (error) => error ? reject(error) : resolve());
      } catch (error) { reject(error); }
    });
  }

  async function persistWorkspace() {
    if (!persistenceAvailable) return;
    try { await syncFs(false); }
    catch (error) {
      persistenceAvailable = false;
      console.warn("[AI Computer] IndexedDB persistence failed; continuing without persistence:", error && error.message ? error.message : error);
    }
  }

  async function loadRuntimeScript() {
    if (typeof root.loadPyodide === "function") return root.loadPyodide;
    if (typeof document === "undefined") throw new Error("Pyodide loader is unavailable outside a browser");
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("CDN unreachable — check network (" + SCRIPT_URL + ")"));
      document.head.appendChild(script);
    });
    if (typeof root.loadPyodide !== "function") throw new Error("Pyodide loaded but loadPyodide was not defined");
    return root.loadPyodide;
  }

  function backgroundPreload(runtime) {
    preloadPromise = Promise.resolve().then(async () => {
      const loaded = [];
      const failed = [];
      try {
        await runtime.loadPackage(BUILTIN_PRELOAD);
        loaded.push(...BUILTIN_PRELOAD);
        micropipReady = true;
      } catch (batchError) {
        console.warn("[AI Computer] Built-in package batch failed; retrying packages individually:", batchError && batchError.message ? batchError.message : batchError);
        for (const pkg of BUILTIN_PRELOAD) {
          try {
            await runtime.loadPackage(pkg);
            loaded.push(pkg);
            if (pkg === "micropip") micropipReady = true;
          } catch (error) {
            failed.push(pkg);
            console.warn("[AI Computer] built-in pkg failed:", pkg, error && error.message ? error.message : error);
          }
        }
      }
      if (micropipReady) {
        let mp;
        try {
          mp = runtime.pyimport("micropip");
          for (const pkg of OPTIONAL_PRELOAD) {
            try {
              await mp.install(pkg);
              loaded.push(pkg);
            } catch (error) {
              failed.push(pkg);
              console.warn("[AI Computer] optional pkg failed:", pkg, error && error.message ? error.message : error);
            }
          }
        } catch (error) {
          failed.push(...OPTIONAL_PRELOAD.filter((pkg) => !failed.includes(pkg)));
          console.warn("[AI Computer] optional package installer failed:", error && error.message ? error.message : error);
        } finally {
          if (mp && typeof mp.destroy === "function") mp.destroy();
        }
      } else {
        failed.push(...OPTIONAL_PRELOAD);
        console.warn("[AI Computer] openpyxl skipped because micropip did not load.");
      }
      console.info("[AI Computer] Preloaded successfully:", loaded.length ? loaded.join(", ") : "none");
      console.info("[AI Computer] Preload failed:", failed.length ? failed.join(", ") : "none");
      return { loaded, failed };
    }).catch((error) => ({ loaded: [], failed: [...BUILTIN_PRELOAD, ...OPTIONAL_PRELOAD], error: error && error.message ? error.message : String(error) }));
    api.preloadPromise = preloadPromise;
  }

  async function bootSandbox(onProgress) {
    const report = (stage, pct, msg) => {
      if (typeof onProgress === "function") {
        try { onProgress({ stage, pct, msg }); } catch {}
      }
    };
    if (pyodide) {
      report("ready", 100, "AI Computer ready");
      return { ok: true, pyodide, run_python, read_file, write_file, list_dir, delete_file, download, install_package, list_packages };
    }
    if (bootPromise) return bootPromise;
    bootPromise = timeout((async () => {
      report("runtime", 10, "Starting AI Computer…");
      const loadPyodide = await loadRuntimeScript();
      const runtime = await loadPyodide({ indexURL: CDN_BASE });
      pyodide = runtime;
      report("runtime-loaded", 40, "Pyodide runtime loaded");
      root.pyodide = runtime;
      try {
        try { runtime.FS.mkdir("/workspace"); } catch (error) {
          if (!runtime.FS.analyzePath || !runtime.FS.analyzePath("/workspace").exists) throw error;
        }
        runtime.FS.mount(runtime.FS.filesystems.IDBFS, {}, "/workspace");
        await syncFs(true);
        persistenceAvailable = true;
        console.info("[AI Computer] Workspace restored from IndexedDB.");
      } catch (error) {
        persistenceAvailable = false;
        console.warn("[AI Computer] IndexedDB persistence unavailable; continuing without persistence:", error && error.message ? error.message : error);
      }
      report("packages", 60, "Loading packages…");
      backgroundPreload(runtime);
      await preloadPromise;
      report("packages-done", 90, "Packages loaded");
      report("ready", 100, "AI Computer ready");
      return { ok: true, pyodide: runtime, run_python, read_file, write_file, list_dir, delete_file, download, install_package, list_packages };
    })(), BOOT_TIMEOUT_MS, "Pyodide boot").catch((error) => {
      bootPromise = null;
      pyodide = null;
      return asError(error);
    });
    return bootPromise;
  }

  async function run_python(code) {
    let createdFiles = [];
    try {
      if (!pyodide) return { error: "Sandbox is not booted", createdFiles };
      const listWorkspaceFiles = () => {
        const files = [];
        const walk = (directory) => {
          for (const name of pyodide.FS.readdir(directory)) {
            if (name === "." || name === "..") continue;
            const absolutePath = directory.replace(/\/$/, "") + "/" + name;
            const stat = pyodide.FS.stat(absolutePath);
            if (pyodide.FS.isDir(stat.mode)) walk(absolutePath);
            else files.push(absolutePath.slice("/workspace/".length));
          }
        };
        walk("/workspace");
        return files;
      };
      const filesBefore = new Set(listWorkspaceFiles());
      const source = JSON.stringify(String(code == null ? "" : code));
      const program = [
        "import os",
        "try:",
        "    os.chdir('/workspace')",
        "except Exception:",
        "    pass",
        "import sys, io, traceback",
        "_ai_out = io.StringIO()",
        "_ai_err = io.StringIO()",
        "_ai_oldout, _ai_olderr = sys.stdout, sys.stderr",
        "_ai_failure = None",
        "sys.stdout, sys.stderr = _ai_out, _ai_err",
        "try:",
        "    exec(" + source + ", globals())",
        "except BaseException as _ai_e:",
        "    _ai_failure = type(_ai_e).__name__ + ': ' + str(_ai_e)",
        "    traceback.print_exc(file=_ai_err)",
        "finally:",
        "    sys.stdout, sys.stderr = _ai_oldout, _ai_olderr",
        "(_ai_out.getvalue(), _ai_err.getvalue(), _ai_failure)"
      ].join("\n");
      const result = await timeout(pyodide.runPythonAsync(program), RUN_TIMEOUT_MS, "Python execution");
      const values = result && typeof result.toJs === "function" ? result.toJs() : result;
      if (result && typeof result.destroy === "function") result.destroy();
      const [stdout, stderr, error] = Array.from(values || []);
      const filesAfter = listWorkspaceFiles();
      createdFiles = filesAfter.filter((file) => !filesBefore.has(file));
      return { stdout: stdout || "", stderr: stderr || "", createdFiles, ...(error ? { error } : {}) };
    } catch (error) { return { ...asError(error), createdFiles }; }
  }

  async function write_file(path, content) {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      const target = ensureWorkspacePath(path);
      const parent = target.slice(0, target.lastIndexOf("/")) || "/workspace";
      pyodide.FS.mkdirTree(parent);
      pyodide.FS.writeFile(target, String(content == null ? "" : content), { encoding: "utf8" });
      await persistWorkspace();
      return { ok: true };
    } catch (error) { return asError(error); }
  }

  async function read_file(path) {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      return { content: pyodide.FS.readFile(ensureWorkspacePath(path), { encoding: "utf8" }) };
    } catch (error) { return asError(error); }
  }

  async function list_dir(path) {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      const entries = pyodide.FS.readdir(ensureWorkspacePath(path)).filter((name) => name !== "." && name !== "..");
      return { entries };
    } catch (error) { return asError(error); }
  }

  async function delete_file(path) {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      pyodide.FS.unlink(ensureWorkspacePath(path));
      await persistWorkspace();
      return { ok: true };
    } catch (error) { return asError(error); }
  }

  async function download(path) {
    const triedPaths = [];
    let objectUrl = "";
    let anchor = null;
    let appended = false;
    try {
      if (!pyodide) return { error: "Sandbox is not booted", triedPaths };
      if (typeof document === "undefined" || typeof URL === "undefined" || typeof Blob === "undefined") {
        throw new Error("Browser download is unavailable");
      }
      const downloadDocument = document;
      const downloadUrlApi = URL;
      const rawPath = String(path == null ? "" : path).replace(/\\/g, "/");
      if (!rawPath) throw new Error("A file path is required");
      if (rawPath.split("/").includes("..")) throw new Error("Path traversal is not allowed");
      const pathParts = rawPath.split("/").filter((part) => part && part !== ".");
      const normalizedPath = (rawPath.startsWith("/") ? "/" : "") + pathParts.join("/");
      const candidates = normalizedPath.startsWith("/")
        ? [normalizedPath]
        : ["/workspace/" + normalizedPath];
      if (normalizedPath.startsWith("/") && normalizedPath !== "/workspace" && !normalizedPath.startsWith("/workspace/")) {
        const basename = normalizedPath.split("/").filter(Boolean).pop() || "";
        if (basename) candidates.push("/workspace/" + basename);
      }

      let resolvedPath = "";
      let bytes = null;
      let lastReadError = null;
      for (const candidate of [...new Set(candidates)]) {
        triedPaths.push(candidate);
        try {
          if (pyodide.FS.analyzePath && !pyodide.FS.analyzePath(candidate).exists) continue;
          bytes = pyodide.FS.readFile(candidate);
          resolvedPath = candidate;
          break;
        } catch (error) { lastReadError = error; }
      }
      if (!resolvedPath) {
        const fallbackPath = triedPaths[triedPaths.length - 1] || normalizedPath;
        let entries = [];
        try {
          const listing = await list_dir("/workspace");
          if (Array.isArray(listing.entries)) entries = listing.entries;
        } catch {}
        const error = "File not found at " + fallbackPath + ". Files in /workspace: " + JSON.stringify(entries);
        if (lastReadError && !entries.length) console.warn("[AI Computer] download lookup failed:", lastReadError.message || lastReadError);
        return { error, triedPaths };
      }

      const filename = resolvedPath.split("/").pop() || "download";
      const extension = (filename.match(/\.([^.]+)$/) || ["", ""])[1].toLowerCase();
      const mimeTypes = {
        csv: "text/csv;charset=utf-8",
        txt: "text/plain;charset=utf-8",
        json: "application/json;charset=utf-8",
        md: "text/markdown;charset=utf-8",
        html: "text/html;charset=utf-8",
        pdf: "application/pdf",
        png: "image/png",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        zip: "application/zip"
      };
      const mime = mimeTypes[extension] || "application/octet-stream";
      const blob = new Blob([bytes], { type: mime });
      objectUrl = downloadUrlApi.createObjectURL(blob);
      anchor = downloadDocument.createElement("a");
      anchor.href = objectUrl;
      anchor.download = filename;
      anchor.style.display = "none";
      downloadDocument.body.appendChild(anchor);
      appended = true;
      anchor.click();
      // TODO: optionally persist successful filenames in sessionStorage.lastDownloads for re-download UI.
      setTimeout(() => {
        try { if (appended) downloadDocument.body.removeChild(anchor); } catch {}
        try { downloadUrlApi.revokeObjectURL(objectUrl); } catch {}
      }, 100);
      return { ok: true, path: resolvedPath, size: bytes.length, filename };
    } catch (error) {
      if (objectUrl) {
        try { URL.revokeObjectURL(objectUrl); } catch {}
      }
      if (anchor && appended) {
        try { document.body.removeChild(anchor); } catch {}
      }
      return { error: error && error.message ? error.message : String(error), triedPaths };
    }
  }

  async function install_package(name) {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      const packageName = String(name || "").trim();
      if (!packageName) return { error: "Package name is required" };
      if (!micropipReady) {
        await pyodide.loadPackage("micropip");
        micropipReady = true;
      }
      const micropip = pyodide.pyimport("micropip");
      try {
        await micropip.install(packageName);
      } catch (error) {
        const reason = error && error.message ? error.message : String(error);
        return { error: /native|c extension|platform|wheel|wasm/i.test(reason)
          ? packageName + " is not available in Pyodide (native-C extensions are unsupported): " + reason
          : reason };
      } finally {
        if (micropip && typeof micropip.destroy === "function") micropip.destroy();
      }
      let version = "installed";
      try {
        const versionProxy = pyodide.runPython("import importlib.metadata as _m; _m.version(" + JSON.stringify(packageName.replace(/[-_.]+/g, "-")) + ")");
        version = typeof versionProxy === "string" ? versionProxy : String(versionProxy);
        if (versionProxy && typeof versionProxy.destroy === "function") versionProxy.destroy();
      } catch (_) { /* some import names differ from distribution names */ }
      return { ok: true, version };
    } catch (error) { return asError(error); }
  }

  async function list_packages() {
    try {
      if (!pyodide) return { error: "Sandbox is not booted" };
      const loaded = pyodide.loadedPackages || {};
      return { installed: loaded instanceof Map ? Array.from(loaded.keys()) : Object.keys(loaded) };
    } catch (error) { return asError(error); }
  }

  const api = { bootSandbox, run_python, write_file, read_file, list_dir, delete_file, download, install_package, list_packages };
  api.aiSystem = {
    runPython: run_python, readFile: read_file, writeFile: write_file,
    listDir: list_dir, deleteFile: delete_file, download, installPackage: install_package, listPackages: list_packages
  };
  api.constants = { CDN_BASE, SCRIPT_URL, BOOT_TIMEOUT_MS, RUN_TIMEOUT_MS, BUILTIN_PRELOAD, OPTIONAL_PRELOAD };
  return api;
});
