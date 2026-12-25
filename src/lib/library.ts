import { useEffect, useState, useSyncExternalStore } from 'react';
import {
  COVER_PALETTE_KEYS,
  MAX_AUDIO_FILE_BYTES,
  downloadTextFile,
  generatedCoverSvg,
  isLibraryError,
  openLibrary,
  pickFiles,
  plural as modulePlural,
  t as moduleT,
  type AudioImportResult,
  type Badge,
  type ListeningStreaks,
  type BinEntry,
  type CatalogTrackInput,
  type CoverPalette,
  type DuplicateGroup,
  type FolderView,
  type HomeSummary,
  type Library,
  type LibrarySettings,
  type PlayEvent,
  type Playlist as LibPlaylist,
  type PlaylistImportResult,
  type PlaylistQuery,
  type PlaylistSortKey,
  type PlaylistView,
  type SmartRule,
  type SmartRules,
  type SortOption,
  type Track as LibTrack,
  type TrackListOptions,
  type TrackQuery,
  type TrackSortKey,
  type TrackWithStats,
  type AudioRejectReason,
} from '../features/library';
import { catalogStats, trackMap as catalogTrackMap, tracks as catalogTracks } from './catalog';
import type { License, Track as ShellTrack } from './types';
import * as store from './store';

export { COVER_PALETTE_KEYS, MAX_AUDIO_FILE_BYTES };
export type {
  AudioImportResult,
  Badge,
  BinEntry,
  CoverPalette,
  ListeningStreaks,
  DuplicateGroup,
  FolderView,
  HomeSummary,
  LibrarySettings,
  LibPlaylist,
  LibTrack,
  PlayEvent,
  PlaylistImportResult,
  PlaylistView,
  SmartRule,
  SmartRules,
  AudioRejectReason,
  TrackListOptions,
  TrackQuery,
  TrackSortKey,
  TrackWithStats,
};

/* -------------------------------------------------------------------------- */
/* Boot, subscriptions and legacy migration                                   */
/* -------------------------------------------------------------------------- */

const MIGRATED_KEY = 'lumen.library.migrated.v1';
const LEGACY_KEY = 'lumen.v2';

interface LegacySnapshot {
  likes?: unknown;
  playlists?: unknown;
  history?: unknown;
}

// Capture the old shell state before the trimmed store rewrites localStorage.
let legacySnapshot: LegacySnapshot | null = null;
try {
  if (typeof localStorage !== 'undefined' && !localStorage.getItem(MIGRATED_KEY)) {
    const raw = localStorage.getItem(LEGACY_KEY);
    if (raw) legacySnapshot = JSON.parse(raw) as LegacySnapshot;
  }
} catch {
  legacySnapshot = null;
}

let library: Library | null = null;
let ready = false;
let bootError: string | null = null;
let version = 0;
let initPromise: Promise<Library> | null = null;
const listeners = new Set<() => void>();

function bump(): void {
  version += 1;
  listeners.forEach((listener) => listener());
}

export function subscribeLibrary(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function useLibraryVersion(): number {
  return useSyncExternalStore(
    subscribeLibrary,
    () => version,
    () => version,
  );
}

export function isLibraryReady(): boolean {
  return ready;
}

export function getLibraryError(): string | null {
  return bootError;
}

export function getLibrary(): Library | null {
  return library;
}

/** Tells subscribers (and account sync) that library records changed. */
export function notifyLibraryChanged(): void {
  bump();
}

/** Opens the library once, seeds the catalog and migrates old shell data. */
export function initLibrary(): Promise<Library> {
  if (initPromise) return initPromise;
  initPromise = boot();
  return initPromise;
}

export async function whenLibraryReady(): Promise<Library> {
  return initLibrary();
}

async function boot(): Promise<Library> {
  try {
    const lang = store.getState().settings.lang;
    const lib = await openLibrary({
      locale: lang,
      getStorageEstimate: async () => {
        try {
          return navigator.storage?.estimate ? await navigator.storage.estimate() : null;
        } catch {
          return null;
        }
      },
    });
    library = lib;

    const baseAdded = Date.parse(catalogStats.builtAt) || Date.now();
    const seed: CatalogTrackInput[] = catalogTracks.map((track, index) => ({
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      genre: track.genre,
      year: track.year ?? null,
      durationSec: track.duration,
      explicit: false,
      addedAt: baseAdded - index * 60000,
    }));
    await lib.ensureCatalogTracks(seed);
    await migrateLegacyState(lib);
    if (lang !== lib.getLocale()) await lib.setLocale(lang);
    await refreshLocalTracks(lib);
    ready = true;
    bump();
    return lib;
  } catch (error) {
    bootError = (error as Error)?.message || String(error);
    bump();
    throw error;
  }
}

async function migrateLegacyState(lib: Library): Promise<void> {
  const old = legacySnapshot;
  legacySnapshot = null;
  try {
    if (!old) {
      localStorage.setItem(MIGRATED_KEY, '1');
      return;
    }
    const known = new Set(lib.listTracks({ query: { explicit: 'include' } }).map((track) => track.id));
    if (Array.isArray(old.likes)) {
      for (const id of old.likes) {
        if (typeof id === 'string' && known.has(id)) await lib.setLiked(id, true);
      }
    }
    if (Array.isArray(old.playlists)) {
      for (const raw of old.playlists) {
        if (!raw || typeof raw !== 'object') continue;
        const p = raw as { name?: unknown; trackIds?: unknown };
        const name = typeof p.name === 'string' ? p.name.trim() : '';
        if (!name) continue;
        const ids = Array.isArray(p.trackIds)
          ? [...new Set(p.trackIds.filter((id): id is string => typeof id === 'string' && known.has(id)))]
          : [];
        await lib.createPlaylist({ name, trackIds: ids, cover: { kind: 'generated' } });
      }
    }
    if (Array.isArray(old.history)) {
      for (const raw of old.history) {
        if (!raw || typeof raw !== 'object') continue;
        const e = raw as { trackId?: unknown; at?: unknown; ms?: unknown };
        if (typeof e.trackId !== 'string' || !known.has(e.trackId)) continue;
        if (typeof e.ms !== 'number' || !Number.isFinite(e.ms) || e.ms < 0) continue;
        await lib.recordPlay({
          trackId: e.trackId,
          startedAt: typeof e.at === 'number' ? e.at : Date.now(),
          msPlayed: Math.round(e.ms),
          completed: false,
        });
      }
    }
    localStorage.setItem(MIGRATED_KEY, '1');
  } catch {
    try {
      localStorage.setItem(MIGRATED_KEY, '1');
    } catch {
      /* ignore */
    }
  }
}

/* -------------------------------------------------------------------------- */
/* Library tracks <-> shell tracks                                            */
/* -------------------------------------------------------------------------- */

const LOCAL_LICENSE: License = {
  code: 'Local',
  name: 'Local audio file on this device',
  url: '',
};

const localUrls = new Map<string, string>();
const uploadedCoverUrls = new Map<string, string>();

function toShellLocalTrack(track: LibTrack, src: string): ShellTrack {
  const artist = track.artist || 'Unknown artist';
  return {
    id: track.id,
    title: track.title,
    artist,
    albumArtist: artist,
    album: track.album || 'Local file',
    albumId: `local-${track.id}`,
    genre: track.genre || 'Local',
    year: track.year ?? undefined,
    trackNo: 0,
    duration: track.durationSec ?? 0,
    size: track.audio?.size ?? 0,
    src,
    license: LOCAL_LICENSE,
    cover: '',
    sourceUrl: '',
    source: 'local',
  };
}

async function refreshLocalTracks(lib: Library): Promise<void> {
  const local = lib.listTracks({ query: { explicit: 'include' } }).filter((track) => !catalogTrackMap.has(track.id) && track.audio);
  const shells: ShellTrack[] = [];
  for (const track of local) {
    let url = localUrls.get(track.id);
    if (!url) {
      try {
        const created = await lib.createPlaybackUrl(track.id);
        if (!created) continue;
        url = created;
        localUrls.set(track.id, url);
      } catch {
        continue;
      }
    }
    shells.push(toShellLocalTrack(track, url));
  }
  if (shells.length) store.cacheTracks(shells);
}

/** True when the track has audio we can play (catalog stream or imported local file). */
export function isPlayableLibraryTrack(track: LibTrack): boolean {
  return catalogTrackMap.has(track.id) || track.audio !== null;
}

/** Maps a module track to the shell Track shape, or null when it has no playable source. */
export function toShellTrack(track: LibTrack): ShellTrack | null {
  const seeded = catalogTrackMap.get(track.id);
  if (seeded) return seeded;
  if (track.audio) {
    const cached = store.resolveTrack(track.id);
    if (cached && cached.src) return cached;
    const src = localUrls.get(track.id) || '';
    return toShellLocalTrack(track, src);
  }
  return store.resolveTrack(track.id) ?? null;
}

export function toShellTracks(tracks: readonly LibTrack[]): ShellTrack[] {
  const out: ShellTrack[] = [];
  for (const track of tracks) {
    const shell = toShellTrack(track);
    if (shell) out.push(shell);
  }
  return out;
}

function ensureTrack(lib: Library, track: ShellTrack): Promise<number> {
  if (lib.getTrack(track.id)) return Promise.resolve(0);
  return lib.ensureCatalogTracks([
    {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      genre: track.genre,
      year: track.year ?? null,
      durationSec: track.duration || null,
      explicit: track.explicit === true,
      addedAt: Date.now(),
    },
  ]);
}

/* -------------------------------------------------------------------------- */
/* Translation helpers                                                        */
/* -------------------------------------------------------------------------- */

export function libraryLocale(): 'en' | 'de' {
  return library?.getLocale() ?? store.getState().settings.lang;
}

export function lt(key: string, params?: Record<string, string | number>): string {
  return library ? library.t(key, params) : moduleT(libraryLocale(), key, params);
}

export function lp(base: string, count: number, params?: Record<string, string | number>): string {
  return library ? library.plural(base, count, params) : modulePlural(libraryLocale(), base, count, params);
}

export function libraryErrorMessage(error: unknown): string {
  if (isLibraryError(error)) {
    switch (error.code) {
      case 'INVALID_NAME':
        return lt('error.nameRequired');
      case 'PLAYLIST_NOT_FOUND':
        return lt('error.playlistNotFound');
      case 'TRACK_NOT_FOUND':
        return lt('error.trackNotFound');
      case 'FOLDER_NOT_FOUND':
        return lt('error.folderNotFound');
      case 'COVER_TOO_LARGE':
        return lt('error.coverTooLarge', { limit: 4 });
      case 'COVER_UNSUPPORTED_TYPE':
        return lt('error.coverType');
      case 'BIN_EXPIRED':
        return lt('error.binExpired');
      default:
        return lt('error.generic');
    }
  }
  return lt('error.generic');
}

export async function setLibraryLocale(lang: 'en' | 'de'): Promise<void> {
  const lib = library;
  if (!lib || lib.getLocale() === lang) return;
  try {
    await lib.setLocale(lang);
    bump();
  } catch {
    /* ignore invalid locale */
  }
}

/* -------------------------------------------------------------------------- */
/* Inventory for shell chrome and debug checks                                */
/* -------------------------------------------------------------------------- */

export function likedCount(): number {
  return library ? library.listLiked().length : 0;
}

export function playlistCount(): number {
  return library ? library.listPlaylists().length : 0;
}

export function isLiked(trackId: string | null | undefined): boolean {
  if (!library || !trackId) return false;
  if (!library.getTrack(trackId)) return false;
  return library.isLiked(trackId);
}

export function getPlaylistName(playlistId: string): string | undefined {
  return library?.getPlaylist(playlistId)?.name;
}

export function getLibrarySettings(): LibrarySettings {
  return library?.getSettings() ?? { privateSession: false, explicitFilter: false, locale: libraryLocale() };
}

export interface LibraryDebugState {
  ready: boolean;
  likes: string[];
  playlists: Array<{ id: string; name: string; kind: string; pinnedAt: number | null; trackIds: string[] }>;
  settings: LibrarySettings;
}

/** Snapshot for window.__lumen.library (e2e checks and diagnostics). */
export function getLibraryState(): LibraryDebugState {
  const lib = library;
  if (!lib) {
    return { ready: false, likes: [], playlists: [], settings: getLibrarySettings() };
  }
  const playlists = lib.listPlaylists().map((playlist) => ({
    id: playlist.id,
    name: playlist.name,
    kind: playlist.kind,
    pinnedAt: playlist.pinnedAt,
    trackIds:
      playlist.kind === 'manual'
        ? [...playlist.trackIds]
        : lib.getPlaylistTracks(playlist.id).map((track) => track.id),
  }));
  return {
    ready,
    likes: lib.listLiked().map((track) => track.id),
    playlists,
    settings: lib.getSettings(),
  };
}

/* -------------------------------------------------------------------------- */
/* Likes                                                                      */
/* -------------------------------------------------------------------------- */

export async function toggleLike(track: ShellTrack): Promise<boolean> {
  const lib = await initLibrary();
  await ensureTrack(lib, track);
  const liked = await lib.toggleLike(track.id);
  bump();
  return liked;
}

export async function setLiked(track: ShellTrack, liked: boolean): Promise<boolean> {
  const lib = await initLibrary();
  await ensureTrack(lib, track);
  const result = await lib.setLiked(track.id, liked);
  bump();
  return result.likedAt !== null;
}

export function listLiked(options: TrackListOptions = {}): TrackWithStats[] {
  return library ? library.listLiked(options) : [];
}

/* -------------------------------------------------------------------------- */
/* History and insights                                                       */
/* -------------------------------------------------------------------------- */

/** Records listening time from the player; private session is enforced by the module. */
export function recordLibraryListen(track: ShellTrack, deltaMs: number, completed = false): void {
  const ms = Math.round(Math.max(0, deltaMs));
  if (!Number.isFinite(ms) || ms <= 0) return;
  const run = async (lib: Library) => {
    await ensureTrack(lib, track);
    const result = await lib.recordPlay({
      trackId: track.id,
      startedAt: Date.now() - ms,
      msPlayed: ms,
      completed,
    });
    if (result.recorded) bump();
  };
  if (library) void run(library).catch(() => {});
  else void initLibrary().then(run).catch(() => {});
}

export function getPlayEvents(): PlayEvent[] {
  return library ? library.listPlayEvents() : [];
}

export function getRecentlyPlayed(limit = 50): TrackWithStats[] {
  return library ? library.getRecentlyPlayed({ limit }) : [];
}

export function getHomeSummary(): HomeSummary | null {
  if (!library) return null;
  return library.getHomeSummary();
}

export function getListeningStreaks(now?: number): ListeningStreaks {
  if (!library) return { current: 0, longest: 0, playedToday: false, lastPlayedDay: null };
  return library.getListeningStreaks(now);
}

export function getBadges(now?: number): Badge[] {
  return library ? library.getBadges(now) : [];
}

/* -------------------------------------------------------------------------- */
/* Tracks, playlists, folders, bin, duplicates                                */
/* -------------------------------------------------------------------------- */

export function listTracks(options: TrackListOptions = {}): TrackWithStats[] {
  return library ? library.listTracks(options) : [];
}

export function getTrack(trackId: string): LibTrack | undefined {
  return library?.getTrack(trackId);
}

export function listPlaylists(
  options: { query?: PlaylistQuery; sort?: SortOption<PlaylistSortKey>; includeDeleted?: boolean } = {},
): PlaylistView[] {
  return library ? library.listPlaylists(options) : [];
}

export function listManualPlaylists(): PlaylistView[] {
  return listPlaylists({ query: { kind: 'manual' } });
}

export function getPlaylist(playlistId: string): LibPlaylist | undefined {
  return library?.getPlaylist(playlistId);
}

export function getPlaylistTracks(
  playlistId: string,
  options: { query?: TrackQuery; sort?: SortOption<TrackSortKey> } = {},
): TrackWithStats[] {
  if (!library) return [];
  try {
    return library.getPlaylistTracks(playlistId, options);
  } catch {
    return [];
  }
}

export async function createPlaylist(name: string, trackIds: string[] = []): Promise<LibPlaylist> {
  const lib = await initLibrary();
  const valid = trackIds.filter((id) => lib.getTrack(id));
  const playlist = await lib.createPlaylist({
    name,
    trackIds: valid,
    cover: { kind: 'generated' },
  });
  bump();
  return playlist;
}

export async function createSmartPlaylist(name: string, rules: SmartRules, description = ''): Promise<LibPlaylist> {
  const lib = await initLibrary();
  const playlist = await lib.createSmartPlaylist({
    name,
    description,
    rules,
    cover: { kind: 'generated' },
  });
  bump();
  return playlist;
}

export async function updatePlaylist(
  playlistId: string,
  patch: { name?: string; description?: string; folderId?: string | null; smartRules?: SmartRules },
): Promise<void> {
  const lib = await initLibrary();
  await lib.updatePlaylist(playlistId, patch);
  bump();
}

export async function renamePlaylist(playlistId: string, name: string): Promise<void> {
  await updatePlaylist(playlistId, { name });
}

/** Soft delete: the playlist moves to the 30-day bin. */
export async function deletePlaylist(playlistId: string): Promise<void> {
  const lib = await initLibrary();
  await lib.deletePlaylist(playlistId);
  bump();
}

export async function restorePlaylist(playlistId: string): Promise<void> {
  const lib = await initLibrary();
  await lib.restorePlaylist(playlistId);
  bump();
}

export async function deletePlaylistPermanently(playlistId: string): Promise<void> {
  const lib = await initLibrary();
  await lib.deletePlaylistPermanently(playlistId);
  bump();
}

export async function emptyBin(): Promise<number> {
  const lib = await initLibrary();
  const removed = await lib.emptyBin();
  bump();
  return removed;
}

export async function listBin(options: { query?: PlaylistQuery; sort?: SortOption<PlaylistSortKey> } = {}): Promise<BinEntry[]> {
  const lib = await initLibrary();
  return lib.listBin(options);
}

export async function setPlaylistPinned(playlistId: string, pinned: boolean): Promise<void> {
  const lib = await initLibrary();
  await lib.setPinned(playlistId, pinned);
  bump();
}

/** Saves a whole set (for example a live concert) as a new playlist, in order. */
export async function createPlaylistFromTracks(name: string, tracks: ShellTrack[]): Promise<LibPlaylist> {
  const lib = await initLibrary();
  for (const track of tracks) await ensureTrack(lib, track);
  const valid = tracks.map((track) => track.id).filter((id) => lib.getTrack(id));
  const playlist = await lib.createPlaylist({
    name,
    trackIds: valid,
    cover: { kind: 'generated' },
  });
  bump();
  return playlist;
}

export async function addToPlaylist(playlistId: string, track: ShellTrack): Promise<'added' | 'exists' | 'missing'> {
  const lib = await initLibrary();
  await ensureTrack(lib, track);
  const playlist = lib.getPlaylist(playlistId);
  if (!playlist || playlist.deletedAt !== null) return 'missing';
  if (playlist.kind !== 'manual') return 'missing';
  if (playlist.trackIds.includes(track.id)) return 'exists';
  await lib.addTracksToPlaylist(playlistId, [track.id]);
  bump();
  return 'added';
}

export async function addTracksToPlaylist(playlistId: string, trackIds: string[]): Promise<void> {
  const lib = await initLibrary();
  await lib.addTracksToPlaylist(playlistId, trackIds.filter((id) => lib.getTrack(id)));
  bump();
}

export async function removeFromPlaylist(playlistId: string, trackId: string): Promise<void> {
  const lib = await initLibrary();
  await lib.removeTrackFromPlaylist(playlistId, trackId);
  bump();
}

export async function reorderPlaylist(playlistId: string, from: number, to: number): Promise<void> {
  const lib = await initLibrary();
  await lib.movePlaylistTrack(playlistId, from, to);
  bump();
}

export async function reorderPlaylists(orderedIds: string[]): Promise<void> {
  const lib = await initLibrary();
  await lib.reorderPlaylists(orderedIds);
  bump();
}

export function listFolders(): FolderView[] {
  return library ? library.listFolders() : [];
}

export async function createFolder(name: string): Promise<void> {
  const lib = await initLibrary();
  await lib.createFolder(name);
  bump();
}

export async function renameFolder(folderId: string, name: string): Promise<void> {
  const lib = await initLibrary();
  await lib.renameFolder(folderId, name);
  bump();
}

export async function deleteFolder(folderId: string): Promise<void> {
  const lib = await initLibrary();
  await lib.deleteFolder(folderId);
  bump();
}

export async function movePlaylistToFolder(playlistId: string, folderId: string | null): Promise<void> {
  const lib = await initLibrary();
  await lib.movePlaylistToFolder(playlistId, folderId);
  bump();
}

export async function setGeneratedCover(playlistId: string, palette: CoverPalette): Promise<void> {
  const lib = await initLibrary();
  await lib.setGeneratedCover(playlistId, { palette });
  bump();
}

export async function setPlaylistCoverNone(playlistId: string): Promise<void> {
  const lib = await initLibrary();
  const old = uploadedCoverUrls.get(playlistId);
  if (old) {
    lib.releaseCoverUrl(old);
    uploadedCoverUrls.delete(playlistId);
  }
  await lib.setPlaylistCoverNone(playlistId);
  bump();
}

export async function uploadPlaylistCover(playlistId: string): Promise<boolean> {
  const lib = await initLibrary();
  const files = await pickFiles({ accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif' });
  const file = files[0];
  if (!file) return false;
  const old = uploadedCoverUrls.get(playlistId);
  if (old) {
    lib.releaseCoverUrl(old);
    uploadedCoverUrls.delete(playlistId);
  }
  await lib.uploadPlaylistCover(playlistId, file);
  bump();
  return true;
}

export function playlistCoverDataUrl(playlist: Pick<LibPlaylist, 'cover'>): string | null {
  if (playlist.cover.kind !== 'generated') return null;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    generatedCoverSvg({ palette: playlist.cover.palette, seed: playlist.cover.seed }),
  )}`;
}

/** Resolves the rendered cover image URL: generated SVG data URL or uploaded blob URL. */
export function usePlaylistCoverUrl(playlist: LibPlaylist | null | undefined): string | null {
  const cover = playlist?.cover;
  const coverKey = playlist ? `${playlist.id}:${cover?.kind}:${cover?.kind === 'uploaded' ? cover.blobKey : ''}` : '';
  const [uploaded, setUploaded] = useState<string | null>(() => (playlist ? uploadedCoverUrls.get(playlist.id) ?? null : null));

  useEffect(() => {
    let alive = true;
    if (!playlist || playlist.cover.kind !== 'uploaded' || !library) {
      setUploaded(null);
      return;
    }
    const cached = uploadedCoverUrls.get(playlist.id);
    if (cached) {
      setUploaded(cached);
      return;
    }
    const lib = library;
    lib
      .createPlaylistCoverUrl(playlist.id)
      .then((url) => {
        if (!url) return;
        if (!alive) {
          lib.releaseCoverUrl(url);
          return;
        }
        uploadedCoverUrls.set(playlist.id, url);
        setUploaded(url);
      })
      .catch(() => {
        if (alive) setUploaded(null);
      });
    return () => {
      alive = false;
    };
  }, [coverKey]);

  if (!playlist) return null;
  if (playlist.cover.kind === 'generated') return playlistCoverDataUrl(playlist);
  if (playlist.cover.kind === 'uploaded') return uploaded;
  return null;
}

export async function listDuplicates(query?: TrackQuery): Promise<DuplicateGroup[]> {
  if (!library) return [];
  return library.listDuplicates(query ? { query } : {});
}

export async function removeDuplicate(duplicateTrackId: string, keepTrackId: string): Promise<void> {
  const lib = await initLibrary();
  const removed = await lib.removeDuplicate(duplicateTrackId, keepTrackId);
  const oldUrl = localUrls.get(removed.removedTrackId);
  if (oldUrl) {
    lib.releasePlaybackUrl(oldUrl);
    localUrls.delete(removed.removedTrackId);
  }
  store.removeCachedTrack(removed.removedTrackId);
  bump();
}

/* -------------------------------------------------------------------------- */
/* Imports, export and settings                                               */
/* -------------------------------------------------------------------------- */

export async function importAudioFromPicker(): Promise<AudioImportResult | null> {
  const lib = await initLibrary();
  const files = await pickFiles({
    accept:
      'audio/*,audio/mpeg,audio/mp4,audio/flac,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.flac,.wav,.ogg,.opus,.aac',
    multiple: true,
  });
  if (!files.length) return null;
  const result = await lib.importAudioFiles(files);
  await refreshLocalTracks(lib);
  bump();
  return result;
}

export async function importPlaylistFromPicker(): Promise<PlaylistImportResult | null> {
  const lib = await initLibrary();
  const files = await pickFiles({ accept: '.m3u,.m3u8,.json,audio/x-mpegurl,application/json' });
  const file = files[0];
  if (!file) return null;
  const text = await file.text();
  const result = await lib.importPlaylistFile({ name: file.name, text });
  bump();
  return result;
}

export async function exportLibraryToFile(): Promise<void> {
  const lib = await initLibrary();
  const text = await lib.exportLibraryJson({ pretty: true });
  downloadTextFile('lumen-library.json', text);
}

export async function setPrivateSession(enabled: boolean): Promise<void> {
  const lib = await initLibrary();
  await lib.setPrivateSession(enabled);
  bump();
}

export async function setExplicitFilter(enabled: boolean): Promise<void> {
  const lib = await initLibrary();
  await lib.setExplicitFilter(enabled);
  bump();
}

export function previewSmartRules(rules: SmartRules): TrackWithStats[] {
  if (!library) return [];
  try {
    return library.previewSmartRules(rules);
  } catch {
    return [];
  }
}

/* -------------------------------------------------------------------------- */
/* Optional playlist sync helpers (see src/lib/sync.ts)                       */
/* -------------------------------------------------------------------------- */

export interface SyncPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export function getSyncPlaylists(): SyncPlaylist[] {
  if (!library) return [];
  return library
    .listPlaylists({ query: { kind: 'manual' } })
    .map((playlist) => ({
      id: playlist.id,
      name: playlist.name,
      trackIds: [...playlist.trackIds],
      createdAt: playlist.createdAt,
      updatedAt: playlist.updatedAt,
    }));
}

/** Merges one remote playlist into the module store (newest wins per id or name). */
export async function mergeRemotePlaylist(remote: SyncPlaylist): Promise<void> {
  const lib = await initLibrary();
  const valid: string[] = [];
  for (const id of remote.trackIds) {
    if (!lib.getTrack(id)) {
      const shell = store.resolveTrack(id);
      if (shell) await ensureTrack(lib, shell).catch(() => {});
    }
    if (lib.getTrack(id)) valid.push(id);
  }
  const active = lib.listPlaylists({ query: { kind: 'manual' } });
  const existing = active.find((playlist) => playlist.id === remote.id) || active.find((playlist) => playlist.name === remote.name);
  if (!existing) {
    await lib.createPlaylist({ name: remote.name, trackIds: valid, cover: { kind: 'generated' } });
  } else if (remote.updatedAt > existing.updatedAt) {
    await lib.updatePlaylist(existing.id, { name: remote.name });
    await lib.setPlaylistTracks(existing.id, valid);
  }
  bump();
}
