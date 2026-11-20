const sandbox = require('./sandbox.js');
const files = new Map();
const dirs = new Set(['/workspace', '/home', '/home/pyodide']);
const fs = {
  filesystems: { IDBFS: {} },
  mkdir(path) { if (dirs.has(path)) throw new Error('EEXIST'); dirs.add(path); },
  analyzePath(path) { return { exists: dirs.has(path) || files.has(path) }; },
  mkdirTree(path) { let current = ''; for (const part of path.split('/').filter(Boolean)) { current += '/' + part; dirs.add(current); } },
  mount() {}, syncfs(_populate, callback) { callback(null); },
  writeFile(path, content) { files.set(path, typeof content === 'string' ? Buffer.from(content) : Buffer.from(content)); },
  readFile(path, options) {
    if (!files.has(path)) throw new Error('ENOENT: ' + path);
    const bytes = files.get(path);
    return options && options.encoding === 'utf8' ? bytes.toString('utf8') : new Uint8Array(bytes);
  },
  readdir(path) {
    if (!dirs.has(path)) throw new Error('ENOENT: ' + path);
    const prefix = path.replace(/\/$/, '') + '/';
    return ['.', '..', ...new Set([...files.keys()].filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length).split('/')[0]))];
  },
  unlink(path) { files.delete(path); }
};
const runtime = {
  FS: fs, loadedPackages: {}, loadPackage: async () => {}, pyimport: () => ({ install: async () => {}, destroy() {} }),
  runPythonAsync: async (program) => {
    if (program.includes("open('y.csv'")) files.set('/home/pyodide/y.csv', Buffer.from('1,2'));
    return { toJs: () => ['', '', null], destroy() {} };
  },
  runPython: () => '1.0'
};
const mock = { blobParts: null, mime: null, filename: null, href: null, appended: false, clicked: false, revoked: [] };
global.loadPyodide = async () => runtime;
global.Blob = class { constructor(parts, options = {}) { mock.blobParts = parts; mock.mime = options.type || ''; this.size = parts.reduce((n, part) => n + part.length, 0); } };
global.URL = { createObjectURL: () => 'blob:diag', revokeObjectURL: (url) => mock.revoked.push(url) };
global.document = {
  body: { appendChild(anchor) { mock.appended = true; mock.filename = anchor.download; }, removeChild() {} },
  createElement() { return { style: {}, click() { mock.clicked = true; }, remove() {} }; }
};
(async () => {
  await sandbox.bootSandbox();
  const wrote = await sandbox.write_file('/workspace/x.csv', 'a,b\n1,2');
  const downloaded = await sandbox.download('/workspace/x.csv');
  const gotBytes = mock.blobParts && Buffer.from(mock.blobParts[0]).toString('utf8');
  console.log('write succeeded:', JSON.stringify(wrote));
  console.log('download result:', JSON.stringify(downloaded));
  console.log('download received expected bytes:', gotBytes === 'a,b\n1,2', JSON.stringify(gotBytes));
  console.log('MIME type:', JSON.stringify(mock.mime));
  console.log('filename:', JSON.stringify(mock.filename));
  await sandbox.run_python("open('y.csv', 'w').write('1,2')");
  const wrongCwdDownload = await sandbox.download('/workspace/y.csv');
  console.log('wrong-CWD download result:', JSON.stringify(wrongCwdDownload));
})();
