/* ============================================================
   FILE GRAPH — how the attached files relate to each other
   ============================================================

   First-party, MIT, zero dependencies. Pure keyword co-occurrence: no
   embeddings, no model, no WebGL.

   For every file it extracts the keywords that carry meaning (section
   headings, acronyms, capitalised terms, and frequent content words), then
   builds `{ keyword: [file, file] }`. Two files are "related" when they
   share a keyword; the more they share, the closer they are drawn.

   Everything here is synchronous string work and finishes in a few
   milliseconds for a realistic attachment set.
*/

/* words that appear in every document and say nothing about its content */
const FG_STOP = new Set([
  "the","and","for","with","that","this","from","have","will","your","their","there",
  "which","when","what","been","were","they","them","then","than","into","over","also",
  "some","such","only","more","most","other","these","those","each","both","about",
  "not","but","can","may","had","has","was","are","our","you","its","all","any",
  "would","could","should","shall","must","might","does","did","done","being","been",
  "page","pages","section","chapter","figure","table","note","notes","example","see",
  "one","two","three","four","five","six","seven","eight","nine","ten",
  "also","however","therefore","because","while","where","when","whose","upon",
  "may","might","per","via","etc","eg","ie","http","https","www","com","org",
]);

const FG_MIN_WORD = 4;        // ignore words shorter than this
const FG_MAX_KEYWORDS = 18;   // keywords kept per file
const FG_MIN_FILES = 2;       // a graph needs at least two files

/* Files are written in prose, so the same subject shows up as "margin",
   "margins" and "margin's". Without folding those together the graph misses
   the thing the user is looking for: two documents about margins read as
   sharing only the word "enterprise". This is a deliberately small stemmer —
   it only collapses English inflection, and never a word so short that the
   truncation would merge unrelated terms ("cost" stops at "cost"). */
/* Stemming runs per token, and a large attachment set has hundreds of
   thousands of them, so every distinct spelling is computed once. Documents
   repeat their vocabulary heavily, which makes this hit almost every time. */
const FG_STEM_CACHE = new Map();
function fgStem(word) {
  const raw = String(word || "").toLowerCase();
  const hit = FG_STEM_CACHE.get(raw);
  if (hit !== undefined) return hit;
  const out = fgStemUncached(raw);
  if (FG_STEM_CACHE.size < 20000) FG_STEM_CACHE.set(raw, out);
  return out;
}

function fgStemUncached(word) {
  let w = String(word || "").toLowerCase();
  if (w.length <= 4) return w;
  /* -ies -> -y: policies -> policy, studies -> study */
  if (w.endsWith("ies") && w.length > 5) return w.slice(0, -3) + "y";
  /* -es after a sibilant drops two letters: boxes -> box, batches -> batch,
     classes -> class */
  if (/(?:x|z|ch|sh|ss)es$/.test(w)) {
    w = w.slice(0, -2);
  } else if (w.endsWith("ses") && w.length > 5) {
    /* analyses -> analyse -> analysis, the one spelling this needs to keep */
    w = w.slice(0, -1) === "analyse" ? "analysis" : w.slice(0, -2);
  } else if (w.endsWith("s") && !w.endsWith("ss") && !w.endsWith("us") && !w.endsWith("is")) {
    w = w.slice(0, -1);
  }
  const undouble = (t) => (t.length > 3 && /([bdfglmnprt])\1$/.test(t) ? t.slice(0, -1) : t);
  if (w.length > 4 && w.endsWith("ing")) return undouble(w.slice(0, -3));
  if (w.length > 4 && w.endsWith("ed")) return undouble(w.slice(0, -2));
  return w;
}

/* A keyword is a token that reads like content: a heading word, an acronym,
   a capitalised term, or a word that repeats. */
function fgKeywordsOf(text) {
  const s = String(text || "");
  const counts = new Map();
  const bump = (w, weight) => {
    const k = w.toLowerCase();
    if (k.length < FG_MIN_WORD || FG_STOP.has(k)) return;
    counts.set(k, (counts.get(k) || 0) + weight);
  };

  /* frequent content words */
  for (const w of s.split(/[^A-Za-z\u00c0-\u024f]+/)) {
    /* Gate on the STEM, not the spelling: "costs" is five letters but folds to
       four-letter "cost", and gating the raw word let the plural in while the
       singular was excluded — so the pair never met. */
    if (w.length < FG_MIN_WORD) continue;
    const stem = fgStem(w);
    if (stem.length < FG_MIN_WORD) continue;
    bump(stem, 1);
  }

  /* headings and labelled keys count for more — they name the subject */
  const headingRe = /^[ \t]*#{1,6}\s+(.+)$/gm;
  let m;
  while ((m = headingRe.exec(s))) {
    for (const w of m[1].split(/[^A-Za-z\u00c0-\u024f]+/)) if (w.length >= 3) bump(fgStem(w), 6);
  }
  const labelRe = /^[ \t]*([A-Z][\w /&-]{2,40}):/gm;
  while ((m = labelRe.exec(s))) {
    for (const w of m[1].split(/[^A-Za-z\u00c0-\u024f]+/)) if (w.length >= 3) bump(fgStem(w), 5);
  }

  /* acronyms are always subject words */
  const capsRe = /\b[A-Z]{3,}\b/g;
  while ((m = capsRe.exec(s))) bump(m[0], 4);

  /* a word that repeats is more likely to be the subject */
  const out = [];
  for (const [word, weight] of counts) {
    /* a single mention of a long word still counts; one mention of a short
       word does not */
    if (weight < 2 && word.length < 7) continue;
    out.push({ word, weight });
  }
  out.sort((a, b) => b.weight - a.weight || a.word.localeCompare(b.word));
  return out.slice(0, FG_MAX_KEYWORDS).map((x) => x.word);
}

/**
 * Build the relationship map for a set of files.
 *
 * @param {Array<{name:string, text:string}>} files
 * @returns {{keywords: Array, nodes: Array, edges: Array, topics: Array}}
 *   keywords — [{word, files:[name], weight}]  keyword → the files it appears in
 *   nodes    — [{name, keywords:[word], size}]  one per file
 *   edges    — [{a, b, shared:[word], weight}]  two files that share a keyword
 *   topics   — the keywords that tie at least two files together, strongest first
 */
function fgBuild(files) {
  const raw = Array.from(files || []).filter((f) => f && typeof f.text === "string" && f.text.trim());

  /* The same document attached twice is one document. Without this, a
     duplicate produced an edge from a file to itself and a "shared topic"
     between a file and itself — a claim about two documents that were never
     two. Identity is the name plus the text, so two genuinely different
     files that happen to share a name are both kept. */
  /* Identity is name + text: two different files that happen to share a name
     are both kept, while the same document attached twice is one document.
     An unnamed file falls back to a fixed placeholder, so two unnamed
     attachments are compared by their text — identical text is still a
     duplicate, different text is still two documents. */
  const seen = new Set();
  const list = [];
  for (const f of raw) {
    const name = typeof f.name === "string" && f.name.trim() ? f.name : "file";
    const key = name + "\u0000" + f.text;
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(f);
  }

  if (list.length < FG_MIN_FILES) {
    return { keywords: [], nodes: [], edges: [], topics: [], unreadable: [], insufficient: true, duplicates: raw.length - list.length };
  }

  const perFile = list.map((f, i) => ({
    /* an index keeps two same-named-but-different files distinct */
    id: i,
    name: String(f.name || "file"),
    keywords: fgKeywordsOf(f.text),
  }));

  /* keyword → which files contain it (by id: same-named files stay apart) */
  const index = new Map();
  for (const f of perFile) {
    for (const k of f.keywords) {
      if (!index.has(k)) index.set(k, []);
      index.get(k).push(f.id);
    }
  }
  const nameOf = (id) => perFile[id].name;

  /* How strongly a word ties the set together. A word in every file is the
     least specific thing they share — "enterprise" in a set of enterprise
     documents says nothing — while a word in exactly two of five is the pair
     it actually explains. So the strength peaks at two files and decays as
     the word spreads, and it grows with how much each file leans on it. */
  const strengthOf = (ids) => {
    const n = list.length;
    const spread = ids.length / n;               // 0..1, how universal
    const specificity = 1 - Math.abs(ids.length - Math.min(2, n)) / n;
    const focus = ids.reduce((sum, id) => {
      const f = perFile[id];
      const total = f.keywords.length || 1;
      return sum + 1 / total;                    // leaning on fewer keywords = more about each
    }, 0) / Math.max(1, ids.length);
    return Math.round((0.55 * specificity + 0.3 * (1 - spread) + 0.15 * focus) * 1000) / 1000;
  };

  const keywords = [];
  for (const [word, ids] of index) {
    keywords.push({ word, files: ids.map(nameOf), weight: ids.length, strength: ids.length >= 2 ? strengthOf(ids) : 0 });
  }
  keywords.sort((a, b) => b.weight - a.weight || a.word.localeCompare(b.word));

  /* files that share keywords are related; weight = how many they share */
  const edges = [];
  for (let i = 0; i < perFile.length; i++) {
    for (let j = i + 1; j < perFile.length; j++) {
      const a = perFile[i];
      const b = perFile[j];
      const setB = new Set(b.keywords);
      const shared = a.keywords.filter((k) => setB.has(k));
      if (!shared.length) continue;
      edges.push({ a: a.name, b: b.name, aId: a.id, bId: b.id, shared, weight: shared.length });
    }
  }
  /* The lead pair is the one that shares the most *explanatory* topics, not
     merely the most topics: a pair tied by the generic word every file has is
     a weaker claim than a pair tied by the specific ones. Sorting by the
     strength of what they share keeps the headline consistent with the topic
     list underneath it — they used to be ranked by different rules and could
     disagree. */
  /* an index, not a find(): this runs per shared word on every edge, and a
     linear scan there made a 40-file build take 64 ms instead of 40 */
  const strengthByWord = new Map(keywords.map((k) => [k.word, k.strength]));
  const strengthOfWord = (w) => strengthByWord.get(w) || 0;
  edges.sort((x, y) => {
    const sx = x.shared.reduce((n, w) => n + strengthOfWord(w), 0);
    const sy = y.shared.reduce((n, w) => n + strengthOfWord(w), 0);
    return sy - sx || y.weight - x.weight || x.a.localeCompare(y.a) || x.b.localeCompare(y.b);
  });

  const nodes = perFile.map((f) => ({
    name: f.name,
    keywords: f.keywords,
    size: f.keywords.length,
  }));

  /* a topic is a keyword that ties at least two files together. They are
     ordered by how much they actually explain about the set (strength), with
     the raw spread as the tie-break, so the most telling connection is the
     one the user reads first. */
  const topics = keywords
    .filter((k) => k.files.length >= 2)
    .sort((a, b) => b.strength - a.strength || b.weight - a.weight || a.word.localeCompare(b.word));

  /* A file with no keywords is not "unrelated" — it is unread by this
     tokeniser (a script we do not segment, or an image-only extraction).
     The panel must say that instead of claiming the documents disagree. */
  const unreadable = perFile.filter((f) => !f.keywords.length).map((f) => f.name);

  return {
    keywords,
    nodes,
    edges,
    topics,
    unreadable,
    duplicates: raw.length - list.length,
    insufficient: false,
  };
}

export { fgBuild, fgKeywordsOf, fgStem, FG_MIN_FILES };
