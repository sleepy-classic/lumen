// Shared sort and filter helpers. Every list view in the library uses these.

import type {
  ExplicitMode,
  FolderSortKey,
  FolderView,
  PlaylistQuery,
  PlaylistSortKey,
  PlaylistView,
  SortDirection,
  SortOption,
  Track,
  TrackQuery,
  TrackSortKey,
  TrackStats,
  TrackWithStats,
} from './types.ts';
import { DAY_MS } from './dates.ts';
import { matchesSearch, sameText } from './normalize.ts';

export type TrackStatsLookup = (trackId: string) => TrackStats;

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

export function emptyStats(): TrackStats {
  return { playedCount: 0, lastPlayedAt: null, totalMsPlayed: 0 };
}

export function statsLookupFromMap(stats: ReadonlyMap<string, TrackStats>): TrackStatsLookup {
  return (trackId: string) => stats.get(trackId) ?? emptyStats();
}

export function withStats(track: Track, getStats: TrackStatsLookup): TrackWithStats {
  return {
    ...track,
    audio: track.audio ? { ...track.audio } : null,
    stats: { ...getStats(track.id) },
  };
}

/** The explicit mode a list view uses: explicit query value first, then the device flag. */
export function resolveExplicitMode(explicitFilter: boolean, requested?: ExplicitMode): ExplicitMode {
  if (requested) return requested;
  return explicitFilter ? 'exclude' : 'include';
}

/** Filters tracks by every field of the query. Does not sort. */
export function filterTracks(
  tracks: readonly Track[],
  query: TrackQuery | undefined,
  context: { now: number; explicitFilter: boolean },
): Track[] {
  const q = query ?? {};
  const mode = resolveExplicitMode(context.explicitFilter, q.explicit);
  const genre = q.genre && q.genre.trim() ? q.genre : null;
  const artist = q.artist && q.artist.trim() ? q.artist : null;
  const yearFrom = typeof q.yearFrom === 'number' && Number.isFinite(q.yearFrom) ? q.yearFrom : null;
  const yearTo = typeof q.yearTo === 'number' && Number.isFinite(q.yearTo) ? q.yearTo : null;
  const addedCutoff =
    typeof q.addedWithinDays === 'number' && Number.isFinite(q.addedWithinDays) && q.addedWithinDays > 0
      ? context.now - q.addedWithinDays * DAY_MS
      : null;

  return tracks.filter((track) => {
    if (mode === 'exclude' && track.explicit) return false;
    if (mode === 'only' && !track.explicit) return false;
    if (genre && !sameText(track.genre, genre)) return false;
    if (artist && !sameText(track.artist, artist)) return false;
    if (yearFrom !== null && (track.year === null || track.year < yearFrom)) return false;
    if (yearTo !== null && (track.year === null || track.year > yearTo)) return false;
    if (q.liked === true && track.likedAt === null) return false;
    if (q.liked === false && track.likedAt !== null) return false;
    if (addedCutoff !== null && track.addedAt < addedCutoff) return false;
    if (q.text && q.text.trim()) {
      const haystack = `${track.title} ${track.artist} ${track.album} ${track.genre}`;
      if (!matchesSearch(haystack, q.text)) return false;
    }
    return true;
  });
}

type SortValue = string | number | null | undefined;

function isMissing(value: SortValue): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '');
}

/** Missing values always go last, in both directions. */
export function compareSortValues(a: SortValue, b: SortValue, direction: SortDirection): number {
  const aMissing = isMissing(a);
  const bMissing = isMissing(b);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;
  let diff: number;
  if (typeof a === 'string' && typeof b === 'string') {
    diff = collator.compare(a, b);
  } else {
    diff = Number(a) - Number(b);
  }
  if (diff === 0) return 0;
  return direction === 'asc' ? diff : -diff;
}

function trackSortValue(track: Track, key: TrackSortKey, getStats: TrackStatsLookup): SortValue {
  switch (key) {
    case 'title':
      return track.title;
    case 'artist':
      return track.artist;
    case 'album':
      return track.album;
    case 'genre':
      return track.genre;
    case 'year':
      return track.year;
    case 'duration':
      return track.durationSec;
    case 'addedAt':
      return track.addedAt;
    case 'likedAt':
      return track.likedAt;
    case 'playedCount':
      return getStats(track.id).playedCount;
    case 'lastPlayedAt':
      return getStats(track.id).lastPlayedAt;
    case 'totalMsPlayed':
      return getStats(track.id).totalMsPlayed;
    case 'manual':
    default:
      return 0;
  }
}

/** Returns a sorted copy. The sort is stable; 'manual' keeps the input order. */
export function sortTracks(
  tracks: readonly Track[],
  sort: SortOption<TrackSortKey> | undefined,
  getStats: TrackStatsLookup,
): Track[] {
  const result = [...tracks];
  if (!sort || sort.key === 'manual') return result;
  const { key, direction } = sort;
  result.sort((a, b) => compareSortValues(trackSortValue(a, key, getStats), trackSortValue(b, key, getStats), direction));
  return result;
}

export interface SelectTracksOptions {
  query?: TrackQuery;
  sort?: SortOption<TrackSortKey>;
  explicitFilter: boolean;
}

/** Filter, then sort. Used by every track list in the library. */
export function selectTracks(
  tracks: readonly Track[],
  options: SelectTracksOptions,
  getStats: TrackStatsLookup,
  now: number,
): Track[] {
  const filtered = filterTracks(tracks, options.query, { now, explicitFilter: options.explicitFilter });
  return sortTracks(filtered, options.sort, getStats);
}

/** Filters playlists by text, folder, pinned state and kind. */
export function filterPlaylists(playlists: readonly PlaylistView[], query: PlaylistQuery | undefined): PlaylistView[] {
  const q = query ?? {};
  const folderId = q.folderId === undefined ? 'all' : q.folderId;
  return playlists.filter((playlist) => {
    if (folderId !== 'all' && playlist.folderId !== folderId) return false;
    if (q.pinned === true && playlist.pinnedAt === null) return false;
    if (q.pinned === false && playlist.pinnedAt !== null) return false;
    if (q.kind && q.kind !== 'all' && playlist.kind !== q.kind) return false;
    if (q.text && q.text.trim()) {
      if (!matchesSearch(`${playlist.name} ${playlist.description}`, q.text)) return false;
    }
    return true;
  });
}

/** Returns a sorted copy of playlist views. 'manual' puts pinned playlists first, then by order. */
export function sortPlaylists(
  playlists: readonly PlaylistView[],
  sort: SortOption<PlaylistSortKey> | undefined,
): PlaylistView[] {
  const result = [...playlists];
  const activeSort: SortOption<PlaylistSortKey> = sort ?? { key: 'manual', direction: 'asc' };
  if (activeSort.key === 'manual') {
    result.sort((a, b) => {
      const aPinned = a.pinnedAt === null ? 1 : 0;
      const bPinned = b.pinnedAt === null ? 1 : 0;
      if (aPinned !== bPinned) return aPinned - bPinned;
      return (
        a.order - b.order ||
        a.createdAt - b.createdAt ||
        collator.compare(a.name, b.name) ||
        collator.compare(a.id, b.id)
      );
    });
    return result;
  }
  const { key, direction } = activeSort;
  const value = (playlist: PlaylistView): SortValue => {
    switch (key) {
      case 'name':
        return playlist.name;
      case 'createdAt':
        return playlist.createdAt;
      case 'updatedAt':
        return playlist.updatedAt;
      case 'trackCount':
        return playlist.trackCount;
      case 'pinnedAt':
        return playlist.pinnedAt;
      case 'deletedAt':
        return playlist.deletedAt;
      default:
        return 0;
    }
  };
  result.sort((a, b) => compareSortValues(value(a), value(b), direction));
  return result;
}

export function sortFolders(folders: readonly FolderView[], sort: SortOption<FolderSortKey> | undefined): FolderView[] {
  const result = [...folders];
  const activeSort: SortOption<FolderSortKey> = sort ?? { key: 'name', direction: 'asc' };
  const value = (folder: FolderView): SortValue => {
    switch (activeSort.key) {
      case 'createdAt':
        return folder.createdAt;
      case 'playlistCount':
        return folder.playlistCount;
      case 'name':
      default:
        return folder.name;
    }
  };
  result.sort((a, b) => compareSortValues(value(a), value(b), activeSort.direction));
  return result;
}
