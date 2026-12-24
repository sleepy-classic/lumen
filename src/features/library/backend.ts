// Storage contract plus an in-memory backend for tests and non-browser use.

import type { CollectionName, StoredBlob } from './types.ts';
import { IndexedDbBackend, type IndexedDbBackendOptions } from './idb.ts';

export interface LibraryBackend {
  readonly kind: string;
  getAll<T>(collection: CollectionName): Promise<T[]>;
  put<T extends { id: string }>(collection: CollectionName, item: T): Promise<void>;
  delete(collection: CollectionName, id: string): Promise<void>;
  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;
  getBlob(key: string): Promise<StoredBlob | undefined>;
  putBlob(blob: StoredBlob): Promise<void>;
  deleteBlob(key: string): Promise<void>;
  close?(): Promise<void> | void;
}

/** Creates the default IndexedDB backend. The database opens on first use. */
export function createIndexedDbBackend(options: IndexedDbBackendOptions = {}): IndexedDbBackend {
  return new IndexedDbBackend(options);
}

/** In-memory backend with the same contract as IndexedDB. Values are cloned on the way in and out. */
export class MemoryBackend implements LibraryBackend {
  readonly kind = 'memory' as const;
  private readonly collections: Record<CollectionName, Map<string, unknown>> = {
    tracks: new Map(),
    playlists: new Map(),
    folders: new Map(),
    playEvents: new Map(),
  };
  private readonly meta = new Map<string, unknown>();
  private readonly blobs = new Map<string, StoredBlob>();

  async getAll<T>(collection: CollectionName): Promise<T[]> {
    return Array.from(this.collections[collection].values()).map((value) => structuredClone(value) as T);
  }

  async put<T extends { id: string }>(collection: CollectionName, item: T): Promise<void> {
    this.collections[collection].set(item.id, structuredClone(item));
  }

  async delete(collection: CollectionName, id: string): Promise<void> {
    this.collections[collection].delete(id);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    if (!this.meta.has(key)) return undefined;
    return structuredClone(this.meta.get(key)) as T;
  }

  async setMeta(key: string, value: unknown): Promise<void> {
    this.meta.set(key, structuredClone(value));
  }

  async getBlob(key: string): Promise<StoredBlob | undefined> {
    const blob = this.blobs.get(key);
    return blob ? { ...blob } : undefined;
  }

  async putBlob(blob: StoredBlob): Promise<void> {
    this.blobs.set(blob.key, { ...blob });
  }

  async deleteBlob(key: string): Promise<void> {
    this.blobs.delete(key);
  }

  close(): void {
    // Nothing to release.
  }
}

export { IndexedDbBackend } from './idb.ts';
export type { IndexedDbBackendOptions } from './idb.ts';
