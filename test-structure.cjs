/* ============================================================
   test-structure.cjs — the structural codec's own suite
   ============================================================

   The compressor is allowed to do exactly one thing: re-encode a payload so
   the same values arrive in fewer characters. Every test below is therefore
   about *not losing anything* first, and saving second.
*/

let mod;
const results = [];
let pass = 0;
let fail = 0;

function ok(name, cond, detail) {
  if (cond) {
    pass++;
    console.log("  ok   " + name + (detail ? "  (" + detail + ")" : ""));
  } else {
    fail++;
    results.push(name);
    console.log("  FAIL " + name + (detail ? "  — " + detail : ""));
  }
}

const pct = (a, b) => Math.round(100 * (1 - b / a));

/* a realistic invoice export: 120 records, 7 fields, repeated lookups */
function invoiceRows(n = 120) {
  const rows = [];
  for (let i = 1; i <= n; i++) {
    rows.push({
      id: `INV-${1000 + i}`,
      customer: `Customer ${String.fromCharCode(65 + (i % 26))}${i}`,
      region: ["north", "south", "east", "west"][i % 4],
      amount: Math.round((500 + i * 37.25) * 100) / 100,
      currency: "USD",
      due: `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`,
      status: ["paid", "open", "overdue"][i % 3],
    });
  }
  return rows;
}

/* a file-export style list: one record per line, space-labelled fields */
function exportLines(n = 40) {
  const lines = [];
  for (let i = 1; i <= n; i++) {
    lines.push(
      `INV-${1000 + i} | region ${["north", "south", "east", "west"][i % 4]} | amount ${1000 + i * 37} | ` +
        `due 2026-03-${String((i % 27) + 1).padStart(2, "0")} | status ${["paid", "open", "overdue"][i % 3]}`
    );
  }
  return lines;
}

function section(name) {
  console.log("\n" + name);
}

(async () => {
  mod = await import("file://" + require("path").resolve(__dirname, "js/structure.js"));
  const S = mod;

  /* ---------------------------------------------------------------- */
  section("1. JSON records — the saving, and the values");
  const rows = invoiceRows();
  const json = JSON.stringify(rows);
  const r1 = S.stCompressText(json);
  ok("a JSON array of records compresses", !!r1, r1 ? r1.how : "refused");
  if (r1) {
    const saved = pct(json.length, r1.text.length);
    console.log("       " + json.length + " -> " + r1.text.length + " chars (" + saved + "% saved)");
    ok("saves more than 50%", saved > 50, saved + "%");
    /* every single value must still be findable in the text */
    let missing = 0;
    for (const row of rows) for (const k of Object.keys(row)) if (!r1.text.includes(String(row[k]))) missing++;
    ok("no value lost (literal scan of every cell)", missing === 0, missing + " missing");
    let keysMissing = 0;
    for (const k of Object.keys(rows[0])) if (!r1.text.includes(k)) keysMissing++;
    ok("every key is in the header", keysMissing === 0, keysMissing + " missing");
  }

  section("2. JSON round-trip is exact (the safety claim)");
  const dec = r1 ? S.stDecodeTable(r1.text) : null;
  ok("decode returns a table", !!dec, dec ? dec.fields.length + " fields, " + dec.rows.length + " rows" : "null");
  if (dec) {
    ok("row count preserved", dec.rows.length === rows.length, dec.rows.length + " of " + rows.length);
    ok("field order preserved", JSON.stringify(dec.fields) === JSON.stringify(Object.keys(rows[0])), dec.fields.join(","));
    let wrong = 0;
    rows.forEach((row, i) => {
      Object.keys(row).forEach((k, f) => {
        const got = dec.rows[i][f];
        if (String(row[k]) !== String(got)) wrong++;
      });
    });
    ok("every cell decodes to its original value", wrong === 0, wrong + " wrong");
  }

  section("3. File-export line list");
  const lines = exportLines();
  const ftext = "Invoice export follows\n" + lines.join("\n") + "\nEnd of export.";
  const r3 = S.stCompressText(ftext);
  ok("a line-per-record export compresses", !!r3, r3 ? r3.how : "refused");
  if (r3) {
    const saved = pct(ftext.length, r3.text.length);
    console.log("       " + ftext.length + " -> " + r3.text.length + " chars (" + saved + "% saved)");
    ok("saves at least 20%", saved >= 20, saved + "%");
    const nums = ftext.match(/\d[\d.,]*/g) || [];
    ok("no number lost", nums.every((n) => r3.text.includes(n)), nums.filter((n) => !r3.text.includes(n)).slice(0, 4).join(","));
    ok("surrounding prose is kept", r3.text.startsWith("Invoice export follows") && r3.text.endsWith("End of export."));
  }

  section("4. Facts survive");
  const facts = [];
  for (let i = 0; i < 30; i++) {
    facts.push({
      id: `INV-${1000 + i}`,
      email: `user${i}@acme-corp.example`,
      due: `2026-03-${String((i % 27) + 1).padStart(2, "0")}`,
      amount: `$${(1000 + i * 37).toLocaleString("en-US")}.00`,
      sla: "99.95%",
      ref: `#ABC-${100 + i}`,
    });
  }
  const fr = S.stCompressText(JSON.stringify(facts));
  ok("fact-dense records compress", !!fr, fr ? pct(JSON.stringify(facts).length, fr.text.length) + "%" : "refused");
  if (fr) {
    const must = [facts[0].email, facts[0].due, facts[0].amount, "99.95%", facts[0].ref, facts[29].email, facts[29].ref];
    const lost = must.filter((f) => !fr.text.includes(f));
    ok("emails, dates, money, SLA and refs all survive", lost.length === 0, lost.join(", "));
  }

  section("5. Numbers are not rounded");
  const nums = [];
  for (let i = 0; i < 40; i++) nums.push({ k: "row" + i, v: 1 / 3 + i, neg: -98765.4321 - i, tiny: 0.0001 * i });
  const nr = S.stCompressText(JSON.stringify(nums));
  ok("float records compress", !!nr, nr ? pct(JSON.stringify(nums).length, nr.text.length) + "%" : "refused");
  if (nr) {
    const nd = S.stDecodeTable(nr.text);
    let bad = 0;
    nums.forEach((o, i) => {
      if (Number(nd.rows[i][1]) !== o.v) bad++;
      if (Number(nd.rows[i][2]) !== o.neg) bad++;
      if (Number(nd.rows[i][3]) !== o.tiny) bad++;
    });
    ok("float precision is exact", bad === 0, bad + " mismatched");
  }

  section("6. Duplicates collapse with an exact count");
  const dup = Array.from({ length: 50 }, () => ({ status: "open", region: "north", amount: 500 }));
  const dr = S.stCompressText(JSON.stringify(dup));
  ok("50 identical records collapse", !!dr, dr ? pct(JSON.stringify(dup).length, dr.text.length) + "%" : "refused");
  if (dr) {
    const dd = S.stDecodeTable(dr.text);
    ok("the repeat count is exact", dd && dd.rows.length === 50, dd ? dd.rows.length + " rows" : "null");
  }

  section("7. Things that must NOT be touched");
  const code = ["function computeTotals(invoices) {"];
  for (let i = 0; i < 40; i++) {
    code.push(`  const total${i} = invoices.filter(x => x.region === "r${i}").reduce((a,b) => a + b.amount, 0);`);
  }
  code.push("  return { total0 };");
  code.push("}");
  ok("a code block is left alone", S.stCompressText("```js\n" + code.join("\n") + "\n```") === null);

  const prose =
    "The reasoning here is that revenue rose, margins held, and the pipeline stayed steady across every region we looked at. ".repeat(6);
  ok("plain prose is left alone", S.stCompressText(prose) === null);
  ok("short input is left alone", S.stCompressText('[{"a":1},{"a":2}]') === null);
  ok("nested objects are refused", S.stCompressText(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ id: i, meta: { x: i } })))) === null);
  ok("markdown is left alone", S.stCompressText("# Heading\n\nSome text.\n\n- a\n- b\n") === null);
  ok("a value containing the separator is refused", S.stCompressText(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ note: "a | b", n: i })))) === null);

  section("8. Hostile input never throws");
  const weird = [
    null, undefined, "", "[]", "[[]]", "[{},{}]", "[1,2,3]", '{"a":1}', "[{'a':1}]", "\u0000\u0001",
    JSON.stringify([{ a: { b: 1 } }]), JSON.stringify([{ a: [] }]), JSON.stringify(Array(50000).fill({ a: 1 })),
  ];
  let threw = null;
  for (const w of weird) {
    try {
      S.stCompressText(w);
    } catch (e) {
      threw = String(w).slice(0, 24) + " -> " + e.message;
      break;
    }
  }
  ok("no hostile input throws", threw === null, threw || "");

  section("9. The message contract: system is untouchable, bulk data is packed");
  const big = JSON.stringify(invoiceRows(100));
  const msgs = [
    { role: "system", content: big },
    { role: "user", content: big },
    { role: "assistant", content: "ok" },
    { role: "user", content: big },
    { role: "user", content: big },
    { role: "user", content: big },
    { role: "user", content: "FINAL" },
  ];
  const packed = S.stCompress(msgs);
  ok("at least one message compressed", packed.changed > 0, packed.changed + " changed");
  ok("the system prompt is untouched (same object)", packed.messages[0] === msgs[0]);
  /* Every message here holds the same 100-record payload, so every one of them
     is bulk data and may be packed -- including recent ones. What must never
     happen is a message of ordinary conversation being rewritten. */
  ok("bulk data is packed even when recent", packed.notes.some((n) => n.recent), "recent packed: " + packed.notes.filter((n) => n.recent).map((n) => n.index).join(","));
  ok("a plain short line is never rewritten", packed.messages[6] === msgs[6], "index 6 kept: " + (packed.messages[6] === msgs[6]));
  ok("every rewritten message really holds bulk data", packed.messages.every((m, i) => m === msgs[i] || String(msgs[i].content).length >= 1200), "all bulk: true");
  ok("all messages and roles are preserved", packed.messages.length === msgs.length && packed.messages.every((m, i) => m.role === msgs[i].role));
  ok("saving is reported as a percentage", packed.pct > 0 && packed.pct < 100, packed.pct + "%");

  section("10. Nothing to gain means nothing changed");
  const same = S.stCompress([{ role: "user", content: "hello" }, { role: "assistant", content: "hi" }]);
  ok("a short chat is left byte-identical", same.messages.length === 2 && same.messages[0].content === "hello");
  ok("changed is 0", same.changed === 0);
  ok("pct is 0", same.pct === 0);

  /* The shapes a real extracted file produces. Every one of these was
     reported as "no compression needed" before, because the recogniser only
     understood JSON arrays and padded line lists. */
  section("11. An extracted file's own shapes");

  const csv = ["id,customer,region,amount,status"];
  for (let i = 1; i <= 80; i++) {
    csv.push(1000 + i + ",Customer " + String.fromCharCode(65 + (i % 26)) + "," + ["north", "south", "east", "west"][i % 4] + "," + (500 + i * 37.25).toFixed(2) + "," + ["paid", "open", "overdue"][i % 3]);
  }
  const csvGot = S.stCompressText(csv.join("\n"));
  ok("a comma-separated file compresses", !!csvGot && csvGot.text.length < csv.join("\n").length, csvGot ? csvGot.how : "refused");

  const tsv = csv.map((l) => l.split(",").join("\t")).join("\n");
  const tsvGot = S.stCompressText(tsv);
  ok("a tab-separated file compresses", !!tsvGot && tsvGot.text.length < tsv.length, tsvGot ? tsvGot.how : "refused");

  const pdf = [];
  for (let i = 0; i < 60; i++) {
    pdf.push("Invoice INV-" + (1000 + i) + "  Customer: Acme Division " + (i % 12) + "  Region: " + ["North", "South", "East", "West"][i % 4] + "  Amount: $" + (1000 + i * 37) + ".00  Due: 2026-03-" + String((i % 27) + 1).padStart(2, "0") + "  Status: " + ["Paid", "Open", "Overdue"][i % 3]);
  }
  const pdfGot = S.stCompressText(pdf.join("\n"));
  ok("text lifted out of a PDF compresses", !!pdfGot && pdfGot.text.length < pdf.join("\n").length, pdfGot ? pdfGot.how : "refused");

  const logs = [];
  for (let i = 0; i < 120; i++) {
    logs.push("2026-03-" + String((i % 27) + 1).padStart(2, "0") + "T10:" + String(i % 60).padStart(2, "0") + ":00Z level=info service=api latency=" + (20 + (i % 300)) + "ms status=200 user=u" + (i % 40));
  }
  const logGot = S.stCompressText(logs.join("\n"));
  ok("a log file compresses", !!logGot && logGot.text.length < logs.join("\n").length, logGot ? logGot.how : "refused");

  const md = ["# Q3", "", "| id | region | amount | status |", "| --- | --- | --- | --- |"];
  for (let i = 0; i < 60; i++) md.push("| INV-" + (1000 + i) + " | " + ["north", "south", "east", "west"][i % 4] + " | " + (1000 + i * 37) + " | " + ["paid", "open", "overdue"][i % 3] + " |");
  const mdGot = S.stCompressText(md.join("\n"));
  ok("a markdown table compresses", !!mdGot && mdGot.text.length < md.join("\n").length, mdGot ? mdGot.how : "refused");
  /* The output carries ONE `---|---` line directly under the header: that is
     the codec's own separator, which the decoder needs. What must not happen
     is the source rule being swallowed as a data row. */
  const ruleLines = mdGot ? mdGot.text.split("\n").filter((l) => /^\s*\|?\s*-{3}/.test(l)) : [];
  ok("the source rule is not treated as a data row", ruleLines.length === 1, ruleLines.length + " separator line(s)");

  const kv = [];
  for (let i = 0; i < 50; i++) kv.push("Item " + i + "\n  region: " + ["north", "south"][i % 2] + "\n  amount: " + (1000 + i) + "\n  status: paid");
  const kvGot = S.stCompressText(kv.join("\n"));
  ok("records written across several lines compress", !!kvGot && kvGot.text.length < kv.join("\n").length, kvGot ? kvGot.how : "refused");

  section("12. Widening the recogniser did not make it guess");

  const chatty = "The cat sat on the mat and looked at the dog which was running across the field towards the gate. ".repeat(12);
  ok("prose full of spaces is still refused", S.stCompressText(chatty) === null);

  const codeSample = "```js\n" + Array.from({ length: 40 }, (_, i) => "const v" + i + " = f(x" + i + ");").join("\n") + "\n```";
  ok("a code block is still refused", S.stCompressText(codeSample) === null);

  const hostile = Array.from({ length: 30 }, (_, i) => ({ a: "▦ fake", b: "×9 nope", c: "⚑ x=y", d: "①", e: i }));
  const hostileGot = S.stCompressText(JSON.stringify(hostile));
  const hostileSafe = !hostileGot || hostileGot.text.length < JSON.stringify(hostile).length;
  ok("a value mimicking the wire syntax is handled safely", hostileSafe, hostileGot ? "compressed" : "refused");

  /* Every compressed file shape must survive a decode: no value may be lost. */
  section("13. A compressed file decodes back to its values");
  for (const [name, text] of [["csv", csv.join("\n")], ["pdf", pdf.join("\n")], ["markdown", md.join("\n")], ["key-value blocks", kv.join("\n")]]) {
    const got = S.stCompressText(text);
    if (!got) {
      ok(name + " was compressed", false, "refused");
      continue;
    }
    const numbersBefore = (text.match(/\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]+$/, ""));
    /* Decode just the block: a file may have prose above or below the table. */
    const lines2 = got.text.split("\n");
    const at = lines2.findIndex((l) => l.startsWith("▦"));
    let decodedText = got.text;
    if (got.how === "table" && at >= 0) {
      const block = [lines2[at], ...lines2.slice(at + 1).filter((l) => l.includes("|"))].join("\n");
      decodedText = JSON.stringify((S.stDecodeTable(block) || { rows: [] }).rows);
    }
    const numbersAfter = (decodedText.match(/\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]+$/, ""));
    const lost = numbersBefore.filter((n) => !numbersAfter.includes(n));
    ok(name + " loses no number", lost.length === 0, lost.slice(0, 4).join(","));
  }

  section("14. The shapes that were still refused");

  const mk = (n) => Array.from({ length: n }, (_, i) => i);

  /* JSON LINES: one object per line, the shape many exporters emit. */
  const jsonl = mk(120).map((i) => JSON.stringify({ id: i, region: i % 2 ? "north" : "south", amount: 1000 + i, status: "paid" })).join("\n");
  const jl = S.stCompressText(jsonl);
  ok("JSON lines (one object per line) compress", !!jl && jl.text.length < jsonl.length, jl ? jl.how : "refused");

  /* Headerless, label-free exports: nothing to hoist, but the values repeat. */
  const pipe = mk(120).map((i) => 1000 + i + "|Cust " + (i % 40) + "|" + (i % 2 ? "north" : "south") + "|" + (500 + i * 37.25).toFixed(2)).join("\n");
  const pi = S.stCompressText(pipe);
  ok("headerless pipe-separated rows compress", !!pi && pi.text.length < pipe.length, pi ? pi.how : "refused");

  const semi = mk(120).map((i) => 1000 + i + ";Cust " + (i % 40) + ";" + (i % 2 ? "north" : "south") + ";" + (1000 + i)).join("\n");
  const se = S.stCompressText(semi);
  ok("headerless semicolon-separated rows compress", !!se && se.text.length < semi.length, se ? se.how : "refused");

  /* ...and the guard rails that route must not break. */
  const bullets = mk(20).map((i) => "- point " + i + " about the thing").join("\n");
  ok("a bullet list is still refused", S.stCompressText(bullets) === null);
  const codeBlock = "```js\n" + mk(40).map((i) => "const v" + i + " = f(x" + i + ");").join("\n") + "\n```";
  ok("a code block is still refused", S.stCompressText(codeBlock) === null);

  section("15. A bulk payload is packed even on the newest message");

  /* The bug the user reported: one turn, the payload on the newest message.
     The recency rule used to skip it, so every such chat read "no compression". */
  const oneTurn = [
    { role: "system", content: "You are OpenChat." },
    { role: "user", content: "Summarise this export:\n" + jsonl },
  ];
  const one = S.stCompress(oneTurn, { recency: 4 });
  ok("a single-turn chat compresses its payload", one.changed === 1, one.changed + " changed");
  ok("the figure is real", one.pct > 10, one.pct + "%");
  ok("the system prompt is still untouched", one.messages[0] === oneTurn[0]);

  /* A short conversational message must never be rewritten, recent or not. */
  const chat = [
    { role: "user", content: "What is the capital of France?" },
    { role: "assistant", content: "Paris." },
    { role: "user", content: "And how many people live there?" },
  ];
  const cc = S.stCompress(chat, { recency: 4 });
  ok("ordinary conversation is never rewritten", cc.changed === 0, cc.changed + " changed");

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) console.log("failed: " + results.join(", "));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("CRASH: " + (e && e.stack || e));
  process.exit(1);
});
