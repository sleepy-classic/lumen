import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  COVER_MAX_BYTES,
  COVER_MIME_TYPES,
  COVER_PALETTES,
  IndexedDbBackend,
  LIBRARY_DB_NAME,
  LIBRARY_DB_VERSION,
  MemoryBackend,
  STRING_KEYS,
  STORE_NAMES,
  addLocalDayStart,
  addLocalDays,
  baseName,
  clamp,
  compareSortValues,
  coverMonogram,
  dictionaries,
  generatedCoverDataUrl,
  generatedCoverSvg,
  getStrings,
  hasString,
  hashString,
  isCollectionName,
  isLocale,
  localDayKey,
  localDayRange,
  matchesSearch,
  normalizeText,
  openLibrary,
  paletteForName,
  plural,
  sameText,
  startOfLocalDay,
  stripExtension,
  t,
  validateCoverImage,
  validateSmartRules,
  type Locale,
  type StoredBlob,
  type TrackSortKey,
} from '../../src/features/library/index.ts';
import { DAY, T0, createKit, localTime, makeEvent, makeTrack } from './helpers.ts';

async function expectCode(value: unknown, code: string): Promise<void> {
  try {
    await (typeof value === 'function' ? (value as () => unknown)() : value);
  } catch (error) {
    assert.ok(error instanceof Error, `expected LibraryError, got ${String(error)}`);
    assert.equal((error as { code?: string }).code, code);
    return;
  }
  assert.fail(`expected LibraryError ${code}`);
}

function sortSeed() {
  return {
    tracks: [
      makeTrack('seed-s1', {
        title: 'Zebra',
        artist: 'Zed',
        album: 'Alpha',
        genre: 'Rock',
        year: 2000,
        durationSec: 200,
        addedAt: T0 - 10 * DAY,
        likedAt: T0 - 1000,
        audio: { key: 'k1', fileName: 'z.mp3', mime: 'audio/mpeg', size: 100 },
      }),
      makeTrack('seed-s2', {
        title: 'Apple',
        artist: 'Amy',
        album: '',
        genre: 'Pop',
        year: null,
        durationSec: null,
        addedAt: T0 - 1 * DAY,
        likedAt: null,
        audio: { key: 'k2', fileName: 'a.mp3', mime: 'audio/mpeg', size: 300 },
      }),
      makeTrack('seed-s3', {
        title: 'Über Song',
        artist: 'Österreich',
        album: 'Beta',
        genre: 'Rock',
        year: 1995,
        durationSec: 300,
        addedAt: T0 - 20 * DAY,
        likedAt: T0 - 500,
        explicit: true,
        audio: { key: 'k3', fileName: 'u.mp3', mime: 'audio/mpeg', size: 200 },
      }),
      makeTrack('seed-s4', {
        title: 'Mango',
        artist: 'Amy',
        album: 'Gamma',
        genre: 'Jazz',
        year: 2010,
        durationSec: 100,
        addedAt: T0 - 5 * DAY,
        likedAt: null,
        audio: { key: 'k4', fileName: 'm.mp3', mime: 'audio/mpeg', size: 50 },
      }),
    ],
    events: [
      makeEvent('seed-ev-1', 'seed-s1', T0 - 9000, 500),
      makeEvent('seed-ev-2', 'seed-s1', T0 - 3000, 700),
      makeEvent('seed-ev-3', 'seed-s2', T0 - 1000, 1000),
    ],
  };
}

const ids = (tracks: Array<{ id: string }>): string[] => tracks.map((track) => track.id);

describe('sort and filter everywhere', () => {
  it('filters tracks by text, genre, artist, year, liked state and added date', async () => {
    const kit = await createKit(sortSeed());
    // Default order is the order songs entered the library.
    assert.deepEqual(ids(kit.lib.listTracks()), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);

    assert.deepEqual(ids(kit.lib.listTracks({ query: { text: 'rock' } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { text: 'uber' } })), ['seed-s3']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { text: 'amy gamma' } })), ['seed-s4']);
    assert.deepEqual(kit.lib.listTracks({ query: { text: 'no match here' } }), []);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { genre: 'rock' } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { artist: 'amy' } })), ['seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { yearFrom: 2000 } })), ['seed-s1', 'seed-s4']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { yearTo: 2005 } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { yearFrom: 1990, yearTo: 2005 } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { liked: true } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { liked: false } })), ['seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { addedWithinDays: 3 } })), ['seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { addedWithinDays: 6 } })), ['seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { genre: 'rock', artist: 'zed' } })), ['seed-s1']);
  });

  it('sorts tracks in both directions and keeps missing values last', async () => {
    const kit = await createKit(sortSeed());
    const by = (key: TrackSortKey, direction: 'asc' | 'desc') =>
      ids(kit.lib.listTracks({ sort: { key, direction } }));

    assert.deepEqual(by('manual', 'asc'), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('title', 'asc'), ['seed-s2', 'seed-s4', 'seed-s3', 'seed-s1']);
    assert.deepEqual(by('title', 'desc'), ['seed-s1', 'seed-s3', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('artist', 'asc'), ['seed-s4', 'seed-s2', 'seed-s3', 'seed-s1']);
    assert.deepEqual(by('artist', 'desc'), ['seed-s1', 'seed-s3', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('album', 'asc'), ['seed-s1', 'seed-s3', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('album', 'desc'), ['seed-s4', 'seed-s3', 'seed-s1', 'seed-s2']);
    assert.deepEqual(by('year', 'asc'), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('year', 'desc'), ['seed-s4', 'seed-s1', 'seed-s3', 'seed-s2']);
    assert.deepEqual(by('duration', 'asc'), ['seed-s4', 'seed-s1', 'seed-s3', 'seed-s2']);
    assert.deepEqual(by('duration', 'desc'), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('addedAt', 'desc'), ['seed-s2', 'seed-s4', 'seed-s1', 'seed-s3']);
    assert.deepEqual(by('likedAt', 'desc'), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('likedAt', 'asc'), ['seed-s1', 'seed-s3', 'seed-s4', 'seed-s2']);
    assert.deepEqual(by('playedCount', 'desc'), ['seed-s1', 'seed-s2', 'seed-s3', 'seed-s4']);
    assert.deepEqual(by('playedCount', 'asc'), ['seed-s3', 'seed-s4', 'seed-s2', 'seed-s1']);
    assert.deepEqual(by('lastPlayedAt', 'desc'), ['seed-s2', 'seed-s1', 'seed-s3', 'seed-s4']);
    assert.deepEqual(by('lastPlayedAt', 'asc'), ['seed-s1', 'seed-s2', 'seed-s3', 'seed-s4']);
    assert.deepEqual(by('totalMsPlayed', 'desc'), ['seed-s1', 'seed-s2', 'seed-s3', 'seed-s4']);
    assert.deepEqual(by('totalMsPlayed', 'asc'), ['seed-s3', 'seed-s4', 'seed-s2', 'seed-s1']);
    assert.deepEqual(by('genre', 'asc'), ['seed-s4', 'seed-s2', 'seed-s3', 'seed-s1']);

    // Filter and sort combine.
    assert.deepEqual(
      kit.lib.listTracks({ query: { genre: 'Rock' }, sort: { key: 'title', direction: 'asc' } }).map((track) => track.title),
      ['Über Song', 'Zebra'],
    );
  });

  it('applies the explicit content filter and per-query overrides', async () => {
    const kit = await createKit(sortSeed());
    assert.deepEqual(ids(kit.lib.listTracks()), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);

    const settings = await kit.lib.setExplicitFilter(true);
    assert.equal(settings.explicitFilter, true);
    assert.equal(kit.lib.isExplicitFilterOn(), true);
    assert.deepEqual(ids(kit.lib.listTracks()), ['seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listLiked()), ['seed-s1']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { explicit: 'only' } })), ['seed-s3']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { explicit: 'include' } })), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { explicit: 'exclude' } })), ['seed-s1', 'seed-s4', 'seed-s2']);
    assert.deepEqual(ids(kit.lib.listTracks({ query: { text: 'uber' } })), []);
    assert.deepEqual(ids(kit.lib.listLiked({ query: { explicit: 'include' } })), ['seed-s3', 'seed-s1']);
    assert.equal(kit.lib.listTracks({ query: { explicit: 'include' } })[0]!.explicit, true);

    // Settings are defensive copies and survive a reload.
    const copy = kit.lib.getSettings();
    copy.explicitFilter = false;
    assert.equal(kit.lib.getSettings().explicitFilter, true);
    await kit.reopen();
    assert.equal(kit.lib.getSettings().explicitFilter, true);
    assert.deepEqual(ids(kit.lib.listTracks()), ['seed-s1', 'seed-s4', 'seed-s2']);

    await kit.lib.setExplicitFilter(false);
    assert.deepEqual(ids(kit.lib.listTracks()), ['seed-s3', 'seed-s1', 'seed-s4', 'seed-s2']);
  });

  it('lists liked songs with filter and sort options', async () => {
    const kit = await createKit(sortSeed());
    assert.deepEqual(ids(kit.lib.listLiked()), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listLiked({ sort: { key: 'title', direction: 'asc' } })), ['seed-s3', 'seed-s1']);
    assert.deepEqual(ids(kit.lib.listLiked({ query: { text: 'zeb' } })), ['seed-s1']);
    assert.deepEqual(ids(kit.lib.listLiked({ query: { liked: false } })), []);
    await kit.lib.setExplicitFilter(true);
    assert.deepEqual(ids(kit.lib.listLiked()), ['seed-s1']);
  });

  it('switches language and persists it', async () => {
    const kit = await createKit(sortSeed());
    assert.equal(kit.lib.getLocale(), 'en');
    assert.equal(kit.lib.t('nav.library'), 'Library');
    assert.equal(kit.lib.plural('count.tracks', 2), '2 songs');

    const settings = await kit.lib.setLocale('de');
    assert.equal(settings.locale, 'de');
    assert.equal(kit.lib.getLocale(), 'de');
    assert.equal(kit.lib.t('nav.library'), 'Bibliothek');
    assert.equal(kit.lib.t('home.streakCurrent.other', { count: 4 }), '4 Tage in Folge');
    assert.equal(kit.lib.plural('count.tracks', 1), '1 Titel');

    await kit.reopen({ locale: 'en' });
    assert.equal(kit.lib.getLocale(), 'de');

    await expectCode(kit.lib.setLocale('fr' as Locale), 'INVALID_FILE');
  });
});

describe('English and German strings', () => {
  it('keeps both catalogs complete, plain and free of emoji or icon glyphs', () => {
    const enKeys = Object.keys(dictionaries.en).sort();
    const deKeys = Object.keys(dictionaries.de).sort();
    assert.deepEqual(deKeys, enKeys);
    assert.deepEqual([...STRING_KEYS].sort(), enKeys);

    const allowedChars = /^[\p{L}\p{N} .,:;?!'"()\-{}]*$/u;
    const pictographic = /\p{Extended_Pictographic}/u;
    const placeholders = (value: string): string[] => (value.match(/\{(\w+)\}/g) ?? []).sort();

    for (const key of STRING_KEYS) {
      const en = dictionaries.en[key];
      const de = dictionaries.de[key];
      for (const [locale, value] of [
        ['en', en],
        ['de', de],
      ] as const) {
        assert.ok(value.trim().length > 0, `${locale}:${key} is empty`);
        assert.match(value, allowedChars, `${locale}:${key} contains a symbol or glyph: ${value}`);
        assert.equal(pictographic.test(value), false, `${locale}:${key} contains an emoji`);
      }
      assert.deepEqual(placeholders(de), placeholders(en), `${key} has different placeholders`);
    }

    assert.equal(dictionaries.de['home.privateSession'], 'Private Sitzung');
    assert.equal(dictionaries.de['bin.restore'], 'Wiederherstellen');
    assert.equal(dictionaries.de['nav.library'], 'Bibliothek');
  });

  it('translates, interpolates, pluralizes, falls back and covers dynamic keys', () => {
    assert.equal(t('en', 'bin.daysLeft.one', { count: 1 }), '1 day left');
    assert.equal(t('de', 'bin.daysLeft.other', { count: 5 }), 'Noch 5 Tage');
    assert.equal(t('en', 'aria.likeAdd', { title: 'Song' }), 'Like Song');
    assert.equal(t('de', 'aria.likeAdd', { title: 'Song' }), 'Song gefällt mir');
    assert.equal(t('en', 'aria.likeAdd'), 'Like {title}');
    assert.equal(t('en', 'does.not.exist'), 'does.not.exist');
    assert.equal(plural('en', 'count.tracks', 1), '1 song');
    assert.equal(plural('en', 'count.tracks', 2), '2 songs');
    assert.equal(plural('de', 'count.tracks', 1), '1 Titel');
    assert.equal(plural('de', 'count.playlists', 2), '2 Playlists');
    assert.equal(plural('en', 'count.duplicates', 1, { extra: 'x' }), '1 duplicate found');
    assert.equal(hasString('en', 'bin.title'), true);
    assert.equal(hasString('de', 'nope'), false);
    assert.equal(isLocale('de'), true);
    assert.equal(isLocale('fr'), false);

    const copy = getStrings('en');
    copy['bin.title'] = 'Changed';
    assert.equal(getStrings('en')['bin.title'], 'Bin');

    const badgePrefixes = [
      'firstPlay',
      'tenPlays',
      'hundredPlays',
      'oneHour',
      'tenHours',
      'fiveArtists',
      'genreExplorer',
      'librarian',
      'curator',
      'collector',
      'streak3',
      'streak7',
      'streak30',
    ];
    const dynamicKeys = [
      'mix.artist.title',
      'mix.genre.title',
      'mix.liked.title',
      'mix.discovery.title',
      'mix.decade.title',
      'mix.recent.title',
      ...badgePrefixes.flatMap((prefix) => [`badge.${prefix}.label`, `badge.${prefix}.description`]),
      'import.reject.tooLarge',
      'import.reject.unsupportedType',
      'import.reject.libraryLimit',
      'import.reject.emptyFile',
      'import.reject.readFailed',
      'bin.daysLeft.one',
      'bin.daysLeft.other',
      'count.tracks.one',
      'count.tracks.other',
      'count.playlists.one',
      'count.playlists.other',
      'count.days.one',
      'count.days.other',
      'count.minutes.one',
      'count.minutes.other',
      'count.hours.one',
      'count.hours.other',
      'count.plays.one',
      'count.plays.other',
      'count.duplicates.one',
      'count.duplicates.other',
      'home.streakCurrent.one',
      'home.streakCurrent.other',
      'home.streakLongest.one',
      'home.streakLongest.other',
      'home.topArtistPlays.one',
      'home.topArtistPlays.other',
      'duplicates.copies.one',
      'duplicates.copies.other',
    ];
    for (const key of dynamicKeys) {
      assert.equal(hasString('en', key), true, `missing en:${key}`);
      assert.equal(hasString('de', key), true, `missing de:${key}`);
    }

    // Every rule validation key exists in both languages.
    const errorKey = (rules: unknown): string => validateSmartRules(rules)[0]!.key;
    assert.equal(errorKey({ match: 'all', rules: [] }), 'smart.error.emptyRules');
    for (const key of [
      errorKey({ match: 'x', rules: [] }),
      errorKey({ match: 'all', rules: [{ field: 'genre', op: 'x', value: 'a' }] }),
      errorKey({ match: 'all', rules: [{ field: 'genre', op: 'is', value: '' }] }),
      errorKey({ match: 'all', rules: [{ field: 'liked', value: 1 }] }),
      errorKey({ match: 'all', rules: [{ field: 'playedCount', op: 'gte', value: -1 }] }),
      errorKey({ match: 'all', rules: [{ field: 'year', op: 'between', value: 2000, value2: 1990 }] }),
      errorKey({ match: 'all', rules: [{ field: 'addedDate', op: 'inLastDays', value: 0 }] }),
      errorKey({ match: 'all', rules: [], limit: 0 }),
      errorKey({ match: 'all', rules: Array.from({ length: 13 }, () => ({ field: 'liked', value: true })) }),
    ]) {
      assert.equal(hasString('en', key), true, `missing en:${key}`);
      assert.equal(hasString('de', key), true, `missing de:${key}`);
    }
  });
});

describe('generated covers', () => {
  it('draws deterministic SVG covers with palette, monogram and escaped text', () => {
    const svg = generatedCoverSvg({ palette: 'tide', seed: 'Road Trip' });
    assert.equal(svg, generatedCoverSvg({ palette: 'tide', seed: 'Road Trip' }));
    assert.notEqual(svg, generatedCoverSvg({ palette: 'amber', seed: 'Road Trip' }));
    assert.notEqual(svg, generatedCoverSvg({ palette: 'tide', seed: 'Road Trip 2' }));
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300">'));
    assert.ok(svg.endsWith('</svg>'));
    assert.ok(svg.includes('>RT</text>'));
    assert.ok(svg.includes(COVER_PALETTES.tide.accent));
    assert.equal(svg.includes('<script'), false);
    assert.equal(svg.includes('href='), false);
    assert.equal(svg.includes('<image'), false);
    assert.equal(/\p{Extended_Pictographic}/u.test(svg), false);

    const other = generatedCoverSvg({ palette: 'moss', seed: 'Road Trip' });
    const idOf = (markup: string): string => /id="(g[^"]+)"/.exec(markup)?.[1] ?? '';
    assert.notEqual(idOf(svg), idOf(other));
    assert.equal(idOf(svg), idOf(generatedCoverSvg({ palette: 'tide', seed: 'Road Trip' })));

    const escaped = generatedCoverSvg({ palette: 'slate', seed: '<Trip & "Fun">' });
    assert.ok(escaped.includes('&lt;Trip &amp; &quot;Fun&quot;&gt;'));
    assert.equal(escaped.includes('<Trip'), false);

    assert.equal(coverMonogram('Road Trip'), 'RT');
    assert.equal(coverMonogram('  night   drive  '), 'ND');
    assert.equal(coverMonogram('chill'), 'C');
    assert.equal(coverMonogram(''), '');
    assert.equal(generatedCoverDataUrl({ palette: 'moss', seed: 'Road Trip' }).startsWith('data:image/svg+xml;charset=utf-8,'), true);
  });

  it('validates cover images and picks stable palettes', () => {
    assert.deepEqual(validateCoverImage({ type: 'image/png', size: 100 }), { ok: true });
    assert.deepEqual(validateCoverImage({ type: 'IMAGE/JPEG', size: COVER_MAX_BYTES }), { ok: true });
    assert.deepEqual(validateCoverImage({ type: 'image/svg+xml', size: 100 }), { ok: false, reason: 'unsupported-type' });
    assert.deepEqual(validateCoverImage({ type: 'image/png', size: COVER_MAX_BYTES + 1 }), { ok: false, reason: 'too-large' });
    assert.equal(COVER_MIME_TYPES.includes('image/webp'), true);
    assert.deepEqual(Object.keys(COVER_PALETTES).sort(), ['amber', 'clay', 'dusk', 'moss', 'slate', 'tide']);
    for (const palette of Object.values(COVER_PALETTES)) {
      assert.match(palette.from, /^#[0-9a-f]{6}$/);
      assert.match(palette.to, /^#[0-9a-f]{6}$/);
      assert.match(palette.accent, /^#[0-9a-f]{6}$/);
      assert.match(palette.ink, /^#[0-9a-f]{6}$/);
    }
    assert.equal(paletteForName('Road Trip'), paletteForName('Road Trip'));
    const seen = new Set(Array.from({ length: 12 }, (_, index) => paletteForName(`Playlist ${index}`)));
    assert.ok(seen.size >= 2);
  });
});

describe('normalization, dates and storage helpers', () => {
  it('normalizes text and file names for search and imports', () => {
    assert.equal(normalizeText('  Mötley Crüe & Friends! '), 'motley crue friends');
    assert.equal(normalizeText('Straße'), 'strasse');
    assert.equal(normalizeText('Café'), 'cafe');
    assert.equal(normalizeText('!!!'), '');
    assert.equal(matchesSearch('Über Song – Österreich', 'uber osterreich'), true);
    assert.equal(matchesSearch('Mango', 'apple'), false);
    assert.equal(matchesSearch('Mango', '  '), true);
    assert.equal(sameText('Rock', 'rock'), true);
    assert.equal(sameText('Rock', 'Jazz'), false);
    assert.equal(stripExtension('My.Song.Name.mp3'), 'My.Song.Name');
    assert.equal(stripExtension('noext'), 'noext');
    assert.equal(stripExtension('/music/Artist - Track.flac'), 'Artist - Track');
    assert.equal(baseName('C:\\Music\\a.mp3'), 'a.mp3');
    assert.equal(baseName('https://example.com/live.mp3'), 'live.mp3');
    const hash = hashString('lumen');
    assert.equal(hash, hashString('lumen'));
    assert.ok(hash >= 0 && hash <= 0xffffffff);
    assert.notEqual(hash, hashString('Lumen'));
  });

  it('computes local day boundaries and helpers', () => {
    const dt = localTime(0, 12);
    assert.equal(localDayKey(dt), '2026-06-15');
    assert.equal(localDayKey(localTime(1, 0, 5)), '2026-06-16');
    assert.equal(startOfLocalDay(dt), new Date(2026, 5, 15).getTime());
    const range = localDayRange(dt);
    assert.equal(range.start, new Date(2026, 5, 15).getTime());
    assert.equal(range.end, new Date(2026, 5, 16).getTime());
    assert.equal(addLocalDayStart(new Date(2026, 5, 30, 15, 30).getTime(), 1), new Date(2026, 6, 1).getTime());
    assert.equal(addLocalDays(new Date(2026, 5, 30, 15, 30).getTime(), 1), new Date(2026, 6, 1, 15, 30).getTime());
    assert.equal(addLocalDayStart(new Date(2026, 2, 1).getTime(), -1), new Date(2026, 1, 28).getTime());
    assert.equal(clamp(5, 0, 3), 3);
    assert.equal(clamp(-1, 0, 3), 0);
    assert.equal(clamp(2, 0, 3), 2);
    assert.equal(compareSortValues(null, null, 'asc'), 0);
    assert.equal(compareSortValues(null, 'a', 'asc'), 1);
    assert.equal(compareSortValues(null, 'a', 'desc'), 1);
    assert.equal(compareSortValues('', 'a', 'desc'), 1);
    assert.ok(compareSortValues('a', 'b', 'asc') < 0);
    assert.ok(compareSortValues('a', 'b', 'desc') > 0);
    assert.ok(compareSortValues(1, 2, 'asc') < 0);
    assert.ok(compareSortValues(1, 2, 'desc') > 0);
  });

  it('clones records in the memory backend and describes the IndexedDB layout', async () => {
    const backend = new MemoryBackend();
    assert.equal(backend.kind, 'memory');
    await backend.put('tracks', { id: 'a', title: 'Original' });
    const first = await backend.getAll<{ id: string; title: string }>('tracks');
    first[0]!.title = 'Changed';
    assert.equal((await backend.getAll<{ id: string; title: string }>('tracks'))[0]!.title, 'Original');

    await backend.setMeta('settings', { privateSession: false });
    const meta = await backend.getMeta<{ privateSession: boolean }>('settings');
    meta!.privateSession = true;
    assert.equal((await backend.getMeta<{ privateSession: boolean }>('settings'))?.privateSession, false);

    const blob: StoredBlob = { key: 'audio:x', data: new Uint8Array([1, 2]), mime: 'audio/mpeg', size: 2 };
    await backend.putBlob(blob);
    assert.equal((await backend.getBlob('audio:x'))?.size, 2);
    await backend.deleteBlob('audio:x');
    assert.equal(await backend.getBlob('audio:x'), undefined);
    await backend.delete('tracks', 'a');
    assert.deepEqual(await backend.getAll('tracks'), []);

    assert.equal(isCollectionName('tracks'), true);
    assert.equal(isCollectionName('blobs'), false);
    assert.equal(LIBRARY_DB_NAME, 'lumen-library');
    assert.equal(LIBRARY_DB_VERSION, 1);
    for (const store of ['tracks', 'playlists', 'folders', 'playEvents', 'meta', 'blobs']) {
      assert.ok(STORE_NAMES.includes(store), `missing store ${store}`);
    }
    const idb = new IndexedDbBackend({ name: 'custom', version: 1 });
    assert.equal(idb.kind, 'indexeddb');
    assert.equal(idb.name, 'custom');
  });

  it('reports a clear error when IndexedDB is missing and no backend is passed', async () => {
    if ((globalThis as { indexedDB?: unknown }).indexedDB) return; // browser runs have IndexedDB
    await assert.rejects(() => openLibrary(), /IndexedDB is not available/);
  });
});
