// A1: a minimal promise wrapper over IndexedDB. Each database has one object store, `kv`. Every call
// resolves to undefined / does nothing where IndexedDB is missing (the tests, old browsers, blocked
// storage), so the app still runs in memory.
const STORE = 'kv';
const conns = new Map<string, Promise<IDBDatabase | null>>();

const available = () => typeof indexedDB !== 'undefined';

function open(name: string): Promise<IDBDatabase | null> {
  if (!available()) return Promise.resolve(null);
  let c = conns.get(name);
  if (!c) {
    c = new Promise((resolve) => {
      try {
        const req = indexedDB.open(name, 1);
        req.onupgradeneeded = () => req.result.createObjectStore(STORE);
        req.onsuccess = () => {
          const conn = req.result;
          // Another tab deleting or upgrading the database: let go so it can proceed.
          conn.onversionchange = () => {
            conn.close();
            conns.delete(name);
          };
          resolve(conn);
        };
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    conns.set(name, c);
  }
  return c;
}

export async function idbGet<T>(name: string, key: string): Promise<T | undefined> {
  const conn = await open(name);
  if (!conn) return undefined;
  return new Promise((resolve) => {
    try {
      const req = conn.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result as T | undefined);
      req.onerror = () => resolve(undefined);
    } catch {
      resolve(undefined);
    }
  });
}

/** Resolves once the write is durable (the transaction completed); false when it could not be saved. */
export async function idbPut(name: string, key: string, value: unknown): Promise<boolean> {
  const conn = await open(name);
  if (!conn) return false;
  return new Promise((resolve) => {
    try {
      const tx = conn.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch {
      resolve(false);
    }
  });
}

export async function idbDelete(name: string, key: string): Promise<void> {
  const conn = await open(name);
  if (!conn) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = conn.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
