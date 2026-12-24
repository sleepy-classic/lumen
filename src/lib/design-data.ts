/**
 * Adapts the live Lumen catalog and the on-device library into the shape the
 * design views expect (DemoData). Cover art stays procedural so the home and
 * widget screens need no image requests.
 */

import { albums, artists, mixMap, mixes as shellMixes, tracks } from './catalog';
import type {
  Album as DesignAlbum,
  ContinueItem,
  DemoData,
  Mix as DesignMix,
  MoodDef,
  Playlist as DesignPlaylist,
  Track as DesignTrack,
  WeeklyRecap,
} from '../features/design/data.ts';
import type { CoverMotif, CoverSpec } from '../features/design/covers.ts';
import * as library from './library';

const COVER_PALETTES: Array<[string, string, string]> = [
  ['#ff9a5a', '#2a1433', '#ffd8a6'],
  ['#3fd0c4', '#082233', '#b2f4ea'],
  ['#ff7ba9', '#2b1230', '#ffd0df'],
  ['#8fe06a', '#0c2616', '#d9f5b4'],
  ['#a695ff', '#151236', '#e4d8ff'],
  ['#ffb25c', '#3a1624', '#ffe9bd'],
  ['#5ca8ff', '#0c1c38', '#c2dcff'],
  ['#ff7e5f', '#1e132b', '#ffd27a'],
  ['#9b5de5', '#14122e', '#ffd166'],
  ['#2a9d8f', '#082032', '#8ecae6'],
  ['#e76f51', '#171426', '#f4d58d'],
  ['#38bdf8', '#1e1b4b', '#f0abfc'],
];

const COVER_MOTIFS: CoverMotif[] = ['rings', 'horizon', 'tide', 'prism', 'eclipse', 'bloom', 'bars', 'orb'];

function hash(seed: string): number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i += 1) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const coverCache = new Map<string, CoverSpec>();

function coverFor(seed: string): CoverSpec {
  let cover = coverCache.get(seed);
  if (!cover) {
    const h = hash(seed || 'lumen');
    cover = {
      motif: COVER_MOTIFS[h % COVER_MOTIFS.length],
      colors: COVER_PALETTES[(h >>> 4) % COVER_PALETTES.length],
    };
    coverCache.set(seed, cover);
  }
  return cover;
}

function coversFor(ids: readonly string[], fallback: string): CoverSpec[] {
  const out: CoverSpec[] = [];
  for (const id of ids) {
    if (out.length >= 4) break;
    const albumId = tracks.find((t) => t.id === id)?.albumId ?? id;
    out.push(coverFor(albumId));
  }
  while (out.length < 4) out.push(coverFor(`${fallback}-${out.length}`));
  return out;
}

const SHELF_MIXES: Array<{ id: string; shellId: string; nameKey: DesignMix['nameKey']; descKey: DesignMix['descKey'] }> = [
  { id: 'morning', shellId: 'first-light', nameKey: 'made.morning', descKey: 'made.morning.desc' },
  { id: 'focus', shellId: 'focus-field', nameKey: 'made.focus', descKey: 'made.focus.desc' },
  { id: 'kitchen', shellId: 'beats-and-dust', nameKey: 'made.kitchen', descKey: 'made.kitchen.desc' },
  { id: 'sunday', shellId: 'golden-hour', nameKey: 'made.sunday', descKey: 'made.sunday.desc' },
];

const MOODS: MoodDef[] = [
  { id: 'focus', labelKey: 'mood.focus', icon: 'target' },
  { id: 'move', labelKey: 'mood.move', icon: 'move' },
  { id: 'unwind', labelKey: 'mood.unwind', icon: 'unwind' },
  { id: 'spark', labelKey: 'mood.spark', icon: 'spark' },
];

function startOfToday(now: number): number {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function listeningBuckets(events: ReturnType<typeof library.getPlayEvents>, now: number): number[] {
  const buckets = Array.from({ length: 12 }, () => 0);
  const dayStart = startOfToday(now);
  for (const ev of events) {
    if (ev.startedAt < dayStart || ev.startedAt > now) continue;
    const hour = new Date(ev.startedAt).getHours();
    buckets[Math.min(11, Math.max(0, Math.floor(hour / 2)))] += Math.max(0, ev.msPlayed) / 60000;
  }
  return buckets.map((n) => Math.round(n));
}

export function buildDesignData(): DemoData {
  const lang = library.libraryLocale();
  const now = Date.now();
  const events = library.getPlayEvents();
  const summary = library.getHomeSummary();
  const liked = library.listLiked();
  const isDe = lang === 'de';

  /* Tracks: every catalog track (real ids) plus imported local tracks. */
  const trackMap: Record<string, DesignTrack> = {};
  for (const t of tracks) {
    trackMap[t.id] = {
      id: t.id,
      title: t.title,
      artist: t.artist,
      album: t.album,
      duration: t.duration,
      cover: coverFor(t.albumId),
    };
  }
  for (const lt of library.listTracks()) {
    if (trackMap[lt.id]) continue;
    const shell = library.toShellTrack(lt);
    if (!shell) continue;
    trackMap[shell.id] = {
      id: shell.id,
      title: shell.title,
      artist: shell.artist,
      album: shell.album,
      duration: shell.duration || 180,
      cover: coverFor(shell.albumId || shell.id),
    };
  }
  const firstTrackId = tracks[0]?.id ?? Object.keys(trackMap)[0] ?? '';

  /* Trending: a varied pick across the seven real mix pools. */
  const trendPool: string[] = [];
  for (let i = 0; trendPool.length < 5 && i < 20; i += 1) {
    for (const mix of shellMixes) {
      const id = mix.trackIds[(i + mix.trackIds.length) % Math.max(1, mix.trackIds.length)];
      if (id && trackMap[id] && !trendPool.includes(id)) trendPool.push(id);
      if (trendPool.length >= 5) break;
    }
  }
  for (const t of tracks) {
    if (trendPool.length >= 5) break;
    if (!trendPool.includes(t.id)) trendPool.push(t.id);
  }
  const changes = [4, 2, -1, 0, 5];
  const trending = trendPool.slice(0, 5).map((trackId, i) => ({
    trackId,
    change: changes[i] ?? 0,
    isNew: i === 3,
  }));

  /* Recently added albums. */
  const recentAlbums = [...albums]
    .sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || b.duration - a.duration)
    .slice(0, 6);
  const designAlbums: DesignAlbum[] = [];
  recentAlbums.forEach((a, i) => {
    const first = tracks.find((t) => t.albumId === a.id);
    if (!first) return;
    designAlbums.push({
      id: a.id,
      trackId: first.id,
      title: a.title,
      artist: a.artist,
      typeKey: 'type.album',
      addedDaysAgo: i * 3,
      cover: coverFor(a.id),
      releaseTag: i === 0 ? 'new' : i === 1 ? 'out' : undefined,
    });
  });

  /* Made for you: real shell mixes, real track covers and counts, real titles. */
  const designMixes: DesignMix[] = SHELF_MIXES.map((def) => {
    const mix = mixMap.get(def.shellId);
    const ids = mix?.trackIds ?? [];
    return {
      id: def.id,
      nameKey: def.nameKey,
      descKey: def.descKey,
      name: mix?.title[lang],
      desc: mix?.subtitle[lang],
      count: ids.length,
      covers: coversFor(ids, def.id),
    };
  });

  /* Pinned playlists: the real library playlists plus a virtual Liked Songs list. */
  const libPlaylists = library.listPlaylists();
  const designPlaylists: DesignPlaylist[] = [];
  for (const pl of libPlaylists.slice(0, 4)) {
    const plTracks = library.getPlaylistTracks(pl.id);
    const seconds = plTracks.reduce((sum, t) => sum + (t.durationSec ?? 0), 0);
    designPlaylists.push({
      id: pl.id,
      nameKey: 'playlist.lateNightKitchen',
      name: pl.name,
      count: pl.trackCount,
      minutes: Math.round(seconds / 60),
      pinned: true,
      covers: plTracks.length ? coversFor(plTracks.slice(0, 3).map((t) => t.id), pl.id) : [coverFor(pl.id), coverFor(`${pl.id}-2`), coverFor(`${pl.id}-3`), coverFor(`${pl.id}-4`)],
    });
  }
  if (designPlaylists.length < 4) {
    const likedSeconds = liked.reduce((sum, t) => sum + (t.durationSec ?? 0), 0);
    const likedCovers = liked.length
      ? coversFor(liked.slice(0, 3).map((t) => t.id), 'liked')
      : coversFor(trendPool.slice(0, 3), 'liked');
    designPlaylists.push({
      id: 'liked',
      nameKey: 'playlist.lateNightKitchen',
      name: isDe ? 'Gefällt mir' : 'Liked Songs',
      count: liked.length,
      minutes: Math.round(likedSeconds / 60),
      pinned: true,
      covers: likedCovers,
    });
  }

  /* Continue listening, from real recent plays with their last position estimate. */
  const recent = library.getRecentlyPlayed(4);
  const continueItems: ContinueItem[] = recent.map((rt) => {
    const dt = trackMap[rt.id];
    const shell = library.toShellTrack(rt);
    const cover = dt?.cover ?? coverFor(rt.id);
    const totalMs = Math.max(1, (dt?.duration ?? rt.durationSec ?? 200) * 1000);
    const last = [...events].reverse().find((e) => e.trackId === rt.id);
    const progress = last ? Math.max(0.05, Math.min(0.95, last.msPlayed / totalMs)) : 0.12;
    const item: ContinueItem = {
      id: `cont-${rt.id}`,
      trackId: trackMap[rt.id] ? rt.id : undefined,
      title: shell?.title ?? rt.title,
      artist: shell?.artist ?? rt.artist,
      progress,
      remainingMin: Math.max(1, Math.round(((1 - progress) * totalMs) / 60000)),
      cover,
    };
    return item;
  });
  if (!continueItems.length) {
    trendPool.slice(0, 4).forEach((id, i) => {
      const dt = trackMap[id];
      if (!dt) return;
      continueItems.push({
        id: `cont-${id}`,
        trackId: id,
        title: dt.title,
        artist: dt.artist,
        progress: 0.08 + i * 0.05,
        remainingMin: Math.max(1, Math.round((dt.duration * (1 - 0.08 - i * 0.05)) / 60)),
        cover: dt.cover,
      });
    });
  }

  const recentIds = recent.map((rt) => rt.id).filter((id) => Boolean(trackMap[id]));
  const recentlyPlayedIds = recentIds.length ? recentIds.slice(0, 4) : trendPool.slice(0, 4);

  const songOfDayId = summary?.songOfTheDay && trackMap[summary.songOfTheDay.id] ? summary.songOfTheDay.id : trendPool[0] ?? firstTrackId;
  const songOfDay = trackMap[songOfDayId] ?? Object.values(trackMap)[0];

  const topArtistHome = summary?.topArtistOfWeek;
  const topTrackArtist = topArtistHome ? tracks.find((t) => t.artist === topArtistHome.artist) : undefined;
  const topArtistCover = topTrackArtist ? coverFor(topTrackArtist.albumId) : coverFor(topArtistHome?.artist ?? artists[0]?.name ?? 'lumen');
  const topArtist = {
    name: topArtistHome?.artist ?? songOfDay?.artist ?? '',
    plays: topArtistHome?.plays ?? 0,
    genreKey: 'genre.dreamPop' as const,
    cover: topArtistCover,
  };

  /* Daily mix: library-generated if available, else the After Hours mix. */
  const libDaily = summary?.dailyMixes?.[0]?.tracks.map((t) => t.id).filter((id) => Boolean(trackMap[id])) ?? [];
  const dailyIds = libDaily.length ? libDaily : (mixMap.get('after-hours')?.trackIds ?? trendPool);
  const dailyArtists = [...new Set(dailyIds.slice(0, 12).map((id) => trackMap[id]?.artist).filter((a): a is string => Boolean(a)))].slice(0, 3);

  /* Today's listening: minutes, goal and twelve 2-hour buckets. */
  const buckets = listeningBuckets(events, now);
  const totalMinutes = summary?.listeningToday.minutes ?? buckets.reduce((a, b) => a + b, 0);

  /* Weekly recap, computed from the last seven days of real play events. */
  const weekStart = now - 7 * 24 * 60 * 60 * 1000;
  const weekEvents = events.filter((e) => e.startedAt >= weekStart);
  const artistMs = new Map<string, number>();
  const trackMs = new Map<string, number>();
  const genreMs = new Map<string, number>();
  const days = [0, 0, 0, 0, 0, 0, 0];
  let weekMs = 0;
  for (const ev of weekEvents) {
    const ms = Math.max(0, ev.msPlayed);
    weekMs += ms;
    const dt = trackMap[ev.trackId];
    const ct = tracks.find((t) => t.id === ev.trackId);
    if (dt) artistMs.set(dt.artist, (artistMs.get(dt.artist) ?? 0) + ms);
    if (dt) trackMs.set(dt.id, (trackMs.get(dt.id) ?? 0) + ms);
    if (ct) genreMs.set(ct.genre, (genreMs.get(ct.genre) ?? 0) + ms);
    const dayIdx = (new Date(ev.startedAt).getDay() + 6) % 7;
    days[dayIdx] += ms / 60000;
  }
  const topArtistWeek = [...artistMs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topTrackId = [...trackMs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topGenreName = [...genreMs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const recap: WeeklyRecap = {
    totalMinutes: Math.round(weekMs / 60000),
    topArtist: topArtistWeek ?? topArtist.name,
    topTrack: (topTrackId && trackMap[topTrackId]?.title) || songOfDay?.title || '',
    topGenreKey: 'genre.dreamPop',
    topGenre: topGenreName,
    streakDays: summary?.streaks.current ?? 0,
    days: days.map((m) => Math.round(m)),
  };

  const libraryCount = library.listTracks().length || tracks.length;

  return {
    profile: { name: isDe ? 'Hörer' : 'Listener', libraryCount },
    tracks: trackMap,
    albums: designAlbums,
    mixes: designMixes,
    playlists: designPlaylists,
    continueItems,
    trending,
    dailyMix: {
      number: 1,
      artists: dailyArtists.join(', '),
      descKey: 'made.focus.desc',
      covers: coversFor(dailyIds.slice(0, 4), 'daily'),
    },
    favouritePlaylistId: designPlaylists[0]?.id ?? 'liked',
    songOfDayId,
    topArtist,
    listening: {
      totalMinutes: Math.round(totalMinutes),
      goalMinutes: 60,
      buckets,
    },
    recap,
    nowPlaying: { trackId: songOfDayId, progress: 0, liked: Boolean(songOfDayId && liked.some((t) => t.id === songOfDayId)) },
    recentlyPlayedIds,
    newReleaseAlbumIds: designAlbums.slice(0, 3).map((a) => a.id),
    moods: MOODS,
  };
}
