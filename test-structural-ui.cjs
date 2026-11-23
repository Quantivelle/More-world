/* ============================================================
   test-structural-ui.cjs — the compression level must be VISIBLE
   ============================================================

   The original bug: the saving was recorded on the asking user message and
   never repainted, so a user could not see the level on the answer at all,
   and after a reload it was gone entirely.

   So every check here is about the ASSISTANT's meta row — at send time, after
   a reload, when there was nothing to compress, and when the switch is off.
*/
const fs = require("fs");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");

const ROOT = __dirname;
let JSDOM, VirtualConsole;
try {
  ({ JSDOM, VirtualConsole } = require("jsdom"));
} catch {
  console.log("  skip  jsdom is not installed — run: npm install --no-save jsdom@24");
  process.exit(0);
}

const results = [];
const ok = (n, c, d = "") => results.push({ n, pass: !!c, d });
const seen = [];
const TMP = path.join(require("os").tmpdir(), "openchat-structural-ui");
fs.mkdirSync(TMP, { recursive: true });

(async () => {
  const mock = http.createServer((req, res) => {
    let b = "";
    req.on("data", (c) => (b += c));
    req.on("end", () => {
      seen.push({ url: req.url, body: b });
      if (/\/models\b/.test(req.url) && !/chat\/completions/.test(req.url)) {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end(JSON.stringify({ data: [{ id: "mock-model", name: "Mock" }] }));
      }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write("data: " + JSON.stringify({ choices: [{ delta: { content: "Here is the summary you asked for." } }] }) + "\n\n");
      res.write("data: [DONE]\n\n");
      res.end();
    });
  });
  await new Promise((r) => mock.listen(0, "127.0.0.1", r));
  const mp = mock.address().port;
  const port = 8800 + Math.floor(Math.random() * 90);
  const child = spawn("node", ["server.js"], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), OR_BASE: `http://127.0.0.1:${mp}/v1`, OPENROUTER_API_KEY: "k" },
    stdio: "ignore",
  });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(base + "/api/models")).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }

  /* jsdom cannot resolve a dynamic ESM import. Serve the REAL module source and
     redirect only the bridge line, which is the same technique test-projects
     uses for the extractor. Nothing else about the app is changed. */
  const structSrc = fs.readFileSync(path.join(ROOT, "js/structure.js"), "utf8").replace(/^export\s*\{[\s\S]*?\};?\s*$/m, "");
  const bridge = 'stModulePromise = import("./js/structure.js").catch(() => null);';
  let appSrc = fs.readFileSync(path.join(ROOT, "app.js"), "utf8");
  if (!appSrc.includes(bridge)) throw new Error("the structural bridge line was not found in app.js");
  appSrc = appSrc.replace(bridge, "stModulePromise = Promise.resolve(window.structureCodec);");
  fs.writeFileSync(path.join(TMP, "structure.js"), structSrc);
  fs.writeFileSync(path.join(TMP, "app.js"), appSrc);
  const html = fs
    .readFileSync(path.join(ROOT, "index.html"), "utf8")
    .replace(/<script[^>]*src=["'][^"']*app\.js["'][^>]*><\/script>/, '<script src="/__t/structure.js"></script>\n<script src="/__t/app.js" defer></script>');
  fs.writeFileSync(path.join(TMP, "index.html"), html);

  const proxy = spawn(
    "node",
    [
      "-e",
      `const http=require("http"),fs=require("fs");const UP="http://127.0.0.1:${port}";
       const F={"/__t/app.js":["${path.join(TMP, "app.js").replace(/\\/g, "/")}","text/javascript"],"/__t/structure.js":["${path.join(TMP, "structure.js").replace(/\\/g, "/")}","text/javascript"],"/index.html":["${path.join(TMP, "index.html").replace(/\\/g, "/")}","text/html"]};
       http.createServer((q,r)=>{const f=F[q.url];if(f){r.writeHead(200,{"content-type":f[1]});return r.end(fs.readFileSync(f[0]));}
         const cs=[];q.on("data",c=>cs.push(c));q.on("end",async()=>{try{
           const x=await fetch(UP+q.url,{method:q.method,headers:{"content-type":q.headers["content-type"]||"application/json"},body:q.method==="GET"?undefined:Buffer.concat(cs)});
           r.writeHead(x.status,{"content-type":x.headers.get("content-type")||"application/json"});
           if(x.body){const rd=x.body.getReader();for(;;){const{done,value}=await rd.read();if(done)break;r.write(Buffer.from(value));}r.end();}
           else r.end(Buffer.from(await x.arrayBuffer()));
         }catch(e){r.writeHead(502);r.end(String(e));}});}).listen(${port + 500},"127.0.0.1");`,
    ],
    { stdio: "ignore" }
  );
  await new Promise((r) => setTimeout(r, 800));
  const pageBase = `http://127.0.0.1:${port + 500}`;

  /* A payload the codec must handle, used to prove the real module works. */
  const pdfProbe = (() => {
    const out = [];
    for (let i = 0; i < 60; i++) {
      out.push("Invoice INV-" + (1000 + i) + "  Customer: Acme Division " + (i % 12) + "  Region: " + ["North", "South", "East", "West"][i % 4] + "  Amount: $" + (1000 + i * 37) + ".00  Status: " + ["Paid", "Open", "Overdue"][i % 3]);
    }
    return out.join("\n");
  })();

  /* jsdom cannot run an ES module, so the page gets the codec through a
     global. That patching could hide a real failure: the app's own
     `import("./js/structure.js")` might be broken and this suite would never
     notice. So load the module exactly as the browser would -- from the real
     server, by URL -- and check it is a working module. */
  {
    const servedUrl = base + "/js/structure.js";
    const res = await fetch(servedUrl);
    const type = res.headers.get("content-type") || "";
    const body = await res.text();
    let mod = null;
    let loadErr = "";
    /* Node cannot `import()` an http URL, but a browser fetches the module and
       then evaluates it. Do the same: write what the server actually sent to a
       file and import that. This still proves the SERVED bytes are a valid,
       working ES module -- which is the thing worth knowing. */
    try {
      const copy = path.join(TMP, "served-structure.mjs");
      fs.writeFileSync(copy, body);
      mod = await import("file://" + copy.replace(/\\/g, "/") + "?t=" + Date.now());
    } catch (e) {
      loadErr = String((e && e.message) || e);
    }
    ok("the codec is served as a JavaScript module", /javascript/.test(type), type);
    ok("the codec loads through a real import", !!mod, loadErr);
    ok("the codec exports stCompressText", !!mod && typeof mod.stCompressText === "function");
    const probe = mod && mod.stCompressText ? mod.stCompressText(pdfProbe) : null;
    ok("the module the browser loads really compresses", !!probe && probe.text.length < pdfProbe.length, probe ? Math.round(100 * (1 - probe.text.length / pdfProbe.length)) + "%" : "refused");
  }

  const pageErrors = [];
  const vc = new VirtualConsole();
  vc.on("jsdomError", (e) => {
    const m = String((e && e.message) || e);
    if (!/fonts\.googleapis|Could not load link/.test(m)) pageErrors.push(m);
  });
  const dom = await JSDOM.fromFile(path.join(TMP, "index.html"), {
    url: pageBase + "/index.html",
    runScripts: "dangerously",
    resources: "usable",
    pretendToBeVisual: true,
    virtualConsole: vc,
    beforeParse(w) {
      w.scrollTo = () => {};
      w.HTMLElement.prototype.scrollIntoView = () => {};
      w.matchMedia = (q) => ({ matches: /min-width:860px/.test(q), addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
      w.indexedDB = undefined;
      w.TextDecoder = TextDecoder;
      w.TextEncoder = TextEncoder;
      w.ReadableStream = ReadableStream;
      w.AbortController = AbortController;
      w.fetch = (u, o) => fetch(/^https?:/.test(String(u)) ? String(u) : new URL(String(u), pageBase).href, o);
      w.eval("window.__errs=[];window.addEventListener('error',e=>window.__errs.push(String(e.message)))");
    },
  });
  const w = dom.window;
  await new Promise((r) => (w.document.readyState === "complete" ? r() : w.addEventListener("load", r)));
  await new Promise((r) => setTimeout(r, 3000));

  const app = w.OpenChat;
  const doc = w.document;
  ok("app boots", !!app && !!app.__test);
  if (!app) throw new Error("the app did not boot");
  app.S.settings.model = "mock-model";

  const rows = Array.from({ length: 120 }, (_, i) => ({
    id: `INV-${1000 + i}`, region: ["north", "south"][i % 2], amount: 1000 + i, currency: "USD", status: "paid", due: "2026-03-02",
  }));
  const table = JSON.stringify(rows);

  function chatWith(pre, id) {
    const t = Date.now();
    return {
      id, title: id, created: t,
      msgs: [
        { id: id + "1", role: "user", content: pre, created: t - 9000 },
        { id: id + "2", role: "assistant", content: "ok", created: t - 8000 },
        { id: id + "3", role: "user", content: "a", created: t - 7000 },
        { id: id + "4", role: "assistant", content: "b", created: t - 6000 },
        { id: id + "5", role: "user", content: "c", created: t - 5000 },
        { id: id + "6", role: "assistant", content: "d", created: t - 4000 },
        { id: id + "7", role: "user", content: "go", created: t - 3000 },
      ],
    };
  }
  async function send(text) {
    const form = doc.getElementById("composer");
    const input = doc.getElementById("input");
    const before = seen.length;
    input.value = text;
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 150));
      if (seen.slice(before).some((x) => /chat\/completions/.test(x.url)) && !doc.querySelector(".is-stream")) return true;
    }
    return false;
  }
  const lastAssistantMeta = () => {
    const n = doc.querySelectorAll(".msg.assistant .meta");
    return n.length ? n[n.length - 1].textContent.trim() : "";
  };

  /* 0. an ATTACHED FILE on the newest message. The last four messages stay
     verbatim, so a file's text never reaches the line codec that way: it is
     compressed as it is appended. Before this, a chat whose only bulk data was
     an attachment always read "No compression needed". */
  const csvFile = (() => {
    const rows = ["id,customer,region,amount,status"];
    for (let i = 1; i <= 200; i++) {
      rows.push(1000 + i + ",Customer " + String.fromCharCode(65 + (i % 26)) + "," + ["north", "south", "east", "west"][i % 4] + "," + (500 + i * 37.25).toFixed(2) + "," + ["paid", "open", "overdue"][i % 3]);
    }
    return rows.join("\n");
  })();
  const fileChat = {
    id: "cfile",
    title: "cfile",
    created: Date.now(),
    msgs: [
      { id: "f1", role: "user", content: "Here is the export.", created: Date.now() - 3000, files: [{ name: "invoices.csv", size: csvFile.length, text: csvFile }] },
    ],
  };
  app.S.chats.length = 0;
  app.S.chats.push(fileChat);
  app.S.activeChatId = "cfile";
  app.__test.renderAll && app.__test.renderAll();
  ok("a turn carrying an attached file is sent", await send("Summarise this file."));
  await new Promise((r) => setTimeout(r, 500));
  const fileMeta = lastAssistantMeta();
  ok("an attached file is compressed, not shipped verbatim", /Compressed \d+%/.test(fileMeta), JSON.stringify(fileMeta));
  const filePct = Number((fileMeta.match(/Compressed (\d+)%/) || [])[1] || 0);
  ok("the attached file's saving is real", filePct >= 5, filePct + "%");
  /* A CSV goes from ~2 900 to ~2 600 chars, so anything near 100% would mean
     the percentage is computed from a part instead of from the request. */
  ok("the figure describes the whole request, not one part", filePct < 60, filePct + "%");


  /* THE BUG THE USER HIT: one single turn, the bulk payload on the newest
     message. The recency rule used to skip the last four messages, so this
     -- the most common shape of all -- always reported "No compression
     needed" while a compressible table went out verbatim. */
  {
    /* Build the JSON with JSON.stringify, not by hand: a hand-built row is
       easy to get subtly wrong, and the codec is right to refuse malformed
       JSON, so a typo here looks exactly like a compression bug. */
    const rows = [];
    for (let i = 1; i <= 120; i++) rows.push(JSON.stringify({ id: i, region: i % 2 ? "north" : "south", amount: 1000 + i, status: i % 2 ? "paid" : "open" }));
    const pasted = "Summarise this export:\n" + rows.join("\n");
    app.S.chats.length = 0;
    app.S.chats.push({ id: "cone", title: "cone", created: Date.now(), msgs: [] });
    app.S.activeChatId = "cone";
    app.__test.renderAll && app.__test.renderAll();
    ok("a single-turn chat with a pasted table is sent", await send(pasted));
    await new Promise((r) => setTimeout(r, 500));
    const oneMeta = lastAssistantMeta();
    ok("a pasted table on the FIRST turn is compressed", /Compressed \d+%/.test(oneMeta), JSON.stringify(oneMeta));
  /* REAL TIME: the level is known before the answer streams, so it must be
     readable WHILE the answer is still arriving, not only once the turn ends. */
  {
    const liveMeta = () => {
      const n = doc.querySelectorAll(".msg.assistant .meta");
      return n.length ? n[n.length - 1].textContent.trim() : "";
    };
    app.S.chats.length = 0;
    app.S.chats.push({ id: "clive", title: "clive", created: Date.now(), msgs: [] });
    app.S.activeChatId = "clive";
    app.__test.renderAll && app.__test.renderAll();
    const before = seen.length;
    const form = doc.getElementById("composer");
    const input = doc.getElementById("input");
    input.value = pasted;
    input.dispatchEvent(new w.Event("input", { bubbles: true }));
    form.dispatchEvent(new w.Event("submit", { bubbles: true, cancelable: true }));
    let sawWhileStreaming = "";
    for (let i = 0; i < 80; i++) {
      await new Promise((r) => setTimeout(r, 20));
      const streaming = !!doc.querySelector(".is-stream");
      const m = liveMeta();
      if (streaming && /Compressed \d+%/.test(m)) {
        sawWhileStreaming = m;
        break;
      }
      if (!streaming && seen.length > before && /Compressed/.test(m)) break;
    }
    ok("the level shows while the answer is still streaming", !!sawWhileStreaming, JSON.stringify(sawWhileStreaming || liveMeta()));
  }
    const onePct = Number((oneMeta.match(/Compressed (\d+)%/) || [])[1] || 0);
    ok("that figure is substantial", onePct >= 20, onePct + "%");
  }

  app.S.chats.length = 0;
  app.S.chats.push(chatWith("Export:\n" + table, "c1"));
  app.S.activeChatId = "c1";
  app.__test.renderAll && app.__test.renderAll();
  ok("a turn with compressible history is sent", await send("Summarise those invoices."));
  await new Promise((r) => setTimeout(r, 500));
  let meta = lastAssistantMeta();
  ok("the assistant's row shows the compression level", /Compressed \d+%/.test(meta), JSON.stringify(meta));
  const pct = (meta.match(/Compressed (\d+)%/) || [])[1];
  ok("the level is a real percentage", pct && Number(pct) > 0, pct + "%");

  /* 2. a turn with nothing to compress must SAY so, not go silent */
  app.S.chats.push(chatWith("Just a short note about the meeting.", "c2"));
  app.S.activeChatId = "c2";
  app.__test.renderAll && app.__test.renderAll();
  ok("a turn with nothing to compress is sent", await send("What did we decide?"));
  await new Promise((r) => setTimeout(r, 500));
  meta = lastAssistantMeta();
  ok("a turn with nothing to compress says so", /No compression needed/.test(meta), JSON.stringify(meta));

  /* 3. the reload path */
  ok("the outcome is stored on the message", JSON.stringify(app.S.chats).includes('"pct"'));
  app.S.activeChatId = "c1";
  app.__test.renderAll && app.__test.renderAll();
  await new Promise((r) => setTimeout(r, 300));
  ok("the level is still visible after a reload", /Compressed \d+%/.test(lastAssistantMeta()), JSON.stringify(lastAssistantMeta()));

  /* 4. the switch turned off */
  app.S.settings.structural = false;
  app.S.chats.push(chatWith("Export:\n" + table, "c3"));
  app.S.activeChatId = "c3";
  app.__test.renderAll && app.__test.renderAll();
  ok("a turn with the switch off is sent", await send("Summarise again."));
  await new Promise((r) => setTimeout(r, 500));
  ok("the switch being off is stated, not silent", /Compression off/.test(lastAssistantMeta()), JSON.stringify(lastAssistantMeta()));

  ok("no page errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "));
  ok("no window errors", (w.__errs || []).length === 0, JSON.stringify((w.__errs || []).slice(0, 2)));

  child.kill();
  proxy.kill();
  mock.close();
  for (const r of results) console.log((r.pass ? "  ok   " : "  FAIL ") + r.n + (r.d ? "  (" + r.d + ")" : ""));
  const p = results.filter((r) => r.pass).length;
  const f = results.length - p;
  console.log(`\n${p} passed, ${f} failed of ${results.length}`);
  process.exit(f ? 1 : 0);
})().catch((e) => {
  console.error("CRASH: " + ((e && e.stack) || e));
  process.exit(1);
});
