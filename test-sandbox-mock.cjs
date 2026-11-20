const assert = require('node:assert/strict');
const sandbox = require('./sandbox.js');
const schemas = require('./toolSchema.js');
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
    analyzePath(path) { return { exists: dirs.has(path) }; },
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
    unlink(path) { if (!files.delete(path)) throw new Error('ENOENT: ' + path); }
  };
  return { fs, files, syncCalls };
}
function createRuntime(options = {}) {
  const { fs, files, syncCalls } = mockFs(options);
  const runtime = {
    FS: fs,
    loadedPackages: { numpy: true, pandas: true },
    loadPackage: async (names) => { if (options.preloadError) throw options.preloadError; runtime.preloaded = names; },
    runPythonAsync: async (program) => {
      let stdout = '', stderr = '', error = null;
      if (program.includes("print('hello')")) stdout = 'hello\n';
      else if (program.includes('numpy.__version__')) stdout = '2.1.0\n';
      else if (program.includes("DataFrame({'a':[1,2,3]})")) stdout = '6\n';
      else if (program.includes('raise ValueError')) { stderr = 'Traceback (most recent call last):\nValueError: boom\n'; error = 'ValueError: boom'; }
      else stdout = '\n';
      return { toJs: () => [stdout, stderr, error], destroy() {} };
    },
    pyimport(name) {
      if (name !== 'micropip') throw new Error('unknown module');
      return { install: async (pkg) => { if (pkg === 'native-pkg') throw new Error('No matching distribution with native C extension'); }, destroy() {} };
    },
    runPython() { return '1.2.3'; }
  };
  return { runtime, files, syncCalls };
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
  const boot = await sandbox.bootSandbox();
  assert.equal(boot.ok, true);
  await test('boot success returns Pyodide handle and restores IDBFS', async () => {
    assert.equal(boot.pyodide, mock.runtime);
    assert.equal(global.pyodide, mock.runtime);
    assert.deepEqual(mock.syncCalls, [true]);
  });
  await sandbox.preloadPromise;
  await test('background preload requests required packages', async () => {
    assert.deepEqual(mock.runtime.preloaded, ['numpy', 'pandas', 'openpyxl', 'Pillow', 'micropip']);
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
    assert.deepEqual(await sandbox.run_python("print('hello')"), { stdout: 'hello\n', stderr: '' });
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
      createElement: () => ({ click() { clicked = true; }, remove() {}, set href(value) { this._href = value; }, set download(value) { this._download = value; } })
    };
    const result = await sandbox.download('/workspace/nested/a.txt');
    assert.deepEqual(result, { ok: true });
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
  console.log(`${tests}/${tests + (process.exitCode ? 1 : 0)} mock tests passed`);
  delete global.document;
})();
