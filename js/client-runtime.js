/* Browser-owned credentials, IndexedDB state and direct provider transport.
   Classic script so onboarding can still explain limitations on file://. */
(() => {
  'use strict';
  const RUNTIME_URL = document.currentScript?.src || document.querySelector('script[src$="client-runtime.js"]')?.src || new URL('js/client-runtime.js', window.location.href).href;
  const streamModule = () => import(new URL('./rag-stream.js', RUNTIME_URL).href);
  const PROVIDERS = {
    openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', url: 'https://openrouter.ai/keys' },
    groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1', url: 'https://console.groq.com/keys' },
    gemini: { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', url: 'https://aistudio.google.com/apikey' },
  };
  // Only OpenRouter exposes a free suffix. Other providers use account-level tiers.
  function isFreeModel(model) {
    return model.provider === 'openrouter' ? String(model.remoteId || '').endsWith(':free') : Boolean(PROVIDERS[model.provider]);
  }
  const eligibleModels = () => configured().freeModelsOnly === false ? models : models.filter(isFreeModel);
  const nativeFetch = window.fetch.bind(window);
  const CACHE_KEY = 'openchat.modelCatalog.v1';
  let refreshing = null, refreshed = false;
  let models = [];
  try { const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || '{}'); if (Array.isArray(cached.models)) models = cached.models.filter(m => PROVIDERS[m.provider] && typeof m.remoteId === 'string' && m.id === m.provider + '::' + m.remoteId); } catch {}
  let configured = () => ({}), writeQueue = Promise.resolve();
  const emit = text => {
    let status = document.getElementById('providerStatus');
    const host = document.querySelector('.composer-meta');
    if (!status && host) { status = document.createElement('div'); status.id = 'providerStatus'; status.setAttribute('role', 'status'); host.appendChild(status); }
    if (status) status.textContent = text;
    window.dispatchEvent(new CustomEvent('provider-status', { detail: text }));
  };
  const keys = () => { try { return JSON.parse(localStorage.getItem('openchat.keys') || '{}'); } catch { return {}; } };
  const valid = value => typeof value === 'string' && /^\S{12,}$/.test(value);
  const ready = () => Object.keys(PROVIDERS).every(p => valid(keys()[p]));
  function saveKeys(value) {
    const clean = {};
    for (const p of Object.keys(PROVIDERS)) { if (!valid(value[p]?.trim())) throw new Error('Enter a key (at least 12 non-space characters) for ' + PROVIDERS[p].name); clean[p] = value[p].trim(); }
    localStorage.setItem('openchat.keys', JSON.stringify(clean)); models = []; refreshed = false; refreshing = null;
    localStorage.removeItem(CACHE_KEY);
    window.dispatchEvent(new Event('provider-keys-changed'));
  }
  let opening;
  function database() {
    if (opening) return opening;
    opening = new Promise((resolve, reject) => {
      const r = indexedDB.open('openchat-rag', 2);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains('chunks')) db.createObjectStore('chunks', { keyPath: 'id' }).createIndex('fileId', 'fileId');
        if (!db.objectStoreNames.contains('files')) db.createObjectStore('files', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('state')) db.createObjectStore('state');
      };
      r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); opening = null; }; resolve(r.result); };
      r.onerror = () => { opening = null; reject(r.error); };
      r.onblocked = () => { opening = null; reject(new Error('Close other OpenChat tabs to upgrade storage.')); };
    });
    return opening;
  }
  async function loadState() {
    const db = await database();
    return new Promise((resolve, reject) => {
      const r = db.transaction('state').objectStore('state').get('app');
      r.onsuccess = () => resolve(r.result || null); r.onerror = () => reject(r.error);
    });
  }
  function saveState(state) {
    const snapshot = JSON.parse(JSON.stringify(state));
    writeQueue = writeQueue.catch(() => {}).then(async () => {
      const db = await database();
      await new Promise((resolve, reject) => {
        const tx = db.transaction('state', 'readwrite'); tx.objectStore('state').put(snapshot, 'app');
        tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error);
      });
    });
    return writeQueue;
  }
  async function clearState() {
    await writeQueue.catch(() => {});
    const db = await database();
    await new Promise((resolve, reject) => { const tx = db.transaction('state', 'readwrite'); tx.objectStore('state').delete('app'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); });
  }
  async function catalog() {
    if (!refreshed && !refreshing) refreshing = refreshCatalog().finally(() => { refreshing = null; });
    if (models.length) return models;
    if (refreshing) await refreshing;
    return models;
  }
  async function refreshCatalog() {
    const credentials = JSON.stringify(keys());
    const result = [], failures = [];

    await Promise.all(Object.entries(PROVIDERS).map(async ([provider, p]) => {
      const key = keys()[provider]; if (!valid(key)) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 15000);
        const entries = [];
        try {
          let page = '';
          do {
            const url = provider === 'gemini' ? 'https://generativelanguage.googleapis.com/v1beta/models' + (page ? '?pageToken=' + encodeURIComponent(page) : '') : p.base + '/models';
            const response = await nativeFetch(url, { headers: provider === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: 'Bearer ' + key }, signal: controller.signal });
            if (!response.ok) throw new Error(String(response.status));
            const data = await response.json();
            entries.push(...(provider === 'gemini' ? data.models || [] : data.data || []));
            page = provider === 'gemini' ? data.nextPageToken || '' : '';
          } while (page);
        } finally { clearTimeout(timer); }
        for (const m of entries) {
          const id = provider === 'gemini' ? m.name : m.id;
          if (typeof id !== 'string') continue;
          const remoteId = provider === 'gemini' ? id.replace(/^models\//, '') : id;
          const knownContext = provider === 'gemini' && remoteId === 'gemini-2.5-flash' ? 1000000 : 8192;
          const friendly = remoteId === 'llama-3.1-8b-instant' ? 'Llama 3.1 8B' : remoteId === 'gemini-2.5-flash' ? 'Gemini 2.5 Flash' : remoteId;
          result.push({ id: provider + '::' + remoteId, remoteId, provider, name: (m.displayName || (provider !== 'gemini' && m.name) || friendly) + ' (' + p.name + ')',
            ctx: Number(m.context_length || m.context_window || m.inputTokenLimit || knownContext), maxOutput: Number(m.top_provider?.max_completion_tokens || 2048),
            vision: (m.architecture?.input_modalities || []).includes('image'), tools: false });
        }
      } catch { failures.push(p.name); }
    }));
    if (credentials !== JSON.stringify(keys())) return models;
    for (const old of models) if (failures.includes(PROVIDERS[old.provider].name)) result.push(old);
    refreshed = true;
    models = result.sort((a, b) => a.id.localeCompare(b.id));
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ models, updatedAt: Date.now() })); } catch {}
    window.dispatchEvent(new CustomEvent('provider-models-updated', { detail: models }));
    if (failures.length) emit('Could not load models from ' + failures.join(', ') + '. Check keys, network and browser CORS support.');
    return models;
  }
  function choose(query = '', size = 0) {
    const candidates = eligibleModels();
    if (!candidates.length) return null;
    if (size > 50000) {
      const gemini = candidates.find(m => m.provider === 'gemini' && m.remoteId === 'gemini-2.5-flash' && m.ctx >= size);
      return gemini || candidates.reduce((a, b) => a.ctx >= b.ctx ? a : b);
    }
    return candidates.find(m => m.provider === 'groq' && m.remoteId === 'llama-3.1-8b-instant') ||
      candidates.find(m => m.provider === 'groq' && /8b|instant/i.test(m.remoteId)) ||
      candidates.find(m => m.provider === 'groq') || candidates[0];
  }
  async function providerError(response, provider) {
    let detail = await response.text().catch(() => '');
    try { const data = JSON.parse(detail); detail = data.error?.message || data.message || data.error || detail; } catch {}
    detail = String(detail).slice(0, 800);
    for (const key of Object.values(keys())) if (valid(key)) detail = detail.split(key).join('[redacted]');
    return Response.json({ message: PROVIDERS[provider].name + ' HTTP ' + response.status, detail },
      { status: response.status, headers: response.headers });
  }
  async function chat(payload, signal) {
    if (!ready()) { showKeys(); return Response.json({ error: 'keys_required', message: 'Add all three provider keys before sending.' }, { status: 401 }); }
    // Freeze the full caller-built turn (system prompt, evidence and history)
    // before any await. Every provider receives an identical message snapshot.
    const sharedMessages = JSON.stringify(payload.messages || []);
    await catalog();
    const settings = configured();
    const savedId = settings.modelId ?? settings.model;
    const isAuto = settings.autoModel ?? settings.isAuto ?? !savedId;
    const requested = (payload.extraction || payload.synthesis) && payload.pipelineModel ? payload.pipelineModel : !isAuto && savedId ? savedId : payload.models?.[0] || payload.model;
    const selected = models.find(m => m.id === requested || (m.provider === 'openrouter' && m.remoteId === requested));
    // A manual selection is never silently replaced before it has been tried.
    let primary = selected;
    if (!primary && !isAuto && (requested || savedId)) {
      const id = requested || savedId, parts = id.split('::');
      primary = { id, provider: parts.length > 1 ? parts[0] : 'openrouter', remoteId: parts.length > 1 ? parts.slice(1).join('::') : id, ctx: 8192 };
    }
    if (primary && settings.freeModelsOnly !== false && !isFreeModel(primary)) return Response.json({ message: 'Selected model is not in the free-tier list. Choose a free model or turn off Show Free Models Only.' }, { status: 400 });
    if (!primary) primary = choose(JSON.stringify(payload.messages), Math.ceil(JSON.stringify(payload.messages).length / 3));
    if (!primary || !PROVIDERS[primary.provider]) return Response.json({ message: 'No usable models. Update your keys and reload the model list.' }, { status: 503 });
    const needed = new TextEncoder().encode(JSON.stringify(payload.messages)).length + Math.min(payload.max_tokens || 2048, 2048);
    const hasImages = payload.messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === 'image_url'));
    const chain = [primary];
    for (const provider of ['openrouter', 'groq', 'gemini']) {
      if (provider === primary.provider || (payload.extraction && payload.pipelineSingle)) continue;
      const compatible = eligibleModels().filter(m => m.provider === provider && m.ctx >= needed && (!hasImages || m.vision));
      const preferred = provider === 'groq' ? 'llama-3.1-8b-instant' : provider === 'gemini' ? 'gemini-2.5-flash' : '';
      const candidate = compatible.find(m => m.remoteId === preferred) || compatible[0];
      if (candidate) chain.push(candidate);
    }
    let last, previous, previousProvider;
    const failures = [];
    let retryAfter = 0;
    for (const model of chain) {
      signal?.throwIfAborted();
      if (previous) console.log(`Switching from ${previousProvider} to ${PROVIDERS[model.provider].name} due to: ${failures.at(-1)}`);
      emit((previous ? previous + ' Switched to ' + PROVIDERS[model.provider].name + '. ' : '') + (isAuto ? 'Auto-selected: ' + model.name + ' · ' : '') + 'Connected via ' + PROVIDERS[model.provider].name);
      try {
        const body = { messages: JSON.parse(sharedMessages), stream: true, temperature: payload.temperature ?? 0.7,
          max_tokens: Math.min(payload.max_tokens || 2048, model.maxOutput || 2048) };
        if (model.provider === 'gemini') body.messages = (await streamModule()).geminiMessages(body.messages);
        if (model.provider === 'openrouter') body.models = [model.remoteId]; else body.model = model.remoteId;
        const response = await nativeFetch(PROVIDERS[model.provider].base + '/chat/completions', {
          method: 'POST', headers: { 'content-type': 'application/json', Authorization: 'Bearer ' + keys()[model.provider] }, body: JSON.stringify(body), signal,
        });
        if (last) await last.body?.cancel().catch(() => {});
        if (response.ok) {
          const headers = new Headers(response.headers); headers.set('x-openchat-model', model.id);
          if (payload.extraction || payload.agent) {
            // Fact streams are small: validate/buffer them before committing so a
            // mid-stream error can retry this SAME chunk on the next provider.
            let text;
            try { text = await (await streamModule()).readCompletion(response.body); }
            catch (error) { await response.body?.cancel().catch(() => {}); throw error; }
            const frame = { model: model.id, choices: [{ delta: { content: text }, finish_reason: 'stop' }] };
            headers.delete('content-length'); headers.delete('content-encoding'); headers.set('content-type', 'text/event-stream');
            return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n', { headers });
          }
          return new Response(response.body, { status: response.status, headers });
        }
        previousProvider = PROVIDERS[model.provider].name;
        previous = PROVIDERS[model.provider].name + (response.status === 429 ? ' limit hit.' : ' request failed.');
        console.warn(PROVIDERS[model.provider].name + ' HTTP ' + response.status + '; trying next provider.');
        const retry = response.headers.get('retry-after');
        const delay = retry && (/^\d+(\.\d+)?$/.test(retry) ? Number(retry) : (Date.parse(retry) - Date.now()) / 1000);
        if (delay > retryAfter) retryAfter = delay;
        failures.push(PROVIDERS[model.provider].name + ' HTTP ' + response.status);
        last = await providerError(response, model.provider);
      } catch (error) {
        if (signal?.aborted) throw error;
        previousProvider = PROVIDERS[model.provider].name;
        previous = PROVIDERS[model.provider].name + ' connection or stream failed.';
        failures.push(PROVIDERS[model.provider].name + (error.status ? ' stream HTTP ' + error.status : ' connection/incomplete stream failure'));
        console.warn(previous + ' Trying next provider.');
        last = Response.json({ message: 'Provider connection failed. Check browser CORS support and your connection.' }, { status: 502 });
      }
    }
    await last?.body?.cancel().catch(() => {});
    return Response.json({ message: 'All compatible API providers failed. ' + failures.join('; ') + '. Please try again later or check provider keys and availability.' }, { status: 503, headers: retryAfter ? { 'retry-after': String(Math.ceil(retryAfter)) } : {} });
  }
  async function request(url, options = {}) {
    const path = String(url);
    if (path === '/api/chat') return chat(JSON.parse(options.body || '{}'), options.signal);
    if (path === '/api/models') return Response.json({ models: await catalog() });
    if (path === '/api/health') return Response.json({ key: ready() });
    if (path.startsWith('/api/websearch/')) return Response.json({ enabled: false, available: false });
    if (path.startsWith('/api/')) return Response.json({ error: 'unsupported_browser_tool', message: 'This server tool is unavailable in browser-only mode.' }, { status: 501 });
    return nativeFetch(url, options);
  }
  function showKeys() {
    let panel = document.getElementById('providerKeys');
    if (panel) { panel.hidden = false; return; }
    panel = document.createElement('section'); panel.id = 'providerKeys'; panel.className = 'provider-keys';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-labelledby', 'providerKeysTitle');
    panel.innerHTML = '<form><h2 id="providerKeysTitle">Connect your AI providers</h2><p>Keys stay in this browser and go directly to each provider. Browser storage is not encrypted; use trusted devices only. Provider usage may incur charges.</p>' +
      Object.entries(PROVIDERS).map(([id, p]) => '<label>' + p.name + ' API key <a href="' + p.url + '" target="_blank" rel="noopener noreferrer">Get a key</a><input type="password" autocomplete="off" data-provider="' + id + '" aria-label="' + p.name + ' API key"></label>').join('') +
      '<p role="status" id="providerKeysError"></p><button type="submit">Save keys</button> <button type="button" data-close>Browse without sending</button><p>Key format is checked locally; credentials are verified by the provider on use.</p></form>';
    document.body.appendChild(panel);
    for (const input of panel.querySelectorAll('input')) input.value = keys()[input.dataset.provider] || '';
    panel.querySelector('[data-close]').onclick = () => { panel.hidden = true; };
    panel.querySelector('form').onsubmit = event => {
      event.preventDefault();
      try { const value = {}; panel.querySelectorAll('input').forEach(input => { value[input.dataset.provider] = input.value; }); saveKeys(value); panel.remove(); }
      catch (error) { panel.querySelector('#providerKeysError').textContent = error.message; }
    };
  }
  window.OpenChatClient = { request, ready, saveKeys, keys, showKeys, catalog, choose, loadState, saveState, clearState,
    isFreeModel, listModels: eligibleModels, configure: callback => { configured = callback; } };
})();
