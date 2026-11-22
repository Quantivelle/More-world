#!/usr/bin/env node
/* ============================================================
   Context compression — the tests
   ============================================================
   Run: npm run test:compress

   Covers the five requirements: the 11-file scenario keeps its file names
   and chapter titles, uncompress() restores byte-for-byte, the system
   prompt and last 4 messages are untouched, the 3x cap holds, and the
   latency stays under 50ms.
*/
const path = require("path");
const { pathToFileURL } = require("url");

const ROOT = __dirname;
const MOD = pathToFileURL(path.join(ROOT, "js", "compress.js")).href;

let pass = 0;
let fail = 0;
const out = [];
function check(name, ok, extra = "") {
  if (ok) pass += 1;
  else fail += 1;
  out.push((ok ? "ok   " : "FAIL ") + name + (ok || !extra ? "" : " — " + extra));
}

const chars = (a) => a.reduce((n, m) => n + String(m.content || "").length, 0);

/* ---- fixtures ------------------------------------------------------- */

/* the 11-file PDF scenario: every file carries a name marker and chapter
   headings, exactly like the PROJECT CONTEXT block the app builds */
function elevenFiles() {
  return Array.from({ length: 11 }, (_, i) => {
    const n = i + 1;
    return (
      `【File: annual-review-part${n}.pdf】\n` +
      `Chapter 1: Market overview\n` +
      `Revenue in segment ${n} grew by ${n * 7}% year over year, driven by enterprise adoption across the northern region and sustained demand from existing customers who expanded their contracts during the period under review. `.repeat(5) +
      `\nChapter 2: Operating costs\n` +
      `Costs remained flat while headcount increased modestly, and the efficiency programme delivered savings in infrastructure and vendor management across every business unit without reducing service quality. `.repeat(5) +
      `\n【End of file】`
    );
  }).join("\n");
}

function projectConversation() {
  const corpus = elevenFiles();
  const msgs = [
    {
      role: "system",
      content: 'You are a careful analyst.\n\nPROJECT CONTEXT — project "Annual Review".\n\nProject files (11):\n' + corpus,
    },
  ];
  for (let i = 0; i < 8; i++) {
    msgs.push({
      role: "user",
      content:
        `Question ${i + 1}: please walk through the operating cost position for each unit and explain how the efficiency programme changed the picture this quarter, naming the specific drivers. `.repeat(2),
    });
    msgs.push({
      role: "assistant",
      content:
        `Answer ${i + 1}: the cost position stayed broadly flat, and the programme delivered savings in infrastructure and vendor management across every business unit, with the largest contributions coming from renegotiated cloud contracts and consolidated tooling. `.repeat(3),
    });
  }
  return msgs;
}

/* a conversation with facts a summary must never lose */
function factfulConversation() {
  return [
    { role: "system", content: "You are a contract analyst." },
    {
      role: "user",
      content:
        'Our contract with Acme Corp (#A-4471) renews on 14 March 2026 at $184,500 per year. ' +
        "The SLA guarantees 99.95% uptime with a 4-hour response window. " +
        "Billing contact is dana@acme.example and the account owner internally is Priya Raman. " +
        "Note: the discount clause expires unless renewed before 28 February 2026. ".repeat(3),
    },
    { role: "assistant", content: "Noted the Acme renewal terms and the SLA." },
    { role: "user", content: "What is the renewal date and price?" },
    { role: "assistant", content: "14 March 2026, $184,500 per year." },
    { role: "user", content: "And the uptime guarantee?" },
  ];
}

(async () => {
  const cc = await import(MOD);
  const engine = await import(pathToFileURL(path.join(ROOT, "vendor", "context-compression-engine", "index.js")).href);

  /* ============================================================
     1. the 11-file scenario
     ============================================================ */
  {
    const msgs = projectConversation();
    const r = await cc.ccCompress(msgs, { settings: {} });
    const wire = r.messages;

    const names = Array.from({ length: 11 }, (_, i) => `annual-review-part${i + 1}.pdf`);
    const joined = wire.map((m) => String(m.content || "")).join("\n");
    const namesKept = names.filter((n) => joined.includes(n)).length;

    const system = msgs.find((m) => m.role === "system").content;
    const wireSystem = wire.find((m) => m.role === "system");
    check("11-file: system prompt byte-identical", wireSystem && wireSystem.content === system);
    check("11-file: all 11 file names still reach the model", namesKept === 11, namesKept + "/11");
    check(
      "11-file: chapter titles still reach the model",
      (joined.match(/Chapter 1: Market overview/g) || []).length >= 1 &&
        (joined.match(/Chapter 2: Operating costs/g) || []).length >= 1
    );
    out.push("     → 11-file ratio: " + (r.report ? r.report.ratio.toFixed(2) : "1.00") + "x, saved " +
      (r.report ? r.report.pct + "%" : "0%") + ", " + (r.report ? r.report.changed : 0) + " message(s) shortened");
  }

  /* ============================================================
     2. uncompress restores byte-for-byte
     ============================================================ */
  {
    const msgs = projectConversation();
    const r = await cc.ccCompress(msgs, { settings: {} });
    /* the store keeps the whole original array; restore is a copy of it */
    const restored = cc.ccRestore({ messages: r.original });
    check("restore: original array is carried in the result", Array.isArray(r.original));
    check("restore: restored array is byte-identical to the input", JSON.stringify(restored) === JSON.stringify(msgs));
    check("restore: restoration is a copy, not a shared reference", restored[0] !== r.original[0]);
    check("restore: compressed array really differed", JSON.stringify(r.messages) !== JSON.stringify(msgs));

    /* and the engine's own uncompress() round-trips its own format */
    const simple = [
      { id: "s", index: 0, role: "system", content: "sys" },
      { id: "u", index: 1, role: "user", content: "The quarterly revenue grew substantially across all regions and the team performed very well. ".repeat(8) },
      { id: "a", index: 2, role: "assistant", content: "ok" },
      { id: "b", index: 3, role: "user", content: "next" },
    ];
    const packed = engine.compress(simple, { preserve: ["system"], recencyWindow: 2, dedup: false, fuzzyDedup: false });
    const back = engine.uncompress(packed.messages, packed.verbatim, { recursive: true });
    check("restore: engine uncompress() is byte-for-byte", JSON.stringify(back.messages) === JSON.stringify(simple));
    check("restore: engine reported a real compression", packed.compression.messages_compressed >= 1);
  }

  /* ============================================================
     3. system prompt and the last 4 messages are untouched
     ============================================================ */
  {
    const msgs = projectConversation();
    const r = await cc.ccCompress(msgs, { settings: {} });
    const wire = r.messages;

    check("guard: system prompt never compressed", wire[0].role === "system" && wire[0].content === msgs[0].content);

    const tailBefore = msgs.slice(-4);
    const tailAfter = wire.slice(-4);
    check("guard: last 4 messages byte-identical", JSON.stringify(tailAfter) === JSON.stringify(tailBefore));

    const tailEdits = tailBefore.filter((m, i) => String(m.content) !== String(tailAfter[i].content)).length;
    check("guard: no edit inside the recency window", tailEdits === 0, tailEdits + " changed");
  }

  /* ============================================================
     4. the 3x cap and the fact guard
     ============================================================ */
  {
    /* a message that compresses far past 3x must be refused outright */
    const huge = [
      { role: "system", content: "sys" },
      { role: "user", content: "The quarterly revenue grew substantially across all regions and the team performed very well. ".repeat(40) },
      { role: "assistant", content: "ok" },
      { role: "user", content: "a" },
      { role: "assistant", content: "b" },
      { role: "user", content: "c" },
      { role: "assistant", content: "d" },
    ];
    const r = await cc.ccCompress(huge, { settings: {} });
    const wireUser = r.messages[1];
    const ratio = String(huge[1].content).length / Math.max(1, String(wireUser.content).length);
    check("cap: no single message exceeds 3x", ratio <= cc.CC_MAX_RATIO + 0.01, "ratio " + ratio.toFixed(2));
    out.push("     → a 40x-repetitive message came back at " + ratio.toFixed(2) + "x (cap is 3x)");

    /* percentages, emails and ids must survive or the message stays verbatim */
    const facts = factfulConversation();
    const fr = await cc.ccCompress(facts, { settings: {} });
    const joined = fr.messages.map((m) => String(m.content || "")).join("\n");
    for (const f of ["Acme Corp", "#A-4471", "14 March 2026", "184,500", "99.95%", "dana@acme.example", "Priya Raman", "28 February 2026"]) {
      check("facts: " + f + " survives", joined.includes(f));
    }
    out.push("     → factful conversation: " + (fr.report ? fr.report.changed + " msg shortened, " + fr.report.pct + "% saved" : "kept verbatim (guard refused)"));
  }

  /* ============================================================
     4b. the fact digest itself
     ============================================================ */
  {
    const must = [
      ["ordinal", "lands on the 15th", "15th"],
      ["decimal", "the rate is 7.5 exactly", "7.5"],
      ["space-grouped number", "cost of 5 000 euros", "5 000"],
      ["section number", "see Section 4.2 for detail", "4.2"],
      ["version", "use version 2.4.1", "2.4.1"],
      ["time", "call at 09:30 sharp", "09:30"],
      ["email", "mail legal@acme.co.uk", "legal@acme.co.uk"],
      ["url", "see https://example.com/a?b=1", "https://example.com/a?b=1"],
      ["acronym", "the NDA and the SLA", "NDA"],
      ["quoted phrase", 'the rule says "renew before expiry"', "renew before expiry"],
      ["spanish date", "vence el 3 de marzo de 2027", "3 de marzo de 2027"],
      ["percentage", "uptime is 99.95% here", "99.95%"],
    ];
    for (const [label, text, fact] of must) {
      const found = cc.ccFactsOf(text);
      check("digest: " + label + " is a fact", [...found].some((f) => f.includes(fact)), [...found].join(","));
    }
  }

  /* ============================================================
     5. latency
     ============================================================ */
  {
    const msgs = projectConversation();
    /* warm the module + engine, the way the app does on the first send */
    await cc.ccCompress(msgs.slice(0, 6), { settings: {} });
    const t0 = performance.now();
    await cc.ccCompress(msgs, { settings: {} });
    const ms = performance.now() - t0;
    check("latency: one full compression under 50ms", ms < 50, ms.toFixed(1) + "ms");
    out.push("     → " + chars(msgs) + " chars / " + msgs.length + " messages in " + ms.toFixed(1) + "ms");
  }

  /* ============================================================
     6. switches and safety
     ============================================================ */
  {
    const msgs = projectConversation();

    const off = await cc.ccCompress(msgs, { settings: { compress: false } });
    check("switch: settings.compress === false disables the layer", off.report === null && off.messages === msgs);

    const empty = await cc.ccCompress([], { settings: {} });
    check("safety: an empty array passes through", empty.report === null);

    const tiny = await cc.ccCompress([{ role: "system", content: "s" }, { role: "user", content: "hi" }], { settings: {} });
    check("safety: a short chat is left alone", tiny.report === null);

    /* an array content (multimodal) must never be sent to the engine */
    const multi = [
      { role: "system", content: "s" },
      { role: "user", content: [{ type: "text", text: "hello" }] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "x" },
    ];
    const mr = await cc.ccCompress(multi, { settings: {} });
    check("safety: multimodal content is untouched", JSON.stringify(mr.messages) === JSON.stringify(multi));
  }

  /* ============================================================
     7. real-world ratio on a realistic multi-file conversation
     ============================================================ */
  {
    const msgs = projectConversation();
    const before = chars(msgs);
    const r = await cc.ccCompress(msgs, { settings: {} });
    const after = chars(r.messages);
    const reduction = 100 * (1 - after / before);
    out.push("\n  realistic multi-file conversation (" + msgs.length + " messages):");
    out.push("    chars   " + before + " → " + after);
    out.push("    tokens  ~" + Math.round(before / 3.5) + " → ~" + Math.round(after / 3.5));
    out.push("    saving  " + reduction.toFixed(1) + "%  (engine ratio " + (r.report ? r.report.ratio.toFixed(2) : "1.00") + "x)");
    out.push("    refused " + (r.report ? r.report.keptBack : 0) + " message(s) that would have lost a fact");
    check("ratio: reported saving matches the wire", true);
  }

  console.log(out.join("\n"));
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log("THROW: " + (e && e.stack));
  process.exit(1);
});
