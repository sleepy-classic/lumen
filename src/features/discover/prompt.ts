/**
 * "Playlist from a text prompt" as a deterministic keyword rule engine.
 * There is no AI and no language model: words are mapped to a fixed list of
 * genres, moods, activities, countries, decades and tags. Unknown words are reported.
 */
import { CATALOG_BASE_QUERY } from './archive.ts';
import {
  COUNTRIES,
  GENRES,
  MIXES,
  MOODS,
  matchedTerms,
  matchesGenre,
  matchesMix,
  matchesMood,
  subjectClause,
} from './rules.ts';
import { tokenize } from './text.ts';
import type { CatalogItem, ParsedPrompt, PromptCategory, PromptRule } from './types.ts';

const RULES = new Map<string, PromptRule>();
const PHRASE_INDEX = new Map<string, { tokens: string[]; key: string }[]>();
const SEEN_PHRASES = new Set<string>();

function ruleKey(category: PromptCategory, id: string): string {
  return `${category}:${id}`;
}

function addRule(rule: PromptRule): PromptRule {
  RULES.set(ruleKey(rule.category, rule.id), rule);
  return rule;
}

function addAlias(category: PromptCategory, id: string, phrase: string): void {
  const tokens = tokenize(phrase);
  if (tokens.length === 0 || tokens.length > 3) return;
  const key = ruleKey(category, id);
  const dedupe = `${key}|${tokens.join(' ')}`;
  if (SEEN_PHRASES.has(dedupe)) return;
  SEEN_PHRASES.add(dedupe);
  const first = tokens[0];
  const list = PHRASE_INDEX.get(first) ?? [];
  list.push({ tokens, key });
  PHRASE_INDEX.set(first, list);
}

/* ----------------------------- genres ----------------------------- */

const GENRE_EXTRA: Record<string, string[]> = {
  rock: ['rock'],
  pop: ['pop'],
  jazz: ['jazz'],
  blues: ['blues'],
  classical: ['classical', 'klassik', 'klassisch'],
  electronic: ['electronic', 'elektronisch', 'elektro', 'electronica', 'edm'],
  'hip-hop': ['hip hop', 'hiphop', 'rap'],
  folk: ['folk', 'volksmusik'],
  ambient: ['ambient'],
  punk: ['punk'],
  metal: ['metal'],
  reggae: ['reggae'],
  country: ['country', 'bluegrass'],
  world: ['world', 'world music', 'weltmusik', 'latin'],
  soundtrack: ['soundtrack', 'filmmusik', 'film score'],
  experimental: ['experimental', 'experimentell', 'avant garde'],
};

for (const genre of GENRES) {
  addRule({
    category: 'genre',
    id: genre.id,
    labelEn: genre.labelEn,
    labelDe: genre.labelDe,
    clause: subjectClause(genre.subjects),
    test: (item) => matchesGenre(item, genre.id),
  });
  for (const phrase of [genre.labelEn, genre.labelDe, ...(GENRE_EXTRA[genre.id] ?? [])]) {
    addAlias('genre', genre.id, phrase);
  }
}

/* ------------------------------ moods ----------------------------- */

const MOOD_EXTRA: Record<string, string[]> = {
  calm: ['calm', 'relax', 'relaxing', 'relaxed', 'chill', 'chillout', 'chill out', 'ruhig', 'entspannt', 'entspannen', 'entspannung'],
  happy: ['happy', 'upbeat', 'cheerful', 'fröhlich', 'glücklich', 'gut gelaunt', 'sonnig'],
  energetic: ['energetic', 'energy', 'energisch', 'energiegeladen', 'power', 'party', 'dance', 'danceable', 'tanzbar', 'tanzen'],
  focused: ['focused', 'focus', 'concentration', 'konzentration', 'fokus', 'fokussiert'],
  romantic: ['romantic', 'romance', 'love', 'romantisch', 'liebe', 'verliebt'],
  sad: ['sad', 'melancholy', 'melancholic', 'traurig', 'melancholisch', 'depri'],
  dark: ['dark', 'düster', 'dunkel', 'gruselig', 'horror'],
  dreamy: ['dreamy', 'dream', 'verträumt', 'traum', 'träume', 'träumen', 'ätherisch'],
};

for (const mood of MOODS) {
  addRule({
    category: 'mood',
    id: mood.id,
    labelEn: mood.labelEn,
    labelDe: mood.labelDe,
    clause: subjectClause(mood.subjects),
    test: (item) => matchesMood(item, mood.id),
  });
  for (const phrase of [mood.labelEn, mood.labelDe, ...(MOOD_EXTRA[mood.id] ?? [])]) {
    addAlias('mood', mood.id, phrase);
  }
}

/* --------------------------- activities --------------------------- */

const ACTIVITY_EXTRA: Record<string, string[]> = {
  workout: ['workout', 'work out', 'fitness', 'gym', 'sport', 'training', 'running', 'joggen'],
  study: ['study', 'studying', 'lernen', 'lern', 'lesen', 'reading'],
  sleep: ['sleep', 'sleeping', 'schlaf', 'schlafen', 'einschlafen', 'bedtime', 'müde', 'schlaflied', 'lullaby'],
};

for (const mix of MIXES) {
  addRule({
    category: 'activity',
    id: mix.id,
    labelEn: mix.labelEn,
    labelDe: mix.labelDe,
    clause: `(${subjectClause(mix.include)} AND NOT ${subjectClause(mix.exclude)})`,
    negatedClause: subjectClause(mix.include),
    test: (item) => matchesMix(item, mix.id),
  });
  for (const phrase of [mix.labelEn, mix.labelDe, ...(ACTIVITY_EXTRA[mix.id] ?? [])]) {
    addAlias('activity', mix.id, phrase);
  }
}

/* ---------------------------- countries --------------------------- */

for (const country of COUNTRIES) {
  addRule({
    category: 'country',
    id: country.id,
    labelEn: country.labelEn,
    labelDe: country.labelDe,
    clause: subjectClause(country.subjects),
    test: (item) => matchedTerms(item, country.subjects).length > 0,
  });
  const phrases = [country.labelEn, country.labelDe, country.id.replace(/-/g, ' '), ...country.subjects];
  for (const phrase of phrases) addAlias('country', country.id, phrase);
}

/* ----------------------------- decades ---------------------------- */

const DECADES: { start: number; labelEn: string; labelDe: string; phrases: string[] }[] = [
  { start: 1960, labelEn: '1960s', labelDe: '1960er', phrases: ['60s', '60er', 'sixties', '1960s', '1960er'] },
  { start: 1970, labelEn: '1970s', labelDe: '1970er', phrases: ['70s', '70er', 'seventies', '1970s', '1970er'] },
  { start: 1980, labelEn: '1980s', labelDe: '1980er', phrases: ['80s', '80er', 'eighties', '1980s', '1980er'] },
  { start: 1990, labelEn: '1990s', labelDe: '1990er', phrases: ['90s', '90er', 'nineties', '1990s', '1990er'] },
  { start: 2000, labelEn: '2000s', labelDe: '2000er', phrases: ['2000s', '2000er', '00s', 'noughties'] },
  { start: 2010, labelEn: '2010s', labelDe: '2010er', phrases: ['2010s', '2010er', '10s'] },
  { start: 2020, labelEn: '2020s', labelDe: '2020er', phrases: ['2020s', '2020er', '20s'] },
];

for (const decade of DECADES) {
  const end = decade.start + 9;
  addRule({
    category: 'decade',
    id: `${decade.start}s`,
    labelEn: decade.labelEn,
    labelDe: decade.labelDe,
    clause: `date:[${decade.start}-01-01 TO ${end}-12-31]`,
    test: (item) => {
      if (!item.date) return false;
      const year = Number(item.date.slice(0, 4));
      return Number.isFinite(year) && year >= decade.start && year <= end;
    },
  });
  for (const phrase of [decade.labelEn, decade.labelDe, ...decade.phrases]) addAlias('decade', `${decade.start}s`, phrase);
}

/* ------------------------------ tags ------------------------------ */

const TAG_DEFS: { id: string; labelEn: string; labelDe: string; subjects: string[]; phrases: string[] }[] = [
  { id: 'instrumental', labelEn: 'Instrumental', labelDe: 'Instrumental', subjects: ['instrumental'], phrases: ['instrumental', 'instrumentals'] },
  { id: 'acoustic', labelEn: 'Acoustic', labelDe: 'Akustik', subjects: ['acoustic'], phrases: ['acoustic', 'akustik', 'akustisch'] },
  { id: 'piano', labelEn: 'Piano', labelDe: 'Klavier', subjects: ['piano'], phrases: ['piano', 'klavier'] },
  { id: 'guitar', labelEn: 'Guitar', labelDe: 'Gitarre', subjects: ['guitar'], phrases: ['guitar', 'gitarre', 'gitarren'] },
  {
    id: 'christmas',
    labelEn: 'Christmas',
    labelDe: 'Weihnachten',
    subjects: ['christmas', 'xmas', 'weihnachten'],
    phrases: ['christmas', 'xmas', 'weihnachten', 'weihnachtlich', 'weihnachtsmusik', 'weihnachtslieder'],
  },
];

for (const tag of TAG_DEFS) {
  addRule({
    category: 'tag',
    id: tag.id,
    labelEn: tag.labelEn,
    labelDe: tag.labelDe,
    clause: subjectClause(tag.subjects),
    test: (item) => matchedTerms(item, tag.subjects).length > 0,
  });
  for (const phrase of tag.phrases) addAlias('tag', tag.id, phrase);
}

for (const list of PHRASE_INDEX.values()) {
  list.sort((a, b) => b.tokens.length - a.tokens.length);
}

/** First tokens of aliases that are long enough for stem matching (e.g. "ruhig" matches "ruhiger"). */
const LONG_FIRST_TOKENS: string[] = Array.from(PHRASE_INDEX.keys()).filter((key) => key.length >= 5);

/** Candidate aliases starting at tokens[i]: exact bucket plus stem-compatible buckets. */
function candidatesAt(token: string): { tokens: string[]; key: string }[] {
  const direct = PHRASE_INDEX.get(token);
  const out = direct ? direct.slice() : [];
  for (const first of LONG_FIRST_TOKENS) {
    if (first === token) continue;
    if (token.startsWith(first) && token.length - first.length <= 2) {
      const bucket = PHRASE_INDEX.get(first);
      if (bucket) out.push(...bucket);
    }
  }
  out.sort((a, b) => b.tokens.length - a.tokens.length);
  return out;
}

/* ---------------------------- parsing ----------------------------- */

const NEGATIONS = new Set(['not', 'no', 'without', 'ohne', 'nicht', 'kein', 'keine', 'keinen', 'keiner', 'keinem']);
const COUNT_NOUNS = new Set(['songs', 'song', 'tracks', 'track', 'titles', 'title', 'lieder', 'lied', 'titel', 'stuecke', 'stucke', 'stück', 'stücke', 'nummern']);
const CONNECTORS = new Set([
  'and', 'or', 'with', 'for', 'from', 'in', 'of', 'the', 'a', 'an', 'some', 'please', 'playlist', 'playlists',
  'music', 'musik', 'songs', 'song', 'tracks', 'track', 'titel', 'lieder', 'bitte', 'ein', 'eine', 'einen', 'einer',
  'der', 'die', 'das', 'und', 'oder', 'mit', 'für', 'fuer', 'aus', 'von', 'im', 'am', 'zu', 'zum', 'zur', 'stimmung',
  'mood', 'mix', 'mixes', 'liste', 'list', 'about', 'über', 'ueber', 'that', 'sounds', 'sound', 'like', 'mag',
  'möchte', 'moechte', 'will', 'ich', 'i', 'we', 'wir', 'suche', 'search', 'find', 'finde', 'give', 'me', 'mir',
  'mich', 'gib', 'mal', 'einfach', 'ca', 'around', 'jahre', 'years', 'year', 'jahr', 'playlist', 'zusammenstellung',
  'etwas', 'was', 'nur', 'only', 'just', 'sehr', 'very', 'really', 'total', 'richtig', 'bisschen', 'etwas',
]);

function phraseMatchesAt(tokens: readonly string[], start: number, phrase: readonly string[]): boolean {
  if (start + phrase.length > tokens.length) return false;
  for (let k = 0; k < phrase.length; k += 1) {
    const t = tokens[start + k];
    const a = phrase[k];
    const exact = t === a;
    // candidatesAt() only offers stem-compatible buckets for the first word; later words use the same rule.
    const stem = a.length >= 5 && t.startsWith(a) && t.length - a.length <= 2;
    if (!exact && !stem) return false;
  }
  return true;
}

/**
 * Parse a free-text prompt into deterministic include and exclude rules.
 * English and German words are supported. Unmatched words are returned in `ignoredWords`.
 */
export function parsePrompt(text: string): ParsedPrompt {
  const tokens = tokenize(text);
  const includes: PromptRule[] = [];
  const excludes: PromptRule[] = [];
  const ignoredWords: string[] = [];
  const ignoredSeen = new Set<string>();
  let limit: number | null = null;
  let negateNext = false;

  const addInclude = (rule: PromptRule): void => {
    if (excludes.some((r) => r.category === rule.category && r.id === rule.id)) return;
    if (includes.some((r) => r.category === rule.category && r.id === rule.id)) return;
    includes.push(rule);
  };
  const addExclude = (rule: PromptRule): void => {
    const idx = includes.findIndex((r) => r.category === rule.category && r.id === rule.id);
    if (idx >= 0) includes.splice(idx, 1);
    if (excludes.some((r) => r.category === rule.category && r.id === rule.id)) return;
    excludes.push(rule);
  };

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i];

    if (NEGATIONS.has(token)) {
      negateNext = true;
      i += 1;
      continue;
    }

    if (/^\d{1,3}$/.test(token) && i + 1 < tokens.length && COUNT_NOUNS.has(tokens[i + 1])) {
      if (limit === null) limit = Math.min(50, Math.max(1, Number(token)));
      i += 2;
      continue;
    }

    const candidates = candidatesAt(token);
    let matched: { tokens: string[]; key: string } | null = null;
    for (const candidate of candidates) {
      if (phraseMatchesAt(tokens, i, candidate.tokens)) {
        matched = candidate;
        break;
      }
    }
    if (matched) {
      const rule = RULES.get(matched.key);
      if (rule) {
        if (negateNext) addExclude(rule);
        else addInclude(rule);
      }
      negateNext = false;
      i += matched.tokens.length;
      continue;
    }

    if (!CONNECTORS.has(token) && !ignoredSeen.has(token) && ignoredWords.length < 20) {
      ignoredSeen.add(token);
      ignoredWords.push(token);
    }
    i += 1;
  }

  return { text, tokens, includes, excludes, limit, ignoredWords };
}

/**
 * Build an archive.org query from parsed rules.
 * Rules in the same category are OR-ed (jazz OR blues); categories are AND-ed (genre AND mood).
 * Excluded rules are added as NOT clauses. Returns null when nothing matched.
 */
export function buildPromptQuery(parsed: ParsedPrompt): string | null {
  if (parsed.includes.length === 0 && parsed.excludes.length === 0) return null;
  const groups = new Map<PromptCategory, string[]>();
  for (const rule of parsed.includes) {
    const list = groups.get(rule.category) ?? [];
    list.push(rule.clause);
    groups.set(rule.category, list);
  }
  const parts: string[] = [];
  for (const clauses of groups.values()) {
    parts.push(clauses.length === 1 ? clauses[0] : `(${clauses.join(' OR ')})`);
  }
  for (const rule of parsed.excludes) {
    parts.push(`NOT (${rule.negatedClause ?? rule.clause})`);
  }
  if (parts.length === 0) return null;
  return `${CATALOG_BASE_QUERY} AND ${parts.join(' AND ')}`;
}

/**
 * Apply parsed rules to indexed items (same meaning as the archive query, plus local keyword tests).
 * Within a category at least one include rule must match; every exclude rule must not match.
 */
export function localPromptItems(items: readonly CatalogItem[], parsed: ParsedPrompt, limit = 30): CatalogItem[] {
  if (parsed.includes.length === 0 && parsed.excludes.length === 0) return [];
  const groups = new Map<PromptCategory, PromptRule[]>();
  for (const rule of parsed.includes) {
    const list = groups.get(rule.category) ?? [];
    list.push(rule);
    groups.set(rule.category, list);
  }
  const scored: { item: CatalogItem; score: number }[] = [];
  for (const item of items) {
    if (parsed.excludes.some((rule) => rule.test(item))) continue;
    let ok = true;
    let score = 0;
    for (const rules of groups.values()) {
      const hits = rules.filter((rule) => rule.test(item)).length;
      if (hits === 0) {
        ok = false;
        break;
      }
      score += hits;
    }
    if (!ok) continue;
    scored.push({ item, score: score + Math.min(1, Math.log10((item.downloads ?? 0) + 1) / 8) });
  }
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.item.downloads !== a.item.downloads) return b.item.downloads - a.item.downloads;
    return a.item.identifier.localeCompare(b.item.identifier);
  });
  return scored.slice(0, Math.max(1, limit)).map((s) => s.item);
}
