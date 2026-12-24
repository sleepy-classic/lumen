// Duplicate finder: groups tracks with the same normalized title and artist.

import type { DuplicateGroup, Track, TrackWithStats } from './types.ts';
import { duplicateKey } from './normalize.ts';
import { withStats, type TrackStatsLookup } from './sortFilter.ts';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

function hasAudio(track: Track): boolean {
  return track.audio !== null;
}

/**
 * Orders copies of one song from "best to keep" to "remove first":
 * audio present first, then larger audio file, then longer duration,
 * then the copy added earliest, then id for a stable result.
 */
export function compareKeepCandidates(a: Track, b: Track): number {
  const aHas = hasAudio(a) ? 0 : 1;
  const bHas = hasAudio(b) ? 0 : 1;
  if (aHas !== bHas) return aHas - bHas;
  const aSize = a.audio?.size ?? 0;
  const bSize = b.audio?.size ?? 0;
  if (aSize !== bSize) return bSize - aSize;
  const aDur = a.durationSec ?? -1;
  const bDur = b.durationSec ?? -1;
  if (aDur !== bDur) return bDur - aDur;
  if (a.addedAt !== b.addedAt) return a.addedAt - b.addedAt;
  return collator.compare(a.id, b.id);
}

/** Groups duplicate tracks. Only groups with two or more copies are returned. */
export function findDuplicateGroups(
  tracks: readonly Track[],
  getStats: TrackStatsLookup,
): DuplicateGroup[] {
  const buckets = new Map<string, Track[]>();
  for (const track of tracks) {
    const key = duplicateKey(track);
    const bucket = buckets.get(key);
    if (bucket) bucket.push(track);
    else buckets.set(key, [track]);
  }

  const groups: DuplicateGroup[] = [];
  for (const [key, copies] of buckets) {
    if (copies.length < 2) continue;
    const ordered = [...copies].sort(compareKeepCandidates);
    const keep = ordered[0]!;
    const views: TrackWithStats[] = ordered.map((track) => withStats(track, getStats));
    groups.push({
      key,
      title: keep.title,
      artist: keep.artist,
      tracks: views,
      suggestedKeepId: keep.id,
      duplicateIds: ordered.slice(1).map((track) => track.id),
    });
  }

  groups.sort((a, b) => b.tracks.length - a.tracks.length || collator.compare(a.title, b.title) || collator.compare(a.key, b.key));
  return groups;
}
