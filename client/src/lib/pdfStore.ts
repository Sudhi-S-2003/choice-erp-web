// Printed documents kept on this device for an offline reprint (0.2.0 D2-48, PRINTED-DOCUMENTS section 3b). A PDF exists
// only once the server has drawn it, so the first print is online; the copy kept then lets the same person reprint it with
// no connection. The rules, each tested:
//   - kept per signed-in person: one person never reads another's copies (counter PCs are shared);
//   - wiped on sign-out, when the session ends, and when another person signs in;
//   - only what that person opened (and so was allowed to open) is kept;
//   - the newest 50, at most 50 MB: the oldest go first.
// IndexedDB in a browser; the tests use the in-memory backend.

export interface PdfRecord {
  key: string;
  userId: string;
  docKey: string;
  blob: Blob;
  fileName: string;
  size: number;
  at: number;
}

export interface PdfBackend {
  put(record: PdfRecord): Promise<void>;
  get(key: string): Promise<PdfRecord | undefined>;
  all(): Promise<PdfRecord[]>;
  remove(keys: string[]): Promise<void>;
  clear(): Promise<void>;
}

export const PDF_STORE_LIMITS = { entries: 50, bytes: 50 * 1024 * 1024 } as const;

const recordKey = (userId: string, docKey: string) => `${userId}|${docKey}`;

export function createPdfStore(backend: PdfBackend, now: () => number = Date.now) {
  return {
    /** Keeps a copy for this person, then drops the oldest past the limits. */
    async keep(userId: string, docKey: string, blob: Blob, fileName: string): Promise<void> {
      if (blob.size > PDF_STORE_LIMITS.bytes) return;
      await backend.put({ key: recordKey(userId, docKey), userId, docKey, blob, fileName, size: blob.size, at: now() });
      const all = (await backend.all()).sort((a, b) => b.at - a.at);
      const drop: string[] = [];
      let bytes = 0;
      all.forEach((r, i) => {
        bytes += r.size;
        if (i >= PDF_STORE_LIMITS.entries || bytes > PDF_STORE_LIMITS.bytes) drop.push(r.key);
      });
      if (drop.length) await backend.remove(drop);
    },
    /** This person's kept copy, or undefined: never another person's. */
    async get(userId: string, docKey: string): Promise<PdfRecord | undefined> {
      const r = await backend.get(recordKey(userId, docKey));
      return r && r.userId === userId ? r : undefined;
    },
    /** Sign-out, session end: every copy goes. */
    wipe: () => backend.clear(),
    /** Another person signed in: every copy that is not theirs goes. */
    async wipeOthers(userId: string): Promise<void> {
      const others = (await backend.all()).filter((r) => r.userId !== userId).map((r) => r.key);
      if (others.length) await backend.remove(others);
    },
  };
}

export type PdfStore = ReturnType<typeof createPdfStore>;

/** The in-memory backend (tests, and a browser without IndexedDB: nothing then survives a reload). */
export function memoryBackend(): PdfBackend {
  const map = new Map<string, PdfRecord>();
  return {
    put: async (r) => void map.set(r.key, r),
    get: async (k) => map.get(k),
    all: async () => [...map.values()],
    remove: async (keys) => keys.forEach((k) => map.delete(k)),
    clear: async () => map.clear(),
  };
}

const DB_NAME = 'choice-erp-documents';
const STORE = 'pdfs';

function indexedDbBackend(): PdfBackend {
  let db: Promise<IDBDatabase> | null = null;
  const open = () =>
    (db ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'key' });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => {
        db = null;
        reject(request.error ?? new Error('IndexedDB is not available'));
      };
    }));
  const run = <T,>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T> | void): Promise<T> =>
    open().then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const tx = d.transaction(STORE, mode);
          const request = work(tx.objectStore(STORE));
          let result: T;
          if (request) request.onsuccess = () => (result = request.result);
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error ?? new Error('IndexedDB failed'));
          tx.onabort = () => reject(tx.error ?? new Error('IndexedDB aborted'));
        }),
    );
  return {
    put: (r) => run<IDBValidKey>('readwrite', (s) => s.put(r)).then(() => undefined),
    get: (k) => run<PdfRecord | undefined>('readonly', (s) => s.get(k)),
    all: () => run<PdfRecord[]>('readonly', (s) => s.getAll()),
    remove: (keys) => run<void>('readwrite', (s) => void keys.forEach((k) => s.delete(k))),
    clear: () => run<undefined>('readwrite', (s) => s.clear()).then(() => undefined),
  };
}

/** The device's store: IndexedDB where the browser has it. */
export const pdfStore: PdfStore = createPdfStore(typeof indexedDB !== 'undefined' ? indexedDbBackend() : memoryBackend());
