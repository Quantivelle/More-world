import { needsAll, wantsEveryWord } from './rag-core.js';

// Entirely local: routing never consumes an API request or starts a model download.
export async function routeIntent(query, { readAll = false, signal, onStatus = () => {} } = {}) {
  signal?.throwIfAborted();
  const full = readAll || wantsEveryWord(query) || needsAll(query);
  onStatus(full ? 'Preparing file synthesis...' : 'Using fast search...');
  return full ? 'FULL' : 'SPECIFIC';
}
export { wantsEveryWord } from './rag-core.js';
