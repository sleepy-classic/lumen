/**
 * Public entry point of the Lumen "search and discovery" feature.
 * The shell can either mount the ready-made UI (mountDiscover) or call DiscoverService directly.
 */
export { mountDiscover, PREVIEW_SECONDS } from './ui.ts';
export type { DiscoverHandle, DiscoverView, MountDiscoverOptions } from './ui.ts';

export { DiscoverService } from './service.ts';
export type {
  DiscoverServiceOptions,
  EnsureIndexOptions,
  EnsureIndexResult,
  FeedQuery,
  IndexProgress,
  LyricsOutcome,
  MixResult,
  PromptPlaylistResult,
  PromptStatus,
  RadioResult,
  SearchOutcome,
  SearchRequestOptions,
  SimilarRequestOptions,
  SimilarResult,
  TrackFailureReason,
  TrackResolution,
} from './service.ts';

export {
  ArchiveClient,
  ArchiveError,
  ARCHIVE_BASE,
  CATALOG_BASE_QUERY,
  SEARCH_FIELDS,
  SORT_FIELDS,
  buildMetadataUrl,
  buildSearchUrl,
  clampRows,
  downloadUrl,
  errorKindOf,
  isValidIdentifier,
  normalizeSort,
} from './archive.ts';
export type { ArchiveClientOptions, ArchiveFile, ArchiveMetadataResponse, ArchiveSearchOptions, ArchiveSearchResponse, FetchLike } from './archive.ts';

export {
  CatalogIndex,
  DEFAULT_MAX_INDEX_ITEMS,
  INDEX_STORAGE_KEY,
  INDEX_VERSION,
  createMemoryStorage,
  createWebStorageAdapter,
  extractTracks,
  toCatalogItem,
} from './catalog.ts';
export type { IndexStorage, PersistedIndex, StorageLike } from './catalog.ts';

export { isAllowedLicense, isReuseFriendly, licenseKindLabel, parseLicenseUrl } from './license.ts';
export { buildPromptQuery, localPromptItems, parsePrompt } from './prompt.ts';
export {
  buildArchiveTextQuery,
  buildLyricsQuery,
  createVoiceSearch,
  lyricHitsFromItems,
  searchItems,
  voiceLangFor,
} from './search.ts';
export type { SearchOptions, VoiceErrorCode, VoiceSearchAdapter, VoiceSearchCallbacks, VoiceSearchEnv } from './search.ts';
export {
  COLLECTIONS,
  COUNTRIES,
  GENRES,
  MIXES,
  MOODS,
  findCollection,
  findCountry,
  findGenre,
  findMix,
  findMood,
  matchesGenre,
  matchesMix,
  matchesMood,
} from './rules.ts';
export type { CatalogRule, CollectionDef, CountryDef, MixId, MixRule } from './rules.ts';
export {
  NEW_RELEASE_WINDOW_DAYS,
  collectionQuery,
  countryQuery,
  genreQuery,
  isoDay,
  mixQuery,
  moodQuery,
  newReleasesQuery,
} from './discovery.ts';
export { buildRadioQueue, computeSimilar, genreLabel } from './similar.ts';
export type { RadioOptions, RadioQueue, SimilarOptions } from './similar.ts';
export { createSwipeState, currentCard, isSwipeDone, swipeProgress, swipeReducer } from './swipe.ts';
export type { SwipeAction, SwipeDecision, SwipeHistoryEntry, SwipeState } from './swipe.ts';
export { DISCOVER_STYLES, ensureDiscoverStyles } from './styles.ts';
export { STRINGS, STRING_KEYS, placeholdersOf, t } from './i18n.ts';
export type { StringKey } from './i18n.ts';
export { formatCount, formatDuration, debounce, mapLimit, normalizeText, tokenize } from './text.ts';
export type * from './types.ts';
