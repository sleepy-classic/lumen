/* Pure matching and scoring for LRCLIB candidates. No runtime imports. */
import type { LrclibRecord } from './types';

export interface LyricsQuery {
  title: string;
  artist: string;
  album?: string;
  duration: number;
}

/** Lowercase, strip diacritics, bracketed notes and punctuation, collapse whitespace. */
export function normalizeName(value: string): string {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\((?:[^()]*)\)|\[[^\]]*\]/g, ' ')
    .replace(/\b(?:feat|ft|featuring)\.?\s+.+$/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokens(value: string): string[] {
  return normalizeName(value).split(' ').filter(Boolean);
}

function tokenOverlap(a: string, b: string): number {
  const ta = new Set(tokens(a));
  const tb = new Set(tokens(b));
  if (!ta.size || !tb.size) return 0;
  let common = 0;
  for (const t of ta) if (tb.has(t)) common++;
  return common / Math.max(ta.size, tb.size);
}

/** 1 for an exact title, 0.8 for a clear containment, 0.6 for strong token overlap, else 0. */
export function titleScore(candidate: string, wanted: string): number {
  const a = normalizeName(candidate);
  const b = normalizeName(wanted);
  if (!a || !b) return 0;
  if (a === b) return 1;
  const shorter = a.length < b.length ? a : b;
  const longer = a.length < b.length ? b : a;
  if (shorter.length >= 4 && longer.includes(shorter)) return 0.8;
  const overlap = tokenOverlap(a, b);
  if (overlap >= 0.66) return 0.6;
  return 0;
}

/** 1 for an exact artist, 0.7 for containment, 0.5 for strong token overlap, else 0. */
export function artistScore(candidate: string, wanted: string): number {
  const a = normalizeName(candidate);
  const b = normalizeName(wanted);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length >= 3 && b.length >= 3 && (a.includes(b) || b.includes(a))) return 0.7;
  if (tokenOverlap(a, b) >= 0.66) return 0.5;
  return 0;
}

/** 1 within 3 s, 0.6 within 8 s, 0.25 within 15 s, else 0 (rejected). */
export function durationScore(candidate: number | undefined, wanted: number): number {
  if (typeof candidate !== 'number' || !Number.isFinite(candidate) || !Number.isFinite(wanted)) return 0;
  const delta = Math.abs(candidate - wanted);
  if (delta <= 3) return 1;
  if (delta <= 8) return 0.6;
  if (delta <= 15) return 0.25;
  return 0;
}

export function scoreCandidate(rec: LrclibRecord, q: LyricsQuery): number {
  const t = titleScore(rec.trackName || rec.name || '', q.title);
  if (t < 0.6) return 0;
  const a = artistScore(rec.artistName || '', q.artist);
  if (a < 0.5) return 0;
  const d = durationScore(rec.duration, q.duration);
  if (d === 0) return 0;
  let score = t * 0.45 + a * 0.25 + d * 0.3;
  // Prefer a record that actually carries lyrics over an instrumental flag on a tie.
  if (rec.syncedLyrics && rec.syncedLyrics.trim()) score += 0.03;
  else if (rec.plainLyrics && rec.plainLyrics.trim()) score += 0.02;
  return score;
}

/** Highest scoring candidate above the threshold, or null. */
export function selectBestCandidate(list: LrclibRecord[], q: LyricsQuery, threshold = 0.6): LrclibRecord | null {
  let best: LrclibRecord | null = null;
  let bestScore = threshold;
  for (const rec of list || []) {
    const s = scoreCandidate(rec, q);
    if (s > bestScore) {
      best = rec;
      bestScore = s;
    }
  }
  return best;
}

export function buildGetUrl(base: string, q: LyricsQuery): string {
  const u = new URL(`${base.replace(/\/$/, '')}/get`);
  u.searchParams.set('artist_name', q.artist);
  u.searchParams.set('track_name', q.title);
  if (q.album) u.searchParams.set('album_name', q.album);
  u.searchParams.set('duration', String(Math.round(q.duration)));
  return u.toString();
}

export function buildSearchUrl(base: string, q: LyricsQuery, mode: 'fields' | 'q' = 'fields'): string {
  const u = new URL(`${base.replace(/\/$/, '')}/search`);
  if (mode === 'fields') {
    u.searchParams.set('track_name', q.title);
    u.searchParams.set('artist_name', q.artist);
  } else {
    u.searchParams.set('q', `${q.title} ${q.artist}`.trim());
  }
  return u.toString();
}
