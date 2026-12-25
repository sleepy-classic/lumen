export interface License {
  code: string;
  name: string;
  url: string;
}

export interface ArchivePopularity {
  downloads: number;
  week?: number;
  month?: number;
  score: number;
  rank?: number;
  measuredAt?: string;
}

export interface Album {
  id: string;
  title: string;
  artist: string;
  genre: string;
  year?: number;
  license: License;
  cover: string;
  sourceUrl: string;
  description?: string;
  popularity?: ArchivePopularity;
  trackCount: number;
  duration: number;
}

export interface Track {
  id: string;
  title: string;
  artist: string;
  albumArtist: string;
  album: string;
  albumId: string;
  genre: string;
  year?: number;
  trackNo: number;
  duration: number;
  size: number;
  src: string;
  license: License;
  cover: string;
  sourceUrl: string;
  source: 'archive' | 'jamendo' | 'local';
  popularity?: ArchivePopularity;
  viralRank?: number;
  /* Live Music Archive concert tracks: venue and date line, explicit flag (title-based),
     and the concert item they belong to. */
  subtitle?: string;
  explicit?: boolean;
  showId?: string;
}

export interface Artist {
  name: string;
  slug: string;
  genres: string[];
  albumIds: string[];
  trackCount: number;
}

export type Lang = 'en' | 'de';
export type RepeatMode = 'off' | 'all' | 'one';
export type SleepTimer = { mode: 'time'; endsAt: number } | { mode: 'track'; endsAt: number } | null;

export interface Settings {
  lang: Lang;
  crossfade: boolean;
  offlineOnly?: boolean;
}

export interface QueueState {
  ids: string[];
  order: number[];
  index: number;
  source: string;
  sourceId: string;
  position: number;
  shuffle: boolean;
  repeat: RepeatMode;
  volume: number;
  muted: boolean;
}

export interface SyncInfo {
  email?: string;
  userId?: string;
  lastSync?: number;
}

export interface AppState {
  settings: Settings;
  pinned: string[];
  recentSearches: string[];
  queue: QueueState;
  sleepTimer: SleepTimer;
  sync: SyncInfo;
  trackCache: Record<string, Track>;
}
