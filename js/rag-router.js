import { needsAll } from './rag-core.js';
export const FALLBACK_NOTICE = "Could not verify intent. Using fast search. Toggle 'Read all files' for full synthesis.";
const PROMPT = 'Does the user want a comprehensive analysis/summary of ALL provided files, or are they asking a specific question about a detail? Reply with exactly one word: FULL or SPECIFIC.';

async function classify(query, { model, signal, fetchImpl, timeoutMs }) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  try {
    signal?.throwIfAborted();
    const response = await fetchImpl('/api/chat', {
      method: 'POST', headers: { 'content-type': 'application/json' }, signal: controller.signal,
      body: JSON.stringify({ model, max_tokens: 5, temperature: 0, reasoning: 'off', web: false,
        // Keep this small request on the active model, without a fallback-model chain.
        synthesis: true, intentRouter: true,
        messages: [{ role: 'system', content: PROMPT }, { role: 'user', content: query }],
      }),
    });
    if (!response.ok) { await response.body?.cancel(); throw new Error(`Intent HTTP ${response.status}`); }
    const reader = response.body.getReader(), decoder = new TextDecoder();
    let buffer = '', answer = '', finished = false;
    const line = text => {
      if (!text.startsWith('data:')) return;
      const raw = text.slice(5).trim();
      if (!raw || raw === '[DONE]') return;
      const data = JSON.parse(raw);
      if (data.error) throw new Error('Intent provider error');
      const choice = data.choices?.[0];
      answer += choice?.delta?.content || '';
      if (choice?.finish_reason === 'stop') finished = true;
      if (choice?.finish_reason === 'length') throw new Error('Intent response truncated');
    };
    try {
      for (;;) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value, { stream: !done });
        if (buffer.length > 65536 || answer.length > 64) throw new Error('Invalid intent response');
        const lines = buffer.split('\n'); buffer = lines.pop(); lines.forEach(line);
        if (done) { if (buffer) line(buffer); break; }
      }
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
    const result = answer.trim();
    if (!finished || !['FULL', 'SPECIFIC'].includes(result)) throw new Error('Invalid intent classification');
    return result;
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort); }
}

export async function routeIntent(query, { readAll = false, model, signal, onStatus = () => {},
  notify = () => {}, fetchImpl = fetch, timeoutMs = 12000 } = {}) {
  signal?.throwIfAborted();
  let route;
  if (readAll || needsAll(query)) route = 'FULL';
  else {
    onStatus('Determining best approach...');
    try { route = await classify(query, { model, signal, fetchImpl, timeoutMs }); }
    catch (error) {
      if (signal?.aborted) { onStatus('Intent routing stopped.'); throw error; }
      notify(FALLBACK_NOTICE);
      route = 'SPECIFIC';
    }
  }
  signal?.throwIfAborted();
  onStatus(route === 'FULL' ? 'Deep analysis required. Initiating full context read...' : 'Using fast search...');
  return route;
}
