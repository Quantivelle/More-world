import { ragMode } from './rag-device.js';
export { ragMode, modeLabel } from './rag-device.js';
export { needsAll } from './rag-core.js';
let worker, sequence = 0;
const pending = new Map();
export function request(type, payload) {
  if (!worker) {
    worker = new Worker(new URL('./rag-worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      if (data.type === 'model-status') {
        window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: data.state, message: data.message } }));
        return;
      }
      const call = pending.get(data.id);
      if (!call) return;
      clearTimeout(call.timer); pending.delete(data.id);
      data.error ? call.reject(new Error(data.error)) : call.resolve(data.result);
    };
    worker.onerror = () => reset(new Error('Local retrieval worker failed'));
    let offline = false;
    try { offline = localStorage.getItem('openchat-rag-offline') === 'true'; } catch { /* storage may be disabled */ }
    worker.postMessage({ id: 0, type: 'configure', payload: { offline, mode: ragMode } });
  }
  return new Promise((resolve, reject) => {
    const id = ++sequence;
    const timer = setTimeout(() => reset(new Error('Local retrieval timed out; retry with fewer files')), 600000);
    pending.set(id, { resolve, reject, timer });
    worker.postMessage({ id, type, payload });
  });
}
function reset(error) {
  window.dispatchEvent(new CustomEvent('rag-model-status', { detail: { state: 'error', message: error.message } }));
  worker?.terminate(); worker = null;
  for (const call of pending.values()) { clearTimeout(call.timer); call.reject(error); }
  pending.clear();
}
