/* Client-side OpenAI tool-call dispatcher shared by OpenChat and mock tests. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.AIComputerTools = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  const TOOL_METHODS = Object.freeze({
    run_python: "run_python",
    read_file: "read_file",
    write_file: "write_file",
    list_dir: "list_dir",
    delete_file: "delete_file",
    download: "download",
    install_package: "install_package"
  });
  const LABELS = Object.freeze({
    run_python: "🖥️ running Python…",
    read_file: "📄 reading file…",
    write_file: "📁 writing file…",
    list_dir: "📁 listing workspace…",
    delete_file: "🗑️ deleting file…",
    download: "📥 preparing download…",
    install_package: "📦 installing package…"
  });
  function createEnsureAiComputer(options = {}) {
    const target = options.target || (typeof window !== "undefined" ? window : globalThis);
    const timeoutMs = options.timeoutMs == null ? 240000 : options.timeoutMs;
    const setTimer = options.setTimer || setTimeout;
    const clearTimer = options.clearTimer || clearTimeout;
    let bootPromise = null;
    return function ensureAiComputer() {
      if (bootPromise) return bootPromise;
      const reportProgress = (progress = {}) => {
        const pct = Math.max(0, Math.min(100, Number(progress.pct) || 0));
        const status = progress.stage === "packages" || progress.stage === "packages-done"
          ? "loading-packages"
          : progress.stage === "ready" ? "ready"
          : progress.stage === "failed" ? "failed"
          : "loading-runtime";
        target.aiComputer = { ...(target.aiComputer || {}), status, progress: pct, message: String(progress.msg || "") };
        if (typeof options.onProgress === "function") options.onProgress({ ...progress, pct, status });
      };
      bootPromise = (async () => {
        const [sandboxMod = {}, schemaMod = {}] = await options.loadModules();
        const schema = sandboxMod.SANDBOX_TOOL_SCHEMA || schemaMod.SANDBOX_TOOL_SCHEMA ||
          target.SANDBOX_TOOL_SCHEMA || target.aiComputerToolSchema || [];
        target.SANDBOX_TOOL_SCHEMA = schema;
        const boot = sandboxMod.bootSandbox || (target.aiComputerSandbox && target.aiComputerSandbox.bootSandbox);
        if (typeof boot !== "function") throw new Error("Pyodide bootSandbox is unavailable");
        let timer;
        let handle;
        try {
          handle = await Promise.race([
            Promise.resolve().then(() => boot.call(sandboxMod, reportProgress)),
            new Promise((_, reject) => {
              timer = setTimer(() => reject(new Error("boot timeout " + Math.max(1, Math.ceil(timeoutMs / 1000)) + "s")), timeoutMs);
            })
          ]);
        } finally {
          if (timer !== undefined) clearTimer(timer);
        }
        if (!handle || handle.error) throw new Error(handle && handle.error || "Pyodide boot failed");
        target.aiComputer = { ...(target.aiComputer || {}), handle, ready: true, schema, error: "", status: "ready", progress: 100, message: "AI Computer ready" };
        reportProgress({ stage: "ready", pct: 100, msg: "AI Computer ready" });
        return handle;
      })().catch((error) => {
        bootPromise = null;
        target.aiComputer = target.aiComputer || {};
        target.aiComputer.ready = false;
        target.aiComputer.status = "failed";
        target.aiComputer.error = error && error.message ? error.message : String(error);
        target.aiComputer.message = target.aiComputer.error;
        if (typeof options.onProgress === "function") options.onProgress({ stage: "failed", pct: target.aiComputer.progress || 0, msg: target.aiComputer.error, status: "failed" });
        console.error("AI Computer boot failed:", error);
        throw error;
      });
      return bootPromise;
    };
  }

  function scheduleReadyBannerHide(element, setTimer = setTimeout) {
    return setTimer(() => {
      if (element && element.dataset && element.dataset.state === "ready") element.hidden = true;
    }, 3000);
  }

  function isAppServiceWorkerRegistration(registration) {
    return [registration && registration.active, registration && registration.installing, registration && registration.waiting]
      .filter(Boolean)
      .some((worker) => {
        try {
          const path = new URL(worker.scriptURL).pathname;
          return path.endsWith("sw.js") || path.endsWith(["coi", "-serviceworker.js"].join(""));
        } catch { return false; }
      });
  }

  async function unregisterMatchingServiceWorkers(registrations, predicate) {
    const matches = (registrations || []).filter((registration) => {
      try { return predicate(registration); } catch { return false; }
    });
    return Promise.all(matches.map((registration) => Promise.resolve()
      .then(() => registration.unregister())
      .catch(() => false)));
  }

  function userExplicitlyRequestsCode(text) {
    return /\b(?:show me the code|show code|how did you do|what code)\b/i.test(String(text || ""));
  }
  function preprocessToolAssistantText(text, toolCalls, lastUserMessage) {
    const original = String(text == null ? "" : text);
    if (!Array.isArray(toolCalls) || !toolCalls.length || userExplicitlyRequestsCode(lastUserMessage)) return original;
    let visible = original.replace(/```(?:python|py)?[\s\S]*?```/gi, "");
    if (visible !== original) {
      visible = visible.replace(/(?:Here is the code:|Here's the code:|I will run:|Running the following:)/gi, "");
    }
    return visible.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  function formatToolResultStatus(item = {}) {
    const name = String(item.name || "tool");
    let result = item.result;
    if (result == null && typeof item.content === "string") {
      try { result = JSON.parse(item.content); } catch { result = { output: item.content }; }
    }
    result = result && typeof result === "object" ? result : { output: String(result == null ? "" : result) };
    const error = String(item.error || result.error || "");
    const stdout = String(result.stdout || "");
    const stderr = String(result.stderr || "");
    const duration = Number(item.durationMs) > 0 ? (Number(item.durationMs) / 1000).toFixed(1) + "s · " : "";
    let summary = typeof result.stdout === "string" ? "stdout " + stdout.length + " chars" :
      stderr ? "stderr " + stderr.length + " chars" :
      Number.isFinite(Number(result.size)) && result.size > 0 ? Number(result.size) + " bytes" :
      Array.isArray(result.entries) ? result.entries.length + " entries" :
      result.ok ? "completed" : "result " + JSON.stringify(result).length + " chars";
    const line = error
      ? "🔴 " + name + " · " + error.slice(0, 120)
      : "🟢 " + name + " · " + duration + summary;
    const raw = [];
    if (item.code) raw.push(`code:\n${String(item.code)}`);
    if (stdout) raw.push(`stdout:\n${stdout}`);
    if (stderr) raw.push(`stderr:\n${stderr}`);
    if (error && !stderr) raw.push(`error:\n${error}`);
    if (!raw.length) raw.push(JSON.stringify(result, null, 2));
    return { line, rawOutput: raw.join("\n\n"), success: !error };
  }

  function createToolLoopGuard(maxIterations = 8) {
    let iterations = 0;
    return {
      claim() { if (iterations >= maxIterations) return false; iterations++; return true; },
      get iterations() { return iterations; },
      get maxIterations() { return maxIterations; }
    };
  }
  function asToolContent(value) {
    return typeof value === "string" ? value : JSON.stringify(value == null ? null : value);
  }
  async function executeToolCall(call, context = {}) {
    const startedAt = Date.now();
    const id = call && call.id ? call.id : "missing_tool_call_id";
    const fn = call && call.function || {};
    const name = String(fn.name || "");
    const method = TOOL_METHODS[name];
    let args;
    try { args = typeof fn.arguments === "string" ? JSON.parse(fn.arguments || "{}") : (fn.arguments || {}); }
    catch (error) { args = null; }
    try {
      if (!method) throw new Error("Unsupported AI Computer tool: " + name);
      if (context.aiComputer && context.aiComputer.status !== "ready") {
        const state = context.aiComputer;
        if (state.status === "failed") throw new Error("AI Computer failed to start: " + (state.error || state.message || "unknown error") + ". Please retry.");
        const progress = Number.isFinite(Number(state.progress)) ? Number(state.progress) : 0;
        throw new Error("AI Computer is still starting (" + progress + "%). Please retry in a few seconds.");
      }
      if (context.ensureComputer) {
        try { context.computer = await context.ensureComputer(); context.ready = true; }
        catch (error) { throw new Error("AI Computer not ready: " + (error && error.message ? error.message : String(error))); }
      }
      if (!context.ready || !context.computer) throw new Error("AI Computer not ready");
      if (!args || typeof args !== "object" || Array.isArray(args)) throw new Error("Tool arguments must be a JSON object");
      if (context.onStatus) context.onStatus(LABELS[name] || "🖥️ using AI Computer…", name);
      const result = await context.computer[method](...(
        name === "run_python" ? [args.code] :
        name === "write_file" ? [args.path, args.content] :
        name === "install_package" ? [args.name] : [args.path]
      ));
      if (!result || result.error) {
        const reason = result && result.error ? String(result.error) : "Tool returned no result";
        if (context.onFailure) context.onFailure(reason, name);
        return { role: "tool", tool_call_id: id, content: asToolContent({ error: reason }), error: reason, name, durationMs: Date.now() - startedAt };
      }
      if (name === "download") {
        const path = String(args.path || "");
        const filename = result.filename || path.split(/[\\/]/).pop() || "file";
        if (context.onDownload) context.onDownload(filename, result);
      }
      return { role: "tool", tool_call_id: id, content: asToolContent(result), result, name, durationMs: Date.now() - startedAt };
    } catch (error) {
      const reason = error && error.message ? error.message : String(error);
      if (context.onFailure) context.onFailure(reason, name);
      return { role: "tool", tool_call_id: id, content: asToolContent({ error: reason }), error: reason, name, durationMs: Date.now() - startedAt };
    }
  }
  async function handleToolResponse(response, conversation, context = {}) {
    const message = response && response.choices && response.choices[0] && response.choices[0].message || response || {};
    const calls = Array.isArray(response && response.tool_calls) ? response.tool_calls : Array.isArray(message.tool_calls) ? message.tool_calls : null;
    if (!calls || !calls.length) return { done: true, content: message.content || "", messages: conversation || [], toolCalls: [] };
    const guard = context.guard || createToolLoopGuard(8);
    if (!guard.claim()) return { done: true, maxReached: true, content: "", messages: conversation || [], toolCalls: calls };
    const assistantTurn = { role: "assistant", content: message.content || null, tool_calls: Array.isArray(response.assistant_tool_calls) ? response.assistant_tool_calls : calls };
    const tools = Array.isArray(response.tool_results) ? response.tool_results.slice() : [];
    const failures = [];
    const downloads = [];
    const toolContext = {
      ...context,
      onFailure(reason, name) {
        failures.push({ name, error: reason });
        if (context.onFailure) context.onFailure(reason, name);
      },
      onDownload(filename, result) {
        downloads.push({ filename, size: result && result.size, path: result && result.path });
        if (context.onDownload) context.onDownload(filename, result);
      }
    };
    for (const call of calls) {
      const result = await executeToolCall(call, toolContext);
      tools.push(result);
    }
    const nextMessages = (conversation || []).concat([assistantTurn], tools.map(({ role, tool_call_id, content }) => ({ role, tool_call_id, content })));
    return { done: false, messages: nextMessages, assistantTurn, toolMessages: tools, failures, downloads, toolCalls: calls, iteration: guard.iterations };
  }
  return { TOOL_METHODS, createEnsureAiComputer, scheduleReadyBannerHide, isAppServiceWorkerRegistration, unregisterMatchingServiceWorkers, userExplicitlyRequestsCode, preprocessToolAssistantText, formatToolResultStatus, createToolLoopGuard, executeToolCall, handleToolResponse };
});
