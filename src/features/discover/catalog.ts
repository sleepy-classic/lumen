/**
 * Catalog model: archive docs -> CatalogItem, MP3 track extraction,
 * bounded local index with persistence adapters.
 */
import { ARCHIVE_BASE, downloadUrl, isValidIdentifier } from './archive.ts';
import type { ArchiveFile } from './archive.ts';
import { parseLicenseUrl } from './license.ts';
import { cleanWhitespace, parseLengthToSeconds, truncate } from './text.ts';
import type { CatalogItem, IndexedTrack, LicenseInfo, Track } from './types.ts';

export const INDEX_VERSION = 2;
export const DEFAULT_MAX_INDEX_ITEMS = 1200;
const MAX_TRACKS_PER_ITEM = 150;
const MAX_DESCRIPTION_CHARS = 1800;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/** Turn a string, number or array into a trimmed string list. */
export function toStringList(value: unknown, splitSemicolon = false): string[] {
  if (value === null || value === undefined) return [];
  const raw: unknown[] = Array.isArray(value) ? value : [value];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string' && typeof entry !== 'number') continue;
    const text = String(entry);
    const pieces = splitSemicolon ? text.split(';') : [text];
    for (const piece of pieces) {
      const trimmed = piece.trim();
      if (trimmed !== '') out.push(trimmed);
    }
  }
  return out;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-fA-F]+|[a-zA-Z]+);/g, (whole, body: string) => {
    if (body.startsWith('#x') || body.startsWith('#X')) {
      const code = Number.parseInt(body.slice(2), 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    if (body.startsWith('#')) {
      const code = Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });
}

/** Strip HTML, decode common entities, collapse whitespace and truncate. */
export function cleanText(value: unknown, maxLength: number): string {
  if (value === null || value === undefined) return '';
  const parts = toStringList(value, false);
  if (parts.length === 0) return '';
  let text = parts.join(' ');
  text = text.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, ' ');
  text = decodeEntities(text);
  text = cleanWhitespace(text);
  return truncate(text, maxLength);
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})/;

function validYmd(date: string): string | null {
  const match = DATE_RE.exec(date);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1000 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

/** Parse "2014-11-19", "2014-11-19T00:00:00Z" and similar into YYYY-MM-DD. */
export function parseDateOnly(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  return validYmd(text);
}

/** Parse archive timestamps ("2011-12-16 01:37:43", ISO strings) into ISO 8601 UTC. */
export function parseTimestamp(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text === '') return null;
  const ymd = validYmd(text);
  if (!ymd) return null;
  const time = /^\d{4}-\d{2}-\d{2}[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(text);
  if (!time) return `${ymd}T00:00:00Z`;
  const hh = Number(time[1]);
  const mm = Number(time[2]);
  const ss = time[3] ? Number(time[3]) : 0;
  if (hh > 23 || mm > 59 || ss > 60) return `${ymd}T00:00:00Z`;
  const pad = (n: number): string => String(n).padStart(2, '0');
  return `${ymd}T${pad(hh)}:${pad(mm)}:${pad(ss)}Z`;
}

function collectionsFrom(value: unknown): string[] {
  const list = toStringList(value, false);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const entry of list) {
    const lower = entry.toLowerCase();
    if (lower.startsWith('fav-')) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    out.push(entry);
    if (out.length >= 12) break;
  }
  return out;
}

/**
 * Convert one archive doc (advancedsearch result or metadata object) into a CatalogItem.
 * Returns null when the item has no identifier, no title, or no allowed licence.
 */
export function toCatalogItem(doc: Record<string, unknown>): CatalogItem | null {
  const identifier = typeof doc.identifier === 'string' ? doc.identifier.trim() : '';
  if (!isValidIdentifier(identifier)) return null;

  const title = cleanText(doc.title, 300);
  if (title === '') return null;

  const license = parseLicenseUrl(doc.licenseurl ?? doc.license ?? doc.rights);
  if (!license) return null;

  const creators: string[] = [];
  const seenCreators = new Set<string>();
  for (const raw of toStringList(doc.creator, false)) {
    const name = cleanText(raw, 200);
    const key = name.toLowerCase();
    if (name === '' || seenCreators.has(key)) continue;
    seenCreators.add(key);
    creators.push(name);
    if (creators.length >= 8) break;
  }

  const subjects: string[] = [];
  const seenSubjects = new Set<string>();
  for (const raw of toStringList(doc.subject, true)) {
    const subject = cleanText(raw, 120).replace(/[;]+$/g, '').trim();
    const key = subject.toLowerCase();
    if (subject === '' || seenSubjects.has(key)) continue;
    seenSubjects.add(key);
    subjects.push(subject);
    if (subjects.length >= 24) break;
  }

  const downloadsRaw = toNumber(doc.downloads);
  const weekRaw = toNumber(doc.week);
  const monthRaw = toNumber(doc.month);
  const languages = toStringList(doc.language, false).map((l) => cleanText(l, 40)).filter((l) => l !== '');

  const item: CatalogItem = {
    identifier,
    title,
    creator: creators[0] ?? '',
    creators,
    license,
    downloads: downloadsRaw !== null && downloadsRaw > 0 ? Math.floor(downloadsRaw) : 0,
    weekDownloads: weekRaw !== null && weekRaw >= 0 ? Math.floor(weekRaw) : null,
    monthDownloads: monthRaw !== null && monthRaw >= 0 ? Math.floor(monthRaw) : null,
    subjects,
    description: cleanText(doc.description, MAX_DESCRIPTION_CHARS),
    date: parseDateOnly(doc.date),
    addedDate: parseTimestamp(doc.publicdate ?? doc.addeddate),
    language: languages[0] ?? null,
    collections: collectionsFrom(doc.collection),
  };
  return item;
}

/** Build a playable Track from an indexed track and its parent item. */
export function trackFromIndexed(item: CatalogItem, indexed: IndexedTrack, baseUrl: string = ARCHIVE_BASE): Track {
  return {
    id: `${item.identifier}/${indexed.fileName}`,
    identifier: item.identifier,
    fileName: indexed.fileName,
    title: indexed.title || item.title,
    artist: indexed.artist || item.creator,
    album: item.title,
    license: item.license,
    url: downloadUrl(item.identifier, indexed.fileName, baseUrl),
    durationSec: indexed.durationSec,
    sizeBytes: indexed.sizeBytes,
    trackNumber: indexed.trackNumber,
  };
}

/** Strip the indexed-only fields from a Track. */
export function toIndexedTrack(track: Track): IndexedTrack {
  return {
    fileName: track.fileName,
    title: track.title,
    artist: track.artist,
    durationSec: track.durationSec,
    sizeBytes: track.sizeBytes,
    trackNumber: track.trackNumber,
  };
}

function mp3DedupeKey(fileName: string): string {
  const base = fileName.split('/').pop() ?? fileName;
  return base
    .toLowerCase()
    .replace(/\.mp3$/, '')
    .replace(/_(64|96|128|192)kb(ps)?$/, '');
}

function baseTitleFromFile(fileName: string): string {
  const base = fileName.split('/').pop() ?? fileName;
  return base
    .replace(/\.mp3$/i, '')
    .replace(/_(64|96|128|192)kb(ps)?$/i, '')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract playable MP3 tracks from an archive metadata `files` list.
 * Only files whose name ends in .mp3 are used. Original files win over derivatives,
 * and low-bitrate duplicate derivatives (_64kb etc.) are dropped.
 */
export function extractTracks(
  identifier: string,
  files: readonly ArchiveFile[],
  item: { title: string; creator: string; license: LicenseInfo },
  baseUrl: string = ARCHIVE_BASE,
): Track[] {
  const chosen = new Map<string, { file: ArchiveFile; name: string; size: number | null; rank: number }>();
  const order: string[] = [];

  for (const file of files) {
    const name = typeof file?.name === 'string' ? file.name.trim() : '';
    if (name === '' || name.length > 400) continue;
    if (name.startsWith('.') || name.includes('__MACOSX') || name.includes('/.')) continue;
    if (!name.toLowerCase().endsWith('.mp3')) continue;
    const sizeRaw = toNumber(file.size);
    const size = sizeRaw !== null && sizeRaw > 0 ? Math.floor(sizeRaw) : null;
    if (sizeRaw !== null && sizeRaw <= 0) continue;
    const key = mp3DedupeKey(name);
    const rank = (file.source === 'original' ? 2 : 1) * 1e12 + (size ?? 0);
    const existing = chosen.get(key);
    if (!existing) {
      chosen.set(key, { file, name, size, rank });
      order.push(key);
    } else if (rank > existing.rank) {
      chosen.set(key, { file, name, size, rank });
    }
  }

  const tracks: Track[] = [];
  for (const key of order) {
    if (tracks.length >= MAX_TRACKS_PER_ITEM) break;
    const entry = chosen.get(key);
    if (!entry) continue;
    const { file, name, size } = entry;
    const fileTitle = cleanText(file.title, 200);
    const title = fileTitle || truncate(baseTitleFromFile(name), 200) || item.title;
    const artist = cleanText(file.artist, 200) || item.creator;
    const album = cleanText(file.album, 200) || item.title;
    const trackNumberRaw = file.track;
    const trackNumber =
      typeof trackNumberRaw === 'string' || typeof trackNumberRaw === 'number'
        ? String(trackNumberRaw).trim().slice(0, 12) || null
        : null;
    tracks.push({
      id: `${identifier}/${name}`,
      identifier,
      fileName: name,
      title,
      artist,
      album,
      license: item.license,
      url: downloadUrl(identifier, name, baseUrl),
      durationSec: parseLengthToSeconds(file.length),
      sizeBytes: size,
      trackNumber,
    });
  }
  return tracks;
}

/* ------------------------------------------------------------------ */
/* Local index                                                         */
/* ------------------------------------------------------------------ */

export interface PersistedIndex {
  version: number;
  savedAt: number;
  updatedAt: number;
  totalInArchive: number | null;
  totalFetchedAt: number | null;
  items: CatalogItem[];
}

function reviveItem(raw: unknown): CatalogItem | null {
  if (!isRecord(raw)) return null;
  const licenseUrl = isRecord(raw.license) ? raw.license.url : null;
  const license = parseLicenseUrl(licenseUrl);
  if (!license) return null;
  const base = toCatalogItem({
    identifier: raw.identifier,
    title: raw.title,
    creator: raw.creators,
    licenseurl: license.url,
    downloads: raw.downloads,
    week: raw.weekDownloads ?? undefined,
    month: raw.monthDownloads ?? undefined,
    subject: raw.subjects,
    description: raw.description,
    date: raw.date ?? undefined,
    publicdate: raw.addedDate ?? undefined,
    language: raw.language ?? undefined,
    collection: raw.collections,
  });
  if (!base) return null;
  if (Array.isArray(raw.tracks)) {
    const tracks: IndexedTrack[] = [];
    for (const t of raw.tracks) {
      if (!isRecord(t) || typeof t.fileName !== 'string' || t.fileName.trim() === '') continue;
      tracks.push({
        fileName: t.fileName,
        title: typeof t.title === 'string' ? t.title : '',
        artist: typeof t.artist === 'string' ? t.artist : '',
        durationSec: typeof t.durationSec === 'number' && Number.isFinite(t.durationSec) ? t.durationSec : null,
        sizeBytes: typeof t.sizeBytes === 'number' && Number.isFinite(t.sizeBytes) ? t.sizeBytes : null,
        trackNumber: typeof t.trackNumber === 'string' ? t.trackNumber : null,
      });
      if (tracks.length >= 200) break;
    }
    if (tracks.length > 0) base.tracks = tracks;
  }
  return base;
}

/**
 * Bounded in-memory index of catalog items. Items are merged from every archive
 * response that the service fetches, so the index grows with use.
 */
export class CatalogIndex {
  private readonly map = new Map<string, CatalogItem>();
  readonly maxItems: number;
  totalInArchive: number | null = null;
  totalFetchedAt: number | null = null;
  updatedAt = 0;

  constructor(maxItems: number = DEFAULT_MAX_INDEX_ITEMS) {
    this.maxItems = Math.max(10, Math.floor(maxItems));
  }

  get size(): number {
    return this.map.size;
  }

  get(identifier: string): CatalogItem | undefined {
    return this.map.get(identifier);
  }

  all(): CatalogItem[] {
    return Array.from(this.map.values());
  }

  /** Add or update items. Returns the number of items that were not in the index before. */
  merge(items: readonly CatalogItem[], now: number = Date.now()): number {
    let added = 0;
    for (const item of items) {
      if (!item || !isValidIdentifier(item.identifier)) continue;
      const existing = this.map.get(item.identifier);
      if (existing) {
        const merged: CatalogItem = {
          ...existing,
          ...item,
          description: item.description.length >= existing.description.length ? item.description : existing.description,
          subjects: item.subjects.length >= existing.subjects.length ? item.subjects : existing.subjects,
          tracks: item.tracks && item.tracks.length > 0 ? item.tracks : existing.tracks,
        };
        this.map.set(item.identifier, merged);
      } else {
        this.map.set(item.identifier, item);
        added += 1;
      }
    }
    if (items.length > 0) {
      this.updatedAt = Math.max(this.updatedAt, now);
      this.evict();
    }
    return added;
  }

  /** Store resolved tracks for an indexed item. Returns false when the item is not indexed. */
  attachTracks(identifier: string, tracks: readonly IndexedTrack[], now: number = Date.now()): boolean {
    const item = this.map.get(identifier);
    if (!item) return false;
    this.map.set(identifier, { ...item, tracks: tracks.slice(0, 200) });
    this.updatedAt = Math.max(this.updatedAt, now);
    return true;
  }

  /** Set the known size of the free catalog (numFound of the base query). */
  setTotal(total: number | null, fetchedAt: number): void {
    if (total !== null && Number.isFinite(total) && total >= 0) {
      this.totalInArchive = Math.floor(total);
      this.totalFetchedAt = fetchedAt;
    }
  }

  stats(): { indexed: number; totalInArchive: number | null; updatedAt: number } {
    return { indexed: this.map.size, totalInArchive: this.totalInArchive, updatedAt: this.updatedAt };
  }

  snapshot(savedAt: number = Date.now()): PersistedIndex {
    return {
      version: INDEX_VERSION,
      savedAt,
      updatedAt: this.updatedAt,
      totalInArchive: this.totalInArchive,
      totalFetchedAt: this.totalFetchedAt,
      items: this.all(),
    };
  }

  /** Replace the index with a persisted snapshot. Returns false for a wrong version or bad data. */
  loadSnapshot(raw: unknown): boolean {
    if (!isRecord(raw)) return false;
    if (raw.version !== INDEX_VERSION) return false;
    if (!Array.isArray(raw.items)) return false;
    this.map.clear();
    for (const entry of raw.items) {
      const item = reviveItem(entry);
      if (item) this.map.set(item.identifier, item);
      if (this.map.size >= this.maxItems) break;
    }
    this.updatedAt = typeof raw.updatedAt === 'number' && Number.isFinite(raw.updatedAt) ? raw.updatedAt : 0;
    this.totalInArchive =
      typeof raw.totalInArchive === 'number' && Number.isFinite(raw.totalInArchive) && raw.totalInArchive >= 0
        ? Math.floor(raw.totalInArchive)
        : null;
    this.totalFetchedAt =
      typeof raw.totalFetchedAt === 'number' && Number.isFinite(raw.totalFetchedAt) ? raw.totalFetchedAt : null;
    return true;
  }

  clear(): void {
    this.map.clear();
    this.totalInArchive = null;
    this.totalFetchedAt = null;
    this.updatedAt = 0;
  }

  /** Keep the best `ratio` share of items (items with tracks and high downloads survive first). */
  trim(ratio: number): void {
    const keep = Math.max(0, Math.floor(this.map.size * Math.max(0, Math.min(1, ratio))));
    this.evictTo(keep);
  }

  private evict(): void {
    this.evictTo(this.maxItems);
  }

  private evictTo(limit: number): void {
    if (this.map.size <= limit) return;
    const ranked = Array.from(this.map.values()).sort((a, b) => {
      const keepDelta = keepScore(b) - keepScore(a);
      if (keepDelta !== 0) return keepDelta;
      const idDelta = a.identifier.localeCompare(b.identifier);
      return idDelta;
    });
    // ranked[0] is kept most; remove the tail.
    this.map.clear();
    for (let i = 0; i < limit && i < ranked.length; i += 1) {
      this.map.set(ranked[i].identifier, ranked[i]);
    }
  }
}

function keepScore(item: CatalogItem): number {
  const hasTracks = item.tracks && item.tracks.length > 0 ? 1000 : 0;
  return hasTracks + Math.log10((item.downloads ?? 0) + 1) + (item.weekDownloads ? 0.2 : 0);
}

/* ------------------------------------------------------------------ */
/* Storage adapters                                                    */
/* ------------------------------------------------------------------ */

export const INDEX_STORAGE_KEY = 'lumen.discover.index.v2';

export interface IndexStorage {
  load(): unknown;
  /** Throw on quota errors; the service catches them and trims the index. */
  save(snapshot: PersistedIndex): void;
  clear(): void;
}

/** In-memory storage (tests, private mode fallback). Stores a JSON copy like a real store. */
export function createMemoryStorage(): IndexStorage {
  let current: string | null = null;
  return {
    load(): unknown {
      if (current === null) return null;
      try {
        return JSON.parse(current);
      } catch {
        return null;
      }
    },
    save(snapshot: PersistedIndex): void {
      current = JSON.stringify(snapshot);
    },
    clear(): void {
      current = null;
    },
  };
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** localStorage / sessionStorage adapter. */
export function createWebStorageAdapter(storage: StorageLike, key: string = INDEX_STORAGE_KEY): IndexStorage {
  return {
    load(): unknown {
      try {
        const raw = storage.getItem(key);
        return raw === null ? null : JSON.parse(raw);
      } catch {
        return null;
      }
    },
    save(snapshot: PersistedIndex): void {
      storage.setItem(key, JSON.stringify(snapshot));
    },
    clear(): void {
      try {
        storage.removeItem(key);
      } catch {
        /* ignore */
      }
    },
  };
}
