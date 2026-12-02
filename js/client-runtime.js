/* Browser-owned credentials, IndexedDB state and direct provider transport.
   Classic script so onboarding can still explain limitations on file://. */
(() => {
  'use strict';
  const RUNTIME_URL = document.currentScript?.src || document.querySelector('script[src$="client-runtime.js"]')?.src || new URL('js/client-runtime.js', window.location.href).href;
  const streamModule = () => import(new URL('./provider-stream.js', RUNTIME_URL).href);
  const PROVIDERS = {
    openrouter: { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', url: 'https://openrouter.ai/keys' },
    groq: { name: 'Groq', base: 'https://api.groq.com/openai/v1', url: 'https://console.groq.com/keys' },
    gemini: { name: 'Google Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai', url: 'https://aistudio.google.com/apikey' },
  };
  // Only OpenRouter exposes a free suffix. Other providers use account-level tiers.
  function isFreeModel(model) {
    return model.provider === 'openrouter' ? String(model.remoteId || '').endsWith(':free') : Boolean(PROVIDERS[model.provider]);
  }
  const eligibleModels = (settings = configured()) => settings.freeModelsOnly === false ? models : models.filter(isFreeModel);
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
    await new Promise((resolve, reject) => { const tx = db.transaction('state', 'readwrite'); tx.objectStore('state').delete('app'); tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error); });
  }
  async function clearRagData() {
    await writeQueue.catch(() => {});
    const db = await database();
    const stores = ['chunks', 'files'].filter(name => db.objectStoreNames.contains(name));
    if (!stores.length) return;
    await new Promise((resolve, reject) => {
      const tx = db.transaction(stores, 'readwrite');
      for (const name of stores) tx.objectStore(name).clear();
      tx.oncomplete = resolve; tx.onerror = tx.onabort = () => reject(tx.error || new Error('Could not clear local retrieval data'));
    });
  }
  function clearProviderData() {
    localStorage.removeItem('openchat.keys');
    localStorage.removeItem(CACHE_KEY);
    models = []; refreshed = false; refreshing = null;
    window.dispatchEvent(new Event('provider-keys-changed'));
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
  function choose(query = '', size = 0, settings = configured()) {
    const candidates = eligibleModels(settings);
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
    // Capture selection along with the turn: changing the picker while the
    // catalog loads must affect the next request, not reroute this one.
    const settings = { ...configured() };
    await catalog();
    const savedId = settings.modelId ?? settings.model;
    const isAuto = settings.autoModel ?? settings.isAuto ?? !savedId;
    const requested = !isAuto && savedId ? savedId : payload.models?.[0] || payload.model;
    const selected = models.find(m => m.id === requested || (m.provider === 'openrouter' && m.remoteId === requested));
    // A manual selection is never silently replaced before it has been tried.
    let primary = selected;
    if (!primary && !isAuto && (requested || savedId)) {
      const id = requested || savedId, parts = id.split('::');
      primary = { id, provider: parts.length > 1 ? parts[0] : 'openrouter', remoteId: parts.length > 1 ? parts.slice(1).join('::') : id, ctx: 8192 };
    }
    if (primary && settings.freeModelsOnly !== false && !isFreeModel(primary)) return Response.json({ message: 'Selected model is not in the free-tier list. Choose a free model or turn off Show Free Models Only.' }, { status: 400 });
    if (!primary) primary = choose(JSON.stringify(payload.messages), Math.ceil(JSON.stringify(payload.messages).length / 3), settings);
    if (!primary || !PROVIDERS[primary.provider]) return Response.json({ message: 'No usable models. Update your keys and reload the model list.' }, { status: 503 });
    const needed = new TextEncoder().encode(JSON.stringify(payload.messages)).length + Math.min(payload.max_tokens || 2048, 2048);
    const hasImages = payload.messages.some(m => Array.isArray(m.content) && m.content.some(p => p.type === 'image_url'));
    const chain = [primary];
    for (const provider of ['openrouter', 'groq', 'gemini']) {
      if (provider === primary.provider) continue;
      const compatible = eligibleModels(settings).filter(m => m.provider === provider && m.ctx >= needed && (!hasImages || m.vision));
      const preferred = provider === 'groq' ? 'llama-3.1-8b-instant' : provider === 'gemini' ? 'gemini-2.5-flash' : '';
      const candidate = compatible.find(m => m.remoteId === preferred) || compatible[0];
      if (candidate) chain.push(candidate);
    }
    let last, previous, previousProvider;
    const failures = [];
    let retryAfter = 0, contextExceeded = false;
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
        const parsedError = await last.clone().json();
        if (/context.{0,40}(length|window|limit|exceed|maximum)|(?:maximum|exceed|too (?:large|long)|limit).{0,40}(?:context|tokens)/i.test(String(parsedError.detail || ''))) contextExceeded = true;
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
    return Response.json({ message: contextExceeded ? 'Model context length exceeded.' : 'All compatible API providers failed. ' + failures.join('; ') + '. Please try again later or check provider keys and availability.' }, { status: 503, headers: retryAfter ? { 'retry-after': String(Math.ceil(retryAfter)) } : {} });
  }
  async function request(url, options = {}) {
    const path = String(url);
    if (path === '/api/chat') return chat(JSON.parse(options.body || '{}'), options.signal);
    if (path === '/api/models') return Response.json({ models: await catalog() });
    if (path === '/api/health') return Response.json({ key: ready() });
    if (path === '/api/websearch' || path.startsWith('/api/websearch/')) return nativeFetch(url, options);
    if (path.startsWith('/api/')) return Response.json({ error: 'unsupported_browser_tool', message: 'This server tool is unavailable in browser-only mode.' }, { status: 501 });
    return nativeFetch(url, options);
  }
  function showKeys() {
    let panel = document.getElementById('providerKeys');
    if (panel) { panel.dispatchEvent(new Event('provider-keys-reopen')); panel.hidden = false; panel.querySelector('input').focus(); return; }
    let previousFocus = document.activeElement;
    panel = document.createElement('section'); panel.id = 'providerKeys'; panel.className = 'provider-keys';
    panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'providerKeysTitle'); panel.setAttribute('aria-describedby', 'providerKeysIntro');
    panel.innerHTML = `<form class="provider-keys__card" novalidate>
      <div class="provider-keys__intro">
        <div class="provider-keys__eyebrow"><span aria-hidden="true">✦</span> YOUR AI WORKSPACE</div>
        <h2 id="providerKeysTitle">Make it yours.<br><em>Connect your AI.</em></h2>
        <p id="providerKeysIntro">Bring your own API keys to access models from three providers, all in one place.</p>
        <div class="provider-keys__guide">
          <div><span>01</span><p><strong>Create your keys</strong><br>Use the links to visit each provider.</p></div>
          <div><span>02</span><p><strong>Add them here</strong><br>All three keys are needed to start chatting.</p></div>
        </div>
        <div class="provider-keys__privacy"><strong>Your keys, your browser</strong><p>Keys are stored in this browser without encryption and sent directly to their respective providers. Use a trusted device. Provider usage may incur charges.</p></div>
      </div>
      <div class="provider-keys__setup">
        <div class="provider-keys__heading"><div><span class="provider-keys__kicker">PROVIDER SETUP</span><h3>API keys</h3></div><button class="provider-keys__close" type="button" data-close aria-label="Close provider setup">×</button></div>
        <p class="provider-keys__description">Paste a key for each provider to enable chat and model fallback.</p>
        <div class="provider-keys__progress"><span id="providerKeysProgress" aria-live="polite"></span><span>Format only · not verified</span></div>
        <div class="provider-keys__fields">${Object.entries(PROVIDERS).map(([id, p], index) => `
          <div class="provider-keys__field">
            <div class="provider-keys__field-head"><label for="provider-key-${id}"><span class="provider-keys__number">0${index + 1}</span>${p.name}</label><a href="${p.url}" target="_blank" rel="noopener noreferrer">Get a key <span aria-hidden="true">↗</span><span class="provider-keys__sr-only"> (opens in a new tab)</span></a></div>
            <div class="provider-keys__input-wrap"><input id="provider-key-${id}" type="password" autocomplete="off" spellcheck="false" data-provider="${id}" placeholder="Paste ${p.name} API key" aria-describedby="provider-key-${id}-status"><button type="button" class="provider-keys__toggle" data-toggle="${id}" aria-label="Show ${p.name} API key" aria-pressed="false">Show</button></div>
            <span class="provider-keys__field-status" id="provider-key-${id}-status"></span>
          </div>`).join('')}</div>
        <p class="provider-keys__error" role="status" id="providerKeysError"></p>
        <button class="provider-keys__submit" type="submit">Save keys &amp; continue <span aria-hidden="true">→</span></button>
        <button class="provider-keys__later" type="button" data-close>Browse without sending</button>
        <p class="provider-keys__footnote">Keys are checked for format here; providers verify them when used. You can manage or remove keys in Settings.</p>
      </div>
    </form>`;
    document.body.appendChild(panel);
    const inputs = Array.from(panel.querySelectorAll('input'));
    const update = () => {
      let count = 0;
      for (const input of inputs) {
        const filled = valid(input.value.trim());
        if (filled) count++;
        panel.querySelector('#' + input.id + '-status').textContent = filled ? 'Format looks ready' : input.value ? 'At least 12 non-space characters' : 'Not added yet';
      }
      panel.querySelector('#providerKeysProgress').textContent = count + ' of 3 keys ready';
    };
    for (const input of inputs) { input.value = keys()[input.dataset.provider] || ''; input.addEventListener('input', update); }
    update();
    const close = remove => {
      for (const input of inputs) input.type = 'password';
      for (const button of panel.querySelectorAll('[data-toggle]')) {
        button.textContent = 'Show'; button.setAttribute('aria-pressed', 'false');
        button.setAttribute('aria-label', 'Show ' + PROVIDERS[button.dataset.toggle].name + ' API key');
      }
      if (remove) panel.remove(); else panel.hidden = true;
      if (previousFocus && previousFocus.isConnected) previousFocus.focus();
    };
    panel.querySelectorAll('[data-close]').forEach(button => { button.onclick = () => close(false); });
    panel.querySelectorAll('[data-toggle]').forEach(button => { button.onclick = () => {
      const input = panel.querySelector('#provider-key-' + button.dataset.toggle);
      const show = input.type === 'password'; input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Hide' : 'Show'; button.setAttribute('aria-pressed', String(show));
      button.setAttribute('aria-label', (show ? 'Hide ' : 'Show ') + PROVIDERS[button.dataset.toggle].name + ' API key');
    }; });
    panel.addEventListener('provider-keys-reopen', () => { previousFocus = document.activeElement; });
    panel.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); close(false); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(panel.querySelectorAll('a[href], button, input'));
      const first = controls[0], last = controls[controls.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    panel.querySelector('form').onsubmit = event => {
      event.preventDefault();
      try { const value = {}; inputs.forEach(input => { value[input.dataset.provider] = input.value; }); saveKeys(value); close(true); }
      catch (error) {
        const invalid = inputs.find(input => !valid(input.value.trim()));
        panel.querySelector('#providerKeysError').textContent = invalid ? 'Enter a key with at least 12 non-space characters for ' + PROVIDERS[invalid.dataset.provider].name + '.' : 'Could not save keys in browser storage. Check your storage permissions and try again.';
        if (invalid) invalid.focus();
      }
    };
    inputs[0].focus();
  }
  window.OpenChatClient = { request, ready, saveKeys, clearProviderData, keys, showKeys, catalog, choose, loadState, saveState, clearState, clearRagData,
    isFreeModel, listModels: eligibleModels, configure: callback => { configured = callback; } };
})();
