// Module worker: both runtimes and all user-code execution stay off the UI thread.
let pyodide = null;
let runSandboxed = null;
let quickJsInitPromise = null;
let micropipReady = false;
const loadedPyodidePackages = new Set();
const installedPipPackages = new Set();
const QUICKJS_MEMORY_LIMIT = 64 * 1024 * 1024;

const PYTHON_DEPENDENCIES = [
  { modules: ["numpy"], pyodide: ["numpy"] },
  { modules: ["pandas"], pyodide: ["numpy"], pip: ["pandas"] },
  { modules: ["matplotlib"], pyodide: ["numpy", "pillow"], pip: ["matplotlib"] },
  { modules: ["PIL"], pyodide: ["pillow"] },
  { modules: ["lxml"], pyodide: ["lxml"] },
  { modules: ["openpyxl"], pip: ["openpyxl"] },
  { modules: ["pypdf", "PyPDF2"], pip: ["pypdf"] },
  { modules: ["docx"], pyodide: ["lxml"], pip: ["python-docx"] },
  { modules: ["bs4"], pip: ["beautifulsoup4"] },
  { modules: ["fpdf"], pip: ["fpdf2"] },
  { modules: ["pptx"], pip: ["python-pptx"] },
  { modules: ["reportlab"], pyodide: ["pillow"], pip: ["reportlab"] },
];

async function preparePythonDependencies(code, requestId) {
  const source = String(code || "");
  const pyodidePackages = new Set();
  const pipPackages = new Set();
  for (const dependency of PYTHON_DEPENDENCIES) {
    const moduleNames = dependency.modules.join("|");
    const importPattern = new RegExp("\\b(?:from|import)\\s+(?:" + moduleNames + ")\\b", "i");
    const dynamicPattern = new RegExp(`__import__\\(\\s*['"](?:${moduleNames})['"]`, "i");
    if (!importPattern.test(source) && !dynamicPattern.test(source)) continue;
    for (const name of dependency.pyodide || []) {
      if (!loadedPyodidePackages.has(name)) pyodidePackages.add(name);
    }
    for (const name of dependency.pip || []) {
      if (!installedPipPackages.has(name)) pipPackages.add(name);
    }
  }
  if (!pyodidePackages.size && !pipPackages.size) return;

  if (pyodidePackages.size) {
    respond(requestId, { type: "status", message: "Loading Python libraries: " + [...pyodidePackages].join(", ") + "..." });
    const names = [...pyodidePackages];
    await pyodide.loadPackage(names);
    names.forEach((name) => loadedPyodidePackages.add(name));
  }
  if (pipPackages.size) {
    const names = [...pipPackages];
    if (!micropipReady) {
      respond(requestId, { type: "status", message: "Preparing the Python package installer..." });
      await pyodide.loadPackage("micropip");
      micropipReady = true;
    }
    respond(requestId, { type: "status", message: "Installing Python libraries: " + names.join(", ") + "..." });
    const micropip = pyodide.pyimport("micropip");
    try {
      await micropip.install(names);
      names.forEach((name) => installedPipPackages.add(name));
    } finally {
      micropip.destroy();
    }
  }
}

async function ensureQuickJs() {
  if (runSandboxed) return;
  if (!quickJsInitPromise) {
    quickJsInitPromise = (async () => {
      const [{ loadQuickJs }, { default: variant }] = await Promise.all([
        import("https://esm.sh/@sebastianwessel/quickjs@3.1.0?bundle"),
        import("https://esm.sh/@jitl/quickjs-ng-wasmfile-release-sync@0.32.0?bundle")
      ]);
      ({ runSandboxed } = await loadQuickJs(variant));
    })().catch((error) => {
      quickJsInitPromise = null;
      throw error;
    });
  }
  await quickJsInitPromise;
}

function respond(requestId, payload, transfer = []) {
  self.postMessage({ requestId, ...payload }, transfer);
}

function cloneablePythonResult(value) {
  if (value === undefined || value === null || ["string", "number", "boolean"].includes(typeof value)) return value ?? null;
  let text;
  try {
    text = String(value);
  } catch {
    text = "[Python result]";
  }
  if (value && typeof value.destroy === "function") {
    try { value.destroy(); } catch {}
  }
  return text.length > 20000 ? text.slice(0, 20000) + "\n[Result truncated at 20,000 characters.]" : text;
}

self.addEventListener("message", async (event) => {
  const { requestId, type, code } = event.data || {};

  try {
    if (type === "init") {
      if (!pyodide) {
        // Pyodide's ESM entry works in a module worker; importScripts() is not
        // available in module workers. Keep startup lean: analysis libraries
        // and the optional QuickJS test runtime are loaded only when requested.
        respond(requestId, { type: "status", message: "Downloading Python runtime..." });
        const { loadPyodide } = await import(
          "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.mjs"
        );
        respond(requestId, { type: "status", message: "Starting Python runtime..." });
        pyodide = await loadPyodide({
          indexURL: "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/"
        });
        respond(requestId, { type: "status", message: "Python runtime ready; libraries load only when needed..." });
      }
      respond(requestId, { type: "ready" });
      return;
    }

    if (type === "prepare") {
      if (!pyodide) throw new Error("Pyodide is not initialized");
      await preparePythonDependencies(code, requestId);
      respond(requestId, { type: "prepared" });
      return;
    }

    if (type === "upload") {
      if (!pyodide) throw new Error("Pyodide is not initialized");
      const file = event.data && event.data.file;
      if (!file || typeof file.stream !== "function") throw new Error("Upload requires a streamable File");

      const safeName = String(file.name || "upload.bin")
        .replace(/[\\/\0-\x1f\x7f]/g, "_")
        .replace(/^\.+$/, "upload.bin")
        .slice(0, 200) || "upload.bin";
      const uploadsDir = "/uploads";
      try { pyodide.FS.mkdir(uploadsDir); } catch {}
      const exists = (path) => {
        try { pyodide.FS.stat(path); return true; } catch { return false; }
      };
      const dot = safeName.lastIndexOf(".");
      const stem = dot > 0 ? safeName.slice(0, dot) : safeName;
      const extension = dot > 0 ? safeName.slice(dot) : "";
      let filename = safeName;
      let filePath = `${uploadsDir}/${filename}`;
      let suffix = 2;
      while (exists(filePath)) {
        filename = `${stem} (${suffix++})${extension}`;
        filePath = `${uploadsDir}/${filename}`;
      }

      let stream = null;
      let reader = null;
      let bytesWritten = 0;
      let nextProgressAt = 5 * 1024 * 1024;
      const pdfHeaderBytes = [];
      try {
        stream = pyodide.FS.open(filePath, "w");
        reader = file.stream().getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (/\.pdf$/i.test(safeName) && pdfHeaderBytes.length < 1024) {
            const sampleLength = Math.min(value.byteLength, 1024 - pdfHeaderBytes.length);
            for (let i = 0; i < sampleLength; i++) pdfHeaderBytes.push(value[i]);
          }
          let offset = 0;
          while (offset < value.byteLength) {
            // Omit the position argument so Emscripten advances stream.position.
            // Passing null is not equivalent in Pyodide's FS and corrupts chunks.
            const written = pyodide.FS.write(stream, value, offset, value.byteLength - offset);
            if (!written) throw new Error("The VFS stopped accepting upload data");
            offset += written;
            bytesWritten += written;
            while (bytesWritten >= nextProgressAt) {
              respond(requestId, {
                type: "upload_progress",
                filename: safeName,
                bytesWritten,
                totalSize: Number(file.size) || 0
              });
              nextProgressAt += 5 * 1024 * 1024;
            }
          }
        }
        pyodide.FS.close(stream);
        stream = null;
        const expectedSize = Number(file.size);
        if (Number.isFinite(expectedSize) && bytesWritten !== expectedSize) {
          throw new Error(`Upload size mismatch for ${safeName}: received ${bytesWritten} of ${expectedSize} bytes`);
        }
        const storedSize = pyodide.FS.stat(filePath).size;
        if (storedSize !== bytesWritten) {
          throw new Error(`VFS write mismatch for ${safeName}: stored ${storedSize} of ${bytesWritten} bytes`);
        }
        if (/\.pdf$/i.test(safeName) && !String.fromCharCode(...pdfHeaderBytes).startsWith("%PDF-")) {
          throw new Error(`Invalid PDF upload ${safeName}: the file does not begin with a %PDF- signature; it may be damaged or mislabeled`);
        }
      } catch (error) {
        if (reader) {
          try { await reader.cancel(); } catch {}
        }
        if (stream) {
          try { pyodide.FS.close(stream); } catch {}
        }
        try { pyodide.FS.unlink(filePath); } catch {}
        throw new Error(`Upload failed: ${error?.message || String(error)}`);
      } finally {
        if (reader) {
          try { reader.releaseLock(); } catch {}
        }
      }

      respond(requestId, {
        type: "upload_success",
        filename,
        originalName: file.name || filename,
        path: filePath,
        size: bytesWritten
      });
      return;
    }

    if (type === "cleanup-uploads") {
      if (!pyodide) throw new Error("Pyodide is not initialized");
      let filesRemoved = 0;
      const uploadsDir = "/uploads";
      try {
        for (const filename of pyodide.FS.readdir(uploadsDir)) {
          if (filename === "." || filename === "..") continue;
          const path = `${uploadsDir}/${filename}`;
          const stat = pyodide.FS.stat(path);
          if (pyodide.FS.isDir(stat.mode)) pyodide.FS.rmdir(path);
          else pyodide.FS.unlink(path);
          filesRemoved++;
        }
      } catch (error) {
        if (error?.errno !== 44) throw error;
      }
      respond(requestId, { type: "uploads-cleaned", filesRemoved });
      return;
    }

    if (type === "run" || type === "run-python") {
      if (!pyodide) throw new Error("Pyodide is not initialized");
      let stdoutChars = 0;
      let stdoutTruncated = false;
      pyodide.setStdout({
        batched: (message) => {
          const text = String(message == null ? "" : message);
          const remaining = 20000 - stdoutChars;
          if (remaining > 0) {
            const chunk = text.slice(0, remaining);
            stdoutChars += chunk.length;
            respond(requestId, { type: "log", data: chunk });
          }
          if (text.length > remaining && !stdoutTruncated) {
            stdoutTruncated = true;
            respond(requestId, { type: "log", data: "[Output truncated at 20,000 characters.]" });
          }
        }
      });
      const data = cloneablePythonResult(pyodide.runPython(code));
      const files = [];
      const fileWarnings = [];
      const generatedPaths = [];
      let totalBytes = 0;
      let fileLimitWarned = false;
      const maxFiles = 5;
      const maxTotalBytes = 50 * 1024 * 1024;
      const validExtensions = [".pptx", ".docx", ".pdf", ".xlsx", ".png", ".csv"];
      for (const filename of pyodide.FS.readdir("/")) {
        if (filename === "." || filename === ".." || !validExtensions.some((ext) => filename.toLowerCase().endsWith(ext))) continue;
        const path = `/${filename}`;
        const stat = pyodide.FS.stat(path);
        if (!pyodide.FS.isFile(stat.mode)) continue;
        generatedPaths.push(path);
        if (files.length >= maxFiles) {
          if (!fileLimitWarned) fileWarnings.push(`Only the first ${maxFiles} generated files were returned.`);
          fileLimitWarned = true;
          continue;
        }
        if (stat.size > maxTotalBytes - totalBytes) {
          fileWarnings.push(`${filename} exceeds the 50 MiB total transfer limit and was not attached.`);
          continue;
        }
        const contents = pyodide.FS.readFile(path);
        const buffer = contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength);
        totalBytes += buffer.byteLength;
        files.push({ name: filename, data: buffer });
      }
      // The copied ArrayBuffers are now independent of Pyodide's MEMFS data.
      // Remove every recognized generated file, including files beyond caps,
      // so the next run cannot offer an old artifact again.
      for (const path of generatedPaths) {
        try {
          pyodide.FS.unlink(path);
        } catch (error) {
          fileWarnings.push(`Could not remove ${path.slice(1)} from the VFS: ${error?.message || String(error)}`);
        }
      }
      respond(
        requestId,
        { type: type === "run" ? "result" : "python-result", data, files, fileWarnings },
        files.map((file) => file.data)
      );
      return;
    }

    if (type === "quickjs-basic") {
      await ensureQuickJs();
      const result = await runSandboxed(
        ({ evalCode }) => evalCode("export default 1 + 1"),
        { allowFs: true, memoryLimit: QUICKJS_MEMORY_LIMIT }
      );
      if (!result?.ok) throw new Error(result?.error?.message || "QuickJS evaluation failed");
      respond(requestId, { type: "quickjs-result", data: result.data });
      return;
    }

    if (type === "quickjs-memory-test") {
      await ensureQuickJs();
      const result = await runSandboxed(
        ({ evalCode }) => evalCode("new Uint8Array(80 * 1024 * 1024)"),
        { allowFs: true, memoryLimit: QUICKJS_MEMORY_LIMIT }
      );
      const message = result?.error
        ? `${result.error.name || ""}: ${result.error.message || ""}`
        : "";
      const enforced = result?.ok === false && /out of memory|memory limit/i.test(message);
      respond(requestId, {
        type: "quickjs-memory-result",
        enforced,
        error: message || (result?.ok ? "80 MiB allocation unexpectedly succeeded" : "Unexpected QuickJS allocation error")
      });
      return;
    }

    if (type === "controlled-stop") {
      respond(requestId, { type: "stopped" });
      // Deliberate graceful close for restart testing. This is not an OOM test.
      self.close();
      return;
    }

    throw new Error(`Unknown worker request type: ${String(type)}`);
  } catch (error) {
    respond(requestId, {
      type: "error",
      message: error?.message || String(error),
      name: error?.name || "Error",
      errorType: error?.constructor?.name || error?.name || "Error"
    });
  }
});
