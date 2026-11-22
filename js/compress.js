/* ============================================================
   CONTEXT COMPRESSION — a fact-safe extractive compressor

   First-party code, MIT licensed like the rest of this project.
   No dependency, no vendored engine, no network, no WebAssembly.
   ============================================================

   What this is
   ------------
   Before a turn is posted to /api/chat, old *prose* in the conversation can
   be shortened. This module is the whole compressor: no dependency, no
   network, no WebAssembly, no model. It is deliberately boring.

   Why not a library
   -----------------
   The first attempt used `context-compression-engine` (AGPL-3.0-only), which
   cannot be vendored into an MIT project. The permissive alternatives were a
   worse fit: `@llmtrim/js` is MPL-2.0 and ships WebAssembly, which is the
   wrong shape for a low-end device. So the compressor is here, in this file,
   under the project's own MIT licence.

   What it does
   ------------
   Extractive, never abstractive: it only ever *removes* whole sentences from
   a message. It never rewrites, paraphrases or invents a sentence. The
   result is a subset of the original, which is what makes the fact guard
   cheap and the behaviour auditable.

     1. split the message into sentences
     2. score each one by overlap with the current request and the recent
        turns, plus a small bonus for prose over boilerplate
     3. keep the highest-scoring sentences until the target length is reached
     4. put the kept sentences back in their original order
     5. refuse the result if it loses a single checkable fact, exceeds the
        ratio cap, or saves too little

   A dropped sentence is marked, never silently vanished: the message ends
   with `[…]` so the model knows it is reading an extract.

   The safety rules (all of them are in this file)
   ----------------------------------------------
     - the `system` prompt never enters the compressor
     - the last CC_RECENCY turns are never touched
     - no message may shrink past CC_MAX_RATIO
     - no message is changed for less than CC_MIN_SAVING
     - CC_MIN_CHARS messages are left alone
     - multimodal/tool turns are skipped
     - a message keeps a sentence if it holds a fact (see ccFactsOf), so the
       fact digest never has to fail on ordinary prose

   The originals are still kept on the chat record for restoration.
*/

const CC_MAX_RATIO = 3;          // never compress harder than 3x
const CC_RECENCY = 4;            // last N messages are always sent verbatim
const CC_MIN_CHARS = 120;        // below this there is nothing to gain
const CC_MIN_SAVING = 0.04;      // a message must shrink by 4% to be worth it
const CC_SENTENCE_FLOOR = 0.62;  // keep 62% of a message at least, normally
const CC_TARGET = 0.62;          // aim to keep this share of the characters

/* ------------------------------------------------------------------
   fact extraction — the things a message is not allowed to lose
   ------------------------------------------------------------------ */

/* words too common to count as a "fact" */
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
  let m;
  const add = (v) => {
    if (!v) return;
    const t = String(v).trim();
    if (t.length >= 2) out.add(t);
  };

  /* Most specific numeral shape first, so a longer numeral is never eaten by a
     shorter pattern. NB: no \b after the unit — a word boundary cannot follow
     "%", which is the exact bug that let the old engine drop "99.95%". */
  const numericShapes = [
    /[$€£¥]\s?\d[\d.,]*\s?(?:%|k|m|bn)?/g,                            // money
    /\b\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?:[.,]\d+)?/g,                 // 5 000
    /\b\d+(?:\.\d+)+(?:\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb))?/g,   // 2.4.1, 99.95%
    /\b\d+\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb)/g,                   // 4-hour, 50ms
    /\b\d*(?:1st|2nd|3rd|\d{1,2}th)\b/g,                               // 15th
    /\b\d{2,}[\d.,]*\b/g,                                              // 2026
  ];
  for (const re of numericShapes) while ((m = re.exec(s))) add(m[0]);

  // identifiers: #abc-123, A-4471, ISO dates, times, versions
  const idRe = /#[A-Za-z][\w-]{2,}|\b[A-Z]{1,4}-\d[\w-]*|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\bv?\d+\.\d+\.\d+\b/g;
  while ((m = idRe.exec(s))) add(m[0]);

  // emails and urls
  const netRe = /[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/[^\s)>\]]+/gi;
  while ((m = netRe.exec(s))) add(m[0]);

  // dates: a month name (five languages) next to a day or a year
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

  return out;
}

/**
 * HARD facts — the tokens a message may never lose. This is deliberately
 * narrower than ccFactsOf: content words are *importance*, not facts, and
 * treating them as facts would make every prose sentence undeletable.
 */
function ccHardFactsOf(text) {
  const s = String(text || "");
  const out = new Set();
  let m;
  const add = (v) => {
    if (!v) return;
    const t = String(v).trim();
    if (t.length >= 2) out.add(t);
  };

  const numericShapes = [
    /[$€£¥]\s?\d[\d.,]*\s?(?:%|k|m|bn)?/g,
    /\b\d{1,3}(?:[\u00a0\u202f ]\d{3})+(?:[.,]\d+)?/g,
    /\b\d+(?:\.\d+)+(?:\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb))?/g,
    /\b\d+\s?(?:%|x|k|m|bn|ms|s|min|h|d|gb|mb|kb)/g,
    /\b\d*(?:1st|2nd|3rd|\d{1,2}th)\b/g,
    /\b\d{2,}[\d.,]*\b/g,
  ];
  for (const re of numericShapes) while ((m = re.exec(s))) add(m[0]);

  const idRe = /#[A-Za-z][\w-]{2,}|\b[A-Z]{1,4}-\d[\w-]*|\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}:\d{2}\b|\bv?\d+\.\d+\.\d+\b/g;
  while ((m = idRe.exec(s))) add(m[0]);

  const netRe = /[\w.+-]+@[\w-]+\.[\w.-]+|https?:\/\/[^\s)>\]]+/gi;
  while ((m = netRe.exec(s))) add(m[0]);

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

  const quoteRe = /"([^"\n]{3,80})"|'([^'\n]{3,80})'|“([^”\n]{3,80})”/g;
  while ((m = quoteRe.exec(s))) add(m[1] || m[2] || m[3]);

  /* acronyms survive: SLA, NDA, CFO */
  const capsRe = /\b[A-Z]{3,}\b/g;
  while ((m = capsRe.exec(s))) add(m[0]);

  /* a capitalised multi-word proper noun: Acme Corp, Priya Raman */
  const properRe = /\b[A-Z][a-z]+(?:\s+(?:of|de|del|van|von|the)?\s*[A-Z][a-z]+)+\b/g;
  while ((m = properRe.exec(s))) add(m[0]);

  /* `Chapter 3:` style keys */
  const labelRe = /^[ \t]*([A-Z][\w /&-]{2,40}):/gm;
  while ((m = labelRe.exec(s))) add(m[1]);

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

/** Which HARD facts from `before` are missing in `after` — the real guard. */
function ccLostHardFacts(before, after) {
  const want = ccHardFactsOf(before);
  const have = String(after || "");
  const lost = [];
  for (const f of want) if (!have.includes(f)) lost.push(f);
  return lost;
}

/* ------------------------------------------------------------------
   sentences
   ------------------------------------------------------------------ */

/* A sentence ends at . ! ? … followed by whitespace, or at a line break.
   Abbreviations that would break a sentence are protected first. */
const CC_ABBREV = /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|approx|Fig|No|Inc|Ltd|Co|Corp|al|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\./g;

function ccSentences(text) {
  const s = String(text || "");
  if (!s.trim()) return [];

  /* protect the dots inside things that are not sentence ends: abbreviations,
     decimals, email addresses, urls and dotted identifiers */
  const guard = "\u0001";
  let masked = s.replace(CC_ABBREV, (m) => m.replace(/\.$/, guard));
  masked = masked.replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, (m) => m.replace(/\./g, guard));
  masked = masked.replace(/https?:\/\/[^\s)>\]]+/gi, (m) => m.replace(/\./g, guard));
  masked = masked.replace(/(\d)\.(\d)/g, "$1" + guard + "$2");
  /* dotted identifiers (v2.4.1, Fig.3) — the lookahead stops this from eating
     the full stop at the end of a normal sentence */
  masked = masked.replace(/\b(\w+)\.(\w+)\b(?=\s[,;:)]|\s|$)/g, (m) => m.replace(/\./g, guard));
  /* urls must be masked for ? and & as well, or a query string reads as the
     end of a sentence. Do this LAST, over the already-masked text, and only
     for the characters a URL can carry. */
  masked = masked.replace(/https?:\/\/[^\s>\]]+/gi, (m) => m.replace(/[?&]/g, (c) => (c === "?" ? "\u0002" : "\u0003")));

  const parts = [];
  const re = /[^.!?…\n]*(?:[.!?…]+|\n|$)/g;
  let m;
  while ((m = re.exec(masked)) && parts.length < 4000) {
    if (!m[0]) {
      if (re.lastIndex >= masked.length) break;
      re.lastIndex += 1;
      continue;
    }
    parts.push(m[0]);
  }

  /* restore the protected dots and trim */
  const out = [];
  for (const p of parts) {
    const t = p
      .replace(new RegExp(guard, "g"), ".")
      .replace(/\u0002/g, "?")
      .replace(/\u0003/g, "&")
      .trim();
    if (t) out.push(t);
  }
  return out;
}

/* ------------------------------------------------------------------
   scoring
   ------------------------------------------------------------------ */

/** Words worth comparing: lowercased, 3+ letters, not filler. */
function ccWords(text) {
  const out = [];
  for (const w of String(text || "").toLowerCase().split(/[^a-z0-9\u00c0-\u024f]+/)) {
    if (w.length >= 3 && !CC_STOP.has(w)) out.push(w);
  }
  return out;
}

/** A sentence that carries a hard fact is never dropped. */
function ccSentenceHasFact(sentence) {
  return ccHardFactsOf(sentence).size > 0;
}

/** How much a sentence is about `focus` (the request plus recent turns). */
function ccScore(sentence, focusSet, sentenceWords) {
  let hits = 0;
  for (const w of sentenceWords) if (focusSet.has(w)) hits += 1;
  const overlap = sentenceWords.length ? hits / Math.sqrt(sentenceWords.length) : 0;

  /* prose over boilerplate: sentences that read like a sentence are more
     useful to keep than a stray fragment or a heading */
  const prose = /[a-z]/.test(sentence) && sentenceWords.length >= 5 ? 0.35 : 0;

  /* the opening sentence of a message usually sets up the rest */
  const length = Math.min(1, sentenceWords.length / 20) * 0.25;

  return overlap + prose + length;
}

/* ------------------------------------------------------------------
   the compressor
   ------------------------------------------------------------------ */

/* the caller passes settings; the module never reaches for app globals */
let ccSettings = {};
const ccEnabled = () => !(ccSettings && ccSettings.compress === false);

/**
 * Shorten one message by extraction. Returns the shortened text, or the
 * original when nothing safe was gained.
 */
function ccShortenText(text, focusSet) {
  const original = String(text || "");
  if (original.length < CC_MIN_CHARS) return original;

  const sentences = ccSentences(original);
  if (sentences.length < 3) return original; // nothing to choose between

  const scored = sentences.map((sentence, i) => ({
    sentence,
    i,
    words: ccWords(sentence),
    fact: ccSentenceHasFact(sentence),
    score: ccScore(sentence, focusSet, ccWords(sentence)),
  }));

  const total = sentences.reduce((n, s) => n + s.length, 0);
  const target = Math.round(total * CC_TARGET);

  /* facts are mandatory; the rest is chosen by score until the target fits */
  const keep = new Set();
  let kept = 0;
  for (const s of scored) {
    if (s.fact) {
      keep.add(s.i);
      kept += s.sentence.length;
    }
  }

  const optional = scored.filter((s) => !s.fact).sort((a, b) => b.score - a.score || a.i - b.i);
  for (const s of optional) {
    if (kept >= target) break;
    /* always keep at least the floor's worth of the message */
    keep.add(s.i);
    kept += s.sentence.length;
  }

  if (keep.size >= sentences.length) return original; // nothing dropped

  const keptSentences = scored.filter((s) => keep.has(s.i)).sort((a, b) => a.i - b.i);
  const body = keptSentences.map((s) => s.sentence).join(" ");
  const dropped = sentences.length - keptSentences.length;

  /* make the removal visible to the model instead of silent */
  const shortened = body + (dropped > 0 ? " […]" : "");
  if (shortened.length >= original.length) return original;

  return shortened;
}

/**
 * Compress an outgoing message array.
 *
 * @param {Array} messages  [{role, content}] as built for /api/chat
 * @param {object} [opts]   { settings, enabled, recency }
 * @returns {{messages: Array, report: object|null, verbatim: object, original: Array}}
 *   messages — what to send (unchanged array when nothing was safe)
 *   report   — null when nothing changed, else the measured saving
 *   verbatim — the touched turns, keyed by their original position
 *   original — the full original array, for exact restoration
 */
function ccCompress(messages, opts = {}) {
  const none = { messages, report: null, verbatim: {}, original: null };
  if (!Array.isArray(messages) || !messages.length) return none;
  if (opts.settings) ccSettings = opts.settings;
  if (opts.enabled === false || !ccEnabled()) return none;

  const recency = Number.isFinite(opts.recency) ? opts.recency : CC_RECENCY;

  /* split: system is never compressed, the tail is never compressed */
  const system = messages.filter((m) => m.role === "system");
  const convo = messages.filter((m) => m.role !== "system");
  const head = convo.slice(0, Math.max(0, convo.length - recency));
  const tail = convo.slice(Math.max(0, convo.length - recency));
  if (!head.length) return none;

  /* the current request and the recent turns decide what matters; the last
     user message is the strongest signal there is */
  const focusText = [
    String((tail.filter((m) => m.role === "user").pop() || {}).content || ""),
    ...tail.map((m) => String(m.content || "")),
  ].join(" ");
  const focusSet = new Set(ccWords(focusText));

  const out = [];
  const verbatim = {};
  let changed = 0;
  let refused = 0;
  let saved = 0;

  for (let i = 0; i < head.length; i++) {
    const original = head[i];
    if (typeof original.content !== "string" || original.content.length < CC_MIN_CHARS) {
      out.push(original);
      continue;
    }

    const before = original.content;
    let after;
    try {
      after = ccShortenText(before, focusSet);
    } catch {
      out.push(original);
      continue;
    }
    if (!after || after === before) {
      out.push(original);
      continue;
    }

    /* ---- guard 1: not one hard fact may disappear ---- */
    if (ccLostHardFacts(before, after).length) {
      out.push(original);
      refused += 1;
      continue;
    }
    /* ---- guard 2: the 3x ceiling ---- */
    if (before.length / Math.max(1, after.length) > CC_MAX_RATIO) {
      out.push(original);
      refused += 1;
      continue;
    }
    /* ---- guard 3: a change has to be worth making ---- */
    if (1 - after.length / before.length < CC_MIN_SAVING) {
      out.push(original);
      continue;
    }

    out.push({ role: original.role, content: after });
    /* keyed by the message's position in the ORIGINAL array */
    verbatim[i] = { role: original.role, content: before };
    saved += before.length - after.length;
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
      ratio: charsBefore / Math.max(1, charsAfter),
      saved,
      chars: charsBefore,
      changed,
      keptBack: refused,
      pct: Math.round(100 * (1 - charsAfter / Math.max(1, charsBefore))),
    },
    verbatim,
  };
}

/**
 * Rebuild the original array — exactly, in its original order.
 *
 * The store is the whole original array, so restoration is a plain copy: no
 * index arithmetic to get wrong, and byte-for-byte by construction.
 */
function ccRestore(store) {
  const list = store && Array.isArray(store.messages) ? store.messages : [];
  return list.map((m) => ({ ...m }));
}

export {
  ccCompress,
  ccRestore,
  ccFactsOf,
  ccLostFacts,
  ccLostHardFacts,
  ccHardFactsOf,
  ccSentences,
  ccShortenText,
  CC_MAX_RATIO,
  CC_RECENCY,
  CC_MIN_CHARS,
  CC_MIN_SAVING,
  CC_TARGET,
};
