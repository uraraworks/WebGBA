// IndexedDB へのプロジェクト保存（DB: webgba-studio / store: projects）
const DB = 'webgba-studio';
const STORE = 'projects';
let dbp = null;

function open() {
  dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const r = fn(t.objectStore(STORE));
    t.oncomplete = () => resolve(r && 'result' in r ? r.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error || new Error('IndexedDB transaction aborted'));
  });
}

/** @param {{id,name,files}} json */
export const saveProject = (json) => tx('readwrite', (s) => s.put({ ...json, updated: Date.now() }));
export const loadProject = (id) => tx('readonly', (s) => s.get(id));
export const deleteProject = (id) => tx('readwrite', (s) => s.delete(id));
export async function listProjects() {
  const all = (await tx('readonly', (s) => s.getAll())) || [];
  return all.map((p) => ({ id: p.id, name: p.name, updated: p.updated, files: p.files.length })).sort((a, b) => b.updated - a.updated);
}
