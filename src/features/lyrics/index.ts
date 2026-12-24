/* Public surface of the Lumen lyrics area (features 61-64). */
import './lyrics.css';

export { LyricsPanel, type LyricsPanelProps } from './LyricsPanel';
export { FullscreenLyrics, FullscreenLyricsView, type FullscreenLyricsProps } from './FullscreenLyrics';
export { LyricList } from './LyricList';
export { Glyph, type LyricsGlyphName } from './Glyphs';
export { useLyricsController, type LyricsController, type LyricsControllerArgs } from './useLyricsController';
export { LYRICS_EVENTS, requestFullscreenLyrics } from './events';

export { fetchLyrics, clearLyricsCache, LRCLIB_BASE, LyricsError, cacheKeyFor } from './lrclib';
export { parseLrc, parsePlain, buildLyricDoc, hasReadableLyrics, parseLrcOffset } from './lrc';
export { normalizeName, selectBestCandidate, scoreCandidate, buildGetUrl, buildSearchUrl, type LyricsQuery } from './match';
export { activeLineIndex, activeLineText, interpolatePosition, karaokeStartPosition, countInState, countInTotalMs, isNextLineHidden, backingToPlayerVolume, formatTime, COUNT_IN_BEATS, COUNT_IN_BPM } from './sync';
export { translateLines, clearTranslateCache, buildTranslateUrl, batchLines, parseMyMemory, translateNote, TARGET_LANGS, MAX_TRANSLATE_LINES, type TranslateResult, type TargetLang } from './translate';
export { lyricsT, makeLyricsT, type LyricsT } from './strings';
export type {
  LyricsLang,
  LyricsTrack,
  LyricLine,
  LyricDoc,
  LyricKind,
  LyricsLoadState,
  LyricsErrorKind,
  TranslateState,
  KaraokePrefs,
  CountInState,
  LrclibRecord,
} from './types';
