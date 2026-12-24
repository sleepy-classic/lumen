import { parseLicense } from './licenses';
import { streamUrl } from './catalog';
import type { Album, Track } from './types';

/* Live search against the Internet Archive audio collections. Only items with
   a Creative Commons or public domain licence are returned. Keyless, CORS-open. */

const SEARCH = 'https://archive.org/advancedsearch.php';
const META = 'https://archive.org/metadata/';
const ALLOWED_COLLECTIONS = '(collection:netlabels OR collection:audio_music OR collection:opensource_audio OR collection:etree)';

export interface ArchiveSearchResult {
  tracks: Track[];
  albums: Album[];
  total: number;
  error?: string;
}

interface SearchDoc {
  identifier: string;
  title?: string | string[];
  creator?: string | string[];
  licenseurl?: string;
  subject?: string | string[];
  date?: string;
}

interface MetaFile {
  name: string;
  format?: string;
  title?: string;
  artist?: string;
  album?: string;
  track?: string;
  length?: string;
  size?: string;
}

const cache = new Map<string, ArchiveSearchResult>();

function first(v: unknown): string {
  if (Array.isArray(v)) return String(v[0] ?? '');
  return v == null ? '' : String(v);
}

function parseLength(v: string | undefined): number {
  if (!v) return 0;
  const s = String(v).trim();
  if (s.includes(':')) {
    const p = s.split(':').map(Number);
    if (p.some((n) => Number.isNaN(n))) return 0;
    return p.reduce((a, n) => a * 60 + n, 0);
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function cleanTitle(name: string, title?: string): string {
  let s = (title && title !== 'None' ? title : name).replace(/\.(mp3|ogg|flac|m4a)$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^\d{1,2}[.\s_-]+(?=[A-Za-z(])/, '').replace(/^.+?\s[-–]\s\d{1,2}\s[-–]\s/, '');
  return s.trim();
}

function guessGenre(doc: SearchDoc, meta: Record<string, unknown>): string {
  const text = `${first(doc.subject)} ${first(meta.subject)} ${first(meta.genre)}`.toLowerCase();
  const map: Array<[RegExp, string]> = [
    [/jazz|swing|bebop/, 'Jazz'],
    [/classical|baroque|orchestra|symphon|piano|neoclassical/, 'Classical'],
    [/ambient|drone|chill|relax/, 'Ambient'],
    [/hip.?hop|beat|lo.?fi|trip.?hop/, 'Beats'],
    [/electronic|synth|techno|house|idm|electro/, 'Electronic'],
    [/live|concert/, 'Live'],
    [/folk|acoustic|singer/, 'Acoustic'],
    [/rock|metal|punk|indie/, 'Rock'],
  ];
  for (const [re, label] of map) if (re.test(text)) return label;
  return 'Archive';
}

async function fetchItem(doc: SearchDoc, signal?: AbortSignal): Promise<{ album: Album; tracks: Track[] } | null> {
  const lic = parseLicense(doc.licenseurl);
  if (!lic) return null;
  let m: { metadata?: Record<string, unknown>; files?: MetaFile[] };
  try {
    const res = await fetch(META + encodeURIComponent(doc.identifier), { signal });
    if (!res.ok) return null;
    m = await res.json();
  } catch {
    return null;
  }
  const md = m.metadata || {};
  const files = (m.files || []).filter(
    (f) => (f.format === 'VBR MP3' || (f.format === 'MP3' && !/64kb/i.test(f.name))) && /\.mp3$/i.test(f.name) && !/_64kb|_64\.mp3$/i.test(f.name),
  );
  if (!files.length) return null;
  const kept = files.slice(0, 8);
  const title = first(doc.title) || first(md.title) || doc.identifier;
  const artist = first(doc.creator) || first(md.creator) || 'Unknown artist';
  const yearMatch = String(first(md.date) || doc.date || '').match(/(19|20)\d{2}/);
  const year = yearMatch ? Number(yearMatch[0]) : undefined;
  const genre = guessGenre(doc, md);
  const album: Album = {
    id: doc.identifier,
    title: title.replace(/^(The )?/, ''),
    artist,
    genre,
    year,
    license: lic,
    cover: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
    sourceUrl: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
    description: first(md.description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240),
    trackCount: kept.length,
    duration: 0,
  };
  const tracks: Track[] = [];
  kept.forEach((f, i) => {
    const duration = Math.round(parseLength(f.length) * 100) / 100;
    const tTitle = cleanTitle(f.name, f.title);
    if (!duration || !tTitle) return;
    const track: Track = {
      id: `${doc.identifier}:${f.name}`,
      title: tTitle,
      artist: f.artist && f.artist !== 'None' ? f.artist : artist,
      albumArtist: artist,
      album: album.title,
      albumId: doc.identifier,
      genre,
      year,
      trackNo: Number(String(f.track || '').split('/')[0]) || i + 1,
      duration,
      size: Number(f.size) || 0,
      src: streamUrl(doc.identifier, f.name),
      license: lic,
      cover: album.cover,
      sourceUrl: album.sourceUrl,
      source: 'archive',
    };
    tracks.push(track);
    album.duration += duration;
  });
  if (!tracks.length) return null;
  album.trackCount = tracks.length;
  return { album, tracks };
}

export async function searchArchive(query: string, signal?: AbortSignal): Promise<ArchiveSearchResult> {
  const q = query.trim().slice(0, 80);
  if (q.length < 2) return { tracks: [], albums: [], total: 0 };
  const key = q.toLowerCase();
  const cached = cache.get(key);
  if (cached) return cached;
  const escaped = q.replace(/["\\]/g, ' ').replace(/[:()]/g, ' ').trim();
  if (!escaped) return { tracks: [], albums: [], total: 0 };
  const params = new URLSearchParams();
  params.set('q', `(${escaped}) AND mediatype:audio AND ${ALLOWED_COLLECTIONS} AND (licenseurl:*creativecommons.org* OR licenseurl:*publicdomain*)`);
  params.append('fl[]', 'identifier');
  params.append('fl[]', 'title');
  params.append('fl[]', 'creator');
  params.append('fl[]', 'licenseurl');
  params.append('fl[]', 'subject');
  params.append('fl[]', 'date');
  params.set('rows', '8');
  params.set('page', '1');
  params.set('output', 'json');
  params.append('sort[]', 'downloads desc');
  try {
    const res = await fetch(`${SEARCH}?${params.toString()}`, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = (await res.json()) as { response?: { numFound?: number; docs?: SearchDoc[] } };
    const docs = data.response?.docs || [];
    const total = data.response?.numFound || 0;
    const valid = docs.filter((d) => parseLicense(d.licenseurl));
    const items = await Promise.all(valid.slice(0, 5).map((d) => fetchItem(d, signal)));
    const albums: Album[] = [];
    const tracks: Track[] = [];
    for (const it of items) {
      if (!it) continue;
      albums.push(it.album);
      tracks.push(...it.tracks);
    }
    const result: ArchiveSearchResult = { tracks, albums, total };
    cache.set(key, result);
    return result;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return { tracks: [], albums: [], total: 0, error: 'network' };
  }
}

/** Optional Jamendo layer: only active when the owner adds a free client id. */
export async function searchJamendo(query: string, signal?: AbortSignal): Promise<Track[]> {
  const clientId = import.meta.env.VITE_JAMENDO_CLIENT_ID;
  if (!clientId || query.trim().length < 2) return [];
  try {
    const url = `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(clientId)}&format=json&limit=6&search=${encodeURIComponent(query)}&include=licenses&audioformat=mp32`;
    const res = await fetch(url, { signal });
    if (!res.ok) return [];
    const data = (await res.json()) as { results?: Array<Record<string, unknown>> };
    const out: Track[] = [];
    for (const r of data.results || []) {
      const licUrl = String(r.license_ccurl || '');
      const lic = parseLicense(licUrl);
      const audio = String(r.audio || '');
      if (!lic || !audio) continue;
      const artist = String(r.artist_name || 'Unknown artist');
      const albumId = `jamendo-${String(r.album_id || r.id)}`;
      out.push({
        id: `jamendo:${String(r.id)}`,
        title: String(r.name || 'Untitled'),
        artist,
        albumArtist: artist,
        album: String(r.album_name || 'Jamendo'),
        albumId,
        genre: 'Jamendo',
        year: Number(r.releasedate ? String(r.releasedate).slice(0, 4) : 0) || undefined,
        trackNo: 1,
        duration: Number(r.duration) || 0,
        size: 0,
        src: audio,
        license: lic,
        cover: String(r.album_image || r.image || ''),
        sourceUrl: String(r.shareurl || 'https://www.jamendo.com/'),
        source: 'jamendo',
      });
    }
    return out;
  } catch (e) {
    if ((e as Error)?.name === 'AbortError') throw e;
    return [];
  }
}
