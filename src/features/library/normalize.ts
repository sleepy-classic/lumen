// Text normalization used for search, smart rules, imports and duplicate detection.

const COMBINING_MARKS = /[\u0300-\u036f]/g;
const NON_WORD = /[^\p{L}\p{N}]+/gu;

function baseFold(value: string): string {
  return value
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/æ/g, 'ae')
    .replace(/œ/g, 'oe')
    .replace(/ø/g, 'o')
    .replace(/ł/g, 'l')
    .replace(/đ/g, 'd');
}

function compact(value: string): string {
  return value.replace(NON_WORD, ' ').trim();
}

/** Case-, accent- and punctuation-insensitive form used for matching and search. */
export function normalizeText(value: string): string {
  return compact(baseFold(value ?? ''));
}

/**
 * Title key for duplicate detection.
 * Drops bracketed suffixes such as "(Remastered 2011)" or "[Live]" and
 * "feat. ..." tails. Falls back to the full title when nothing remains.
 */
export function duplicateTitleKey(title: string): string {
  const folded = baseFold(title ?? '');
  const withoutBrackets = folded.replace(/[([{][^)\]}]*[)\]}]/g, ' ');
  const withoutFeat = withoutBrackets.replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/u, ' ');
  const key = compact(withoutFeat);
  return key || compact(folded);
}

/**
 * Artist key for duplicate detection.
 * Removes featured artists, treats "&" as "and" and drops a leading "the".
 */
export function duplicateArtistKey(artist: string): string {
  const folded = baseFold(artist ?? '');
  const withoutFeat = folded.replace(/\s(?:feat\.?|ft\.?|featuring)\s.*$/u, ' ');
  const withAnd = withoutFeat.replace(/&/g, ' and ');
  const key = compact(withAnd).replace(/^the\s+/, '');
  return key || compact(folded);
}

/** Combined duplicate key. Two tracks are duplicates when both parts match. */
export function duplicateKey(track: { title: string; artist: string }): string {
  return `${duplicateTitleKey(track.title)}\u0000${duplicateArtistKey(track.artist)}`;
}

/** True when every whitespace-separated word in the query occurs in the haystack. */
export function matchesSearch(haystack: string, query: string): boolean {
  const needle = normalizeText(query);
  if (!needle) return true;
  const hay = normalizeText(haystack);
  return needle.split(' ').every((word) => hay.includes(word));
}

/** Compares two free-text values without case or accents. */
export function sameText(a: string, b: string): boolean {
  return normalizeText(a) === normalizeText(b);
}

/** Stable 32-bit FNV-1a hash, returned as an unsigned integer. */
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Removes a file extension from a file name. */
export function stripExtension(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(0, dot) : base;
}

/** Returns the part after the last slash or backslash. */
export function baseName(fileName: string): string {
  return fileName.split(/[\\/]/).pop() ?? fileName;
}
