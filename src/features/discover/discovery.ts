/**
 * Feed query builders and local rule ranking for genre pages, mood pages,
 * country/collection charts and mixes. All queries stay inside the free catalog.
 */
import { CATALOG_BASE_QUERY } from './archive.ts';
import {
  findCollection,
  findCountry,
  findGenre,
  findMix,
  findMood,
  matchedTerms,
  matchesMood,
  subjectClause,
} from './rules.ts';
import type { CatalogItem } from './types.ts';

export const NEW_RELEASE_WINDOW_DAYS = 365;

/** Archive date (YYYY-MM-DD, UTC) for a timestamp. */
export function isoDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function genreQuery(genreId: string): string {
  const genre = findGenre(genreId);
  if (!genre) throw new RangeError(`Unknown genre: ${genreId}`);
  return `${CATALOG_BASE_QUERY} AND ${subjectClause(genre.subjects)}`;
}

export function moodQuery(moodId: string): string {
  const mood = findMood(moodId);
  if (!mood) throw new RangeError(`Unknown mood: ${moodId}`);
  return `${CATALOG_BASE_QUERY} AND ${subjectClause(mood.subjects)}`;
}

export function collectionQuery(collectionId: string): string {
  const collection = findCollection(collectionId);
  if (!collection) throw new RangeError(`Unknown collection: ${collectionId}`);
  return `${CATALOG_BASE_QUERY} AND collection:(${collection.id})`;
}

export function countryQuery(countryId: string): string {
  const country = findCountry(countryId);
  if (!country) throw new RangeError(`Unknown country: ${countryId}`);
  return `${CATALOG_BASE_QUERY} AND ${subjectClause(country.subjects)}`;
}

export function mixQuery(mixId: string): string {
  const mix = findMix(mixId);
  if (!mix) throw new RangeError(`Unknown mix: ${mixId}`);
  return `${CATALOG_BASE_QUERY} AND ${subjectClause(mix.include)} AND NOT ${subjectClause(mix.exclude)}`;
}

/** New releases: items whose release date lies in the last 365 days (future dates excluded). */
export function newReleasesQuery(nowMs: number): string {
  const end = isoDay(nowMs);
  const start = isoDay(nowMs - NEW_RELEASE_WINDOW_DAYS * 86400000);
  return `${CATALOG_BASE_QUERY} AND date:[${start} TO ${end}]`;
}

export interface LocalRuleResult {
  items: CatalogItem[];
  /** Number of indexed items that matched before the limit was applied. */
  matched: number;
}

function rankLocal(items: readonly CatalogItem[], scorer: (item: CatalogItem) => number, limit: number): LocalRuleResult {
  const scored: { item: CatalogItem; score: number }[] = [];
  for (const item of items) {
    const score = scorer(item);
    if (score > 0) scored.push({ item, score });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.item.downloads !== a.item.downloads) return b.item.downloads - a.item.downloads;
    return a.item.identifier.localeCompare(b.item.identifier);
  });
  return { items: scored.slice(0, Math.max(1, limit)).map((s) => s.item), matched: scored.length };
}

export function localGenreItems(items: readonly CatalogItem[], genreId: string, limit = 30): LocalRuleResult {
  const genre = findGenre(genreId);
  if (!genre) throw new RangeError(`Unknown genre: ${genreId}`);
  return rankLocal(items, (item) => matchedTerms(item, genre.subjects).length, limit);
}

export function localMoodItems(items: readonly CatalogItem[], moodId: string, limit = 30): LocalRuleResult {
  const mood = findMood(moodId);
  if (!mood) throw new RangeError(`Unknown mood: ${moodId}`);
  return rankLocal(
    items,
    (item) => {
      if (!matchesMood(item, moodId)) return 0;
      return (
        matchedTerms(item, mood.subjects, { includeDescription: true }).length * 2 +
        matchedTerms(item, mood.keywords, { includeDescription: true }).length
      );
    },
    limit,
  );
}

export function localMixItems(items: readonly CatalogItem[], mixId: string, limit = 30): LocalRuleResult {
  const mix = findMix(mixId);
  if (!mix) throw new RangeError(`Unknown mix: ${mixId}`);
  return rankLocal(
    items,
    (item) => {
      if (matchedTerms(item, mix.exclude, { includeDescription: true }).length > 0) return 0;
      return matchedTerms(item, mix.include, { includeDescription: true }).length;
    },
    limit,
  );
}
