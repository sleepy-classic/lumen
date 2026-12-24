/** Text, time and async helpers for the discover module. Pure functions, no DOM. */

const WORD_RE = /[\p{L}\p{N}]+/gu;

/** Lowercase and remove diacritics so "fröhlich" matches "frohlich" and "Fräulein" matches "fraulein". */
export function stripDiacritics(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ø/g, 'o')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ł/g, 'l')
    .replace(/đ/g, 'd');
}

/** Folded tokens: lowercased, diacritics removed, only letters and digits. */
export function tokenize(input: string): string[] {
  return stripDiacritics(input).match(WORD_RE) ?? [];
}

/** Normalised text: folded tokens joined by single spaces. */
export function normalizeText(input: string): string {
  return tokenize(input).join(' ');
}

/** Lowercase tokens that keep diacritics. Use these for archive.org queries. */
export function tokenizeRaw(input: string): string[] {
  return input.normalize('NFC').toLowerCase().match(WORD_RE) ?? [];
}

/**
 * Folded text plus a map from each folded character index back to the original index.
 * Used to cut snippets out of the original (unfolded) text.
 */
export function foldWithMap(input: string): { folded: string; map: number[] } {
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const piece = stripDiacritics(input[i]);
    for (let j = 0; j < piece.length; j += 1) {
      folded += piece[j];
      map.push(i);
    }
  }
  return { folded, map };
}

/** Collapse whitespace and trim. */
export function cleanWhitespace(input: string): string {
  return input.replace(/\s+/g, ' ').trim();
}

/** Cut text to at most maxLength characters, adding an ellipsis when cut. */
export function truncate(input: string, maxLength: number): string {
  if (maxLength <= 0) return '';
  if (input.length <= maxLength) return input;
  if (maxLength === 1) return '…';
  return `${input.slice(0, maxLength - 1).trimEnd()}…`;
}

/**
 * Parse an Internet Archive `length` value into seconds.
 * Accepts "214.64", "259", "04:29", "1:02:03". Returns null for anything else.
 */
export function parseLengthToSeconds(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw !== 'string') return null;
  const text = raw.trim();
  if (text === '') return null;
  if (/^\d+(\.\d+)?$/.test(text)) {
    const value = Number(text);
    return Number.isFinite(value) && value >= 0 ? value : null;
  }
  const parts = text.split(':');
  if (parts.length === 2 || parts.length === 3) {
    if (!parts.every((p) => /^\d+$/.test(p))) return null;
    const nums = parts.map((p) => Number(p));
    if (parts.length === 2) {
      const [minutes, seconds] = nums;
      if (seconds >= 60) return null;
      return minutes * 60 + seconds;
    }
    const [hours, minutes, seconds] = nums;
    if (minutes >= 60 || seconds >= 60) return null;
    return hours * 3600 + minutes * 60 + seconds;
  }
  return null;
}

/** Format seconds as "m:ss" (or "h:mm:ss" for long items). Returns "" for null/invalid. */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const h = Math.floor(total / 3600);
  const ss = String(s).padStart(2, '0');
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${ss}`;
  return `${Math.floor(total / 60)}:${ss}`;
}

/** Format an integer with locale-aware grouping. */
export function formatCount(value: number | null | undefined, lang: 'en' | 'de' = 'en'): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '';
  return new Intl.NumberFormat(lang === 'de' ? 'de-DE' : 'en-US').format(Math.round(value));
}

/**
 * Return a short excerpt of `text` around the first occurrence of any search term.
 * Matching is case- and diacritic-insensitive. The excerpt comes from the original text.
 */
export function snippetAround(text: string, terms: readonly string[], radius = 70): string {
  const clean = cleanWhitespace(text);
  if (clean === '') return '';
  if (clean.length <= radius * 2) return clean;
  const { folded, map } = foldWithMap(clean);
  let hitStart = -1;
  let hitEnd = -1;
  for (const term of terms) {
    const needle = stripDiacritics(term).trim();
    if (needle === '') continue;
    const at = folded.indexOf(needle);
    if (at >= 0 && (hitStart === -1 || at < hitStart)) {
      hitStart = at;
      hitEnd = at + needle.length;
    }
  }
  if (hitStart === -1) return truncate(clean, radius * 2);
  const startFolded = Math.max(0, hitStart - radius);
  const endFolded = Math.min(folded.length, hitEnd + radius);
  const origStart = map[startFolded] ?? 0;
  const origEnd = (map[endFolded - 1] ?? clean.length - 1) + 1;
  const prefix = origStart > 0 ? '…' : '';
  const suffix = origEnd < clean.length ? '…' : '';
  return `${prefix}${clean.slice(origStart, origEnd).trim()}${suffix}`;
}

/**
 * Run `fn` over `items` with at most `limit` calls in flight. Results keep input order.
 * Rejects with the first error, after in-flight calls settle.
 */
export async function mapLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const size = Math.max(1, Math.min(Math.floor(limit) || 1, items.length || 1));
  const results = new Array<R>(items.length);
  let cursor = 0;
  let firstError: unknown = null;
  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      try {
        results[index] = await fn(items[index], index);
      } catch (error) {
        if (firstError === null) firstError = error;
        return;
      }
    }
  };
  await Promise.all(Array.from({ length: size }, () => worker()));
  if (firstError !== null) throw firstError;
  return results;
}

export interface Debounced<A extends unknown[]> {
  (...args: A): void;
  cancel(): void;
  flush(): void;
  pending(): boolean;
}

/** Debounce a void callback. Includes cancel/flush/pending for tests and teardown. */
export function debounce<A extends unknown[]>(fn: (...args: A) => void, waitMs: number): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastArgs: A | null = null;
  const run = (): void => {
    timer = null;
    if (lastArgs !== null) {
      const args = lastArgs;
      lastArgs = null;
      fn(...args);
    }
  };
  const wrapped = ((...args: A): void => {
    lastArgs = args;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, waitMs));
  }) as Debounced<A>;
  wrapped.cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
    lastArgs = null;
  };
  wrapped.flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      run();
    }
  };
  wrapped.pending = (): boolean => timer !== null;
  return wrapped;
}

/** Remove characters that have a special meaning in Lucene / archive.org queries inside a quoted phrase. */
export function sanitizePhrase(value: string): string {
  return value
    .replace(/["\\]/g, ' ')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Simple deterministic string hash (FNV-1a, 32 bit) for cache keys. */
export function hashString(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}
