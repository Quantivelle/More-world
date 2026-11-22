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
    if (w.length >= FG_MIN_WORD) bump(w, 1);
  }

  /* headings and labelled keys count for more — they name the subject */
  const headingRe = /^[ \t]*#{1,6}\s+(.+)$/gm;
  let m;
  while ((m = headingRe.exec(s))) {
    for (const w of m[1].split(/[^A-Za-z\u00c0-\u024f]+/)) if (w.length >= 3) bump(w, 6);
  }
  const labelRe = /^[ \t]*([A-Z][\w /&-]{2,40}):/gm;
  while ((m = labelRe.exec(s))) {
    for (const w of m[1].split(/[^A-Za-z\u00c0-\u024f]+/)) if (w.length >= 3) bump(w, 5);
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

  const keywords = [];
  for (const [word, ids] of index) {
    keywords.push({ word, files: ids.map(nameOf), weight: ids.length });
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
  edges.sort((x, y) => y.weight - x.weight);

  const nodes = perFile.map((f) => ({
    name: f.name,
    keywords: f.keywords,
    size: f.keywords.length,
  }));

  /* a topic is a keyword that ties at least two files together */
  const topics = keywords.filter((k) => k.files.length >= 2);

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

export { fgBuild, fgKeywordsOf, FG_MIN_FILES };
