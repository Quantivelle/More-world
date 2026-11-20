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
    const id = call && call.id ? call.id : "missing_tool_call_id";
    const fn = call && call.function || {};
    const name = String(fn.name || "");
    const method = TOOL_METHODS[name];
    let args;
    try { args = typeof fn.arguments === "string" ? JSON.parse(fn.arguments || "{}") : (fn.arguments || {}); }
    catch (error) { args = null; }
    try {
      if (!method) throw new Error("Unsupported AI Computer tool: " + name);
      if (!context.ready || !context.computer) throw new Error("AI Computer still starting, please retry in a few seconds");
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
        return { role: "tool", tool_call_id: id, content: asToolContent({ error: reason }), error: reason, name };
      }
      if (name === "download") {
        const path = String(args.path || "");
        const filename = path.split(/[\\/]/).pop() || "file";
        if (context.onDownload) context.onDownload(filename);
      }
      return { role: "tool", tool_call_id: id, content: asToolContent(result), result, name };
    } catch (error) {
      const reason = error && error.message ? error.message : String(error);
      if (context.onFailure) context.onFailure(reason, name);
      return { role: "tool", tool_call_id: id, content: asToolContent({ error: reason }), error: reason, name };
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
      onDownload(filename) {
        downloads.push(filename);
        if (context.onDownload) context.onDownload(filename);
      }
    };
    for (const call of calls) {
      const result = await executeToolCall(call, toolContext);
      tools.push(result);
    }
    const nextMessages = (conversation || []).concat([assistantTurn], tools.map(({ role, tool_call_id, content }) => ({ role, tool_call_id, content })));
    return { done: false, messages: nextMessages, assistantTurn, toolMessages: tools, failures, downloads, toolCalls: calls, iteration: guard.iterations };
  }
  return { TOOL_METHODS, createToolLoopGuard, executeToolCall, handleToolResponse };
});
