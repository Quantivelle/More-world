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

/* prose-heavy chat: the case the compressor is meant to help with */
function proseConversation() {
  const msgs = [{ role: "system", content: "You are a careful analyst." }];
  for (let i = 0; i < 8; i++) {
    msgs.push({
      role: "user",
      content:
        `Question ${i + 1}: please walk through the operating cost position for each business unit and explain how the efficiency programme changed the picture this quarter. ` +
        "The board wants a clear view of where the savings came from and what remains exposed. " +
        "Costs stayed broadly flat across every unit. Savings came from cloud contracts. Tooling was consolidated.",
    });
    msgs.push({
      role: "assistant",
      content:
        `Answer ${i + 1}: the cost position stayed broadly flat across every unit. ` +
        "The programme delivered savings in infrastructure and vendor management. " +
        "The largest contributions came from renegotiated cloud contracts. Consolidated tooling removed duplicate spend. " +
        "Service quality did not decline in any region.",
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

  /* ============================================================
     1. the 11-file scenario
     ============================================================ */
  {
    const msgs = projectConversation();
    const r = cc.ccCompress(msgs, { settings: {} });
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
    /* this conversation is prose-heavy, so it must compress */
    const msgs = proseConversation();
    const r = cc.ccCompress(msgs, { settings: {} });
    check("restore: the conversation did compress", !!r.report, "no compression at all");
    /* the store keeps the whole original array; restore is a copy of it */
    const stored = r.original || msgs;
    const restored = cc.ccRestore({ messages: stored });
    check("restore: original array is carried in the result", Array.isArray(r.original));
    check("restore: restored array is byte-identical to the input", JSON.stringify(restored) === JSON.stringify(msgs));
    check("restore: restoration is a copy, not a shared reference", restored[0] !== stored[0]);
    check("restore: compressed array really differed", JSON.stringify(r.messages) !== JSON.stringify(msgs));

    /* extraction is a subset of the original, so nothing can be invented */
    const one = [{ role: "system", content: "sys" }, { role: "user", content: "Alpha beta gamma delta epsilon zeta. ".repeat(20) }, { role: "assistant", content: "ok" }, { role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }, { role: "assistant", content: "d" }];
    const packed1 = cc.ccCompress(one, { settings: {} });
    check("extractive: reports a real compression", packed1.report && packed1.report.changed >= 1);
    check("extractive: output is a subset (no invented words)", (() => {
      if (!packed1.report) return true;
      const src = new Set(String(one[1].content).toLowerCase().split(/[^a-z]+/));
      const outWords = String(packed1.messages[1].content).toLowerCase().split(/[^a-z]+/).filter(Boolean);
      return outWords.every((w) => src.has(w));
    })());
    check("extractive: a dropped sentence is marked", (() => {
      if (!packed1.report) return true;
      return /\[…\]/.test(String(packed1.messages[1].content)) || packed1.messages[1].content.trim() === String(one[1].content).trim();
    })());
  }

  /* ============================================================
     3. system prompt and the last 4 messages are untouched
     ============================================================ */
  {
    const msgs = projectConversation();
    const r = cc.ccCompress(msgs, { settings: {} });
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
    const r = cc.ccCompress(huge, { settings: {} });
    const wireUser = r.messages[1];
    const ratio = String(huge[1].content).length / Math.max(1, String(wireUser.content).length);
    check("cap: no single message exceeds 3x", ratio <= cc.CC_MAX_RATIO + 0.01, "ratio " + ratio.toFixed(2));
    out.push("     → a 40x-repetitive message came back at " + ratio.toFixed(2) + "x (cap is 3x)");

    /* percentages, emails and ids must survive or the message stays verbatim */
    const facts = factfulConversation();
    const fr = cc.ccCompress(facts, { settings: {} });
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
     4c. the splitter must never lose or corrupt a character
     ============================================================ */
  {
    const texts = [
      "Mr. Smith paid $184,500 on 14 March 2026. The SLA is 99.95% uptime. Does it renew on the 15th? Yes.",
      "Email dana@acme.example or visit https://example.com/a.b.c?d=1&e=2. Then reply.",
      "Version 2.4.1 shipped. Section 4.2 changed. See Fig. 3 for detail.",
      "El plazo vence el 3 de marzo de 2027. Le coût est de 5 000 euros.",
      "No punctuation here at all just words running on and on for a while",
    ];
    for (const x of texts) {
      const rejoin = cc.ccSentences(x).join(" ").replace(/\s+/g, " ").trim();
      check("split: preserves content — " + JSON.stringify(x.slice(0, 22)), rejoin === x.replace(/\s+/g, " ").trim(), rejoin);
    }

    /* the shortened text may only ever be a subset of the original */
    const corpus =
      "The programme delivered savings in infrastructure and vendor management across every business unit. " +
      "The largest contributions came from renegotiated cloud contracts. Consolidated tooling removed duplicate spend. " +
      "Service quality did not decline. Costs stayed flat on $184,500 and 99.95% uptime.";
    const out = cc.ccShortenText(corpus, new Set(["savings"]));
    const srcWords = new Set(corpus.toLowerCase().split(/[^a-z0-9%$.]+/).filter(Boolean));
    const outWords = out.toLowerCase().split(/[^a-z0-9%$.]+/).filter(Boolean);
    check("extractive: no invented words", outWords.every((w) => srcWords.has(w)), out);
    check("extractive: no hard fact lost", cc.ccLostHardFacts(corpus, out).length === 0, cc.ccLostHardFacts(corpus, out).join(","));

    /* pathological inputs must not throw */
    for (const p of ["", " ", "\n\n\n", "a".repeat(50000), ".".repeat(1000), "😀 ".repeat(500)]) {
      let ok = true;
      try { cc.ccShortenText(p, new Set()); } catch { ok = false; }
      check("robust: no throw on " + JSON.stringify(p.slice(0, 8)), ok);
    }
  }

  /* ============================================================
     5. latency
     ============================================================ */
  {
    const msgs = projectConversation();
    /* warm the module, the way the app does on the first send */
    cc.ccCompress(msgs.slice(0, 6), { settings: {} });
    const t0 = performance.now();
    cc.ccCompress(msgs, { settings: {} });
    const ms = performance.now() - t0;
    check("latency: one full compression under 50ms", ms < 50, ms.toFixed(1) + "ms");
    out.push("     → " + chars(msgs) + " chars / " + msgs.length + " messages in " + ms.toFixed(1) + "ms");
  }

  /* ============================================================
     6. switches and safety
     ============================================================ */
  {
    const msgs = projectConversation();

    const off = cc.ccCompress(msgs, { settings: { compress: false } });
    check("switch: settings.compress === false disables the layer", off.report === null && off.messages === msgs);

    const empty = cc.ccCompress([], { settings: {} });
    check("safety: an empty array passes through", empty.report === null);

    const tiny = cc.ccCompress([{ role: "system", content: "s" }, { role: "user", content: "hi" }], { settings: {} });
    check("safety: a short chat is left alone", tiny.report === null);

    /* an array content (multimodal) must never be sent to the engine */
    const multi = [
      { role: "system", content: "s" },
      { role: "user", content: [{ type: "text", text: "hello" }] },
      { role: "assistant", content: "ok" },
      { role: "user", content: "x" },
    ];
    const mr = cc.ccCompress(multi, { settings: {} });
    check("safety: multimodal content is untouched", JSON.stringify(mr.messages) === JSON.stringify(multi));
  }

  /* ============================================================
     7. the two real-world scenarios, reported side by side
     ============================================================ */
  function measure(label, msgs) {
    const before = chars(msgs);
    const r = cc.ccCompress(msgs, { settings: {} });
    const after = chars(r.messages);
    const reduction = 100 * (1 - after / before);
    out.push("\n  " + label + " (" + msgs.length + " messages):");
    out.push("    chars   " + before + " → " + after);
    out.push("    tokens  ~" + Math.round(before / 3.5) + " → ~" + Math.round(after / 3.5));
    out.push("    saving  " + reduction.toFixed(1) + "%  (ratio " + (r.report ? r.report.ratio.toFixed(2) : "1.00") + "x)");
    out.push("    changed " + (r.report ? r.report.changed : 0) + " message(s), refused " + (r.report ? r.report.keptBack : 0));
    return { reduction, report: r.report };
  }
  const prose = measure("prose-heavy project chat", proseConversation());
  const factual = measure("fact-dense project chat", projectConversation());

  check("ratio: prose history does compress", prose.reduction > 10, prose.reduction.toFixed(1) + "%");
  check("ratio: fact-dense history stays safe (little or no change)", factual.reduction < 10, factual.reduction.toFixed(1) + "%");

  console.log(out.join("\n"));
  console.log("\n" + pass + " passed, " + fail + " failed");
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.log("THROW: " + (e && e.stack));
  process.exit(1);
});
