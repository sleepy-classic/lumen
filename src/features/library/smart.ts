// Smart playlist rules: validation, matching and resolution.

import type {
  Playlist,
  SmartRule,
  SmartRules,
  SortOption,
  Track,
  TrackQuery,
  TrackSortKey,
  TrackStats,
} from './types.ts';
import { DAY_MS } from './dates.ts';
import { normalizeText } from './normalize.ts';
import { selectTracks, type TrackStatsLookup } from './sortFilter.ts';

export const MAX_SMART_RULES = 12;

export interface SmartValidationError {
  /** Index of the rule that failed, or null when the whole rule set is wrong. */
  ruleIndex: number | null;
  /** i18n key that describes the problem. */
  key: string;
}

const TEXT_OPS = ['is', 'contains', 'notContains'] as const;
const NUMBER_OPS = ['eq', 'gte', 'lte', 'between'] as const;
const DATE_OPS = ['inLastDays', 'olderThanDays', 'between'] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isInteger(value: unknown): value is number {
  return isFiniteNumber(value) && Number.isInteger(value);
}

function isValidYear(value: unknown): value is number {
  return isInteger(value) && value >= 1000 && value <= 9999;
}

/** Checks an untrusted rule set (from a form or imported JSON). Returns all problems found. */
export function validateSmartRules(rules: unknown): SmartValidationError[] {
  const errors: SmartValidationError[] = [];
  if (!isRecord(rules)) {
    return [{ ruleIndex: null, key: 'smart.error.emptyRules' }];
  }
  if (rules.match !== 'all' && rules.match !== 'any') {
    errors.push({ ruleIndex: null, key: 'smart.error.match' });
  }
  const list = rules.rules;
  if (!Array.isArray(list)) {
    errors.push({ ruleIndex: null, key: 'smart.error.emptyRules' });
    return errors;
  }
  if (list.length === 0) {
    errors.push({ ruleIndex: null, key: 'smart.error.emptyRules' });
  }
  if (list.length > MAX_SMART_RULES) {
    errors.push({ ruleIndex: null, key: 'smart.error.tooManyRules' });
  }
  if (rules.limit !== undefined && rules.limit !== null) {
    if (!isInteger(rules.limit) || rules.limit < 1) {
      errors.push({ ruleIndex: null, key: 'smart.error.limit' });
    }
  }

  list.forEach((rule, index) => {
    if (!isRecord(rule)) {
      errors.push({ ruleIndex: index, key: 'smart.error.op' });
      return;
    }
    const field = rule.field;
    const op = rule.op;
    switch (field) {
      case 'genre':
      case 'artist': {
        if (typeof op !== 'string' || !(TEXT_OPS as readonly string[]).includes(op)) {
          errors.push({ ruleIndex: index, key: 'smart.error.op' });
        }
        if (typeof rule.value !== 'string' || rule.value.trim() === '') {
          errors.push({ ruleIndex: index, key: 'smart.error.textValue' });
        }
        break;
      }
      case 'year': {
        if (typeof op !== 'string' || !(NUMBER_OPS as readonly string[]).includes(op)) {
          errors.push({ ruleIndex: index, key: 'smart.error.op' });
          break;
        }
        if (!isValidYear(rule.value)) {
          errors.push({ ruleIndex: index, key: 'smart.error.year' });
        }
        if (op === 'between') {
          if (!isValidYear(rule.value2)) {
            errors.push({ ruleIndex: index, key: 'smart.error.year' });
          } else if (isValidYear(rule.value) && rule.value2 < rule.value) {
            errors.push({ ruleIndex: index, key: 'smart.error.range' });
          }
        }
        break;
      }
      case 'liked': {
        if (typeof rule.value !== 'boolean') {
          errors.push({ ruleIndex: index, key: 'smart.error.value' });
        }
        break;
      }
      case 'playedCount': {
        if (typeof op !== 'string' || !(NUMBER_OPS as readonly string[]).includes(op)) {
          errors.push({ ruleIndex: index, key: 'smart.error.op' });
          break;
        }
        if (!isFiniteNumber(rule.value) || rule.value < 0) {
          errors.push({ ruleIndex: index, key: 'smart.error.numberValue' });
        }
        if (op === 'between') {
          if (!isFiniteNumber(rule.value2) || rule.value2 < 0) {
            errors.push({ ruleIndex: index, key: 'smart.error.numberValue' });
          } else if (isFiniteNumber(rule.value) && rule.value >= 0 && rule.value2 < rule.value) {
            errors.push({ ruleIndex: index, key: 'smart.error.range' });
          }
        }
        break;
      }
      case 'addedDate': {
        if (typeof op !== 'string' || !(DATE_OPS as readonly string[]).includes(op)) {
          errors.push({ ruleIndex: index, key: 'smart.error.op' });
          break;
        }
        if (op === 'inLastDays' || op === 'olderThanDays') {
          if (!isInteger(rule.value) || rule.value < 1) {
            errors.push({ ruleIndex: index, key: 'smart.error.days' });
          }
        } else {
          if (!isFiniteNumber(rule.value) || rule.value < 0) {
            errors.push({ ruleIndex: index, key: 'smart.error.numberValue' });
          }
          if (!isFiniteNumber(rule.value2) || rule.value2 < 0) {
            errors.push({ ruleIndex: index, key: 'smart.error.numberValue' });
          } else if (isFiniteNumber(rule.value) && rule.value >= 0 && rule.value2 < rule.value) {
            errors.push({ ruleIndex: index, key: 'smart.error.range' });
          }
        }
        break;
      }
      default:
        errors.push({ ruleIndex: index, key: 'smart.error.op' });
    }
  });

  return errors;
}

function compareNumber(value: number, op: string, target: number, target2: number | undefined): boolean {
  switch (op) {
    case 'eq':
      return value === target;
    case 'gte':
      return value >= target;
    case 'lte':
      return value <= target;
    case 'between':
      return value >= target && value <= (target2 ?? target);
    default:
      return false;
  }
}

function matchesTextRule(trackValue: string, op: string, ruleValue: string): boolean {
  const hay = normalizeText(trackValue);
  const needle = normalizeText(ruleValue);
  switch (op) {
    case 'is':
      return hay === needle;
    case 'contains':
      return needle.length > 0 && hay.includes(needle);
    case 'notContains':
      return needle.length > 0 && !hay.includes(needle);
    default:
      return false;
  }
}

/** Tests one rule against one track. `now` is needed for relative added-date rules. */
export function matchesSmartRule(
  rule: SmartRule,
  track: Track,
  stats: TrackStats,
  now: number,
): boolean {
  switch (rule.field) {
    case 'genre':
      return matchesTextRule(track.genre, rule.op, rule.value);
    case 'artist':
      return matchesTextRule(track.artist, rule.op, rule.value);
    case 'year': {
      if (track.year === null) return false;
      return compareNumber(track.year, rule.op, rule.value, rule.value2);
    }
    case 'liked':
      return rule.value ? track.likedAt !== null : track.likedAt === null;
    case 'playedCount':
      return compareNumber(stats.playedCount, rule.op, rule.value, rule.value2);
    case 'addedDate': {
      switch (rule.op) {
        case 'inLastDays':
          return track.addedAt >= now - rule.value * DAY_MS;
        case 'olderThanDays':
          return track.addedAt < now - rule.value * DAY_MS;
        case 'between':
          return track.addedAt >= rule.value && track.addedAt <= (rule.value2 ?? rule.value);
        default:
          return false;
      }
    }
    default:
      return false;
  }
}

/** Returns the tracks that match the rule set, in input order. An empty rule set matches nothing. */
export function evaluateSmartRules(
  rules: SmartRules | null | undefined,
  tracks: readonly Track[],
  getStats: TrackStatsLookup,
  now: number,
): Track[] {
  if (!rules || !Array.isArray(rules.rules) || rules.rules.length === 0) return [];
  const matchAll = rules.match !== 'any';
  return tracks.filter((track) => {
    const stats = getStats(track.id);
    if (matchAll) {
      return rules.rules.every((rule) => matchesSmartRule(rule, track, stats, now));
    }
    return rules.rules.some((rule) => matchesSmartRule(rule, track, stats, now));
  });
}

export interface ResolveSmartOptions {
  query?: TrackQuery;
  sort?: SortOption<TrackSortKey>;
  explicitFilter: boolean;
}

/**
 * Full smart playlist resolution used by previews and playlist views:
 * rules -> explicit filter and query filter -> sort (title ascending by default) -> limit.
 */
export function resolveSmartTracks(
  rules: SmartRules,
  tracks: readonly Track[],
  options: ResolveSmartOptions,
  getStats: TrackStatsLookup,
  now: number,
): Track[] {
  const matched = evaluateSmartRules(rules, tracks, getStats, now);
  const sort = options.sort ?? { key: 'title', direction: 'asc' };
  const selected = selectTracks(
    matched,
    { query: options.query, sort, explicitFilter: options.explicitFilter },
    getStats,
    now,
  );
  const limit = typeof rules.limit === 'number' && Number.isFinite(rules.limit) ? Math.max(0, Math.floor(rules.limit)) : null;
  return limit === null ? selected : selected.slice(0, limit);
}

/** Builds a smart playlist record. Pure so tests can call it directly. */
export function createSmartPlaylistRecord(input: {
  id: string;
  name: string;
  description: string;
  rules: SmartRules;
  folderId: string | null;
  cover?: Playlist['cover'];
  order: number;
  now: number;
}): Playlist {
  return {
    id: input.id,
    name: input.name,
    description: input.description,
    kind: 'smart',
    trackIds: [],
    smartRules: input.rules,
    folderId: input.folderId,
    cover: input.cover ?? { kind: 'none' },
    pinnedAt: null,
    order: input.order,
    createdAt: input.now,
    updatedAt: input.now,
    deletedAt: null,
  };
}
