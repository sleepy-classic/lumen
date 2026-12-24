/* Shared types for the Lumen lyrics area (features 61-64). */

export type LyricsLang = 'en' | 'de';

/** The minimum a track must carry for a lyrics lookup. */
export interface LyricsTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Seconds. LRCLIB matches on it, so keep it close to the real length. */
  duration: number;
}

export interface LyricLine {
  /** Seconds. `null` for plain (unsynced) lyrics. */
  time: number | null;
  text: string;
}

export type LyricKind = 'synced' | 'plain' | 'instrumental' | 'none';

export interface LyricDoc {
  kind: LyricKind;
  lines: LyricLine[];
  synced: boolean;
  instrumental: boolean;
  provider: 'LRCLIB';
  providerId: number | null;
  providerUrl: string | null;
  trackName: string | null;
  artistName: string | null;
  duration: number | null;
}

export type LyricsErrorKind = 'rate-limited' | 'network' | 'http' | 'aborted';

export type LyricsLoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; doc: LyricDoc }
  | { status: 'error'; kind: LyricsErrorKind; message: string };

export interface TranslateState {
  status: 'off' | 'loading' | 'ready' | 'partial' | 'error' | 'quota';
  target: string | null;
  /** One entry per lyric line; `null` when that line has no translation. */
  lines: (string | null)[];
}

export interface KaraokePrefs {
  /** Hide the line that comes next so the singer does not read ahead. */
  hideNext: boolean;
  /** Backing volume 0..1 applied through the shell's volume API. */
  backing: number;
}

export interface CountInState {
  active: boolean;
  /** 1-based beat that is showing now. */
  beat: number;
  total: number;
  /** Milliseconds left in the count-in. */
  remainingMs: number;
}

/** Raw record returned by LRCLIB `/api/get` and `/api/search`. */
export interface LrclibRecord {
  id: number;
  name?: string;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}
