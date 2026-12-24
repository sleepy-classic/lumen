import type { Track } from './types';

/* Offline pinning: pinned tracks are stored whole in the Cache API and served
   back by the service worker, including HTTP range requests that iOS needs. */

export const TRACK_CACHE = 'lumen-tracks-v1';
export const IMAGE_CACHE = 'lumen-img-v1';
export const META_CACHE = 'lumen-meta-v1';
export const SHELL_CACHE_PREFIX = 'lumen-shell-';

export function offlineSupported(): boolean {
  return typeof caches !== 'undefined' && typeof fetch !== 'undefined';
}

export function syncStorageSupported(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.storage && navigator.storage.estimate);
}

export async function pinTrack(track: Track): Promise<{ bytes: number }> {
  if (!offlineSupported()) throw new Error('offline-unsupported');
  const cache = await caches.open(TRACK_CACHE);
  const res = await fetch(track.src, { mode: 'cors', credentials: 'omit' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  if (buf.byteLength < 1024) throw new Error('empty-response');
  const clean = new Response(buf, {
    status: 200,
    statusText: 'OK',
    headers: {
      'Content-Type': 'audio/mpeg',
      'Content-Length': String(buf.byteLength),
      'Accept-Ranges': 'bytes',
    },
  });
  await cache.put(track.src, clean);
  return { bytes: buf.byteLength };
}

export async function unpinTrack(track: Track): Promise<void> {
  if (!offlineSupported()) return;
  try {
    const cache = await caches.open(TRACK_CACHE);
    await cache.delete(track.src);
  } catch {
    /* ignore */
  }
}

export async function isTrackCached(track: Track): Promise<boolean> {
  if (!offlineSupported()) return false;
  try {
    const cache = await caches.open(TRACK_CACHE);
    return Boolean(await cache.match(track.src));
  } catch {
    return false;
  }
}

export async function clearTrackCache(): Promise<void> {
  if (!offlineSupported()) return;
  try {
    if ('caches' in window) await caches.delete(TRACK_CACHE);
  } catch {
    /* ignore */
  }
}

export interface StorageInfo {
  usage: number;
  quota: number;
  supported: boolean;
}

export async function storageInfo(): Promise<StorageInfo> {
  try {
    if (navigator.storage && navigator.storage.estimate) {
      const est = await navigator.storage.estimate();
      return { usage: est.usage || 0, quota: est.quota || 0, supported: true };
    }
  } catch {
    /* ignore */
  }
  return { usage: 0, quota: 0, supported: false };
}
