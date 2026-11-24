let opening;
function db() {
  return opening ||= new Promise((resolve, reject) => {
    const r = indexedDB.open('openchat-rag', 1);
    r.onupgradeneeded = () => {
      const chunks = r.result.createObjectStore('chunks', { keyPath: 'id' });
      chunks.createIndex('fileId', 'fileId');
      r.result.createObjectStore('files', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { opening = null; reject(r.error); };
    r.onblocked = () => { opening = null; reject(new Error('RAG database blocked; close other tabs')); };
  });
}
export async function readFile(id) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('files').objectStore('files').get(id);
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
  });
}
export async function writeFile(file, chunks) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const t = d.transaction(['files', 'chunks'], 'readwrite');
    t.objectStore('files').put(file);
    chunks.forEach(c => t.objectStore('chunks').put(c));
    t.oncomplete = resolve; t.onabort = t.onerror = () => reject(t.error);
  });
}
export async function rowsFor(fileId) {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('chunks').objectStore('chunks').index('fileId').getAll(fileId);
    r.onsuccess = () => resolve(r.result.sort((a, b) => Number(a.id.split(':').at(-1)) - Number(b.id.split(':').at(-1)))); r.onerror = () => reject(r.error);
  });
}
