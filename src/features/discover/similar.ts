/**
 * Similar songs (same artist, tag or genre) and artist radio queues.
 * Pure functions over CatalogItem lists.
 */
import { detectGenreIds, findGenre, meaningfulTags } from './rules.ts';
import { normalizeText } from './text.ts';
import type { CatalogItem, RadioEntry, SimilarMatch, SimilarReason } from './types.ts';

export interface SimilarOptions {
  limit?: number;
  /** Minimum score. One shared tag scores 1.5, one shared genre scores 2, same artist scores 5. */
  minScore?: number;
}

const SAME_ARTIST_SCORE = 5;
const SHARED_TAG_SCORE = 1.5;
const MAX_TAGS_COUNTED = 4;
const SHARED_GENRE_SCORE = 2;
const MAX_GENRES_COUNTED = 2;

/**
 * Rank candidates that are similar to the seed: same artist, shared tags, or same genre.
 * The seed itself is always excluded. Candidates must already be allowed catalog items.
 */
export function computeSimilar(
  seed: CatalogItem,
  candidates: readonly CatalogItem[],
  opts: SimilarOptions = {},
): SimilarMatch[] {
  const limit = Math.max(1, Math.floor(opts.limit ?? 20));
  const minScore = opts.minScore ?? 1.5;
  const seedCreator = normalizeText(seed.creator);
  const seedTags = meaningfulTags(seed);
  const seedTagSet = new Set(seedTags);
  const seedGenres = detectGenreIds(seed);
  const seedGenreSet = new Set(seedGenres);

  const matches: SimilarMatch[] = [];
  const seen = new Set<string>([seed.identifier]);

  for (const candidate of candidates) {
    if (!candidate || seen.has(candidate.identifier)) continue;
    seen.add(candidate.identifier);

    let score = 0;
    const reasons: SimilarReason[] = [];
    const sharedTags: string[] = [];
    const sharedGenres: string[] = [];

    const candidateCreator = normalizeText(candidate.creator);
    if (seedCreator !== '' && candidateCreator !== '' && seedCreator === candidateCreator) {
      score += SAME_ARTIST_SCORE;
      reasons.push('same-artist');
    }

    const candidateTags = meaningfulTags(candidate);
    let tagScore = 0;
    for (const tag of candidateTags) {
      if (!seedTagSet.has(tag)) continue;
      sharedTags.push(tag);
      if (sharedTags.length <= MAX_TAGS_COUNTED) tagScore += SHARED_TAG_SCORE;
    }
    if (sharedTags.length > 0) {
      score += tagScore;
      reasons.push('shared-tag');
    }

    let genreScore = 0;
    for (const genreId of detectGenreIds(candidate)) {
      if (!seedGenreSet.has(genreId)) continue;
      sharedGenres.push(genreId);
      if (sharedGenres.length <= MAX_GENRES_COUNTED) genreScore += SHARED_GENRE_SCORE;
    }
    if (sharedGenres.length > 0) {
      score += genreScore;
      reasons.push('same-genre');
    }

    if (score < minScore) continue;
    matches.push({ item: candidate, score, reasons, sharedTags: sharedTags.slice(0, 6), sharedGenres });
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.item.downloads !== a.item.downloads) return b.item.downloads - a.item.downloads;
    return a.item.identifier.localeCompare(b.item.identifier);
  });
  return matches.slice(0, limit);
}

export interface RadioOptions {
  /** Total queue length including the seed. */
  size?: number;
}

export interface RadioQueue {
  entries: RadioEntry[];
  /** True when no similar item was found and the queue holds only the seed. */
  insufficient: boolean;
}

/**
 * Build an artist-radio queue from a seed and candidates:
 * seed first, then the best similar matches with same-artist and shared-tag/genre tracks interleaved.
 */
export function buildRadioQueue(seed: CatalogItem, candidates: readonly CatalogItem[], opts: RadioOptions = {}): RadioQueue {
  const size = Math.max(1, Math.floor(opts.size ?? 20));
  const matches = computeSimilar(seed, candidates, { limit: Math.max(100, size * 4) });
  const sameArtist = matches.filter((m) => m.reasons.includes('same-artist'));
  const others = matches.filter((m) => !m.reasons.includes('same-artist'));

  const entries: RadioEntry[] = [
    { item: seed, reason: 'seed', score: Number.POSITIVE_INFINITY, sharedTags: [], sharedGenres: [] },
  ];
  const used = new Set<string>([seed.identifier]);

  const push = (match: SimilarMatch | undefined): void => {
    if (!match || entries.length >= size || used.has(match.item.identifier)) return;
    used.add(match.item.identifier);
    const reason = match.reasons[0];
    entries.push({
      item: match.item,
      reason,
      score: match.score,
      sharedTags: match.sharedTags,
      sharedGenres: match.sharedGenres,
    });
  };

  let otherIndex = 0;
  let artistIndex = 0;
  while (entries.length < size && (otherIndex < others.length || artistIndex < sameArtist.length)) {
    push(others[otherIndex]);
    otherIndex += 1;
    push(sameArtist[artistIndex]);
    artistIndex += 1;
    if (entries.length < size) {
      push(others[otherIndex]);
      otherIndex += 1;
    }
  }

  return { entries, insufficient: entries.length === 1 };
}

/** Human label for a shared genre id (falls back to the id). */
export function genreLabel(genreId: string, lang: 'en' | 'de'): string {
  const genre = findGenre(genreId);
  if (!genre) return genreId;
  return lang === 'de' ? genre.labelDe : genre.labelEn;
}
