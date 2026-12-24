import { IMAGE_CACHE, META_CACHE, SHELL_CACHE_PREFIX, offlineSupported } from './offline';

/* Lazy storage-manager helpers: inspect and clear Cache API stores. Kept out of
   the first-load offline.ts module. */

export { IMAGE_CACHE, META_CACHE };

export interface CachedEntryInfo {
  url: string;
  bytes: number;
}

export interface CacheInfo {
  name: string;
  entries: CachedEntryInfo[];
  bytes: number;
  supported: boolean;
}

/** Lists the cached responses of one Cache API store with their byte sizes. */
export async function inspectCache(name: string): Promise<CacheInfo> {
  if (!offlineSupported() || typeof caches.open !== 'function') return { name, entries: [], bytes: 0, supported: false };
  try {
    const cache = await caches.open(name);
    const keys = await cache.keys();
    const entries: CachedEntryInfo[] = [];
    let total = 0;
    for (const req of keys) {
      let bytes = 0;
      try {
        const res = await cache.match(req);
        if (res) {
          const len = Number(res.headers.get('Content-Length') || 0);
          if (Number.isFinite(len) && len > 0) bytes = len;
          else if (res.type !== 'opaque') bytes = (await res.clone().blob()).size;
        }
      } catch {
        bytes = 0;
      }
      entries.push({ url: req.url, bytes });
      total += bytes;
    }
    return { name, entries, bytes: total, supported: true };
  } catch {
    return { name, entries: [], bytes: 0, supported: false };
  }
}

export async function inspectShellCache(): Promise<CacheInfo> {
  if (!offlineSupported() || typeof caches.keys !== 'function') return { name: SHELL_CACHE_PREFIX, entries: [], bytes: 0, supported: false };
  try {
    const names = (await caches.keys()).filter((key) => key.startsWith(SHELL_CACHE_PREFIX));
    const entries: CachedEntryInfo[] = [];
    let total = 0;
    for (const cacheName of names) {
      const info = await inspectCache(cacheName);
      entries.push(...info.entries);
      total += info.bytes;
    }
    return { name: SHELL_CACHE_PREFIX, entries, bytes: total, supported: true };
  } catch {
    return { name: SHELL_CACHE_PREFIX, entries: [], bytes: 0, supported: false };
  }
}

/** Removes one cache store (cover images, Archive metadata). */
export async function clearCache(name: string): Promise<void> {
  if (!offlineSupported() || typeof caches.delete !== 'function') return;
  try {
    await caches.delete(name);
  } catch {
    /* ignore */
  }
}

export async function isStoragePersisted(): Promise<boolean | null> {
  try {
    if (navigator.storage && typeof navigator.storage.persisted === 'function') {
      return await navigator.storage.persisted();
    }
  } catch {
    /* ignore */
  }
  return null;
}

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (navigator.storage && typeof navigator.storage.persist === 'function') {
      return await navigator.storage.persist();
    }
  } catch {
    /* ignore */
  }
  return false;
}
