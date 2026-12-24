import { useSyncExternalStore } from 'react';
import type { Album, AppState, PlayEvent, Playlist, QueueState, Settings, SleepTimer, Track } from './types';
import { albumMap, albumTracks, registerExtraTracks, trackMap } from './catalog';
import { DEFAULT_THEME, themeMap, normalizeHex } from './theme';
import { uid } from './format';

const KEY = 'lumen.v2';
const LEGACY_KEYS = ['lumen.v1'];

function freshState(): AppState {
  const prefersReduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  let lang: 'en' | 'de' = 'en';
  try {
    const nav = (navigator.languages && navigator.languages[0]) || navigator.language || 'en';
    if (/^de\b/i.test(nav)) lang = 'de';
  } catch {
    /* ignore */
  }
  return {
    settings: { theme: DEFAULT_THEME, customAccent: null, lang, crossfade: false, motion: prefersReduced ? 'calm' : 'full' },
    likes: [],
    playlists: [],
    history: [],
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
  if (!themeMap.has(s.theme)) s.theme = base.settings.theme;
  s.customAccent = s.customAccent ? normalizeHex(s.customAccent) : null;
  if (s.lang !== 'en' && s.lang !== 'de') s.lang = 'en';
  if (!['full', 'calm', 'off'].includes(s.motion)) s.motion = 'full';
  const q: QueueState = { ...base.queue, ...(r.queue || {}) };
  if (!Array.isArray(q.ids)) q.ids = [];
  if (!Array.isArray(q.order) || q.order.length !== q.ids.length) q.order = q.ids.map((_, i) => i);
  q.index = Math.max(0, Math.min(q.ids.length - 1, Number(q.index) || 0));
  q.volume = Math.max(0, Math.min(1, typeof q.volume === 'number' ? q.volume : 1));
  q.repeat = ['off', 'all', 'one'].includes(q.repeat) ? q.repeat : 'off';
  return {
    settings: s,
    likes: Array.isArray(r.likes) ? r.likes.filter((x) => typeof x === 'string') : [],
    playlists: Array.isArray(r.playlists)
      ? r.playlists
          .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string' && Array.isArray(p.trackIds))
          .map((p) => ({ id: p.id, name: p.name, trackIds: p.trackIds.filter((x) => typeof x === 'string'), createdAt: p.createdAt || Date.now(), updatedAt: p.updatedAt || Date.now() }))
      : [],
    history: Array.isArray(r.history)
      ? r.history.filter((e) => e && typeof e.trackId === 'string' && typeof e.at === 'number' && typeof e.ms === 'number').slice(-800)
      : [],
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
  return trackMap.get(id) || state.trackCache[id];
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

/* ---------- likes ---------- */

export function toggleLike(track: Track): boolean {
  cacheTrack(track);
  let liked = false;
  set((s) => {
    const has = s.likes.includes(track.id);
    liked = !has;
    return { ...s, likes: has ? s.likes.filter((x) => x !== track.id) : [track.id, ...s.likes] };
  });
  return liked;
}

/* ---------- playlists ---------- */

export function createPlaylist(name: string, trackIds: string[] = []): Playlist {
  const now = Date.now();
  const pl: Playlist = { id: uid('pl'), name: name.trim().slice(0, 60) || 'Playlist', trackIds: [...trackIds], createdAt: now, updatedAt: now };
  set((s) => ({ ...s, playlists: [pl, ...s.playlists] }));
  return pl;
}

export function renamePlaylist(id: string, name: string): void {
  const clean = name.trim().slice(0, 60);
  if (!clean) return;
  set((s) => ({ ...s, playlists: s.playlists.map((p) => (p.id === id ? { ...p, name: clean, updatedAt: Date.now() } : p)) }));
}

export function deletePlaylist(id: string): void {
  set((s) => ({ ...s, playlists: s.playlists.filter((p) => p.id !== id) }));
}

export function addToPlaylist(playlistId: string, track: Track): 'added' | 'exists' | 'missing' {
  cacheTrack(track);
  let result: 'added' | 'exists' | 'missing' = 'missing';
  set((s) => ({
    ...s,
    playlists: s.playlists.map((p) => {
      if (p.id !== playlistId) return p;
      if (p.trackIds.includes(track.id)) {
        result = 'exists';
        return p;
      }
      result = 'added';
      return { ...p, trackIds: [...p.trackIds, track.id], updatedAt: Date.now() };
    }),
  }));
  return result;
}

export function removeFromPlaylist(playlistId: string, trackId: string): void {
  set((s) => ({
    ...s,
    playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((x) => x !== trackId), updatedAt: Date.now() } : p)),
  }));
}

export function reorderPlaylist(playlistId: string, from: number, to: number): void {
  set((s) => ({
    ...s,
    playlists: s.playlists.map((p) => {
      if (p.id !== playlistId) return p;
      if (from < 0 || from >= p.trackIds.length || to < 0 || to >= p.trackIds.length || from === to) return p;
      const ids = [...p.trackIds];
      const [moved] = ids.splice(from, 1);
      ids.splice(to, 0, moved);
      return { ...p, trackIds: ids, updatedAt: Date.now() };
    }),
  }));
}

export function replacePlaylists(playlists: Playlist[]): void {
  set((s) => ({ ...s, playlists }));
}

/* ---------- history ---------- */

export function recordListen(track: Track, deltaMs: number): void {
  cacheTrack(track);
  set((s) => {
    const history = [...s.history];
    let idx = -1;
    for (let i = history.length - 1; i >= 0; i--) {
      if (history[i].trackId === track.id) {
        idx = i;
        break;
      }
    }
    const now = Date.now();
    if (idx >= 0 && now - history[idx].at < 8 * 3600 * 1000) {
      const prev = history.splice(idx, 1)[0];
      const next: PlayEvent = { ...prev, ms: prev.ms + Math.max(0, deltaMs) };
      history.push(next);
    } else {
      history.push({ trackId: track.id, at: now, ms: Math.max(0, deltaMs) });
    }
    return { ...s, history: history.slice(-800) };
  });
}

/** Recently played tracks, newest first, without repeats. */
export function recentlyPlayed(limit = 20): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (let i = state.history.length - 1; i >= 0 && out.length < limit; i--) {
    const id = state.history[i].trackId;
    if (seen.has(id)) continue;
    seen.add(id);
    const t = resolveTrack(id);
    if (t) out.push(t);
  }
  return out;
}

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
