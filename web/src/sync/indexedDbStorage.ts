import { KvLocalVaultStorage, type KeyValue } from './kvLocalStorage';

const DB_NAME = 'sanduq';
const STORE = 'kv';

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('IndexedDB request failed'));
  });
}

/** Raw IndexedDB, one object store. Each put is its own transaction, so a write is atomic. */
export function indexedDbKeyValue(): KeyValue {
  let db: Promise<IDBDatabase> | null = null;
  let persistAsked = false;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error ?? new Error('IndexedDB is unavailable'));
    }).catch((e: unknown) => { db = null; throw e; }));
  return {
    async get(key) {
      return request((await open()).transaction(STORE, 'readonly').objectStore(STORE).get(key));
    },
    async set(key, value) {
      // Ask once so Safari / low-disk eviction does not drop the only offline copy (SECURITY.md §4.2).
      if (!persistAsked) { persistAsked = true; void navigator.storage?.persist?.().catch(() => undefined); }
      const tx = (await open()).transaction(STORE, 'readwrite');
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
      });
      tx.objectStore(STORE).put(value, key);
      await done; // resolved only once the write is committed
    },
    async delete(key) {
      const tx = (await open()).transaction(STORE, 'readwrite');
      const done = new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
      });
      tx.objectStore(STORE).delete(key);
      await done;
    },
  };
}

export const createIndexedDbStorage = () => new KvLocalVaultStorage(indexedDbKeyValue());
