/* LRCLIB client: free, keyless, no account. https://lrclib.net
   Only tracks the shell passes in are looked up. Lumen's catalog holds only
   Creative Commons and public domain recordings, so no commercial lyrics are fetched. */
import { buildLyricDoc } from './lrc';
import { buildGetUrl, buildSearchUrl, selectBestCandidate, type LyricsQuery } from './match';
import type { LyricDoc, LrclibRecord, LyricsErrorKind, LyricsTrack } from './types';

export const LRCLIB_BASE = 'https://lrclib.net/api';
const CACHE_KEY = 'lumen.lyrics.v1';
const CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
const NEGATIVE_TTL_MS = 3 * 24 * 60 * 60 * 1000;
const MAX_CACHE_ENTRIES = 60;
const MIN_GAP_MS = 600;
const TIMEOUT_MS = 9000;

export class LyricsError extends Error {
  kind: LyricsErrorKind;
  constructor(kind: LyricsErrorKind, message: string) {
    super(message);
    this.name = 'LyricsError';
    this.kind = kind;
  }
}

interface CacheEntry {
  at: number;
  doc: LyricDoc;
}

interface FetchOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  baseUrl?: string;
  now?: () => number;
  /** Set false in tests to skip localStorage. */
  useCache?: boolean;
}

let lastRequestAt = 0;
let pendingCache: Record<string, CacheEntry> | null = null;

function storage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readCache(): Record<string, CacheEntry> {
  if (pendingCache) return pendingCache;
  const raw = storage()?.getItem(CACHE_KEY);
  if (!raw) {
    pendingCache = {};
    return pendingCache;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    pendingCache = parsed && typeof parsed === 'object' ? (parsed as Record<string, CacheEntry>) : {};
  } catch {
    pendingCache = {};
  }
  return pendingCache;
}

function writeCache(map: Record<string, CacheEntry>): void {
  pendingCache = map;
  try {
    const entries = Object.entries(map).sort((a, b) => b[1].at - a[1].at).slice(0, MAX_CACHE_ENTRIES);
    storage()?.setItem(CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* storage blocked or full: memory cache still works */
  }
}

export function clearLyricsCache(): void {
  pendingCache = {};
  try {
    storage()?.removeItem(CACHE_KEY);
  } catch {
    /* ignore */
  }
}

export function cacheKeyFor(track: LyricsTrack): string {
  return `${track.id}|${Math.round(track.duration)}`;
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new LyricsError('aborted', 'aborted'));
      return;
    }
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(t);
      reject(new LyricsError('aborted', 'aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestJson(url: string, opts: FetchOptions, allowRetry = true): Promise<unknown> {
  const fetchImpl = opts.fetchImpl || fetch;
  const now = opts.now || Date.now;
  const wait = lastRequestAt + MIN_GAP_MS - now();
  if (wait > 0) await sleep(wait, opts.signal);
  lastRequestAt = now();

  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
  } catch (err) {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
    if (opts.signal?.aborted) throw new LyricsError('aborted', 'aborted');
    if ((err as Error)?.name === 'AbortError') throw new LyricsError('network', 'timeout');
    throw new LyricsError('network', (err as Error)?.message || 'network');
  }
  clearTimeout(timer);
  opts.signal?.removeEventListener('abort', onAbort);

  if (res.status === 404) return null;
  if (res.status === 429) {
    if (allowRetry) {
      const retryAfter = Number(res.headers.get('retry-after'));
      const delay = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.min(5000, retryAfter * 1000) : 2000;
      await sleep(delay, opts.signal);
      return requestJson(url, opts, false);
    }
    throw new LyricsError('rate-limited', '429');
  }
  if (res.status === 400) return null;
  if (!res.ok) throw new LyricsError('http', String(res.status));
  try {
    return await res.json();
  } catch {
    throw new LyricsError('http', 'bad-json');
  }
}

function asRecord(value: unknown): LrclibRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Partial<LrclibRecord>;
  if (typeof r.id !== 'number' || typeof r.trackName !== 'string' || typeof r.artistName !== 'string') return null;
  return r as LrclibRecord;
}

function asRecordList(value: unknown): LrclibRecord[] {
  if (!Array.isArray(value)) return [];
  const out: LrclibRecord[] = [];
  for (const item of value) {
    const rec = asRecord(item);
    if (rec) out.push(rec);
  }
  return out;
}

function noneDoc(track: LyricsTrack): LyricDoc {
  return {
    kind: 'none',
    lines: [],
    synced: false,
    instrumental: false,
    provider: 'LRCLIB',
    providerId: null,
    providerUrl: null,
    trackName: track.title,
    artistName: track.artist,
    duration: track.duration,
  };
}

/**
 * Looks up lyrics for one track.
 * 1. `/api/get` with exact fields (artist, title, album, duration).
 * 2. `/api/search` by track and artist, then by free text, with a strict
 *    artist + title + duration gate so a different recording is never used.
 * Results (including "none") are cached in localStorage.
 */
export async function fetchLyrics(track: LyricsTrack, opts: FetchOptions = {}): Promise<LyricDoc> {
  if (!track || !track.title.trim() || !track.artist.trim()) return noneDoc(track || { id: '', title: '', artist: '', duration: 0 });
  const base = opts.baseUrl || LRCLIB_BASE;
  const now = opts.now || Date.now;
  const key = cacheKeyFor(track);
  const useCache = opts.useCache !== false;
  if (useCache) {
    const hit = readCache()[key];
    if (hit) {
      const ttl = hit.doc.kind === 'none' ? NEGATIVE_TTL_MS : CACHE_TTL_MS;
      if (now() - hit.at < ttl) return hit.doc;
    }
  }

  const q: LyricsQuery = { title: track.title, artist: track.artist, album: track.album, duration: track.duration };
  let doc: LyricDoc | null = null;

  const exact = asRecord(await requestJson(buildGetUrl(base, q), opts));
  if (exact) doc = buildLyricDoc(exact);

  if (!doc) {
    const byFields = asRecordList(await requestJson(buildSearchUrl(base, q, 'fields'), opts));
    const best = selectBestCandidate(byFields, q);
    if (best) doc = buildLyricDoc(best);
  }
  if (!doc) {
    const byText = asRecordList(await requestJson(buildSearchUrl(base, q, 'q'), opts));
    const best = selectBestCandidate(byText, q);
    if (best) doc = buildLyricDoc(best);
  }
  if (!doc) doc = noneDoc(track);

  if (useCache) {
    const map = { ...readCache(), [key]: { at: now(), doc } };
    writeCache(map);
  }
  return doc;
}
