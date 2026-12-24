import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG_BASE_QUERY } from '../../src/features/discover/archive.ts';
import { DiscoverService } from '../../src/features/discover/service.ts';
import type { DiscoverServiceOptions } from '../../src/features/discover/service.ts';
import { FakeArchive, createClock, makeDoc, makeItem, makeMeta } from './helpers.ts';

const BASE = CATALOG_BASE_QUERY;

const blueDoc = makeDoc({
  identifier: 'blue-morning',
  title: 'Blue Morning',
  creator: 'Miles Local',
  subject: 'jazz; trumpet; rainy streets',
  description: 'A slow jazz tune with lyrics about rainy streets and lonely nights.',
  downloads: 900,
  week: 120,
});
const sameArtistDoc = makeDoc({
  identifier: 'miles-live',
  title: 'Live at Home',
  creator: 'Miles Local',
  subject: 'jazz; live',
  downloads: 400,
  week: 40,
});
const tagDoc = makeDoc({
  identifier: 'rainy-day',
  title: 'Rainy Day',
  creator: 'Other Band',
  subject: 'jazz; rainy streets; lo-fi',
  downloads: 300,
  week: 30,
});
const rockDoc = makeDoc({
  identifier: 'rock-only',
  title: 'Rock Only',
  creator: 'Rockers',
  subject: 'rock; guitar',
  downloads: 500,
  week: 50,
});
const workoutDoc = makeDoc({
  identifier: 'pump-it',
  title: 'Pump It',
  creator: 'Gym Crew',
  subject: 'workout; electronic; dance',
  description: 'Energetic beats for training.',
  downloads: 800,
  week: 80,
});

const blue = makeItem({ identifier: 'blue-morning', title: 'Blue Morning', creator: 'Miles Local', subject: 'jazz; trumpet; rainy streets', description: 'A slow jazz tune with lyrics about rainy streets and lonely nights.', downloads: 900 });
const sameArtist = makeItem({ identifier: 'miles-live', title: 'Live at Home', creator: 'Miles Local', subject: 'jazz; live', downloads: 400 });
const tagged = makeItem({ identifier: 'rainy-day', title: 'Rainy Day', creator: 'Other Band', subject: 'jazz; rainy streets; lo-fi', downloads: 300 });
const rocky = makeItem({ identifier: 'rock-only', title: 'Rock Only', creator: 'Rockers', subject: 'rock; guitar', downloads: 500 });
const drift = makeItem({ identifier: 'drift', title: 'Drift', creator: 'Ambient One', subject: 'ambient; drone', description: 'Slow music for sleep.', downloads: 100 });
const pump = makeItem({ identifier: 'pump-it', title: 'Pump It', creator: 'Gym Crew', subject: 'workout; electronic; dance', description: 'Energetic beats.', downloads: 800 });

function makeService(fake: FakeArchive, clock = createClock(), opts: Partial<DiscoverServiceOptions> = {}): DiscoverService {
  return new DiscoverService({
    fetch: fake.fetch,
    storage: null,
    retries: 0,
    retryDelayMs: 0,
    rows: 10,
    now: clock.now,
    ...opts,
  });
}

/* ------------------------------- search ------------------------------ */

test('search uses the local index and does not call the archive when it has hits', async () => {
  const fake = new FakeArchive();
  const service = makeService(fake);
  service.index.merge([blue, rocky]);
  const outcome = await service.search('jazz');
  assert.equal(outcome.archiveTried, false);
  assert.equal(outcome.archive, null);
  assert.equal(outcome.local.songs[0].item.identifier, 'blue-morning');
  assert.equal(outcome.indexed, 2);
  assert.equal(outcome.indexTotal, null);
  assert.equal(fake.searchCalls.length, 0);
});

test('search falls back to the live archive on a local miss and merges hits into the index', async () => {
  const fake = new FakeArchive();
  const zzzDoc = makeDoc({ identifier: 'zzz-night', title: 'Zzz Night', creator: 'Zzz Band', subject: 'dream pop', downloads: 10 });
  fake.searchResponder = (q) => {
    if (q.includes('(title:"zzz"')) return { numFound: 3, docs: [zzzDoc, makeDoc({ identifier: 'bad', licenseurl: 'https://example.com/x' })] };
    return { numFound: 0, docs: [] };
  };
  const service = makeService(fake);
  const outcome = await service.search('Zzz');
  assert.equal(outcome.archiveTried, true);
  assert.ok(outcome.archive);
  assert.equal(outcome.archive?.status, 'ok');
  assert.equal(outcome.archive?.source, 'live');
  assert.equal(outcome.archive?.total, 3);
  assert.equal(outcome.archive?.items[0].identifier, 'zzz-night');
  assert.equal(outcome.archive?.filteredOut, 1);
  assert.equal(
    outcome.archive?.query,
    `${BASE} AND (title:"zzz" OR creator:"zzz" OR subject:"zzz" OR description:"zzz")`,
  );
  assert.equal(outcome.indexed, 1, 'live hits are merged into the local index');
  assert.equal(fake.searchCalls.length, 1);
  assert.equal(fake.searchCalls[0].sort, 'downloads desc');

  // Now the same query is answered from the local index.
  const second = await service.search('Zzz');
  assert.equal(second.archiveTried, false);
  assert.equal(second.local.songs[0].item.identifier, 'zzz-night');
  assert.equal(fake.searchCalls.length, 1);
});

test('search live option: false never fetches, true always fetches', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = () => ({ numFound: 1, docs: [rockDoc] });
  const service = makeService(fake);
  service.index.merge([blue]);

  const localOnly = await service.search('zzz', { live: false });
  assert.equal(localOnly.archiveTried, false);
  assert.equal(fake.searchCalls.length, 0);

  const forced = await service.search('jazz', { live: true });
  assert.equal(forced.archiveTried, true);
  assert.equal(forced.archive?.status, 'ok');
  assert.ok(forced.local.songs.length > 0, 'local results are still returned next to live results');
  assert.equal(fake.searchCalls.length, 1);
});

test('search reports live failures without throwing', async () => {
  const fake = new FakeArchive();
  fake.offline = true;
  const service = makeService(fake);
  const outcome = await service.search('nothing-local');
  assert.equal(outcome.archiveTried, true);
  assert.equal(outcome.archive?.status, 'error');
  assert.equal(outcome.archive?.error, 'network');
  assert.equal(outcome.local.songs.length, 0);
});

test('search ignores empty queries and sanitised no-op queries', async () => {
  const fake = new FakeArchive();
  const service = makeService(fake);
  const empty = await service.search('   ');
  assert.equal(empty.archiveTried, false);
  assert.equal(empty.local.tokens.length, 0);
  const symbols = await service.search('!!! ???');
  assert.equal(symbols.archiveTried, false);
  assert.equal(fake.searchCalls.length, 0);
});

test('lyrics search uses local descriptions first and asks the archive with a description clause', async () => {
  const fake = new FakeArchive();
  const looseDoc = makeDoc({ identifier: 'loose', title: 'Loose', creator: 'X', subject: 'pop', description: 'Only rainy weather here.', licenseurl: 'https://creativecommons.org/licenses/by/4.0/' });
  fake.searchResponder = (q) => {
    assert.ok(q.includes('description:"rainy" AND description:"streets"'));
    return { numFound: 12, docs: [blueDoc, looseDoc] };
  };
  const service = makeService(fake);
  service.index.merge([blue]);

  const local = await service.searchLyrics('rainy streets');
  assert.equal(local.archiveTried, false);
  assert.equal(local.local.length, 1);
  assert.match(local.local[0].snippet, /rainy streets/);
  assert.deepEqual(local.local[0].matchedTerms, ['rainy', 'streets']);
  assert.equal(fake.searchCalls.length, 0);

  const live = await service.searchLyrics('rainy streets', { live: true });
  assert.equal(live.archiveTried, true);
  assert.equal(live.archive?.status, 'ok');
  assert.equal(live.archive?.total, 12);
  assert.equal(live.archiveHits.length, 1, 'archive docs without all words in the description are not shown as lyric hits');
  assert.equal(live.archiveHits[0].item.identifier, 'blue-morning');
  assert.match(live.archiveHits[0].snippet, /rainy streets/);
  assert.equal(
    fake.searchCalls[0].q,
    `${BASE} AND description:"rainy" AND description:"streets"`,
  );
});

test('lyrics search falls back to the live archive on a local miss', async () => {
  const fake = new FakeArchive();
  const lyricDoc = makeDoc({ identifier: 'rainy-day', title: 'Rainy Day', creator: 'Other Band', subject: 'jazz; lo-fi', description: 'Rainy streets and city lights appear in this song.' });
  fake.searchResponder = () => ({ numFound: 1, docs: [lyricDoc] });
  const service = makeService(fake);
  const out = await service.searchLyrics('rainy streets');
  assert.equal(out.archiveTried, true);
  assert.equal(out.local.length, 0);
  assert.equal(out.archiveHits.length, 1);
  assert.equal(out.archiveHits[0].item.identifier, 'rainy-day');
  assert.match(out.archiveHits[0].snippet, /Rainy streets/);
  assert.equal(fake.searchCalls.length, 1);
});

/* --------------------------- similar + radio -------------------------- */

test('getSimilar merges archive and index candidates and explains the matches', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = (q) => {
    assert.ok(q.startsWith(`${BASE} AND (`));
    assert.ok(q.includes('creator:("Miles Local")'));
    assert.ok(q.includes('subject:('));
    return { numFound: 77, docs: [blueDoc, sameArtistDoc, tagDoc, rockDoc] };
  };
  const service = makeService(fake);
  service.index.merge([blue, rocky]);
  const result = await service.getSimilar(blue);
  assert.equal(result.source, 'live');
  assert.equal(result.totalInArchive, 77);
  assert.equal(result.feed?.status, 'ok');
  assert.equal(result.error, undefined);
  assert.equal(result.messageKey, undefined);
  assert.deepEqual(result.matches.map((m) => m.item.identifier), ['miles-live', 'rainy-day']);
  assert.deepEqual(result.matches[0].reasons, ['same-artist', 'shared-tag', 'same-genre']);
  assert.equal(result.matches[0].score, 8.5, 'same artist (5) + shared jazz tag (1.5) + shared jazz genre (2)');
  assert.ok(result.matches[1].reasons.includes('shared-tag'));
  assert.ok(result.matches[1].reasons.includes('same-genre'));
  assert.equal(result.matches.some((m) => m.item.identifier === 'blue-morning'), false, 'seed is excluded');

  const cached = await service.getSimilar(blue);
  assert.equal(cached.source, 'cache');
  assert.equal(fake.searchCalls.length, 1);
});

test('getSimilar falls back to local matches when the archive fails', async () => {
  const fake = new FakeArchive();
  fake.offline = true;
  const service = makeService(fake);
  const offlineNoLocal = await service.getSimilar(blue);
  assert.equal(offlineNoLocal.source, 'none');
  assert.equal(offlineNoLocal.error, 'network');
  assert.deepEqual(offlineNoLocal.matches, []);
  assert.equal(offlineNoLocal.messageKey, 'similar.noMatches');

  service.index.merge([blue, sameArtist, tagged]);
  const fallback = await service.getSimilar(blue);
  assert.equal(fallback.source, 'local-index');
  assert.equal(fallback.error, 'network');
  assert.equal(fallback.messageKey, undefined);
  assert.deepEqual(fallback.matches.map((m) => m.item.identifier), ['miles-live', 'rainy-day']);
});

test('getSimilar reports missing seed data and empty live answers honestly', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = () => ({ numFound: 1, docs: [blueDoc] });
  const service = makeService(fake);
  const bare = makeItem({ identifier: 'bare', title: 'Bare', creator: '', subject: [] });
  const noData = await service.getSimilar(bare);
  assert.equal(noData.feed, null);
  assert.equal(noData.messageKey, 'similar.noSeedData');
  assert.equal(fake.searchCalls.length, 0);

  const lonely = await service.getSimilar(blue);
  assert.equal(lonely.feed?.status, 'ok');
  assert.deepEqual(lonely.matches, []);
  assert.equal(lonely.messageKey, 'similar.noMatches');
  assert.equal(lonely.totalInArchive, 1);
});

test('buildArtistRadio returns a queue with the seed first and similar items after it', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = () => ({ numFound: 4, docs: [blueDoc, sameArtistDoc, tagDoc, rockDoc] });
  const service = makeService(fake);
  service.index.merge([blue]);
  const radio = await service.buildArtistRadio(blue, { size: 3 });
  assert.equal(radio.status, 'ok');
  assert.equal(radio.insufficient, false);
  assert.equal(radio.entries.length, 3);
  assert.equal(radio.entries[0].item.identifier, 'blue-morning');
  assert.equal(radio.entries[0].reason, 'seed');
  assert.deepEqual(radio.entries.slice(1).map((e) => e.item.identifier).sort(), ['miles-live', 'rainy-day']);

  const bare = makeItem({ identifier: 'bare', title: 'Bare', creator: '', subject: [] });
  const lonelyRadio = await service.buildArtistRadio(bare, { size: 5 });
  assert.equal(lonelyRadio.insufficient, true);
  assert.deepEqual(lonelyRadio.entries.map((e) => e.item.identifier), ['bare']);
  assert.equal(lonelyRadio.similar.messageKey, 'similar.noSeedData');
});

/* ---------------------------- track files --------------------------- */

function seedMeta(): Record<string, unknown> {
  return makeMeta({
    identifier: 'blue-morning',
    title: 'Blue Morning',
    creator: 'Miles Local',
    licenseurl: 'http://creativecommons.org/licenses/by-nc-sa/3.0/',
    subject: 'jazz; rainy streets',
    description: 'A slow jazz tune.',
    publicdate: '2026-11-02 10:00:00',
    files: [
      { name: '01 - Blue Morning.mp3', format: 'VBR MP3', title: 'Blue Morning', artist: 'Miles Local', album: 'Blue Morning', track: '01', length: '04:29', size: '5000000', source: 'original' },
      { name: '01 - Blue Morning_64kb.mp3', format: '64Kbps MP3', size: '400000', source: 'derivative' },
      { name: '02_Rainy_Streets.mp3', format: 'VBR MP3', length: '214.64', size: '4000000', source: 'derivative' },
      { name: 'cover.jpg', format: 'JPEG', size: '1000' },
      { name: 'lossless.flac', format: 'FLAC', size: '90000000' },
    ],
  });
}

test('resolveTracks reads metadata, attaches tracks to the index and caches the answer', async () => {
  const fake = new FakeArchive();
  fake.meta.set('blue-morning', seedMeta());
  const service = makeService(fake);
  service.index.merge([blue]);

  const res = await service.resolveTracks('blue-morning');
  assert.equal(res.status, 'ok');
  assert.equal(res.reason, undefined);
  assert.equal(res.tracks.length, 2);
  const [first, second] = res.tracks;
  assert.equal(first.title, 'Blue Morning');
  assert.equal(first.artist, 'Miles Local');
  assert.equal(first.album, 'Blue Morning');
  assert.equal(first.durationSec, 269);
  assert.equal(first.trackNumber, '01');
  assert.equal(first.url, 'https://archive.org/download/blue-morning/01%20-%20Blue%20Morning.mp3');
  assert.equal(first.license.name, 'CC BY-NC-SA 3.0');
  assert.equal(first.license.url, 'https://creativecommons.org/licenses/by-nc-sa/3.0/');
  assert.equal(second.title, '02 Rainy Streets');
  assert.equal(second.artist, 'Miles Local');
  assert.equal(second.durationSec, 214.64);
  assert.deepEqual(fake.metaCalls, ['blue-morning']);
  assert.equal(service.index.get('blue-morning')?.tracks?.length, 2);

  // Track titles are now searchable in the local index, with a playable URL.
  const found = await service.search('rainy streets');
  assert.equal(found.archiveTried, false);
  const trackHit = found.local.songs.find((s) => s.track?.title === '02 Rainy Streets');
  assert.ok(trackHit);
  assert.equal(trackHit?.track?.url, 'https://archive.org/download/blue-morning/02_Rainy_Streets.mp3');

  const cached = await service.resolveTracks(blue);
  assert.equal(cached.status, 'ok');
  assert.equal(fake.metaCalls.length, 1, 'second call uses the metadata cache');
  const forced = await service.resolveTracks(blue, { force: true });
  assert.equal(forced.status, 'ok');
  assert.equal(fake.metaCalls.length, 2);
});

test('resolveTracks rejects items without an allowed licence in metadata', async () => {
  const fake = new FakeArchive();
  fake.meta.set('bad', makeMeta({ identifier: 'bad', licenseurl: 'https://example.com/no-licence', files: [{ name: 'a.mp3', size: '1000' }] }));
  fake.meta.set('nolicence', makeMeta({ identifier: 'nolicence', licenseurl: null, files: [{ name: 'a.mp3', size: '1000' }] }));
  const service = makeService(fake);
  const bad = await service.resolveTracks('bad');
  assert.equal(bad.status, 'empty');
  assert.equal(bad.reason, 'license');
  assert.deepEqual(bad.tracks, []);
  assert.equal(service.index.get('bad'), undefined, 'disallowed items are never added to the index');
  const missing = await service.resolveTracks('nolicence');
  assert.equal(missing.reason, 'license');
  assert.equal(missing.status, 'empty');
});

test('resolveTracks reports items without MP3 files, missing items and invalid identifiers', async () => {
  const fake = new FakeArchive();
  fake.meta.set('flac-only', makeMeta({ identifier: 'flac-only', files: [{ name: 'song.flac', format: 'FLAC', size: '5000' }] }));
  const service = makeService(fake);
  const noMp3 = await service.resolveTracks('flac-only');
  assert.equal(noMp3.status, 'empty');
  assert.equal(noMp3.reason, 'no-mp3');
  assert.equal(noMp3.item?.identifier, 'flac-only');
  assert.equal(service.index.get('flac-only')?.tracks, undefined);

  const notFound = await service.resolveTracks('does-not-exist');
  assert.equal(notFound.status, 'empty');
  assert.equal(notFound.reason, 'not-found');

  const callsBefore = fake.metaCalls.length;
  const invalid = await service.resolveTracks('../etc/passwd');
  assert.equal(invalid.status, 'empty');
  assert.equal(invalid.reason, 'invalid');
  assert.equal(fake.metaCalls.length, callsBefore, 'invalid identifiers never reach the network');
});

test('resolveTracks reports network errors and serves stale cached tracks when the archive is down', async () => {
  const fake = new FakeArchive();
  fake.meta.set('blue-morning', seedMeta());
  const clock = createClock();
  const service = makeService(fake, clock, { cacheTtlMs: 1000 });

  fake.offline = true;
  const offline = await service.resolveTracks('blue-morning');
  assert.equal(offline.status, 'error');
  assert.equal(offline.reason, 'network');
  assert.deepEqual(offline.tracks, []);

  fake.offline = false;
  const ok = await service.resolveTracks('blue-morning');
  assert.equal(ok.status, 'ok');
  clock.advance(5000);
  fake.offline = true;
  const stale = await service.resolveTracks('blue-morning');
  assert.equal(stale.status, 'ok');
  assert.equal(stale.stale, true);
  assert.equal(stale.tracks.length, 2);
  assert.equal(fake.metaCalls.filter((id) => id === 'blue-morning').length, 1, 'only the live call reached the metadata handler');
  const metaAttempts = fake.calls.filter((c) => c.path === '/metadata/blue-morning').length;
  assert.equal(metaAttempts, 3, 'failed attempt + live call + stale-cache attempt');
});

test('resolveTracks keeps the item creator when the metadata title changes', async () => {
  const fake = new FakeArchive();
  fake.meta.set('retitled', makeMeta({ identifier: 'retitled', title: 'Better Title', creator: 'New Artist', files: [{ name: 'a.mp3', title: 'A', size: '1000' }] }));
  const service = makeService(fake);
  service.index.merge([makeItem({ identifier: 'retitled', title: 'Old Title', creator: 'Old Artist' })]);
  const res = await service.resolveTracks('retitled');
  assert.equal(res.status, 'ok');
  assert.equal(res.item?.title, 'Better Title');
  assert.equal(res.item?.creator, 'New Artist');
  assert.equal(res.tracks[0].artist, 'New Artist');
  assert.equal(service.index.get('retitled')?.title, 'Better Title');
});

/* --------------------------- mixes + prompt -------------------------- */

test('getMix builds rule-based mixes from the archive and labels the rules', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = (q) => {
    assert.ok(q.startsWith(`${BASE} AND subject:(`));
    assert.ok(q.includes(' AND NOT subject:('));
    assert.ok(q.includes('"workout"'));
    return { numFound: 68513, docs: [workoutDoc, makeDoc({ identifier: 'bad', licenseurl: null })] };
  };
  const service = makeService(fake);
  const mix = await service.getMix('workout');
  assert.equal(mix.mixId, 'workout');
  assert.equal(mix.definition.labelEn, 'Workout');
  assert.equal(mix.localFallback, false);
  assert.equal(mix.feed.status, 'ok');
  assert.equal(mix.feed.source, 'live');
  assert.equal(mix.feed.total, 68513);
  assert.equal(mix.feed.filteredOut, 1);
  assert.equal(mix.feed.items[0].identifier, 'pump-it');
  await assert.rejects(() => service.getMix('party'), RangeError);
});

test('getMix falls back to local rule matching when the archive is offline', async () => {
  const fake = new FakeArchive();
  fake.offline = true;
  const service = makeService(fake);
  service.index.merge([drift, blue]);

  const sleep = await service.getMix('sleep');
  assert.equal(sleep.localFallback, true);
  assert.equal(sleep.feed.status, 'ok');
  assert.equal(sleep.feed.source, 'local-index');
  assert.equal(sleep.feed.totalKnown, false);
  assert.equal(sleep.feed.error, 'network');
  assert.deepEqual(sleep.feed.items.map((i) => i.identifier), ['drift']);

  const workout = await service.getMix('workout');
  assert.equal(workout.localFallback, false, 'no local item matches the workout rules');
  assert.equal(workout.feed.status, 'error');
  assert.equal(workout.feed.error, 'network');
  assert.deepEqual(workout.feed.items, []);

  service.index.merge([pump]);
  const workoutFallback = await service.getMix('workout');
  assert.equal(workoutFallback.localFallback, true);
  assert.deepEqual(workoutFallback.feed.items.map((i) => i.identifier), ['pump-it']);
});

test('getMix reports an honest empty archive answer', async () => {
  const fake = new FakeArchive();
  const service = makeService(fake);
  const mix = await service.getMix('study');
  assert.equal(mix.localFallback, false);
  assert.equal(mix.feed.status, 'empty');
  assert.equal(mix.feed.total, 0);
  assert.equal(mix.feed.totalKnown, true);
  assert.deepEqual(mix.feed.items, []);
});

test('playlistFromPrompt builds a query from parsed rules, limits rows and reports totals', async () => {
  const fake = new FakeArchive();
  fake.searchResponder = (q, call) => {
    assert.ok(q.startsWith(`${BASE} AND subject:(`));
    assert.ok(q.includes('"relaxation"'));
    assert.ok(q.includes('"jazz"'));
    assert.equal(call.rows, 7);
    return { numFound: 42, docs: [blueDoc] };
  };
  const service = makeService(fake);
  const result = await service.playlistFromPrompt('calm jazz 7 songs');
  assert.equal(result.status, 'ok');
  assert.equal(result.source, 'live');
  assert.equal(result.localFallback, false);
  assert.equal(result.total, 42);
  assert.equal(result.totalKnown, true);
  assert.equal(result.items[0].identifier, 'blue-morning');
  assert.equal(result.parsed.limit, 7);
  assert.deepEqual(result.parsed.includes.map((r) => `${r.category}:${r.id}`).sort(), ['genre:jazz', 'mood:calm']);
  assert.equal(fake.searchCalls.length, 1);
  assert.equal(fake.searchCalls[0].sort, 'downloads desc');
});

test('playlistFromPrompt reports no rules, empty results and errors honestly', async () => {
  const fake = new FakeArchive();
  const clock = createClock();
  const service = makeService(fake, clock);

  const noRules = await service.playlistFromPrompt('hello wonderful planet');
  assert.equal(noRules.status, 'no-rules');
  assert.equal(noRules.feed, null);
  assert.equal(noRules.source, 'none');
  assert.equal(noRules.items.length, 0);
  assert.deepEqual(noRules.parsed.ignoredWords, ['hello', 'wonderful', 'planet']);
  assert.equal(fake.searchCalls.length, 0);

  const empty = await service.playlistFromPrompt('jazz');
  assert.equal(empty.status, 'empty');
  assert.equal(empty.total, 0);
  assert.equal(empty.totalKnown, true);
  assert.equal(empty.source, 'live');
  assert.deepEqual(empty.items, []);
  assert.equal(fake.searchCalls.length, 1);

  fake.offline = true;
  const error = await service.playlistFromPrompt('metal');
  assert.equal(error.status, 'error');
  assert.equal(error.error, 'network');
  assert.equal(error.source, 'none');
  assert.equal(error.localFallback, false);
  assert.deepEqual(error.items, []);
});

test('playlistFromPrompt falls back to local rule matching when the archive is offline', async () => {
  const fake = new FakeArchive();
  fake.offline = true;
  const service = makeService(fake);
  const calmJazzItem = makeItem({
    identifier: 'blue-morning',
    title: 'Blue Morning',
    creator: 'Miles Local',
    subject: 'jazz; relaxation; rainy streets',
    description: 'A slow tune about rainy streets.',
    downloads: 900,
  });
  service.index.merge([calmJazzItem, rocky, drift]);

  const calmJazz = await service.playlistFromPrompt('calm jazz');
  assert.equal(calmJazz.status, 'ok');
  assert.equal(calmJazz.localFallback, true);
  assert.equal(calmJazz.source, 'local-index');
  assert.equal(calmJazz.totalKnown, false);
  assert.equal(calmJazz.total, 1);
  assert.equal(calmJazz.error, 'network');
  assert.deepEqual(calmJazz.items.map((i) => i.identifier), ['blue-morning']);

  const jazzNotRock = await service.playlistFromPrompt('jazz not rock');
  assert.equal(jazzNotRock.localFallback, true);
  assert.deepEqual(jazzNotRock.items.map((i) => i.identifier), ['blue-morning']);

  const onlyExclude = await service.playlistFromPrompt('ohne jazz');
  assert.equal(onlyExclude.localFallback, true);
  assert.deepEqual(onlyExclude.items.map((i) => i.identifier).sort(), ['drift', 'rock-only']);
});
