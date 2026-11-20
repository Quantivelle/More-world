const sandbox = require('./sandbox.js');
const files = new Map();
const dirs = new Set(['/workspace']);
const mock = { clicks: 0, appends: 0, removes: 0, revokes: 0, blob: null, url: '' };
const FS = {
  filesystems: { IDBFS: {} },
  mkdir(path) { if (dirs.has(path)) throw new Error('EEXIST'); dirs.add(path); },
  analyzePath(path) { return { exists: dirs.has(path) || files.has(path) }; },
  mkdirTree(path) { let current = ''; for (const part of path.split('/').filter(Boolean)) { current += '/' + part; dirs.add(current); } },
  mount(_type, _opts, path) { dirs.add(path); },
  syncfs(_populate, callback) { callback(null); },
  writeFile(path, value, options) { files.set(path, Buffer.from(options && options.encoding === 'utf8' ? String(value) : value)); },
  readFile(path, options) {
    if (!files.has(path)) throw new Error('ENOENT: ' + path);
    const bytes = files.get(path);
    return options && options.encoding === 'utf8' ? bytes.toString('utf8') : new Uint8Array(bytes);
  },
  readdir(path) {
    if (!dirs.has(path)) throw new Error('ENOENT: ' + path);
    const prefix = path.replace(/\/$/, '') + '/';
    const entries = new Set(['.', '..']);
    for (const entry of [...dirs, ...files.keys()]) if (entry.startsWith(prefix)) {
      const rest = entry.slice(prefix.length);
      if (rest) entries.add(rest.split('/')[0]);
    }
    return [...entries];
  },
  unlink(path) { files.delete(path); }
};
const runtime = {
  FS, loadedPackages: {},
  loadPackage: async () => {}, pyimport: () => ({ install: async () => {}, destroy() {} }), runPython: () => '1.0',
  runPythonAsync: async (program) => {
    if (!program.includes("os.chdir('/workspace')")) throw new Error('CWD fix missing');
    if (program.includes("open('sample.csv'")) files.set('/workspace/sample.csv', Buffer.from('name,score\\nMina,95'));
    return { toJs: () => ['', '', null], destroy() {} };
  }
};
global.loadPyodide = async () => runtime;
global.Blob = class {
  constructor(parts, options = {}) { this.parts = parts; this.type = options.type || ''; this.size = parts.reduce((n, part) => n + part.length, 0); mock.blob = this; }
};
global.URL = {
  createObjectURL(blob) { mock.url = 'blob:diag-pipeline'; mock.blob = blob; return mock.url; },
  revokeObjectURL() { mock.revokes++; }
};
global.document = {
  createElement(tag) { return { tag, style: {}, click() { mock.clicks++; } }; },
  body: { appendChild() { mock.appends++; }, removeChild() { mock.removes++; } }
};
(async () => {
  const boot = await sandbox.bootSandbox();
  if (!boot.ok) throw new Error(boot.error);
  const run = await sandbox.run_python("open('sample.csv','w').write('name,score\\nMina,95')");
  if (run.error) throw new Error(run.error);
  const result = await sandbox.download('/workspace/sample.csv');
  if (!result.ok) {
    console.log('FAIL: ' + result.error);
    process.exitCode = 1;
    return;
  }
  await new Promise((resolve) => setTimeout(resolve, 120));
  if (result.filename !== 'sample.csv' || result.size <= 0 || mock.blob.type !== 'text/csv;charset=utf-8' || !mock.clicks || !mock.appends || !mock.revokes) {
    console.log('FAIL: mocked browser download did not complete');
    process.exitCode = 1;
    return;
  }
  console.log(`PASS: ${result.filename} ${result.size} bytes ${mock.blob.type}`);
})();
