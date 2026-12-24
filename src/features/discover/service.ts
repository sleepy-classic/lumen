/**
 * DiscoverService: the single entry point the shell calls.
 * It combines the archive client, a bounded local index with persistence,
 * feed caching, honest feed states, search, mixes, radio and track resolution.
 */
import {
  ArchiveClient,
  ArchiveError,
  CATALOG_BASE_QUERY,
  errorKindOf,
  isValidIdentifier,
} from './archive.ts';
import type { ArchiveClientOptions, FetchLike } from './archive.ts';
import {
  CatalogIndex,
  DEFAULT_MAX_INDEX_ITEMS,
  createMemoryStorage,
  createWebStorageAdapter,
  extractTracks,
  toCatalogItem,
  toIndexedTrack,
  trackFromIndexed,
} from './catalog.ts';
import type { IndexStorage, StorageLike } from './catalog.ts';
import {
  collectionQuery,
  countryQuery,
  genreQuery,
  isoDay,
  localMixItems,
  mixQuery,
  moodQuery,
  newReleasesQuery,
} from './discovery.ts';
import { buildPromptQuery, localPromptItems, parsePrompt } from './prompt.ts';
import {
  COLLECTIONS,
  GENRES,
  findCollection,
  findCountry,
  findGenre,
  findMix,
  findMood,
  meaningfulTags,
  subjectClause,
} from './rules.ts';
import type { MixId, MixRule } from './rules.ts';
import { buildArchiveTextQuery, buildLyricsQuery, lyricHitsFromItems, searchItems } from './search.ts';
import { buildRadioQueue, computeSimilar } from './similar.ts';
import { hashString, mapLimit, normalizeText, sanitizePhrase, tokenize } from './text.ts';
import type {
  ArchiveErrorKind,
  CatalogItem,
  FeedResult,
  FeedSource,
  LyricHit,
  ParsedPrompt,
  RadioEntry,
  SearchResult,
  SimilarMatch,
  Track,
} from './types.ts';

/* ------------------------------------------------------------------ */
/* Result types                                                        */
/* ------------------------------------------------------------------ */

export interface FeedQuery {
  limit?: number;
  page?: number;
}

export interface SearchRequestOptions {
  limit?: number;
  /** true = always ask the archive, false = local index only, 'fallback' (default) = ask when the local index has no hits. */
  live?: boolean | 'fallback';
}

export interface SearchOutcome {
  query: string;
  local: SearchResult;
  archive: FeedResult<CatalogItem> | null;
  archiveTried: boolean;
  indexed: number;
  indexTotal: number | null;
}

export interface LyricsOutcome {
  query: string;
  tokens: string[];
  local: LyricHit[];
  archiveHits: LyricHit[];
  archive: FeedResult<CatalogItem> | null;
  archiveTried: boolean;
  indexed: number;
  indexTotal: number | null;
}

export interface SimilarRequestOptions {
  limit?: number;
  /** Candidate rows to request from the archive. */
  rows?: number;
}

export interface SimilarResult {
  seed: CatalogItem;
  matches: SimilarMatch[];
  feed: FeedResult<CatalogItem> | null;
  totalInArchive: number | null;
  source: FeedSource;
  error?: ArchiveErrorKind | 'unknown';
  /** Set when the result needs an explanation: no seed data to match on, or no matches. */
  messageKey?: 'similar.noSeedData' | 'similar.noMatches';
}

export interface RadioResult {
  seed: CatalogItem;
  entries: RadioEntry[];
  /** True when no similar item was found and the queue holds only the seed. */
  insufficient: boolean;
  similar: SimilarResult;
  status: 'ok';
}

export interface MixResult {
  mixId: MixId;
  definition: MixRule;
  feed: FeedResult<CatalogItem>;
  /** True when the mix was built from the local index because the archive request failed. */
  localFallback: boolean;
}

export type PromptStatus = 'ok' | 'empty' | 'no-rules' | 'error';

export interface PromptPlaylistResult {
  prompt: string;
  parsed: ParsedPrompt;
  status: PromptStatus;
  items: CatalogItem[];
  feed: FeedResult<CatalogItem> | null;
  source: FeedSource;
  total: number;
  totalKnown: boolean;
  localFallback: boolean;
  error?: ArchiveErrorKind | 'unknown';
}

export type TrackFailureReason =
  | 'not-found'
  | 'license'
  | 'no-mp3'
  | 'invalid'
  | 'network'
  | 'http'
  | 'parse'
  | 'aborted'
  | 'unknown';

export interface TrackResolution {
  identifier: string;
  status: 'ok' | 'empty' | 'error';
  tracks: Track[];
  item: CatalogItem | null;
  reason?: TrackFailureReason;
  stale?: boolean;
}

export interface IndexProgress {
  done: number;
  total: number;
}

export interface EnsureIndexOptions {
  force?: boolean;
  onProgress?: (progress: IndexProgress) => void;
  rows?: number;
}

export interface EnsureIndexResult {
  seeded: number;
  failed: number;
  indexed: number;
  totalInArchive: number | null;
  refreshed: boolean;
}

/* ------------------------------------------------------------------ */
/* Internal cache shapes                                               */
/* ------------------------------------------------------------------ */

interface CachedFeed {
  fetchedAt: number;
  status: 'ok' | 'empty';
  items: CatalogItem[];
  total: number;
  totalKnown: boolean;
  filteredOut: number;
  query: string;
}

interface CachedMeta {
  fetchedAt: number;
  item: CatalogItem;
  tracks: Track[];
}

export interface DiscoverServiceOptions {
  fetch?: FetchLike;
  /** Client to use instead of building one from fetch/timeout options. */
  client?: ArchiveClient;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
  /** IndexStorage to use. `null` disables persistence. Default: localStorage when present, else memory. */
  storage?: IndexStorage | null;
  now?: () => number;
  baseQuery?: string;
  /** Default page size for feeds (1..200). */
  rows?: number;
  /** TTL for live feed and metadata caches. */
  cacheTtlMs?: number;
  /** After this age, ensureIndex() rebuilds the local index. */
  indexTtlMs?: number;
  /** TTL for the cached archive catalog size (numFound). */
  totalTtlMs?: number;
  maxIndexItems?: number;
  concurrency?: number;
  /** Base URL for playable track URLs (default https://archive.org). */
  downloadBaseUrl?: string;
}

function defaultStorage(): IndexStorage {
  try {
    const ls = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (ls) return createWebStorageAdapter(ls);
  } catch {
    /* storage can be blocked in private modes */
  }
  return createMemoryStorage();
}

function clampInt(value: number | undefined, fallback: number, min: number, max: number): number {
  const n = value === undefined || !Number.isFinite(value) ? fallback : Math.floor(value);
  return Math.max(min, Math.min(max, n));
}

export class DiscoverService {
  private readonly archive: ArchiveClient;
  private readonly storage: IndexStorage | null;
  private readonly now: () => number;
  private readonly baseQuery: string;
  private readonly defaultRows: number;
  private readonly cacheTtlMs: number;
  private readonly indexTtlMs: number;
  private readonly totalTtlMs: number;
  private readonly concurrency: number;
  private readonly downloadBaseUrl: string | undefined;
  readonly index: CatalogIndex;
  private readonly feedCache = new Map<string, CachedFeed>();
  private readonly metaCache = new Map<string, CachedMeta>();
  private readonly inflight = new Map<string, Promise<FeedResult<CatalogItem>>>();

  constructor(options: DiscoverServiceOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.baseQuery = options.baseQuery ?? CATALOG_BASE_QUERY;
    this.defaultRows = clampInt(options.rows, 24, 1, 200);
    this.cacheTtlMs = Math.max(0, options.cacheTtlMs ?? 6 * 60 * 60 * 1000);
    this.indexTtlMs = Math.max(0, options.indexTtlMs ?? 12 * 60 * 60 * 1000);
    this.totalTtlMs = Math.max(0, options.totalTtlMs ?? 24 * 60 * 60 * 1000);
    this.concurrency = clampInt(options.concurrency, 4, 1, 12);
    this.downloadBaseUrl = options.downloadBaseUrl;
    this.archive =
      options.client ??
      new ArchiveClient({
        fetch: options.fetch,
        timeoutMs: options.timeoutMs,
        retries: options.retries,
        retryDelayMs: options.retryDelayMs,
      });
    this.storage = options.storage === undefined ? defaultStorage() : options.storage;
    this.index = new CatalogIndex(options.maxIndexItems ?? DEFAULT_MAX_INDEX_ITEMS);
    if (this.storage) {
      try {
        const snapshot = this.storage.load();
        if (snapshot) this.index.loadSnapshot(snapshot);
      } catch {
        /* ignore corrupt storage */
      }
    }
  }

  /* ------------------------------ status ------------------------------ */

  get indexed(): number {
    return this.index.size;
  }

  get indexTotal(): number | null {
    return this.index.totalInArchive;
  }

  stats(): { indexed: number; totalInArchive: number | null; updatedAt: number } {
    return this.index.stats();
  }

  private withMeta<T>(base: Omit<FeedResult<T>, 'indexed' | 'indexTotal'>): FeedResult<T> {
    return { ...base, indexed: this.index.size, indexTotal: this.index.totalInArchive };
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.save(this.index.snapshot(this.now()));
      return;
    } catch {
      /* quota or storage failure: trim and retry once */
    }
    this.index.trim(0.5);
    try {
      this.storage.save(this.index.snapshot(this.now()));
    } catch {
      /* keep the index in memory only */
    }
  }

  /** Drop cached feed and metadata answers. The local index stays. */
  clearCaches(): void {
    this.feedCache.clear();
    this.metaCache.clear();
  }

  /** Remove the local index and all caches (including persisted storage). */
  clearAll(): void {
    this.clearCaches();
    this.index.clear();
    if (this.storage) {
      try {
        this.storage.clear();
      } catch {
        /* ignore */
      }
    }
  }

  /* ------------------------------ index ------------------------------- */

  /** Exact size of the free catalog (numFound of the base query), cached for totalTtlMs. */
  async getTotal(force = false): Promise<number | null> {
    const now = this.now();
    if (
      !force &&
      this.index.totalInArchive !== null &&
      this.index.totalFetchedAt !== null &&
      now - this.index.totalFetchedAt < this.totalTtlMs
    ) {
      return this.index.totalInArchive;
    }
    try {
      const res = await this.archive.search({ q: this.baseQuery, rows: 0, page: 1 });
      this.index.setTotal(res.numFound, now);
      this.persist();
    } catch {
      /* keep the previous total if there is one */
    }
    return this.index.totalInArchive;
  }

  /**
   * Make sure the local index has a base set of items and knows the catalog size.
   * Seeds from home feeds, the three collections and all genre pages. Each seed fills the
   * same cache the visible feeds use, so a later feed call is a cache hit.
   */
  async ensureIndex(opts: EnsureIndexOptions = {}): Promise<EnsureIndexResult> {
    const now = this.now();
    const fresh =
      this.index.size > 0 &&
      this.index.totalInArchive !== null &&
      now - this.index.updatedAt < this.indexTtlMs;
    if (!opts.force && fresh) {
      return { seeded: 0, failed: 0, indexed: this.index.size, totalInArchive: this.index.totalInArchive, refreshed: false };
    }
    if (opts.force) this.feedCache.clear();
    const limit = clampInt(opts.rows, this.defaultRows, 1, 200);
    const tasks: Array<() => Promise<unknown>> = [
      () => this.getTotal(opts.force === true),
      () => this.getTrending({ limit }),
      () => this.getNewReleases({ limit }),
      () => this.getRecentlyAdded({ limit }),
      ...COLLECTIONS.map((c) => () => this.getCollectionChart(c.id, { limit })),
      ...GENRES.map((g) => () => this.getGenrePage(g.id, { limit })),
    ];
    const total = tasks.length;
    let done = 0;
    let seeded = 0;
    let failed = 0;
    opts.onProgress?.({ done, total });
    await mapLimit(tasks, this.concurrency, async (task) => {
      try {
        const result = await task();
        if (result === null) {
          failed += 1;
        } else if (result && typeof result === 'object' && 'status' in (result as { status?: unknown })) {
          const status = (result as { status: string }).status;
          if (status === 'ok') seeded += 1;
          else if (status === 'error') failed += 1;
        }
      } catch {
        failed += 1;
      }
      done += 1;
      opts.onProgress?.({ done, total });
    });
    this.persist();
    return { seeded, failed, indexed: this.index.size, totalInArchive: this.index.totalInArchive, refreshed: true };
  }

  /* ------------------------------ feeds ------------------------------- */

  private pageParams(limit: number | undefined, page: number | undefined): { rows: number; page: number } {
    return {
      rows: clampInt(limit, this.defaultRows, 1, 200),
      page: clampInt(page, 1, 1, 10000),
    };
  }

  private async runFeed(
    cacheKey: string,
    q: string,
    sort: string | undefined,
    rows: number,
    page: number,
  ): Promise<FeedResult<CatalogItem>> {
    const now = this.now();
    const cached = this.feedCache.get(cacheKey);
    if (cached && now - cached.fetchedAt < this.cacheTtlMs) {
      return this.withMeta({
        status: cached.status,
        items: cached.items,
        total: cached.total,
        totalKnown: cached.totalKnown,
        source: 'cache',
        fetchedAt: cached.fetchedAt,
        stale: false,
        filteredOut: cached.filteredOut,
        query: q,
      });
    }
    const running = this.inflight.get(cacheKey);
    if (running) return running;

    const promise = (async (): Promise<FeedResult<CatalogItem>> => {
      try {
        const res = await this.archive.search({ q, rows, page, sort });
        const items: CatalogItem[] = [];
        let filteredOut = 0;
        for (const doc of res.docs) {
          const item = toCatalogItem(doc);
          if (item) items.push(item);
          else filteredOut += 1;
        }
        const fetchedAt = this.now();
        if (items.length > 0) this.index.merge(items, fetchedAt);
        const status: 'ok' | 'empty' = items.length > 0 ? 'ok' : 'empty';
        this.feedCache.set(cacheKey, {
          fetchedAt,
          status,
          items,
          total: res.numFound,
          totalKnown: true,
          filteredOut,
          query: q,
        });
        if (items.length > 0) this.persist();
        return this.withMeta({
          status,
          items,
          total: res.numFound,
          totalKnown: true,
          source: 'live',
          fetchedAt,
          stale: false,
          filteredOut,
          query: q,
        });
      } catch (error) {
        const kind = errorKindOf(error);
        const httpStatus = error instanceof ArchiveError ? error.status : undefined;
        if (cached) {
          return this.withMeta({
            status: cached.status,
            items: cached.items,
            total: cached.total,
            totalKnown: cached.totalKnown,
            source: 'cache',
            fetchedAt: cached.fetchedAt,
            stale: true,
            filteredOut: cached.filteredOut,
            query: q,
            error: kind,
            httpStatus,
          });
        }
        return this.withMeta({
          status: 'error',
          items: [],
          total: 0,
          totalKnown: false,
          source: 'none',
          fetchedAt: now,
          stale: false,
          filteredOut: 0,
          query: q,
          error: kind,
          httpStatus,
        });
      } finally {
        this.inflight.delete(cacheKey);
      }
    })();
    this.inflight.set(cacheKey, promise);
    return promise;
  }

  /** Trending: items with the most downloads in the last 7 days (archive `week` field). */
  async getTrending(q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`trending|${rows}|${page}`, this.baseQuery, 'week desc', rows, page);
  }

  /** New releases: newest release date first, limited to the last 365 days. */
  async getNewReleases(q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    const { rows, page } = this.pageParams(q.limit, q.page);
    const now = this.now();
    return this.runFeed(`new|${isoDay(now)}|${rows}|${page}`, newReleasesQuery(now), 'date desc', rows, page);
  }

  /** Recently added: newest arrival in the archive first. */
  async getRecentlyAdded(q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`recent|${rows}|${page}`, this.baseQuery, 'publicdate desc', rows, page);
  }

  /** Genre chart: most downloaded free items tagged with the genre. */
  async getGenrePage(genreId: string, q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    if (!findGenre(genreId)) throw new RangeError(`Unknown genre: ${genreId}`);
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`genre|${genreId}|${rows}|${page}`, genreQuery(genreId), 'downloads desc', rows, page);
  }

  /** Mood playlist: most downloaded free items matching the mood tags. */
  async getMoodPage(moodId: string, q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    if (!findMood(moodId)) throw new RangeError(`Unknown mood: ${moodId}`);
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`mood|${moodId}|${rows}|${page}`, moodQuery(moodId), 'downloads desc', rows, page);
  }

  /** Collection chart: most downloaded free items in one of the three free collections. */
  async getCollectionChart(collectionId: string, q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    if (!findCollection(collectionId)) throw new RangeError(`Unknown collection: ${collectionId}`);
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`collection|${collectionId}|${rows}|${page}`, collectionQuery(collectionId), 'downloads desc', rows, page);
  }

  /**
   * Country chart: most downloaded free items whose tags name the country.
   * The archive has no reliable country field, so tags are the only basis.
   */
  async getCountryChart(countryId: string, q: FeedQuery = {}): Promise<FeedResult<CatalogItem>> {
    if (!findCountry(countryId)) throw new RangeError(`Unknown country: ${countryId}`);
    const { rows, page } = this.pageParams(q.limit, q.page);
    return this.runFeed(`country|${countryId}|${rows}|${page}`, countryQuery(countryId), 'downloads desc', rows, page);
  }

  /* ----------------------------- search ------------------------------- */

  /**
   * Search songs, artists, albums and lyrics-in-metadata.
   * Local index first. With live 'fallback' (default) the archive is asked when the local index has no hits.
   */
  async search(rawQuery: string, opts: SearchRequestOptions = {}): Promise<SearchOutcome> {
    const limit = clampInt(opts.limit, 20, 1, 100);
    const query = rawQuery.trim();
    const mode = opts.live ?? 'fallback';
    const local = searchItems(this.index.all(), query, {
      limit,
      indexed: this.index.size,
      indexTotal: this.index.totalInArchive,
    });
    let archive: FeedResult<CatalogItem> | null = null;
    let archiveTried = false;
    const localHits = local.counts.songs + local.counts.artists + local.counts.albums + local.counts.lyrics;
    const shouldAsk = query !== '' && (mode === true || (mode === 'fallback' && localHits === 0));
    if (shouldAsk) {
      const clause = buildArchiveTextQuery(query);
      if (clause) {
        archiveTried = true;
        const q = `${this.baseQuery} AND ${clause}`;
        archive = await this.runFeed(`text|${normalizeText(query)}|${limit}`, q, 'downloads desc', limit, 1);
      }
    }
    return {
      query,
      local,
      archive,
      archiveTried,
      indexed: this.index.size,
      indexTotal: this.index.totalInArchive,
    };
  }

  /**
   * Lyrics search over lyrics or lyric-like words that appear in item metadata (description text).
   * Most archive items have no lyrics in their metadata; the UI says so.
   */
  async searchLyrics(rawQuery: string, opts: SearchRequestOptions = {}): Promise<LyricsOutcome> {
    const limit = clampInt(opts.limit, 20, 1, 100);
    const query = rawQuery.trim();
    const mode = opts.live ?? 'fallback';
    const tokens = tokenize(query);
    const local = searchItems(this.index.all(), query, {
      limit,
      indexed: this.index.size,
      indexTotal: this.index.totalInArchive,
    }).lyrics;
    let archive: FeedResult<CatalogItem> | null = null;
    let archiveTried = false;
    if (tokens.length > 0 && (mode === true || (mode === 'fallback' && local.length === 0))) {
      const clause = buildLyricsQuery(query);
      if (clause) {
        archiveTried = true;
        const q = `${this.baseQuery} AND ${clause}`;
        archive = await this.runFeed(`lyrics|${tokens.join(' ')}|${limit}`, q, 'downloads desc', limit, 1);
      }
    }
    const archiveHits = archive && archive.status === 'ok' ? lyricHitsFromItems(archive.items, query, limit) : [];
    return {
      query,
      tokens,
      local,
      archiveHits,
      archive,
      archiveTried,
      indexed: this.index.size,
      indexTotal: this.index.totalInArchive,
    };
  }

  /* ------------------------- similar + radio -------------------------- */

  /** Similar songs: same artist, shared tags or same genre. Live archive + local index. */
  async getSimilar(seed: CatalogItem, opts: SimilarRequestOptions = {}): Promise<SimilarResult> {
    const limit = clampInt(opts.limit, 20, 1, 100);
    const rows = clampInt(opts.rows, 50, limit, 200);
    const localOnly = (error?: ArchiveErrorKind | 'unknown', feed?: FeedResult<CatalogItem> | null): SimilarResult => {
      const matches = computeSimilar(seed, this.index.all(), { limit });
      return {
        seed,
        matches,
        feed: feed ?? null,
        totalInArchive: null,
        source: matches.length > 0 ? 'local-index' : 'none',
        error,
        messageKey: matches.length > 0 ? undefined : error ? 'similar.noMatches' : undefined,
      };
    };

    const tags = meaningfulTags(seed)
      .filter((t) => !t.includes(seed.identifier.toLowerCase()))
      .slice(0, 6);
    const creator = sanitizePhrase(seed.creator).slice(0, 80);
    const clauses: string[] = [];
    if (creator !== '' && normalizeText(creator) !== '') clauses.push(`creator:("${creator}")`);
    if (tags.length > 0) clauses.push(subjectClause(tags));
    if (clauses.length === 0) {
      const matches = computeSimilar(seed, this.index.all(), { limit });
      return {
        seed,
        matches,
        feed: null,
        totalInArchive: null,
        source: 'local-index',
        messageKey: 'similar.noSeedData',
      };
    }

    const q = `${this.baseQuery} AND (${clauses.join(' OR ')})`;
    const feed = await this.runFeed(`similar|${seed.identifier}|${rows}`, q, 'downloads desc', rows, 1);
    if (feed.status === 'error') {
      const result = localOnly(feed.error ?? 'unknown', feed);
      result.messageKey = result.matches.length > 0 ? undefined : 'similar.noMatches';
      return result;
    }
    const matches = computeSimilar(seed, this.index.all(), { limit });
    return {
      seed,
      matches,
      feed,
      totalInArchive: feed.totalKnown ? feed.total : null,
      source: feed.source === 'cache' ? 'cache' : 'live',
      messageKey: matches.length > 0 ? undefined : 'similar.noMatches',
    };
  }

  /** Build an artist-radio queue from a seed track. */
  async buildArtistRadio(seed: CatalogItem, opts: { size?: number; similar?: SimilarResult } = {}): Promise<RadioResult> {
    const size = clampInt(opts.size, 20, 1, 60);
    const similar = opts.similar ?? (await this.getSimilar(seed, { limit: Math.max(30, size * 2) }));
    const queue = buildRadioQueue(seed, this.index.all(), { size });
    return { seed, entries: queue.entries, insufficient: queue.insufficient, similar, status: 'ok' };
  }

  /* --------------------------- mixes + prompt ------------------------- */

  /**
   * Rule-based mix (workout, study, sleep). Live archive first; on failure the same rules
   * are applied to the local index and the result is marked as a local fallback.
   */
  async getMix(mixId: string, opts: { limit?: number } = {}): Promise<MixResult> {
    const definition = findMix(mixId);
    if (!definition) throw new RangeError(`Unknown mix: ${mixId}`);
    const rows = clampInt(opts.limit, this.defaultRows, 1, 100);
    const q = mixQuery(mixId);
    let feed = await this.runFeed(`mix|${mixId}|${rows}`, q, 'downloads desc', rows, 1);
    if (feed.status === 'error') {
      const local = localMixItems(this.index.all(), definition.id, rows);
      if (local.items.length > 0) {
        const error = feed.error;
        const httpStatus = feed.httpStatus;
        feed = this.withMeta({
          status: 'ok',
          items: local.items,
          total: local.items.length,
          totalKnown: false,
          source: 'local-index',
          fetchedAt: this.now(),
          stale: false,
          filteredOut: 0,
          query: q,
          error,
          httpStatus,
        });
        return { mixId: definition.id, definition, feed, localFallback: true };
      }
    }
    return { mixId: definition.id, definition, feed, localFallback: false };
  }

  /**
   * Build a playlist from a text prompt with the keyword rule engine (no AI).
   * Returns status 'no-rules' when no word in the prompt maps to a known rule.
   */
  async playlistFromPrompt(text: string, opts: { limit?: number } = {}): Promise<PromptPlaylistResult> {
    const parsed = parsePrompt(text);
    // A count in the prompt ("15 songs") sets the page size unless the caller overrides it.
    const rows = clampInt(opts.limit ?? parsed.limit ?? undefined, this.defaultRows, 1, 50);
    const q = buildPromptQuery(parsed);
    if (!q) {
      return {
        prompt: text,
        parsed,
        status: 'no-rules',
        items: [],
        feed: null,
        source: 'none',
        total: 0,
        totalKnown: false,
        localFallback: false,
      };
    }
    let feed = await this.runFeed(`prompt|${hashString(q)}|${rows}`, q, 'downloads desc', rows, 1);
    if (feed.status === 'error') {
      const local = localPromptItems(this.index.all(), parsed, rows);
      if (local.length > 0) {
        const error = feed.error;
        const httpStatus = feed.httpStatus;
        feed = this.withMeta({
          status: 'ok',
          items: local,
          total: local.length,
          totalKnown: false,
          source: 'local-index',
          fetchedAt: this.now(),
          stale: false,
          filteredOut: 0,
          query: q,
          error,
          httpStatus,
        });
        return {
          prompt: text,
          parsed,
          status: 'ok',
          items: local,
          feed,
          source: 'local-index',
          total: local.length,
          totalKnown: false,
          localFallback: true,
          error,
        };
      }
      return {
        prompt: text,
        parsed,
        status: 'error',
        items: [],
        feed,
        source: 'none',
        total: 0,
        totalKnown: false,
        localFallback: false,
        error: feed.error,
      };
    }
    return {
      prompt: text,
      parsed,
      status: feed.status === 'ok' ? 'ok' : 'empty',
      items: feed.items,
      feed,
      source: feed.source,
      total: feed.total,
      totalKnown: feed.totalKnown,
      localFallback: false,
      error: feed.error,
    };
  }

  /* ---------------------------- track files --------------------------- */

  /**
   * Resolve the MP3 files of an archive item from https://archive.org/metadata/<id>.
   * The licence in metadata must be an allowed CC or public-domain licence; otherwise
   * the item cannot be played. Results are cached and tracks are attached to the local index.
   */
  async resolveTracks(target: CatalogItem | string, opts: { force?: boolean } = {}): Promise<TrackResolution> {
    const identifier = typeof target === 'string' ? target : target.identifier;
    const fallbackItem = typeof target === 'string' ? null : target;
    if (!isValidIdentifier(identifier)) {
      return { identifier: String(identifier), status: 'empty', tracks: [], item: null, reason: 'invalid' };
    }
    const now = this.now();
    const cached = this.metaCache.get(identifier);
    if (!opts.force && cached && now - cached.fetchedAt < this.cacheTtlMs) {
      return { identifier, status: 'ok', tracks: cached.tracks, item: cached.item };
    }
    try {
      const meta = await this.archive.metadata(identifier);
      if (!meta || !meta.metadata) {
        return { identifier, status: 'empty', tracks: [], item: fallbackItem, reason: 'not-found' };
      }
      const item = toCatalogItem(meta.metadata);
      if (!item) {
        return { identifier, status: 'empty', tracks: [], item: null, reason: 'license' };
      }
      this.index.merge([item], now);
      const tracks = extractTracks(identifier, meta.files ?? [], item, this.downloadBaseUrl);
      if (tracks.length === 0) {
        this.persist();
        return { identifier, status: 'empty', tracks: [], item, reason: 'no-mp3' };
      }
      this.index.attachTracks(identifier, tracks.map(toIndexedTrack), now);
      const merged = this.index.get(identifier) ?? item;
      this.metaCache.set(identifier, { fetchedAt: now, item: merged, tracks });
      this.persist();
      return { identifier, status: 'ok', tracks, item: merged };
    } catch (error) {
      const kind = errorKindOf(error);
      if (cached) {
        return { identifier, status: 'ok', tracks: cached.tracks, item: cached.item, stale: true };
      }
      return { identifier, status: 'error', tracks: [], item: fallbackItem, reason: kind };
    }
  }
}

/** Convenience: playable URL for an indexed track (used by tests and simple integrations). */
export function indexedTrackToPlayable(item: CatalogItem, trackIndex: number, baseUrl?: string): Track | null {
  const indexed = item.tracks?.[trackIndex];
  if (!indexed) return null;
  return trackFromIndexed(item, indexed, baseUrl);
}

export type { ArchiveClientOptions };
