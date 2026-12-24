import { mixes, trackMap, tracks } from './catalog';
import type { Track } from './types';
import type { PlayEvent } from '../features/library';

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function trackOf(id: string, cache: Record<string, Track>): Track | undefined {
  return trackMap.get(id) || cache[id];
}

export interface ForYouResult {
  trackIds: string[];
  topGenre?: string;
  topArtist?: string;
  reason: 'history' | 'fresh';
}

/** Builds the For You mix from the library play history stored on this device. */
export function buildForYou(events: PlayEvent[], likedIds: Iterable<string>, cache: Record<string, Track>): ForYouResult {
  const genreMs = new Map<string, number>();
  const artistMs = new Map<string, number>();
  const played = new Set<string>();
  for (const e of events) {
    played.add(e.trackId);
    const t = trackOf(e.trackId, cache);
    if (!t) continue;
    const ms = Math.max(e.msPlayed, 1000);
    genreMs.set(t.genre, (genreMs.get(t.genre) || 0) + ms);
    artistMs.set(t.artist, (artistMs.get(t.artist) || 0) + ms);
  }
  if (!events.length || !genreMs.size) {
    const out: string[] = [];
    const lists = mixes.map((m) => [...m.trackIds]);
    let i = 0;
    while (out.length < 16 && lists.some((l) => l.length > i)) {
      for (const l of lists) {
        const id = l[i];
        if (id && !out.includes(id)) out.push(id);
        if (out.length >= 16) break;
      }
      i++;
    }
    return { trackIds: out, reason: 'fresh' };
  }
  const topGenre = [...genreMs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const topArtist = [...artistMs.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  const now = new Date();
  const rand = mulberry32(now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate() + 7);
  const liked = new Set(likedIds);
  const scored = tracks
    .map((t) => {
      let s = rand() * 2.2;
      const g = genreMs.get(t.genre) || 0;
      if (g) s += 3.5 + Math.min(6, g / 60000);
      if (t.genre === topGenre) s += 2.5;
      if (t.artist === topArtist) s += 2.5;
      if (t.artist === topArtist && !played.has(t.id)) s += 4;
      if (liked.has(t.id)) s += 4.5;
      if (played.has(t.id)) s -= 7;
      return { t, s };
    })
    .sort((a, b) => b.s - a.s);
  const ids: string[] = [];
  const seenAlbums = new Map<string, number>();
  for (const { t } of scored) {
    if (ids.length >= 16) break;
    const n = seenAlbums.get(t.albumId) || 0;
    if (n >= 2) continue;
    seenAlbums.set(t.albumId, n + 1);
    ids.push(t.id);
  }
  // Close with two familiar tracks from the top artist or likes.
  const familiar = tracks
    .filter((t) => (t.artist === topArtist || liked.has(t.id)) && !ids.includes(t.id))
    .slice(0, 2)
    .map((t) => t.id);
  return { trackIds: [...ids, ...familiar].slice(0, 18), topGenre, topArtist, reason: 'history' };
}

export interface RecapData {
  year: number;
  totalMs: number;
  plays: number;
  topTracks: Array<{ track: Track; ms: number; plays: number }>;
  topArtists: Array<{ name: string; ms: number; tracks: number }>;
  topGenres: Array<{ genre: string; ms: number }>;
  byMonth: number[];
  firstTrack?: Track;
  personality: 'quiet' | 'night' | 'groove' | 'stage' | 'cloud' | 'light';
  hasData: boolean;
}

export function buildRecap(events: PlayEvent[], cache: Record<string, Track>): RecapData {
  const now = new Date();
  const currentYear = now.getFullYear();
  const years = new Map<number, number>();
  for (const e of events) {
    const y = new Date(e.startedAt).getFullYear();
    years.set(y, (years.get(y) || 0) + Math.max(e.msPlayed, 0));
  }
  let year = currentYear;
  if (!years.has(currentYear) && years.size) {
    year = [...years.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  const inYear = events
    .filter((e) => new Date(e.startedAt).getFullYear() === year)
    .sort((a, b) => a.startedAt - b.startedAt);
  const byTrack = new Map<string, { ms: number; plays: number }>();
  const byArtist = new Map<string, { ms: number; ids: Set<string> }>();
  const byGenre = new Map<string, number>();
  const byMonth = new Array<number>(12).fill(0);
  let totalMs = 0;
  let plays = 0;
  let firstTrack: Track | undefined;
  for (const e of inYear) {
    const t = trackOf(e.trackId, cache);
    const ms = Math.max(0, e.msPlayed);
    totalMs += ms;
    byMonth[new Date(e.startedAt).getMonth()] += ms;
    if (!firstTrack && t) firstTrack = t;
    if (!t) continue;
    plays += 1;
    const pt = byTrack.get(t.id) || { ms: 0, plays: 0 };
    pt.ms += ms;
    pt.plays += 1;
    byTrack.set(t.id, pt);
    const pa = byArtist.get(t.artist) || { ms: 0, ids: new Set<string>() };
    pa.ms += ms;
    pa.ids.add(t.id);
    byArtist.set(t.artist, pa);
    byGenre.set(t.genre, (byGenre.get(t.genre) || 0) + ms);
  }
  const topTracks = [...byTrack.entries()]
    .map(([id, v]) => ({ track: trackOf(id, cache), ms: v.ms, plays: v.plays }))
    .filter((x): x is { track: Track; ms: number; plays: number } => Boolean(x.track))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5);
  const topArtists = [...byArtist.entries()]
    .map(([name, v]) => ({ name, ms: v.ms, tracks: v.ids.size }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5);
  const topGenres = [...byGenre.entries()]
    .map(([genre, ms]) => ({ genre, ms }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, 5);
  const g = topGenres[0]?.genre || '';
  let personality: RecapData['personality'] = 'light';
  if (['Classical', 'Piano', 'Neoclassical'].includes(g)) personality = 'quiet';
  else if (['Electronic', 'Cinematic'].includes(g)) personality = 'night';
  else if (['Beats', 'Jazz', 'Downtempo', 'Trip-Hop'].includes(g)) personality = 'groove';
  else if (['Live', 'Rock'].includes(g)) personality = 'stage';
  else if (['Ambient', 'Eclectic'].includes(g)) personality = 'cloud';
  return { year, totalMs, plays, topTracks, topArtists, topGenres, byMonth, firstTrack, personality, hasData: inYear.length > 0 };
}

export interface SearchHit {
  kind: 'track' | 'album' | 'artist' | 'genre';
  id: string;
  title: string;
  subtitle: string;
  track?: Track;
  albumId?: string;
  artistSlug?: string;
  genre?: string;
  score: number;
}
