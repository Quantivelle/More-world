import { needsAll, wantsEveryWord } from './rag-core.js';

// Entirely local: routing never consumes an API request or starts a model download.
export async function routeIntent(query, { signal, onStatus = () => {}, classify } = {}) {
  signal?.throwIfAborted();
  if (classify) {
    onStatus('Classifying file-reading intent...');
    const answer = String(await classify(query, signal)).trim().toUpperCase();
    if (answer !== 'FULL' && answer !== 'SPECIFIC') throw new Error('Intent classifier returned an invalid answer. Please retry.');
    onStatus(answer === 'FULL' ? 'Preparing full file synthesis...' : 'Using fast search...');
    return answer;
  }
  const full = wantsEveryWord(query) || needsAll(query);
  onStatus(full ? 'Preparing file synthesis...' : 'Using fast search...');
  return full ? 'FULL' : 'SPECIFIC';
}
export { wantsEveryWord } from './rag-core.js';
