// Module worker: both runtimes and all user-code execution stay off the UI thread.
let pyodide = null;
let runSandboxed = null;
const QUICKJS_MEMORY_LIMIT = 64 * 1024 * 1024;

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
      if (!pyodide || !runSandboxed) {
        // Pyodide's ESM entry works in a module worker; importScripts() is not
        // available in module workers. indexURL points to the matching CDN files.
        const { loadPyodide } = await import(
          "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/pyodide.mjs"
        );
        pyodide = await loadPyodide({
          indexURL: "https://cdn.jsdelivr.net/pyodide/v0.29.5/full/"
        });

        // These dependencies include native Python components in the Pyodide
        // distribution; install compatible wheels once during worker startup.
        await pyodide.loadPackage(["micropip", "lxml", "pillow"]);
        const micropip = pyodide.pyimport("micropip");
        try {
          await micropip.install(["python-pptx", "python-docx"]);
        } finally {
          micropip.destroy();
        }

        const [{ loadQuickJs }, { default: variant }] = await Promise.all([
          import("https://esm.sh/@sebastianwessel/quickjs@3.1.0?bundle"),
          import("https://esm.sh/@jitl/quickjs-ng-wasmfile-release-sync@0.32.0?bundle")
        ]);
        ({ runSandboxed } = await loadQuickJs(variant));
      }
      respond(requestId, { type: "ready" });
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
      let totalBytes = 0;
      const maxFiles = 5;
      const maxTotalBytes = 50 * 1024 * 1024;
      for (const filename of pyodide.FS.readdir("/")) {
        if (filename === "." || filename === ".." || !/\.(?:pptx|docx)$/i.test(filename)) continue;
        if (files.length >= maxFiles) {
          fileWarnings.push(`Only the first ${maxFiles} generated document files were returned.`);
          break;
        }
        const path = `/${filename}`;
        const stat = pyodide.FS.stat(path);
        if (!pyodide.FS.isFile(stat.mode)) continue;
        if (stat.size > maxTotalBytes - totalBytes) {
          fileWarnings.push(`${filename} exceeds the 50 MiB total transfer limit and was not downloaded.`);
          continue;
        }
        const contents = pyodide.FS.readFile(path);
        const buffer = contents.buffer.slice(contents.byteOffset, contents.byteOffset + contents.byteLength);
        totalBytes += buffer.byteLength;
        files.push({ name: filename, data: buffer });
      }
      // The copied ArrayBuffers are now independent of Pyodide's MEMFS data.
      // Delete the source documents before this worker accepts the next run.
      for (const file of files) {
        try {
          pyodide.FS.unlink(`/${file.name}`);
        } catch (error) {
          fileWarnings.push(`Could not remove ${file.name} from the VFS: ${error?.message || String(error)}`);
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
      if (!runSandboxed) throw new Error("QuickJS is not initialized");
      const result = await runSandboxed(
        ({ evalCode }) => evalCode("export default 1 + 1"),
        { allowFs: true, memoryLimit: QUICKJS_MEMORY_LIMIT }
      );
      if (!result?.ok) throw new Error(result?.error?.message || "QuickJS evaluation failed");
      respond(requestId, { type: "quickjs-result", data: result.data });
      return;
    }

    if (type === "quickjs-memory-test") {
      if (!runSandboxed) throw new Error("QuickJS is not initialized");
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
      name: error?.name || "Error"
    });
  }
});
