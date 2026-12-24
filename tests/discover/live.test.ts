/**
 * Live integration tests against archive.org. Skipped unless LIVE=1 is set.
 * Run with: LIVE=1 node --test tests/discover/live.test.ts
 * These tests hit the real network and take about 30-60 seconds.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ArchiveClient, CATALOG_BASE_QUERY, downloadUrl } from '../../src/features/discover/archive.ts';
import { DiscoverService } from '../../src/features/discover/service.ts';

const LIVE = process.env.LIVE === '1';
const liveTest = LIVE ? test : test.skip;

function createLiveService(): DiscoverService {
  return new DiscoverService({ storage: null, rows: 10, retries: 1, retryDelayMs: 800, timeoutMs: 20000, maxIndexItems: 400 });
}

liveTest('the free catalog has more than 700,000 items (numFound of the base query)', async () => {
  const client = new ArchiveClient({ retries: 1, retryDelayMs: 800 });
  const res = await client.search({ q: CATALOG_BASE_QUERY, rows: 0 });
  assert.ok(res.numFound > 700000, `numFound was ${res.numFound}`);
});

liveTest('trending, new releases and recently added return real sorted items', async () => {
  const service = createLiveService();
  const [trending, releases, recent] = await Promise.all([
    service.getTrending({ limit: 5 }),
    service.getNewReleases({ limit: 5 }),
    service.getRecentlyAdded({ limit: 5 }),
  ]);
  assert.equal(trending.status, 'ok');
  assert.ok(trending.total > 100000);
  assert.ok(trending.items.every((i) => i.license.url.startsWith('https://creativecommons.org/')));
  assert.equal(releases.status, 'ok');
  assert.ok(releases.total > 1000);
  for (const item of releases.items) {
    assert.ok(item.date);
    assert.ok(item.date <= new Date().toISOString().slice(0, 10), `release date ${item.date} is not in the future`);
  }
  assert.equal(recent.status, 'ok');
  const dates = recent.items.map((i) => i.addedDate ?? '');
  assert.deepEqual(dates, dates.slice().sort().reverse(), 'recently added is sorted newest first');
  console.log('live trending:', trending.items.map((i) => `${i.identifier} (${i.weekDownloads ?? 0} week)`).join(', '));
  console.log('live new releases:', releases.items.map((i) => `${i.identifier} (${i.date})`).join(', '));
  console.log('live recently added:', recent.items.map((i) => `${i.identifier} (${i.addedDate})`).join(', '));
});

liveTest('genre pages, mood pages, collection charts and country charts have real totals', async () => {
  const service = createLiveService();
  const jazz = await service.getGenrePage('jazz', { limit: 5 });
  assert.equal(jazz.status, 'ok');
  assert.ok(jazz.total > 10000, `jazz total ${jazz.total}`);
  const ambient = await service.getMoodPage('calm', { limit: 5 });
  assert.equal(ambient.status, 'ok');
  assert.ok(ambient.total > 1000, `calm total ${ambient.total}`);
  const netlabels = await service.getCollectionChart('netlabels', { limit: 5 });
  assert.equal(netlabels.status, 'ok');
  assert.ok(netlabels.total > 50000, `netlabels total ${netlabels.total}`);
  const germany = await service.getCountryChart('germany', { limit: 5 });
  assert.equal(germany.status, 'ok');
  assert.ok(germany.total > 100, `germany total ${germany.total}`);
  console.log('live totals: jazz', jazz.total, '| calm', ambient.total, '| netlabels', netlabels.total, '| germany', germany.total);
});

liveTest('a search for a nonsense word reports an honest zero-result answer', async () => {
  const service = createLiveService();
  const outcome = await service.search('zzzqqqxxx-nothing-matches-this', { live: true, limit: 5 });
  assert.equal(outcome.archiveTried, true);
  assert.equal(outcome.archive?.source, 'live');
  assert.equal(outcome.archive?.total, 0);
  assert.equal(outcome.archive?.status, 'empty');
  assert.equal(outcome.local.counts.songs, 0);
});

liveTest('text search and lyrics search return real archive hits', async () => {
  const service = createLiveService();
  const text = await service.search('Macroform electronica', { live: true, limit: 5 });
  assert.equal(text.archive?.status, 'ok');
  assert.ok((text.archive?.total ?? 0) > 0);
  assert.ok(text.archive?.items.some((i) => i.identifier === 'Macroform2011'));
  const lyrics = await service.searchLyrics('lyrics heartbreak', { live: true, limit: 5 });
  assert.equal(lyrics.archive?.status, 'ok');
  assert.ok(lyrics.archiveHits.length > 0, 'archive lyrics query returns hits');
  assert.ok((lyrics.archive?.total ?? 0) > 0);
  console.log('live lyrics total:', lyrics.archive?.total, 'first:', lyrics.archiveHits[0]?.item.identifier, '| snippet:', lyrics.archiveHits[0]?.snippet);
});

liveTest('Macroform2011 resolves to playable MP3 tracks with licence details', async () => {
  const service = createLiveService();
  const res = await service.resolveTracks('Macroform2011');
  assert.equal(res.status, 'ok');
  assert.ok(res.tracks.length >= 10, `found ${res.tracks.length} tracks`);
  const first = res.tracks[0];
  assert.equal(first.license.name, 'CC BY-NC-SA 3.0');
  assert.equal(first.license.url, 'https://creativecommons.org/licenses/by-nc-sa/3.0/');
  assert.equal(first.artist, 'Macroform');
  assert.ok(first.url.startsWith('https://archive.org/download/Macroform2011/'));
  assert.ok(first.durationSec && first.durationSec > 60);
  const lightYears = res.tracks.find((t) => t.fileName === 'Macroform-600LightYears.mp3');
  assert.ok(lightYears, 'the measured file is present');
  console.log('live Macroform2011 tracks:', res.tracks.length, '| first:', first.title, '| file:', lightYears?.fileName, '| bytes:', lightYears?.sizeBytes);
});

liveTest('the Macroform MP3 answers 302 then 206 with audio/mpeg and open CORS', async () => {
  const url = downloadUrl('Macroform2011', 'Macroform-600LightYears.mp3');
  const res = await fetch(url, { headers: { Range: 'bytes=0-99' }, redirect: 'follow' });
  assert.equal(res.status, 206);
  assert.match(res.headers.get('content-type') ?? '', /audio\/mpeg/);
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.match(res.headers.get('content-range') ?? '', /^bytes 0-99\/\d+$/);
  await res.body?.cancel();
  console.log('live stream:', res.status, res.headers.get('content-type'), res.headers.get('content-range'), 'cors:', res.headers.get('access-control-allow-origin'));
});

liveTest('similar songs, artist radio, mixes and prompt playlists work on live data', async () => {
  const service = createLiveService();
  const resolved = await service.resolveTracks('Macroform2011');
  assert.equal(resolved.status, 'ok');
  const seed = resolved.item;
  assert.ok(seed);
  const similar = await service.getSimilar(seed, { limit: 8 });
  assert.ok(similar.matches.length > 0, 'Macroform has similar items');
  assert.ok(similar.matches.every((m) => m.item.identifier !== 'Macroform2011'));
  const radio = await service.buildArtistRadio(seed, { size: 8, similar });
  assert.ok(radio.entries.length > 1);
  assert.equal(radio.entries[0].reason, 'seed');
  const mix = await service.getMix('workout', { limit: 5 });
  assert.equal(mix.feed.status, 'ok');
  assert.equal(mix.localFallback, false);
  const parsedPrompt = await service.playlistFromPrompt('ruhiger Jazz zum Lernen ohne Metal 5 Lieder');
  assert.ok(parsedPrompt.status === 'ok' || parsedPrompt.status === 'empty', 'a rule match never produces an error');
  assert.deepEqual(parsedPrompt.parsed.includes.map((r) => `${r.category}:${r.id}`).sort(), ['activity:study', 'genre:jazz', 'mood:calm']);
  assert.deepEqual(parsedPrompt.parsed.excludes.map((r) => `${r.category}:${r.id}`), ['genre:metal']);
  assert.equal(parsedPrompt.parsed.limit, 5);
  const prompt = await service.playlistFromPrompt('jazz 5 lieder');
  assert.equal(prompt.status, 'ok');
  assert.equal(prompt.items.length, 5);
  assert.ok(prompt.total > 0);
  console.log('live similar:', similar.matches.map((m) => `${m.item.identifier} [${m.reasons.join('+')}]`).join(', '));
  console.log('live mix workout total:', mix.feed.total, '| prompt jazz total:', prompt.total, '| first:', prompt.items[0]?.identifier, '| german rules result:', parsedPrompt.status, parsedPrompt.total);
});
