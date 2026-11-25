import { ragMode as initialMode } from './rag-device.js';
export let ragMode = initialMode;
export let modeLabel = ragMode === 'semantic' ? 'Semantic Search' : 'Keyword Search';
export { needsAll } from './rag-core.js';
let worker, sequence = 0;
const pending = new Map();
export function request(type, payload, { signal } = {}) {
  if (signal?.aborted) return Promise.reject(new DOMException('Stopped', 'AbortError'));
  if (!worker) {
    worker = new Worker(new URL('./rag-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'mode-change') {
        ragMode = data.mode; modeLabel = 'Keyword Search';
        window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: 'ready', message: data.message } }));
        return;
      }
      if (data.type === 'model-status') {
        window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: data.state, message: data.message } }));
        return;
      }
      const call = pending.get(data.id);
      if (!call) return;
      clearTimeout(call.timer); call.cleanup(); pending.delete(data.id);
      if (data.error) {
        const message = `Local ${call.type} failed: ${data.error}`;
        window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: 'error', message } }));
        call.reject(new Error(message));
      } else call.resolve(data.result);
    };
    worker.onerror = () => reset(new Error('Local retrieval worker failed'));
    let offline = false;
    try { offline = localStorage.getItem('openchat-rag-offline') === 'true'; } catch { /* storage may be disabled */ }
    worker.postMessage({ id: 0, type: 'configure', payload: { offline, mode: ragMode } });
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => reset(new Error('Local retrieval timed out; retry with fewer files')), 600000);
    const abort = () => reset(new DOMException('Local retrieval stopped', 'AbortError'));
    const cleanup = () => signal?.removeEventListener('abort', abort);
    pending.set(id, { resolve, reject, timer, cleanup, type });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) return abort();
    try { worker.postMessage({ id, type, payload }); } catch (error) { reset(error); }
  });
}
function reset(error) {
  window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: 'error', message: error.message } }));
  worker?.terminate(); worker = null;
  for (const call of pending.values()) { clearTimeout(call.timer); call.cleanup(); call.reject(error); }
  pending.clear();
}
