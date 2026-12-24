// Library facade: one object the shell talks to. It keeps an in-memory view of the
// local library and writes every change through to the storage backend.

import type {
  AudioFileInput,
  AudioImportDefaults,
  AudioImportResult,
  AudioRejection,
  Badge,
  BinEntry,
  CatalogTrackInput,
  CollectionName,
  CoverPalette,
  DailyMix,
  DuplicateGroup,
  ExportOptions,
  ExportTrack,
  FolderSortKey,
  FolderView,
  HomeSummary,
  ImageFileInput,
  LibraryExport,
  LibrarySettings,
  ListeningStreaks,
  ListeningToday,
  Locale,
  PlayEvent,
  PlayRecordResult,
  Playlist,
  PlaylistCover,
  PlaylistFolder,
  PlaylistImportResult,
  PlaylistListOptions,
  PlaylistView,
  SmartRule,
  SmartRules,
  SortOption,
  StoredBlob,
  TopArtist,
  Track,
  TrackListOptions,
  TrackQuery,
  TrackSortKey,
  TrackStats,
  TrackWithStats,
} from './types.ts';
import { LibraryError } from './errors.ts';
import { DAY_MS } from './dates.ts';
import { createIndexedDbBackend, type LibraryBackend } from './backend.ts';
import {
  generatedCoverSvg,
  isCoverPalette,
  paletteForName,
  validateCoverImage,
} from './covers.ts';
import {
  buildBadges,
  buildDailyMixes,
  computeStreakInfo,
  computeTrackStats,
  listeningToday,
  pickSongOfTheDay,
  listeningStreaks,
  topArtistOfWeek,
} from './insights.ts';
import { findDuplicateGroups } from './duplicates.ts';
import { isLocale, plural as pluralString, t as translate, type TranslateParams } from './i18n.ts';
import {
  baseName,
  duplicateKey,
  duplicateTitleKey,
  normalizeText,
  stripExtension,
} from './normalize.ts';
import {
  detectPlaylistFormat,
  parseM3U,
  parsePlaylistJson,
  type ParsedTrackMeta,
} from './playlistFiles.ts';
import { resolveSmartTracks, validateSmartRules } from './smart.ts';
import {
  emptyStats,
  filterPlaylists,
  filterTracks,
  sortFolders,
  sortPlaylists,
  selectTracks,
  statsLookupFromMap,
  withStats,
  type TrackStatsLookup,
} from './sortFilter.ts';

export const BIN_RETENTION_DAYS = 30;
export const BIN_RETENTION_MS = BIN_RETENTION_DAYS * DAY_MS;

/** Size guard per audio file: 150 MB. */
export const MAX_AUDIO_FILE_BYTES = 150 * 1024 * 1024;
/** Size guard for all audio files together: 2 GB. */
export const MAX_LIBRARY_AUDIO_BYTES = 2 * 1024 * 1024 * 1024;

const AUDIO_MIME_BY_EXT: Record<string, string> = {
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  flac: 'audio/flac',
  webm: 'audio/webm',
  weba: 'audio/webm',
  aif: 'audio/aiff',
  aiff: 'audio/aiff',
};

export const AUDIO_EXTENSIONS: readonly string[] = Object.keys(AUDIO_MIME_BY_EXT);

const SETTINGS_META_KEY = 'settings';

export interface UrlApi {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

export interface OpenLibraryOptions {
  /** Defaults to the IndexedDB backend. Pass a MemoryBackend for tests. */
  backend?: LibraryBackend;
  /** Clock injection. Defaults to Date.now. */
  now?: () => number;
  /** Id factory. Receives a short prefix such as "pl" or "trk". */
  newId?: (prefix: string) => string;
  /** Default locale when no settings are stored yet. */
  locale?: Locale;
  maxAudioFileBytes?: number;
  maxLibraryAudioBytes?: number;
  /** Optional browser storage estimate. Used as an extra guard before writing audio. */
  getStorageEstimate?: () => Promise<{ usage?: number; quota?: number } | null>;
  /** When true (default), playlists that sat in the bin for 30 days are removed on open. */
  autoPurgeBin?: boolean;
  url?: UrlApi;
}

export type PlaylistCoverInput =
  | { kind: 'none' }
  | { kind: 'generated'; palette?: CoverPalette; seed?: string };

export interface PlaylistInput {
  name: string;
  description?: string;
  folderId?: string | null;
  trackIds?: string[];
  cover?: PlaylistCoverInput;
}

export interface SmartPlaylistInput {
  name: string;
  description?: string;
  folderId?: string | null;
  rules: SmartRules;
  cover?: PlaylistCoverInput;
}

export interface PlaylistPatch {
  name?: string;
  description?: string;
  folderId?: string | null;
  /** Only for smart playlists. Manual playlists reject this field. */
  smartRules?: SmartRules;
}

export type TrackPatch = Partial<
  Pick<Track, 'title' | 'artist' | 'album' | 'genre' | 'year' | 'durationSec' | 'explicit'>
>;

export interface PlaylistTracksOptions {
  query?: TrackQuery;
  sort?: SortOption<TrackSortKey>;
}

export interface RecordPlayInput {
  trackId: string;
  startedAt?: number;
  msPlayed: number;
  completed?: boolean;
}

export interface RemoveDuplicateResult {
  removedTrackId: string;
  keepTrackId: string;
  affectedPlaylistIds: string[];
}

export interface ClearHistoryResult {
  removed: number;
}

export interface AudioUsage {
  count: number;
  totalBytes: number;
}

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function cloneTrack(track: Track): Track {
  return {
    ...track,
    audio: track.audio ? { ...track.audio } : null,
    ...(track.origin !== undefined ? { origin: track.origin } : {}),
  };
}

function cloneRules(rules: SmartRules): SmartRules {
  return {
    match: rules.match,
    rules: rules.rules.map((rule) => ({ ...rule })),
    limit: rules.limit ?? null,
  };
}

function clonePlaylist(playlist: Playlist): Playlist {
  return {
    ...playlist,
    trackIds: [...playlist.trackIds],
    smartRules: playlist.smartRules ? cloneRules(playlist.smartRules) : null,
    cover: { ...playlist.cover },
  };
}

function cloneFolder(folder: PlaylistFolder): PlaylistFolder {
  return { ...folder };
}

function cloneEvent(event: PlayEvent): PlayEvent {
  return { ...event };
}

function defaultId(prefix: string): string {
  const cryptoApi = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  const random =
    cryptoApi && typeof cryptoApi.randomUUID === 'function'
      ? cryptoApi.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}_${random}`;
}

function defaultUrlApi(): UrlApi | null {
  const urlApi = (globalThis as { URL?: typeof URL }).URL;
  if (urlApi && typeof urlApi.createObjectURL === 'function' && typeof urlApi.revokeObjectURL === 'function') {
    return {
      createObjectURL: (blob: Blob) => urlApi.createObjectURL(blob),
      revokeObjectURL: (url: string) => urlApi.revokeObjectURL(url),
    };
  }
  return null;
}

/** Splits "Artist - Title.mp3" into artist and title. Falls back to the file name as title. */
export function parseAudioFileName(fileName: string): { title: string; artist: string } {
  const base = stripExtension(baseName(fileName)).trim();
  const dash = base.indexOf(' - ');
  if (dash > 0) {
    const artist = base.slice(0, dash).trim();
    const title = base.slice(dash + 3).trim();
    if (artist && title) return { artist, title };
  }
  return { title: base || fileName, artist: '' };
}

function extensionOf(fileName: string): string {
  const base = baseName(fileName).toLowerCase();
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1) : '';
}

function audioMimeFor(fileName: string, type: string): string {
  const lower = (type || '').toLowerCase();
  if (lower.startsWith('audio/')) return lower === 'audio/mp3' ? 'audio/mpeg' : lower;
  return AUDIO_MIME_BY_EXT[extensionOf(fileName)] ?? 'application/octet-stream';
}

/** Validates and normalizes an untrusted rule set. Throws LibraryError('INVALID_RULES'). */
export function normalizeSmartRules(raw: unknown): SmartRules {
  const errors = validateSmartRules(raw);
  if (errors.length > 0) {
    throw new LibraryError('INVALID_RULES', 'Smart playlist rules are not valid.', { errors });
  }
  const source = raw as SmartRules;
  const rules: SmartRule[] = source.rules.map((rule) => {
    switch (rule.field) {
      case 'genre':
      case 'artist':
        return { field: rule.field, op: rule.op, value: rule.value.trim() };
      case 'year':
        return rule.op === 'between'
          ? { field: 'year', op: 'between', value: rule.value, value2: rule.value2 ?? rule.value }
          : { field: 'year', op: rule.op, value: rule.value };
      case 'liked':
        return { field: 'liked', value: rule.value };
      case 'playedCount':
        return rule.op === 'between'
          ? { field: 'playedCount', op: 'between', value: rule.value, value2: rule.value2 ?? rule.value }
          : { field: 'playedCount', op: rule.op, value: rule.value };
      case 'addedDate':
        return rule.op === 'between'
          ? { field: 'addedDate', op: 'between', value: rule.value, value2: rule.value2 ?? rule.value }
          : { field: 'addedDate', op: rule.op, value: rule.value };
      default:
        // validateSmartRules already rejected unknown fields.
        throw new LibraryError('INVALID_RULES', 'Smart playlist rules are not valid.');
    }
  });
  return {
    match: source.match === 'any' ? 'any' : 'all',
    rules,
    limit: typeof source.limit === 'number' ? source.limit : null,
  };
}

function validateName(raw: unknown): string {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new LibraryError('INVALID_NAME', 'A name is required.');
  }
  return raw.trim();
}

function isValidYear(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1000 && value <= 9999;
}

// ---------------------------------------------------------------------------
// Library
// ---------------------------------------------------------------------------

export class Library {
  private readonly backend: LibraryBackend;
  private readonly clock: () => number;
  private readonly idFactory: (prefix: string) => string;
  private readonly initialLocale: Locale;
  private readonly maxAudioFileBytes: number;
  private readonly maxLibraryAudioBytes: number;
  private readonly storageEstimate?: () => Promise<{ usage?: number; quota?: number } | null>;
  private readonly urlApi: UrlApi | null;
  private readonly autoPurgeBin: boolean;

  private tracks: Track[] = [];
  private playlists: Playlist[] = [];
  private folders: PlaylistFolder[] = [];
  private events: PlayEvent[] = [];
  private settings: LibrarySettings = { privateSession: false, explicitFilter: false, locale: 'en' };
  private loaded = false;

  constructor(backend: LibraryBackend, options: OpenLibraryOptions = {}) {
    this.backend = backend;
    this.clock = options.now ?? (() => Date.now());
    this.idFactory = options.newId ?? defaultId;
    this.initialLocale = options.locale ?? 'en';
    this.maxAudioFileBytes = options.maxAudioFileBytes ?? MAX_AUDIO_FILE_BYTES;
    this.maxLibraryAudioBytes = options.maxLibraryAudioBytes ?? MAX_LIBRARY_AUDIO_BYTES;
    this.storageEstimate = options.getStorageEstimate;
    this.autoPurgeBin = options.autoPurgeBin !== false;
    this.urlApi = options.url ?? defaultUrlApi();
  }

  /** Loads all records from the backend. Called by openLibrary(). */
  async init(): Promise<void> {
    if (this.loaded) return;
    const [tracks, playlists, folders, events, storedSettings] = await Promise.all([
      this.backend.getAll<Track>('tracks'),
      this.backend.getAll<Playlist>('playlists'),
      this.backend.getAll<PlaylistFolder>('folders'),
      this.backend.getAll<PlayEvent>('playEvents'),
      this.backend.getMeta<Partial<LibrarySettings>>(SETTINGS_META_KEY),
    ]);

    this.tracks = tracks.map((track) => ({
      ...track,
      audio: track.audio ? { ...track.audio } : null,
      likedAt: track.likedAt ?? null,
      genre: track.genre ?? '',
      album: track.album ?? '',
      artist: track.artist ?? '',
      year: track.year ?? null,
      durationSec: track.durationSec ?? null,
      explicit: track.explicit === true,
    }));
    this.tracks.sort((a, b) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    this.playlists = playlists.map((playlist) => ({
      ...playlist,
      description: playlist.description ?? '',
      trackIds: Array.isArray(playlist.trackIds) ? [...playlist.trackIds] : [],
      smartRules: playlist.smartRules ? cloneRules(playlist.smartRules) : null,
      folderId: playlist.folderId ?? null,
      cover: playlist.cover ? { ...playlist.cover } : { kind: 'none' },
      pinnedAt: playlist.pinnedAt ?? null,
      order: typeof playlist.order === 'number' ? playlist.order : 0,
      deletedAt: playlist.deletedAt ?? null,
    }));
    this.folders = folders.map(cloneFolder);
    this.events = events
      .map(cloneEvent)
      .sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    this.settings = {
      privateSession: typeof storedSettings?.privateSession === 'boolean' ? storedSettings.privateSession : false,
      explicitFilter: typeof storedSettings?.explicitFilter === 'boolean' ? storedSettings.explicitFilter : false,
      locale: isLocale(storedSettings?.locale) ? storedSettings.locale : this.initialLocale,
    };

    this.loaded = true;
    if (this.autoPurgeBin) await this.purgeExpiredBin();
  }

  private now(): number {
    return this.clock();
  }

  private newId(prefix: string): string {
    return this.idFactory(prefix);
  }

  // -------------------------------------------------------------------------
  // Settings and language
  // -------------------------------------------------------------------------

  getSettings(): LibrarySettings {
    return { ...this.settings };
  }

  getLocale(): Locale {
    return this.settings.locale;
  }

  isPrivateSession(): boolean {
    return this.settings.privateSession;
  }

  isExplicitFilterOn(): boolean {
    return this.settings.explicitFilter;
  }

  /** Translates a library string key in the current locale. */
  t(key: string, params?: TranslateParams): string {
    return translate(this.settings.locale, key, params);
  }

  /** Translates a plural string. `base` is a key without the .one / .other suffix. */
  plural(base: string, count: number, params?: TranslateParams): string {
    return pluralString(this.settings.locale, base, count, params);
  }

  private async patchSettings(patch: Partial<LibrarySettings>): Promise<LibrarySettings> {
    const next: LibrarySettings = { ...this.settings, ...patch };
    await this.backend.setMeta(SETTINGS_META_KEY, next);
    this.settings = next;
    return { ...next };
  }

  async setPrivateSession(enabled: boolean): Promise<LibrarySettings> {
    return this.patchSettings({ privateSession: enabled === true });
  }

  async setExplicitFilter(enabled: boolean): Promise<LibrarySettings> {
    return this.patchSettings({ explicitFilter: enabled === true });
  }

  async setLocale(locale: Locale): Promise<LibrarySettings> {
    if (!isLocale(locale)) throw new LibraryError('INVALID_FILE', 'Unsupported locale.');
    return this.patchSettings({ locale });
  }

  // -------------------------------------------------------------------------
  // Internal lookup helpers
  // -------------------------------------------------------------------------

  private statsSnapshot(): { map: Map<string, TrackStats>; lookup: TrackStatsLookup } {
    const map = computeTrackStats(this.events);
    return { map, lookup: statsLookupFromMap(map) };
  }

  getTrackStats(trackId: string): TrackStats {
    const stats = computeTrackStats(this.events).get(trackId);
    return stats ? { ...stats } : emptyStats();
  }

  private trackById(trackId: string): Track | undefined {
    return this.tracks.find((track) => track.id === trackId);
  }

  private requireTrack(trackId: string): Track {
    const track = this.trackById(trackId);
    if (!track) throw new LibraryError('TRACK_NOT_FOUND', `Track ${trackId} was not found.`, { trackId });
    return track;
  }

  private replaceTrack(next: Track): void {
    const index = this.tracks.findIndex((track) => track.id === next.id);
    if (index >= 0) this.tracks[index] = next;
    else this.tracks.push(next);
  }

  private findPlaylist(playlistId: string): Playlist | undefined {
    return this.playlists.find((playlist) => playlist.id === playlistId);
  }

  private requirePlaylist(playlistId: string): Playlist {
    const playlist = this.findPlaylist(playlistId);
    if (!playlist) {
      throw new LibraryError('PLAYLIST_NOT_FOUND', `Playlist ${playlistId} was not found.`, { playlistId });
    }
    return playlist;
  }

  private requireActivePlaylist(playlistId: string): Playlist {
    const playlist = this.requirePlaylist(playlistId);
    if (playlist.deletedAt !== null) {
      throw new LibraryError('PLAYLIST_DELETED', `Playlist ${playlistId} is in the bin.`, { playlistId });
    }
    return playlist;
  }

  private requireManual(playlist: Playlist): void {
    if (playlist.kind !== 'manual') {
      throw new LibraryError('NOT_MANUAL_PLAYLIST', 'This smart playlist cannot be edited by hand.', {
        playlistId: playlist.id,
      });
    }
  }

  private requireFolder(folderId: string): PlaylistFolder {
    const folder = this.folders.find((item) => item.id === folderId);
    if (!folder) throw new LibraryError('FOLDER_NOT_FOUND', `Folder ${folderId} was not found.`, { folderId });
    return folder;
  }

  private replacePlaylist(next: Playlist): void {
    const index = this.playlists.findIndex((playlist) => playlist.id === next.id);
    if (index >= 0) this.playlists[index] = next;
    else this.playlists.push(next);
  }

  private nextPlaylistOrder(): number {
    let max = -1;
    for (const playlist of this.playlists) if (playlist.order > max) max = playlist.order;
    return max + 1;
  }

  private validateTrackIds(trackIds: readonly string[], rejectDuplicates: boolean): string[] {
    if (!Array.isArray(trackIds)) {
      throw new LibraryError('INVALID_TRACK_LIST', 'Track ids must be a list.');
    }
    const seen = new Set<string>();
    const result: string[] = [];
    for (const id of trackIds) {
      if (typeof id !== 'string' || !this.trackById(id)) {
        throw new LibraryError('TRACK_NOT_FOUND', `Track ${String(id)} was not found.`, { trackId: id });
      }
      if (seen.has(id)) {
        if (rejectDuplicates) {
          throw new LibraryError('INVALID_TRACK_LIST', 'A track can occur only once in a playlist.', {
            trackId: id,
          });
        }
        continue;
      }
      seen.add(id);
      result.push(id);
    }
    return result;
  }

  private coverFromInput(input: PlaylistCoverInput | undefined, name: string): PlaylistCover {
    if (!input || input.kind === 'none') return { kind: 'none' };
    const palette = input.palette ?? paletteForName(name);
    if (!isCoverPalette(palette)) {
      throw new LibraryError('INVALID_COVER', 'Unknown cover palette.', { palette });
    }
    const seed = (input.seed ?? name).trim() || name;
    return { kind: 'generated', palette, seed };
  }

  // -------------------------------------------------------------------------
  // Tracks and likes
  // -------------------------------------------------------------------------

  /**
   * Adds host-app catalog tracks (fixed ids, no stored audio) that are not in the library yet.
   * Existing records are left untouched so likes and play stats survive catalog updates.
   */
  async ensureCatalogTracks(entries: readonly CatalogTrackInput[]): Promise<number> {
    const idSet = new Set(this.tracks.map((track) => track.id));
    const now = this.now();
    const fresh: Track[] = [];
    for (const entry of entries) {
      const id = typeof entry.id === 'string' ? entry.id : '';
      if (!id || idSet.has(id)) continue;
      const addedAt =
        typeof entry.addedAt === 'number' && Number.isFinite(entry.addedAt) ? entry.addedAt : now;
      const track: Track = {
        id,
        title: (entry.title || 'Untitled').trim() || 'Untitled',
        artist: (entry.artist || '').trim(),
        album: (entry.album || '').trim(),
        genre: (entry.genre || '').trim(),
        year: typeof entry.year === 'number' ? entry.year : null,
        durationSec: typeof entry.durationSec === 'number' && Number.isFinite(entry.durationSec) ? entry.durationSec : null,
        explicit: entry.explicit === true,
        addedAt,
        likedAt: null,
        source: 'placeholder',
        audio: null,
      };
      idSet.add(id);
      fresh.push(track);
    }
    if (fresh.length === 0) return 0;
    await Promise.all(fresh.map((track) => this.backend.put('tracks', track)));
    this.tracks.push(...fresh);
    this.tracks.sort((a, b) => a.addedAt - b.addedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return fresh.length;
  }

  getTrack(trackId: string): Track | undefined {
    const track = this.trackById(trackId);
    return track ? cloneTrack(track) : undefined;
  }

  listTracks(options: TrackListOptions = {}): TrackWithStats[] {
    const { lookup } = this.statsSnapshot();
    const selected = selectTracks(
      this.tracks,
      { query: options.query, sort: options.sort, explicitFilter: this.settings.explicitFilter },
      lookup,
      this.now(),
    );
    return selected.map((track) => withStats(track, lookup));
  }

  listLiked(options: TrackListOptions = {}): TrackWithStats[] {
    const { lookup } = this.statsSnapshot();
    const liked = this.tracks.filter((track) => track.likedAt !== null);
    const selected = selectTracks(
      liked,
      {
        query: options.query,
        sort: options.sort ?? { key: 'likedAt', direction: 'desc' },
        explicitFilter: this.settings.explicitFilter,
      },
      lookup,
      this.now(),
    );
    return selected.map((track) => withStats(track, lookup));
  }

  async updateTrack(trackId: string, patch: TrackPatch): Promise<Track> {
    const current = this.requireTrack(trackId);
    const next = cloneTrack(current);

    if (patch.title !== undefined) {
      next.title = validateName(patch.title);
    }
    if (patch.artist !== undefined) {
      if (typeof patch.artist !== 'string') throw new LibraryError('INVALID_TRACK', 'Artist must be text.');
      next.artist = patch.artist.trim();
    }
    if (patch.album !== undefined) {
      if (typeof patch.album !== 'string') throw new LibraryError('INVALID_TRACK', 'Album must be text.');
      next.album = patch.album.trim();
    }
    if (patch.genre !== undefined) {
      if (typeof patch.genre !== 'string') throw new LibraryError('INVALID_TRACK', 'Genre must be text.');
      next.genre = patch.genre.trim();
    }
    if (patch.year !== undefined) {
      if (patch.year !== null && !isValidYear(patch.year)) {
        throw new LibraryError('INVALID_TRACK', 'Year must be a whole number between 1000 and 9999.');
      }
      next.year = patch.year;
    }
    if (patch.durationSec !== undefined) {
      if (
        patch.durationSec !== null &&
        !(typeof patch.durationSec === 'number' && Number.isFinite(patch.durationSec) && patch.durationSec >= 0)
      ) {
        throw new LibraryError('INVALID_TRACK', 'Duration must be a positive number of seconds.');
      }
      next.durationSec = patch.durationSec;
    }
    if (patch.explicit !== undefined) {
      if (typeof patch.explicit !== 'boolean') throw new LibraryError('INVALID_TRACK', 'Explicit must be true or false.');
      next.explicit = patch.explicit;
    }

    await this.backend.put('tracks', next);
    this.replaceTrack(next);
    return cloneTrack(next);
  }

  async setExplicit(trackId: string, explicit: boolean): Promise<Track> {
    return this.updateTrack(trackId, { explicit });
  }

  isLiked(trackId: string): boolean {
    const track = this.trackById(trackId);
    return track ? track.likedAt !== null : false;
  }

  async setLiked(trackId: string, liked: boolean): Promise<Track> {
    const current = this.requireTrack(trackId);
    const likedAt = liked ? current.likedAt ?? this.now() : null;
    if (likedAt === current.likedAt) return cloneTrack(current);
    const next: Track = { ...cloneTrack(current), likedAt };
    await this.backend.put('tracks', next);
    this.replaceTrack(next);
    return cloneTrack(next);
  }

  /** Flips the liked state and returns the new state. */
  async toggleLike(trackId: string): Promise<boolean> {
    const current = this.requireTrack(trackId);
    const next = await this.setLiked(trackId, current.likedAt === null);
    return next.likedAt !== null;
  }

  // -------------------------------------------------------------------------
  // Audio import and offline playback
  // -------------------------------------------------------------------------

  hasAudio(trackId: string): boolean {
    const track = this.trackById(trackId);
    return track !== undefined && track.audio !== null;
  }

  getAudioUsage(): AudioUsage {
    let count = 0;
    let totalBytes = 0;
    for (const track of this.tracks) {
      if (!track.audio) continue;
      count += 1;
      totalBytes += track.audio.size;
    }
    return { count, totalBytes };
  }

  async importAudioFiles(files: readonly AudioFileInput[], defaults: AudioImportDefaults = {}): Promise<AudioImportResult> {
    const imported: Track[] = [];
    const rejected: AudioRejection[] = [];
    let bytesUsed = this.getAudioUsage().totalBytes;

    const defaultArtist = typeof defaults.artist === 'string' ? defaults.artist.trim() : '';
    const defaultAlbum = typeof defaults.album === 'string' ? defaults.album.trim() : '';
    const defaultGenre = typeof defaults.genre === 'string' ? defaults.genre.trim() : '';
    let defaultYear: number | null = null;
    if (defaults.year !== undefined && defaults.year !== null) {
      if (!isValidYear(defaults.year)) {
        throw new LibraryError('INVALID_TRACK', 'Year must be a whole number between 1000 and 9999.');
      }
      defaultYear = defaults.year;
    }
    const defaultExplicit = defaults.explicit === true;

    for (const file of files) {
      const fileName = typeof file.name === 'string' && file.name.trim() ? file.name : 'Audio';
      const type = (file.type || '').toLowerCase();
      const ext = extensionOf(fileName);
      const typeOk = type.startsWith('audio/');
      const extOk = AUDIO_EXTENSIONS.includes(ext);
      if (!typeOk && !extOk) {
        rejected.push({ fileName, reason: 'unsupported-type' });
        continue;
      }
      if (!Number.isFinite(file.size) || file.size <= 0) {
        rejected.push({ fileName, reason: 'empty-file' });
        continue;
      }
      if (file.size > this.maxAudioFileBytes) {
        rejected.push({ fileName, reason: 'too-large', limitBytes: this.maxAudioFileBytes });
        continue;
      }
      if (bytesUsed + file.size > this.maxLibraryAudioBytes) {
        rejected.push({
          fileName,
          reason: 'library-limit',
          limitBytes: Math.max(0, this.maxLibraryAudioBytes - bytesUsed),
        });
        continue;
      }
      if (this.storageEstimate) {
        try {
          const estimate = await this.storageEstimate();
          if (
            estimate &&
            typeof estimate.quota === 'number' &&
            typeof estimate.usage === 'number' &&
            Number.isFinite(estimate.quota) &&
            Number.isFinite(estimate.usage) &&
            estimate.quota > 0 &&
            estimate.usage + file.size > estimate.quota
          ) {
            rejected.push({
              fileName,
              reason: 'library-limit',
              limitBytes: Math.max(0, estimate.quota - estimate.usage),
            });
            continue;
          }
        } catch {
          // The estimate is optional. Continue without it when it fails.
        }
      }

      let buffer: ArrayBuffer;
      try {
        buffer = await file.arrayBuffer();
      } catch {
        rejected.push({ fileName, reason: 'read-failed' });
        continue;
      }
      if (!buffer || buffer.byteLength === 0) {
        rejected.push({ fileName, reason: 'empty-file' });
        continue;
      }

      const mime = audioMimeFor(fileName, type);
      const parsed = parseAudioFileName(fileName);
      const trackId = this.newId('trk');
      const blobKey = `audio:${trackId}`;
      const now = this.now();
      const track: Track = {
        id: trackId,
        title: parsed.title,
        artist: defaultArtist || parsed.artist,
        album: defaultAlbum,
        genre: defaultGenre,
        year: defaultYear,
        durationSec: null,
        explicit: defaultExplicit,
        addedAt: now,
        likedAt: null,
        source: 'local',
        audio: { key: blobKey, fileName, mime, size: file.size },
      };

      try {
        await this.backend.putBlob({ key: blobKey, data: buffer, mime, size: file.size });
        await this.backend.put('tracks', track);
      } catch (error) {
        try {
          await this.backend.deleteBlob(blobKey);
        } catch {
          // Best effort cleanup.
        }
        const name = (error as { name?: string } | null)?.name;
        if (name === 'QuotaExceededError') {
          rejected.push({
            fileName,
            reason: 'library-limit',
            limitBytes: Math.max(0, this.maxLibraryAudioBytes - bytesUsed),
          });
          continue;
        }
        throw error;
      }

      bytesUsed += file.size;
      this.tracks.push(track);
      imported.push(cloneTrack(track));
    }

    return { imported, rejected };
  }

  async getAudioBlob(trackId: string): Promise<StoredBlob | null> {
    const track = this.trackById(trackId);
    if (!track || !track.audio) return null;
    const blob = await this.backend.getBlob(track.audio.key);
    return blob ?? null;
  }

  private objectUrlFor(data: StoredBlob['data'], mime: string): string | null {
    if (!this.urlApi) return null;
    const part = data instanceof Blob ? data : (data as unknown as BlobPart);
    return this.urlApi.createObjectURL(new Blob([part], { type: mime || 'application/octet-stream' }));
  }

  /** Returns an object URL for offline playback, or null when the track has no stored audio. */
  async createPlaybackUrl(trackId: string): Promise<string | null> {
    const track = this.requireTrack(trackId);
    if (!track.audio) return null;
    const blob = await this.backend.getBlob(track.audio.key);
    if (!blob) return null;
    return this.objectUrlFor(blob.data, blob.mime || track.audio.mime);
  }

  releasePlaybackUrl(url: string): void {
    this.urlApi?.revokeObjectURL(url);
  }

  // -------------------------------------------------------------------------
  // Playlists
  // -------------------------------------------------------------------------

  private manualTracks(playlist: Playlist): Track[] {
    const result: Track[] = [];
    for (const id of playlist.trackIds) {
      const track = this.trackById(id);
      if (track) result.push(track);
    }
    return result;
  }

  private trackCountFor(playlist: Playlist, lookup: TrackStatsLookup, now: number): number {
    if (playlist.kind === 'smart') {
      if (!playlist.smartRules) return 0;
      return resolveSmartTracks(
        playlist.smartRules,
        this.tracks,
        { explicitFilter: this.settings.explicitFilter },
        lookup,
        now,
      ).length;
    }
    let count = 0;
    for (const track of this.manualTracks(playlist)) {
      if (this.settings.explicitFilter && track.explicit) continue;
      count += 1;
    }
    return count;
  }

  private toPlaylistView(playlist: Playlist, lookup: TrackStatsLookup, now: number): PlaylistView {
    return { ...clonePlaylist(playlist), trackCount: this.trackCountFor(playlist, lookup, now) };
  }

  async createPlaylist(input: PlaylistInput): Promise<Playlist> {
    const name = validateName(input.name);
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    const folderId = input.folderId ?? null;
    if (folderId !== null) this.requireFolder(folderId);
    const trackIds = input.trackIds ? this.validateTrackIds(input.trackIds, true) : [];
    const cover = this.coverFromInput(input.cover, name);
    const now = this.now();
    const playlist: Playlist = {
      id: this.newId('pl'),
      name,
      description,
      kind: 'manual',
      trackIds,
      smartRules: null,
      folderId,
      cover,
      pinnedAt: null,
      order: this.nextPlaylistOrder(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    await this.backend.put('playlists', playlist);
    this.playlists.push(playlist);
    return clonePlaylist(playlist);
  }

  async createSmartPlaylist(input: SmartPlaylistInput): Promise<Playlist> {
    const name = validateName(input.name);
    const description = typeof input.description === 'string' ? input.description.trim() : '';
    const folderId = input.folderId ?? null;
    if (folderId !== null) this.requireFolder(folderId);
    const rules = normalizeSmartRules(input.rules);
    const cover = this.coverFromInput(input.cover, name);
    const now = this.now();
    const playlist: Playlist = {
      id: this.newId('pl'),
      name,
      description,
      kind: 'smart',
      trackIds: [],
      smartRules: rules,
      folderId,
      cover,
      pinnedAt: null,
      order: this.nextPlaylistOrder(),
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    await this.backend.put('playlists', playlist);
    this.playlists.push(playlist);
    return clonePlaylist(playlist);
  }

  getPlaylist(playlistId: string): Playlist | undefined {
    const playlist = this.findPlaylist(playlistId);
    return playlist ? clonePlaylist(playlist) : undefined;
  }

  async updatePlaylist(playlistId: string, patch: PlaylistPatch): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    const next = clonePlaylist(current);

    if (patch.name !== undefined) {
      const name = validateName(patch.name);
      if (next.cover.kind === 'generated' && next.cover.seed === current.name) {
        next.cover = { ...next.cover, seed: name };
      }
      next.name = name;
    }
    if (patch.description !== undefined) {
      if (typeof patch.description !== 'string') throw new LibraryError('INVALID_NAME', 'Description must be text.');
      next.description = patch.description.trim();
    }
    if (patch.folderId !== undefined) {
      if (patch.folderId !== null) this.requireFolder(patch.folderId);
      next.folderId = patch.folderId;
    }
    if (patch.smartRules !== undefined) {
      if (current.kind !== 'smart') {
        throw new LibraryError('NOT_SMART_PLAYLIST', 'Only smart playlists have rules.');
      }
      next.smartRules = normalizeSmartRules(patch.smartRules);
    }

    next.updatedAt = this.now();
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  async setPlaylistTracks(playlistId: string, trackIds: readonly string[]): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    this.requireManual(current);
    const validated = this.validateTrackIds(trackIds, true);
    const next: Playlist = { ...clonePlaylist(current), trackIds: validated, updatedAt: this.now() };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  async addTracksToPlaylist(playlistId: string, trackIds: readonly string[], position?: number): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    this.requireManual(current);
    this.validateTrackIds(trackIds, false);
    if (position !== undefined && (!Number.isFinite(position) || !Number.isInteger(position))) {
      throw new LibraryError('INVALID_INDEX', 'Position must be a whole number.');
    }
    const existing = new Set(current.trackIds);
    const additions: string[] = [];
    for (const id of trackIds) {
      if (existing.has(id)) continue;
      existing.add(id);
      additions.push(id);
    }
    if (additions.length === 0) return clonePlaylist(current);

    const nextIds = [...current.trackIds];
    const at =
      position === undefined ? nextIds.length : Math.max(0, Math.min(nextIds.length, position));
    nextIds.splice(at, 0, ...additions);
    const next: Playlist = { ...clonePlaylist(current), trackIds: nextIds, updatedAt: this.now() };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  async removeTrackFromPlaylist(playlistId: string, trackId: string): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    this.requireManual(current);
    if (!current.trackIds.includes(trackId)) return clonePlaylist(current);
    const next: Playlist = {
      ...clonePlaylist(current),
      trackIds: current.trackIds.filter((id) => id !== trackId),
      updatedAt: this.now(),
    };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  async movePlaylistTrack(playlistId: string, fromIndex: number, toIndex: number): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    this.requireManual(current);
    const length = current.trackIds.length;
    if (
      !Number.isInteger(fromIndex) ||
      !Number.isInteger(toIndex) ||
      fromIndex < 0 ||
      fromIndex >= length ||
      toIndex < 0 ||
      toIndex >= length
    ) {
      throw new LibraryError('INVALID_INDEX', 'Track index is out of range.', { fromIndex, toIndex, length });
    }
    if (fromIndex === toIndex) return clonePlaylist(current);
    const nextIds = [...current.trackIds];
    const [moved] = nextIds.splice(fromIndex, 1);
    nextIds.splice(toIndex, 0, moved!);
    const next: Playlist = { ...clonePlaylist(current), trackIds: nextIds, updatedAt: this.now() };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  /** Reorders active playlists. Listed ids come first in the given order; the rest follow. */
  async reorderPlaylists(orderedIds: readonly string[]): Promise<void> {
    if (!Array.isArray(orderedIds)) throw new LibraryError('INVALID_PLAYLIST_ORDER', 'Playlist ids must be a list.');
    const seen = new Set<string>();
    for (const id of orderedIds) {
      if (seen.has(id) || typeof id !== 'string') {
        throw new LibraryError('INVALID_PLAYLIST_ORDER', 'Each playlist can occur only once in the order.');
      }
      seen.add(id);
      const playlist = this.findPlaylist(id);
      if (!playlist) throw new LibraryError('PLAYLIST_NOT_FOUND', `Playlist ${id} was not found.`, { playlistId: id });
      if (playlist.deletedAt !== null) {
        throw new LibraryError('PLAYLIST_DELETED', `Playlist ${id} is in the bin.`, { playlistId: id });
      }
    }

    const active = this.playlists
      .filter((playlist) => playlist.deletedAt === null)
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const head = orderedIds.map((id) => this.findPlaylist(id)!);
    const tail = active.filter((playlist) => !seen.has(playlist.id));
    const result = [...head, ...tail];

    const now = this.now();
    for (let index = 0; index < result.length; index += 1) {
      const playlist = result[index]!;
      if (playlist.order === index) continue;
      const next: Playlist = { ...clonePlaylist(playlist), order: index, updatedAt: now };
      await this.backend.put('playlists', next);
      this.replacePlaylist(next);
    }
  }

  listPlaylists(options: PlaylistListOptions = {}): PlaylistView[] {
    const { lookup } = this.statsSnapshot();
    const now = this.now();
    const base = this.playlists.filter((playlist) => options.includeDeleted === true || playlist.deletedAt === null);
    const views = base.map((playlist) => this.toPlaylistView(playlist, lookup, now));
    const filtered = filterPlaylists(views, options.query);
    return sortPlaylists(filtered, options.sort);
  }

  listPinnedPlaylists(): PlaylistView[] {
    return this.listPlaylists({
      query: { pinned: true },
      sort: { key: 'pinnedAt', direction: 'desc' },
    });
  }

  getPlaylistTracks(playlistId: string, options: PlaylistTracksOptions = {}): TrackWithStats[] {
    const playlist = this.requirePlaylist(playlistId);
    if (playlist.deletedAt !== null) {
      throw new LibraryError('PLAYLIST_DELETED', `Playlist ${playlistId} is in the bin.`, { playlistId });
    }
    const { lookup } = this.statsSnapshot();
    const now = this.now();
    let selected: Track[];
    if (playlist.kind === 'smart') {
      if (!playlist.smartRules) return [];
      selected = resolveSmartTracks(
        playlist.smartRules,
        this.tracks,
        { query: options.query, sort: options.sort, explicitFilter: this.settings.explicitFilter },
        lookup,
        now,
      );
    } else {
      selected = selectTracks(
        this.manualTracks(playlist),
        {
          query: options.query,
          sort: options.sort ?? { key: 'manual', direction: 'asc' },
          explicitFilter: this.settings.explicitFilter,
        },
        lookup,
        now,
      );
    }
    return selected.map((track) => withStats(track, lookup));
  }

  async setPinned(playlistId: string, pinned: boolean): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    const pinnedAt = pinned ? current.pinnedAt ?? this.now() : null;
    if (pinnedAt === current.pinnedAt) return clonePlaylist(current);
    const next: Playlist = { ...clonePlaylist(current), pinnedAt, updatedAt: this.now() };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  async togglePinned(playlistId: string): Promise<boolean> {
    const current = this.requireActivePlaylist(playlistId);
    const next = await this.setPinned(playlistId, current.pinnedAt === null);
    return next.pinnedAt !== null;
  }

  // -------------------------------------------------------------------------
  // Covers
  // -------------------------------------------------------------------------

  /** SVG markup for a generated cover, or null when the playlist uses another cover kind. */
  getPlaylistCoverSvg(playlistId: string): string | null {
    const playlist = this.findPlaylist(playlistId);
    if (!playlist || playlist.cover.kind !== 'generated') return null;
    return generatedCoverSvg({ palette: playlist.cover.palette, seed: playlist.cover.seed });
  }

  async setGeneratedCover(
    playlistId: string,
    options: { palette?: CoverPalette; seed?: string } = {},
  ): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    const palette = options.palette ?? paletteForName(current.name);
    if (!isCoverPalette(palette)) throw new LibraryError('INVALID_COVER', 'Unknown cover palette.', { palette });
    const seed = (options.seed ?? current.name).trim() || current.name;
    return this.replaceCover(current, { kind: 'generated', palette, seed });
  }

  async uploadPlaylistCover(playlistId: string, file: ImageFileInput): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    const check = validateCoverImage(file);
    if (!check.ok) {
      throw new LibraryError(
        check.reason === 'too-large' ? 'COVER_TOO_LARGE' : 'COVER_UNSUPPORTED_TYPE',
        check.reason === 'too-large' ? 'Cover image is too large.' : 'Cover image type is not supported.',
      );
    }
    let buffer: ArrayBuffer;
    try {
      buffer = await file.arrayBuffer();
    } catch {
      throw new LibraryError('INVALID_COVER', 'Cover image could not be read.');
    }
    const mime = file.type.toLowerCase();
    const blobKey = `cover:${current.id}:${this.newId('c')}`;
    await this.backend.putBlob({ key: blobKey, data: buffer, mime, size: file.size });
    return this.replaceCover(current, { kind: 'uploaded', blobKey, mime, size: file.size });
  }

  async setPlaylistCoverNone(playlistId: string): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    return this.replaceCover(current, { kind: 'none' });
  }

  private async replaceCover(current: Playlist, cover: PlaylistCover): Promise<Playlist> {
    const next: Playlist = { ...clonePlaylist(current), cover, updatedAt: this.now() };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    if (current.cover.kind === 'uploaded' && (cover.kind !== 'uploaded' || current.cover.blobKey !== cover.blobKey)) {
      const key = current.cover.blobKey;
      try {
        await this.backend.deleteBlob(key);
      } catch {
        // The old image is no longer referenced. A leftover blob does not break anything.
      }
    }
    return clonePlaylist(next);
  }

  /** Object URL for an uploaded cover image. Null for other cover kinds. Revoke with releaseCoverUrl. */
  async createPlaylistCoverUrl(playlistId: string): Promise<string | null> {
    const playlist = this.findPlaylist(playlistId);
    if (!playlist || playlist.cover.kind !== 'uploaded') return null;
    const blob = await this.backend.getBlob(playlist.cover.blobKey);
    if (!blob) return null;
    return this.objectUrlFor(blob.data, blob.mime || playlist.cover.mime);
  }

  releaseCoverUrl(url: string): void {
    this.urlApi?.revokeObjectURL(url);
  }

  // -------------------------------------------------------------------------
  // Folders
  // -------------------------------------------------------------------------

  async createFolder(name: string): Promise<PlaylistFolder> {
    const clean = validateName(name);
    const now = this.now();
    const folder: PlaylistFolder = { id: this.newId('fd'), name: clean, createdAt: now, updatedAt: now };
    await this.backend.put('folders', folder);
    this.folders.push(folder);
    return cloneFolder(folder);
  }

  async renameFolder(folderId: string, name: string): Promise<PlaylistFolder> {
    const current = this.requireFolder(folderId);
    const next: PlaylistFolder = { ...cloneFolder(current), name: validateName(name), updatedAt: this.now() };
    await this.backend.put('folders', next);
    const index = this.folders.findIndex((folder) => folder.id === folderId);
    if (index >= 0) this.folders[index] = next;
    return cloneFolder(next);
  }

  /** Deletes a folder. Playlists inside it (also ones in the bin) move to the top level. */
  async deleteFolder(folderId: string): Promise<void> {
    this.requireFolder(folderId);
    const now = this.now();
    for (const playlist of [...this.playlists]) {
      if (playlist.folderId !== folderId) continue;
      const next: Playlist = { ...clonePlaylist(playlist), folderId: null, updatedAt: now };
      await this.backend.put('playlists', next);
      this.replacePlaylist(next);
    }
    await this.backend.delete('folders', folderId);
    this.folders = this.folders.filter((folder) => folder.id !== folderId);
  }

  listFolders(
    options: { query?: { text?: string }; sort?: SortOption<FolderSortKey> } = {},
  ): FolderView[] {
    const text = options.query?.text?.trim();
    const activeCounts = new Map<string, number>();
    for (const playlist of this.playlists) {
      if (playlist.deletedAt !== null || playlist.folderId === null) continue;
      activeCounts.set(playlist.folderId, (activeCounts.get(playlist.folderId) ?? 0) + 1);
    }
    let views: FolderView[] = this.folders.map((folder) => ({
      ...cloneFolder(folder),
      playlistCount: activeCounts.get(folder.id) ?? 0,
    }));
    if (text) {
      const needle = normalizeText(text);
      views = views.filter((folder) => normalizeText(folder.name).includes(needle));
    }
    return sortFolders(views, options.sort);
  }

  async movePlaylistToFolder(playlistId: string, folderId: string | null): Promise<Playlist> {
    return this.updatePlaylist(playlistId, { folderId });
  }

  // -------------------------------------------------------------------------
  // Bin (soft delete with 30-day retention)
  // -------------------------------------------------------------------------

  async deletePlaylist(playlistId: string): Promise<Playlist> {
    const current = this.requireActivePlaylist(playlistId);
    const now = this.now();
    const next: Playlist = { ...clonePlaylist(current), deletedAt: now, updatedAt: now };
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    return clonePlaylist(next);
  }

  private async removePlaylistRecord(playlist: Playlist): Promise<void> {
    if (playlist.cover.kind === 'uploaded') {
      try {
        await this.backend.deleteBlob(playlist.cover.blobKey);
      } catch {
        // Best effort cleanup.
      }
    }
    await this.backend.delete('playlists', playlist.id);
    this.playlists = this.playlists.filter((item) => item.id !== playlist.id);
  }

  /** Removes playlists that have been in the bin for 30 days or more. Returns the count removed. */
  async purgeExpiredBin(): Promise<number> {
    const now = this.now();
    const expired = this.playlists.filter(
      (playlist) => playlist.deletedAt !== null && playlist.deletedAt + BIN_RETENTION_MS <= now,
    );
    for (const playlist of expired) {
      await this.removePlaylistRecord(playlist);
    }
    return expired.length;
  }

  async listBin(options: Omit<PlaylistListOptions, 'includeDeleted'> = {}): Promise<BinEntry[]> {
    await this.purgeExpiredBin();
    const { lookup } = this.statsSnapshot();
    const now = this.now();
    const views = this.playlists
      .filter((playlist) => playlist.deletedAt !== null)
      .map((playlist) => this.toPlaylistView(playlist, lookup, now));
    const filtered = filterPlaylists(views, options.query);
    const sorted = sortPlaylists(filtered, options.sort ?? { key: 'deletedAt', direction: 'desc' });
    return sorted.map((view) => {
      const deletedAt = view.deletedAt ?? now;
      const expiresAt = deletedAt + BIN_RETENTION_MS;
      return {
        ...view,
        expiresAt,
        daysLeft: Math.max(0, Math.ceil((expiresAt - now) / DAY_MS)),
      };
    });
  }

  async restorePlaylist(playlistId: string): Promise<PlaylistView> {
    const playlist = this.requirePlaylist(playlistId);
    if (playlist.deletedAt === null) {
      throw new LibraryError('PLAYLIST_NOT_DELETED', 'This playlist is not in the bin.', { playlistId });
    }
    const now = this.now();
    if (playlist.deletedAt + BIN_RETENTION_MS <= now) {
      await this.removePlaylistRecord(playlist);
      await this.purgeExpiredBin();
      throw new LibraryError('BIN_EXPIRED', 'This playlist was in the bin for more than 30 days and was removed.', {
        playlistId,
      });
    }
    await this.purgeExpiredBin();
    const current = this.findPlaylist(playlistId)!;
    const next: Playlist = { ...clonePlaylist(current), deletedAt: null, updatedAt: now };
    if (next.folderId !== null && !this.folders.some((folder) => folder.id === next.folderId)) {
      next.folderId = null;
    }
    await this.backend.put('playlists', next);
    this.replacePlaylist(next);
    const { lookup } = this.statsSnapshot();
    return this.toPlaylistView(next, lookup, now);
  }

  /** Deletes a playlist immediately, whether it is active or in the bin. */
  async deletePlaylistPermanently(playlistId: string): Promise<void> {
    const playlist = this.requirePlaylist(playlistId);
    await this.removePlaylistRecord(playlist);
  }

  async emptyBin(): Promise<number> {
    const inBin = this.playlists.filter((playlist) => playlist.deletedAt !== null);
    for (const playlist of inBin) await this.removePlaylistRecord(playlist);
    return inBin.length;
  }

  // -------------------------------------------------------------------------
  // Smart playlist previews
  // -------------------------------------------------------------------------

  previewSmartRules(
    rules: SmartRules,
    options: { query?: TrackQuery; sort?: SortOption<TrackSortKey> } = {},
  ): TrackWithStats[] {
    const normalized = normalizeSmartRules(rules);
    const { lookup } = this.statsSnapshot();
    const resolved = resolveSmartTracks(
      normalized,
      this.tracks,
      { query: options.query, sort: options.sort, explicitFilter: this.settings.explicitFilter },
      lookup,
      this.now(),
    );
    return resolved.map((track) => withStats(track, lookup));
  }

  // -------------------------------------------------------------------------
  // Duplicates
  // -------------------------------------------------------------------------

  listDuplicates(options: { query?: TrackQuery } = {}): DuplicateGroup[] {
    const { lookup } = this.statsSnapshot();
    const candidates = filterTracks(this.tracks, options.query, {
      now: this.now(),
      explicitFilter: this.settings.explicitFilter,
    });
    return findDuplicateGroups(candidates, lookup);
  }

  async removeDuplicate(duplicateTrackId: string, keepTrackId: string): Promise<RemoveDuplicateResult> {
    if (duplicateTrackId === keepTrackId) {
      throw new LibraryError('NOT_DUPLICATE', 'A track cannot be a duplicate of itself.');
    }
    const duplicate = this.requireTrack(duplicateTrackId);
    const keep = this.requireTrack(keepTrackId);
    if (duplicateKey(duplicate) !== duplicateKey(keep)) {
      throw new LibraryError('NOT_DUPLICATE', 'These tracks have different titles or artists.');
    }

    const now = this.now();
    const affectedPlaylistIds: string[] = [];
    for (const playlist of [...this.playlists]) {
      if (!playlist.trackIds.includes(duplicate.id)) continue;
      const next: Playlist = {
        ...clonePlaylist(playlist),
        trackIds: playlist.trackIds.filter((id) => id !== duplicate.id),
        updatedAt: now,
      };
      await this.backend.put('playlists', next);
      this.replacePlaylist(next);
      affectedPlaylistIds.push(next.id);
    }

    if (duplicate.audio) {
      try {
        await this.backend.deleteBlob(duplicate.audio.key);
      } catch {
        // Best effort cleanup.
      }
    }
    await this.backend.delete('tracks', duplicate.id);
    this.tracks = this.tracks.filter((track) => track.id !== duplicate.id);
    return { removedTrackId: duplicate.id, keepTrackId: keep.id, affectedPlaylistIds };
  }

  // -------------------------------------------------------------------------
  // History, insights and the home summary
  // -------------------------------------------------------------------------

  /**
   * Records a finished or partial play. In a private session nothing is written and the
   * result is { recorded: false, reason: 'private-session' }.
   */
  async recordPlay(input: RecordPlayInput): Promise<PlayRecordResult> {
    if (this.settings.privateSession) {
      return { recorded: false, reason: 'private-session' };
    }
    if (typeof input.trackId !== 'string') {
      throw new LibraryError('INVALID_PLAY', 'trackId is required.');
    }
    if (typeof input.msPlayed !== 'number' || !Number.isFinite(input.msPlayed) || input.msPlayed < 0) {
      throw new LibraryError('INVALID_PLAY', 'msPlayed must be zero or more.');
    }
    const startedAt = input.startedAt ?? this.now();
    if (typeof startedAt !== 'number' || !Number.isFinite(startedAt)) {
      throw new LibraryError('INVALID_PLAY', 'startedAt must be a valid timestamp.');
    }
    if (!this.trackById(input.trackId)) {
      return { recorded: false, reason: 'unknown-track' };
    }

    const event: PlayEvent = {
      id: this.newId('ev'),
      trackId: input.trackId,
      startedAt,
      msPlayed: input.msPlayed,
      completed: input.completed === true,
    };
    await this.backend.put('playEvents', event);
    this.events.push(event);
    this.events.sort((a, b) => a.startedAt - b.startedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return { recorded: true, event: cloneEvent(event) };
  }

  listPlayEvents(): PlayEvent[] {
    return this.events.map(cloneEvent);
  }

  async clearHistory(): Promise<ClearHistoryResult> {
    const count = this.events.length;
    for (const event of this.events) {
      await this.backend.delete('playEvents', event.id);
    }
    this.events = [];
    return { removed: count };
  }

  getRecentlyPlayed(options: TrackListOptions & { limit?: number } = {}): TrackWithStats[] {
    const { map, lookup } = this.statsSnapshot();
    const candidates = this.tracks.filter((track) => map.get(track.id)?.lastPlayedAt != null);
    const selected = selectTracks(
      candidates,
      {
        query: options.query,
        sort: options.sort ?? { key: 'lastPlayedAt', direction: 'desc' },
        explicitFilter: this.settings.explicitFilter,
      },
      lookup,
      this.now(),
    );
    const limit = Math.max(0, Math.floor(options.limit ?? 20));
    return selected.slice(0, limit).map((track) => withStats(track, lookup));
  }

  getRecentlyAdded(options: TrackListOptions & { limit?: number } = {}): TrackWithStats[] {
    const { lookup } = this.statsSnapshot();
    const selected = selectTracks(
      this.tracks,
      {
        query: options.query,
        sort: options.sort ?? { key: 'addedAt', direction: 'desc' },
        explicitFilter: this.settings.explicitFilter,
      },
      lookup,
      this.now(),
    );
    const limit = Math.max(0, Math.floor(options.limit ?? 20));
    return selected.slice(0, limit).map((track) => withStats(track, lookup));
  }

  getListeningTimeToday(now: number = this.now()): ListeningToday {
    return listeningToday(this.events, now);
  }

  getTopArtistOfWeek(now: number = this.now()): TopArtist | null {
    const byId = new Map<string, Track>();
    for (const track of this.tracks) byId.set(track.id, track);
    return topArtistOfWeek(this.events, byId, now);
  }

  getListeningStreaks(now: number = this.now()): ListeningStreaks {
    return listeningStreaks(this.events, now);
  }

  getSongOfTheDay(now: number = this.now()): TrackWithStats | null {
    const { lookup } = this.statsSnapshot();
    const track = pickSongOfTheDay(this.tracks, this.events, {
      now,
      explicitFilter: this.settings.explicitFilter,
    });
    return track ? withStats(track, lookup) : null;
  }

  getDailyMixes(
    now: number = this.now(),
    options: { count?: number; limitPerMix?: number } = {},
  ): DailyMix[] {
    const { lookup } = this.statsSnapshot();
    return buildDailyMixes(this.tracks, lookup, this.events, {
      now,
      explicitFilter: this.settings.explicitFilter,
      count: options.count,
      limitPerMix: options.limitPerMix,
    });
  }

  getBadges(now: number = this.now()): Badge[] {
    return buildBadges(this.tracks, this.playlists, this.events, now);
  }

  /** Everything the home screen shows, in one call. */
  getHomeSummary(options: { now?: number; recentLimit?: number; mixCount?: number } = {}): HomeSummary {
    const now = options.now ?? this.now();
    return {
      now,
      recentlyPlayed: this.getRecentlyPlayed({ limit: options.recentLimit ?? 10 }),
      recentlyAdded: this.getRecentlyAdded({ limit: options.recentLimit ?? 10 }),
      pinnedPlaylists: this.listPinnedPlaylists(),
      listeningToday: this.getListeningTimeToday(now),
      topArtistOfWeek: this.getTopArtistOfWeek(now),
      streaks: this.getListeningStreaks(now),
      songOfTheDay: this.getSongOfTheDay(now),
      dailyMixes: this.getDailyMixes(now, { count: options.mixCount ?? 3 }),
      badges: this.getBadges(now),
    };
  }

  /** Streak details including milestone timestamps. */
  getStreakInfo(now: number = this.now()): { current: number; longest: number; playedToday: boolean; lastPlayedDay: string | null } {
    const info = computeStreakInfo(this.events, now);
    return {
      current: info.current,
      longest: info.longest,
      playedToday: info.playedToday,
      lastPlayedDay: info.lastPlayedDay,
    };
  }

  // -------------------------------------------------------------------------
  // Playlist file import and library export
  // -------------------------------------------------------------------------

  private buildMatchIndex(): { byKey: Map<string, Track>; byTitle: Map<string, Track> } {
    const byKey = new Map<string, Track>();
    const byTitle = new Map<string, Track>();
    for (const track of this.tracks) {
      const key = duplicateKey(track);
      if (!byKey.has(key)) byKey.set(key, track);
      const title = duplicateTitleKey(track.title);
      if (title && !byTitle.has(title)) byTitle.set(title, track);
    }
    return { byKey, byTitle };
  }

  private async findOrCreateTrackForImport(
    meta: ParsedTrackMeta,
    origin: string | undefined,
    index: { byKey: Map<string, Track>; byTitle: Map<string, Track> },
    created: Track[],
    counters: { matched: number; unmatched: number },
  ): Promise<Track> {
    const key = duplicateKey(meta);
    let existing = index.byKey.get(key);
    if (!existing && !meta.artist) {
      existing = index.byTitle.get(duplicateTitleKey(meta.title));
    }
    if (existing) {
      counters.matched += 1;
      return existing;
    }

    const now = this.now();
    const track: Track = {
      id: this.newId('trk'),
      title: meta.title,
      artist: meta.artist,
      album: meta.album,
      genre: meta.genre,
      year: meta.year,
      durationSec: meta.durationSec,
      explicit: meta.explicit,
      addedAt: now,
      likedAt: null,
      source: 'placeholder',
      audio: null,
      ...(origin !== undefined ? { origin } : {}),
    };
    await this.backend.put('tracks', track);
    this.tracks.push(track);
    if (!index.byKey.has(key)) index.byKey.set(key, track);
    const titleKey = duplicateTitleKey(track.title);
    if (titleKey && !index.byTitle.has(titleKey)) index.byTitle.set(titleKey, track);
    created.push(cloneTrack(track));
    counters.unmatched += 1;
    return track;
  }

  private async findOrCreateFolderByName(name: string): Promise<string> {
    const key = normalizeText(name);
    const existing = this.folders.find((folder) => normalizeText(folder.name) === key);
    if (existing) return existing.id;
    const folder = await this.createFolder(name);
    return folder.id;
  }

  async importPlaylistFile(input: { name: string; text: string }): Promise<PlaylistImportResult> {
    const fileName = typeof input.name === 'string' ? input.name : '';
    const text = typeof input.text === 'string' ? input.text : '';
    const format = detectPlaylistFormat(fileName, text);
    const index = this.buildMatchIndex();
    const tracksCreated: Track[] = [];
    const counters = { matched: 0, unmatched: 0 };
    const createdPlaylists: Playlist[] = [];

    if (format === 'm3u') {
      const parsed = parseM3U(text);
      const playlistName =
        (parsed.name ?? '').trim() || stripExtension(baseName(fileName)).trim() || 'Imported playlist';
      const trackIds: string[] = [];
      const seen = new Set<string>();
      for (const entry of parsed.entries) {
        const meta: ParsedTrackMeta = {
          title: entry.title,
          artist: entry.artist,
          album: '',
          genre: '',
          year: null,
          durationSec: entry.durationSec,
          explicit: false,
        };
        const track = await this.findOrCreateTrackForImport(meta, entry.path, index, tracksCreated, counters);
        if (seen.has(track.id)) continue;
        seen.add(track.id);
        trackIds.push(track.id);
      }
      const playlist = await this.createPlaylist({ name: playlistName, trackIds });
      createdPlaylists.push(playlist);
      return {
        format,
        playlists: createdPlaylists,
        tracksCreated,
        matchedCount: counters.matched,
        unmatchedCount: counters.unmatched,
      };
    }

    const parsed = parsePlaylistJson(text);

    if (parsed.type === 'simple') {
      for (const item of parsed.playlists) {
        const trackIds: string[] = [];
        const seen = new Set<string>();
        for (const meta of item.entries) {
          const track = await this.findOrCreateTrackForImport(meta, undefined, index, tracksCreated, counters);
          if (seen.has(track.id)) continue;
          seen.add(track.id);
          trackIds.push(track.id);
        }
        const playlist = await this.createPlaylist({
          name: item.name,
          description: item.description,
          trackIds,
        });
        createdPlaylists.push(playlist);
      }
      return {
        format,
        playlists: createdPlaylists,
        tracksCreated,
        matchedCount: counters.matched,
        unmatchedCount: counters.unmatched,
      };
    }

    // Full Lumen export: playlists reference exported track ids. Missing tracks become placeholders.
    const exportedById = new Map<string, ParsedTrackMeta>();
    for (const track of parsed.tracks) {
      if (track.id) exportedById.set(track.id, track);
    }
    for (const item of parsed.playlists) {
      const folderId = item.folderName ? await this.findOrCreateFolderByName(item.folderName) : null;
      if (item.kind === 'smart') {
        let rules: SmartRules;
        try {
          rules = normalizeSmartRules(item.smartRules);
        } catch (error) {
          if (error instanceof LibraryError) {
            throw new LibraryError('INVALID_FILE', `Smart playlist "${item.name}" has invalid rules.`, {
              errors: error.details?.errors,
            });
          }
          throw error;
        }
        const playlist = await this.createSmartPlaylist({
          name: item.name,
          description: item.description,
          folderId,
          rules,
        });
        createdPlaylists.push(playlist);
        continue;
      }
      const trackIds: string[] = [];
      const seen = new Set<string>();
      for (const exportedId of item.trackIds) {
        const meta = exportedById.get(exportedId);
        if (!meta) continue;
        const track = await this.findOrCreateTrackForImport(meta, undefined, index, tracksCreated, counters);
        if (seen.has(track.id)) continue;
        seen.add(track.id);
        trackIds.push(track.id);
      }
      const playlist = await this.createPlaylist({
        name: item.name,
        description: item.description,
        folderId,
        trackIds,
      });
      createdPlaylists.push(playlist);
    }

    return {
      format,
      playlists: createdPlaylists,
      tracksCreated,
      matchedCount: counters.matched,
      unmatchedCount: counters.unmatched,
    };
  }

  /**
   * Exports the library as a JSON string. Audio files, cover images and playlists that sit
   * in the bin are not included. History is left out unless options.includeHistory is true.
   */
  async exportLibraryJson(options: ExportOptions = {}): Promise<string> {
    const now = this.now();
    const tracks: ExportTrack[] = this.tracks.map((track) => {
      const { audio, ...rest } = track;
      return { ...rest, hasAudio: audio !== null };
    });
    const payload: LibraryExport = {
      format: 'lumen.library',
      version: 1,
      app: 'Lumen',
      exportedAt: now,
      tracks,
      playlists: this.playlists.filter((playlist) => playlist.deletedAt === null).map(clonePlaylist),
      folders: this.folders.map(cloneFolder),
      settings: { ...this.settings },
    };
    if (options.includeHistory === true) {
      payload.history = this.events.map(cloneEvent);
    }
    return JSON.stringify(payload, null, options.pretty === false ? undefined : 2);
  }

  /** Closes the backend when it supports closing. The Library instance is not usable afterwards. */
  async close(): Promise<void> {
    await this.backend.close?.();
  }
}

/** Opens the library: loads records from the backend, then returns the ready facade. */
export async function openLibrary(options: OpenLibraryOptions = {}): Promise<Library> {
  const backend = options.backend ?? createIndexedDbBackend();
  const library = new Library(backend, options);
  await library.init();
  return library;
}

/** Type guard for collection names used by custom backends. */
export function isCollectionName(value: string): value is CollectionName {
  return value === 'tracks' || value === 'playlists' || value === 'folders' || value === 'playEvents';
}
