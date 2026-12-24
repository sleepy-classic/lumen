import raw from '../data/catalog.json';
import type { Album, Artist, Track } from './types';

interface RawAlbum {
  id: string;
  title: string;
  artist: string;
  genre: string;
  year?: number;
  license: Album['license'];
  cover: string;
  sourceUrl: string;
  description?: string;
  popularity?: Album['popularity'];
}
interface RawTrack {
  id: string;
  albumId: string;
  title: string;
  artist?: string;
  trackNo: number;
  duration: number;
  size: number;
  file: string;
  popularity?: Track['popularity'];
  viralRank?: number;
}

const rawAlbums = raw.albums as RawAlbum[];
const rawTracks = raw.tracks as RawTrack[];

export function streamUrl(albumId: string, file: string): string {
  return `https://archive.org/download/${encodeURIComponent(albumId)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

export function slugify(s: string): string {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export const albums: Album[] = rawAlbums.map((a) => ({ ...a, trackCount: 0, duration: 0 }));
export const albumMap = new Map<string, Album>(albums.map((a) => [a.id, a]));

export const tracks: Track[] = rawTracks.map((rt) => {
  const a = albumMap.get(rt.albumId);
  if (!a) throw new Error(`Unknown album ${rt.albumId}`);
  return {
    id: rt.id,
    title: rt.title,
    artist: rt.artist || a.artist,
    albumArtist: a.artist,
    album: a.title,
    albumId: a.id,
    genre: a.genre,
    year: a.year,
    trackNo: rt.trackNo,
    duration: rt.duration,
    size: rt.size,
    src: streamUrl(a.id, rt.file),
    license: a.license,
    cover: a.cover,
    sourceUrl: a.sourceUrl,
    source: 'archive',
    popularity: rt.popularity,
    viralRank: rt.viralRank,
  };
});

export const trackMap = new Map<string, Track>(tracks.map((t) => [t.id, t]));

export const albumTracks: Map<string, Track[]> = new Map();
for (const t of tracks) {
  const list = albumTracks.get(t.albumId) || [];
  list.push(t);
  albumTracks.set(t.albumId, list);
  const a = albumMap.get(t.albumId)!;
  a.trackCount += 1;
  a.duration += t.duration;
}
for (const list of albumTracks.values()) list.sort((x, y) => x.trackNo - y.trackNo);

export const genres: string[] = [...new Set(albums.map((a) => a.genre))].sort();

/* Artist directory: every album artist plus guest artists on compilations. */
const artistMap = new Map<string, Artist>();
function addArtist(name: string, album: Album, trackArtist?: string) {
  const key = name;
  let a = artistMap.get(key);
  if (!a) {
    a = { name, slug: slugify(name), genres: [], albumIds: [], trackCount: 0 };
    artistMap.set(key, a);
  }
  if (!a.genres.includes(album.genre)) a.genres.push(album.genre);
  if (!a.albumIds.includes(album.id)) a.albumIds.push(album.id);
  if (!trackArtist) a.trackCount += album.trackCount;
}
for (const a of albums) addArtist(a.artist, a);
for (const t of tracks) {
  const a = albumMap.get(t.albumId)!;
  if (t.artist !== a.artist) addArtist(t.artist, a);
}
export const artists: Artist[] = [...artistMap.values()].sort((a, b) => a.name.localeCompare(b.name));
export const artistBySlug = new Map<string, Artist>(artists.map((a) => [a.slug, a]));

export function artistAlbums(artist: Artist): Album[] {
  return artist.albumIds.map((id) => albumMap.get(id)).filter((a): a is Album => Boolean(a));
}

export function artistTracks(artist: Artist): Track[] {
  const ids = new Set(artist.albumIds);
  return tracks.filter((t) => ids.has(t.albumId) && (t.artist === artist.name || artistAlbums(artist).some((al) => al.id === t.albumId && al.artist === artist.name)));
}

/* Augments the directory with artists that only appear in live search results. */
export function registerExtraTracks(extra: Track[]): void {
  for (const t of extra) {
    let a = artistMap.get(t.artist);
    if (!a) {
      a = { name: t.artist, slug: slugify(t.artist), genres: [], albumIds: [], trackCount: 0 };
      artistMap.set(t.artist, a);
      artistBySlug.set(a.slug, a);
    }
    if (!a.genres.includes(t.genre)) a.genres.push(t.genre);
  }
}

export type Bi = { en: string; de: string };

export interface MixDef {
  id: string;
  title: Bi;
  subtitle: Bi;
  palette: [string, string, string];
  trackIds: string[];
  artwork?: 'orb' | 'rings' | 'waves' | 'sun' | 'prism' | 'grid';
}

function roundRobin(list: Track[], limit: number): Track[] {
  const byAlbum = new Map<string, Track[]>();
  for (const t of list) {
    const arr = byAlbum.get(t.albumId) || [];
    arr.push(t);
    byAlbum.set(t.albumId, arr);
  }
  const buckets = [...byAlbum.values()];
  const out: Track[] = [];
  let i = 0;
  while (out.length < limit && buckets.some((b) => b.length > i)) {
    for (const b of buckets) {
      if (b[i] && out.length < limit) out.push(b[i]);
    }
    i++;
  }
  return out;
}

const has = (t: Track, ...gs: string[]) => gs.includes(t.genre);

const MIXES: Array<Omit<MixDef, 'trackIds'> & { select: () => Track[]; limit: number }> = [
  {
    id: 'first-light',
    title: { en: 'First Light', de: 'Erstes Licht' },
    subtitle: { en: 'Share and remix freely — CC BY, CC0 and public domain only', de: 'Frei teilen und remixen — nur CC BY, CC0 und Gemeinfreiheit' },
    palette: ['#ffd27d', '#ff8a66', '#7c8cff'],
    artwork: 'sun',
    limit: 14,
    select: () =>
      roundRobin(
        tracks.filter((t) => t.license.code.startsWith('CC0') || t.license.code.startsWith('Public Domain') || /^CC BY( \d|$)/.test(t.license.code) || t.license.code.startsWith('CC BY-SA')),
        14,
      ),
  },
  {
    id: 'late-night-glass',
    title: { en: 'Late Night Glass', de: 'Spätes Glas' },
    subtitle: { en: 'Downtempo, trip-hop and slow light', de: 'Downtempo, Trip-Hop und langsames Licht' },
    palette: ['#3aa8ff', '#5a6bff', '#ff7bd0'],
    artwork: 'orb',
    limit: 14,
    select: () => roundRobin(tracks.filter((t) => has(t, 'Downtempo', 'Trip-Hop') || t.albumId === 'Scott_Buckley-moonlight'), 14),
  },
  {
    id: 'focus-field',
    title: { en: 'Focus Field', de: 'Fokusfeld' },
    subtitle: { en: 'Piano, strings and quiet rooms', de: 'Klavier, Saiten und stille Räume' },
    palette: ['#e9f6ef', '#6fd6b0', '#f7e9a8'],
    artwork: 'waves',
    limit: 16,
    select: () => roundRobin(tracks.filter((t) => has(t, 'Classical', 'Neoclassical', 'Piano') || t.albumId === 'leerosevere_musicforpodcasts_6'), 16),
  },
  {
    id: 'beats-and-dust',
    title: { en: 'Beats & Dust', de: 'Beats & Staub' },
    subtitle: { en: 'Sample-heavy grooves and swung drums', de: 'Sample-lastige Grooves und swingende Drums' },
    palette: ['#ffb454', '#ff6a3d', '#7a3b1e'],
    artwork: 'prism',
    limit: 14,
    select: () => roundRobin(tracks.filter((t) => has(t, 'Beats', 'Downtempo', 'Jazz', 'Trip-Hop')), 14),
  },
  {
    id: 'after-hours',
    title: { en: 'After Hours', de: 'Nach Feierabend' },
    subtitle: { en: 'Cinematic pulse and analogue haze', de: 'Kinosound und analoger Dunst' },
    palette: ['#8a5cff', '#ff5e7a', '#ffb86b'],
    artwork: 'grid',
    limit: 14,
    select: () => roundRobin(tracks.filter((t) => has(t, 'Electronic', 'Ambient', 'Cinematic', 'Eclectic')), 14),
  },
  {
    id: 'golden-hour',
    title: { en: 'Golden Hour', de: 'Goldene Stunde' },
    subtitle: { en: 'Jazz, orchestras and open-air stages', de: 'Jazz, Orchester und Freiluftbühnen' },
    palette: ['#ffd27d', '#ff9a4d', '#c94b5a'],
    artwork: 'rings',
    limit: 14,
    select: () => roundRobin(tracks.filter((t) => has(t, 'Jazz', 'Classical', 'Live', 'Eclectic')), 14),
  },
  {
    id: 'night-drive',
    title: { en: 'Night Drive', de: 'Nachtfahrt' },
    subtitle: { en: 'Synths, pulse and live energy', de: 'Synths, Puls und Live-Energie' },
    palette: ['#5eead4', '#3b82f6', '#a855f7'],
    artwork: 'waves',
    limit: 12,
    select: () => roundRobin(tracks.filter((t) => t.albumId === 'KaiEngelTheRun' || t.genre === 'Live' || t.albumId === 'leerosevere_musicforpodcasts_6'), 12),
  },
];

export const mixes: MixDef[] = MIXES.map(({ select, limit, ...rest }) => ({
  ...rest,
  trackIds: select().slice(0, limit).map((t) => t.id),
}));
export const mixMap = new Map<string, MixDef>(mixes.map((m) => [m.id, m]));

/* Deterministic generated artwork palette for an album or playlist. */
export function artPalette(seed: string, base?: [string, string, string]): [string, string, string] {
  if (base) return base;
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const h1 = h % 360;
  const h2 = (h1 + 38 + (h % 40)) % 360;
  const h3 = (h1 + 300 - (h % 30)) % 360;
  return [`hsl(${h1} 78% 56%)`, `hsl(${h2} 82% 46%)`, `hsl(${h3} 74% 62%)`];
}

/* Real Internet Archive popularity (item downloads/week/month) and the
   curated viral seed list. Nothing here is invented or estimated. */
export const viralTrackIds: string[] = Array.isArray((raw as { viralTrackIds?: unknown }).viralTrackIds)
  ? ((raw as { viralTrackIds: string[] }).viralTrackIds).filter((id) => trackMap.has(id))
  : [];

export const viralTracks: Track[] = viralTrackIds.map((id) => trackMap.get(id)!).filter(Boolean);

export function archiveDownloads(track: Track): number {
  return Math.max(0, track.popularity?.downloads || 0);
}

export const catalogStats = {
  albums: albums.length,
  tracks: tracks.length,
  artists: artists.length,
  builtAt: raw.builtAt as string,
};
