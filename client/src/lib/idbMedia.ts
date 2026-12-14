// The outbox's photos (0.2.0 F3): IndexedDB, which holds far more than localStorage, so a driver's queued POD and cheque photos
// no longer fill the phone's small key-value store after a few dozen stops. One object store of strings by key; every call is
// its own short transaction. A quota error comes back as a rejection, which the outbox turns into "not saved".
import type { OutboxMediaStore } from './outbox';

const DB_NAME = 'choice-erp-outbox-media';
const STORE = 'photos';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB is not available'));
  });
}

let db: Promise<IDBDatabase> | null = null;
const database = () => (db ??= open().catch((err) => {
  db = null;
  throw err;
}));

function run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return database().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(STORE, mode);
        const request = work(tx.objectStore(STORE));
        let result: T;
        request.onsuccess = () => (result = request.result);
        tx.oncomplete = () => resolve(result);
        tx.onerror = () => reject(tx.error ?? request.error ?? new Error('IndexedDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB write aborted'));
      }),
  );
}

/** The browser's media store for the outbox, or null where IndexedDB is missing (photos then stay inside the item, as before). */
export function indexedDbMedia(): OutboxMediaStore | null {
  if (typeof indexedDB === 'undefined') return null;
  return {
    put: async (key, value) => void (await run('readwrite', (s) => s.put(value, key))),
    get: async (key) => ((await run<string | undefined>('readonly', (s) => s.get(key) as IDBRequest<string | undefined>)) ?? null),
    remove: async (key) => void (await run('readwrite', (s) => s.delete(key))),
  };
}
