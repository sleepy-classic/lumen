import { useSyncExternalStore } from 'react';
import type { Album, AppState, QueueState, Settings, SleepTimer, Track } from './types';
import { albumMap, albumTracks, registerExtraTracks, trackMap } from './catalog';
import { liveTrack } from './shows';

const KEY = 'lumen.v2';
const LEGACY_KEYS = ['lumen.v1'];

function freshState(): AppState {
  let lang: 'en' | 'de' = 'en';
  try {
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
    if (/^de\b/i.test(nav)) lang = 'de';
  } catch {
    /* ignore */
  }
  return {
    settings: { lang, crossfade: false },
    pinned: [],
    recentSearches: [],
    queue: { ids: [], order: [], index: 0, source: '', sourceId: '', position: 0, shuffle: false, repeat: 'off', volume: 1, muted: false },
    sleepTimer: null,
    sync: {},
    trackCache: {},
  };
}

function sanitize(raw: unknown): AppState {
  const base = freshState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<AppState>;
  const s: Settings = { ...base.settings, ...(r.settings || {}) };
  if (s.lang !== 'en' && s.lang !== 'de') s.lang = 'en';
  s.crossfade = s.crossfade === true;
  s.offlineOnly = s.offlineOnly === true;
  const q: QueueState = { ...base.queue, ...(r.queue || {}) };
  if (!Array.isArray(q.ids)) q.ids = [];
  if (!Array.isArray(q.order) || q.order.length !== q.ids.length) q.order = q.ids.map((_, i) => i);
  q.index = Math.max(0, Math.min(q.ids.length - 1, Number(q.index) || 0));
  q.volume = Math.max(0, Math.min(1, typeof q.volume === 'number' ? q.volume : 1));
  q.repeat = ['off', 'all', 'one'].includes(q.repeat) ? q.repeat : 'off';
  return {
    settings: s,
    pinned: Array.isArray(r.pinned) ? r.pinned.filter((x) => typeof x === 'string') : [],
    recentSearches: Array.isArray(r.recentSearches) ? r.recentSearches.filter((x) => typeof x === 'string').slice(0, 6) : [],
    queue: q,
    sleepTimer: r.sleepTimer && typeof r.sleepTimer === 'object' && typeof (r.sleepTimer as { endsAt?: number }).endsAt === 'number' ? (r.sleepTimer as SleepTimer) : null,
    sync: r.sync && typeof r.sync === 'object' ? r.sync : {},
    trackCache: r.trackCache && typeof r.trackCache === 'object' ? r.trackCache : {},
  };
}

function load(): AppState {
  try {
    for (const k of LEGACY_KEYS) localStorage.removeItem(k);
    const raw = localStorage.getItem(KEY);
    if (raw) return sanitize(JSON.parse(raw));
  } catch {
    /* corrupted or blocked storage: start fresh */
  }
  return freshState();
}

let state: AppState = load();
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | null = null;

export function flush(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep running in memory */
  }
}

function persist(): void {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flush();
  }, 180);
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
}

export function getState(): AppState {
  return state;
}

export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

function set(updater: (s: AppState) => AppState): void {
  state = updater(state);
  persist();
  listeners.forEach((l) => l());
}

export function useStore<T>(selector: (s: AppState) => T): T {
  return useSyncExternalStore(
    subscribe,
    () => selector(state),
    () => selector(state),
  );
}

/* ---------- settings ---------- */

export function setSettings(patch: Partial<Settings>): void {
  set((s) => ({ ...s, settings: { ...s.settings, ...patch } }));
}

/* ---------- track resolution ---------- */

export function resolveTrack(id: string | null | undefined): Track | undefined {
  if (!id) return undefined;
  return trackMap.get(id) || liveTrack(id) || state.trackCache[id];
}

export function cacheTracks(tracks: Track[]): void {
  const fresh = tracks.filter((t) => !trackMap.has(t.id) && !state.trackCache[t.id]);
  if (!fresh.length) return;
  registerExtraTracks(fresh);
  set((s) => {
    const trackCache = { ...s.trackCache };
    for (const t of fresh) trackCache[t.id] = t;
    return { ...s, trackCache };
  });
}

export function cacheTrack(track: Track): void {
  if (!trackMap.has(track.id) && !state.trackCache[track.id]) cacheTracks([track]);
}

export function removeCachedTrack(id: string): void {
  if (!(id in state.trackCache)) return;
  set((s) => {
    const trackCache = { ...s.trackCache };
    delete trackCache[id];
    return { ...s, trackCache };
  });
}

export interface AlbumBundle {
  album: Album;
  tracks: Track[];
}

/** Album lookup across the seed catalog and live-search results cached on this device. */
export function getAlbumBundle(albumId: string): AlbumBundle | null {
  const seed = albumMap.get(albumId);
  if (seed) return { album: seed, tracks: albumTracks.get(albumId) || [] };
  const list = Object.values(state.trackCache)
    .filter((t) => t.albumId === albumId)
    .sort((a, b) => a.trackNo - b.trackNo);
  if (!list.length) return null;
  const first = list[0];
  const album: Album = {
    id: albumId,
    title: first.album,
    artist: first.albumArtist || first.artist,
    genre: first.genre,
    year: first.year,
    license: first.license,
    cover: first.cover,
    sourceUrl: first.sourceUrl,
    trackCount: list.length,
    duration: list.reduce((a, t) => a + t.duration, 0),
  };
  return { album, tracks: list };
}

export function allCachedTracks(): Track[] {
  return Object.values(state.trackCache);
}

/* ---------- search history ---------- */

export function rememberSearch(q: string): void {
  const clean = q.trim().slice(0, 60);
  if (clean.length < 2) return;
  set((s) => ({ ...s, recentSearches: [clean, ...s.recentSearches.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 6) }));
}

export function clearSearches(): void {
  set((s) => ({ ...s, recentSearches: [] }));
}

/* ---------- offline pins ---------- */

export function addPinned(track: Track): void {
  cacheTrack(track);
  set((s) => (s.pinned.includes(track.id) ? s : { ...s, pinned: [track.id, ...s.pinned] }));
}

export function removePinned(id: string): void {
  set((s) => ({ ...s, pinned: s.pinned.filter((x) => x !== id) }));
}

export function clearPinned(): void {
  set((s) => ({ ...s, pinned: [] }));
}

/* ---------- queue & player persistence ---------- */

let lastQueueWrite = 0;
export function saveQueue(patch: Partial<QueueState>, force = false): void {
  const now = Date.now();
  if (!force && now - lastQueueWrite < 250) return;
  lastQueueWrite = now;
  set((s) => ({ ...s, queue: { ...s.queue, ...patch } }));
}

export function setSleepTimer(timer: SleepTimer): void {
  set((s) => ({ ...s, sleepTimer: timer }));
}

export function setSync(sync: AppState['sync']): void {
  set((s) => ({ ...s, sync }));
}

/** Test hook: resets all local data. Not used by the UI. */
export function wipeAll(): void {
  state = freshState();
  flush();
  listeners.forEach((l) => l());
}
