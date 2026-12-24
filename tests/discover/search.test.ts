import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildArchiveTextQuery,
  buildLyricsQuery,
  createVoiceSearch,
  lyricHitsFromItems,
  searchItems,
  voiceLangFor,
} from '../../src/features/discover/search.ts';
import { makeItem, makeTrack } from './helpers.ts';
import type { CatalogItem } from '../../src/features/discover/types.ts';

function fixtureItems(): CatalogItem[] {
  const rock = makeItem({
    identifier: 'electric-night',
    title: 'Electric Night',
    creator: 'The Sparks',
    subject: ['rock', 'garage rock', 'guitar'],
    description: 'Loud guitars and drums.',
    downloads: 500,
  });
  const jazz = makeItem({
    identifier: 'blue-morning',
    title: 'Blue Morning',
    creator: ['Miles Local', 'Quartet'],
    subject: 'jazz; trumpet',
    description: 'A slow jazz tune with lyrics about rainy streets and lonely nights.',
    downloads: 900,
  });
  const sampler = makeItem({
    identifier: 'label-sampler',
    title: 'Label Sampler 2024',
    creator: 'Label X',
    subject: ['electronic', 'compilation'],
    description: 'Twelve tracks from the label.',
    downloads: 300,
  });
  sampler.tracks = [
    makeTrack('midnight_runner.mp3', 'Midnight Runner', 'DJ Nova', { durationSec: 210 }),
    makeTrack('quiet_field.mp3', 'Quiet Field', 'Label X', { durationSec: 180 }),
  ];
  const german = makeItem({
    identifier: 'frohliche-lieder',
    title: 'Fröhliche Lieder',
    creator: 'Chor Nord',
    subject: ['folk', 'german'],
    description: 'Zehn fröhliche Volkslieder.',
    downloads: 50,
  });
  return [rock, jazz, sampler, german];
}

test('search finds songs and albums by title, ranked above tag-only hits', () => {
  const res = searchItems(fixtureItems(), 'electric night');
  assert.equal(res.songs[0].item.identifier, 'electric-night');
  assert.ok(res.songs[0].matchedIn.includes('title'));
  assert.equal(res.albums[0].item.identifier, 'electric-night');
  assert.ok(res.albums[0].matchedIn.includes('album'));
  assert.equal(res.counts.songs, 1);
});

test('search finds artists and links their songs', () => {
  const res = searchItems(fixtureItems(), 'sparks');
  assert.equal(res.artists.length, 1);
  assert.equal(res.artists[0].name, 'The Sparks');
  assert.equal(res.artists[0].itemCount, 1);
  assert.equal(res.artists[0].topItem.identifier, 'electric-night');
  const song = res.songs.find((s) => s.item.identifier === 'electric-night');
  assert.ok(song);
  assert.ok(song.matchedIn.includes('artist'));
});

test('search finds songs by tag without making them album hits', () => {
  const res = searchItems(fixtureItems(), 'jazz');
  const song = res.songs.find((s) => s.item.identifier === 'blue-morning');
  assert.ok(song);
  assert.ok(song.matchedIn.includes('tag'));
  assert.equal(res.albums.some((a) => a.item.identifier === 'blue-morning'), false);
});

test('lyrics search requires every word and returns a snippet', () => {
  const res = searchItems(fixtureItems(), 'rainy streets');
  assert.equal(res.lyrics.length, 1);
  const hit = res.lyrics[0];
  assert.equal(hit.item.identifier, 'blue-morning');
  assert.deepEqual(hit.matchedTerms, ['rainy', 'streets']);
  assert.match(hit.snippet, /rainy streets/);
  assert.deepEqual(searchItems(fixtureItems(), 'rainy zebra').lyrics, []);
  assert.ok(searchItems(fixtureItems(), 'rainy').lyrics.length >= 1);
});

test('search matches indexed track titles and artists', () => {
  const res = searchItems(fixtureItems(), 'midnight runner');
  assert.equal(res.songs.length, 1);
  const hit = res.songs[0];
  assert.equal(hit.item.identifier, 'label-sampler');
  assert.ok(hit.track);
  assert.equal(hit.track?.title, 'Midnight Runner');
  assert.equal(hit.track?.artist, 'DJ Nova');
  assert.equal(hit.track?.url, 'https://archive.org/download/label-sampler/midnight_runner.mp3');
  assert.ok(hit.matchedIn.includes('track'));

  const byTrackArtist = searchItems(fixtureItems(), 'dj nova');
  assert.equal(byTrackArtist.songs[0].track?.title, 'Midnight Runner');
  assert.ok(byTrackArtist.songs[0].matchedIn.includes('artist'));
});

test('release title match still appears as a song when track titles do not match', () => {
  const res = searchItems(fixtureItems(), 'label sampler');
  assert.ok(res.albums.some((a) => a.item.identifier === 'label-sampler'));
  const song = res.songs.find((s) => s.item.identifier === 'label-sampler');
  assert.ok(song);
  assert.equal(song.track, undefined);
  assert.ok(song.matchedIn.includes('title'));
});

test('search ignores case and diacritics', () => {
  assert.equal(searchItems(fixtureItems(), 'FROHLICHE').songs[0].item.identifier, 'frohliche-lieder');
  assert.equal(searchItems(fixtureItems(), 'fröhliche lieder').songs[0].item.identifier, 'frohliche-lieder');
  assert.equal(searchItems(fixtureItems(), 'Frohliche').albums.length, 1);
});

test('search returns honest empty results for empty queries and misses', () => {
  const empty = searchItems(fixtureItems(), '   ');
  assert.equal(empty.songs.length, 0);
  assert.deepEqual(empty.counts, { songs: 0, artists: 0, albums: 0, lyrics: 0 });
  assert.equal(empty.tokens.length, 0);
  const miss = searchItems(fixtureItems(), 'zzzzz');
  assert.equal(miss.counts.songs + miss.counts.artists + miss.counts.albums + miss.counts.lyrics, 0);
  assert.equal(miss.indexed, 4);
});

test('search reports totals before the limit is applied', () => {
  const res = searchItems(fixtureItems(), 'the label', { limit: 1 });
  assert.ok(res.songs.length <= 1);
  assert.ok(res.counts.songs >= res.songs.length);
  assert.equal(res.indexed, 4);
  assert.equal(res.indexTotal, null);
  const withMeta = searchItems(fixtureItems(), 'jazz', { indexed: 4, indexTotal: 732743 });
  assert.equal(withMeta.indexTotal, 732743);
});

test('buildArchiveTextQuery sanitises input and drops filler words', () => {
  assert.equal(
    buildArchiveTextQuery('Rock and Roll'),
    '(title:"rock" OR creator:"rock" OR subject:"rock" OR description:"rock") AND (title:"roll" OR creator:"roll" OR subject:"roll" OR description:"roll")',
  );
  const injected = buildArchiveTextQuery('jazz" OR licenseurl:*:* OR title:"x');
  assert.ok(injected);
  assert.ok(!injected.includes('*:*'));
  assert.ok(!injected.includes('licenseurl:*'));
  assert.ok(injected.startsWith('(title:"jazz"'));
  assert.ok(injected.includes('(title:"licenseurl"'));
  assert.ok(!injected.includes('title:"x"'), 'single letters are dropped when longer words exist');
  assert.equal(buildArchiveTextQuery('a'), '(title:"a" OR creator:"a" OR subject:"a" OR description:"a")');
  assert.equal(buildArchiveTextQuery('   '), null);
  assert.equal(buildArchiveTextQuery('and or the'), '(title:"and" OR creator:"and" OR subject:"and" OR description:"and") AND (title:"or" OR creator:"or" OR subject:"or" OR description:"or") AND (title:"the" OR creator:"the" OR subject:"the" OR description:"the")');
  const many = buildArchiveTextQuery('a1 b2 c3 d4 e5 f6 g7 h8 i9 j10');
  assert.equal((many ?? '').split(' AND ').length, 8);
});

test('buildLyricsQuery targets description fields only', () => {
  assert.equal(buildLyricsQuery('Rainy Streets'), 'description:"rainy" AND description:"streets"');
  assert.equal(buildLyricsQuery('raín and streets'), 'description:"raín" AND description:"streets"');
  assert.equal(buildLyricsQuery(''), null);
});

test('lyricHitsFromItems builds hits with snippets from archive items', () => {
  const items = fixtureItems();
  const hits = lyricHitsFromItems(items, 'rainy streets');
  assert.equal(hits.length, 1);
  assert.equal(hits[0].item.identifier, 'blue-morning');
  assert.ok(hits[0].snippet.includes('rainy streets'));
  assert.deepEqual(lyricHitsFromItems(items, 'rainy nothing'), []);
  assert.deepEqual(lyricHitsFromItems(items, ''), []);
});

/* ----------------------------- voice search ----------------------------- */

interface FakeRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: unknown) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  started: number;
  stopped: number;
  aborted: number;
  start(): void;
  stop(): void;
  abort(): void;
}

function makeFakeCtor(): { Ctor: new () => unknown; instances: FakeRecognition[] } {
  const instances: FakeRecognition[] = [];
  class Fake implements FakeRecognition {
    lang = '';
    continuous = true;
    interimResults = false;
    maxAlternatives = 1;
    onresult: ((event: unknown) => void) | null = null;
    onerror: ((event: { error?: string }) => void) | null = null;
    onend: (() => void) | null = null;
    started = 0;
    stopped = 0;
    aborted = 0;
    constructor() {
      instances.push(this);
    }
    start(): void {
      this.started += 1;
    }
    stop(): void {
      this.stopped += 1;
    }
    abort(): void {
      this.aborted += 1;
    }
  }
  return { Ctor: Fake, instances };
}

test('voice search reports unsupported when the browser has no SpeechRecognition', () => {
  const adapter = createVoiceSearch({ getSpeechRecognition: () => null });
  assert.equal(adapter.supported, false);
  const errors: string[] = [];
  adapter.start({ lang: 'en-US', onResult: () => {}, onError: (code) => errors.push(code) });
  assert.deepEqual(errors, ['unsupported']);
  adapter.stop();
  adapter.abort();
});

test('voice search configures recognition, forwards interim and final results', () => {
  const fake = makeFakeCtor();
  const adapter = createVoiceSearch({ getSpeechRecognition: () => fake.Ctor as unknown as new () => never });
  assert.equal(adapter.supported, true);
  const results: [string, boolean][] = [];
  const states: boolean[] = [];
  adapter.start({
    lang: 'de-DE',
    onResult: (text, isFinal) => results.push([text, isFinal]),
    onError: () => {},
    onStateChange: (listening) => states.push(listening),
  });
  assert.equal(fake.instances.length, 1);
  const rec = fake.instances[0];
  assert.equal(rec.lang, 'de-DE');
  assert.equal(rec.continuous, false);
  assert.equal(rec.interimResults, true);
  assert.equal(rec.maxAlternatives, 1);
  assert.equal(rec.started, 1);
  assert.deepEqual(states, [true]);

  rec.onresult?.({ resultIndex: 0, results: [{ 0: { transcript: 'ruhiger jazz' }, isFinal: false, length: 1 }] });
  rec.onresult?.({
    resultIndex: 0,
    results: [
      { 0: { transcript: 'ruhiger jazz' }, isFinal: true, length: 1 },
      { 0: { transcript: 'für lernen' }, isFinal: false, length: 1 },
    ],
  });
  assert.deepEqual(results, [
    ['ruhiger jazz', false],
    ['ruhiger jazz', true],
    ['für lernen', false],
  ]);
  rec.onend?.();
  assert.deepEqual(states, [true, false]);
});

test('voice search maps errors, stops and aborts', () => {
  const fake = makeFakeCtor();
  const adapter = createVoiceSearch({ getSpeechRecognition: () => fake.Ctor as unknown as new () => never });
  const errors: string[] = [];
  adapter.start({ lang: 'en-US', onResult: () => {}, onError: (code) => errors.push(code) });
  const rec = fake.instances[0];
  rec.onerror?.({ error: 'not-allowed' });
  rec.onerror?.({ error: 'something-new' });
  assert.deepEqual(errors, ['not-allowed', 'unknown']);
  adapter.stop();
  assert.equal(rec.stopped, 1);
  adapter.start({ lang: 'en-US', onResult: () => {}, onError: () => {} });
  const second = fake.instances[1];
  adapter.abort();
  assert.equal(second.aborted, 1);
  assert.equal(voiceLangFor('en'), 'en-US');
  assert.equal(voiceLangFor('de'), 'de-DE');
});
