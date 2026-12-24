export interface License {
  code: string;
  name: string;
  url: string;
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
  source: 'archive' | 'jamendo';
}

export interface Artist {
  name: string;
  slug: string;
  genres: string[];
  albumIds: string[];
  trackCount: number;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
}

export interface PlayEvent {
  trackId: string;
  at: number;
  ms: number;
}

export type ThemeId = 'midnight' | 'ember' | 'mint' | 'ice' | 'sunset';
export type Lang = 'en' | 'de';
export type MotionPref = 'full' | 'calm' | 'off';
export type RepeatMode = 'off' | 'all' | 'one';
export type SleepTimer = { mode: 'time'; endsAt: number } | { mode: 'track'; endsAt: number } | null;

export interface Settings {
  theme: ThemeId;
  customAccent: string | null;
  lang: Lang;
  crossfade: boolean;
  motion: MotionPref;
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
  likes: string[];
  playlists: Playlist[];
  history: PlayEvent[];
  pinned: string[];
  recentSearches: string[];
  queue: QueueState;
  sleepTimer: SleepTimer;
  sync: SyncInfo;
  trackCache: Record<string, Track>;
}
