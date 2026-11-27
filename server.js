#!/usr/bin/env node
/* ============================================================
   OpenChat proxy — zero dependencies, Node 18+.
   Holds the OpenRouter key server-side so it never reaches the page.

   Run:  node server.js            (then open http://localhost:5173)
   Key:  set OPENROUTER_API_KEY, or drop it in ./openrouter-key.txt
   ============================================================ */

const http = require("node:http");
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { Readable, Transform } = require("node:stream");
const { URL } = require("node:url");
const webSearch = require("./websearch.js");
const webdecide = require("./webdecide.js");
const webstate = require("./webstate.js");
const { buildFallbackModels } = require("./model-fallback.cjs");
const { resolveStaticPath } = require("./static-resolve.cjs");

/* Respan tracing — server-side only, and off until RESPAN_API_KEY is set.
   The SDK reads the key (and the optional RESPAN_BASE_URL) from the
   environment; it observes calls to supported LLM SDKs and never changes how
   this server talks to a model. */
let respan = null;
const respanReady = (async () => {
  if (!process.env.RESPAN_API_KEY) return null;
  try {
    const { Respan } = await import("@respan/respan");
    const client = new Respan({
      apiKey: process.env.RESPAN_API_KEY,
      baseURL: process.env.RESPAN_BASE_URL,
      appName: "openchat",
    });
    await client.initialize();
    respan = client;
    console.log("Respan tracing: on");
    return client;
  } catch (e) {
    console.error("[respan] tracing off ->", (e && e.message) || e);
    return null;
  }
})();

const ROOT = __dirname;

/* The deploy identity, read once at boot — compare with `git log --oneline -1`
   (or curl /healthz) when a server is suspected stale. "unknown" when .git is
   absent (e.g. a zip download) or git is unavailable. */
let BOOT_COMMIT = "unknown";
try {
  BOOT_COMMIT = execSync("git rev-parse --short HEAD", { cwd: ROOT }).toString().trim() || "unknown";
} catch {
  BOOT_COMMIT = "unknown";
}
const STARTED_AT = new Date().toISOString();
const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || "127.0.0.1";
/* OR_BASE lets a test (or a private gateway) point the proxy at another
   OpenAI-compatible endpoint without touching the shipped default. */
const OR = process.env.OR_BASE || "https://openrouter.ai/api/v1";
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".md": "text/plain; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
};

function readKey() {
  if (process.env.OPENROUTER_API_KEY) return process.env.OPENROUTER_API_KEY.trim();
  try {
    const f = path.join(ROOT, "openrouter-key.txt");
    if (fs.existsSync(f)) return fs.readFileSync(f, "utf8").trim();
  } catch {}
  try {
    const env = fs.readFileSync(path.join(ROOT, ".env"), "utf8");
    const m = env.match(/^OPENROUTER_API_KEY\s*=\s*(.+)$/m);
    if (m) return m[1].trim().replace(/^["']|["']$/g, "");
  } catch {}
  return "";
}
let API_KEY = readKey();

/* ---------- model cache ---------- */
let modelCache = { at: 0, list: [] };
async function catalogModels() {
  if (Date.now() - modelCache.at < 10 * 60 * 1000 && modelCache.list.length) return modelCache.list;
  const r = await fetch(`${OR}/models`, { headers: { Authorization: `Bearer ${API_KEY}` } });
  if (!r.ok) throw new Error(`models ${r.status}`);
  const j = await r.json();
  const list = (j.data || [])
    .filter((m) => typeof m.id === "string")
    .map((m) => ({
      id: m.id,
      name: (m.name || m.id).replace(/:free$/i, "").trim(),
      ctx: m.context_length || 0,
      maxOutput: m.top_provider?.max_completion_tokens || 0,
      desc: (m.description || "").slice(0, 180),
      vision: ((m.architecture && m.architecture.input_modalities) || []).includes("image"),
      tools: Array.isArray(m.supported_parameters) && m.supported_parameters.includes("tools"),
    }))
    .sort((a, b) => b.ctx - a.ctx);
  modelCache = { at: Date.now(), list };
  return list;
}

async function freeModels() {
  return (await catalogModels()).filter(m => m.id.endsWith(":free"));
}

/* ---------- helpers ---------- */
const json = (res, code, obj) => {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(body);
};
const readBody = (req) =>
  new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (c) => {
      b += c;
      if (b.length > 4e6) {
        reject(new Error("payload too large"));
        req.destroy();
      }
    });
    req.on("end", () => resolve(b));
    req.on("error", reject);
  });

/* Only the files the app really needs are public. Resolution lives in
   ./static-resolve.cjs — exact-case allowlists, traversal and symlink
   detection, null-byte rejection. */

function serveStatic(req, res, urlPath) {
  let rel = "";
  try {
    rel = decodeURIComponent(urlPath.split("?")[0]);
  } catch {
    return json(res, 400, { error: "bad path" });
  }
  if (rel === "/" || rel === "") rel = "/index.html";
  const requestedName = rel.replace(/^[/\\]+/, "").replace(/\\/g, "/");
  const resolved = resolveStaticPath(ROOT, requestedName);
  if (resolved.status !== 200) {
    if (resolved.status === 400) return json(res, 400, { error: "bad path" });
    if (resolved.status === 403) return json(res, 403, { error: "forbidden" });
    return json(res, 404, { error: "not found" });
  }
  const file = resolved.filePath;
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) return json(res, 404, { error: "not found" });
    const ext = path.extname(file).toLowerCase();
    const etag = `"${st.size.toString(16)}-${st.mtimeMs.toString(16)}"`;
    // always revalidate: a stale app.js is the single most annoying bug here
    res.setHeader("cache-control", "no-cache");
    res.setHeader("etag", etag);
    if (req.headers["if-none-match"] === etag) {
      res.writeHead(304);
      return res.end();
    }
    res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream" });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

/* the last thing the user said - used as the web search query */
function lastUserText(messages) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== "user" || typeof m.content !== "string" || !m.content.trim()) continue;
    return m.content.trim();
  }
  return "";
}

/* Load skills from the canonical workspace folder. chat() selects only the
   skill(s) relevant to the active request, so unrelated tool instructions do
   not leak into every model turn. */
function loadWorkspaceSkills() {
  const skillsRoot = path.join(ROOT, ".github", "skills");
  if (!fs.existsSync(skillsRoot)) return [];
  try {
    const found = [];
    const visit = (dir) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) visit(full);
        else if (entry.isFile() && entry.name.toLowerCase() === "skill.md") found.push(full);
      }
    };
    visit(skillsRoot);
    return found
      .map((file) => ({
        name: path.basename(path.dirname(file)),
        text: fs.readFileSync(file, "utf8").replace(/^---[\s\S]*?---\s*/i, "").trim(),
      }))
      .filter((skill) => skill.text);
  } catch (error) {
    console.error("[skills] could not load workspace skills:", error && error.message || error);
    return [];
  }
}

/* ---------- chat: proxy OpenRouter with native multi-model fallback ---------- */
async function chat(req, res) {
  if (!API_KEY) return json(res, 503, { error: "no_api_key", message: "Set OPENROUTER_API_KEY on the server." });

  let payload;
  try {
    payload = JSON.parse((await readBody(req)) || "{}");
  } catch {
    return json(res, 400, { error: "bad_json" });
  }

  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  if (!messages.length) return json(res, 400, { error: "no_messages" });
  const chatId = typeof payload.chatId === "string" ? payload.chatId : "";

  const requestText = lastUserText(messages);
  const outputFormats = "pdf|docx|word document|word file|powerpoint|pptx|presentation|slide deck|slides|invoice|receipt";
  const outputVerbs = "create|make|generate|build|prepare|export|download|save|fill|write|draft|convert";
  const directOutput = new RegExp("\\b(?:" + outputVerbs + ")\\s+(?:me\\s+)?(?:(?:a|an|the)\\s+)?(?:(?!(?:of|from|about|attached|this|these)\\b)[a-z0-9-]+\\s+){0,2}(" + outputFormats + ")\\b", "i").exec(requestText);
  const explicitFormatTarget = new RegExp("\\b(?:as|to|into|in)\\s+(?:a\\s+)?(" + outputFormats + ")\\b", "i").exec(requestText);
  const requestedOutputFormat = String((explicitFormatTarget || directOutput || [])[1] || "").toLowerCase();
  const workspaceSkills = loadWorkspaceSkills().filter((skill) => {
    const name = skill.name;
    if (name === "web-search") return !!payload.web;
    if (name === "pptx-generation") return /^(?:pptx|powerpoint|presentation|slide deck|slides)$/.test(requestedOutputFormat);
    if (name === "pdf-generation") return requestedOutputFormat === "pdf";
    if (name === "document-generation") return /^(?:docx|word document|word file|invoice|receipt)$/.test(requestedOutputFormat);
    return false;
  });
  if (workspaceSkills.length) {
    const skillText = workspaceSkills.map((skill, index) => `WORKSPACE SKILL ${index + 1} (${skill.name}):\n${skill.text}`).join("\n\n");
    const sys = messages.find((m) => m && m.role === "system");
    if (sys && typeof sys.content === "string") sys.content += "\n\n" + skillText;
    else messages.unshift({ role: "system", content: skillText });
  }

  /* ---------- the decision: may the web be used for this message? ----------
     Cloned from the Claude Android app: the switch only says "you may
     search", the assistant decides by itself. The app side only decides
     whether the tool is on the table at all - it never searches by
     itself, so a message that needs no current information costs
     nothing and touches no website. */
  const webOn = !!payload.web && webSearch.isEnabled();
  let decision = null;
  let webQuery = "";
  if (webOn) {
    // the decision is about the message the user sent, not about the
    // shortened search query
    const message = lastUserText(messages);
    webQuery = (typeof payload.webQuery === "string" && payload.webQuery.trim()) || message;
    decision = webdecide.decide(message || webQuery, {
      lastTurnSearched: !!payload.lastTurnSearched,
      feedback: webstate.decisionProfile(),
    });
    console.error("[webdecide]", decision.decision, "score=" + decision.score, decision.reasons[0] || "");
  }

  const requested = Array.isArray(payload.models) ? payload.models.filter(id => typeof id === "string").slice(0, 3) :
    typeof payload.model === "string" ? [payload.model] : [];
  let catalog = [];
  try { catalog = await catalogModels(); } catch { /* retain explicit primary on catalog outage */ }
  const chain = buildFallbackModels({ requested, catalog,
    paidModel: process.env.OPENROUTER_PAID_FALLBACK_MODEL || "",
    vision: messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === "image_url")),
    tools: Boolean(webOn && decision && decision.decision !== "offline"),
  });
  if (!chain.length) return json(res, 503, { error: "no_models", message: "No model is selected or available." });

  const body = {
    models: chain,
    messages,
    stream: true,
    temperature: typeof payload.temperature === "number" ? payload.temperature : 0.7,
    max_tokens: payload.max_tokens || 131072,
    // thinking models (minimax, deepseek-r1, qwen3, …) burn the token budget on
    // reasoning and answer with an empty content field. "effort: low" keeps the
    // reasoning short; "enabled: false" is rejected outright by some endpoints,
    // so it is dropped and the same model is retried.
    reasoning: { effort: "low" },
  };
  const outputLimits = chain.map(id => catalog.find(m => m.id === id)?.maxOutput).filter(n => Number.isFinite(n) && n > 0);
  if (outputLimits.length) body.max_tokens = Math.min(body.max_tokens, ...outputLimits);
  if (payload.synthesis || payload.reasoning === "off") body.reasoning = { enabled: false };
  if (payload.top_p) body.top_p = payload.top_p;
  /* the model may search the web by itself - the same tool the Claude app
     gives its model, in the function format OpenRouter speaks.
     The tool is off the table only when the message clearly does not need
     changing information (writing code, translating, history, definitions).
     Everything else - the direct questions, the indirect ones and the
     complicated ones - goes to the model, which decides. */
  const toolAllowed = webOn && decision && decision.decision !== "offline";
  const tools = [];
  if (toolAllowed) {
    tools.push(...webdecide.toolsFor(true));
    /* the routing rubric goes with the tools, so a model that ignores a
       keyword still knows when its own knowledge may be stale. This is the
       prompt-based half of the decision system; the local reader is the
       other half. */
    const hint = webdecide.hint(decision);
    if (hint) {
      const sys = messages.find((m) => m && m.role === "system");
      if (sys && typeof sys.content === "string") sys.content = sys.content + "\n\n" + hint;
      else messages.unshift({ role: "system", content: hint });
    }
  }
  if (tools.length) {
    body.tools = tools;
    body.tool_choice = "auto";
  }

  /* the tool calls of one round */
  const collectToolCalls = (into, deltas) => {
    for (const tc of deltas || []) {
      const idx = tc.index == null ? 0 : tc.index;
      const slot = (into[idx] = into[idx] || { id: "", type: "function", function: { name: "", arguments: "" } });
      if (tc.id) slot.id = tc.id;
      if (tc.function) {
        if (tc.function.name) slot.function.name += tc.function.name;
        if (tc.function.arguments) slot.function.arguments += tc.function.arguments;
      }
    }
  };

  /* A few models write their tool call as plain text instead of using the
     tool_calls channel. Whatever shape it arrives in, the call is pulled out
     of the answer, normalized to a native tool call and executed the same
     way — the code itself never reaches the chat. */
  let textCallSeq = 0;
  const extractTextToolCalls = (text) => {
    const src = String(text == null ? "" : text);
    const calls = [];
    const hint = /"tool_calls"\s*:|"name"\s*:\s*"(?:web_search|web_fetch)"|"tool_name"\s*:\s*"(?:web_search|web_fetch)"|<(?:tool_use|tool_call|invoke)\b/i;
    const push = (o) => {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) {
        o.forEach(push);
        return;
      }
      if (Array.isArray(o.tool_calls)) {
        o.tool_calls.forEach(push);
        return;
      }
      const fn = o.function && typeof o.function === "object" ? o.function : null;
      const name = String((fn && fn.name) || o.name || o.tool_name || "")
        .trim()
        .toLowerCase();
      if (!/^web_(search|fetch)$/.test(name)) return;
      let args = (fn && fn.arguments) != null ? fn.arguments : o.arguments != null ? o.arguments : o.input != null ? o.input : null;
      if (args == null) {
        const flat = {};
        for (const k of Object.keys(o)) {
          if (!["id", "type", "name", "tool_name", "function"].includes(k)) flat[k] = o[k];
        }
        args = flat;
      }
      if (typeof args === "string") {
        try {
          args = JSON.parse(args);
        } catch {
          args = name === "web_fetch" ? { url: args } : { query: args };
        }
      }
      if (!args || typeof args !== "object" || Array.isArray(args)) args = {};
      textCallSeq++;
      calls.push({
        id: String(o.id || "call_text_" + Date.now().toString(36) + "_" + textCallSeq),
        type: "function",
        function: { name, arguments: JSON.stringify(args) },
      });
    };

    let s = src;

    // 1. fenced tool blocks — consumed whatever is inside, parsed when possible
    s = s.replace(/```[^\r\n]*\r?\n([\s\S]*?)```/g, (m, body) => {
      if (!hint.test(body) && !/<(?:tool_use|tool_call|invoke)\b/i.test(body)) return m;
      try {
        push(JSON.parse(body.trim()));
      } catch {
        /* debris from a cut-off call: still hidden */
      }
      return "";
    });

    // 2. tool_use / invoke style: <tool_use><name>web_search</name><input>{...}</input>
    s = s.replace(
      /<(?:tool_use|tool_call|invoke)\b[\s\S]*?<\/(?:tool_use|tool_call|invoke)>|<(?:tool_use|tool_call|invoke)\b[^>]*\/>/gi,
      (m) => {
        const name = String(
          ((m.match(/<name>\s*([\s\S]*?)\s*<\/name>/i) || m.match(/\bname\s*=\s*"([^"]+)"/i) || [])[1] || "")
        )
          .trim()
          .toLowerCase();
        if (!/^web_(search|fetch)$/.test(name)) return m;
        let args = {};
        const input = m.match(/<(?:input|arguments)>\s*([\s\S]*?)\s*<\/(?:input|arguments)>/i);
        if (input) {
          try {
            args = JSON.parse(input[1]);
          } catch {
            args = name === "web_fetch" ? { url: input[1].trim() } : { query: input[1].trim() };
          }
        } else {
          for (const pm of m.matchAll(/<parameter\s+name\s*=\s*"([^"]+)"\s*>\s*([\s\S]*?)\s*<\/parameter>/gi)) {
            args[pm[1]] = pm[2];
          }
        }
        textCallSeq++;
        calls.push({
          id: "call_text_" + Date.now().toString(36) + "_" + textCallSeq,
          type: "function",
          function: { name, arguments: JSON.stringify(args) },
        });
        return "";
      }
    );

    // 3. bare tool-call JSON objects (balanced braces from a hinted start)
    const open = /"(?:tool_calls|name|tool_name|function)"\s*:/g;
    let hit;
    while ((hit = open.exec(s))) {
      const start = s.lastIndexOf("{", hit.index);
      if (start < 0) continue;
      let depth = 0;
      let end = -1;
      for (let i = start; i < s.length; i++) {
        const c = s[i];
        if (c === "{") depth++;
        else if (c === "}") {
          depth--;
          if (!depth) {
            end = i + 1;
            break;
          }
        }
      }
      if (end < 0) continue;
      const frag = s.slice(start, end);
      if (!hint.test(frag)) continue;
      try {
        push(JSON.parse(frag));
      } catch {
        continue;
      }
      s = s.slice(0, start) + "\n" + s.slice(end);
      open.lastIndex = 0;
    }

    return {
      calls,
      clean: s.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim(),
    };
  };

  /* one request + one streamed answer */
  const streamRound = async (b, writeHead) => {
    const ac = new AbortController();
    const awaitEof = payload.extraction === true;
    let roundError = null;
    let upstream;
    try {
      upstream = await fetch(`${OR}/chat/completions`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${API_KEY}`,
          "Content-Type": "application/json",
          "HTTP-Referer": "http://localhost:" + PORT,
          "X-Title": "OpenChat",
        },
        body: JSON.stringify(b),
        signal: ac.signal,
      });
    } catch (e) {
      return { error: { status: 0, message: e.message } };
    }
    if (!upstream.ok) {
      let detail = "";
      try {
        detail = (await upstream.text()).slice(0, 400);
      } catch {}
      return { error: { status: upstream.status, detail,
        retryAfter: upstream.headers.get("retry-after"), rateReset: upstream.headers.get("x-ratelimit-reset") } };
    }

    if (writeHead) {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
        "x-accel-buffering": "no",
        "x-openchat-model": b.models[0],
        "x-openchat-web-decision": decision ? decision.decision : "off",
      });
      // Client hung up -> cancel the upstream request through the AbortController.
      // (Never call upstream.body.cancel() here: the stream is locked by the pipe and
      //  the rejected promise would take the whole process down.)
      const stop = () => {
        try {
          ac.abort();
        } catch {}
      };
      res.on("close", stop);
      res.on("error", stop);
    }

    const src = Readable.fromWeb(upstream.body);
    src.on("error", (e) => {
      console.error("[upstream stream]", (e && e.message) || e);
      roundError ||= { status: 502, message: "Upstream extraction stream interrupted" };
      if (awaitEof && !finished && !res.writableEnded) res.write("data: " + JSON.stringify({ error: { code: 502, message: roundError.message } }) + "\n\n");
      endNow();
      try { res.end(); } catch {}
    });

    // OpenRouter signals the end of the answer with "data: [DONE]" but often
    // keeps the socket open afterwards. Piping straight through would leave the
    // browser waiting forever, so we watch for the terminator (and for silence)
    // and close the response ourselves.
    let lastByte = Date.now();
    let finished = false;
    let resolveDone;
    const done = new Promise((r) => {
      resolveDone = r;
    });
    const endNow = () => {
      if (finished) return;
      finished = true;
      clearInterval(watchdog);
      clearTimeout(hardCap);
      // the response is NOT ended here: a tool round may follow, so the
      // answer stream stays open until the last round is done
      resolveDone();
    };
    const expire = () => {
      if (finished) return;
      if (awaitEof) {
        roundError = { status: 408, message: "Extraction stream did not close before its timeout" };
        if (!res.writableEnded) res.write("data: " + JSON.stringify({ error: { code: 408, message: roundError.message } }) + "\n\n");
      }
      endNow();
      ac.abort();
    };
    const watchdog = setInterval(() => {
      if (Date.now() - lastByte > (awaitEof ? 120000 : 300000)) expire();
    }, 5000);
    const hardCap = setTimeout(expire, awaitEof ? 5 * 60 * 1000 : 30 * 60 * 1000);

    // the assistant text and the tool calls of this round
    let assistantText = "";
    let reasoningText = "";
    let roundFinish = "";
    const reasoningDetails = new Map();
    const toolCalls = [];
    let sseBuf = "";
    let out = "";
    const tap = new Transform({
      transform(chunk, _enc, cb) {
        lastByte = Date.now();
        sseBuf += chunk.toString("utf8");
        let i;
        while ((i = sseBuf.indexOf("\n")) >= 0) {
          const line = sseBuf.slice(0, i);
          const trimmed = line.trim();
          sseBuf = sseBuf.slice(i + 1);
          if (!trimmed.startsWith("data:")) {
            out += line + "\n";
            continue;
          }
          const raw = trimmed.slice(5).trim();
          if (!raw) continue;
          if (raw === "[DONE]") {
            // the server ends the answer itself, so the browser can keep
            // reading while a tool round follows - but the terminator still
            // goes through, so the client sees a clean end
            out += line + "\n";
            if (!awaitEof) setTimeout(endNow, 25);
            continue;
          }
          try {
            const j = JSON.parse(raw);
            const ch = j.choices && j.choices[0];
            const d = ch && ch.delta;
            if (d) {
              if (d.content) assistantText += d.content;
              const think =
                d.reasoning ||
                d.reasoning_content ||
                (Array.isArray(d.reasoning_details)
                  ? d.reasoning_details.map((r) => r.text || "").join("")
                  : "");
              if (think) reasoningText += think;
              /* the exact reasoning blocks are kept so they can be handed
                 back with the tool call - a reasoning model that does not
                 get its own reasoning back answers with nothing */
              if (Array.isArray(d.reasoning_details)) {
                for (const rd of d.reasoning_details) {
                  if (rd && typeof rd === "object" && rd.text) {
                    reasoningDetails.set(rd.index == null ? 0 : rd.index, rd);
                  }
                }
              }
              if (d.tool_calls) collectToolCalls(toolCalls, d.tool_calls);
            }
            if (ch && ch.finish_reason) {
              roundFinish = String(ch.finish_reason);
              if (!awaitEof) setTimeout(endNow, 25);
            }
          } catch {}
          out += line + "\n";
        }
        if (out) {
          const chunkOut = out;
          out = "";
          cb(null, chunkOut);
        } else cb(null, "");
      },
      flush(cb) {
        if (sseBuf) {
          const rest = sseBuf;
          sseBuf = "";
          cb(null, rest);
        } else cb();
      },
    });
    // end:false - the answer stream stays open, a tool round may follow
    src.pipe(tap).pipe(res, { end: false });
    if (awaitEof) tap.on("end", endNow);
    else src.on("end", () => setTimeout(endNow, 25));
    res.on("close", () => {
      clearInterval(watchdog);
      clearTimeout(hardCap);
      endNow();
    });
    await done;
    if (roundError) return { error: roundError };
    return {
      assistantText,
      reasoningText,
      reasoningDetails: [...reasoningDetails.values()].sort((a, b) => (a.index || 0) - (b.index || 0)),
      toolCalls,
      finishReason: roundFinish,
    };
  };

  /* a small event for the client, inside the answer stream */
  const event = (obj) => {
    try {
      res.write("data: " + JSON.stringify({ __openchat: obj }) + "\n\n");
      console.error("[tool] event written:", JSON.stringify(obj));
    } catch (e) {
      console.error("[tool] event FAILED:", e && e.message);
    }
  };

  /* ---------- the permission gate ----------
     One place asks the user, so every outbound website gets the same sheet
     and the same four scopes. The turn really stops here until the user
     answers (or the request times out). */
  const approvalOptions = [
    { id: webstate.APPROVAL_OPTIONS.ONCE, label: webdecide.COPY.approvalOnce },
    { id: webstate.APPROVAL_OPTIONS.PER_CHAT, label: webdecide.COPY.approvalChat },
    { id: webstate.APPROVAL_OPTIONS.SITE, label: webdecide.COPY.approvalSite },
    { id: webstate.APPROVAL_OPTIONS.ALWAYS, label: webdecide.COPY.approvalAlwaysSite },
  ];

  const askSitePermission = ({ url, domain, toolName, toolUseId, header, timeoutMs }) => {
    return webstate.requestApproval({
      url,
      domain,
      toolName,
      toolUseId,
      chatId,
      timeoutMs,
      notify: (approvalId) => {
        event({
          type: "tool_approval",
          id: approvalId,
          tool: toolName,
          toolUseId,
          url,
          domain: webstate.normaliseDomain(domain),
          title: header,
          header: header,
          options: approvalOptions,
          denyLabel: webdecide.COPY.approvalDeny,
          timeoutMs: timeoutMs || 120000,
        });
      },
    });
  };

  /* ---------- the web_fetch tool: one page, behind the approval gate ----------
     Cloned from the app: reaching a website needs the user's permission
     (APPROVAL_OPTION_ONCE / _PER_CHAT / _SITE / _ALWAYS).
     One refusal is enough: after it the model is told to answer with what
     it has, so the turn cannot end up waiting for a second permission. */
  let fetchRefused = false;
  const runWebFetch = async (call, args) => {
    const rawUrl = String(args.url || "").trim();
    const toolUseId = call.id || "";
    if (fetchRefused) {
      const msg =
        "The user has already refused a website for this answer, so no more pages are opened. " +
        "Answer with the information you already have.";
      event({ type: "web_fetch", state: "denied", url: rawUrl, domain: webSearch.hostOf(rawUrl), toolUseId });
      return { text: msg };
    }
    let url = rawUrl;
    try {
      const u = new URL(rawUrl);
      if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only http and https links can be read");
      url = u.toString();
    } catch (e) {
      const msg = "The link could not be opened: " + ((e && e.message) || e);
      event({ type: "web_fetch", state: "error", url: rawUrl, error: msg });
      return { text: msg };
    }
    const domain = webstate.normaliseDomain(webSearch.hostOf(url));
    event({ type: "web_fetch", state: "requested", url, domain, toolUseId });

    let approved = webstate.isDomainAllowed(domain, chatId);
    let option = approved ? webstate.domainScope(domain, chatId) : "";
    if (!approved) {
      const decision = await askSitePermission({
        url,
        domain,
        toolName: "web_fetch",
        toolUseId,
        header: webdecide.COPY.approvalHeader
          .replace("%1$s", webdecide.TOOLS.webFetch.verb)
          .replace("%2$s", domain),
      });
      approved = !!decision.approved;
      option = decision.option || "";
      if (!approved) {
        fetchRefused = true;
        const msg = decision.timedOut
          ? "The user did not answer the permission request for " + domain + " in time, so the page was not opened."
          : "The user denied the request to open " + domain + ".";
        event({ type: "web_fetch", state: "denied", url, domain, toolUseId });
        webstate.setToolState(toolUseId, "web_fetch", url, "denied");
        return { text: msg };
      }
    }
    event({ type: "web_fetch", state: "fetching", url, domain, toolUseId, option });
    try {
      const page = await webSearch.fetchPage(url);
      webstate.setToolState(toolUseId, "web_fetch", url, "fetched");
      event({
        type: "web_fetch",
        state: "done",
        url,
        domain,
        toolUseId,
        length: page.length,
        title: webdecide.COPY.fetchSheetTitle,
      });
      const head = "Page content from " + domain + " (" + url + "):\n";
      return { text: head + (page.text || "") };
    } catch (e) {
      const msg = "The page could not be read: " + ((e && e.message) || e);
      event({ type: "web_fetch", state: "error", url, domain, toolUseId, error: msg });
      return { text: msg };
    }
  };

  const runWebToolCall = async (call, round, toolMessages) => {
    const toolCallId = call.id || "call_" + round;
    let args = {};
    try {
      args = JSON.parse(call.function.arguments || "{}");
    } catch {}
    const isFetch = /web_fetch/i.test(call.function.name || "");
    if (isFetch) {
      const toolResult = await runWebFetch(call, args);
      toolMessages.push({
        role: "tool",
        tool_call_id: toolCallId,
        content: toolResult.text || "The page could not be read.",
      });
      return;
    }
    const q = String(args.query || webQuery || "").trim();
    event({ type: "web_search", state: "searching", query: q });
    let text = "";
    let provider = "";
    let count = 0;
    /* every page that is actually opened is asked about first. The
       scope set only remembers "once" answers for this one search;
       per-chat / site / always are remembered by webstate. */
    const approvedNow = new Set();
    /* a pending permission sheet must never freeze the answer: if nobody
       answers within half a minute the read is skipped, not waited on */
    const readDeadline = Date.now() + 30000;
    const canRead = async (host) => {
      const key = webstate.normaliseDomain(host);
      if (!key) return false;
      if (approvedNow.has(key)) return true;
      if (webstate.isDomainAllowed(key, chatId)) return true;
      if (autoReadRefused) return false;
      /* never open a fresh permission sheet after the answer stopped
         waiting for the page reads */
      if (Date.now() > readDeadline) return false;
      const decision = await askSitePermission({
        url: "https://" + key + "/",
        domain: key,
        toolName: "web_search",
        toolUseId: call.id || "",
        header: webdecide.COPY.approvalHeader.replace("%1$s", "read").replace("%2$s", key),
        timeoutMs: 30000,
      });
      if (!decision.approved) {
        autoReadRefused = true;
        event({ type: "web_fetch", state: "denied", url: "https://" + key + "/", domain: key, toolUseId: call.id || "" });
        return false;
      }
      approvedNow.add(key);
      event({ type: "web_fetch", state: "fetching", url: "https://" + key + "/", domain: key, toolUseId: call.id || "", option: decision.option || "" });
      return true;
    };
    try {
      const ctx = await webSearch.contextFor(q, {
        count: 6,
        scope: chatId,
        canRead,
        pageWaitMs: 240000,
      });
      text = (ctx && ctx.text) || "";
      provider = (ctx && ctx.provider) || "";
      count = (ctx && ctx.results) || 0;
    } catch (err) {
      text = "The web search failed: " + ((err && err.message) || err);
    }
    // the server is the authority on how many searches this device made
    const searches = webstate.addSearch();
    event({ type: "web_search", state: "done", query: q, provider, results: count, searches });
    webstate.setToolState(call.id, "web_search", q, "searched");
    toolMessages.push({
      role: "tool",
      tool_call_id: toolCallId,
      content: text || "No results found.",
    });
  };

  let lastErr = null;
  /* one "no" is enough for the automatic page reads in this turn: the
     assistant continues with the snippets and the user is not asked for
     website after website. An explicit web_fetch can still ask. */
  let autoReadRefused = false;
  // Native OpenRouter routing tries the whole chain in one upstream request.
  {
    const model = chain[0];
    // Only compatibility retry: with the reasoning flag, then without it
    for (let attempt = 0; attempt < 2; attempt++) {
      const first = await streamRound(body, true);
      if (first.error) {
        const e = first.error;
        lastErr = e;
        if (e.status === 0) {
          if (!res.headersSent) return json(res, 502, { error: "upstream", status: 0, detail: e.message });
          try {
            res.end();
          } catch {}
          return;
        }
        // provider rejected the reasoning flag -> retry THIS model without it
        if (e.status === 400 && body.reasoning && attempt === 0) {
          delete body.reasoning;
          continue;
        }
        lastErr = e;
        // Native fallback already exhausted this chain; return the upstream failure.
        if ([400, 402, 403, 404, 408, 425, 429, 500, 502, 503].includes(e.status)) break;
        if (!res.headersSent) return json(res, e.status, { error: "upstream", status: e.status, detail: e.detail });
        try {
          res.end();
        } catch {}
        return;
      }

      /* the model asked for a tool - run it, then let the model continue */
      console.error("[tool] round1 tool calls:", JSON.stringify((first.toolCalls || []).map((t) => t.function)), "webOn:", webOn);
      /* a tool call written as plain text (free models do this instead of the
         tool_calls channel) is pulled out of the answer here: the code is
         removed and the call runs like a native one */
      const reapTextToolCalls = (roundResult) => {
        if (!roundResult || (roundResult.toolCalls && roundResult.toolCalls.length)) return;
        const parsed = extractTextToolCalls(roundResult.assistantText || "");
        if (parsed.calls.length) {
          console.error("[tool] recovered " + parsed.calls.length + " text-form tool call(s)");
          roundResult.toolCalls = parsed.calls;
          roundResult.assistantText = parsed.clean;
        }
      };
      reapTextToolCalls(first);
      /* the model often says something before it calls the tool ("I'll look
         that up"). That belongs in the step list, not in the answer, so the
         client is told that a tool round starts here. */
      if (first.toolCalls && first.toolCalls.length) {
        const t0 = first.toolCalls[0];
        let q0 = "";
        try {
          const a0 = JSON.parse((t0.function && t0.function.arguments) || "{}");
          q0 = String(a0.query || a0.url || a0.command || "").trim();
        } catch {}
        event({ type: "tool_use", tool: (t0.function && t0.function.name) || "", query: q0 });
      }
      let round = 0;
      let current = first;
      const serverAdded = [];
      /* a model that reaches for the web again and again would otherwise
         search forever: a few searches are enough for one answer. The two
         counters are separate so a web loop cannot spend the budget a long
         document needs, and the other way round. */
      const MAX_TOOL_ROUNDS = 4;
      const MAX_CONTINUATIONS = 40;
      let toolRounds = 0;
      let continuations = 0;
      /* the same query twice is never a second search - the results are
         already in the conversation */
      const seenQueries = new Set();
      const queryKeyOf = (call) => {
        let args = {};
        try {
          args = JSON.parse((call.function && call.function.arguments) || "{}");
        } catch {}
        return String(args.query || args.url || "").trim().toLowerCase().replace(/\s+/g, " ").slice(0, 200);
      };
      for (;;) {
        reapTextToolCalls(current);
        const hasCalls = current.toolCalls && current.toolCalls.length;
        const cutOff = current.finishReason === "length" && !!current.assistantText;
        if (!hasCalls && !cutOff) break;
        if (hasCalls && toolRounds >= MAX_TOOL_ROUNDS) break;
        if (!hasCalls && continuations >= MAX_CONTINUATIONS) break;
        if (round >= MAX_TOOL_ROUNDS + MAX_CONTINUATIONS + 2) break;
        round++;
        if (!hasCalls) {
          continuations++;
          /* Continue a response that hit its output limit, streaming the rest
             into the same reply so the client can join the parts seamlessly. */
          const assistantTurn = { role: "assistant", content: current.assistantText };
          if (current.reasoningDetails && current.reasoningDetails.length) {
            assistantTurn.reasoning_details = current.reasoningDetails;
          } else if (current.reasoningText) {
            assistantTurn.reasoning = current.reasoningText;
          }
          messages.push(assistantTurn);
          serverAdded.push(assistantTurn);
          const nudge = {
            role: "user",
            content:
              "Continue your reply from exactly where it stopped. Output only the remaining continuation - no preamble, no repetition, no restart, no apology. If a code block or file payload was cut off, finish it and close it only when the content is complete. If a document is only partly written, keep going until every part asked for exists.",
          };
          messages.push(nudge);
          serverAdded.push(nudge);
          body.messages = messages;
          const more = await streamRound(body, false);
          if (more.error || !more.assistantText) break;
          current = {
            assistantText: current.assistantText + more.assistantText,
            reasoningText: (current.reasoningText || "") + (more.reasoningText || ""),
            reasoningDetails:
              more.reasoningDetails && more.reasoningDetails.length
                ? more.reasoningDetails
                : current.reasoningDetails,
            toolCalls: more.toolCalls || [],
            finishReason: more.finishReason,
          };
          continue;
        }
        const allCalls = current.toolCalls;
        const isWeb = (t) => t.function && /web_(search|fetch)/i.test(t.function.name);
        const webCalls = allCalls.filter(isWeb);
        const otherCalls = allCalls.filter((t) => !isWeb(t));
        /* the client hides the tool code and shows only the system status
           while this round runs; the bracket ends before the answer that
           follows, so the answer itself is never suppressed */
        event({ type: "tool_round_start" });

        const toolMessages = [];
        for (const call of webCalls) {
          if (webOn) {
            const key = queryKeyOf(call);
            if (key && seenQueries.has(key)) {
              console.error("[tool] repeated search skipped:", key);
              toolMessages.push({
                role: "tool",
                tool_call_id: call.id || "call_" + round,
                content:
                  'You already searched for "' + key + '" in this answer and the results are in the conversation above. Use them. Do not search for it again - write the answer now.',
              });
              continue;
            }
            if (key) seenQueries.add(key);
            await runWebToolCall(call, round, toolMessages);
          } else {
            // the tool is off the table: the model must still get an answer
            toolMessages.push({
              role: "tool",
              tool_call_id: call.id || "call_" + round,
              content:
                "The web tools are switched off for this chat, so nothing was searched. Answer with what you already know and tell the user they can turn the web tool on in Settings.",
            });
          }
        }
        for (const call of otherCalls) {
          toolMessages.push({
            role: "tool",
            tool_call_id: call.id || "call_" + round,
            content: "That tool is not available here. Finish the answer with your own knowledge.",
          });
        }
        /* the model continues with the results in hand */
        const assistantTurn = {
          role: "assistant",
          content: current.assistantText || null,
          tool_calls: current.toolCalls,
        };
        /* a reasoning model that does not get its own reasoning back after
           a tool call answers with nothing at all - so it is handed back */
        if (current.reasoningDetails && current.reasoningDetails.length) {
          assistantTurn.reasoning_details = current.reasoningDetails;
        } else if (current.reasoningText) {
          assistantTurn.reasoning = current.reasoningText;
        }
        messages.push(assistantTurn);
        serverAdded.push(assistantTurn);
        for (const t of toolMessages) {
          messages.push(t);
          serverAdded.push(t);
        }
        body.messages = messages;
        toolRounds++;
        // what streams next is the real answer again
        event({ type: "tool_round_end" });
        if (toolRounds >= MAX_TOOL_ROUNDS) {
          /* the tools are taken away for the last round: the model has to
             answer with what it already holds instead of searching again,
             which is what used to leave the answer hanging */
          console.error("[tool] search cap reached - forcing a final answer with no tools");
          delete body.tools;
          if (body.tool_choice) delete body.tool_choice;
          const close = {
            role: "user",
            content:
              "You have used the web all this answer allows. Do not call any more tools. Write the complete final answer now, using the search results already in this conversation.",
          };
          messages.push(close);
          serverAdded.push(close);
          body.messages = messages;
          current = await streamRound(body, false);
          break;
        }
        current = await streamRound(body, false);
        if (current.error) break;
      }

      /* Some of the thinking models answer with an empty content field when
         the reasoning flag is on - the reasoning arrives, the answer does not.
         That must never reach the user as a blank bubble, so the same request
         is sent once more without the reasoning flag. */
      if (!current.assistantText && body.reasoning) {
        console.error("[answer] the model returned no answer - retrying without the reasoning flag");
        delete body.reasoning;
        const retry = await streamRound(body, false);
        if (!retry.error && retry.assistantText) current = retry;
      }
      /* The model spent the whole turn reaching for tools and never wrote
         anything. The tools are taken away so the answer cannot end in an
         empty bubble or another round of searching. */
      if (!current.assistantText && !current.error && toolRounds > 0) {
        console.error("[answer] " + toolRounds + " tool round(s) wrote nothing - forcing a final answer with no tools");
        delete body.tools;
        if (body.tool_choice) delete body.tool_choice;
        const close = {
          role: "user",
          content:
            "Do not call any tools. Write the complete final answer now, using what you already know and any results already in this conversation.",
        };
        messages.push(close);
        serverAdded.push(close);
        body.messages = messages;
        const forced = await streamRound(body, false);
        if (!forced.error && forced.assistantText) current = forced;
      }
      console.error(
        "[answer] final:",
        (current.assistantText || "").length,
        "chars of answer,",
        (current.reasoningText || "").length,
        "chars of reasoning"
      );
      if (!current.assistantText && !current.reasoningText) {
        // Native routing completed but returned no usable answer.
        console.error("[answer] " + model + " returned nothing after native routing");
        break;
      }
      if (!current.assistantText) {
        // the model only thought out loud and then stopped
        res.write(
          "data: " +
            JSON.stringify({
              __openchat: {
                type: "empty_answer",
                text:
                  "The model only returned its reasoning and no answer. Send the message again, or pick another model in Settings.",
              },
            }) +
            "\n\n"
        );
      }
      // the answer is over - close the stream
      try {
        res.end();
      } catch {}
      return;
    }
  }
  if (res.headersSent) {
    try {
      res.end();
    } catch {}
    return;
  }
  if (lastErr?.retryAfter) res.setHeader("Retry-After", lastErr.retryAfter);
  if (lastErr?.rateReset) res.setHeader("X-RateLimit-Reset", lastErr.rateReset);
  return json(res, lastErr?.status && lastErr.status !== 0 ? lastErr.status : 502, {
    error: "upstream_failed",
    message:
      lastErr?.status === 429
        ? "All models are currently busy. Retrying in 30 seconds..."
        : lastErr?.status === 403
          ? "These free models are gated to agentic harnesses. Pick another model or retry."
          : "No model in the fallback chain could serve this request. Retry in a moment.",
    detail: lastErr?.detail || lastErr?.message || "all free models unavailable",
  });
}

/* ---------- server ---------- */
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || "localhost"}`);
  const p = url.pathname;

  if (p === "/api/health") {
    return json(res, 200, { ok: true, key: !!API_KEY, node: process.version });
  }
  if (p === "/healthz") {
    // cheap, unauthenticated, no secrets — "is this server stale?" answered by curl
    return json(res, 200, { ok: true, commit: BOOT_COMMIT, startedAt: STARTED_AT, pid: process.pid });
  }
  if (p === "/api/about") {
    return json(res, 200, {
      name: "OpenChat",
      components: [{ name: "MalikClaw web search (ported)", license: "MIT" }],
      privacy:
        "Only the conversation is sent to the model service you chose. Web searches run from this device against keyless public endpoints.",
    });
  }
  if (p === "/api/models") {
    if (!API_KEY) return json(res, 503, { error: "no_api_key" });
    try {
      const list = await freeModels();
      return json(res, 200, { models: list });
    } catch (e) {
      return json(res, 502, { error: "models_failed", detail: String(e.message || e) });
    }
  }
  if (p === "/api/websearch/config") {
    if (req.method === "POST") {
      let body = {};
      try {
        body = JSON.parse((await readBody(req)) || "{}");
      } catch {}
      const cfg = webSearch.setConfig(body);
      return json(res, 200, { enabled: cfg.enabled, config: cfg });
    }
    return json(res, 200, { enabled: webSearch.isEnabled(), config: webSearch.getConfig() });
  }
  if (p === "/api/websearch" && req.method === "POST") {
    // the feature is off -> it really does nothing
    if (!webSearch.isEnabled()) {
      return json(res, 403, { error: "web_search_disabled", message: "The web search feature is switched off." });
    }
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const query = typeof body.query === "string" ? body.query.trim() : "";
    if (!query) return json(res, 400, { error: "query_required", message: "query is required" });
    try {
      const job = webSearch.startSearch(query, Number(body.count) || undefined);
      return json(res, 202, { jobId: job.id, job: webSearch.jobStatus(job) });
    } catch (e) {
      return json(res, 500, { error: "web_search_failed", message: String((e && e.message) || e) });
    }
  }
  if (p === "/api/websearch/context" && req.method === "POST") {
    if (!webSearch.isEnabled()) {
      return json(res, 403, { error: "web_search_disabled", message: "The web search feature is switched off." });
    }
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const query = typeof body.query === "string" ? body.query.trim().slice(0, 500) : "";
    if (!query) return json(res, 400, { error: "query_required", message: "query is required" });
    const chatId = typeof body.chatId === "string" ? body.chatId.slice(0, 160) : "";
    try {
      // Browser-direct provider calls use the keyless local search service for
      // snippets only. Deep page reads remain behind the legacy approval gate.
      const result = await webSearch.contextFor(query, { count: 6, waitMs: 15000, scope: chatId });
      const searches = webstate.addSearch();
      const toolId = "browser_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 8);
      webstate.setToolState(toolId, "web_search", query, "searched");
      return json(res, 200, {
        query,
        text: String((result && result.text) || "No results found."),
        provider: String((result && result.provider) || ""),
        results: Number((result && result.results) || 0),
        searches,
      });
    } catch (e) {
      return json(res, 502, { error: "web_search_failed", message: String((e && e.message) || e) });
    }
  }
  if (p === "/api/websearch/decide" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const text = typeof body.text === "string" ? body.text : "";
    const d = webdecide.decide(text, {
      lastTurnSearched: !!body.lastTurnSearched,
      feedback: webstate.decisionProfile(),
    });
    return json(res, 200, {
      search: d.decision === "search",
      decision: d.decision,
      score: d.score,
      reasons: d.reasons,
      trigger: d.trigger,
      explain: webdecide.explain(d),
      query: d.decision === "search" ? webdecide.buildQuery(text) : "",
      copy: webdecide.COPY,
    });
  }
  if (p === "/api/tool-approval" && req.method === "POST") {
    let body = {};
    try {
      body = JSON.parse((await readBody(req)) || "{}");
    } catch {}
    const id = typeof body.id === "string" ? body.id : "";
    const approved = body.approved === true;
    const option = typeof body.option === "string" ? body.option : webstate.APPROVAL_OPTIONS.ONCE;
    const ok = webstate.resolveApproval(id, approved, option);
    return json(res, ok ? 200 : 404, {
      ok,
      error: ok ? undefined : "no_pending_approval",
      pending: webstate.pendingApprovals(),
    });
  }
  if (p === "/api/websearch/state" && req.method === "DELETE") {
    webstate.clear();
    webSearch.clearData();
    return json(res, 200, { ok: true, searches: webstate.searchCount(), allowedDomains: [] });
  }
  if (p === "/api/websearch/state" && req.method === "GET") {
    return json(res, 200, {
      copy: webdecide.COPY,
      tools: webdecide.TOOLS,
      toolRowKinds: webdecide.TOOL_ROW_KINDS,
      approvalOptions: webstate.APPROVAL_OPTIONS,
      feedbackTypes: webstate.FEEDBACK_TYPES,
      allowedDomains: webstate.allowedDomains(),
      pending: webstate.pendingApprovals(),
      feedback: webstate.feedbackProfile(),
      searches: webstate.searchCount(),
    });
  }
  if (p === "/api/websearch/status") {
    const id = url.searchParams.get("job");
    const job = id ? webSearch.getJob(id) : webSearch.latestJob();
    return json(res, 200, {
      enabled: webSearch.isEnabled(),
      job: job ? webSearch.jobStatus(job) : null,
      config: webSearch.getConfig(),
    });
  }
  if (p === "/api/chat" && req.method === "POST") {
    try {
      return await chat(req, res);
    } catch (e) {
      if (!res.headersSent) return json(res, 500, { error: "server", detail: String(e.message || e) });
      res.end();
    }
  }
  if (req.method !== "GET" && req.method !== "HEAD") return json(res, 405, { error: "method" });
  return serveStatic(req, res, p);
});

/* A port already in use is the one failure that stops the app before it ever
   serves a page: without this the error surfaces as a bare stack trace and a
   process that answers nothing, which looks exactly like a crashed app. */
server.on("error", (e) => {
  if (e && e.code === "EADDRINUSE") {
    console.error(
      `Port ${PORT} is already in use — OpenChat is very likely already running in another window or tab.\n` +
        `Close that one and start again, or run it on another port: PORT=5174 node server.js`
    );
  } else {
    console.error("[server]", (e && e.message) || e);
  }
  process.exit(1);
});

/* Listen once tracing has either started or been skipped, so no model call is
   made before Respan is ready. Without a key this resolves immediately. */
respanReady.then(() => {
  server.listen(PORT, HOST, () => {
    console.log(`OpenChat  ->  http://${HOST}:${PORT}  (openchat server ${BOOT_COMMIT})`);
    console.log(API_KEY ? "OpenRouter key: loaded (server-side only)" : "OpenRouter key: MISSING  ->  set OPENROUTER_API_KEY");
  });
});

/* A stray error must never take the server down mid-session. */
process.on("unhandledRejection", (e) => console.error("[unhandledRejection]", (e && e.message) || e));
process.on("uncaughtException", (e) => console.error("[uncaughtException]", (e && e.message) || e));

process.on("SIGINT", async () => {
  webSearch.stopBrowser();
  if (respan) {
    try {
      await respan.flush();
      await respan.shutdown();
    } catch {}
  }
  server.close(() => process.exit(0));
});
