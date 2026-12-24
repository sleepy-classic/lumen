/* Pure LRC and plain-lyrics parsing. No runtime imports, so Node tests can load this file directly. */
import type { LyricDoc, LyricLine, LrclibRecord } from './types';

const TIME_TAG = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;
const META_TAG = /^\[([a-zA-Z#]+):(.*)\]\s*$/;

export interface ParseLrcOptions {
  /** Extra shift in milliseconds (positive shows lyrics later). Added to the LRC [offset:] tag. */
  offsetMs?: number;
}

function fractionToSeconds(frac: string | undefined): number {
  if (!frac) return 0;
  if (frac.length === 1) return Number(frac) / 10;
  if (frac.length === 2) return Number(frac) / 100;
  return Number(frac.slice(0, 3)) / 1000;
}

/** Parses the `[offset:]` metadata value. Returns 0 when absent or invalid. */
export function parseLrcOffset(raw: string): number {
  for (const line of raw.split(/\r?\n/)) {
    const m = META_TAG.exec(line.trim());
    if (m && m[1].toLowerCase() === 'offset') {
      const n = Number(m[2].trim());
      return Number.isFinite(n) ? n : 0;
    }
  }
  return 0;
}

/**
 * Parses an LRC string into sorted lyric lines.
 * - Supports `[mm:ss]`, `[mm:ss.xx]`, `[mm:ss.xxx]`, `[mm:ss:xx]` and several tags on one line.
 * - Drops metadata tags and timed lines with empty text (they mark gaps).
 * - Applies the LRC `[offset:]` tag (positive = lyrics appear later) plus `opts.offsetMs`.
 */
export function parseLrc(raw: string, opts: ParseLrcOptions = {}): LyricLine[] {
  if (!raw || typeof raw !== 'string') return [];
  const shift = (parseLrcOffset(raw) + (opts.offsetMs || 0)) / 1000;
  const out: Array<LyricLine & { time: number }> = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    TIME_TAG.lastIndex = 0;
    const times: number[] = [];
    let lastEnd = 0;
    let m: RegExpExecArray | null;
    while ((m = TIME_TAG.exec(line)) !== null) {
      // Tags must sit at the start of the line (after whitespace) to count as timestamps.
      if (m.index !== lastEnd) break;
      lastEnd = m.index + m[0].length;
      const min = Number(m[1]);
      const sec = Number(m[2]);
      const seconds = min * 60 + sec + fractionToSeconds(m[3]);
      if (Number.isFinite(seconds)) times.push(Math.max(0, seconds - shift));
    }
    if (!times.length) continue;
    const text = line.slice(lastEnd).trim();
    if (!text) continue;
    for (const t of times) out.push({ time: t, text });
  }
  out.sort((a, b) => a.time - b.time);
  const seen = new Set<string>();
  const lines: LyricLine[] = [];
  for (const l of out) {
    const key = `${l.time.toFixed(3)}|${l.text}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lines.push({ time: l.time, text: l.text });
  }
  return lines;
}

/** Turns plain lyrics into lines with `time: null`. Empty lines are dropped. */
export function parsePlain(raw: string): LyricLine[] {
  if (!raw || typeof raw !== 'string') return [];
  const lines: LyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const text = rawLine.replace(/\s+$/, '').trim();
    if (text) lines.push({ time: null, text });
  }
  return lines;
}

/**
 * Builds the display document from one LRCLIB record.
 * Order of truth: synced lyrics, then plain lyrics, then the instrumental flag, then none.
 */
export function buildLyricDoc(rec: LrclibRecord): LyricDoc {
  const base: LyricDoc = {
    kind: 'none',
    lines: [],
    synced: false,
    instrumental: Boolean(rec.instrumental),
    provider: 'LRCLIB',
    providerId: typeof rec.id === 'number' ? rec.id : null,
    providerUrl: typeof rec.id === 'number' ? `https://lrclib.net/lyrics/${rec.id}` : null,
    trackName: rec.trackName || null,
    artistName: rec.artistName || null,
    duration: typeof rec.duration === 'number' ? rec.duration : null,
  };
  const synced = parseLrc(rec.syncedLyrics || '');
  if (synced.length) {
    return { ...base, kind: 'synced', lines: synced, synced: true };
  }
  const plain = parsePlain(rec.plainLyrics || '');
  if (plain.length) {
    return { ...base, kind: 'plain', lines: plain, synced: false };
  }
  if (base.instrumental) {
    return { ...base, kind: 'instrumental' };
  }
  return base;
}

/** True when the document has lines the user can read. */
export function hasReadableLyrics(doc: LyricDoc | null): boolean {
  return Boolean(doc && (doc.kind === 'synced' || doc.kind === 'plain') && doc.lines.length > 0);
}
