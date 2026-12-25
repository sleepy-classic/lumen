import { useSyncExternalStore } from 'react';
import { BASE_PATH } from './router';
import { streamUrl } from './catalog';
import type { Lang, License, Track } from './types';

/* Curated Live Music Archive concerts (public/shows.json). The file is fetched
   lazily after the first paint, so the main bundle and first load stay small.
   Audio streams straight from archive.org. Every show is a real etree item,
   shared with the band's permission; no Creative Commons claim is made. */

export interface RawShowTrack {
  no: number;
  title: string;
  file: string;
  dur: number;
  size: number;
  explicit?: boolean;
}

export interface RawShow {
  id: string;
  band: string;
  bandSlug: string;
  date: string;
  name: string;
  venue: string;
  city: string;
  source: string;
  sourceDetail: string;
  taper: string;
  uploader: string;
  downloads: number;
  url: string;
  policyUrl: string;
  tracks: RawShowTrack[];
}

export interface LiveBand {
  slug: string;
  name: string;
  legendary: boolean;
  policyUrl: string;
  showCount: number;
  trackCount: number;
  downloads: number;
}

export interface ShowsData {
  builtAt: string;
  licence: { code: string; name: string; url: string };
  source: string;
  bands: LiveBand[];
  shows: RawShow[];
}

export const LMA_LICENCE_NAME = "Live Music Archive recording, shared with the band's permission";

const state: { data: ShowsData | null; loading: boolean; error: boolean; version: number } = {
  data: null,
  loading: false,
  error: false,
  version: 0,
};
const listeners = new Set<() => void>();
let loadingPromise: Promise<ShowsData | null> | null = null;

export const showMap = new Map<string, RawShow>();
export const bandMap = new Map<string, LiveBand>();
export const liveTrackMap = new Map<string, Track>();
export const liveTracksByShow = new Map<string, Track[]>();

function makeTrack(show: RawShow, t: RawShowTrack): Track {
  const licence: License = { code: 'LMA', name: LMA_LICENCE_NAME, url: show.policyUrl || 'https://archive.org/details/etree' };
  return {
    id: `live:${show.id}:${t.file}`,
    title: t.title,
    artist: show.band,
    albumArtist: show.band,
    album: show.name,
    albumId: `live:${show.id}`,
    genre: 'Live',
    year: Number(show.date.slice(0, 4)) || undefined,
    trackNo: t.no,
    duration: t.dur,
    size: t.size,
    src: streamUrl(show.id, t.file),
    license: licence,
    cover: '',
    sourceUrl: show.url,
    source: 'archive',
    subtitle: `${show.venue}${show.city ? `, ${show.city}` : ''} · ${show.date}`,
    explicit: t.explicit === true ? true : undefined,
    showId: show.id,
  };
}

function index(data: ShowsData): void {
  showMap.clear();
  bandMap.clear();
  liveTrackMap.clear();
  liveTracksByShow.clear();
  for (const b of data.bands) bandMap.set(b.slug, b);
  for (const s of data.shows) {
    showMap.set(s.id, s);
    const list = s.tracks.map((t) => makeTrack(s, t));
    liveTracksByShow.set(s.id, list);
    for (const tr of list) liveTrackMap.set(tr.id, tr);
  }
}

export interface ShowsSnapshot {
  data: ShowsData | null;
  loading: boolean;
  error: boolean;
  version: number;
}

let snapshot: ShowsSnapshot = { data: null, loading: false, error: false, version: 0 };

function bump(): void {
  state.version += 1;
  snapshot = { data: state.data, loading: state.loading, error: state.error, version: state.version };
  listeners.forEach((l) => l());
}

export function getShowsData(): ShowsData | null {
  return state.data;
}

export function liveTrack(id: string | null | undefined): Track | undefined {
  if (!id || !id.startsWith('live:')) return undefined;
  return liveTrackMap.get(id);
}

/** Loads public/shows.json once. Safe to call from anywhere; failures stay quiet. */
export function loadShows(): Promise<ShowsData | null> {
  if (state.data) return Promise.resolve(state.data);
  if (loadingPromise) return loadingPromise;
  state.loading = true;
  bump();
  loadingPromise = fetch(`${BASE_PATH}/shows.json`)
    .then((res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.json() as Promise<ShowsData>;
    })
    .then((json) => {
      if (!json || !Array.isArray(json.shows) || !Array.isArray(json.bands)) throw new Error('bad shows file');
      index(json);
      state.data = json;
      state.loading = false;
      state.error = false;
      loadingPromise = null;
      bump();
      return json;
    })
    .catch(() => {
      state.loading = false;
      state.error = true;
      loadingPromise = null;
      bump();
      return null;
    });
  return loadingPromise;
}

export interface ShowsSnapshotUnused {
  data: ShowsData | null;
  loading: boolean;
  error: boolean;
  version: number;
}

export function useShows(): ShowsSnapshot {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => {
        listeners.delete(cb);
      };
    },
    () => snapshot,
    () => snapshot,
  );
}

/** Starts the lazy load after the first paint so the home hero paints first. */
export function scheduleShowsLoad(): void {
  if (typeof window === 'undefined' || state.data || loadingPromise) return;
  const kick = () => {
    void loadShows();
  };
  if (document.readyState === 'complete') {
    requestAnimationFrame(() => requestAnimationFrame(kick));
  } else {
    window.addEventListener('load', () => requestAnimationFrame(() => requestAnimationFrame(kick)), { once: true });
  }
}

export function liveTrackList(show: RawShow): Track[] {
  return liveTracksByShow.get(show.id) || [];
}

export function formatShowDate(date: string, lang: Lang): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || '');
  if (!m) return date || '';
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  try {
    return new Intl.DateTimeFormat(lang === 'de' ? 'de-DE' : 'en-US', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(d);
  } catch {
    return date;
  }
}

export function fmtLiveDuration(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h} h ${m} min`;
  return `${m} min`;
}

export function showDuration(show: RawShow): number {
  return show.tracks.reduce((a, t) => a + t.dur, 0);
}

export function sourceLabel(source: string): string {
  if (source === 'SBD') return 'SBD';
  if (source === 'Matrix') return 'Matrix';
  if (source === 'FM') return 'FM';
  if (source === 'AUD') return 'AUD';
  return source || 'Live';
}

export function sourceLong(source: string, lang: Lang): string {
  const de = lang === 'de';
  if (source === 'SBD') return de ? 'Soundboard' : 'Soundboard';
  if (source === 'Matrix') return de ? 'Matrix (Soundboard + Publikum)' : 'Matrix (soundboard + audience)';
  if (source === 'FM') return de ? 'Radioübertragung' : 'FM broadcast';
  if (source === 'AUD') return de ? 'Publikumsaufnahme' : 'Audience recording';
  return de ? 'Live-Aufnahme' : 'Live recording';
}

export function showsForBand(slug: string): RawShow[] {
  if (!state.data) return [];
  return state.data.shows.filter((s) => s.bandSlug === slug).sort((a, b) => b.date.localeCompare(a.date) || b.downloads - a.downloads);
}

export interface LiveSearchResult {
  bands: LiveBand[];
  shows: RawShow[];
  tracks: Array<{ show: RawShow; track: RawShowTrack }>;
}

function norm(s: string): string {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
}

const ALIASES: Record<string, string[]> = {
  oar: ['o a r', 'of a revolution', 'oar'],
  'string-cheese-incident': ['string cheese incident', 'string cheese', 'sci'],
  'disco-biscuits': ['disco biscuits', 'tDB'],
  'umphreys-mcgee': ['umphreys mcgee', 'umphreys', 'um'],
  'grateful-dead': ['grateful dead', 'dead'],
  'dead-and-company': ['dead and company', 'dead company'],
  'trail-of-dead': ['trail of dead', 'and you will know us by the trail of dead'],
};

/** Local search across the concert catalog. Empty query returns no rows. */
export function searchLive(query: string): LiveSearchResult {
  const q = norm(query);
  const empty: LiveSearchResult = { bands: [], shows: [], tracks: [] };
  if (!state.data || q.length < 2) return empty;
  const tokens = q.split(' ').filter((t) => t.length >= 2);
  const hay = (s: string) => ` ${norm(s)} `;
  const matches = (text: string) => {
    const h = hay(text);
    return tokens.length > 0 && tokens.every((t) => h.includes(` ${t}`) || norm(text).includes(t));
  };
  const bands = state.data.bands.filter((b) => {
    const names = [b.name, ...(ALIASES[b.slug] || [])];
    return matches(b.name) || names.some((n) => matches(n));
  });
  const bandSlugs = new Set(bands.map((b) => b.slug));
  const shows = state.data.shows.filter((s) => bandSlugs.has(s.bandSlug) || matches(`${s.band} ${s.venue} ${s.city} ${s.date} ${s.name}`));
  const tracks: LiveSearchResult['tracks'] = [];
  if (shows.length < 6) {
    for (const s of state.data.shows) {
      for (const t of s.tracks) {
        if (matches(t.title) && !tracks.some((x) => x.show.id === s.id && x.track.file === t.file)) {
          tracks.push({ show: s, track: t });
          if (tracks.length >= 8) break;
        }
      }
      if (tracks.length >= 8) break;
    }
  }
  shows.sort((a, b) => Number(bandSlugs.has(b.bandSlug)) - Number(bandSlugs.has(a.bandSlug)) || b.downloads - a.downloads);
  return { bands, shows: shows.slice(0, 12), tracks: tracks.slice(0, 6) };
}
