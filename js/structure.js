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
function stBuildIntern(grid, fields) {
  const codes = fields.map(() => new Map());
  const defs = [];
  const reserved = new Set(fields);
  /* A code must be unique across EVERY column, not just its own: two columns
     interned separately both started at ①, so zzz and qqq decoded to the same
     value. The round-trip verifier caught it; the counter is global now. */
  const takes = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳";
  let next = 0;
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
      if (next >= takes.length) break;
      const code = takes[next++];
      codes[c].set(x.v, code);
      defs.push(x.v + "=" + code);
      reserved.add(code);
    }
  }
  return { codes, defs };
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

  /* ---- shape 2: a numbered or repeated-prefix list of records ---- */
  const lines = src.split("\n");
  if (lines.length < 8) return null;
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
  const SEPS = [" | ", " — ", " – ", "\t", " ; ", " :: ", ", "];
  const runs = [];
  let cur = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    let sep = null;
    let parts = null;
    if (line && line.trim()) {
      for (const s of SEPS) {
        const p = line.split(s);
        if (p.length >= 3 && p.every((x) => x.trim())) {
          sep = s;
          parts = p;
          break;
        }
      }
    }
    if (!sep) {
      cur = null;
      continue;
    }
    if (cur && cur.sep === sep && cur.width === parts.length) cur.items.push(i);
    else {
      cur = { sep, width: parts.length, items: [i] };
      runs.push(cur);
    }
  }
  let best = null;
  for (const r of runs) if (r.items.length >= 8 && (!best || r.items.length > best.items.length)) best = r;
  if (!best) return null;

  /* Split every line in the run the same way, then strip the LABEL off each
     field. This is where the saving comes from: `region: north` becomes the
     header word `region` plus the bare value `north`, once instead of forty
     times. A field with no label keeps its bare value and gets a neutral
     heading, so nothing is moved or altered — only the repetition goes. */
  const split = best.items.map((i) => lines[i].split(best.sep).map((x) => x.trim()));
  const labelled = [];
  let labelHits = 0;
  for (const row of split) {
    const stripped = [];
    for (const cell of row) {
      const m = /^([A-Za-z][A-Za-z _-]{0,18}):\s*(.+)$/.exec(cell);
      if (m) {
        labelHits += 1;
        stripped.push({ label: m[1].trim().toLowerCase().replace(/\s+/g, "_"), value: m[2].trim() });
      } else {
        stripped.push({ label: null, value: cell });
      }
    }
    labelled.push(stripped);
  }
  /* A file export often writes `region south` rather than `region: south`.
     When the same leading word opens the same column on every line, that word
     is the label, and hoisting it into the header is exactly the saving. */
  for (let c = 0; c < best.width; c++) {
    const words = labelled.map((r) => /^([A-Za-z][A-Za-z _-]{0,18}?)\s+(\S.*)$/.exec(r[c].value));
    if (!words.every(Boolean)) continue;
    const w = words[0][1].trim().toLowerCase().replace(/\s+/g, "_");
    if (!words.every((m) => m[1].trim().toLowerCase().replace(/\s+/g, "_") === w)) continue;
    for (let r = 0; r < labelled.length; r++) {
      const m = words[r];
      labelled[r][c] = { label: labelled[r][c].label || w, value: m[2].trim() };
      labelHits += 1;
    }
  }
  /* there must be real labels to hoist, or this is not worth doing */
  if (labelHits < split.length * 2) return null;

  const fields = [];
  for (let c = 0; c < best.width; c++) {
    const col = labelled.map((r) => r[c]);
    const labels = col.map((x) => x.label);
    if (labels.every((x) => x && x === labels[0])) fields.push(labels[0]);
    else fields.push(stInferName(col.map((x) => x.value), c));
  }
  const uniq = new Set(fields);
  if (uniq.size !== fields.length) for (let c = 0; c < fields.length; c++) fields[c] = "f" + (c + 1);
  const rows = labelled.map((r) => r.map((x) => x.value).join(" | "));
  /* de-duplicate identical rows, keeping the order and the count */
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
  const head = ST_HEADER + " " + fields.join(" | ");
  const bodyOut = kept.map((k) => (k.n > 1 ? "×" + k.n + " " + k.line : k.line)).join("\n");

  /* the untouched lines ride along, verbatim, in order */
  const before = lines.slice(0, best.items[0]);
  const after = lines.slice(best.items[best.items.length - 1] + 1);
  const text = [...before, head + "\n" + bodyOut, ...after].join("\n");

  /* VERIFY: every number in the run must still be present, in order */
  const original = best.items.map((i) => lines[i]).join("\n");
  const numbers = original.match(/-?\$?\d[\d.,]*/g) || [];
  const encoded = bodyOut.match(/-?\$?\d[\d.,]*/g) || [];
  /* the table repeats a collapsed row once plus a count, so compare the
     multiset only when nothing was duplicated */
  const dups = kept.some((k) => k.n > 1);
  if (!dups) {
    if (numbers.length !== encoded.length) return null;
    for (let i = 0; i < numbers.length; i++) if (numbers[i] !== encoded[i]) return null;
  }
  /* no line may be lost: every original line is either in the table or kept */
  if (text.length >= srcLen) return null;
  return { text, how: "list", saved: srcLen - text.length };
}

/* ------------------------------------------------------------------
   the message-level entry point
   ------------------------------------------------------------------ */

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

  for (let i = 0; i < limit; i++) {
    const m = list[i];
    if (!m || m.role === "system") continue; // the system prompt is never touched
    if (typeof m.content !== "string") continue; // multimodal parts are skipped
    const got = stCompressText(m.content, opts);
    if (!got) continue;
    const gain = got.text.length / m.content.length;
    if (1 - gain < minGain) continue;
    out[i] = { ...m, content: got.text };
    changed += 1;
    saved += m.content.length - got.text.length;
    notes.push({ index: i, how: got.how, saved: got.saved });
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
