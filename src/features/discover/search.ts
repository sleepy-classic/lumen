/**
 * Local catalog search (songs, artists, albums, lyrics in metadata),
 * archive text query builders, and the optional Web Speech voice search adapter.
 */
import { normalizeText, snippetAround, tokenize, tokenizeRaw } from './text.ts';
import { trackFromIndexed } from './catalog.ts';
import type {
  AlbumHit,
  ArtistHit,
  CatalogItem,
  LyricHit,
  MatchField,
  SearchCounts,
  SearchResult,
  SongHit,
} from './types.ts';

export interface SearchOptions {
  limit?: number;
  indexed?: number;
  indexTotal?: number | null;
}

type MatchLevel = 'none' | 'some' | 'all' | 'phrase' | 'exact';

interface TextScore {
  level: MatchLevel;
  /** 0..1 strength inside the field. */
  ratio: number;
}

const LEVEL_RATIO: Record<MatchLevel, number> = { none: 0, some: 0.25, all: 0.6, phrase: 0.85, exact: 1 };

const W_TITLE = 120;
const W_TRACK = 115;
const W_ARTIST = 90;
const W_TAG = 45;

function tokenHit(hayTokens: readonly string[], qToken: string): boolean {
  for (const t of hayTokens) {
    if (t === qToken) return true;
    if (qToken.length >= 3 && t.startsWith(qToken)) return true;
  }
  return false;
}

function scoreTokens(hayNorm: string, hayTokens: readonly string[], queryNorm: string, tokens: readonly string[]): TextScore {
  if (hayNorm === '' || tokens.length === 0) return { level: 'none', ratio: 0 };
  if (hayNorm === queryNorm) return { level: 'exact', ratio: LEVEL_RATIO.exact };
  if (` ${hayNorm} `.includes(` ${queryNorm} `)) return { level: 'phrase', ratio: LEVEL_RATIO.phrase };
  let hits = 0;
  for (const token of tokens) {
    if (tokenHit(hayTokens, token)) hits += 1;
  }
  if (hits === tokens.length) return { level: 'all', ratio: LEVEL_RATIO.all };
  if (hits > 0) return { level: 'some', ratio: LEVEL_RATIO.some };
  return { level: 'none', ratio: 0 };
}

function scoreText(haystack: string, queryNorm: string, tokens: readonly string[]): TextScore {
  return scoreTokens(normalizeText(haystack), tokenize(haystack), queryNorm, tokens);
}

function downloadBoost(downloads: number): number {
  return Math.min(6, Math.log10(Math.max(0, downloads) + 1) * 1.5);
}

function bestSubjectScore(subjectNorms: readonly string[], queryNorm: string, tokens: readonly string[]): TextScore {
  let best: TextScore = { level: 'none', ratio: 0 };
  for (const subject of subjectNorms) {
    const s = scoreTokens(subject, subject.split(' ').filter((w) => w !== ''), queryNorm, tokens);
    if (s.ratio > best.ratio) best = s;
  }
  return best;
}

/**
 * Search the given catalog items. Pure function; the service passes the local index contents.
 * Grouping: songs (tracks or releases), albums (release titles), artists, lyrics (metadata text).
 */
export function searchItems(items: readonly CatalogItem[], rawQuery: string, opts: SearchOptions = {}): SearchResult {
  const limit = Math.max(1, Math.floor(opts.limit ?? 20));
  const query = rawQuery.trim();
  const tokens = tokenize(query);
  const queryNorm = tokens.join(' ');
  const empty: SearchResult = {
    query,
    tokens,
    songs: [],
    albums: [],
    artists: [],
    lyrics: [],
    counts: { songs: 0, artists: 0, albums: 0, lyrics: 0 },
    indexed: opts.indexed ?? items.length,
    indexTotal: opts.indexTotal ?? null,
  };
  if (tokens.length === 0) return empty;

  const songs: SongHit[] = [];
  const albums: AlbumHit[] = [];
  const lyrics: LyricHit[] = [];

  // Artist aggregation: count all indexed items per creator, remember where the name matched.
  const artistTotals = new Map<string, { name: string; count: number; top: CatalogItem }>();
  const artistMatches = new Map<string, { name: string; score: number }>();

  for (const item of items) {
    const titleNorm = normalizeText(item.title);
    const titleTokens = titleNorm.split(' ').filter((w) => w !== '');
    const titleScore = scoreTokens(titleNorm, titleTokens, queryNorm, tokens);
    const titleWeighted = titleScore.ratio * W_TITLE;

    let artistBest: TextScore = { level: 'none', ratio: 0 };
    const names = item.creators.length > 0 ? item.creators : item.creator ? [item.creator] : [];
    for (const name of names) {
      const key = normalizeText(name);
      if (key === '') continue;
      let total = artistTotals.get(key);
      if (!total) {
        total = { name, count: 0, top: item };
        artistTotals.set(key, total);
      }
      total.count += 1;
      if (item.downloads > total.top.downloads) total.top = item;
      const s = scoreText(name, queryNorm, tokens);
      if (s.level !== 'none') {
        const prev = artistMatches.get(key);
        if (!prev || s.ratio > prev.score) artistMatches.set(key, { name, score: s.ratio });
      }
      if (s.ratio > artistBest.ratio) {
        artistBest = s;
      }
    }
    const artistWeighted = artistBest.ratio * W_ARTIST;

    const subjectNorms = item.subjects.map((s) => normalizeText(s));
    const tagScore = bestSubjectScore(subjectNorms, queryNorm, tokens);
    const tagWeighted = tagScore.ratio * W_TAG;

    const descTokens = item.description !== '' ? tokenize(item.description) : [];
    const descNorm = item.description !== '' ? normalizeText(item.description) : '';
    const descScore = scoreTokens(descNorm, descTokens, queryNorm, tokens);
    const allInDescription = descTokens.length > 0 && tokens.every((t) => tokenHit(descTokens, t));
    const descWeighted = allInDescription ? (descScore.level === 'phrase' || descScore.level === 'exact' ? 28 : 20) : 0;

    const boost = downloadBoost(item.downloads);
    const matchedIn: MatchField[] = [];
    if (titleScore.level !== 'none') matchedIn.push('title');
    if (artistBest.level !== 'none') matchedIn.push('artist');
    if (tagScore.level !== 'none') matchedIn.push('tag');
    if (allInDescription) matchedIn.push('lyrics');

    // Track-level matches (only for items whose metadata has been resolved).
    const trackHits: SongHit[] = [];
    if (item.tracks && item.tracks.length > 0) {
      for (const indexed of item.tracks) {
        const trackTitleScore = scoreText(indexed.title, queryNorm, tokens);
        let trackArtistScore = scoreText(indexed.artist, queryNorm, tokens);
        // Avoid matching the item creator twice on every track when the album has many tracks.
        if (indexed.artist && normalizeText(indexed.artist) === normalizeText(item.creator)) {
          trackArtistScore = { level: 'none', ratio: 0 };
        }
        const value = Math.max(trackTitleScore.ratio * W_TRACK, trackArtistScore.ratio * W_ARTIST * 0.9);
        if (value <= 0) continue;
        const fields: MatchField[] = [];
        if (trackTitleScore.level !== 'none') fields.push('track');
        if (trackArtistScore.level !== 'none') fields.push('artist');
        if (tagScore.level !== 'none') fields.push('tag');
        trackHits.push({
          item,
          track: trackFromIndexed(item, indexed),
          score: value + tagWeighted * 0.5 + (allInDescription ? 8 : 0) + boost,
          matchedIn: fields,
        });
      }
    }

    const itemScore = titleWeighted + artistWeighted * 0.8 + tagWeighted * 0.9 + descWeighted;

    if (trackHits.length > 0) {
      songs.push(...trackHits);
    } else if (itemScore > 0 && matchedIn.length > 0) {
      songs.push({ item, score: itemScore + boost, matchedIn });
    }

    if (titleScore.level !== 'none') {
      const albumFields: MatchField[] = ['album'];
      if (artistBest.level !== 'none') albumFields.push('artist');
      albums.push({ item, score: titleWeighted + artistWeighted * 0.3 + boost, matchedIn: albumFields });
    }

    if (allInDescription) {
      const matchedTerms = tokens.filter((t) => tokenHit(descTokens, t));
      lyrics.push({
        item,
        score: descWeighted + tagWeighted * 0.2 + boost,
        snippet: snippetAround(item.description, matchedTerms.length > 0 ? matchedTerms : tokens, 70),
        matchedTerms,
      });
    }
  }

  const artists: ArtistHit[] = [];
  for (const [key, entry] of artistTotals) {
    if (entry.count === 0) continue;
    const match = artistMatches.get(key);
    if (!match) continue;
    const nameRatio = match.score;
    const levelWeight = nameRatio >= 1 ? W_ARTIST : nameRatio >= 0.85 ? W_ARTIST * 0.95 : nameRatio >= 0.6 ? W_ARTIST * 0.75 : W_ARTIST * 0.45;
    artists.push({
      name: match.name || entry.name,
      score: levelWeight + Math.min(12, entry.count * 0.5) + downloadBoost(entry.top.downloads) * 0.5,
      itemCount: entry.count,
      topItem: entry.top,
    });
  }

  const compareHits = <T extends { score: number; item?: CatalogItem }>(a: T, b: T): number => {
    if (b.score !== a.score) return b.score - a.score;
    const da = a.item?.downloads ?? 0;
    const db = b.item?.downloads ?? 0;
    if (db !== da) return db - da;
    return (a.item?.identifier ?? '').localeCompare(b.item?.identifier ?? '');
  };

  songs.sort(compareHits);
  albums.sort(compareHits);
  lyrics.sort(compareHits);
  artists.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.itemCount !== a.itemCount) return b.itemCount - a.itemCount;
    return a.name.localeCompare(b.name);
  });

  const counts: SearchCounts = {
    songs: songs.length,
    artists: artists.length,
    albums: albums.length,
    lyrics: lyrics.length,
  };

  return {
    query,
    tokens,
    songs: songs.slice(0, limit),
    albums: albums.slice(0, limit),
    artists: artists.slice(0, limit),
    lyrics: lyrics.slice(0, limit),
    counts,
    indexed: opts.indexed ?? items.length,
    indexTotal: opts.indexTotal ?? null,
  };
}

const QUERY_STOP_WORDS = new Set([
  'and', 'or', 'not', 'the', 'of', 'to', 'in', 'on', 'with', 'for',
  'und', 'oder', 'mit', 'der', 'die', 'das', 'ein', 'eine', 'von', 'zu', 'im',
]);

/** Lowercase letter/digit tokens for archive queries, without common filler words. */
function archiveQueryTokens(rawQuery: string): string[] {
  const all = tokenizeRaw(rawQuery);
  const meaningful = all.filter((t) => !QUERY_STOP_WORDS.has(t));
  const source = meaningful.length > 0 ? meaningful : all;
  const filtered = source.filter((t) => t.length >= 2 || source.length === 1);
  return Array.from(new Set(filtered)).slice(0, 8);
}

/**
 * Build a sanitised archive.org text search clause over title, creator, subject and description.
 * Only letters and digits from the user query reach the query string. Returns null for empty input.
 */
export function buildArchiveTextQuery(rawQuery: string): string | null {
  const tokens = archiveQueryTokens(rawQuery);
  if (tokens.length === 0) return null;
  return tokens
    .map((t) => `(title:"${t}" OR creator:"${t}" OR subject:"${t}" OR description:"${t}")`)
    .join(' AND ');
}

/**
 * Build an archive.org clause that matches words inside item descriptions.
 * This is the only lyric-like text in archive metadata. Returns null for empty input.
 */
export function buildLyricsQuery(rawQuery: string): string | null {
  const tokens = archiveQueryTokens(rawQuery);
  if (tokens.length === 0) return null;
  return tokens.map((t) => `description:"${t}"`).join(' AND ');
}

/** Build lyric hits (snippet + matched terms) from archive results. All query tokens must be in the description. */
export function lyricHitsFromItems(items: readonly CatalogItem[], rawQuery: string, limit = 20): LyricHit[] {
  const tokens = tokenize(rawQuery);
  if (tokens.length === 0) return [];
  const hits: LyricHit[] = [];
  for (const item of items) {
    if (item.description === '') continue;
    const descTokens = tokenize(item.description);
    if (!tokens.every((t) => tokenHit(descTokens, t))) continue;
    const phrase = ` ${normalizeText(item.description)} `.includes(` ${tokens.join(' ')} `);
    const matchedTerms = tokens.filter((t) => tokenHit(descTokens, t));
    hits.push({
      item,
      score: (phrase ? 28 : 20) + downloadBoost(item.downloads),
      snippet: snippetAround(item.description, matchedTerms.length > 0 ? matchedTerms : tokens, 70),
      matchedTerms,
    });
  }
  hits.sort((a, b) => b.score - a.score || b.item.downloads - a.item.downloads || a.item.identifier.localeCompare(b.item.identifier));
  return hits.slice(0, Math.max(1, limit));
}

/* ------------------------------------------------------------------ */
/* Voice search (Web Speech API, optional)                             */
/* ------------------------------------------------------------------ */

export type VoiceErrorCode =
  | 'unsupported'
  | 'not-allowed'
  | 'service-not-allowed'
  | 'no-speech'
  | 'audio-capture'
  | 'network'
  | 'aborted'
  | 'unknown';

export interface VoiceSearchCallbacks {
  /** BCP 47 language tag, e.g. "en-US" or "de-DE". */
  lang: string;
  onResult(text: string, isFinal: boolean): void;
  onError(code: VoiceErrorCode): void;
  onStateChange?(listening: boolean): void;
}

export interface VoiceSearchAdapter {
  readonly supported: boolean;
  start(callbacks: VoiceSearchCallbacks): void;
  stop(): void;
  abort(): void;
}

interface SpeechAlternativeLike {
  transcript?: string;
}
interface SpeechResultLike {
  isFinal?: boolean;
  0?: SpeechAlternativeLike;
  length?: number;
}
interface SpeechEventLike {
  resultIndex?: number;
  results?: ArrayLike<SpeechResultLike>;
}
interface SpeechErrorEventLike {
  error?: string;
}
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((event: SpeechEventLike) => void) | null;
  onerror: ((event: SpeechErrorEventLike) => void) | null;
  onend: (() => void) | null;
}
type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

export interface VoiceSearchEnv {
  getSpeechRecognition?(): SpeechRecognitionCtor | null;
}

function detectSpeechRecognition(env?: VoiceSearchEnv): SpeechRecognitionCtor | null {
  if (env?.getSpeechRecognition) {
    try {
      return env.getSpeechRecognition();
    } catch {
      return null;
    }
  }
  const scope = globalThis as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition ?? null;
}

const KNOWN_VOICE_ERRORS: readonly VoiceErrorCode[] = [
  'not-allowed',
  'service-not-allowed',
  'no-speech',
  'audio-capture',
  'network',
  'aborted',
];

/** Create a voice search adapter. When the browser has no SpeechRecognition, `supported` is false. */
export function createVoiceSearch(env?: VoiceSearchEnv): VoiceSearchAdapter {
  const Ctor = detectSpeechRecognition(env);
  let recognition: SpeechRecognitionLike | null = null;

  const stopInternal = (mode: 'stop' | 'abort'): void => {
    if (!recognition) return;
    const current = recognition;
    recognition = null;
    try {
      current[mode]();
    } catch {
      /* ignore */
    }
  };

  return {
    supported: Ctor !== null,
    start(callbacks: VoiceSearchCallbacks): void {
      if (!Ctor) {
        callbacks.onError('unsupported');
        return;
      }
      stopInternal('abort');
      const instance = new Ctor();
      recognition = instance;
      instance.lang = callbacks.lang;
      instance.continuous = false;
      instance.interimResults = true;
      instance.maxAlternatives = 1;
      instance.onresult = (event: SpeechEventLike): void => {
        const results = event.results;
        if (!results) return;
        const start = typeof event.resultIndex === 'number' ? event.resultIndex : 0;
        for (let i = start; i < results.length; i += 1) {
          const result = results[i];
          const transcript = result?.[0]?.transcript;
          if (typeof transcript === 'string' && transcript.trim() !== '') {
            callbacks.onResult(transcript.trim(), Boolean(result?.isFinal));
          }
        }
      };
      instance.onerror = (event: SpeechErrorEventLike): void => {
        const code = typeof event.error === 'string' ? event.error : '';
        const mapped: VoiceErrorCode = (KNOWN_VOICE_ERRORS as readonly string[]).includes(code) ? (code as VoiceErrorCode) : 'unknown';
        callbacks.onError(mapped);
      };
      instance.onend = (): void => {
        if (recognition === instance) recognition = null;
        callbacks.onStateChange?.(false);
      };
      try {
        instance.start();
        callbacks.onStateChange?.(true);
      } catch {
        recognition = null;
        callbacks.onError('unknown');
      }
    },
    stop(): void {
      stopInternal('stop');
    },
    abort(): void {
      stopInternal('abort');
    },
  };
}

/** Map the UI language to a recognition locale. */
export function voiceLangFor(lang: 'en' | 'de'): string {
  return lang === 'de' ? 'de-DE' : 'en-US';
}
