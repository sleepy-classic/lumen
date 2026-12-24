// Device-local listening history insights: stats, streaks, song of the day, mixes and badges.

import type {
  Badge,
  BadgeId,
  DailyMix,
  ListeningStreaks,
  ListeningToday,
  MixKind,
  PlayEvent,
  Playlist,
  SmartRules,
  TopArtist,
  Track,
  TrackStats,
} from './types.ts';
import { addLocalDayStart, DAY_MS, localDayKey, localDayRange, startOfLocalDay } from './dates.ts';
import { hashString, normalizeText } from './normalize.ts';
import { evaluateSmartRules, resolveSmartTracks } from './smart.ts';
import { emptyStats, type TrackStatsLookup } from './sortFilter.ts';

const collator = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

/** Play count, last play time and total listening time per track id. */
export function computeTrackStats(events: readonly PlayEvent[]): Map<string, TrackStats> {
  const map = new Map<string, TrackStats>();
  for (const event of events) {
    let stats = map.get(event.trackId);
    if (!stats) {
      stats = emptyStats();
      map.set(event.trackId, stats);
    }
    stats.playedCount += 1;
    stats.totalMsPlayed += Math.max(0, event.msPlayed);
    if (stats.lastPlayedAt === null || event.startedAt > stats.lastPlayedAt) {
      stats.lastPlayedAt = event.startedAt;
    }
  }
  return map;
}

/** Listening time and play count for the local day that contains `now`. */
export function listeningToday(events: readonly PlayEvent[], now: number): ListeningToday {
  const { start, end } = localDayRange(now);
  let msPlayed = 0;
  let plays = 0;
  for (const event of events) {
    if (event.startedAt >= start && event.startedAt < end) {
      msPlayed += Math.max(0, event.msPlayed);
      plays += 1;
    }
  }
  return { msPlayed, minutes: Math.round(msPlayed / 60_000), plays };
}

/**
 * Top artist of the rolling last 7 days (window: now - 7 days < startedAt <= now).
 * Ranked by listening time, then play count, then artist name.
 */
export function topArtistOfWeek(
  events: readonly PlayEvent[],
  tracksById: ReadonlyMap<string, Track>,
  now: number,
): TopArtist | null {
  const windowStart = now - 7 * DAY_MS;
  const totals = new Map<string, TopArtist>();
  for (const event of events) {
    if (event.startedAt <= windowStart || event.startedAt > now) continue;
    const track = tracksById.get(event.trackId);
    if (!track) continue;
    const artist = track.artist.trim();
    const key = normalizeText(artist);
    if (!key) continue;
    let entry = totals.get(key);
    if (!entry) {
      entry = { artist, msPlayed: 0, plays: 0 };
      totals.set(key, entry);
    }
    entry.msPlayed += Math.max(0, event.msPlayed);
    entry.plays += 1;
  }

  let best: TopArtist | null = null;
  for (const entry of totals.values()) {
    if (
      best === null ||
      entry.msPlayed > best.msPlayed ||
      (entry.msPlayed === best.msPlayed &&
        (entry.plays > best.plays || (entry.plays === best.plays && collator.compare(entry.artist, best.artist) < 0)))
    ) {
      best = { ...entry };
    }
  }
  return best;
}

export interface StreakInfo extends ListeningStreaks {
  /** First time each milestone (in consecutive days) was reached: 3, 7 and 30. */
  milestones: Map<number, number>;
}

/** Current streak, longest streak and streak milestones from local play days. */
export function computeStreakInfo(events: readonly PlayEvent[], now: number): StreakInfo {
  const dayFirstEvent = new Map<string, number>();
  for (const event of events) {
    if (event.startedAt > now) continue;
    const key = localDayKey(event.startedAt);
    const previous = dayFirstEvent.get(key);
    if (previous === undefined || event.startedAt < previous) {
      dayFirstEvent.set(key, event.startedAt);
    }
  }

  const keys = Array.from(dayFirstEvent.keys()).sort();
  let longest = 0;
  let run = 0;
  let previousDayStart: number | null = null;
  const milestones = new Map<number, number>();
  const targets = [3, 7, 30];

  for (const key of keys) {
    const firstEventAt = dayFirstEvent.get(key)!;
    const dayStart = startOfLocalDay(firstEventAt);
    if (previousDayStart !== null && dayStart === addLocalDayStart(previousDayStart, 1)) {
      run += 1;
    } else {
      run = 1;
    }
    previousDayStart = dayStart;
    if (run > longest) longest = run;
    for (const target of targets) {
      if (run >= target && !milestones.has(target)) {
        milestones.set(target, firstEventAt);
      }
    }
  }

  const todayKey = localDayKey(now);
  let cursor: number | null = null;
  if (dayFirstEvent.has(todayKey)) cursor = startOfLocalDay(now);
  else if (dayFirstEvent.has(localDayKey(addLocalDayStart(now, -1)))) cursor = addLocalDayStart(now, -1);

  let current = 0;
  while (cursor !== null && dayFirstEvent.has(localDayKey(cursor))) {
    current += 1;
    cursor = addLocalDayStart(cursor, -1);
  }

  return {
    current,
    longest,
    playedToday: dayFirstEvent.has(todayKey),
    lastPlayedDay: keys.length > 0 ? keys[keys.length - 1]! : null,
    milestones,
  };
}

export function listeningStreaks(events: readonly PlayEvent[], now: number): ListeningStreaks {
  const { current, longest, playedToday, lastPlayedDay } = computeStreakInfo(events, now);
  return { current, longest, playedToday, lastPlayedDay };
}

export interface SongOfTheDayOptions {
  now: number;
  explicitFilter: boolean;
}

/**
 * Deterministic song of the day for the local date of `now`.
 * Pool: liked or played songs that have audio; falls back to all visible songs with audio,
 * then to all visible songs. The pick is the track with the highest hash of "day|trackId".
 */
export function pickSongOfTheDay(
  tracks: readonly Track[],
  events: readonly PlayEvent[],
  options: SongOfTheDayOptions,
): Track | null {
  const visible = tracks.filter((track) => !(options.explicitFilter && track.explicit));
  if (visible.length === 0) return null;

  const playedIds = new Set<string>();
  for (const event of events) {
    if (event.startedAt <= options.now) playedIds.add(event.trackId);
  }

  const playable = visible.filter((track) => track.audio !== null);
  const fromHistory = playable.filter((track) => track.likedAt !== null || playedIds.has(track.id));
  const pool = fromHistory.length > 0 ? fromHistory : playable.length > 0 ? playable : visible;
  const sorted = [...pool].sort((a, b) => collator.compare(a.id, b.id));

  const dayKey = localDayKey(options.now);
  let best: Track = sorted[0]!;
  let bestScore = -1;
  for (const track of sorted) {
    const score = hashString(`${dayKey}|${track.id}`);
    if (score > bestScore) {
      bestScore = score;
      best = track;
    }
  }
  return best;
}

export interface DailyMixOptions {
  now: number;
  explicitFilter: boolean;
  count?: number;
  limitPerMix?: number;
}

interface Affinity {
  key: string;
  label: string;
  ms: number;
  plays: number;
}

interface MixCandidate {
  key: string;
  kind: MixKind;
  titleKey: string;
  titleParams: Record<string, string>;
  rules: SmartRules;
}

/**
 * Builds up to `count` daily mixes from smart rule seeds derived from the last 30 days
 * of play history (top artists, top genres, top decades), liked songs, and recent additions.
 * Rotates the top lists by the local day, so mixes change daily but stay stable within a day.
 */
export function buildDailyMixes(
  tracks: readonly Track[],
  getStats: TrackStatsLookup,
  events: readonly PlayEvent[],
  options: DailyMixOptions,
): DailyMix[] {
  const now = options.now;
  const count = Math.max(1, Math.min(6, Math.floor(options.count ?? 3)));
  const limit = Math.max(1, Math.min(100, Math.floor(options.limitPerMix ?? 20)));
  const trackById = new Map<string, Track>();
  for (const track of tracks) trackById.set(track.id, track);

  const windowStart = now - 30 * DAY_MS;
  const artists = new Map<string, Affinity>();
  const genres = new Map<string, Affinity>();
  const decades = new Map<string, Affinity>();

  const addAffinity = (map: Map<string, Affinity>, label: string, ms: number): void => {
    const key = normalizeText(label);
    if (!key) return;
    let entry = map.get(key);
    if (!entry) {
      entry = { key, label, ms: 0, plays: 0 };
      map.set(key, entry);
    }
    entry.ms += ms;
    entry.plays += 1;
  };

  for (const event of events) {
    if (event.startedAt <= windowStart || event.startedAt > now) continue;
    const track = trackById.get(event.trackId);
    if (!track) continue;
    const ms = Math.max(0, event.msPlayed);
    if (track.artist.trim()) addAffinity(artists, track.artist.trim(), ms);
    if (track.genre.trim()) addAffinity(genres, track.genre.trim(), ms);
    if (track.year !== null) addAffinity(decades, String(Math.floor(track.year / 10) * 10), ms);
  }

  const ranked = (map: Map<string, Affinity>): Affinity[] =>
    Array.from(map.values()).sort(
      (a, b) => b.ms - a.ms || b.plays - a.plays || collator.compare(a.label, b.label),
    );

  const rotate = <T>(list: readonly T[], offset: number): T[] => {
    if (list.length === 0) return [];
    const start = offset % list.length;
    return [...list.slice(start), ...list.slice(0, start)];
  };

  const dayHash = hashString(localDayKey(now));
  // The top artist keeps the first slot; the other slots rotate with the local day.
  const rankedArtists = ranked(artists);
  const topArtists =
    rankedArtists.length <= 1
      ? rankedArtists.slice(0, 3)
      : [rankedArtists[0]!, ...rotate(rankedArtists.slice(1), dayHash % 5)].slice(0, 3);
  const topGenres = rotate(ranked(genres), (dayHash >>> 3) % 5).slice(0, 2);
  const topDecades = rotate(ranked(decades), (dayHash >>> 5) % 3).slice(0, 2);

  const artistCandidate = (artist: Affinity): MixCandidate => ({
    key: `artist:${artist.key}`,
    kind: 'artist',
    titleKey: 'mix.artist.title',
    titleParams: { artist: artist.label },
    rules: { match: 'all', rules: [{ field: 'artist', op: 'is', value: artist.label }] },
  });
  const genreCandidate = (genre: Affinity): MixCandidate => ({
    key: `genre:${genre.key}`,
    kind: 'genre',
    titleKey: 'mix.genre.title',
    titleParams: { genre: genre.label },
    rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: genre.label }] },
  });
  const decadeCandidate = (decade: Affinity): MixCandidate | null => {
    const startYear = Number.parseInt(decade.label, 10);
    if (!Number.isFinite(startYear)) return null;
    return {
      key: `decade:${decade.label}`,
      kind: 'decade',
      titleKey: 'mix.decade.title',
      titleParams: { decade: decade.label },
      rules: {
        match: 'all',
        rules: [{ field: 'year', op: 'between', value: startYear, value2: startYear + 9 }],
      },
    };
  };

  const candidates: MixCandidate[] = [];
  if (topArtists[0]) candidates.push(artistCandidate(topArtists[0]));
  if (topGenres[0]) candidates.push(genreCandidate(topGenres[0]));
  candidates.push({
    key: 'liked',
    kind: 'liked',
    titleKey: 'mix.liked.title',
    titleParams: {},
    rules: { match: 'all', rules: [{ field: 'liked', value: true }] },
  });
  candidates.push({
    key: 'discovery',
    kind: 'discovery',
    titleKey: 'mix.discovery.title',
    titleParams: {},
    rules: {
      match: 'all',
      rules: [
        { field: 'addedDate', op: 'inLastDays', value: 30 },
        { field: 'playedCount', op: 'lte', value: 0 },
      ],
    },
  });
  const firstDecade = topDecades[0] ? decadeCandidate(topDecades[0]) : null;
  if (firstDecade) candidates.push(firstDecade);
  if (topArtists[1]) candidates.push(artistCandidate(topArtists[1]));
  if (topGenres[1]) candidates.push(genreCandidate(topGenres[1]));
  if (topArtists[2]) candidates.push(artistCandidate(topArtists[2]));
  const secondDecade = topDecades[1] ? decadeCandidate(topDecades[1]) : null;
  if (secondDecade) candidates.push(secondDecade);
  candidates.push({
    key: 'discovery:relaxed',
    kind: 'discovery',
    titleKey: 'mix.discovery.title',
    titleParams: {},
    rules: {
      match: 'all',
      rules: [
        { field: 'addedDate', op: 'inLastDays', value: 365 },
        { field: 'playedCount', op: 'lte', value: 1 },
      ],
    },
  });
  candidates.push({
    key: 'recent',
    kind: 'recent',
    titleKey: 'mix.recent.title',
    titleParams: {},
    rules: { match: 'all', rules: [{ field: 'addedDate', op: 'inLastDays', value: 90 }] },
  });
  candidates.push({
    key: 'recent:wide',
    kind: 'recent',
    titleKey: 'mix.recent.title',
    titleParams: {},
    rules: { match: 'all', rules: [{ field: 'addedDate', op: 'inLastDays', value: 36500 }] },
  });

  const mixes: DailyMix[] = [];
  const seen = new Set<string>();
  const selectedKeys = new Set<string>();
  for (const candidate of candidates) {
    if (mixes.length >= count) break;
    if (seen.has(candidate.key)) continue;
    // Relaxed fallbacks only fill a gap left by their stricter version.
    if (candidate.key === 'discovery:relaxed' && selectedKeys.has('discovery')) continue;
    if (candidate.key === 'recent:wide' && selectedKeys.has('recent')) continue;
    seen.add(candidate.key);
    const rules: SmartRules = { ...candidate.rules, limit };
    const matched = evaluateSmartRules(rules, tracks, getStats, now);
    if (matched.length === 0) continue;
    const resolved = resolveSmartTracks(
      rules,
      tracks,
      { explicitFilter: options.explicitFilter },
      getStats,
      now,
    );
    if (resolved.length === 0) continue;
    selectedKeys.add(candidate.key);
    mixes.push({
      key: candidate.key,
      kind: candidate.kind,
      titleKey: candidate.titleKey,
      titleParams: candidate.titleParams,
      rules,
      tracks: resolved.map((track) => ({ ...track, stats: { ...getStats(track.id) } })),
    });
  }
  return mixes;
}

function sortedEventsUntil(events: readonly PlayEvent[], now: number): PlayEvent[] {
  return events
    .filter((event) => event.startedAt <= now)
    .sort((a, b) => a.startedAt - b.startedAt || collator.compare(a.id, b.id));
}

function cumulativeEarnedAt(events: readonly PlayEvent[], targetMs: number): number | null {
  let total = 0;
  for (const event of events) {
    total += Math.max(0, event.msPlayed);
    if (total >= targetMs) return event.startedAt;
  }
  return null;
}

function distinctEarned(
  events: readonly PlayEvent[],
  trackById: ReadonlyMap<string, Track>,
  pick: (track: Track) => string,
  target: number,
): { current: number; earnedAt: number | null } {
  const seen = new Set<string>();
  let earnedAt: number | null = null;
  for (const event of events) {
    const track = trackById.get(event.trackId);
    if (!track) continue;
    const key = normalizeText(pick(track));
    if (!key || seen.has(key)) continue;
    seen.add(key);
    if (seen.size >= target && earnedAt === null) earnedAt = event.startedAt;
  }
  return { current: seen.size, earnedAt };
}

/**
 * Badges from device history and library state. Each badge has progress and, when earned,
 * the timestamp of the event or record that completed it.
 */
export function buildBadges(
  tracks: readonly Track[],
  playlists: readonly Playlist[],
  events: readonly PlayEvent[],
  now: number,
): Badge[] {
  const valid = sortedEventsUntil(events, now);
  const trackById = new Map<string, Track>();
  for (const track of tracks) trackById.set(track.id, track);

  const playCount = valid.length;
  const eventAt = (target: number): number | null => (playCount >= target ? valid[target - 1]!.startedAt : null);
  const totalMs = valid.reduce((sum, event) => sum + Math.max(0, event.msPlayed), 0);
  const artists = distinctEarned(valid, trackById, (track) => track.artist, 5);
  const genres = distinctEarned(valid, trackById, (track) => track.genre, 5);

  const withAudio = tracks.filter((track) => track.audio !== null).sort((a, b) => a.addedAt - b.addedAt || collator.compare(a.id, b.id));
  const activePlaylists = playlists.filter((playlist) => playlist.deletedAt === null).sort((a, b) => a.createdAt - b.createdAt || collator.compare(a.id, b.id));
  const liked = tracks.filter((track) => track.likedAt !== null).sort((a, b) => (a.likedAt ?? 0) - (b.likedAt ?? 0) || collator.compare(a.id, b.id));
  const streaks = computeStreakInfo(events, now);

  const make = (id: BadgeId, prefix: string, current: number, target: number, earnedAt: number | null): Badge => {
    const earned = current >= target;
    return {
      id,
      earned,
      progress: Math.min(current, target),
      target,
      earnedAt: earned ? earnedAt ?? now : null,
      labelKey: `badge.${prefix}.label`,
      descriptionKey: `badge.${prefix}.description`,
    };
  };

  return [
    make('first-play', 'firstPlay', playCount, 1, eventAt(1)),
    make('ten-plays', 'tenPlays', playCount, 10, eventAt(10)),
    make('hundred-plays', 'hundredPlays', playCount, 100, eventAt(100)),
    make('one-hour', 'oneHour', totalMs, 3_600_000, cumulativeEarnedAt(valid, 3_600_000)),
    make('ten-hours', 'tenHours', totalMs, 36_000_000, cumulativeEarnedAt(valid, 36_000_000)),
    make('five-artists', 'fiveArtists', artists.current, 5, artists.earnedAt),
    make('genre-explorer', 'genreExplorer', genres.current, 5, genres.earnedAt),
    make('librarian', 'librarian', withAudio.length, 10, withAudio.length >= 10 ? withAudio[9]!.addedAt : null),
    make('curator', 'curator', activePlaylists.length, 3, activePlaylists.length >= 3 ? activePlaylists[2]!.createdAt : null),
    make('collector', 'collector', liked.length, 25, liked.length >= 25 ? liked[24]!.likedAt : null),
    make('streak-3', 'streak3', streaks.longest, 3, streaks.milestones.get(3) ?? null),
    make('streak-7', 'streak7', streaks.longest, 7, streaks.milestones.get(7) ?? null),
    make('streak-30', 'streak30', streaks.longest, 30, streaks.milestones.get(30) ?? null),
  ];
}
