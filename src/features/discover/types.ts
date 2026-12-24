/**
 * Shared types for the Lumen "search and discovery" feature.
 * No runtime dependencies. Erasable TypeScript only (runs under Node type stripping).
 */

export type Language = 'en' | 'de';

export type LicenseKind =
  | 'cc0'
  | 'pd-mark'
  | 'pd'
  | 'cc-by'
  | 'cc-by-sa'
  | 'cc-by-nd'
  | 'cc-by-nc'
  | 'cc-by-nc-sa'
  | 'cc-by-nc-nd'
  | 'cc-other';

/** Normalised licence. Only Creative Commons and public-domain licences are produced. */
export interface LicenseInfo {
  /** Stable id, e.g. "cc-by-nc-sa-3.0" or "cc-by-nc-nd-3.0-pl". */
  id: string;
  kind: LicenseKind;
  /** Display name, e.g. "CC BY-NC-SA 3.0" or "Public Domain Mark 1.0". */
  name: string;
  /** Canonical https deed / licence link. */
  url: string;
  isPublicDomain: boolean;
  allowsCommercial: boolean;
  allowsDerivatives: boolean;
  requiresAttribution: boolean;
}

/** A playable MP3 inside an archive item (stored in the local index). */
export interface IndexedTrack {
  fileName: string;
  title: string;
  artist: string;
  durationSec: number | null;
  sizeBytes: number | null;
  trackNumber: string | null;
}

/**
 * One Internet Archive audio item ("release").
 * Items are the unit returned by archive.org advancedsearch.
 */
export interface CatalogItem {
  identifier: string;
  title: string;
  /** Primary creator / artist. Empty string when the archive item has none. */
  creator: string;
  creators: string[];
  license: LicenseInfo;
  downloads: number;
  weekDownloads: number | null;
  monthDownloads: number | null;
  subjects: string[];
  /** Notes / description text. Also the only place lyrics can appear in archive metadata. */
  description: string;
  /** Release date as YYYY-MM-DD, when the archive has a valid one. */
  date: string | null;
  /** Date the item arrived in the archive (ISO 8601), when known. */
  addedDate: string | null;
  language: string | null;
  /** Archive collections without the noisy "fav-*" lists. */
  collections: string[];
  /** Present once metadata for this item has been resolved. */
  tracks?: IndexedTrack[];
}

/** A concrete playable MP3 file. */
export interface Track {
  id: string;
  identifier: string;
  fileName: string;
  title: string;
  /** Track artist or item creator. Empty string when unknown; the UI shows a localised fallback. */
  artist: string;
  album: string;
  license: LicenseInfo;
  url: string;
  durationSec: number | null;
  sizeBytes: number | null;
  trackNumber: string | null;
}

export type ArchiveErrorKind = 'network' | 'http' | 'parse' | 'aborted';

export type FeedStatus = 'ok' | 'empty' | 'error';
export type FeedSource = 'live' | 'cache' | 'local-index' | 'none';

/**
 * Result of any catalog feed or archive request.
 * `total` is the exact archive count (numFound) for the query when `totalKnown` is true.
 * `indexed` / `indexTotal` describe how much of the free catalog the local index covers.
 */
export interface FeedResult<T> {
  status: FeedStatus;
  items: T[];
  total: number;
  totalKnown: boolean;
  indexed: number;
  indexTotal: number | null;
  source: FeedSource;
  fetchedAt: number;
  stale: boolean;
  /** Docs the archive returned that were dropped (disallowed licence, bad data). */
  filteredOut: number;
  error?: ArchiveErrorKind | 'unknown';
  httpStatus?: number;
  query: string;
}

export type MatchField = 'title' | 'artist' | 'album' | 'track' | 'tag' | 'lyrics';

export interface SongHit {
  item: CatalogItem;
  /** Set when a specific indexed track title or track artist matched. */
  track?: Track;
  score: number;
  matchedIn: MatchField[];
}

export interface AlbumHit {
  item: CatalogItem;
  score: number;
  matchedIn: MatchField[];
}

export interface ArtistHit {
  name: string;
  score: number;
  /** Number of indexed items by this artist. */
  itemCount: number;
  topItem: CatalogItem;
}

export interface LyricHit {
  item: CatalogItem;
  score: number;
  snippet: string;
  matchedTerms: string[];
}

export interface SearchCounts {
  songs: number;
  artists: number;
  albums: number;
  lyrics: number;
}

export interface SearchResult {
  query: string;
  tokens: string[];
  songs: SongHit[];
  albums: AlbumHit[];
  artists: ArtistHit[];
  lyrics: LyricHit[];
  counts: SearchCounts;
  indexed: number;
  indexTotal: number | null;
}

export type SimilarReason = 'same-artist' | 'shared-tag' | 'same-genre';

export interface SimilarMatch {
  item: CatalogItem;
  score: number;
  reasons: SimilarReason[];
  sharedTags: string[];
  sharedGenres: string[];
}

export type RadioReason = 'seed' | SimilarReason;

export interface RadioEntry {
  item: CatalogItem;
  reason: RadioReason;
  score: number;
  sharedTags: string[];
  sharedGenres: string[];
}

export type PromptCategory = 'genre' | 'mood' | 'activity' | 'country' | 'decade' | 'tag';

export interface PromptRule {
  category: PromptCategory;
  id: string;
  labelEn: string;
  labelDe: string;
  /** Archive query clause for this rule (sanitised). */
  clause: string;
  /** Clause to use when the rule is negated (defaults to NOT (clause)). */
  negatedClause?: string;
  /** Matches an indexed item locally (same meaning as the archive clause). */
  test: (item: CatalogItem) => boolean;
}

export interface ParsedPrompt {
  text: string;
  tokens: string[];
  includes: PromptRule[];
  excludes: PromptRule[];
  limit: number | null;
  /** Words the rule engine did not understand. */
  ignoredWords: string[];
}
