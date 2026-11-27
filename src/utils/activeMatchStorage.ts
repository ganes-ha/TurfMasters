/**
 * Asynchronous IndexedDB persistence for the active TurfMasters match.
 * Replaces synchronous localStorage reads/writes to avoid main-thread blocking
 * as match delivery history grows.
 */

const DB_NAME = 'cricvault_storage';
const DB_VERSION = 1;
const STORE_NAME = 'matches';
const ACTIVE_MATCH_KEY = 'active_match';

// Serialize all IndexedDB operations so earlier async writes cannot
// complete out-of-order and overwrite newer match state.
let operationQueue: Promise<void> = Promise.resolve();

function enqueueOperation<T>(task: () => Promise<T>): Promise<T> {
  const result = operationQueue.then(task, task);
  operationQueue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

function getIndexedDB(): IDBFactory {
  if (typeof globalThis === 'undefined' || !('indexedDB' in globalThis) || !globalThis.indexedDB) {
    throw new Error('IndexedDB is not available in this environment.');
  }
  return globalThis.indexedDB;
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let idb: IDBFactory;
    try {
      idb = getIndexedDB();
    } catch (err) {
      reject(err);
      return;
    }

    let request: IDBOpenDBRequest;
    try {
      request = idb.open(DB_NAME, DB_VERSION);
    } catch (err) {
      reject(err instanceof Error ? err : new Error('Failed to initiate IndexedDB open request.'));
      return;
    }

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        try {
          db.close();
        } catch (_) {}
        reject(new Error(`IndexedDB object store "${STORE_NAME}" does not exist.`));
        return;
      }
      resolve(db);
    };

    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open IndexedDB database.'));
    };

    request.onblocked = () => {
      reject(new Error('IndexedDB open request was blocked by another connection.'));
    };
  });
}

function closeDatabaseSafely(db: IDBDatabase | null): void {
  if (!db) return;
  try {
    db.close();
  } catch (_) {
    // Ignore close errors
  }
}

export function loadActiveMatch<T>(): Promise<T | null> {
  return enqueueOperation(async () => {
    const db = await openDatabase();
    return new Promise<T | null>((resolve, reject) => {
      let settled = false;
      let resultValue: T | null = null;

      const finishReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB read failed.')));
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        resolve(resultValue);
      };

      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(ACTIVE_MATCH_KEY);

        req.onsuccess = () => {
          resultValue = req.result !== undefined && req.result !== null ? (req.result as T) : null;
        };

        req.onerror = () => {
          finishReject(req.error ?? new Error('Failed to read active match from IndexedDB.'));
        };

        tx.oncomplete = () => {
          finishResolve();
        };

        tx.onerror = () => {
          finishReject(tx.error ?? new Error('IndexedDB read transaction failed.'));
        };

        tx.onabort = () => {
          finishReject(tx.error ?? new Error('IndexedDB read transaction aborted.'));
        };
      } catch (err) {
        finishReject(err);
      }
    });
  });
}

export function saveActiveMatch<T>(match: T): Promise<void> {
  return enqueueOperation(async () => {
    const db = await openDatabase();
    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const finishReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB write failed.')));
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        resolve();
      };

      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(match, ACTIVE_MATCH_KEY);

        req.onerror = () => {
          finishReject(req.error ?? new Error('Failed to write active match to IndexedDB.'));
        };

        tx.oncomplete = () => {
          finishResolve();
        };

        tx.onerror = () => {
          finishReject(tx.error ?? new Error('IndexedDB write transaction failed.'));
        };

        tx.onabort = () => {
          finishReject(tx.error ?? new Error('IndexedDB write transaction aborted.'));
        };
      } catch (err) {
        finishReject(err);
      }
    });
  });
}

export function removeActiveMatch(): Promise<void> {
  return enqueueOperation(async () => {
    const db = await openDatabase();
    return new Promise<void>((resolve, reject) => {
      let settled = false;

      const finishReject = (err: unknown) => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        reject(err instanceof Error ? err : new Error(String(err || 'IndexedDB delete failed.')));
      };

      const finishResolve = () => {
        if (settled) return;
        settled = true;
        closeDatabaseSafely(db);
        resolve();
      };

      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(ACTIVE_MATCH_KEY);

        req.onerror = () => {
          finishReject(req.error ?? new Error('Failed to remove active match from IndexedDB.'));
        };

        tx.oncomplete = () => {
          finishResolve();
        };

        tx.onerror = () => {
          finishReject(tx.error ?? new Error('IndexedDB delete transaction failed.'));
        };

        tx.onabort = () => {
          finishReject(tx.error ?? new Error('IndexedDB delete transaction aborted.'));
        };
      } catch (err) {
        finishReject(err);
      }
    });
  });
}
