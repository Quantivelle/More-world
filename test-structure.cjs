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

  section("9. The message contract: system and recency are untouchable");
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
  ok("the last 4 messages are untouched", packed.messages.slice(-4).every((m, i) => m === msgs.slice(-4)[i]));
  ok("only the compressible message changed", packed.messages[1] !== msgs[1] && packed.messages[3] === msgs[3], "changed: " + packed.notes.map((n) => n.index).join(","));
  ok("all messages and roles are preserved", packed.messages.length === msgs.length && packed.messages.every((m, i) => m.role === msgs[i].role));
  ok("saving is reported as a percentage", packed.pct > 0 && packed.pct < 100, packed.pct + "%");

  section("10. Nothing to gain means nothing changed");
  const same = S.stCompress([{ role: "user", content: "hello" }, { role: "assistant", content: "hi" }]);
  ok("a short chat is left byte-identical", same.messages.length === 2 && same.messages[0].content === "hello");
  ok("changed is 0", same.changed === 0);
  ok("pct is 0", same.pct === 0);

  console.log("\n" + pass + " passed, " + fail + " failed");
  if (fail) console.log("failed: " + results.join(", "));
  process.exit(fail ? 1 : 0);
})().catch((e) => {
  console.error("CRASH: " + (e && e.stack || e));
  process.exit(1);
});
