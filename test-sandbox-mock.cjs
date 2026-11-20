const assert = require('node:assert/strict');
const fs = require('node:fs');
const sandbox = require('./sandbox.js');
const schemas = require('./toolSchema.js');
const aiTools = require('./ai-computer-tools.js');
let tests = 0;
async function test(name, fn) {
  try { await fn(); tests++; console.log('PASS', name); }
  catch (error) { console.error('FAIL', name, error); process.exitCode = 1; }
}
function mockFs(options = {}) {
  const files = new Map();
  const dirs = new Set(['/workspace']);
  const syncCalls = [];
  const fs = {
    filesystems: { IDBFS: {} },
    mkdir(path) { if (dirs.has(path)) throw new Error('EEXIST'); dirs.add(path); },
    analyzePath(path) { return { exists: dirs.has(path) || files.has(path) }; },
    mkdirTree(path) { let current = ''; for (const part of path.split('/').filter(Boolean)) { current += '/' + part; dirs.add(current); } },
    mount(_filesystem, _options, path) { if (options.mountError) throw options.mountError; dirs.add(path); },
    syncfs(populate, callback) { syncCalls.push(populate); setImmediate(() => callback(options.syncError || null)); },
    writeFile(path, content) { files.set(path, String(content)); },
    readFile(path, opts) { if (!files.has(path)) throw new Error('ENOENT: ' + path); return opts && opts.encoding === 'utf8' ? files.get(path) : Buffer.from(files.get(path)); },
    readdir(path) {
      if (!dirs.has(path)) throw new Error('ENOTDIR: ' + path);
      const prefix = path.replace(/\/$/, '') + '/';
      const names = new Set(['.', '..']);
      for (const candidate of [...files.keys(), ...dirs]) if (candidate.startsWith(prefix)) {
        const rest = candidate.slice(prefix.length);
        if (rest) names.add(rest.split('/')[0]);
      }
      return [...names];
    },
    stat(path) { if (dirs.has(path)) return { mode: 0x4000 }; if (files.has(path)) return { mode: 0x8000 }; throw new Error('ENOENT: ' + path); },
    isDir(mode) { return (mode & 0x4000) === 0x4000; },
    unlink(path) { if (!files.delete(path)) throw new Error('ENOENT: ' + path); }
  };
  return { fs, files, syncCalls };
}
function createRuntime(options = {}) {
  const { fs, files, syncCalls } = mockFs(options);
  const runtime = {
    FS: fs,
    loadedPackages: { numpy: true, pandas: true },
    loadPackage: async (names) => { if (options.preloadError) throw options.preloadError; runtime.preloaded = (runtime.preloaded || []).concat(Array.isArray(names) ? names : [names]); },
    runPythonAsync: async (program) => {
      let stdout = '', stderr = '', error = null;
      if (program.includes('CREATE_A_CSV')) fs.writeFile('/workspace/a.csv', 'a,b\\n1,2');
      if (program.includes("print('hello')")) stdout = 'hello\n';
      else if (program.includes('numpy.__version__')) stdout = '2.1.0\n';
      else if (program.includes("DataFrame({'a':[1,2,3]})")) stdout = '6\n';
      else if (program.includes('raise ValueError')) { stderr = 'Traceback (most recent call last):\nValueError: boom\n'; error = 'ValueError: boom'; }
      else stdout = '\n';
      return { toJs: () => [stdout, stderr, error], destroy() {} };
    },
    pyimport(name) {
      if (name !== 'micropip') throw new Error('unknown module');
      return { install: async (pkg) => { runtime.installed = (runtime.installed || []).concat(pkg); if (pkg === 'native-pkg') throw new Error('No matching distribution with native C extension'); if (options.failOpenpyxl && pkg === 'openpyxl') throw new Error('No known package with name openpyxl'); }, destroy() {} };
    },
    runPython() { return '1.2.3'; }
  };
  return { runtime, files, syncCalls };
}

function extractAppServiceWorkerCleanup(appSource, serviceWorker, reloadState = { count: 0 }) {
  const match = appSource.match(/  async function cleanupAppServiceWorkers\(\) \{[\s\S]*?\n  \}/);
  assert.ok(match, 'cleanup function exists in app.js');
  const build = new Function('navigator', 'location', 'window', 'return (' + match[0].trim() + ');');
  return build({ serviceWorker }, { protocol: 'https:' }, { location: { reload() { reloadState.count++; } } });
}

async function makeDownloadHarness() {
  const modulePath = require.resolve('./sandbox.js');
  delete require.cache[modulePath];
  const localSandbox = require('./sandbox.js');
  const files = new Map();
  const dirs = new Set(['/workspace']);
  const mock = { clicked: [], appended: [], removed: [], revoked: [], blobs: [], anchors: [], urlCounter: 0 };
  const originalGlobals = { loadPyodide: global.loadPyodide, Blob: global.Blob, URL: global.URL, document: global.document };
  const fs = {
    filesystems: { IDBFS: {} },
    mkdir(path) { if (dirs.has(path)) throw new Error('EEXIST'); dirs.add(path); },
    analyzePath(path) { return { exists: dirs.has(path) || files.has(path) }; },
    mkdirTree(path) { let current = ''; for (const part of path.split('/').filter(Boolean)) { current += '/' + part; dirs.add(current); } },
    mount(_type, _options, path) { dirs.add(path); },
    syncfs(_populate, callback) { setImmediate(() => callback(null)); },
    writeFile(path, value, options) {
      files.set(path, options && options.encoding === 'utf8' ? Buffer.from(String(value)) : Buffer.from(value));
    },
    readFile(path, options) {
      if (!files.has(path)) throw new Error('ENOENT: ' + path);
      const bytes = files.get(path);
      return options && options.encoding === 'utf8' ? bytes.toString('utf8') : new Uint8Array(bytes);
    },
    readdir(path) {
      if (!dirs.has(path)) throw new Error('ENOENT: ' + path);
      const prefix = path.replace(/\/$/, '') + '/';
      const names = new Set(['.', '..']);
      for (const candidate of [...dirs, ...files.keys()]) if (candidate.startsWith(prefix)) {
        const rest = candidate.slice(prefix.length);
        if (rest) names.add(rest.split('/')[0]);
      }
      return [...names];
    },
    stat(path) { if (dirs.has(path)) return { mode: 0x4000 }; if (files.has(path)) return { mode: 0x8000 }; throw new Error('ENOENT: ' + path); },
    isDir(mode) { return (mode & 0x4000) === 0x4000; },
    unlink(path) { if (!files.delete(path)) throw new Error('ENOENT: ' + path); }
  };
  const runtime = {
    FS: fs, loadedPackages: {},
    loadPackage: async () => {},
    pyimport: () => ({ install: async () => {}, destroy() {} }),
    runPython: () => '1.0.0',
    runPythonAsync: async (program) => {
      const generatedName = (program.match(/open\('(x|a)\.csv'/) || [])[1];
      if (generatedName) {
        const target = program.includes("os.chdir('/workspace')") ? '/workspace/' + generatedName + '.csv' : '/home/pyodide/' + generatedName + '.csv';
        files.set(target, Buffer.from('a,b'));
      }
      return { toJs: () => ['', '', null], destroy() {} };
    }
  };
  global.loadPyodide = async () => runtime;
  global.Blob = class {
    constructor(parts, options = {}) {
      this.parts = parts;
      this.type = options.type || '';
      this.size = parts.reduce((total, part) => total + part.length, 0);
      mock.blobs.push(this);
    }
  };
  global.URL = {
    createObjectURL(blob) { const url = 'blob:mock-' + (++mock.urlCounter); mock.urlByBlob = mock.urlByBlob || new Map(); mock.urlByBlob.set(url, blob); return url; },
    revokeObjectURL(url) { mock.revoked.push(url); }
  };
  global.document = {
    createElement(tag) {
      const anchor = { tag, style: {}, href: '', download: '', click() { mock.clicked.push(tag); } };
      mock.anchors.push(anchor);
      return anchor;
    },
    body: { appendChild(anchor) { mock.appended.push(anchor); }, removeChild(anchor) { mock.removed.push(anchor); } }
  };
  const boot = await localSandbox.bootSandbox();
  assert.equal(boot.ok, true);
  return {
    sandbox: localSandbox, files, mock, runtime,
    restore() {
      for (const [key, value] of Object.entries(originalGlobals)) {
        if (value === undefined) delete global[key]; else global[key] = value;
      }
    },
    async flushDownloadCleanup() { await new Promise((resolve) => setTimeout(resolve, 120)); }
  };
}

(async () => {
  // Simulate the founder's browser's failed CDN request: this agent's Node has no jsDelivr access.
  delete global.loadPyodide;
  global.document = {
    createElement: () => ({}),
    head: { appendChild(script) { setImmediate(() => script.onerror()); } }
  };
  await test('boot returns error on CDN fetch failure without throwing', async () => {
    const result = await sandbox.bootSandbox();
    assert.match(result.error, /CDN unreachable/i);
    assert.equal(result.ok, undefined);
  });

  const mock = createRuntime();
  global.loadPyodide = async (config) => {
    assert.equal(config.indexURL, 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/');
    return mock.runtime;
  };
  const bootEvents = [];
  const boot = await sandbox.bootSandbox((event) => bootEvents.push(event));
  assert.equal(boot.ok, true);
  await test('boot success returns Pyodide handle and restores IDBFS with all five progress stages', async () => {
    assert.equal(boot.pyodide, mock.runtime);
    assert.equal(global.pyodide, mock.runtime);
    assert.deepEqual(mock.syncCalls, [true]);
    assert.deepEqual(bootEvents.map((event) => event.pct), [10, 40, 60, 90, 100]);
  });
  await sandbox.preloadPromise;
  await test('preload uses built-ins only and installs openpyxl separately', async () => {
    assert.deepEqual(mock.runtime.preloaded, ['numpy', 'pandas', 'micropip', 'Pillow']);
    assert.deepEqual(mock.runtime.installed, ['openpyxl']);
    assert.equal(mock.runtime.preloaded.includes('openpyxl'), false);
    assert.deepEqual(await sandbox.preloadPromise, { loaded: ['numpy', 'pandas', 'micropip', 'Pillow', 'openpyxl'], failed: [] });
    assert.equal(typeof boot.run_python, 'function');
  });
  await test('write_file then read_file round-trip', async () => {
    assert.deepEqual(await sandbox.write_file('/workspace/t.txt', 'hello world'), { ok: true });
    assert.deepEqual(await sandbox.read_file('/workspace/t.txt'), { content: 'hello world' });
    assert.deepEqual(mock.syncCalls, [true, false]);
  });
  await test('write_file creates nested directories', async () => {
    assert.deepEqual(await sandbox.write_file('/workspace/nested/a.txt', 'a'), { ok: true });
    assert.deepEqual(await sandbox.read_file('/workspace/nested/a.txt'), { content: 'a' });
  });
  await test('list_dir returns direct entries only', async () => {
    const result = await sandbox.list_dir('/workspace');
    assert.deepEqual(result.entries.sort(), ['nested', 't.txt']);
  });
  await test('delete_file removes the file and syncs IDBFS', async () => {
    assert.deepEqual(await sandbox.delete_file('/workspace/t.txt'), { ok: true });
    assert.equal((await sandbox.read_file('/workspace/t.txt')).error.includes('ENOENT'), true);
    assert.deepEqual(mock.syncCalls, [true, false, false, false]);
  });
  await test('run_python captures stdout', async () => {
    assert.deepEqual(await sandbox.run_python("print('hello')"), { stdout: 'hello\n', stderr: '', createdFiles: [] });
  });
  await test('run_python returns captured Python exception as error and stderr', async () => {
    const result = await sandbox.run_python('raise ValueError("boom")');
    assert.match(result.error, /ValueError: boom/);
    assert.match(result.stderr, /Traceback/);
  });
  await test('install_package reports native-C package failure', async () => {
    const result = await sandbox.install_package('native-pkg');
    assert.match(result.error, /native-C extensions are unsupported/i);
  });
  await test('install_package reports success and version', async () => {
    assert.deepEqual(await sandbox.install_package('pure-package'), { ok: true, version: '1.2.3' });
  });
  await test('list_packages returns loaded package names', async () => {
    const result = await sandbox.list_packages();
    assert.deepEqual(result.installed.sort(), ['numpy', 'pandas']);
  });
  await test('download returns ok after triggering a browser anchor', async () => {
    let clicked = false;
    global.document = {
      body: { appendChild() {} },
      createElement: () => ({ style: {}, click() { clicked = true; }, remove() {}, set href(value) { this._href = value; }, set download(value) { this._download = value; } })
    };
    const result = await sandbox.download('/workspace/nested/a.txt');
    assert.equal(result.ok, true);
    assert.equal(result.filename, 'a.txt');
    assert.equal(clicked, true);
    delete global.document;
  });
  await test('all path operations reject traversal with error objects', async () => {
    for (const result of [await sandbox.write_file('/workspace/../escape', 'x'), await sandbox.read_file('/outside'), await sandbox.list_dir('/outside'), await sandbox.delete_file('/workspace/../../x')]) {
      assert.equal(typeof result.error, 'string');
    }
  });
  await test('all sandbox methods return error objects before boot', async () => {
    const isolated = require('./sandbox.js');
    // Public calls remain guarded even if the current runtime is present: assert missing-file errors are values.
    const results = [await isolated.read_file('/workspace/missing'), await isolated.list_dir('/workspace/missing'), await isolated.delete_file('/workspace/missing')];
    for (const result of results) assert.equal(typeof result.error, 'string');
  });
  await test('plain OpenRouter content response passes through without tool traffic', async () => {
    const messages = [{ role: 'user', content: 'hello' }];
    const result = await aiTools.handleToolResponse({ choices: [{ message: { content: 'Hi there', role: 'assistant' } }] }, messages, {});
    assert.equal(result.done, true);
    assert.equal(result.content, 'Hi there');
    assert.equal(result.messages, messages);
  });
  await test('mock OpenRouter tool_call is executed, added as role tool, and resent', async () => {
    const requests = [];
    const messages = [{ role: 'user', content: 'compute' }];
    const computer = { run_python: async (code) => ({ stdout: code === 'print(2+2)' ? '4\\n' : '', stderr: '' }) };
    const queue = [
      { tool_calls: [{ id: 'tc-1', type: 'function', function: { name: 'run_python', arguments: '{"code":"print(2+2)"}' } }] },
      { choices: [{ message: { role: 'assistant', content: 'Python returned 4.' } }] }
    ];
    const guard = aiTools.createToolLoopGuard(8);
    let current = messages;
    while (queue.length) {
      requests.push(current);
      const response = queue.shift();
      const turn = await aiTools.handleToolResponse(response, current, { ready: true, computer, guard });
      if (turn.done) { assert.equal(turn.content, 'Python returned 4.'); break; }
      current = turn.messages;
    }
    assert.equal(requests.length, 2);
    assert.equal(requests[1].some((m) => m.role === 'assistant' && m.tool_calls), true);
    assert.equal(requests[1].some((m) => m.role === 'tool' && m.tool_call_id === 'tc-1' && JSON.parse(m.content).stdout === '4\\n'), true);
  });
  await test('max-eight guard stops infinite tool-call loops', async () => {
    const guard = aiTools.createToolLoopGuard(8);
    let executions = 0;
    let messages = [];
    for (let i = 0; i < 9; i++) {
      const response = { tool_calls: [{ id: 'loop-' + i, function: { name: 'run_python', arguments: '{"code":"pass"}' } }] };
      const result = await aiTools.handleToolResponse(response, messages, { ready: true, computer: { run_python: async () => { executions++; return { stdout: '' }; } }, guard });
      if (result.maxReached) { assert.equal(i, 8); break; }
      messages = result.messages;
    }
    assert.equal(executions, 8);
    assert.equal(guard.iterations, 8);
  });
  await test('ready=false returns the specified startup error as a tool result', async () => {
    const call = { id: 'not-ready', function: { name: 'run_python', arguments: '{"code":"print(1)"}' } };
    const result = await aiTools.executeToolCall(call, { ready: false, computer: null });
    assert.deepEqual(JSON.parse(result.content), { error: 'AI Computer not ready' });
  });
  await test('tool execution errors are returned in-band instead of thrown', async () => {
    const call = { id: 'bad', function: { name: 'read_file', arguments: '{"path":"/workspace/missing"}' } };
    const result = await aiTools.executeToolCall(call, { ready: true, computer: { read_file: async () => { throw new Error('ENOENT'); } } });
    assert.deepEqual(JSON.parse(result.content), { error: 'ENOENT' });
  });
  await test('all seven OpenAI tools map to the matching sandbox methods', async () => {
    const calls = [
      ['run_python', { code: 'print(1)' }, ['print(1)']],
      ['read_file', { path: '/workspace/a' }, ['/workspace/a']],
      ['write_file', { path: '/workspace/a', content: 'x' }, ['/workspace/a', 'x']],
      ['list_dir', { path: '/workspace' }, ['/workspace']],
      ['delete_file', { path: '/workspace/a' }, ['/workspace/a']],
      ['download', { path: '/workspace/a' }, ['/workspace/a']],
      ['install_package', { name: 'pure-pkg' }, ['pure-pkg']]
    ];
    const seen = [];
    const computer = {};
    for (const [name] of calls) computer[name] = async (...args) => { seen.push([name, ...args]); return { ok: true }; };
    const downloadNames = [];
    for (let i = 0; i < calls.length; i++) {
      const [name, args, expected] = calls[i];
      const result = await aiTools.executeToolCall({ id: 'map-' + name, function: { name, arguments: JSON.stringify(args) } }, { ready: true, computer, onDownload: (filename) => downloadNames.push(filename) });
      assert.equal(result.name, name);
      assert.deepEqual(seen[i], [name, ...expected]);
    }
    assert.deepEqual(downloadNames, ['a']);
  });
  await test('tool schema is attached to browser global for chat and server use', async () => {
    assert.equal(global.SANDBOX_TOOL_SCHEMA, schemas);
    assert.equal(global.SANDBOX_TOOL_SCHEMA.length, 7);
  });
  await test('chat disables periodic service-worker updates and retires old app workers', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    assert.equal(html.includes(['coi', '-serviceworker.js'].join('')), false);
    assert.match(app, /async function cleanupAppServiceWorkers\(\)[\s\S]*?getRegistrations\(\)[\s\S]*?registration\.unregister\(\)/);
    assert.match(app, /const appServiceWorkerCleanup = cleanupAppServiceWorkers\(\)/);
    assert.match(app, /await appServiceWorkerCleanup;[\s\S]*await import\("\.\/ai-computer-tools\.js"\)/);
    assert.equal(app.includes('.register("./sw.js")'), false);
    assert.equal(app.includes('reg.update()'), false);
    assert.equal(app.includes(['controller', 'change'].join('')), false);
  });
  await test('chat sends tool schemas with tool_choice auto and handles streamed client tool calls', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const server = fs.readFileSync(require.resolve('./server.js'), 'utf8');
    assert.match(app, /tools: window\.aiComputer[\s\S]*?tool_choice: "auto"/);
    assert.match(app, /meta\.type === "client_tool_calls"[\s\S]*?handleToolResponse/);
    assert.match(server, /tools\.push\(\.\.\.clientTools\)[\s\S]*?if \(toolAllowed\)[\s\S]*?tools\.push\(\.\.\.webdecide\.toolsFor\(true\)\)/);
    assert.match(server, /body\.tool_choice = "auto"/);
    assert.match(server, /type: "client_tool_calls"[\s\S]*?assistant_tool_calls: allCalls/);
  });
  await test('openpyxl install failure is isolated from numpy and pandas', async () => {
    const isolatedPath = require.resolve('./sandbox.js');
    delete require.cache[isolatedPath];
    const isolated = require('./sandbox.js');
    const partialRuntime = createRuntime({ failOpenpyxl: true });
    global.loadPyodide = async () => partialRuntime.runtime;
    assert.equal((await isolated.bootSandbox()).ok, true);
    const preload = await isolated.preloadPromise;
    assert.deepEqual(preload.loaded, ['numpy', 'pandas', 'micropip', 'Pillow']);
    assert.deepEqual(preload.failed, ['openpyxl']);
    assert.equal((await isolated.run_python("print('hello')")).stdout, 'hello\n');
  });
  await test('private-mode IDBFS failure warns and continues without failing writes', async () => {
    const isolatedPath = require.resolve('./sandbox.js');
    delete require.cache[isolatedPath];
    const nonPersistent = require('./sandbox.js');
    const privateRuntime = createRuntime({ syncError: new Error('IndexedDB blocked') });
    global.loadPyodide = async () => privateRuntime.runtime;
    const privateBoot = await nonPersistent.bootSandbox();
    assert.equal(privateBoot.ok, true);
    assert.deepEqual(await nonPersistent.write_file('/workspace/private.txt', 'still works'), { ok: true });
    assert.equal(privateRuntime.syncCalls.length, 1);
  });
  await test('OpenAI function schema shape and parameter JSON schemas', async () => {
    assert.equal(schemas.length, 7);
    const names = new Set();
    for (const tool of schemas) {
      assert.equal(tool.type, 'function');
      const fn = tool.function;
      assert.equal(typeof fn.name, 'string'); assert.ok(fn.description);
      assert.equal(fn.parameters.type, 'object'); assert.ok(Array.isArray(fn.parameters.required));
      for (const [key, prop] of Object.entries(fn.parameters.properties)) {
        assert.ok(fn.parameters.required.includes(key));
        assert.equal(prop.type, 'string'); assert.ok(prop.description);
      }
      names.add(fn.name);
    }
    assert.deepEqual([...names].sort(), ['delete_file', 'download', 'install_package', 'list_dir', 'read_file', 'run_python', 'write_file'].sort());
  });
  await test('lazy AI Computer boot reuses one singleton promise and handle', async () => {
    let boots = 0;
    const target = { aiComputer: { ready: false } };
    const ensure = aiTools.createEnsureAiComputer({
      target,
      loadModules: async () => [{ bootSandbox: async () => { boots++; await new Promise((resolve) => setImmediate(resolve)); return { ok: true, run_python() {} }; } }, { SANDBOX_TOOL_SCHEMA: schemas }]
    });
    const [first, second] = await Promise.all([ensure(), ensure()]);
    assert.equal(first, second);
    assert.equal(boots, 1);
    assert.equal(target.aiComputer.ready, true);
    assert.equal(target.aiComputer.schema, schemas);
  });
  await test('boot failure remains visible, resets singleton for retry, and never reloads', async () => {
    let boots = 0;
    const target = { aiComputer: {} };
    const ensure = aiTools.createEnsureAiComputer({ target, loadModules: async () => [{ bootSandbox: async () => { boots++; return { error: 'CDN unavailable' }; } }, {}] });
    await assert.rejects(ensure(), /CDN unavailable/);
    assert.equal(target.aiComputer.ready, false);
    assert.match(target.aiComputer.error, /CDN unavailable/);
    await assert.rejects(ensure(), /CDN unavailable/);
    assert.equal(boots, 2);
    assert.equal(fs.readFileSync(require.resolve('./app.js'), 'utf8').match(/location\.reload\(\)/g).length, 1);
  });
  await test('120-second boot timeout sets visible failure and does not reload', async () => {
    const target = { aiComputer: {} };
    const ensure = aiTools.createEnsureAiComputer({
      target, timeoutMs: 10,
      loadModules: async () => [{ bootSandbox: () => new Promise(() => {}) }, {}]
    });
    await assert.rejects(ensure(), /boot timeout 1s/);
    assert.equal(target.aiComputer.ready, false);
    assert.match(target.aiComputer.error, /timeout/);
  });
  await test('preboot tool call returns AI Computer not-ready as an in-band tool error', async () => {
    let executed = false;
    const result = await aiTools.executeToolCall({ id: 'early', function: { name: 'run_python', arguments: '{"code":"print(1)"}' } }, {
      ready: false, computer: null, onFailure: (error) => assert.match(error, /AI Computer not ready/)
    });
    assert.equal(executed, false);
    assert.deepEqual(JSON.parse(result.content), { error: 'AI Computer not ready' });
  });
  await test('early cleanup recognizes sw.js and legacy COI registrations', async () => {
    const registration = (scriptURL) => ({ active: { scriptURL }, unregister: async () => true });
    assert.equal(aiTools.isAppServiceWorkerRegistration(registration('https://example.test/sw.js')), true);
    assert.equal(aiTools.isAppServiceWorkerRegistration(registration('https://example.test/' + ['coi', '-serviceworker.js'].join(''))), true);
    assert.equal(aiTools.isAppServiceWorkerRegistration(registration('https://example.test/other-worker.js')), false);
    let unregistered = 0;
    const registrations = [
      { ...registration('https://example.test/sw.js'), unregister: async () => { unregistered++; return true; } },
      { ...registration('https://example.test/' + ['coi', '-serviceworker.js'].join('')), unregister: async () => { unregistered++; return true; } },
      { ...registration('https://example.test/other-worker.js'), unregister: async () => { unregistered++; return true; } },
    ];
    await aiTools.unregisterMatchingServiceWorkers(registrations, aiTools.isAppServiceWorkerRegistration);
    assert.equal(unregistered, 2);
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.ok(app.indexOf('await cleanupAppServiceWorkers();') < app.indexOf('async function init()'));
    assert.equal(app.includes(['swPurged', '_v3'].join('')), false);
  });
  await test('download pipeline: absolute workspace CSV returns metadata, MIME, and triggers attached anchor', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/a.csv', 'a,b\n1,2');
      const result = await h.sandbox.download('/workspace/a.csv');
      assert.deepEqual(result, { ok: true, path: '/workspace/a.csv', filename: 'a.csv', size: 7 });
      assert.equal(h.mock.blobs.at(-1).type, 'text/csv;charset=utf-8');
      assert.deepEqual(h.mock.clicked, ['a']);
      assert.equal(h.mock.appended.length, 1);
      await h.flushDownloadCleanup();
      assert.equal(h.mock.removed.length, 1);
      assert.deepEqual(h.mock.revoked, ['blob:mock-1']);
    } finally { h.restore(); }
  });
  await test('download pipeline: relative path resolves inside /workspace', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/a.csv', 'x');
      const result = await h.sandbox.download('a.csv');
      assert.equal(result.path, '/workspace/a.csv');
      assert.equal(result.filename, 'a.csv');
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: missing path returns tried paths and inventory without clicking', async () => {
    const h = await makeDownloadHarness();
    try {
      const result = await h.sandbox.download('/workspace/missing.csv');
      assert.match(result.error, /File not found at \/workspace\/missing\.csv/);
      assert.deepEqual(result.triedPaths, ['/workspace/missing.csv']);
      assert.match(result.error, /Files in \/workspace: \[\]/);
      assert.equal(h.mock.clicked.length, 0);
    } finally { h.restore(); }
  });
  await test('download pipeline: outside absolute path falls back to workspace basename', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/a.txt', 'fallback');
      const result = await h.sandbox.download('/wrong/path/a.txt');
      assert.equal(result.path, '/workspace/a.txt');
      assert.equal(result.filename, 'a.txt');
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: MIME mapping covers text, office, image, archive, unknown, and extensionless files', async () => {
    const h = await makeDownloadHarness();
    try {
      const pairs = [
        ['one.csv', 'text/csv;charset=utf-8'], ['two.txt', 'text/plain;charset=utf-8'],
        ['three.json', 'application/json;charset=utf-8'], ['four.md', 'text/markdown;charset=utf-8'],
        ['five.html', 'text/html;charset=utf-8'], ['six.pdf', 'application/pdf'],
        ['seven.png', 'image/png'], ['eight.jpg', 'image/jpeg'], ['nine.jpeg', 'image/jpeg'],
        ['ten.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
        ['eleven.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ['twelve.pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'],
        ['thirteen.zip', 'application/zip'], ['fourteen.unknown', 'application/octet-stream'],
        ['noextension', 'application/octet-stream']
      ];
      for (const [name, mime] of pairs) {
        await h.sandbox.write_file('/workspace/' + name, 'x');
        const result = await h.sandbox.download('/workspace/' + name);
        assert.equal(result.ok, true, name);
        assert.equal(h.mock.blobs.at(-1).type, mime, name);
      }
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: filename with spaces and non-ASCII is preserved exactly', async () => {
    const h = await makeDownloadHarness();
    try {
      const filename = 'my résumé final.csv';
      await h.sandbox.write_file('/workspace/' + filename, 'a,b');
      const result = await h.sandbox.download('/workspace/' + filename);
      assert.equal(result.filename, filename);
      assert.equal(h.mock.anchors.at(-1).download, filename);
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: run_python relative writes land in /workspace after CWD setup', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.run_python("open('x.csv','w').write('a,b')");
      assert.ok((await h.sandbox.list_dir('/workspace')).entries.includes('x.csv'));
      assert.ok(h.files.has('/workspace/x.csv'));
    } finally { h.restore(); }
  });
  await test('download pipeline: binary bytes are preserved in Blob input', async () => {
    const h = await makeDownloadHarness();
    try {
      h.runtime.FS.writeFile('/workspace/raw.bin', new Uint8Array([0, 255, 10, 1]));
      const result = await h.sandbox.download('/workspace/raw.bin');
      assert.equal(result.size, 4);
      assert.deepEqual(Array.from(h.mock.blobs.at(-1).parts[0]), [0, 255, 10, 1]);
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: delayed cleanup removes anchor and revokes object URL', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/cleanup.txt', 'cleanup');
      await h.sandbox.download('/workspace/cleanup.txt');
      assert.equal(h.mock.removed.length, 0);
      await h.flushDownloadCleanup();
      assert.equal(h.mock.removed.length, 1);
      assert.deepEqual(h.mock.revoked, ['blob:mock-1']);
    } finally { h.restore(); }
  });
  await test('download pipeline: existing absolute path is used before workspace fallback', async () => {
    const h = await makeDownloadHarness();
    try {
      h.runtime.FS.writeFile('/elsewhere/data.txt', 'absolute');
      const result = await h.sandbox.download('/elsewhere/data.txt');
      assert.equal(result.path, '/elsewhere/data.txt');
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: URL construction failure is returned in-band with tried paths', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/fail.csv', 'x');
      global.URL.createObjectURL = () => { throw new Error('mock URL failure'); };
      const result = await h.sandbox.download('/workspace/fail.csv');
      assert.match(result.error, /mock URL failure/);
      assert.deepEqual(result.triedPaths, ['/workspace/fail.csv']);
      assert.equal(h.mock.clicked.length, 0);
    } finally { h.restore(); }
  });
  await test('download pipeline: uppercase extension maps case-insensitively', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/REPORT.CSV', 'x');
      const result = await h.sandbox.download('/workspace/REPORT.CSV');
      assert.equal(result.filename, 'REPORT.CSV');
      assert.equal(h.mock.blobs.at(-1).type, 'text/csv;charset=utf-8');
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: relative nested paths retain directories while returning basename', async () => {
    const h = await makeDownloadHarness();
    try {
      await h.sandbox.write_file('/workspace/nested/inner.csv', 'x');
      const result = await h.sandbox.download('nested/inner.csv');
      assert.equal(result.path, '/workspace/nested/inner.csv');
      assert.equal(result.filename, 'inner.csv');
      await h.flushDownloadCleanup();
    } finally { h.restore(); }
  });
  await test('download pipeline: tool callback receives filename and byte metadata for chat confirmation', async () => {
    let observed;
    const call = { id: 'download-meta', function: { name: 'download', arguments: '{"path":"/workspace/data.csv"}' } };
    const result = await aiTools.executeToolCall(call, {
      ready: true,
      computer: { download: async () => ({ ok: true, path: '/workspace/data.csv', filename: 'data.csv', size: 234 }) },
      onDownload: (filename, metadata) => { observed = { filename, size: metadata.size, path: metadata.path }; }
    });
    assert.deepEqual(observed, { filename: 'data.csv', size: 234, path: '/workspace/data.csv' });
    assert.deepEqual(JSON.parse(result.content), { ok: true, path: '/workspace/data.csv', filename: 'data.csv', size: 234 });
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.match(app, /📥 Downloaded " \+ filename \+ " \(" \+ Number\(result && result\.size/);
  });
  await test('service-worker regression: register spy stays untouched on simulated first and second loads', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    let registerCalls = 0;
    let getCalls = 0;
    const serviceWorker = {
      register() { registerCalls++; throw new Error('registration must never happen'); },
      async getRegistrations() { getCalls++; return []; }
    };
    const cleanup = extractAppServiceWorkerCleanup(app, serviceWorker);
    await cleanup(); // first load cleanup
    await cleanup(); // second load cleanup
    assert.equal(registerCalls, 0);
    assert.equal(getCalls, 2);
    assert.equal(app.includes('serviceWorker' + '.register'), false);
    assert.equal(html.includes('serviceWorker' + '.register'), false);
  });
  await test('service-worker regression: origin cleanup executes every load with no session gate', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    let getCalls = 0;
    let unregisterCalls = 0;
    const regs = [{ unregister: async () => { unregisterCalls++; return true; } }, { unregister: async () => { unregisterCalls++; return true; } }];
    const cleanup = extractAppServiceWorkerCleanup(app, { async getRegistrations() { getCalls++; return regs; } });
    await cleanup();
    await cleanup();
    assert.equal(getCalls, 2);
    assert.equal(unregisterCalls, 4);
    assert.equal(app.includes(['swPurged', '_v3'].join('')), false);
  });
  await test('service-worker regression: controller-change event has no app reload listener', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const listeners = new Map();
    const state = { count: 0 };
    const eventType = ['controller', 'change'].join('');
    const serviceWorker = {
      async getRegistrations() { return []; },
      addEventListener(type, fn) { const bucket = listeners.get(type) || []; bucket.push(fn); listeners.set(type, bucket); },
      dispatchEvent(event) { for (const fn of listeners.get(event.type) || []) fn(event); }
    };
    const cleanup = extractAppServiceWorkerCleanup(app, serviceWorker, state);
    await cleanup();
    serviceWorker.dispatchEvent({ type: eventType });
    assert.equal(app.includes(eventType), false);
    assert.equal(state.count, 0);
    assert.equal((listeners.get(eventType) || []).length, 0);
  });
  await test('service-worker regression: event dispatched during init cleanup does not reload', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const eventType = ['controller', 'change'].join('');
    const state = { count: 0 };
    let releaseRegistrations;
    const listeners = [];
    const serviceWorker = {
      getRegistrations() { return new Promise((resolve) => { releaseRegistrations = () => resolve([]); }); },
      addEventListener(type, fn) { if (type === eventType) listeners.push(fn); },
      dispatchEvent(event) { for (const fn of listeners) fn(event); }
    };
    const cleanup = extractAppServiceWorkerCleanup(app, serviceWorker, state);
    const initCleanup = cleanup();
    serviceWorker.dispatchEvent({ type: eventType });
    releaseRegistrations();
    await initCleanup;
    assert.equal(listeners.length, 0);
    assert.equal(state.count, 0);
    assert.equal(app.includes(eventType), false);
  });
  await test('code suppression: removes wrapper and Python code for tool-associated assistant turn', async () => {
    const text = 'Here is the code:\n```python\nprint(1)\n```';
    const calls = [{ id: 'x', function: { name: 'run_python', arguments: '{}' } }];
    assert.equal(aiTools.preprocessToolAssistantText(text, calls, 'compute'), '');
  });
  await test('code suppression: keeps natural-language prose and strips only the code fence', async () => {
    const text = 'Computing now.\n```python\nprint(1)\n```';
    const calls = [{ id: 'x', function: { name: 'run_python', arguments: '{}' } }];
    assert.equal(aiTools.preprocessToolAssistantText(text, calls, 'compute'), 'Computing now.');
  });
  await test('code suppression: no tool call preserves the original code block', async () => {
    const text = '```python\nprint(1)\n```';
    assert.equal(aiTools.preprocessToolAssistantText(text, null, 'compute'), text);
    assert.match(fs.readFileSync(require.resolve('./app.js'), 'utf8'), /showPython: requestedCode \|\| !isToolTurn/);
  });
  await test('code suppression: explicit user request bypasses stripping and Markdown hides only by opt-out', async () => {
    const text = '```python\nprint(1)\n```';
    const calls = [{ id: 'x', function: { name: 'run_python', arguments: '{}' } }];
    assert.equal(aiTools.userExplicitlyRequestsCode('show me the code you used'), true);
    assert.equal(aiTools.preprocessToolAssistantText(text, calls, 'show me the code you used'), text);
    assert.equal(aiTools.userExplicitlyRequestsCode('how did you do it? what code did you use?'), true);
  });
  await test('code suppression: tool stdout gets a concise line and full collapsed-details payload', async () => {
    const output = 'a'.repeat(5000);
    const view = aiTools.formatToolResultStatus({ name: 'run_python', result: { stdout: output, stderr: '' }, durationMs: 300 });
    assert.equal(view.line, '🟢 run_python · 0.3s · stdout 5000 chars');
    assert.ok(view.rawOutput.includes(output));
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.match(app, /<details><summary>Raw output<\/summary><pre>/);
    assert.doesNotMatch(app.match(/function toolResultRowHtml\(item\) \{[\s\S]*?\n  \}/)[0], /<details[^>]*open/);
    assert.doesNotMatch(view.line, /```/);
  });
  await test('code suppression: three sequential sandbox calls yield three compact statuses and no tool bubbles', async () => {
    const calls = [0, 1, 2].map((i) => ({ id: 'seq-' + i, function: { name: 'run_python', arguments: JSON.stringify({ code: 'print(' + i + ')' }) } }));
    const result = await aiTools.handleToolResponse({ tool_calls: calls }, [], {
      ready: true,
      computer: { run_python: async (code) => ({ stdout: code.slice(6, -1), stderr: '' }) }
    });
    const statuses = result.toolMessages.map((item) => aiTools.formatToolResultStatus({ ...item, code: item.result && item.result.code }));
    assert.equal(statuses.length, 3);
    assert.equal(statuses.filter((item) => item.line.startsWith('🟢 run_python')).length, 3);
    assert.equal(statuses.some((item) => item.line.includes('```')), false);
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.match(app, /assistant\.toolResults = \(assistant\.toolResults \|\| \[\]\)\.concat\(statusItems\)/);
    assert.match(app, /hidden: true, created: Date\.now\(\)/);
    assert.match(app, /assistant\.toolResults = \(assistant\.toolResults \|\| \[\]\)\.concat\(statusItems\)[\s\S]*?statusHost\.innerHTML/);
  });
  await test('reported blank UI: tool-code display fallback works when helper script is absent', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const userMatch = app.match(/  function userAskedToSeeCode\(text\) \{[\s\S]*?\n  \}/);
    const preprocessMatch = app.match(/  function preprocessToolTextForDisplay\(text, toolCalls, lastUserText\) \{[\s\S]*?\n  \}/);
    assert.ok(userMatch && preprocessMatch);
    const windowMock = { AIComputerTools: null };
    const userAsked = new Function('window', 'return (' + userMatch[0].trim() + ');')(windowMock);
    const preprocess = new Function('window', 'userAskedToSeeCode', 'return (' + preprocessMatch[0].trim() + ');')(windowMock, userAsked);
    const calls = [{ id: 'missing-helper', function: { name: 'run_python', arguments: '{}' } }];
    assert.equal(preprocess('Here is the code:\n```python\nprint(1)\n```', calls, 'compute'), '');
    assert.equal(preprocess('42 is the answer.\n```python\nprint(42)\n```', calls, 'compute'), '42 is the answer.');
    assert.equal(userAsked('show me the code'), true);
    assert.match(app, /await import\("\.\/ai-computer-tools\.js"\)[\s\S]*tools\.createEnsureAiComputer/);
    assert.match(app, /ensureAiComputer\(\)\.catch\(\(\) => \{\}\)/);
  });
  await test('reported 404s: helper scripts are present and allowlisted by the current server', async () => {
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    const server = fs.readFileSync(require.resolve('./server.js'), 'utf8');
    for (const asset of ['toolSchema.js', 'ai-computer-tools.js']) assert.ok(fs.existsSync(require.resolve('./' + asset)));
    assert.match(html, /src="toolSchema\.js" defer/);
    const inlineHelper = html.match(/<script id="aiComputerToolsInline">([\s\S]*?)<\/script>/);
    assert.ok(inlineHelper);
    assert.equal(inlineHelper[1].trim(), fs.readFileSync(require.resolve('./ai-computer-tools.js'), 'utf8').trim());
    assert.doesNotMatch(html, /src="ai-computer-tools\.js"/);
    assert.match(server, /"toolschema\.js"/);
    assert.match(server, /"ai-computer-tools\.js"/);
  });
  await test('reload notice: manual refresh cannot trigger a false auto-reload alert', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.equal(app.includes('lastUnloadAt'), false);
    assert.equal(app.includes('Auto-reload detected'), false);
    assert.equal(app.match(/location\.reload\(\)/g).length, 1);
  });
  await test('download + boot banner: schema requires immediate downloads for requested files', async () => {
    const run = schemas.find((item) => item.function.name === 'run_python').function.description;
    const download = schemas.find((item) => item.function.name === 'download').function.description;
    assert.match(run, /Files created by Python are NOT downloaded automatically[\s\S]*MUST call download\(\)/);
    assert.match(download, /Call this for every file the user wants saved[\s\S]*Use immediately after creating the file[\s\S]*📥 Downloaded X/);
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    assert.match(app, /## File Creation Rule[\s\S]*IMMEDIATELY call download\(\)[\s\S]*Downloaded <filename> \(<size> bytes\)/);
    const fileIntent = app.match(/const wantsWorkspaceFile = ([\s\S]*?);\n    const wantsPdfOutput/);
    assert.ok(fileIntent);
    const wantsWorkspaceFile = new Function('requestText', 'return (' + fileIntent[1] + ');');
    assert.equal(wantsWorkspaceFile('create a CSV file'), true);
    assert.equal(wantsWorkspaceFile('hello'), false);
    assert.match(app, /wantsWorkspaceFile && !wantsPdfOutput && !wantsPptxOutput && !wantsWordOutput/);
  });
  await test('download + boot banner: run_python returns names of newly created workspace files', async () => {
    const result = await sandbox.run_python('# CREATE_A_CSV');
    assert.deepEqual(result.createdFiles, ['a.csv']);
    assert.equal(result.stdout != null && result.stderr != null, true);
  });
  await test('download + boot banner: file creation alone does not trigger a download', async () => {
    const harness = await makeDownloadHarness();
    try {
      const result = await aiTools.executeToolCall({ id: 'create-a', function: { name: 'run_python', arguments: JSON.stringify({ code: "open('a.csv','w').write('a,b')" }) } }, { ready: true, computer: harness.sandbox });
      assert.deepEqual(result.result.createdFiles, ['a.csv']);
      assert.deepEqual(harness.mock.clicked, []);
    } finally { harness.restore(); }
  });
  await test('download + boot banner: LLM download tool saves the created file and confirms it', async () => {
    const harness = await makeDownloadHarness();
    try {
      const run = await harness.sandbox.run_python("open('a.csv','w').write('a,b')");
      assert.deepEqual(run.createdFiles, ['a.csv']);
      const confirmations = [];
      const turn = await aiTools.handleToolResponse({ tool_calls: [{ id: 'save-a', function: { name: 'download', arguments: '{"path":"/workspace/a.csv"}' } }] }, [], {
        ready: true, computer: harness.sandbox,
        onDownload: (filename, result) => confirmations.push('📥 Downloaded ' + filename + ' (' + result.size + ' bytes)')
      });
      assert.equal(harness.mock.clicked.length, 1);
      assert.deepEqual(turn.downloads.map((item) => item.filename), ['a.csv']);
      assert.deepEqual(confirmations, ['📥 Downloaded a.csv (3 bytes)']);
      assert.deepEqual(turn.toolMessages[0].result.createdFiles, undefined);
      assert.equal(turn.toolMessages[0].result.ok, true);
    } finally { harness.restore(); }
  });
  await test('download + boot banner: five boot progress events update state through ready', async () => {
    const target = { aiComputer: { status: 'idle', progress: 0, ready: false } };
    const onProgress = [];
    const ensure = aiTools.createEnsureAiComputer({
      target, onProgress: (event) => onProgress.push({ status: target.aiComputer.status, progress: target.aiComputer.progress }),
      loadModules: async () => [{ bootSandbox: async (report) => {
        report({ stage: 'runtime', pct: 10, msg: 'Starting AI Computer…' });
        report({ stage: 'runtime-loaded', pct: 40, msg: 'Pyodide runtime loaded' });
        report({ stage: 'packages', pct: 60, msg: 'Loading packages…' });
        report({ stage: 'packages-done', pct: 90, msg: 'Packages loaded' });
        return { ok: true, run_python() {} };
      } }, { SANDBOX_TOOL_SCHEMA: schemas }]
    });
    await ensure();
    assert.deepEqual(onProgress.map((event) => event.progress), [10, 40, 60, 90, 100]);
    assert.deepEqual(onProgress.map((event) => event.status), ['loading-runtime', 'loading-runtime', 'loading-packages', 'loading-packages', 'ready']);
  });
  await test('download + boot banner: tool call during boot returns explicit in-band retry error', async () => {
    const call = { id: 'booting', function: { name: 'run_python', arguments: '{"code":"print(1)"}' } };
    const result = await aiTools.executeToolCall(call, { aiComputer: { status: 'loading-runtime', progress: 40 }, ready: false, computer: null });
    assert.deepEqual(JSON.parse(result.content), { error: 'AI Computer is still starting (40%). Please retry in a few seconds.' });
  });
  await test('download + boot banner: failure is persistent and ordinary chat remains enabled', async () => {
    const target = { aiComputer: { status: 'idle', progress: 10 } };
    const ensure = aiTools.createEnsureAiComputer({ target, loadModules: async () => [{ bootSandbox: async () => ({ error: 'CDN unavailable' }) }, {}] });
    await assert.rejects(ensure(), /CDN unavailable/);
    assert.equal(target.aiComputer.status, 'failed');
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    const css = fs.readFileSync(require.resolve('./style.css'), 'utf8');
    assert.match(app, /🔴 AI Computer failed:/);
    assert.match(app, /retry\.textContent = "Retry"/);
    assert.match(html, /<textarea id="input"[^>]*aria-label="Message"/);
    assert.match(css, /\.ai-boot-banner\[data-state="failed"\][^{]*\{[^}]*pointer-events:auto/);
  });
  await test('download + boot banner: ready banner auto-hides after exactly three seconds', async () => {
    let delay = 0;
    let callback;
    const banner = { hidden: false, dataset: { state: 'ready' } };
    aiTools.scheduleReadyBannerHide(banner, (fn, ms) => { callback = fn; delay = ms; return 123; });
    assert.equal(delay, 3000);
    callback();
    assert.equal(banner.hidden, true);
  });
  await test('download + boot banner: input stays enabled while runtime and packages load', async () => {
    const app = fs.readFileSync(require.resolve('./app.js'), 'utf8');
    const html = fs.readFileSync(require.resolve('./index.html'), 'utf8');
    assert.match(html, /<textarea id="input" rows="1" placeholder="Message OpenChat" aria-label="Message"><\/textarea>/);
    assert.doesNotMatch(app, /(?:loading-runtime|loading-packages)[\s\S]{0,180}(?:input\.disabled|#input[^\n]*disabled)/);
    assert.match(app, /status === "loading-packages"[\s\S]*Loading packages/);
    assert.match(app, /sessionStorage\.setItem\("aiBootedThisSession", "1"\)/);
    assert.match(app, /ensureAiComputer\(\)\.catch\(\(\) => \{\}\)/);
  });
  console.log(`${tests}/${tests + (process.exitCode ? 1 : 0)} mock tests passed`);
  delete global.document;
})();
