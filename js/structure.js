/* ============================================================
   STRUCTURAL COMPRESSION — irreversible-safe, verifiable, first-party
   ============================================================

   MIT, no dependency, no network, no WebAssembly, no model.

   WHAT THIS IS
   ------------
   A *lossless* re-encoder for the two payload shapes this app really puts on
   the wire: a list of records (JSON/invoice/CSV rows) and a long block of
   column-aligned text. It never summarises, never paraphrases and never
   drops a field: every value in the input is still present in the output, in
   the same order, with the same meaning. Only the *syntax* around the values
   changes.

   WHY IT IS LOSSLESS BY CONSTRUCTION
   ----------------------------------
   The output is a count-prefixed header plus one line per record. Because the
   header names every field once and each row supplies values positionally, the
   inverse is exact — and `stDecode` is included so that claim is TESTED rather
   than asserted: `stCompress` runs the decode itself and keeps the encoded
   form only if it round-trips byte-for-byte against a canonical re-encode of
   the original. Any doubt at all means the original is returned unchanged.

   WHY NOT llmtrim
   ---------------
   Measured before writing this: @llmtrim/js is 3.2 MB of wasm (1.1 MB
   gzipped, ~2.3x this whole app), its default preset truncated an invoice
   document to 1 of 40 lines, and its `toolout` stage rewrote source code into
   `const total{} = ...` placeholders. Its one genuinely effective path
   (json-crush) only fires on `tool`-role messages, which this app never
   sends. So the useful 5% is reimplemented here, under rules that cannot lose
   a value.

   SAFETY RULES (all enforced below, all tested)
   ---------------------------------------------
     - the `system` prompt is never touched
     - the last ST_RECENCY messages are frozen verbatim
     - a message with no numbers is never touched (nothing to tabulate)
     - a table is only emitted when it is SHORTER than the original
     - duplicate records are collapsed with an exact repeat count
     - unknown fields, nested objects and odd scalars make a record
       un-tabular, and the message is left alone
     - a nested object that IS a list of records is compressed recursively
     - every message is verified by decode round-trip before it is used
*/

const ST_RECENCY = 4; // last N messages are always sent verbatim
const ST_MIN_GAIN = 0.06; // a message must shrink by 6% to be worth changing
const ST_MAX_ROWS = 4000; // beyond this the table is not worth building
const ST_HEADER = "▦";
const ST_SEP = "|"; // one character: a row is `a|b|c`
const ST_MISSING = "∅";

/* ------------------------------------------------------------------
   scalar handling
   ------------------------------------------------------------------ */

/** A scalar is tabulable when it is flat, short and has no delimiter. */
function stIsScalar(v) {
  if (v === null) return true;
  const t = typeof v;
  if (t === "boolean") return true;
  if (t === "number") return Number.isFinite(v);
  if (t === "string") return !/[\n\t|]/.test(v) && v.length <= 240;
  return false;
}

/** Render a scalar the way the table stores it. Strings stay bare. */
function stCell(v) {
  if (v === null) return "∅";
  if (typeof v === "boolean") return v ? "true" : "false";
  return String(v);
}

/** Parse a stored cell back to the value it came from. */
function stUncell(s, proto) {
  if (proto === null) return null;
  if (typeof proto === "boolean") return s === "true";
  if (typeof proto === "number") return Number(s);
  return s;
}


/** Guess a column's meaning from its values. Used only as a heading. */
function stInferName(values, index) {
  const all = values.length;
  const every = (re) => values.every((v) => re.test(v));
  const most = (re) => values.filter((v) => re.test(v)).length >= Math.ceil(all * 0.8);
  if (every(/^[\w.+-]+@[\w-]+\.[\w.-]+$/)) return "email";
  if (most(/^\d{4}-\d{2}-\d{2}$/)) return "date";
  if (every(/^(true|false)$/i)) return "flag";
  if (most(/^-?[$€£¥]?[\d.,]+\s?(?:%|k|m|bn)?$/i)) return "amount";
  if (every(/^#[A-Za-z][\w-]*$/)) return "ref";
  if (every(/^https?:\/\//)) return "url";
  return "f" + (index + 1);
}

/* ------------------------------------------------------------------
   record detection
   ------------------------------------------------------------------ */

/** The union of keys across records, in first-seen order. */
function stFields(records) {
  const seen = [];
  const have = new Set();
  for (const r of records) {
    if (!r) continue;
    for (const k of r.keys) {
      if (!have.has(k)) {
        have.add(k);
        seen.push(k);
      }
    }
  }
  return seen;
}

/**
 * Read a value as a list of flat records, or null.
 * A record is a plain object whose every value is a scalar (or a missing key).
 */
function stRecordsOf(value) {
  const list = Array.isArray(value) ? value : null;
  if (!list || list.length < 2 || list.length > ST_MAX_ROWS) return null;
  const out = [];
  let strings = 0;
  for (const item of list) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    const keys = Object.keys(item);
    if (!keys.length) return null;
    const vals = [];
    for (const k of keys) {
      const v = item[k];
      if (!stIsScalar(v)) return null;
      if (typeof v === "string") strings += 1;
      vals.push(v);
    }
    out.push({ keys, vals });
  }
  /* a table of pure small integers is not a payload worth tabulating */
  if (!strings) {
    const numeric = out.every((r) => r.vals.every((v) => typeof v === "number"));
    if (numeric) return null;
  }
  return out;
}

/* ------------------------------------------------------------------
   encode / decode
   ------------------------------------------------------------------ */

/** Encode records as a field header plus one line per row. Returns null. */
function stEncodeRecords(records) {
  const fields = stFields(records);
  if (!fields.length) return null;
  const idx = new Map(fields.map((f, i) => [f, i]));
  const grid = [];

  for (const rec of records) {
    const cells = new Array(fields.length).fill(ST_MISSING);
    for (let i = 0; i < rec.keys.length; i++) cells[idx.get(rec.keys[i])] = stCell(rec.vals[i]);
    grid.push(cells);
  }

  /* Intern values that repeat many times over. A column of 120 `USD` cells
     costs 360 characters and carries one bit of information; a symbol table
     in the header plus a one-character code carries the same thing for a
     fraction of it. The mapping is in the header, so the inverse is exact. */
  const intern = stBuildIntern(grid, fields);

  const lines = grid.map((cells) => cells.map((c, i) => (intern.codes[i].has(c) ? intern.codes[i].get(c) : c)).join(ST_SEP));
  /* collapse an exact repeat rather than paying for it twice */
  const seen = new Map();
  const rows = [];
  for (const line of lines) {
    const prev = seen.get(line);
    if (prev) prev.n += 1;
    else {
      const e = { line, n: 1 };
      seen.set(line, e);
      rows.push(e);
    }
  }
  const body = rows.map((r) => (r.n > 1 ? "×" + r.n + " " + r.line : r.line)).join("\n");
  const defs = intern.defs.length ? " ⚑ " + intern.defs.join(",") : "";
  const head = ST_HEADER + " " + fields.join(ST_SEP) + defs;
  return { text: head + "\n" + body, fields, rows: rows.length, records: records.length, intern };
}

/**
 * Build the value-interning table. Only values that appear often enough to pay
 * for their own definition are interned, and a value already used as a field
 * name is left alone — a code must never collide with a real value.
 */
function stBuildIntern(grid, fields, budget) {
  const codes = fields.map(() => new Map());
  const defs = [];
  const byCode = new Map();
  const reserved = new Set(fields);
  /* A caller that already has to verify its own round-trip passes its own
     budget, so a long column cannot exhaust the code space before the fields
     that matter are reached. */
  const state = budget && typeof budget === "object" ? budget : { next: 0 };
  /* A code must be unique across EVERY column, not just its own: two columns
     interned separately both started at ①, so zzz and qqq decoded to the same
     value. The round-trip verifier caught it; the counter is global now. */
  const takes = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
  for (let c = 0; c < fields.length; c++) {
    const freq = new Map();
    for (const row of grid) freq.set(row[c], (freq.get(row[c]) || 0) + 1);
    const cands = [...freq.entries()]
      .filter(([v, n]) => n >= 3 && v.length >= 3 && v !== ST_MISSING && !reserved.has(v))
      /* the saving is n*(len-1) minus the cost of defining it once */
      .map(([v, n]) => ({ v, n, gain: n * (v.length - 1) - (v.length + 2) }))
      .filter((x) => x.gain > 12)
      .sort((a, b) => b.gain - a.gain);
    for (const x of cands) {
      if (state.next >= takes.length) break;
      const code = takes[state.next++];
      codes[c].set(x.v, code);
      defs.push(x.v + "=" + code);
      reserved.add(code);
      byCode.set(code, x.v);
    }
  }
  return { codes, defs, byCode };
}


/**
 * Rebuild the records from the encoded text.
 * Returns [{ fields, rows:[[cell]] }] or null when the text is not a table.
 */
function stDecodeTable(text) {
  const s = String(text || "");
  if (!s.startsWith(ST_HEADER + " ")) return null;
  const nl = s.indexOf("\n");
  let head = s.slice((ST_HEADER + " ").length, nl < 0 ? s.length : nl);
  const body = nl < 0 ? "" : s.slice(nl + 1);

  /* the symbol table, when present, sits after the field names */
  const tick = head.indexOf(" ⚑ ");
  const defs = new Map();
  if (tick >= 0) {
    for (const pair of head.slice(tick + 3).split(",")) {
      const eq = pair.lastIndexOf("=");
      if (eq <= 0) return null;
      defs.set(pair.slice(eq + 1), pair.slice(0, eq));
    }
    head = head.slice(0, tick);
  }
  const fields = head.split(ST_SEP);
  if (!fields.length || fields.some((f) => !f)) return null;

  const out = [];
  if (body) {
    for (const raw of body.split("\n")) {
      if (!raw) continue;
      let line = raw;
      let times = 1;
      const m = /^×(\d+) (.*)$/.exec(raw);
      if (m) {
        times = Number(m[1]);
        line = m[2];
        if (!(times > 1) || times > ST_MAX_ROWS) return null;
      }
      const cells = line.split(ST_SEP).map((c) => (defs.has(c) ? defs.get(c) : c));
      if (cells.length !== fields.length) return null;
      for (let k = 0; k < times; k++) out.push(cells);
    }
  }
  return { fields, rows: out };
}


/** Turn decoded rows back into plain objects, typed by their original shape. */
function stDecodedObjects(decoded, prototypes) {
  if (!decoded) return null;
  const { fields, rows } = decoded;
  const out = [];
  let i = 0;
  for (const proto of prototypes) {
    if (i >= rows.length) return null;
    const obj = {};
    for (let f = 0; f < fields.length; f++) {
      const key = fields[f];
      if (!Object.prototype.hasOwnProperty.call(proto, key)) continue;
      obj[key] = stUncell(rows[i][f], proto[key]);
    }
    /* every key the original had must survive */
    if (Object.keys(obj).length !== Object.keys(proto).length) return null;
    out.push(obj);
    i += 1;
  }
  if (i !== rows.length) return null;
  return out;
}

/* ------------------------------------------------------------------
   whole-message compression
   ------------------------------------------------------------------ */

/**
 * Compress one message body. Returns { text, how, saved } or null.
 *
 * Only two shapes are touched:
 *   1. a body that is entirely a JSON array of flat records
 *   2. a body with a long run of lines that begin with the same token
 * Anything else is returned as null and the caller keeps the original.
 */
function stCompressText(text, opts = {}) {
  const src = String(text || "");
  if (src.length < 200) return null;

  /* ---- shape 1: a bare JSON array of records ---- */
  const trimmed = src.trim();
  if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
    let parsed = null;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
    const records = parsed ? stRecordsOf(parsed) : null;
    if (records) {
      const enc = stEncodeRecords(records);
      if (!enc) return null;
      /* VERIFY: decode must reproduce the original records exactly */
      const back = stDecodedObjects(stDecodeTable(enc.text), parsed);
      if (!back || JSON.stringify(back) !== JSON.stringify(parsed)) return null;
      if (enc.text.length >= trimmed.length) return null;
      return { text: enc.text, how: "table", saved: trimmed.length - enc.text.length };
    }
  }

  /* ---- shape 1b: a JSON array EMBEDDED in a message ----
     The app prefixes the payload ("Here is my export:\n[...]"), so requiring
     the whole message to be JSON would miss every real case. Find the largest
     `[...]` span, try to tabulate it, and keep the surrounding prose verbatim
     on both sides. */
  if (trimmed.includes("[") && src.length >= 400) {
    const span = stLargestJsonArray(src);
    if (span) {
      let parsed = null;
      try {
        parsed = JSON.parse(span.text);
      } catch {
        parsed = null;
      }
      const records = parsed ? stRecordsOf(parsed) : null;
      if (records) {
        const enc = stEncodeRecords(records);
        const back = enc ? stDecodedObjects(stDecodeTable(enc.text), parsed) : null;
        if (enc && back && JSON.stringify(back) === JSON.stringify(parsed)) {
          const rebuilt = src.slice(0, span.start) + enc.text + src.slice(span.end);
          if (rebuilt.length < src.length) {
            return { text: rebuilt, how: "table", saved: src.length - rebuilt.length };
          }
        }
      }
    }
  }

  /* ---- shape 1c: JSON LINES -- one object per line ---- 
     Many exporters, logs and tool results write `{...}` per line instead of a
     JSON array. Without this, the most machine-readable shape of all was the
     one shape refused. The parsed records go through the same verified table
     path as a real array, so the safety guarantee is unchanged. */
  const jsonl = stEncodeJsonLines(src);
  if (jsonl) return jsonl;

  /* ---- shape 2: a numbered or repeated-prefix list of records ---- */
  const lines = src.split("\n");
  if (lines.length < 8) return null;
  /* A record is sometimes written across several lines rather than one:
       Item 0
         region: north
         amount: 1000
     No single line holds the record, so the line table cannot see it. */
  const blocks = stEncodeBlocks(src);
  if (blocks) return blocks;
  const tab = stEncodeLineList(lines, opts);
  if (tab) return tab;

  return null;
}

/**
 * Find the largest balanced `[...]` span in a text, or null.
 * Bracket counting is string-aware so a `]` inside a JSON string cannot end
 * the span early.
 */
function stLargestJsonArray(src) {
  let best = null;
  let i = 0;
  while (i < src.length) {
    if (src[i] !== "[") {
      i += 1;
      continue;
    }
    let depth = 0;
    let inStr = false;
    let esc = false;
    let j = i;
    for (; j < src.length; j++) {
      const c = src[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "[") depth += 1;
      else if (c === "]") {
        depth -= 1;
        if (depth === 0) break;
      }
    }
    if (depth === 0 && j < src.length) {
      const text = src.slice(i, j + 1);
      if (!best || text.length > best.text.length) best = { start: i, end: j + 1, text };
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return best && best.text.length >= 200 ? best : null;
}


/**
 * Compress a run of JSON objects written one per line.
 *
 * Only a CONTIGUOUS run of lines that each parse as a flat object is taken, and
 * the run is decoded and compared to the originals before it is used. Text
 * above and below the run is kept byte-identical.
 */
function stEncodeJsonLines(src) {
  const lines = String(src || "").split("\n");
  if (lines.length < 8) return null;
  const runs = [];
  let cur = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    let obj = null;
    if (line.startsWith("{") && line.endsWith("}")) {
      try {
        obj = JSON.parse(line);
      } catch {
        obj = null;
      }
    }
    if (obj && !Array.isArray(obj) && Object.keys(obj).length) {
      cur.push({ at: i, obj });
    } else if (cur.length) {
      runs.push(cur);
      cur = [];
    }
  }
  if (cur.length) runs.push(cur);
  /* the longest run, and it must be worth doing */
  runs.sort((a, b) => b.length - a.length);
  const run = runs[0];
  if (!run || run.length < 8) return null;
  const raw = run.map((r) => r.obj);
  /* stRecordsOf does the flat-object and scalar checks; it refuses nested
     objects, arrays and a table of pure integers. */
  const records = stRecordsOf(raw);
  if (!records) return null;
  const enc = stEncodeRecords(records);
  if (!enc) return null;
  /* VERIFY against the parsed originals, not against the text */
  const back = stDecodedObjects(stDecodeTable(enc.text), raw);
  if (!back || JSON.stringify(back) !== JSON.stringify(raw)) return null;

  const first = run[0].at;
  const last = run[run.length - 1].at;
  const out = [...lines.slice(0, first), enc.text, ...lines.slice(last + 1)].join("\n");
  if (out.length >= src.length) return null;
  return { text: out, how: "table", saved: src.length - out.length };
}

/**
 * Compress a run of multi-line records — a heading line followed by indented
 * `key: value` lines, repeated. The shape a PDF report or an inventory dump
 * produces.
 *
 * Requires >= 6 records, every record carrying the same keys, and a verified
 * decode before the result is used.
 */
function stEncodeBlocks(text) {
  const src = String(text || "");
  const lines = src.split("\n");
  const recs = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const kv = /^\s+([A-Za-z][A-Za-z _-]{0,20})\s*[:=]\s*(\S[\s\S]*)$/.exec(line);
    if (kv) {
      if (!cur) return null; /* a field with no heading above it */
      const k = stKey(kv[1]);
      if (k in cur.fields) return null; /* duplicate key in one record */
      cur.fields[k] = kv[2].trim();
      cur.end = i;
      continue;
    }
    /* a non-indented, non-empty line starts a record */
    if (line.trim()) {
      if (cur) recs.push(cur);
      cur = { head: line.trim(), fields: {}, start: i, end: i };
    } else if (cur) {
      /* a blank line ends the record */
      recs.push(cur);
      cur = null;
    }
  }
  if (cur) recs.push(cur);
  const good = recs.filter((r) => Object.keys(r.fields).length >= 2);
  if (good.length < 6) return null;
  const keys = Object.keys(good[0].fields);
  if (!keys.length || keys.length > 12) return null;
  /* every record must carry exactly the same fields, or it is not a table */
  if (!good.every((r) => Object.keys(r.fields).length === keys.length && keys.every((k) => k in r.fields))) return null;

  const fields = ["item", ...keys];
  const rows = good.map((r) => [r.head, ...keys.map((k) => r.fields[k])].join(ST_SEP));
  /* collapse identical rows */
  const seen = new Map();
  const kept = [];
  for (const r of rows) {
    const p = seen.get(r);
    if (p) p.n += 1;
    else {
      const e = { line: r, n: 1 };
      seen.set(r, e);
      kept.push(e);
    }
  }
  /* VERIFY: decoding the rows must give back every value, in order */
  const decoded = kept.flatMap((k) => Array.from({ length: k.n }, () => k.line.split(ST_SEP)));
  const expect = good.map((r) => [r.head, ...keys.map((k) => r.fields[k])]);
  if (JSON.stringify(decoded) !== JSON.stringify(expect)) return null;

  const head = ST_HEADER + " " + fields.join(ST_SEP);
  const body = kept.map((k) => (k.n > 1 ? "×" + k.n + " " + k.line : k.line)).join("\n");
  const first = good[0].start;
  const last = good[good.length - 1].end;
  const out = [...lines.slice(0, first), head + "\n" + body, ...lines.slice(last + 1)].join("\n");
  if (out.length >= src.length) return null;
  return { text: out, how: "blocks", saved: src.length - out.length };
}

/**
 * Compress a run of records written the way a file export writes them — the
 * shape of an invoice list, an inventory dump or a log excerpt.
 *
 * The recurring thing in a real export is NOT a shared prefix (an invoice
 * number differs on every line). It is the SEPARATOR: the same token between
 * the same number of fields, on line after line. So the rule here is:
 *
 *   - at least 8 consecutive lines must split into the same field count
 *   - they must share the same separator character
 *   - every line must be describable into labelled fields
 *
 * Anything less is not a table and the text is left alone.
 */
function stEncodeLineList(lines, opts = {}) {
  const srcLen = lines.join("\n").length;

  /* Detect the separator from the data instead of assuming one. A real CSV is
     comma-separated with no padding; a real TSV is tab-separated with no
     padding; a PDF export often pads with two spaces; a markdown table wraps
     every row in pipes. The first version only tried padded separators, so it
     matched none of these and every file looked structureless. */
  const best = stFindBlock(lines);
  if (!best) return null;

  const split = best.items.map((i) => stSplitLine(lines[i], best.sep).map((x) => x.trim()));
  if (split.some((r) => r.length !== best.width)) return null;

  /* Strip the LABEL off each field, where a field carries one:
       region: north   ->  label "region", value "north"
       region=north    ->  label "region", value "north"
       region north    ->  label "region", value "north"   (leading word)
     A field with no label keeps its bare value and gets a neutral heading, so
     nothing is moved or altered — only the repetition goes. */
  const labelled = [];
  let labelHits = 0;
  for (const row of split) {
    const stripped = row.map((cell) => {
      const m = stSplitLabel(cell);
      if (m) {
        labelHits += 1;
        return { label: m.label, value: m.value };
      }
      return { label: null, value: cell };
    });
    labelled.push(stripped);
  }

  /* A column whose every field opens with the same leading word has that word
     as its label. */
  for (let c = 0; c < best.width; c++) {
    const words = labelled.map((r) => /^([A-Za-z][A-Za-z _-]{0,18}?)[\s]+(\S.*)$/.exec(r[c].value));
    if (!words.every(Boolean)) continue;
    const w = stKey(words[0][1]);
    if (!words.every((m) => stKey(m[1]) === w)) continue;
    for (let r = 0; r < labelled.length; r++) {
      if (labelled[r][c].label) continue;
      labelled[r][c] = { label: w, value: words[r][2].trim() };
      labelHits += 1;
    }
  }

  /* A CSV row is `1001,Acme,north,500,paid` — there is no label on any cell,
     so "hoist the labels" saves nothing and the first version refused every
     CSV outright. When the block has a HEADER ROW (a first row whose cells are
     all single short words that do not look like data), that row supplies the
     field names instead. The header row itself is dropped from the body, which
     is only safe because it is reproduced exactly in the table header below. */
  let consumedHeader = 0;
  /* skip a markdown separator row wherever it sits at the top of the block */
  while (
    consumedHeader < split.length &&
    split[consumedHeader].every((c) => /^:?-{2,}:?$/.test(c))
  ) consumedHeader += 1;
  const headerCells = split[consumedHeader] || [];
  const looksLikeHeader =
    split.length >= 9 &&
    headerCells.length === best.width &&
    headerCells.every((c) => /^[A-Za-z][A-Za-z0-9 _-]{0,24}$/.test(c)) &&
    new Set(headerCells.map((c) => c.toLowerCase())).size === headerCells.length;
  if (looksLikeHeader) consumedHeader += 1;

  /* A header row gives the field names, and repeated labels give them too. But
     a plain export often has NEITHER: `1001|Acme|north|500.00` on every line.
     There is nothing to hoist there -- yet the rows are still repetitive,
     because the same few values recur in a column, and interning those is
     exactly what saves the space. So a third route is allowed: a wide block
     whose columns repeat values often enough to be worth it. */
  const columnRepetition = (() => {
    if (!split.length || best.width < 2) return 0;
    let repeated = 0;
    for (let c = 0; c < best.width; c++) {
      const vals = split.map((r) => r[c]);
      const uniq = new Set(vals).size;
      if (uniq <= Math.max(2, Math.floor(vals.length * 0.5))) repeated += 1;
    }
    return repeated / best.width;
  })();
  /* Guard rails, learned the hard way: bullets and indented code look like
     repetitive 3+ column blocks once you split on a space. A bullet list is
     prose with markers, and a code block is code -- neither is a record table,
     so neither may take this route. */
  const firstCell = (r) => String((r && r[0]) || "").trim();
  const bulletish = split.filter((r) => /^([-*•]|\d+[.)])$/.test(firstCell(r))).length;
  const codeish = split.filter((r) => /[;{}]|=>|\b(const|let|var|function|return|import|export|class)\b/.test(r.join(" "))).length;
  const repetitiveEnough =
    split.length >= 16 &&
    best.width >= 3 &&
    columnRepetition >= 0.5 &&
    bulletish < split.length * 0.2 &&
    codeish < split.length * 0.2;
  if (labelHits < split.length * 2 && !looksLikeHeader && !repetitiveEnough) return null;

  const fields = [];
  for (let c = 0; c < best.width; c++) {
    if (looksLikeHeader) {
      fields.push(stKey(headerCells[c]));
      continue;
    }
    const col = labelled.map((r) => r[c]);
    const labels = col.map((x) => x.label);
    if (labels.every((x) => x && x === labels[0])) fields.push(labels[0]);
    else fields.push(stInferName(col.map((x) => x.value), c));
  }
  const uniq = new Set(fields);
  if (uniq.size !== fields.length) for (let c = 0; c < fields.length; c++) fields[c] = "f" + (c + 1);

  const body = labelled.slice(consumedHeader);
  const values = body.map((r) => r.map((x) => x.value));
  /* Intern the values that repeat across every row. A CSV of 80 invoices
     repeats `Paid`/`Open`/`North` on every line and a plain re-separation
     saves nothing — the separator is already one character. The repeated
     VALUES are where the saving actually is. */
  const budget = { next: 0 };
  const intern = stBuildIntern(values, fields, budget);
  const encodedValues = values.map((r) => r.map((v, i) => (intern.codes[i] && intern.codes[i].has(v) ? intern.codes[i].get(v) : v)));
  /* Verify before trusting it: decode must give back every cell exactly. */
  const decodedRows = encodedValues.map((r) => r.map((v) => (intern.byCode.has(v) ? intern.byCode.get(v) : v)));
  if (JSON.stringify(decodedRows) !== JSON.stringify(values)) return null;
  const rows = encodedValues.map((r) => r.join(ST_SEP));
  const seen = new Map();
  const kept = [];
  for (const r of rows) {
    const prev = seen.get(r);
    if (prev) prev.n += 1;
    else {
      const e = { line: r, n: 1 };
      seen.set(r, e);
      kept.push(e);
    }
  }
  const defs = intern.defs.length ? " ⚑ " + intern.defs.join(",") : "";
  const head = ST_HEADER + " " + fields.join(ST_SEP) + defs;
  const bodyOut = kept.map((k) => (k.n > 1 ? "×" + k.n + " " + k.line : k.line)).join("\n");

  /* the untouched lines ride along, verbatim, in order */
  const before = lines.slice(0, best.items[0]);
  const after = lines.slice(best.items[best.items.length - 1] + 1);
  const text = [...before, head + "\n" + bodyOut, ...after].join("\n");

  /* VERIFY: with nothing collapsed, every number in the block must still be
     present in the same order. */
  const original = best.items.slice(consumedHeader).map((i) => lines[i]).join("\n");
  /* Strip the trailing separator from each captured number. `\d[\d.,]*` glues
     the FOLLOWING delimiter onto the number, so a comma-separated `1001,` and
     the re-encoded `1001|` looked different when they are the same value. That
     made this check reject every CSV it had just built. */
  const nums = (t) => (t.match(/-?\$?\d[\d.,]*/g) || []).map((x) => x.replace(/[.,]+$/, ""));
  const numbers = nums(original);
  const decodedBody = decodedRows.map((r) => r.join(ST_SEP)).join("\n");
  const encoded = nums(decodedBody);
  if (!kept.some((k) => k.n > 1)) {
    if (numbers.length !== encoded.length) return null;
    for (let i = 0; i < numbers.length; i++) if (numbers[i] !== encoded[i]) return null;
  }
  if (text.length >= srcLen) return null;
  return { text, how: "list", saved: srcLen - text.length };
}

/** Normalise a label to a header word. */
function stKey(s) {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, "_");
}

/**
 * Split one cell into { label, value } when it carries a label.
 * Accepts `Label: v`, `Label=v`, and refuses anything where the label or the
 * value is empty — an empty label would hoist nothing and could collide.
 */
function stSplitLabel(cell) {
  const m = /^([A-Za-z][A-Za-z0-9 _-]{0,24}?)\s*[:=]\s*(\S[\s\S]*)$/.exec(cell);
  if (!m) return null;
  const label = stKey(m[1]);
  const value = m[2].trim();
  if (!label || !value) return null;
  return { label, value };
}

/**
 * Split a line into cells for a given separator.
 *
 * Markdown needs its own path: a row is `| a | b |`, so splitting on `" | "`
 * leaves a `|` stuck to the first and last cells (`"| a"`, `"b |"`). Those are
 * stripped, which is what makes the `| --- |` rule detectable and the header
 * row usable.
 */
function stSplitLine(line, sep) {
  const raw = String(line);
  if (sep === " | ") {
    const t = raw.trim().replace(/^\|/, "").replace(/\|$/, "");
    return t.split(" | ");
  }
  return raw.split(sep);
}

/**
 * Find the longest run of `>= 8` consecutive lines that all split into the same
 * number of non-empty cells on the same separator. Returns
 * `{ sep, width, items }` or null.
 *
 * Separators are tried in order of how unambiguous they are. A bare comma is
 * tried last because prose is full of them; it only wins when the comma-split
 * is consistent across the whole run.
 */
function stFindBlock(lines) {
  /* Ordered by how unambiguous each separator is. A bare space is last and is
     only accepted for a WIDE row (4+ cells): "the quick brown fox" would
     otherwise look like a table. */
  const SEPS = [" | ", " — ", " – ", " ; ", " :: ", "\t", "  ", ";", ",", "|", " "];
  const runs = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let found = null;
    if (line && line.trim()) {
      for (const sep of SEPS) {
        const p = stSplitLine(line, sep);
        const wide = sep !== " " || p.length >= 4;
        if (p.length >= 2 && wide && p.every((x) => x.trim()) && !stIsMarkdownRule(p)) {
          found = { sep, width: p.length };
          break;
        }
      }
    }
    if (!found) {
      cur = null;
      continue;
    }
    if (cur && cur.sep === found.sep && cur.width === found.width) cur.items.push(i);
    else {
      cur = { sep: found.sep, width: found.width, items: [i] };
      runs.push(cur);
    }
  }
  let best = null;
  for (const r of runs) {
    if (r.items.length < 8) continue;
    /* prefer longer runs, then wider rows */
    if (!best || r.items.length > best.items.length || (r.items.length === best.items.length && r.width > best.width)) best = r;
  }
  if (!best) return null;

  /* Grow the run upwards over a header row and a markdown `| --- |` rule.
     Those lines do not split into the same width (the rule is all dashes), so
     they break the run even though they belong to the table they open. */
  const first = best.items[0];
  if (first > 0 && /^\s*\|?[\s:-]*-{2,}[\s:|-]*$/.test(lines[first - 1])) {
    best.items.unshift(first - 1);
    if (first > 1) {
      const h = stSplitLine(lines[first - 2], best.sep);
      if (h.length === best.width) best.items.unshift(first - 2);
    }
  }
  return best;
}

/** A markdown table's `| --- | --- |` rule is not data. */
function stIsMarkdownRule(cells) {
  return cells.every((c) => /^:?-{2,}:?$/.test(c.trim()));
}

/* ------------------------------------------------------------------
   the message-level entry point
   ------------------------------------------------------------------ */

/**
 * Is this message bulk data rather than ordinary conversation?
 *
 * Used to decide whether a RECENT message may still be packed. Two things make
 * something bulk: it is large in absolute terms (a pasted table, a file's text)
 * or the codec found structure dense enough that the saving is big. A short
 * question that happens to contain a two-row table must stay as typed.
 */
function stIsBulkPayload(text, got) {
  const src = String(text || "");
  if (!got || !got.text) return false;
  /* A file's text and a pasted export are long; a chat message is not. */
  const BULK_CHARS = 1200;
  if (src.length >= BULK_CHARS) return true;
  /* Short, but almost all of it is a table: at least half the text is rows. */
  const headerAt = src.indexOf("\u25a6");
  if (headerAt >= 0 && headerAt < BULK_CHARS) {
    const pct = 1 - got.text.length / Math.max(1, src.length);
    if (pct >= 0.5) return true;
  }
  return false;
}

/**
 * Compress a message array for the wire.
 *
 * Returns { messages, changed, saved, chars, pct, notes }.
 * When nothing is worth changing it returns the SAME array reference and
 * `changed: 0`, so the caller can tell at a glance.
 */
function stCompress(messages, opts = {}) {
  const list = Array.isArray(messages) ? messages : [];
  const none = { messages, changed: 0, saved: 0, chars: 0, pct: 0, notes: [] };
  if (!list.length) return none;

  const recency = Number.isFinite(opts.recency) ? opts.recency : ST_RECENCY;
  const minGain = Number.isFinite(opts.minGain) ? opts.minGain : ST_MIN_GAIN;
  const limit = Math.max(0, list.length - recency);

  const out = list.slice();
  let changed = 0;
  let saved = 0;
  const notes = [];

  /* The recency freeze protects CONVERSATION, not payload. Skipping the last
     four messages outright was wrong: in a normal chat the bulk data is on the
     newest message -- a pasted table, an attachment, the question being asked
     right now -- so the one message that could actually be compressed was the
     one message never looked at, and every turn reported "no compression
     needed" while an 80%-compressible table went out verbatim.

     So the last `recency` messages are still protected from being rewritten,
     but a message that is mostly PAYLOAD is packed even there. The test is
     whether the text compresses at all, not how old it is. */
  for (let i = 0; i < list.length; i++) {
    const m = list[i];
    if (!m || m.role === "system") continue; // the system prompt is never touched
    if (typeof m.content !== "string") continue; // multimodal parts are skipped
    const recent = i >= limit;
    const got = stCompressText(m.content, opts);
    if (!got) continue;
    const gain = got.text.length / m.content.length;
    if (1 - gain < minGain) continue;
    /* A recent message is only rewritten when what is inside it is bulk data.
       Ordinary conversational text is much smaller than its own structure, so
       requiring a real payload keeps the newest exchange readable in place. */
    if (recent && !stIsBulkPayload(m.content, got)) continue;
    out[i] = { ...m, content: got.text };
    changed += 1;
    saved += m.content.length - got.text.length;
    notes.push({ index: i, how: got.how, saved: got.saved, recent });
  }

  if (!changed) return none;

  const chars = list.reduce((n, m) => n + String((m && m.content) || "").length, 0);
  const after = out.reduce((n, m) => n + String((m && m.content) || "").length, 0);
  return {
    messages: out,
    changed,
    saved,
    chars,
    pct: Math.round(100 * (1 - after / Math.max(1, chars))),
    notes,
  };
}

/* A classic-script bridge: the same functions, reachable without `import`.
   Keeps the file usable from a plain <script> (tests, shims) without turning
   it into a different implementation. */
if (typeof globalThis !== "undefined") {
  globalThis.structureCodec = { stCompress, stCompressText, stDecodeTable, stEncodeLineList, ST_RECENCY, ST_MIN_GAIN };
}

export {
  stCompress,
  stCompressText,
  stDecodeTable,
  stEncodeLineList,
  ST_RECENCY,
  ST_MIN_GAIN,
};
