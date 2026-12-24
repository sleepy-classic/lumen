/* Account sync adapter backed by the real shell library (IndexedDB module).
   The shell library is the source of truth on the device: read() builds the
   snapshot from its playlists, liked songs and tombstones; write() applies a
   merged snapshot back into it. Guests never trigger reads or writes. */
import {
  getLibrary,
  notifyLibraryChanged,
  whenLibraryReady,
  type LibPlaylist,
  type TrackWithStats,
} from './library';
import * as store from './store';

export interface SyncPlaylist {
  id: string;
  title: string;
  trackIds: string[];
  updatedAt: number;
  deleted?: boolean;
}

export interface SyncFavorite {
  trackId: string;
  updatedAt: number;
  deleted?: boolean;
}

export interface LibrarySnapshot {
  version: 1;
  playlists: SyncPlaylist[];
  favorites: SyncFavorite[];
  preferences: { value: Record<string, unknown>; updatedAt: number } | null;
  updatedAt: number;
}

interface AdapterState {
  localToRemote: Record<string, string>;
  remoteToLocal: Record<string, string>;
  last: LibrarySnapshot | null;
}

const KEY = 'lumen.shell.sync.v1';

function emptySnapshot(): LibrarySnapshot {
  return { version: 1, playlists: [], favorites: [], preferences: null, updatedAt: 0 };
}

function loadState(): AdapterState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AdapterState>;
      return {
        localToRemote: parsed.localToRemote && typeof parsed.localToRemote === 'object' ? parsed.localToRemote : {},
        remoteToLocal: parsed.remoteToLocal && typeof parsed.remoteToLocal === 'object' ? parsed.remoteToLocal : {},
        last: parsed.last && typeof parsed.last === 'object' ? (parsed.last as LibrarySnapshot) : null,
      };
    }
  } catch {
    /* corrupted or blocked storage: start with empty mapping */
  }
  return { localToRemote: {}, remoteToLocal: {}, last: null };
}

function saveState(state: AdapterState): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep the mapping in memory */
  }
}

function stamp(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

function sanitize(input: any): LibrarySnapshot {
  if (!input || typeof input !== 'object') return emptySnapshot();
  const rawPlaylists: any[] = Array.isArray(input.playlists) ? input.playlists : [];
  const byPlaylist = new Map<string, SyncPlaylist>();
  for (const raw of rawPlaylists) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') continue;
    const item: SyncPlaylist = {
      id: raw.id,
      title: typeof raw.title === 'string' ? raw.title : '',
      trackIds: Array.isArray(raw.trackIds) ? raw.trackIds.filter((id: unknown): id is string => typeof id === 'string') : [],
      updatedAt: stamp(raw.updatedAt),
      ...(raw.deleted === true ? { deleted: true } : {}),
    };
    const old = byPlaylist.get(item.id);
    if (!old || item.updatedAt >= old.updatedAt) byPlaylist.set(item.id, item);
  }
  const rawFavorites: any[] = Array.isArray(input.favorites) ? input.favorites : [];
  const byFavorite = new Map<string, SyncFavorite>();
  for (const raw of rawFavorites) {
    if (!raw || typeof raw !== 'object' || typeof raw.trackId !== 'string' || raw.trackId === '') continue;
    const item: SyncFavorite = {
      trackId: raw.trackId,
      updatedAt: stamp(raw.updatedAt),
      ...(raw.deleted === true ? { deleted: true } : {}),
    };
    const old = byFavorite.get(item.trackId);
    if (!old || item.updatedAt >= old.updatedAt) byFavorite.set(item.trackId, item);
  }
  let preferences: LibrarySnapshot['preferences'] = null;
  const rp = input.preferences;
  if (rp && typeof rp === 'object' && rp.value && typeof rp.value === 'object') {
    preferences = { value: rp.value as Record<string, unknown>, updatedAt: stamp(rp.updatedAt) };
  }
  let updatedAt = stamp(input.updatedAt);
  for (const p of byPlaylist.values()) updatedAt = Math.max(updatedAt, p.updatedAt);
  for (const f of byFavorite.values()) updatedAt = Math.max(updatedAt, f.updatedAt);
  if (preferences) updatedAt = Math.max(updatedAt, preferences.updatedAt);
  return {
    version: 1,
    playlists: [...byPlaylist.values()],
    favorites: [...byFavorite.values()],
    preferences,
    updatedAt,
  };
}

async function ensureTrack(lib: NonNullable<ReturnType<typeof getLibrary>>, trackId: string): Promise<boolean> {
  if (lib.getTrack(trackId)) return true;
  const shell = store.resolveTrack(trackId);
  if (!shell) return false;
  try {
    await lib.ensureCatalogTracks([
      {
        id: shell.id,
        title: shell.title,
        artist: shell.artist,
        album: shell.album,
        genre: shell.genre,
        year: shell.year ?? null,
        durationSec: shell.duration || null,
        addedAt: Date.now(),
      },
    ]);
  } catch {
    return false;
  }
  return Boolean(lib.getTrack(trackId));
}

export interface ShellSyncAdapter {
  read(): LibrarySnapshot;
  write(snapshot: LibrarySnapshot): Promise<boolean>;
  isApplying(): boolean;
}

export function createShellLibraryAdapter(): ShellSyncAdapter {
  const state = loadState();
  let applying = false;
  let chain: Promise<boolean> = Promise.resolve(true);

  function read(): LibrarySnapshot {
    const lib = getLibrary();
    const previous = state.last || emptySnapshot();
    if (!lib) return previous;

    const now = Date.now();
    const allPlaylists: LibPlaylist[] = lib.listPlaylists({ includeDeleted: true }).filter((p) => p.kind === 'manual');
    const presentLocal = new Set<string>();
    const playlists: SyncPlaylist[] = [];
    for (const playlist of allPlaylists) {
      presentLocal.add(playlist.id);
      const remoteId = state.localToRemote[playlist.id] || playlist.id;
      state.localToRemote[playlist.id] = remoteId;
      state.remoteToLocal[remoteId] = playlist.id;
      if (playlist.deletedAt !== null) {
        playlists.push({ id: remoteId, title: playlist.name, trackIds: [], updatedAt: playlist.deletedAt, deleted: true });
      } else {
        playlists.push({
          id: remoteId,
          title: playlist.name,
          trackIds: [...playlist.trackIds],
          updatedAt: playlist.updatedAt,
        });
      }
    }
    /* Keep tombstones, and turn locally removed active records into tombstones. */
    const activeRemote = new Set(playlists.filter((p) => !p.deleted).map((p) => p.id));
    for (const old of previous.playlists) {
      if (activeRemote.has(old.id)) continue;
      const already = playlists.some((p) => p.id === old.id);
      if (old.deleted === true) {
        if (!already) playlists.push(old);
      } else if (!already) {
        playlists.push({ id: old.id, title: old.title, trackIds: [], updatedAt: Math.max(now, old.updatedAt + 1), deleted: true });
      }
    }

    const liked: TrackWithStats[] = lib.listLiked({ query: { explicit: 'include' } });
    const likedIds = new Set(liked.map((t) => t.id));
    const favorites: SyncFavorite[] = liked.map((track) => ({
      trackId: track.id,
      updatedAt: track.likedAt ?? now,
    }));
    for (const old of previous.favorites) {
      if (likedIds.has(old.trackId)) continue;
      const already = favorites.some((f) => f.trackId === old.trackId);
      if (old.deleted === true) {
        if (!already) favorites.push(old);
      } else if (!already) {
        favorites.push({ trackId: old.trackId, updatedAt: Math.max(now, old.updatedAt + 1), deleted: true });
      }
    }

    const snapshot = sanitize({
      version: 1,
      playlists,
      favorites,
      preferences: previous.preferences,
      updatedAt: Math.max(now, previous.updatedAt),
    });
    state.last = snapshot;
    saveState(state);
    return snapshot;
  }

  async function apply(snapshotInput: LibrarySnapshot): Promise<boolean> {
    applying = true;
    let changed = false;
    try {
      await whenLibraryReady();
      const lib = getLibrary();
      if (!lib) return false;
      const snapshot = sanitize(snapshotInput);

      for (const item of snapshot.playlists) {
        const localId = state.remoteToLocal[item.id] || item.id;
        const existing = lib.getPlaylist(localId);
        if (item.deleted) {
          if (existing && existing.deletedAt === null) {
            await lib.deletePlaylist(existing.id);
            changed = true;
          }
          continue;
        }
        const name = item.title.trim() || existing?.name || 'Playlist';
        const validIds: string[] = [];
        for (const trackId of item.trackIds) {
          if (await ensureTrack(lib, trackId)) validIds.push(trackId);
        }
        if (!existing) {
          const created = await lib.createPlaylist({ name, trackIds: validIds, cover: { kind: 'generated' } });
          state.remoteToLocal[item.id] = created.id;
          state.localToRemote[created.id] = item.id;
          changed = true;
          continue;
        }
        state.remoteToLocal[item.id] = existing.id;
        state.localToRemote[existing.id] = item.id;
        if (existing.deletedAt !== null) {
          const restored = await lib.restorePlaylist(existing.id);
          if (name !== restored.name) await lib.updatePlaylist(existing.id, { name });
          if (validIds.join('\u0000') !== restored.trackIds.join('\u0000')) await lib.setPlaylistTracks(existing.id, validIds);
          changed = true;
          continue;
        }
        if (name !== existing.name) {
          await lib.updatePlaylist(existing.id, { name });
          changed = true;
        }
        if (validIds.join('\u0000') !== existing.trackIds.join('\u0000')) {
          await lib.setPlaylistTracks(existing.id, validIds);
          changed = true;
        }
      }

      for (const fav of snapshot.favorites) {
        const track = lib.getTrack(fav.trackId);
        if (fav.deleted) {
          if (track && lib.isLiked(fav.trackId)) {
            await lib.setLiked(fav.trackId, false);
            changed = true;
          }
          continue;
        }
        if (!track && !(await ensureTrack(lib, fav.trackId))) continue;
        if (!lib.isLiked(fav.trackId)) {
          await lib.setLiked(fav.trackId, true);
          changed = true;
        }
      }

      state.last = snapshot;
      saveState(state);
      if (changed) notifyLibraryChanged();
      return true;
    } catch {
      return false;
    } finally {
      applying = false;
    }
  }

  return {
    read,
    write(snapshotInput: LibrarySnapshot): Promise<boolean> {
      /* Serialize applies so two quick syncs cannot race on the same playlist. */
      chain = chain.then(() => apply(snapshotInput)).catch(() => false);
      return chain;
    },
    isApplying(): boolean {
      return applying;
    },
  };
}
