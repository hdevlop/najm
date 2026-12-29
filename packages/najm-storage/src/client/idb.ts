// ============================================================================
// najm-storage/client - IndexedDB primitives
// ============================================================================

export interface IndexSpec {
  name: string;
  keyPath: string | string[];
  unique?: boolean;
  multiEntry?: boolean;
}

export interface StoreSpec {
  name: string;
  keyPath?: string | string[];
  autoIncrement?: boolean;
  indexes?: IndexSpec[];
}

export function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new DOMException('Transaction aborted', 'AbortError'));
  });
}

export function assertIndexedDB(): IDBFactory {
  const idb = globalThis.indexedDB;
  if (!idb) {
    throw new Error(
      'najm-storage/client requires IndexedDB, which is not available in this environment. ' +
      'This module is browser-only — do not import it in server code.'
    );
  }
  return idb;
}

function createIndex(store: IDBObjectStore, index: IndexSpec): void {
  store.createIndex(index.name, index.keyPath, { unique: index.unique ?? false, multiEntry: index.multiEntry ?? false });
}

function createStore(db: IDBDatabase, spec: StoreSpec): void {
  const store = db.createObjectStore(spec.name, { keyPath: spec.keyPath, autoIncrement: spec.autoIncrement ?? false });
  for (const index of spec.indexes ?? []) createIndex(store, index);
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The indexes a store that exists still lacks. What it has under the same name
 * but defined otherwise is an error: changing it is the application's decision,
 * since only it knows what its records become.
 */
function missingIndexes(store: IDBObjectStore, spec: StoreSpec): IndexSpec[] {
  if (!same(store.keyPath, spec.keyPath) || store.autoIncrement !== (spec.autoIncrement ?? false)) {
    throw new Error(`The browser already has a store "${spec.name}" with another key. Its records are kept: give the new store another name, or delete the database.`);
  }
  return (spec.indexes ?? []).filter((index) => {
    if (!store.indexNames.contains(index.name)) return true;
    const found = store.index(index.name);
    if (!same(found.keyPath, index.keyPath) || found.unique !== (index.unique ?? false) || found.multiEntry !== (index.multiEntry ?? false)) {
      throw new Error(`The store "${spec.name}" already has an index "${index.name}" defined otherwise. Its records are kept: give the new index another name.`);
    }
    return false;
  });
}

/** Whether the database has all that is declared. */
function isComplete(db: IDBDatabase, specs: StoreSpec[]): boolean {
  const known = specs.filter((spec) => db.objectStoreNames.contains(spec.name));
  if (!known.length) return !specs.length;
  const tx = db.transaction(known.map((spec) => spec.name), 'readonly');
  // Every store is looked at, so that a wrong definition is said before anything is added.
  const missing = known.flatMap((spec) => missingIndexes(tx.objectStore(spec.name), spec));
  return known.length === specs.length && !missing.length;
}

/** How long an upgrade waits for connections that are still closing, before it is said to be blocked. */
const BLOCKED_AFTER = 3000;
/** Databases with an upgrade that still waits: whatever is asked of them next waits behind it, without a word. */
const blocked = new Set<string>();

function open(idb: IDBFactory, name: string, specs: StoreSpec[], version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? idb.open(name) : idb.open(name, version);
    let givenUp = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failure: Error | undefined;
    const giveUpLater = () => {
      timer ??= setTimeout(() => {
        givenUp = true;
        blocked.add(name);
        reject(new DOMException(`Database "${name}" upgrade blocked by another open connection`, 'BlockedError'));
      }, BLOCKED_AFTER);
    };
    const settled = () => {
      clearTimeout(timer);
      blocked.delete(name);
    };

    request.onblocked = giveUpLater;
    if (blocked.has(name)) giveUpLater();
    request.onupgradeneeded = () => {
      const db = request.result;
      const tx = request.transaction!;
      const unique: string[] = [];
      try {
        for (const spec of specs) {
          if (!db.objectStoreNames.contains(spec.name)) { createStore(db, spec); continue; }
          const store = tx.objectStore(spec.name);
          for (const index of missingIndexes(store, spec)) {
            createIndex(store, index);
            if (index.unique) unique.push(`"${index.name}" of "${spec.name}"`);
          }
        }
      } catch (error) {
        failure = error as Error;
        tx.abort();
        return;
      }
      // Records that break a new unique index end the upgrade as a whole, once they are read.
      tx.addEventListener('abort', () => {
        if (!failure && unique.length && tx.error?.name === 'ConstraintError') {
          failure = new Error(`Records with the same value do not allow the unique index ${unique.join(', ')}. Nothing was changed.`);
        }
      });
    };
    request.onsuccess = () => {
      settled();
      if (givenUp) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => {
      settled();
      reject(failure ?? request.error);
    };
  });
}

/**
 * Open a database with every declared store and index. What it lacks is added
 * in an upgrade, which happens whole or not at all and keeps every record.
 * `onClosed` tells that the connection is gone: closed so that another tab can
 * upgrade, or by the browser.
 */
export async function openDatabase(name: string, specs: StoreSpec[], onClosed?: () => void): Promise<IDBDatabase> {
  const idb = assertIndexedDB();
  let version: number | undefined;
  // Another tab may upgrade between two steps of this one; each time the database is looked at again.
  for (let tries = 1; ; tries++) {
    let db: IDBDatabase;
    try {
      db = await open(idb, name, specs, version);
    } catch (error) {
      if ((error as Error)?.name !== 'VersionError' || tries === 10) throw error;
      version = undefined;
      continue;
    }
    let complete: boolean;
    try {
      complete = isComplete(db, specs);
    } catch (error) {
      db.close();
      throw error;
    }
    if (complete) {
      // Lets another tab upgrade.
      db.onversionchange = () => { db.close(); onClosed?.(); };
      db.onclose = () => onClosed?.();
      return db;
    }
    if (tries === 10) {
      db.close();
      throw new Error(`Database "${name}" could not be upgraded: other connections keep changing it`);
    }
    version = db.version + 1;
    db.close();
  }
}

export function deleteDatabase(name: string): Promise<void> {
  const idb = assertIndexedDB();
  return new Promise((resolve, reject) => {
    const request = idb.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new DOMException(`Database "${name}" deletion blocked by another open connection`, 'BlockedError'));
  });
}
