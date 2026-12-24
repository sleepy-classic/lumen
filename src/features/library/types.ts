// Shared data types for the Lumen library module.
// This module has no runtime dependencies and no imports from the shell.

export type Locale = 'en' | 'de';

export type CollectionName = 'tracks' | 'playlists' | 'folders' | 'playEvents';

export type BinaryData = Blob | ArrayBuffer | Uint8Array;

export interface StoredBlob {
  key: string;
  data: BinaryData;
  mime: string;
  size: number;
}

export interface StoredAudio {
  key: string;
  fileName: string;
  mime: string;
  size: number;
}

export type TrackSource = 'local' | 'placeholder';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album: string;
  genre: string;
  year: number | null;
  durationSec: number | null;
  explicit: boolean;
  /** Epoch milliseconds when the track entered the library. */
  addedAt: number;
  /** Epoch milliseconds of the last like action, or null when not liked. */
  likedAt: number | null;
  source: TrackSource;
  /** Audio reference for tracks imported from this device. Null for placeholders. */
  audio: StoredAudio | null;
  /** Original path or URL from an imported M3U file, for display only. Never fetched. */
  origin?: string;
}

export type CoverPalette = 'amber' | 'moss' | 'tide' | 'dusk' | 'clay' | 'slate';

export type PlaylistCover =
  | { kind: 'none' }
  | { kind: 'generated'; palette: CoverPalette; seed: string }
  | { kind: 'uploaded'; blobKey: string; mime: string; size: number };

export type TextRuleOp = 'is' | 'contains' | 'notContains';
export type NumberRuleOp = 'eq' | 'gte' | 'lte' | 'between';
export type AddedDateOp = 'inLastDays' | 'olderThanDays' | 'between';

export type SmartRule =
  | { field: 'genre'; op: TextRuleOp; value: string }
  | { field: 'artist'; op: TextRuleOp; value: string }
  | { field: 'year'; op: NumberRuleOp; value: number; value2?: number }
  | { field: 'liked'; value: boolean }
  | { field: 'playedCount'; op: NumberRuleOp; value: number; value2?: number }
  | { field: 'addedDate'; op: AddedDateOp; value: number; value2?: number };

export type SmartField = SmartRule['field'];

export interface SmartRules {
  match: 'all' | 'any';
  rules: SmartRule[];
  /** Optional cap on the number of resolved tracks. Null or missing means no cap. */
  limit?: number | null;
}

export type PlaylistKind = 'manual' | 'smart';

export interface Playlist {
  id: string;
  name: string;
  description: string;
  kind: PlaylistKind;
  /** Ordered track ids for manual playlists. Empty for smart playlists. */
  trackIds: string[];
  /** Rules for smart playlists. Null for manual playlists. */
  smartRules: SmartRules | null;
  folderId: string | null;
  cover: PlaylistCover;
  /** Epoch milliseconds when pinned, or null when not pinned. */
  pinnedAt: number | null;
  /** Manual sort position. Lower values come first. */
  order: number;
  createdAt: number;
  updatedAt: number;
  /** Soft delete timestamp. Non-null means the playlist is in the bin. */
  deletedAt: number | null;
}

export interface PlaylistFolder {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlayEvent {
  id: string;
  trackId: string;
  /** Epoch milliseconds when playback started. */
  startedAt: number;
  /** Active listening time in milliseconds. */
  msPlayed: number;
  completed: boolean;
}

export interface LibrarySettings {
  /** When true, play history writes are paused. */
  privateSession: boolean;
  /** When true, explicit tracks are hidden from list views by default. */
  explicitFilter: boolean;
  locale: Locale;
}

// ---------------------------------------------------------------------------
// Queries, sorting and views
// ---------------------------------------------------------------------------

export type SortDirection = 'asc' | 'desc';

export interface SortOption<K extends string> {
  key: K;
  direction: SortDirection;
}

export type TrackSortKey =
  | 'manual'
  | 'title'
  | 'artist'
  | 'album'
  | 'genre'
  | 'year'
  | 'duration'
  | 'addedAt'
  | 'likedAt'
  | 'playedCount'
  | 'lastPlayedAt'
  | 'totalMsPlayed';

export type PlaylistSortKey =
  | 'manual'
  | 'name'
  | 'createdAt'
  | 'updatedAt'
  | 'trackCount'
  | 'pinnedAt'
  | 'deletedAt';

export type FolderSortKey = 'name' | 'createdAt' | 'playlistCount';

export type ExplicitMode = 'include' | 'exclude' | 'only';

export interface TrackQuery {
  /** Free text across title, artist, album and genre. All words must match. */
  text?: string;
  genre?: string;
  artist?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  /** true = liked only, false = unliked only, null/undefined = both. */
  liked?: boolean | null;
  explicit?: ExplicitMode;
  addedWithinDays?: number | null;
}

export interface PlaylistQuery {
  text?: string;
  /** 'all' (default), null for root playlists, or a folder id. */
  folderId?: string | null | 'all';
  pinned?: boolean | null;
  kind?: PlaylistKind | 'all';
}

export interface TrackStats {
  playedCount: number;
  lastPlayedAt: number | null;
  totalMsPlayed: number;
}

export interface TrackWithStats extends Track {
  stats: TrackStats;
}

export interface PlaylistView extends Playlist {
  trackCount: number;
}

export interface BinEntry extends PlaylistView {
  expiresAt: number;
  daysLeft: number;
}

export interface PlaylistFolderView extends PlaylistFolder {
  playlistCount: number;
}

export type FolderView = PlaylistFolderView;

export interface TrackListOptions {
  query?: TrackQuery;
  sort?: SortOption<TrackSortKey>;
}

export interface PlaylistListOptions {
  query?: PlaylistQuery;
  sort?: SortOption<PlaylistSortKey>;
  includeDeleted?: boolean;
}

// ---------------------------------------------------------------------------
// Import / export
// ---------------------------------------------------------------------------

export interface AudioFileInput {
  name: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
  lastModified?: number;
}

export interface ImageFileInput {
  name?: string;
  type: string;
  size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface AudioImportDefaults {
  genre?: string;
  album?: string;
  year?: number | null;
  artist?: string;
  explicit?: boolean;
}

/** Track metadata the host app adds to the library (for example its own catalog). */
export interface CatalogTrackInput {
  id: string;
  title: string;
  artist?: string;
  album?: string;
  genre?: string;
  year?: number | null;
  durationSec?: number | null;
  explicit?: boolean;
  addedAt?: number;
}

export type AudioRejectReason =
  | 'too-large'
  | 'unsupported-type'
  | 'library-limit'
  | 'empty-file'
  | 'read-failed';

export interface AudioRejection {
  fileName: string;
  reason: AudioRejectReason;
  limitBytes?: number;
}

export interface AudioImportResult {
  imported: Track[];
  rejected: AudioRejection[];
}

export interface PlaylistImportResult {
  format: 'json' | 'm3u';
  playlists: Playlist[];
  /** New placeholder tracks created for entries without a local match. */
  tracksCreated: Track[];
  /** Entries linked to a track that already existed in the library. */
  matchedCount: number;
  /** Entries with no local match. Each one creates a placeholder track. */
  unmatchedCount: number;
}

export type ExportTrack = Omit<Track, 'audio'> & { hasAudio: boolean };

export interface LibraryExport {
  format: 'lumen.library';
  version: 1;
  app: 'Lumen';
  exportedAt: number;
  tracks: ExportTrack[];
  playlists: Playlist[];
  folders: PlaylistFolder[];
  settings: LibrarySettings;
  history?: PlayEvent[];
}

export interface ExportOptions {
  /** When false, the JSON is written without line breaks. Defaults to true. */
  pretty?: boolean;
  /** Also write the device play history. Defaults to false. */
  includeHistory?: boolean;
}

// ---------------------------------------------------------------------------
// History and insights
// ---------------------------------------------------------------------------

export type PlaySkipReason = 'private-session' | 'unknown-track';

export type PlayRecordResult =
  | { recorded: true; event: PlayEvent }
  | { recorded: false; reason: PlaySkipReason };

export interface ListeningToday {
  msPlayed: number;
  minutes: number;
  plays: number;
}

export interface TopArtist {
  artist: string;
  msPlayed: number;
  plays: number;
}

export interface ListeningStreaks {
  current: number;
  longest: number;
  playedToday: boolean;
  lastPlayedDay: string | null;
}

export type MixKind = 'artist' | 'genre' | 'liked' | 'discovery' | 'decade' | 'recent';

export interface DailyMix {
  key: string;
  kind: MixKind;
  titleKey: string;
  titleParams: Record<string, string>;
  rules: SmartRules;
  tracks: TrackWithStats[];
}

export type BadgeId =
  | 'first-play'
  | 'ten-plays'
  | 'hundred-plays'
  | 'one-hour'
  | 'ten-hours'
  | 'five-artists'
  | 'genre-explorer'
  | 'librarian'
  | 'curator'
  | 'collector'
  | 'streak-3'
  | 'streak-7'
  | 'streak-30';

export interface Badge {
  id: BadgeId;
  earned: boolean;
  progress: number;
  target: number;
  earnedAt: number | null;
  labelKey: string;
  descriptionKey: string;
}

export interface DuplicateGroup {
  key: string;
  title: string;
  artist: string;
  tracks: TrackWithStats[];
  suggestedKeepId: string;
  duplicateIds: string[];
}

export interface HomeSummary {
  now: number;
  recentlyPlayed: TrackWithStats[];
  recentlyAdded: TrackWithStats[];
  pinnedPlaylists: PlaylistView[];
  listeningToday: ListeningToday;
  topArtistOfWeek: TopArtist | null;
  streaks: ListeningStreaks;
  songOfTheDay: TrackWithStats | null;
  dailyMixes: DailyMix[];
  badges: Badge[];
}
