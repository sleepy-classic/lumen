// Small IndexedDB wrapper. One database, four record stores, a meta store and a blob store.

import type { CollectionName, StoredBlob } from './types.ts';
import type { LibraryBackend } from './backend.ts';

export const LIBRARY_DB_NAME = 'lumen-library';
export const LIBRARY_DB_VERSION = 1;

export const COLLECTION_NAMES: readonly CollectionName[] = ['tracks', 'playlists', 'folders', 'playEvents'];
export const META_STORE = 'meta';
export const BLOB_STORE = 'blobs';

export const STORE_NAMES: readonly string[] = [...COLLECTION_NAMES, META_STORE, BLOB_STORE];

export interface IndexedDbBackendOptions {
  /** Defaults to globalThis.indexedDB. Inject a factory for tests or other realms. */
  factory?: IDBFactory;
  name?: string;
  version?: number;
}

function getGlobalFactory(): IDBFactory {
  const factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  if (!factory) {
    throw new Error('IndexedDB is not available in this environment.');
  }
  return factory;
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed.'));
  });
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted.'));
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed.'));
  });
}

/** Opens (and upgrades when needed) the Lumen library database. */
export function openLibraryDatabase(
  factory: IDBFactory = getGlobalFactory(),
  name: string = LIBRARY_DB_NAME,
  version: number = LIBRARY_DB_VERSION,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, version);
    } catch (error) {
      reject(error);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const collection of COLLECTION_NAMES) {
        if (!db.objectStoreNames.contains(collection)) {
          db.createObjectStore(collection, { keyPath: 'id' });
        }
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains(BLOB_STORE)) {
        db.createObjectStore(BLOB_STORE, { keyPath: 'key' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Could not open the library database.'));
  });
}

/** Removes the whole library database. Use only for an explicit reset. */
export function deleteLibraryDatabase(
  factory: IDBFactory = getGlobalFactory(),
  name: string = LIBRARY_DB_NAME,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const request = factory.deleteDatabase(name);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error ?? new Error('Could not delete the library database.'));
    request.onblocked = () => reject(new Error('Could not delete the library database because it is open.'));
  });
}

export class IndexedDbBackend implements LibraryBackend {
  readonly kind = 'indexeddb' as const;
  readonly name: string;
  readonly version: number;
  private readonly factory?: IDBFactory;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(options: IndexedDbBackendOptions = {}) {
    this.factory = options.factory;
    this.name = options.name ?? LIBRARY_DB_NAME;
    this.version = options.version ?? LIBRARY_DB_VERSION;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      const factory = this.factory ?? getGlobalFactory();
      this.dbPromise = openLibraryDatabase(factory, this.name, this.version).then((db) => {
        db.onversionchange = () => {
          db.close();
          this.dbPromise = null;
        };
        return db;
      });
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  private async getRecord<T>(storeName: string, key: string): Promise<T | undefined> {
    const db = await this.open();
    const tx = db.transaction(storeName, 'readonly');
    const result = await requestResult(tx.objectStore(storeName).get(key) as IDBRequest<T | undefined>);
    return result;
  }

  private async putRecord(storeName: string, value: unknown): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(storeName, 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore(storeName).put(value);
    await done;
  }

  private async deleteRecord(storeName: string, key: string): Promise<void> {
    const db = await this.open();
    const tx = db.transaction(storeName, 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore(storeName).delete(key);
    await done;
  }

  async getAll<T>(collection: CollectionName): Promise<T[]> {
    const db = await this.open();
    const tx = db.transaction(collection, 'readonly');
    return requestResult(tx.objectStore(collection).getAll() as IDBRequest<T[]>);
  }

  async put<T extends { id: string }>(collection: CollectionName, item: T): Promise<void> {
    await this.putRecord(collection, item);
  }

  async delete(collection: CollectionName, id: string): Promise<void> {
    await this.deleteRecord(collection, id);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    const record = await this.getRecord<{ key: string; value: T }>(META_STORE, key);
    return record?.value;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    await this.putRecord(META_STORE, { key, value });
  }

  async getBlob(key: string): Promise<StoredBlob | undefined> {
    return this.getRecord<StoredBlob>(BLOB_STORE, key);
  }

  async putBlob(blob: StoredBlob): Promise<void> {
    await this.putRecord(BLOB_STORE, blob);
  }

  async deleteBlob(key: string): Promise<void> {
    await this.deleteRecord(BLOB_STORE, key);
  }

  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    if (!pending) return;
    try {
      const db = await pending;
      db.close();
    } catch {
      // Opening failed; nothing to close.
    }
  }
}
