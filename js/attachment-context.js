// Helpers for sending extracted attachment text without a retrieval pipeline.
// The byte estimate is deliberately conservative: model tokenizers differ.
export const FILE_TOO_LARGE = 'This file is too large for the current model. Please upload a smaller file or switch to a model with a larger context window.';

export function attachmentText(files) {
  return (files || []).map(file => {
    if (file.incomplete || typeof file.text !== 'string') throw new Error('The complete text of ' + (file.name || 'this file') + ' is unavailable. Please reattach the file.');
    const name = String(file.name || 'Attachment').replace(/[\r\n\x00-\x1f\x7f]/g, ' ');
    return `\n\n[Attached File: ${name}]\n${file.text}`;
  }).join('');
}

export function fitsContext(messages, context, outputTokens = 2048) {
  const max = Number(context);
  if (!Number.isFinite(max) || max <= 0) return false;
  const bytes = new TextEncoder().encode(JSON.stringify(messages)).byteLength;
  return bytes + Math.min(outputTokens, 2048) <= max;
}

// Read-only compatibility for text saved by older versions. Do not delete or
// upgrade this database: its state store also contains the user's chat history.
export async function readLegacySource(source, context, indexedDb = globalThis.indexedDB) {
  if (source.incomplete) throw new Error('The saved file was incomplete. Please reattach it.');
  if (Number(source.chars) > Number(context)) throw new Error(FILE_TOO_LARGE);
  if (!indexedDb || !source.sourceId) throw new Error('The original attachment is unavailable. Please reattach it.');
  const db = await new Promise((resolve, reject) => {
    const request = indexedDb.open('openchat-rag', 2);
    request.onupgradeneeded = () => request.transaction.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('The original attachment is unavailable. Please reattach it.'));
    request.onblocked = () => reject(new Error('Close other OpenChat tabs and try again.'));
  });
  try {
    const get = id => new Promise((resolve, reject) => {
      const request = db.transaction('files').objectStore('files').get(id);
      request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    });
    const record = await get(source.sourceId);
    const segments = Number(record?.segments);
    if (!Number.isSafeInteger(segments) || segments < 0 || segments > Math.ceil(Number(context) / 65536) + 1 || record?.incomplete) throw new Error('The original attachment is unavailable or incomplete. Please reattach it.');
    let text = '';
    for (let index = 0; index < segments; index++) {
      const row = await get(`${source.sourceId}:${index}`);
      if (typeof row?.text !== 'string') throw new Error('The original attachment is incomplete. Please reattach it.');
      text += row.text;
      if (text.length > Number(context)) throw new Error(FILE_TOO_LARGE);
    }
    if (text.length !== Number(record.chars)) throw new Error('The original attachment is incomplete. Please reattach it.');
    return text;
  } finally { db.close(); }
}
