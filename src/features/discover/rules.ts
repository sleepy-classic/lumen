/**
 * Rule-based catalog definitions: genres, moods, mixes, collections, countries.
 * These are fixed, readable rules over archive metadata. No AI, no external keys.
 */
import { normalizeText, sanitizePhrase } from './text.ts';
import type { CatalogItem } from './types.ts';

export interface CatalogRule {
  id: string;
  labelEn: string;
  labelDe: string;
  /** Tags used in the archive query and for local tag matching. */
  subjects: string[];
  /** Extra words matched locally (moods only). */
  keywords: string[];
}

export const GENRES: readonly CatalogRule[] = [
  {
    id: 'rock',
    labelEn: 'Rock',
    labelDe: 'Rock',
    subjects: ['rock', 'hard rock', 'indie rock', 'alternative rock', 'progressive rock', 'psychedelic rock', 'post-rock', 'rock music'],
    keywords: [],
  },
  {
    id: 'pop',
    labelEn: 'Pop',
    labelDe: 'Pop',
    subjects: ['pop', 'pop music', 'synthpop', 'indie pop', 'power pop'],
    keywords: [],
  },
  {
    id: 'jazz',
    labelEn: 'Jazz',
    labelDe: 'Jazz',
    subjects: ['jazz', 'smooth jazz', 'free jazz', 'bebop', 'swing'],
    keywords: [],
  },
  {
    id: 'blues',
    labelEn: 'Blues',
    labelDe: 'Blues',
    subjects: ['blues', 'blues rock', 'delta blues', 'electric blues'],
    keywords: [],
  },
  {
    id: 'classical',
    labelEn: 'Classical',
    labelDe: 'Klassik',
    subjects: ['classical', 'classical music', 'orchestral', 'opera', 'baroque', 'chamber music', 'symphony'],
    keywords: [],
  },
  {
    id: 'electronic',
    labelEn: 'Electronic',
    labelDe: 'Elektronisch',
    subjects: ['electronic', 'electronica', 'electro', 'techno', 'house', 'trance', 'idm', 'synthpop', 'dubstep', 'drum and bass'],
    keywords: [],
  },
  {
    id: 'hip-hop',
    labelEn: 'Hip-Hop',
    labelDe: 'Hip-Hop',
    subjects: ['hip-hop', 'hip hop', 'rap'],
    keywords: [],
  },
  {
    id: 'folk',
    labelEn: 'Folk',
    labelDe: 'Folk',
    subjects: ['folk', 'folk music', 'singer-songwriter', 'americana'],
    keywords: [],
  },
  {
    id: 'ambient',
    labelEn: 'Ambient',
    labelDe: 'Ambient',
    subjects: ['ambient', 'drone', 'new age'],
    keywords: [],
  },
  {
    id: 'punk',
    labelEn: 'Punk',
    labelDe: 'Punk',
    subjects: ['punk', 'punk rock', 'hardcore punk', 'pop punk'],
    keywords: [],
  },
  {
    id: 'metal',
    labelEn: 'Metal',
    labelDe: 'Metal',
    subjects: ['metal', 'heavy metal', 'death metal', 'black metal', 'doom metal', 'thrash metal'],
    keywords: [],
  },
  {
    id: 'reggae',
    labelEn: 'Reggae',
    labelDe: 'Reggae',
    subjects: ['reggae', 'dub', 'ska', 'dancehall'],
    keywords: [],
  },
  {
    id: 'country',
    labelEn: 'Country',
    labelDe: 'Country',
    subjects: ['country', 'country music', 'americana', 'bluegrass'],
    keywords: [],
  },
  {
    id: 'world',
    labelEn: 'World',
    labelDe: 'Weltmusik',
    subjects: ['world', 'world music', 'latin', 'afrobeat', 'celtic', 'klezmer', 'flamenco', 'balkan', 'fado', 'salsa', 'tango', 'bollywood'],
    keywords: [],
  },
  {
    id: 'soundtrack',
    labelEn: 'Soundtrack',
    labelDe: 'Filmmusik',
    subjects: ['soundtrack', 'film score', 'original score', 'video game music', 'chiptune'],
    keywords: [],
  },
  {
    id: 'experimental',
    labelEn: 'Experimental',
    labelDe: 'Experimentell',
    subjects: ['experimental', 'avant-garde', 'noise', 'free improvisation'],
    keywords: [],
  },
];

export const MOODS: readonly CatalogRule[] = [
  {
    id: 'calm',
    labelEn: 'Calm',
    labelDe: 'Ruhig',
    subjects: ['relax', 'relaxation', 'calm', 'chill', 'chillout', 'chill-out', 'meditation', 'meditative', 'peaceful', 'serenity', 'soothing', 'easy listening', 'downtempo'],
    keywords: ['calm', 'relax', 'peaceful', 'soothing'],
  },
  {
    id: 'happy',
    labelEn: 'Happy',
    labelDe: 'Fröhlich',
    subjects: ['happy', 'upbeat', 'joy', 'joyful', 'cheerful', 'fun', 'sunny', 'feel good', 'celebration'],
    keywords: ['happy', 'joy', 'cheerful', 'sunny'],
  },
  {
    id: 'energetic',
    labelEn: 'Energetic',
    labelDe: 'Energiegeladen',
    subjects: ['energetic', 'energy', 'party', 'dance', 'danceable', 'workout', 'driving', 'power'],
    keywords: ['energetic', 'party', 'dance'],
  },
  {
    id: 'focused',
    labelEn: 'Focused',
    labelDe: 'Fokussiert',
    subjects: ['focus', 'concentration', 'study', 'studying', 'reading', 'instrumental'],
    keywords: ['focus', 'concentration'],
  },
  {
    id: 'romantic',
    labelEn: 'Romantic',
    labelDe: 'Romantisch',
    subjects: ['love', 'romantic', 'romance', 'valentine', 'ballad', 'sweet', 'kiss', 'heart'],
    keywords: ['love', 'romantic', 'romance'],
  },
  {
    id: 'sad',
    labelEn: 'Sad',
    labelDe: 'Traurig',
    subjects: ['sad', 'melancholy', 'melancholic', 'lonely', 'sorrow', 'tears', 'heartbreak', 'blue'],
    keywords: ['sad', 'melancholy', 'lonely', 'tears'],
  },
  {
    id: 'dark',
    labelEn: 'Dark',
    labelDe: 'Dunkel',
    subjects: ['dark', 'dark ambient', 'horror', 'gothic', 'industrial', 'sinister', 'nightmare', 'occult'],
    keywords: ['dark', 'horror', 'gothic', 'sinister'],
  },
  {
    id: 'dreamy',
    labelEn: 'Dreamy',
    labelDe: 'Verträumt',
    subjects: ['dreamy', 'dream', 'ethereal', 'shoegaze', 'psychedelic', 'atmospheric', 'space', 'cosmic', 'floating'],
    keywords: ['dream', 'dreamy', 'ethereal', 'atmospheric'],
  },
];

export type MixId = 'workout' | 'study' | 'sleep';

export interface MixRule {
  id: MixId;
  labelEn: string;
  labelDe: string;
  summaryEn: string;
  summaryDe: string;
  include: string[];
  exclude: string[];
}

export const MIXES: readonly MixRule[] = [
  {
    id: 'workout',
    labelEn: 'Workout',
    labelDe: 'Workout',
    summaryEn: 'Fast, loud tags such as dance, party, rock and electronic. Spoken word and calm tags are left out.',
    summaryDe: 'Schnelle, laute Tags wie Dance, Party, Rock und Electronic. Spoken Word und ruhige Tags fallen raus.',
    include: ['workout', 'fitness', 'gym', 'running', 'sport', 'training', 'dance', 'party', 'energetic', 'rock', 'electronic', 'hip-hop', 'punk', 'metal', 'techno', 'house', 'drum and bass'],
    exclude: ['ambient', 'sleep', 'meditation', 'relaxation', 'spoken word', 'podcast', 'audiobook', 'lecture', 'sermon', 'comedy'],
  },
  {
    id: 'study',
    labelEn: 'Study',
    labelDe: 'Lernen',
    summaryEn: 'Calm and wordless tags such as instrumental, classical, piano, ambient and lo-fi. Loud tags are left out.',
    summaryDe: 'Ruhige und textarme Tags wie Instrumental, Klassik, Klavier, Ambient und Lo-Fi. Laute Tags fallen raus.',
    include: ['study', 'focus', 'concentration', 'reading', 'instrumental', 'classical', 'piano', 'ambient', 'downtempo', 'lo-fi', 'chillout', 'acoustic', 'jazz'],
    exclude: ['metal', 'punk', 'hardcore', 'noise', 'podcast', 'lecture', 'audiobook', 'sermon', 'comedy'],
  },
  {
    id: 'sleep',
    labelEn: 'Sleep',
    labelDe: 'Schlaf',
    summaryEn: 'Quiet tags such as ambient, drone, relaxation, nature sounds and piano. Loud tags and speech are left out.',
    summaryDe: 'Leise Tags wie Ambient, Drone, Entspannung, Naturklänge und Klavier. Laute Tags und Sprache fallen raus.',
    include: ['sleep', 'ambient', 'drone', 'relaxation', 'meditation', 'nature', 'rain', 'white noise', 'piano', 'classical', 'new age', 'downtempo', 'calm', 'lullaby'],
    exclude: ['metal', 'punk', 'hardcore', 'noise', 'rock', 'hip-hop', 'techno', 'drum and bass', 'podcast', 'lecture', 'sermon', 'audiobook', 'comedy'],
  },
];

export interface CollectionDef {
  id: 'netlabels' | 'audio_music' | 'opensource_audio';
  labelEn: string;
  labelDe: string;
  summaryEn: string;
  summaryDe: string;
}

export const COLLECTIONS: readonly CollectionDef[] = [
  {
    id: 'netlabels',
    labelEn: 'Netlabels',
    labelDe: 'Netlabels',
    summaryEn: 'Independent netlabels that publish free releases.',
    summaryDe: 'Unabhängige Netlabels, die freie Veröffentlichungen herausbringen.',
  },
  {
    id: 'audio_music',
    labelEn: 'Audio Music',
    labelDe: 'Audio-Musik',
    summaryEn: 'Music uploads in the archive collection audio_music.',
    summaryDe: 'Musik-Uploads in der Archiv-Sammlung audio_music.',
  },
  {
    id: 'opensource_audio',
    labelEn: 'Open Source Audio',
    labelDe: 'Open-Source-Audio',
    summaryEn: 'Community audio uploads with a free licence.',
    summaryDe: 'Community-Audio-Uploads mit freier Lizenz.',
  },
];

export interface CountryDef {
  id: string;
  labelEn: string;
  labelDe: string;
  /** Tags that name the country. Used in the archive query and for local matching. */
  subjects: string[];
}

export const COUNTRIES: readonly CountryDef[] = [
  { id: 'germany', labelEn: 'Germany', labelDe: 'Deutschland', subjects: ['germany', 'deutschland'] },
  { id: 'france', labelEn: 'France', labelDe: 'Frankreich', subjects: ['france'] },
  { id: 'spain', labelEn: 'Spain', labelDe: 'Spanien', subjects: ['spain', 'españa'] },
  { id: 'italy', labelEn: 'Italy', labelDe: 'Italien', subjects: ['italy', 'italia'] },
  { id: 'brazil', labelEn: 'Brazil', labelDe: 'Brasilien', subjects: ['brazil', 'brasil'] },
  { id: 'mexico', labelEn: 'Mexico', labelDe: 'Mexiko', subjects: ['mexico', 'méxico'] },
  { id: 'argentina', labelEn: 'Argentina', labelDe: 'Argentinien', subjects: ['argentina'] },
  { id: 'canada', labelEn: 'Canada', labelDe: 'Kanada', subjects: ['canada'] },
  { id: 'united-states', labelEn: 'United States', labelDe: 'USA', subjects: ['united states', 'usa'] },
  { id: 'united-kingdom', labelEn: 'United Kingdom', labelDe: 'Vereinigtes Königreich', subjects: ['united kingdom', 'uk', 'england'] },
  { id: 'russia', labelEn: 'Russia', labelDe: 'Russland', subjects: ['russia'] },
  { id: 'japan', labelEn: 'Japan', labelDe: 'Japan', subjects: ['japan'] },
  { id: 'india', labelEn: 'India', labelDe: 'Indien', subjects: ['india'] },
  { id: 'poland', labelEn: 'Poland', labelDe: 'Polen', subjects: ['poland', 'polska'] },
  { id: 'netherlands', labelEn: 'Netherlands', labelDe: 'Niederlande', subjects: ['netherlands', 'nederland'] },
  { id: 'sweden', labelEn: 'Sweden', labelDe: 'Schweden', subjects: ['sweden', 'sverige'] },
  { id: 'australia', labelEn: 'Australia', labelDe: 'Australien', subjects: ['australia'] },
  { id: 'colombia', labelEn: 'Colombia', labelDe: 'Kolumbien', subjects: ['colombia'] },
  { id: 'chile', labelEn: 'Chile', labelDe: 'Chile', subjects: ['chile'] },
  { id: 'israel', labelEn: 'Israel', labelDe: 'Israel', subjects: ['israel'] },
  { id: 'china', labelEn: 'China', labelDe: 'China', subjects: ['china'] },
  { id: 'ireland', labelEn: 'Ireland', labelDe: 'Irland', subjects: ['ireland'] },
  { id: 'portugal', labelEn: 'Portugal', labelDe: 'Portugal', subjects: ['portugal'] },
  { id: 'greece', labelEn: 'Greece', labelDe: 'Griechenland', subjects: ['greece'] },
  { id: 'ukraine', labelEn: 'Ukraine', labelDe: 'Ukraine', subjects: ['ukraine'] },
  { id: 'indonesia', labelEn: 'Indonesia', labelDe: 'Indonesien', subjects: ['indonesia'] },
  { id: 'peru', labelEn: 'Peru', labelDe: 'Peru', subjects: ['peru', 'perú'] },
  { id: 'south-africa', labelEn: 'South Africa', labelDe: 'Südafrika', subjects: ['south africa'] },
];

/** Build a safe archive subject clause: subject:("a" OR "b"). */
export function subjectClause(terms: readonly string[]): string {
  const clean = terms.map((t) => sanitizePhrase(t)).filter((t) => t !== '');
  if (clean.length === 0) return 'subject:("")';
  return `subject:(${clean.map((t) => `"${t}"`).join(' OR ')})`;
}

export function findGenre(id: string): CatalogRule | undefined {
  return GENRES.find((g) => g.id === id);
}
export function findMood(id: string): CatalogRule | undefined {
  return MOODS.find((m) => m.id === id);
}
export function findMix(id: string): MixRule | undefined {
  return MIXES.find((m) => m.id === id);
}
export function findCollection(id: string): CollectionDef | undefined {
  return COLLECTIONS.find((c) => c.id === id);
}
export function findCountry(id: string): CountryDef | undefined {
  return COUNTRIES.find((c) => c.id === id);
}

const GENERIC_TAGS = new Set([
  'music',
  'audio',
  'mp3',
  'download',
  'downloads',
  'free',
  'free music',
  'song',
  'songs',
  'album',
  'albums',
  'podcast',
  'podcasts',
  'radio',
  'sound',
  'sound effects',
  'video',
  'creative commons',
]);

/** Tags that describe an item's content and are useful for matching. */
export function meaningfulTags(item: CatalogItem): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of item.subjects) {
    const norm = normalizeText(raw);
    if (norm === '' || GENERIC_TAGS.has(norm) || norm.length > 48) continue;
    if (seen.has(norm)) continue;
    seen.add(norm);
    out.push(norm);
  }
  return out;
}

function phraseIn(haystack: string, phrase: string): boolean {
  if (phrase === '') return false;
  if (haystack === phrase) return true;
  return ` ${haystack} `.includes(` ${phrase} `);
}

/**
 * Which of `terms` appear in the item's subjects or title (and optionally description)?
 * Matching is word-bounded and diacritic-insensitive.
 */
export function matchedTerms(
  item: CatalogItem,
  terms: readonly string[],
  opts: { includeDescription?: boolean } = {},
): string[] {
  const subjectNorms = item.subjects.map((s) => normalizeText(s));
  const titleNorm = normalizeText(item.title);
  const descNorm = opts.includeDescription ? normalizeText(item.description) : '';
  const hits: string[] = [];
  for (const term of terms) {
    const norm = normalizeText(term);
    if (norm === '') continue;
    const hit =
      subjectNorms.some((s) => phraseIn(s, norm)) || phraseIn(titleNorm, norm) || (descNorm !== '' && phraseIn(descNorm, norm));
    if (hit) hits.push(term);
  }
  return hits;
}

/** Genres detected for an item (by tags and title). */
export function detectGenreIds(item: CatalogItem): string[] {
  const ids: string[] = [];
  for (const genre of GENRES) {
    if (matchedTerms(item, genre.subjects).length > 0) ids.push(genre.id);
  }
  return ids;
}

/** Rule match for a genre (tags + title). */
export function matchesGenre(item: CatalogItem, genreId: string): boolean {
  const genre = findGenre(genreId);
  if (!genre) return false;
  return matchedTerms(item, genre.subjects).length > 0;
}

/** Rule match for a mood (tags + title + description keywords). */
export function matchesMood(item: CatalogItem, moodId: string): boolean {
  const mood = findMood(moodId);
  if (!mood) return false;
  if (matchedTerms(item, mood.subjects, { includeDescription: true }).length > 0) return true;
  return matchedTerms(item, mood.keywords, { includeDescription: true }).length > 0;
}

/** Rule match for a mix: at least one include tag and no exclude tag. */
export function matchesMix(item: CatalogItem, mixId: string): boolean {
  const mix = findMix(mixId);
  if (!mix) return false;
  if (matchedTerms(item, mix.exclude, { includeDescription: true }).length > 0) return false;
  return matchedTerms(item, mix.include, { includeDescription: true }).length > 0;
}
