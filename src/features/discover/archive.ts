/**
 * Minimal Internet Archive client: advancedsearch + metadata + download URLs.
 * Keyless, CORS-open endpoints. No runtime dependencies.
 */
import type { ArchiveErrorKind } from './types.ts';

export const ARCHIVE_BASE = 'https://archive.org';

/**
 * The free-catalog filter measured on 2026-12-24: 732,743 items at that time.
 * Only audio with a creativecommons.org licence URL inside the three free collections.
 */
export const CATALOG_BASE_QUERY =
  'mediatype:audio AND licenseurl:(*creativecommons.org*) AND collection:(netlabels OR audio_music OR opensource_audio)';

/** Fields requested for every catalog search. Deliberately excludes `collection` (bloated with fav-* lists). */
export const SEARCH_FIELDS = [
  'identifier',
  'title',
  'creator',
  'licenseurl',
  'downloads',
  'week',
  'month',
  'subject',
  'description',
  'date',
  'publicdate',
  'addeddate',
  'language',
] as const;

export const SORT_FIELDS = ['downloads', 'week', 'month', 'publicdate', 'addeddate', 'date', 'title', 'identifier', 'creator'] as const;

export type FetchLike = (
  url: string,
  init?: { signal?: AbortSignal },
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface ArchiveSearchOptions {
  q: string;
  rows?: number;
  /** 1-based page number. */
  page?: number;
  /** e.g. "downloads desc". Field is whitelisted and direction must be asc/desc. */
  sort?: string;
  fields?: readonly string[];
}

export type RawArchiveDoc = Record<string, unknown>;

export interface ArchiveSearchResponse {
  numFound: number;
  start: number;
  page: number;
  rows: number;
  docs: RawArchiveDoc[];
}

export interface ArchiveFile {
  name?: string;
  format?: string;
  title?: string;
  artist?: string;
  album?: string;
  track?: string;
  length?: string;
  size?: string | number;
  source?: string;
  original?: string;
  [key: string]: unknown;
}

export interface ArchiveMetadataResponse {
  metadata?: Record<string, unknown>;
  files?: ArchiveFile[];
  [key: string]: unknown;
}

export class ArchiveError extends Error {
  kind: ArchiveErrorKind;
  status?: number;

  constructor(kind: ArchiveErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ArchiveError';
    this.kind = kind;
    if (status !== undefined) this.status = status;
  }
}

const IDENTIFIER_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
const MAX_ROWS = 200;

export function isValidIdentifier(identifier: unknown): identifier is string {
  return typeof identifier === 'string' && IDENTIFIER_RE.test(identifier);
}

/** Validate and normalise an archive sort expression. Throws RangeError on bad input. */
export function normalizeSort(sort: string): string {
  const match = /^([a-z_]+)\s+(asc|desc)$/i.exec(sort.trim());
  if (!match) throw new RangeError(`Invalid sort: ${sort}`);
  const field = match[1].toLowerCase();
  if (!(SORT_FIELDS as readonly string[]).includes(field)) throw new RangeError(`Sort field not allowed: ${field}`);
  return `${field} ${match[2].toLowerCase()}`;
}

export function clampRows(rows: number | undefined): number {
  if (rows === undefined || !Number.isFinite(rows)) return 25;
  return Math.max(0, Math.min(MAX_ROWS, Math.floor(rows)));
}

/** Build an advancedsearch.php URL. */
export function buildSearchUrl(opts: ArchiveSearchOptions, baseUrl: string = ARCHIVE_BASE): string {
  const params = new URLSearchParams();
  params.set('q', opts.q);
  for (const field of opts.fields ?? SEARCH_FIELDS) params.append('fl[]', field);
  params.set('rows', String(clampRows(opts.rows)));
  params.set('page', String(Math.max(1, Math.floor(opts.page ?? 1))));
  if (opts.sort) params.set('sort[]', normalizeSort(opts.sort));
  params.set('output', 'json');
  return `${baseUrl}/advancedsearch.php?${params.toString()}`;
}

/** Build a metadata URL. Caller must pass a valid identifier. */
export function buildMetadataUrl(identifier: string, baseUrl: string = ARCHIVE_BASE): string {
  return `${baseUrl}/metadata/${encodeURIComponent(identifier)}`;
}

/**
 * Build the play/stream URL for a file inside an archive item.
 * archive.org answers 302 then 206 (audio/mpeg, Accept-Ranges: bytes, CORS *).
 */
export function downloadUrl(identifier: string, fileName: string, baseUrl: string = ARCHIVE_BASE): string {
  const encodedFile = fileName
    .split('/')
    .filter((part, index, all) => part !== '' || index === all.length - 1)
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `${baseUrl}/download/${encodeURIComponent(identifier)}/${encodedFile}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export interface ArchiveClientOptions {
  fetch?: FetchLike;
  baseUrl?: string;
  timeoutMs?: number;
  /** Extra attempts for network errors, 429 and 5xx. Default 1. */
  retries?: number;
  retryDelayMs?: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class ArchiveClient {
  private readonly fetchImpl: FetchLike;
  readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;

  constructor(options: ArchiveClientOptions = {}) {
    const scope = globalThis as { fetch?: FetchLike };
    const raw = options.fetch ?? scope.fetch;
    if (typeof raw !== 'function') throw new Error('No fetch implementation available');
    // Bind the browser fetch to its global: a detached window.fetch throws "Illegal invocation".
    this.fetchImpl = options.fetch ?? raw.bind(scope);
    this.baseUrl = (options.baseUrl ?? ARCHIVE_BASE).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? 12000;
    this.retries = Math.max(0, options.retries ?? 1);
    this.retryDelayMs = Math.max(0, options.retryDelayMs ?? 400);
  }

  buildSearchUrl(opts: ArchiveSearchOptions): string {
    return buildSearchUrl(opts, this.baseUrl);
  }

  private async requestJson(url: string): Promise<unknown> {
    let lastError: ArchiveError | null = null;
    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timedOut = false;
      const timer =
        controller && this.timeoutMs > 0
          ? setTimeout(() => {
              timedOut = true;
              controller.abort();
            }, this.timeoutMs)
          : null;
      try {
        let response: { ok: boolean; status: number; json(): Promise<unknown> };
        try {
          response = await this.fetchImpl(url, controller ? { signal: controller.signal } : undefined);
        } catch {
          lastError = new ArchiveError(timedOut ? 'aborted' : 'network', timedOut ? 'Request timed out' : 'Network request failed');
          if (timedOut || attempt >= this.retries) throw lastError;
          await sleep(this.retryDelayMs * (attempt + 1));
          continue;
        }
        if (!response.ok) {
          const retryable = response.status === 429 || response.status >= 500;
          lastError = new ArchiveError('http', `Archive answered HTTP ${response.status}`, response.status);
          if (retryable && attempt < this.retries) {
            await sleep(this.retryDelayMs * (attempt + 1));
            continue;
          }
          throw lastError;
        }
        try {
          return await response.json();
        } catch {
          throw new ArchiveError('parse', 'Archive answer was not valid JSON');
        }
      } catch (error) {
        if (error instanceof ArchiveError) throw error;
        throw new ArchiveError('network', 'Network request failed');
      } finally {
        if (timer !== null) clearTimeout(timer);
      }
    }
    throw lastError ?? new ArchiveError('network', 'Network request failed');
  }

  /** Run an advancedsearch query. Throws ArchiveError on failure. */
  async search(opts: ArchiveSearchOptions): Promise<ArchiveSearchResponse> {
    const rows = clampRows(opts.rows);
    const page = Math.max(1, Math.floor(opts.page ?? 1));
    const json = await this.requestJson(this.buildSearchUrl({ ...opts, rows, page }));
    if (!isRecord(json)) throw new ArchiveError('parse', 'Archive answer has an unexpected shape');
    const response = json.response;
    if (!isRecord(response) || typeof response.numFound !== 'number' || !Array.isArray(response.docs)) {
      throw new ArchiveError('parse', 'Archive answer has no response.docs');
    }
    const docs = response.docs.filter((doc): doc is RawArchiveDoc => isRecord(doc));
    return {
      numFound: response.numFound,
      start: typeof response.start === 'number' ? response.start : (page - 1) * rows,
      page,
      rows,
      docs,
    };
  }

  /**
   * Fetch item metadata. Returns null when the archive has no such item (empty answer or 404).
   * Throws ArchiveError on network, HTTP or parse failures.
   */
  async metadata(identifier: string): Promise<ArchiveMetadataResponse | null> {
    if (!isValidIdentifier(identifier)) return null;
    let json: unknown;
    try {
      json = await this.requestJson(buildMetadataUrl(identifier, this.baseUrl));
    } catch (error) {
      if (error instanceof ArchiveError && error.kind === 'http' && error.status === 404) return null;
      throw error;
    }
    if (!isRecord(json)) throw new ArchiveError('parse', 'Metadata answer has an unexpected shape');
    const meta = json.metadata;
    if (!isRecord(meta) || Object.keys(meta).length === 0) return null;
    const files = Array.isArray(json.files) ? (json.files.filter(isRecord) as ArchiveFile[]) : [];
    return { ...json, metadata: meta, files };
  }
}

/** Convert any thrown value into an ArchiveErrorKind. */
export function errorKindOf(error: unknown): ArchiveErrorKind | 'unknown' {
  if (error instanceof ArchiveError) return error.kind;
  return 'unknown';
}
