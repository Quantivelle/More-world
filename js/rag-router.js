import { needsAll, wantsEveryWord } from './rag-core.js';

// Entirely local: routing never consumes an API request or starts a model download.
export async function routeIntent(query, { signal, onStatus = () => {} } = {}) {
  signal?.throwIfAborted();
  const full = wantsEveryWord(query) || needsAll(query);
  onStatus(full ? 'Preparing file synthesis...' : 'Using fast search...');
  return full ? 'FULL' : 'SPECIFIC';
}
export { wantsEveryWord } from './rag-core.js';
