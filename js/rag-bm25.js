// Zero dependencies, not zero memory: postings grow with the number of indexed terms.
const STOP = new Set('a an and are as at be been being but by can could did do does for from had has have how i if in into is it its me my of on or our s should so than that the their them then there these they this those to us was we were what when where which who why will with would you your'.split(' '));
export function tokenize(text) {
  return (String(text).normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) || [])
    .filter(term => !STOP.has(term));
}
export class BM25 {
  constructor(rows) {
    this.rows = rows;
    this.postings = new Map();
    this.lengths = [];
    let total = 0;
    rows.forEach((row, doc) => {
      const terms = tokenize(row.text);
      this.lengths.push(terms.length); total += terms.length;
      const counts = new Map();
      for (const term of terms) counts.set(term, (counts.get(term) || 0) + 1);
      for (const [term, tf] of counts) {
        if (!this.postings.has(term)) this.postings.set(term, []);
        this.postings.get(term).push([doc, tf]);
      }
    });
    this.average = total / (rows.length || 1) || 1;
  }
  search(query, k = 5) {
    if (k <= 0) return [];
    const scores = new Map();
    for (const term of new Set(tokenize(query))) {
      const hits = this.postings.get(term) || [];
      const idf = Math.log(1 + (this.rows.length - hits.length + 0.5) / (hits.length + 0.5));
      for (const [doc, tf] of hits) {
        const score = idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * this.lengths[doc] / this.average));
        scores.set(doc, (scores.get(doc) || 0) + score);
      }
    }
    return [...scores].sort((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, k)
      .map(([doc, score]) => ({ ...this.rows[doc], score }));
  }
}
