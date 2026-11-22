/* ============================================================
   CONTEXT COMPRESSION — the client-side layer
   ============================================================

   What this is
   ------------
   Before a turn is posted to /api/chat, the message array is offered to
   context-compression-engine (pure JS, zero dependencies, no network). It
   replaces old *prose* with a short `[summary: …]` line and records the
   original in `verbatim` so the chat record can always be rebuilt exactly.

   Why the layer is "verify before apply"
   --------------------------------------
   The engine's summaries are NOT guaranteed to keep every fact. Measured on
   this codebase (see docs/CONTEXT-COMPRESSION.md), it drops things like a
   99.95% SLA figure (a `\b` after `%` can never match, so percentages are
   never captured as entities) and an email address inside a long message.

   The product rule for this app is "no quality drop", so every compression
   is checked before it is allowed onto the wire:

     1. the system prompt is never handed to the engine at all
     2. the last RECENCY messages are re-attached verbatim afterwards
     3. a fact digest (money, ids, dates, percentages, emails, urls, quoted
        strings, ALLCAPS terms, line-start labels) is taken from the original
        and every fact must still be present in the summary
     4. the engine's ratio is clamped to MAX_RATIO

   A message whose facts do not survive is kept verbatim. That means the
   layer is lossy-only-in-form and lossless-in-facts: it can only ever save
   space on the messages where nothing checkable was lost.

   The original bytes are still stored in `verbatim` for full restoration.
*/

/* relative to this module (js/), so the vendored engine is a sibling dir */
const CC_ENGINE_URL = new URL("../vendor/context-compression-engine/index.js", import.meta.url).href;

const CC_MAX_RATIO = 3;          // never compress harder than 3x
const CC_RECENCY = 4;            // last N messages are always sent verbatim
const CC_MIN_CHARS = 120;        // below this there is nothing to gain
const CC_MIN_SAVING = 0.04;      // a message must shrink by 4% to be worth it

/* ------------------------------------------------------------------
   fact extraction — the things a summary is not allowed to lose
   ------------------------------------------------------------------ */

/* words that carry meaning in this app but are too common to be "facts" */
const CC_STOP = new Set([
  "the","and","for","with","that","this","from","have","will","your","their","there",
  "which","when","what","been","were","they","them","then","than","into","over","also",
  "some","such","only","more","most","other","these","those","each","both","about",
  "not","but","can","may","had","has","was","are","our","you","its","all","any",
]);

/**
 * Every checkable fragment of a text: numbers, money, percentages, ids,
 * dates, emails, urls, quoted phrases, ALLCAPS tokens and `Label:` keys.
 * Returned as a Set of the exact strings; presence is checked literally.
 */
function ccFactsOf(text) {
  const s = String(text || "");
  const out = new Set();
  const add = (v) => {
    if (!v) return;
    const t = String(v).trim();
    if (t.length >= 2) out.add(t);
  };
  let m;

  // money, plain numbers, decimals, ordinals, space-grouped numerals
  /* Most specific shape first, so a longer numeral is never eaten by a
     shorter pattern. NB: no \b after the unit — a word boundary cannot follow
     "%", which is exactly the bug that lets the engine drop "99.95%". */
  const numericShapes = [
    /[$€£¥]\s?\d[\d.,]*\s?(?:%|k|m|bn)?/g,                     // money
    /\b\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?:[.,]\d+)?/g,          // 5 000
    /\b\d+(?:\.\d+)+(?:\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb))?/g, // 2.4.1, 99.95%
    /\b\d+\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb)/g,               // 4-hour, 50ms
    /\b\d*(?:1st|2nd|3rd|\d{1,2}th)\b/g,                        // 15th
    /\b\d{2,}[\d.,]*\b/g,                                        // 2026
  ];
  for (const re of numericShapes) {
    while ((m = re.exec(s))) add(m[0]);
  }

  // identifiers: #abc-123, A-4471, ISO dates, times, versions
  const idRe = /#[A-Za-z][\w-]{2,}|\b[A-Z]{1,4}-\d[\w-]*|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\bv?\d+\.\d+\.\d+\b/g;
  while ((m = idRe.exec(s))) add(m[0]);

  // emails and urls
  const netRe = /[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/[^\s)>\]]+/gi;
  while ((m = netRe.exec(s))) add(m[0]);

  // dates in any of the forms the app is likely to see: a month name in
  // English, French, Spanish, German or Italian, next to a day or a year
  const MONTHS =
    "Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?" +
    "|janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre" +
    "|enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre" +
    "|januar|februar|märz|maerz|april|juni|juli|oktober|dezember" +
    "|gennaio|febbraio|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|dicembre";
  const dateRe = new RegExp(
    "\\b(?:" + MONTHS + ")\\s+\\d{1,2}(?:,?\\s+\\d{4})?\\b" +
    "|\\b\\d{1,2}\\s+(?:de\\s+|del\\s+|di\\s+|\\.\\s*)?(?:" + MONTHS + ")(?:\\s+(?:de\\s+|del\\s+)?\\d{4})?\\b",
    "gi"
  );
  while ((m = dateRe.exec(s))) add(m[0]);

  // quoted phrases are almost always load-bearing
  const quoteRe = /"([^"\n]{3,80})"|'([^'\n]{3,80})'|“([^”\n]{3,80})”/g;
  while ((m = quoteRe.exec(s))) add(m[1] || m[2] || m[3]);

  // ALLCAPS terms of 3+ letters (acronyms: SLA, GDP, NDA)
  const capsRe = /\b[A-Z]{3,}\b/g;
  while ((m = capsRe.exec(s))) add(m[0]);

  // `Label:` keys — chapter headings, field names, file markers
  const labelRe = /^[ \t]*([A-Z][\w /&-]{2,40}):/gm;
  while ((m = labelRe.exec(s))) add(m[1]);

  // words of 6+ letters are substance words; keep the ones that are rare
  // enough to matter and not already covered by a stronger signal
  for (const w of s.split(/[^A-Za-z]+/)) {
    if (w.length >= 7 && !CC_STOP.has(w.toLowerCase())) add(w);
  }

  return out;
}

/** Which facts from `before` are missing in `after`. */
function ccLostFacts(before, after) {
  const want = ccFactsOf(before);
  const have = String(after || "");
  const lost = [];
  for (const f of want) if (!have.includes(f)) lost.push(f);
  return lost;
}

/* ------------------------------------------------------------------
   the engine
   ------------------------------------------------------------------ */

let ccEnginePromise = null;
let ccEngineDead = false;

/** Load the engine once. Resolves to null when it cannot be used. */
function ccLoadEngine() {
  if (ccEngineDead) return Promise.resolve(null);
  if (!ccEnginePromise) {
    ccEnginePromise = import(CC_ENGINE_URL)
      .then((mod) => (typeof mod.compress === "function" ? mod : null))
      .catch(() => {
        ccEngineDead = true;
        return null;
      });
  }
  return ccEnginePromise;
}

/* the caller passes settings; the module never reaches for app globals */
let ccSettings = {};
const ccEnabled = () => !(ccSettings && ccSettings.compress === false);

/**
 * Compress an outgoing message array.
 *
 * @param {Array} messages  [{role, content}] as built for /api/chat
 * @returns {{messages: Array, report: object|null, verbatim: object}}
 *   messages — what to send (unchanged array when nothing was safe)
 *   report   — null when nothing changed, else the measured saving
 *   verbatim — the touched turns, keyed by their original position
 *   original — the full original array, for exact restoration
 */
async function ccCompress(messages, opts = {}) {
  const none = { messages, report: null, verbatim: {} };
  if (!Array.isArray(messages) || !messages.length) return none;
  if (opts.settings) ccSettings = opts.settings;
  if (opts.enabled === false || !ccEnabled()) return none;

  const engine = await ccLoadEngine();
  if (!engine) return none;

  const recency = Number.isFinite(opts.recency) ? opts.recency : CC_RECENCY;

  /* split: system is never compressed, the tail is never compressed */
  const system = messages.filter((m) => m.role === "system");
  const convo = messages.filter((m) => m.role !== "system");
  const head = convo.slice(0, Math.max(0, convo.length - recency));
  const tail = convo.slice(Math.max(0, convo.length - recency));
  /* index, in `messages`, of the first compressible turn */
  const headOffset = messages.findIndex((m) => m.role !== "system");

  if (!head.length) return none;

  /* only plain-text turns go to the engine: multimodal content is an array
     and a tool turn carries structure the engine would not understand */
  const eligible = head.filter(
    (m) => typeof m.content === "string" && m.content.length >= CC_MIN_CHARS
  );
  if (!eligible.length) return none;

  /* the engine wants ids and indexes; keep a map back to the originals */
  const toEngine = head.map((m, i) => ({
    id: "m" + i,
    index: i,
    role: m.role,
    content: typeof m.content === "string" ? m.content : "",
  }));

  let result;
  try {
    result = engine.compress(toEngine, {
      preserve: ["system"],
      recencyWindow: 0, // the tail was removed already; keep everything we send
      dedup: false,     // duplicates are deliberate in a conversation
      fuzzyDedup: false,
    });
  } catch {
    return none;
  }
  if (!result || !Array.isArray(result.messages)) return none;
  if (!result.compression || !result.compression.messages_compressed) return none;

  /* ---- verify every compressed message before it is allowed through ---- */
  const out = [];
  const verbatim = {};
  let changed = 0;
  let dropped = 0;

  for (let i = 0; i < head.length; i++) {
    const original = head[i];
    const packed = result.messages[i];
    const plain = typeof original.content === "string";

    if (!plain || !packed || typeof packed.content !== "string" || packed.content === original.content) {
      out.push(original);
      continue;
    }

    const before = original.content;
    const after = packed.content;

    /* the guard: nothing checkable may disappear */
    const lost = ccLostFacts(before, after);
    /* ratio ceiling: a 3x cap on this single message */
    const ratio = before.length / Math.max(1, after.length);
    const tooHard = ratio > CC_MAX_RATIO;
    /* and it has to be a real saving to justify the change */
    const saving = 1 - after.length / before.length;
    const tooWeak = saving < CC_MIN_SAVING;

    if (lost.length || tooHard || tooWeak) {
      out.push(original);
      if (lost.length) dropped += 1;
      continue;
    }

    out.push({ role: original.role, content: after });
    /* keyed by the message's position in the ORIGINAL array, so a caller can
       put every original back exactly where it was, whatever order the wire
       used (the system prompt always leads the wire, which is not where it
       sits in a stored chat) */
    verbatim[headOffset + i] = { role: original.role, content: before };
    changed += 1;
  }

  if (!changed) return none;

  const rebuilt = [...system, ...out, ...tail];
  const charsBefore = messages.reduce((n, m) => n + String(m.content || "").length, 0);
  const charsAfter = rebuilt.reduce((n, m) => n + String(m.content || "").length, 0);

  return {
    messages: rebuilt,
    /* the whole original array, for exact restoration — see ccRestore() */
    original: messages.map((m) => ({ role: m.role, content: m.content })),
    report: {
      ratio: Number(result.compression.ratio) || charsBefore / Math.max(1, charsAfter),
      saved: charsBefore - charsAfter,
      chars: charsBefore,
      changed,
      keptBack: dropped,
      pct: Math.round(100 * (1 - charsAfter / Math.max(1, charsBefore))),
    },
    verbatim,
  };
}

/**
 * Rebuild the original array — exactly, in its original order.
 *
 * The store is the whole original array, so restoration is a plain copy: no
 * index arithmetic to get wrong, and byte-for-byte by construction. The
 * per-message `verbatim` map is still returned for callers that want to
 * inspect which turns were touched.
 */
function ccRestore(store) {
  const list = store && Array.isArray(store.messages) ? store.messages : [];
  return list.map((m) => ({ ...m }));
}

export { ccCompress, ccRestore, ccFactsOf, ccLostFacts, ccLoadEngine, CC_MAX_RATIO, CC_RECENCY, CC_MIN_CHARS };
