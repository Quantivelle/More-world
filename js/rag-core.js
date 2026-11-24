export const VERSION = 'minilm-l6-v2-q8-500-50-v1';
export function chunkText(text, size = 500, overlap = 50) {
  if (size <= overlap || overlap < 0) throw new Error('Invalid chunk dimensions');
  const chunks = [];
  for (let start = 0; start < text.length;) {
    let end = Math.min(start + size, text.length);
    if (end < text.length) {
      const window = text.slice(start, end);
      const boundary = Math.max(...['.', '?', '!', '\n'].map(c => window.lastIndexOf(c)));
      if (boundary >= size / 2) end = start + boundary + 1;
    }
    chunks.push(text.slice(start, end));
    if (end === text.length) break;
    start = end - overlap;
  }
  return chunks;
}
export function cosine(a, b) {
  let dot = 0, aa = 0, bb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; aa += a[i] ** 2; bb += b[i] ** 2; }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0;
}
export function topK(query, rows, k = 5, threshold = 0.3) {
  return rows.map(row => ({ ...row, score: cosine(query, row.vector) }))
    .filter(row => row.score >= threshold).sort((a, b) => b.score - a.score).slice(0, k);
}
export function needsAll(text) {
  if (/\b(summar(?:ize|ise|y)|compar\w*|overview|report|breakdown|combine|synthesi\w*|read)\b/i.test(text) &&
      /\b(all|every|everything|files|documents|chapters)\b/i.test(text)) return true;
  if (/\b(tell|explain|describe|give)\b.*\beverything\b/i.test(text)) return true;
  return String(text).trim().split(/\s+/u).filter(Boolean).length > 20 &&
    /\b(files?|documents?|all|everything|summary|report|compare)\b/i.test(text);
}
export function wantsEveryWord(text) {
  return /\bread\s+(?:every\s+(?:single\s+)?word|all\s+(?:the\s+)?words)\b/i.test(text);
}
