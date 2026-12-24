import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CatalogIndex,
  INDEX_VERSION,
  cleanText,
  createMemoryStorage,
  createWebStorageAdapter,
  extractTracks,
  parseDateOnly,
  parseTimestamp,
  toCatalogItem,
  toIndexedTrack,
  toStringList,
  trackFromIndexed,
} from '../../src/features/discover/catalog.ts';
import type { StorageLike } from '../../src/features/discover/catalog.ts';
import { makeDoc, makeItem, makeMeta, makeTrack } from './helpers.ts';

test('toStringList handles strings, numbers and arrays', () => {
  assert.deepEqual(toStringList('a', false), ['a']);
  assert.deepEqual(toStringList('a; b ;c', true), ['a', 'b', 'c']);
  assert.deepEqual(toStringList(['a', 2, null, ' '], false), ['a', '2']);
  assert.deepEqual(toStringList(undefined, true), []);
});

test('cleanText strips HTML, decodes entities, collapses whitespace and truncates', () => {
  assert.equal(cleanText('<p>Hello&nbsp;<b>World</b></p><br>Again &amp; &lt;more&gt;', 200), 'Hello World Again & <more>');
  assert.equal(cleanText(['line one', 'line two'], 200), 'line one line two');
  assert.equal(cleanText('&#8217;quoted&#x21;', 200), '’quoted!');
  assert.equal(cleanText('abcdefghij', 5), 'abcd…');
  assert.equal(cleanText(null, 10), '');
});

test('parseDateOnly and parseTimestamp normalise archive date formats', () => {
  assert.equal(parseDateOnly('2014-11-19T00:00:00Z'), '2014-11-19');
  assert.equal(parseDateOnly('2011-12-16'), '2011-12-16');
  assert.equal(parseDateOnly('2014-13-40'), null);
  assert.equal(parseDateOnly('Thu, 01 Jan 1970'), null);
  assert.equal(parseDateOnly(20200101), null);
  assert.equal(parseTimestamp('2011-12-16 01:37:43'), '2011-12-16T01:37:43Z');
  assert.equal(parseTimestamp('2014-11-28T18:51:31Z'), '2014-11-28T18:51:31Z');
  assert.equal(parseTimestamp('2014-11-28'), '2014-11-28T00:00:00Z');
  assert.equal(parseTimestamp('not a date'), null);
});

test('toCatalogItem converts an archive doc with all fields', () => {
  const item = toCatalogItem(
    makeDoc({
      identifier: 'item-1',
      title: '  A <b>Title</b> ',
      creator: ['Artist One', 'Artist Two', 'artist one'],
      licenseurl: 'http://creativecommons.org/licenses/by-nc-sa/3.0/',
      downloads: '1234',
      week: 42,
      month: 200,
      subject: 'jazz; Electronica ; jazz ; ; ',
      description: '<p>Liner notes &amp; more</p>',
      date: '2020-05-01T00:00:00Z',
      publicdate: '2020-06-01 10:00:00',
      language: ['eng'],
      collection: ['netlabels', 'fav-someone', 'fav-other', 'community'],
    }),
  );
  assert.ok(item);
  assert.equal(item.identifier, 'item-1');
  assert.equal(item.title, 'A Title');
  assert.equal(item.creator, 'Artist One');
  assert.deepEqual(item.creators, ['Artist One', 'Artist Two']);
  assert.equal(item.license.kind, 'cc-by-nc-sa');
  assert.equal(item.downloads, 1234);
  assert.equal(item.weekDownloads, 42);
  assert.equal(item.monthDownloads, 200);
  assert.deepEqual(item.subjects, ['jazz', 'Electronica']);
  assert.equal(item.description, 'Liner notes & more');
  assert.equal(item.date, '2020-05-01');
  assert.equal(item.addedDate, '2020-06-01T10:00:00Z');
  assert.equal(item.language, 'eng');
  assert.deepEqual(item.collections, ['netlabels', 'community']);
});

test('toCatalogItem rejects disallowed or incomplete docs', () => {
  assert.equal(toCatalogItem(makeDoc({ identifier: 'x', licenseurl: 'https://example.com/licence' })), null);
  assert.equal(toCatalogItem(makeDoc({ identifier: 'x', licenseurl: null })), null);
  assert.equal(toCatalogItem(makeDoc({ identifier: 'x', title: '   ' })), null);
  assert.equal(toCatalogItem(makeDoc({ identifier: 'x', title: '<b></b>' })), null);
  assert.equal(toCatalogItem(makeDoc({ identifier: '../bad' })), null);
  assert.equal(toCatalogItem({}), null);
  const minimal = toCatalogItem({ identifier: 'bare', title: 'Bare', licenseurl: 'https://creativecommons.org/publicdomain/zero/1.0/' });
  assert.ok(minimal);
  assert.equal(minimal.creator, '');
  assert.equal(minimal.downloads, 0);
  assert.equal(minimal.weekDownloads, null);
  assert.equal(minimal.date, null);
  assert.equal(minimal.language, null);
});

test('toCatalogItem parses metadata-style records (semicolon subjects, array licence, ISO language)', () => {
  const meta = makeMeta({
    identifier: 'Macroform2011',
    title: 'Macroform 2011',
    creator: 'Macroform',
    licenseurl: 'http://creativecommons.org/licenses/by-nc-sa/3.0/',
    subject: 'instrumental; electronica',
    description: 'Instrumental tracks from Macroform',
    publicdate: '2011-12-16 01:37:43',
    language: 'eng',
    collection: ['opensource_audio', 'community'],
  });
  const item = toCatalogItem(meta.metadata as Record<string, unknown>);
  assert.ok(item);
  assert.deepEqual(item.subjects, ['instrumental', 'electronica']);
  assert.equal(item.license.name, 'CC BY-NC-SA 3.0');
  assert.equal(item.addedDate, '2011-12-16T01:37:43Z');
  assert.equal(item.downloads, 0);
});

test('extractTracks picks MP3s, dedupes low-bitrate copies and builds playable URLs', () => {
  const item = makeItem({ identifier: 'rel-1', title: 'Release One', creator: 'Fallback Artist' });
  const files = [
    { name: '01 - Opening.mp3', format: 'VBR MP3', title: 'Opening', artist: 'Artist A', album: 'Album A', track: '01', length: '04:29', size: '5000000', source: 'original' },
    { name: '01 - Opening_64kb.mp3', format: '64Kbps MP3', title: 'Opening', size: '500000', source: 'derivative' },
    { name: 'Track_2.mp3', format: 'VBR MP3', length: '214.64', size: '4000000', source: 'derivative', original: 'Track_2.flac' },
    { name: 'Song_128kb.mp3', format: '128Kbps MP3', size: '900000', source: 'derivative' },
    { name: 'Song.mp3', format: 'VBR MP3', size: '600000', source: 'derivative' },
    { name: 'My Song + More.mp3', format: 'VBR MP3', size: '700', source: 'original' },
    { name: 'cover.jpg', format: 'JPEG', size: '1000' },
    { name: '._hidden.mp3', size: '1000' },
    { name: '__MACOSX/ghost.mp3', size: '1000' },
    { name: 'empty.mp3', size: '0' },
    { name: 'notes.txt', size: '10' },
    { name: 'archive.mp3.zip', size: '999' },
  ];
  const tracks = extractTracks('rel-1', files, item);
  assert.equal(tracks.length, 4);
  assert.deepEqual(tracks.map((t) => t.title), ['Opening', 'Track 2', 'Song', 'My Song + More']);
  const [opening, track2, song, spaced] = tracks;
  assert.equal(opening.artist, 'Artist A');
  assert.equal(opening.album, 'Album A');
  assert.equal(opening.durationSec, 269);
  assert.equal(opening.trackNumber, '01');
  assert.equal(opening.sizeBytes, 5000000);
  assert.equal(opening.url, 'https://archive.org/download/rel-1/01%20-%20Opening.mp3');
  assert.equal(opening.id, 'rel-1/01 - Opening.mp3');
  assert.equal(opening.license.kind, 'cc-by');
  assert.equal(track2.artist, 'Fallback Artist');
  assert.equal(track2.album, 'Release One');
  assert.equal(track2.durationSec, 214.64);
  assert.equal(track2.sizeBytes, 4000000);
  assert.equal(song.sizeBytes, 900000, 'larger derivative wins for the same base name');
  assert.equal(spaced.url, 'https://archive.org/download/rel-1/My%20Song%20%2B%20More.mp3');
  assert.equal(trackFromIndexed(item, toIndexedTrack(opening)).url, opening.url);
});

test('extractTracks returns an empty list when an item has no MP3 files', () => {
  const item = makeItem({ identifier: 'flac-only' });
  assert.deepEqual(extractTracks('flac-only', [{ name: 'song.flac', format: 'FLAC', size: '1000' }], item), []);
  assert.deepEqual(extractTracks('flac-only', [], item), []);
});

test('CatalogIndex merges, updates, keeps tracks and attaches resolved tracks', () => {
  const index = new CatalogIndex(100);
  const a = makeItem({ identifier: 'a', title: 'A', downloads: 10 });
  const b = makeItem({ identifier: 'b', title: 'B', downloads: 20 });
  assert.equal(index.merge([a, b], 1000), 2);
  assert.equal(index.size, 2);
  assert.equal(index.updatedAt, 1000);
  assert.equal(index.attachTracks('a', [makeTrack('a1.mp3', 'Track One')], 1100), true);
  assert.equal(index.attachTracks('missing', [makeTrack('x.mp3', 'X')], 1100), false);

  // Update without tracks keeps the attached tracks.
  const updated = makeItem({ identifier: 'a', title: 'A renamed', downloads: 99, description: 'longer description here' });
  assert.equal(index.merge([updated], 1200), 0);
  const stored = index.get('a');
  assert.ok(stored);
  assert.equal(stored.title, 'A renamed');
  assert.equal(stored.downloads, 99);
  assert.equal(stored.tracks?.length, 1);
  assert.equal(stored.tracks?.[0].title, 'Track One');
  assert.equal(index.updatedAt, 1200);
  assert.deepEqual(index.stats(), { indexed: 2, totalInArchive: null, updatedAt: 1200 });
  index.setTotal(732743, 1300);
  assert.equal(index.totalInArchive, 732743);
  assert.equal(index.totalFetchedAt, 1300);
});

test('CatalogIndex evicts lowest-value items but keeps items with tracks', () => {
  const index = new CatalogIndex(10);
  for (let i = 1; i <= 10; i += 1) index.merge([makeItem({ identifier: `dl-${i}`, downloads: i })], 100);
  // tracked-low has fewer downloads than dl-1..dl-10 (except dl-1..dl-4), so dl-1 is evicted first.
  index.merge([makeItem({ identifier: 'tracked-low', downloads: 5 })], 100);
  assert.equal(index.get('dl-1'), undefined);
  assert.equal(index.attachTracks('tracked-low', [makeTrack('t.mp3', 'T')], 100), true);
  // Ten more low-download items arrive at once; the tracked item must survive because tracks are valuable.
  const extras = [];
  for (let i = 1; i <= 10; i += 1) extras.push(makeItem({ identifier: `extra-${i}`, downloads: i }));
  index.merge(extras, 100);
  assert.equal(index.size, 10);
  assert.equal(index.get('tracked-low')?.tracks?.length, 1);
  assert.ok(index.get('dl-10'));
  assert.ok(index.get('extra-10'));
  assert.ok(index.get('dl-6'));
  assert.equal(index.get('extra-1'), undefined);
  assert.equal(index.get('extra-5'), undefined);
  assert.equal(index.get('dl-5'), undefined);
  assert.equal(index.get('dl-2'), undefined, 'dl-2 has fewer downloads than the other untracked survivors');
});

test('CatalogIndex snapshot round-trips and rejects bad snapshots', () => {
  const index = new CatalogIndex(50);
  index.merge([makeItem({ identifier: 'a', downloads: 5 }), makeItem({ identifier: 'b', downloads: 7 })], 2000);
  index.attachTracks('a', [makeTrack('one.mp3', 'One')], 2000);
  index.setTotal(1000, 2000);
  const snapshot = index.snapshot(2500);
  assert.equal(snapshot.version, INDEX_VERSION);
  assert.equal(snapshot.items.length, 2);

  const restored = new CatalogIndex(50);
  assert.equal(restored.loadSnapshot(JSON.parse(JSON.stringify(snapshot))), true);
  assert.equal(restored.size, 2);
  assert.equal(restored.totalInArchive, 1000);
  assert.equal(restored.updatedAt, 2000);
  assert.equal(restored.get('a')?.tracks?.[0].fileName, 'one.mp3');

  const wrongVersion = new CatalogIndex(50);
  assert.equal(wrongVersion.loadSnapshot({ ...snapshot, version: INDEX_VERSION + 1 }), false);
  assert.equal(wrongVersion.loadSnapshot('nope'), false);

  const dirty = new CatalogIndex(50);
  assert.equal(
    dirty.loadSnapshot({
      ...snapshot,
      items: [
        ...snapshot.items,
        { identifier: 'no-licence', title: 'X' },
        { identifier: 'bad-licence', title: 'X', license: { url: 'https://example.com/x' } },
        null,
      ],
    }),
    true,
  );
  assert.equal(dirty.size, 2);

  const trimmed = new CatalogIndex(50);
  trimmed.loadSnapshot(snapshot);
  trimmed.trim(0.5);
  assert.equal(trimmed.size, 1);
  assert.equal(trimmed.get('a')?.identifier, 'a', 'the item with tracks survives');
});

test('memory storage round-trips JSON copies', () => {
  const storage = createMemoryStorage();
  assert.equal(storage.load(), null);
  const index = new CatalogIndex(10);
  index.merge([makeItem({ identifier: 'a' })], 10);
  const snapshot = index.snapshot(20);
  storage.save(snapshot);
  const loaded = storage.load() as { items: { identifier: string }[] };
  assert.equal(loaded.items[0].identifier, 'a');
  loaded.items[0].identifier = 'mutated';
  const again = storage.load() as { items: { identifier: string }[] };
  assert.equal(again.items[0].identifier, 'a');
  storage.clear();
  assert.equal(storage.load(), null);
});

test('web storage adapter handles values, corrupt JSON and quota errors', () => {
  const map = new Map<string, string>();
  const fake: StorageLike = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
  const storage = createWebStorageAdapter(fake, 'test.key');
  assert.equal(storage.load(), null);
  storage.save({ version: INDEX_VERSION, savedAt: 1, updatedAt: 1, totalInArchive: null, totalFetchedAt: null, items: [] });
  assert.ok(map.has('test.key'));
  assert.equal((storage.load() as { version: number }).version, INDEX_VERSION);
  storage.clear();
  assert.equal(storage.load(), null);
  map.set('test.key', '{not json');
  assert.equal(storage.load(), null);

  const full: StorageLike = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const quota = createWebStorageAdapter(full, 'k');
  assert.throws(() => quota.save({ version: INDEX_VERSION, savedAt: 1, updatedAt: 1, totalInArchive: null, totalFetchedAt: null, items: [] }), /Quota/);
  quota.clear();
});
