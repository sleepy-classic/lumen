import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CATALOG_BASE_QUERY } from '../../src/features/discover/archive.ts';
import { DiscoverService } from '../../src/features/discover/service.ts';
import type { DiscoverServiceOptions } from '../../src/features/discover/service.ts';
import type { IndexStorage, PersistedIndex } from '../../src/features/discover/catalog.ts';
import { FakeArchive, createClock, makeDoc } from './helpers.ts';

const BASE = CATALOG_BASE_QUERY;

const blueDoc = makeDoc({
  identifier: 'blue-morning',
  title: 'Blue Morning',
  creator: 'Miles Local',
  subject: 'jazz; trumpet; rainy streets',
  description: 'A slow jazz tune with lyrics about rainy streets.',
  downloads: 900,
  week: 120,
  date: '2026-11-01T00:00:00Z',
  publicdate: '2026-11-02 10:00:00',
});
const rockDoc = makeDoc({
  identifier: 'electric-night',
  title: 'Electric Night',
  creator: 'The Sparks',
  subject: ['rock', 'garage rock'],
  description: 'Loud guitars and drums.',
  downloads: 500,
  week: 300,
  date: '2026-10-01T00:00:00Z',
  publicdate: '2026-10-02 10:00:00',
});
const calmDoc = makeDoc({
  identifier: 'calm-sea',
  title: 'Calm Sea',
  creator: 'Ocean Band',
  subject: ['ambient', 'relaxation'],
  description: 'Music for sleep and study.',
  downloads: 50,
  week: 5,
  date: '2026-09-01T00:00:00Z',
  publicdate: '2026-09-02 10:00:00',
});
const badLicenceDoc = makeDoc({ identifier: 'bad-licence', title: 'Not Allowed', licenseurl: 'https://example.com/licence', downloads: 9999 });

/** Responder that routes by the distinctive part of each query. */
function routedResponder(fake: FakeArchive): void {
  fake.searchResponder = (q, call) => {
    if (q === BASE && call.rows === 0) return { numFound: 732743, docs: [] };
    if (call.sort === 'week desc' && q === BASE) return { numFound: 55, docs: [rockDoc, blueDoc, badLicenceDoc] };
    if (call.sort === 'date desc') return { numFound: 32337, docs: [blueDoc, rockDoc] };
    if (call.sort === 'publicdate desc') return { numFound: 732743, docs: [calmDoc, blueDoc] };
    if (q.includes('collection:(netlabels)')) return { numFound: 61665, docs: [blueDoc] };
    if (q.includes('collection:(audio_music)')) return { numFound: 95684, docs: [rockDoc] };
    if (q.includes('collection:(opensource_audio)')) return { numFound: 576886, docs: [calmDoc] };
    if (q.includes('"jazz"')) return { numFound: 48249, docs: [blueDoc, badLicenceDoc] };
    if (q.includes('"rock"')) return { numFound: 21223, docs: [rockDoc] };
    if (q.includes('"relaxation"')) return { numFound: 8549, docs: [calmDoc] };
    if (q.includes('"germany"')) return { numFound: 770, docs: [] };
    return { numFound: 0, docs: [] };
  };
}

function makeService(fake: FakeArchive, clock: ReturnType<typeof createClock>, opts: Partial<DiscoverServiceOptions> = {}): DiscoverService {
  return new DiscoverService({
    fetch: fake.fetch,
    storage: null,
    retries: 0,
    retryDelayMs: 0,
    rows: 5,
    concurrency: 4,
    now: clock.now,
    ...opts,
  });
}

test('getTrending uses the base query sorted by week downloads and caches the answer', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);

  const first = await service.getTrending();
  assert.equal(first.status, 'ok');
  assert.equal(first.source, 'live');
  assert.equal(first.total, 55);
  assert.equal(first.totalKnown, true);
  assert.equal(first.stale, false);
  assert.deepEqual(first.items.map((i) => i.identifier), ['electric-night', 'blue-morning']);
  assert.equal(first.filteredOut, 1, 'the non-CC doc is dropped and counted');
  assert.equal(first.indexed, 2);
  assert.equal(fake.searchCalls.length, 1);
  assert.equal(fake.searchCalls[0].q, BASE);
  assert.equal(fake.searchCalls[0].sort, 'week desc');
  assert.equal(fake.searchCalls[0].rows, 5);

  const second = await service.getTrending();
  assert.equal(second.source, 'cache');
  assert.equal(second.status, 'ok');
  assert.equal(second.stale, false);
  assert.equal(second.total, 55);
  assert.equal(fake.searchCalls.length, 1, 'cache hit makes no new request');
});

test('concurrent identical feed calls share one request', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);
  const [a, b] = await Promise.all([service.getTrending(), service.getTrending()]);
  assert.equal(a.status, 'ok');
  assert.equal(b.status, 'ok');
  assert.equal(fake.searchCalls.length, 1);
});

test('new releases use a 12-month date window sorted by date desc', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock(Date.UTC(2026, 11, 24, 12, 0, 0));
  const service = makeService(fake, clock);
  const res = await service.getNewReleases();
  assert.equal(res.status, 'ok');
  assert.equal(res.total, 32337);
  const call = fake.searchCalls[0];
  assert.equal(call.sort, 'date desc');
  assert.ok(call.q.startsWith(`${BASE} AND date:[2025-12-24 TO 2026-12-24]`));
  assert.deepEqual(res.items.map((i) => i.identifier), ['blue-morning', 'electric-night']);
});

test('recently added uses publicdate desc on the base query', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);
  const res = await service.getRecentlyAdded();
  assert.equal(res.status, 'ok');
  assert.equal(fake.searchCalls[0].sort, 'publicdate desc');
  assert.equal(fake.searchCalls[0].q, BASE);
  assert.deepEqual(res.items.map((i) => i.identifier), ['calm-sea', 'blue-morning']);
});

test('genre, mood, collection and country feeds build the right queries and totals', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);

  const jazz = await service.getGenrePage('jazz');
  assert.equal(jazz.status, 'ok');
  assert.equal(jazz.total, 48249);
  assert.equal(jazz.filteredOut, 1);
  assert.deepEqual(jazz.items.map((i) => i.identifier), ['blue-morning']);
  assert.ok(jazz.query.startsWith(`${BASE} AND subject:(`));
  assert.equal(fake.searchCalls.at(-1)?.sort, 'downloads desc');

  const calm = await service.getMoodPage('calm');
  assert.equal(calm.status, 'ok');
  assert.equal(calm.total, 8549);
  assert.equal(calm.items[0].identifier, 'calm-sea');
  assert.ok(calm.query.includes('"relaxation"'));

  const netlabels = await service.getCollectionChart('netlabels');
  assert.equal(netlabels.status, 'ok');
  assert.equal(netlabels.total, 61665);
  assert.equal(netlabels.query, `${BASE} AND collection:(netlabels)`);

  const germany = await service.getCountryChart('germany');
  assert.equal(germany.status, 'empty', 'a real zero-result answer is an honest empty state');
  assert.equal(germany.total, 770);
  assert.equal(germany.totalKnown, true);
  assert.equal(germany.source, 'live');
  assert.ok(germany.query.includes('"germany" OR "deutschland"'));

  await assert.rejects(() => service.getGenrePage('polka'), RangeError);
  await assert.rejects(() => service.getMoodPage('grumpy'), RangeError);
  await assert.rejects(() => service.getCollectionChart('etree'), RangeError);
  await assert.rejects(() => service.getCountryChart('atlantis'), RangeError);
});

test('page and limit are passed to the archive and reflected in the query limits', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);
  await service.getGenrePage('jazz', { limit: 3, page: 2 });
  assert.equal(fake.searchCalls[0].rows, 3);
  assert.equal(fake.searchCalls[0].page, 2);
  await service.getTrending({ limit: 999 });
  assert.equal(fake.searchCalls[1].rows, 200);
});

test('all-rejected docs become an honest empty state with filteredOut', async () => {
  const fake = new FakeArchive();
  const clock = createClock();
  fake.searchResponder = () => ({ numFound: 2, docs: [badLicenceDoc, makeDoc({ identifier: 'x', licenseurl: null })] });
  const service = makeService(fake, clock);
  const res = await service.getTrending();
  assert.equal(res.status, 'empty');
  assert.equal(res.items.length, 0);
  assert.equal(res.total, 2);
  assert.equal(res.filteredOut, 2);
  assert.equal(res.indexed, 0);
});

test('dead feed without cache reports an error and invents nothing', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  fake.offline = true;
  const clock = createClock();
  const service = makeService(fake, clock);
  const res = await service.getTrending();
  assert.equal(res.status, 'error');
  assert.equal(res.error, 'network');
  assert.equal(res.source, 'none');
  assert.deepEqual(res.items, []);
  assert.equal(res.total, 0);
  assert.equal(res.totalKnown, false);
  assert.equal(res.stale, false);
});

test('dead feed with a saved answer returns stale cache data and names the failure', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock, { cacheTtlMs: 1000 });
  const live = await service.getTrending();
  assert.equal(live.source, 'live');
  const liveAt = live.fetchedAt;

  clock.advance(500);
  const fresh = await service.getTrending();
  assert.equal(fresh.source, 'cache');
  assert.equal(fresh.stale, false);

  clock.advance(2000);
  fake.offline = true;
  const stale = await service.getTrending();
  assert.equal(stale.status, 'ok');
  assert.equal(stale.source, 'cache');
  assert.equal(stale.stale, true);
  assert.equal(stale.error, 'network');
  assert.equal(stale.fetchedAt, liveAt);
  assert.deepEqual(stale.items.map((i) => i.identifier), ['electric-night', 'blue-morning']);
  assert.equal(stale.total, 55);

  // A cached "empty" answer stays empty when the archive fails.
  fake.offline = false;
  const emptyLive = await service.getCountryChart('germany');
  assert.equal(emptyLive.status, 'empty');
  assert.equal(emptyLive.source, 'live');
  clock.advance(2000);
  fake.offline = true;
  const emptyStale = await service.getCountryChart('germany');
  assert.equal(emptyStale.status, 'empty');
  assert.equal(emptyStale.source, 'cache');
  assert.equal(emptyStale.stale, true);
  assert.equal(emptyStale.error, 'network');
  assert.equal(emptyStale.total, 770);
});

test('HTTP errors keep status and kind; a recovered archive clears the error', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  fake.httpStatus = 503;
  const clock = createClock();
  const service = makeService(fake, clock);
  const failed = await service.getTrending();
  assert.equal(failed.status, 'error');
  assert.equal(failed.error, 'http');
  assert.equal(failed.httpStatus, 503);
  fake.httpStatus = null;
  const recovered = await service.getTrending();
  assert.equal(recovered.status, 'ok');
  assert.equal(recovered.error, undefined);
  assert.equal(recovered.source, 'live');
});

test('malformed archive answers are reported as parse errors', async () => {
  const clock = createClock();
  const service = new DiscoverService({
    storage: null,
    rows: 5,
    now: clock.now,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ unexpected: true }) }),
  });
  const res = await service.getTrending();
  assert.equal(res.status, 'error');
  assert.equal(res.error, 'parse');
});

test('getTotal fetches numFound once and caches it', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);
  assert.equal(await service.getTotal(), 732743);
  assert.equal(service.indexTotal, 732743);
  assert.equal(fake.searchCalls[0].rows, 0);
  assert.equal(fake.searchCalls[0].q, BASE);
  assert.equal(await service.getTotal(), 732743);
  assert.equal(fake.searchCalls.length, 1);
  assert.equal(await service.getTotal(true), 732743);
  assert.equal(fake.searchCalls.length, 2);
  assert.equal(fake.searchCalls[1].rows, 0);

  fake.offline = true;
  clock.advance(25 * 60 * 60 * 1000);
  assert.equal(await service.getTotal(), 732743, 'keeps the last known total when offline');
});

test('ensureIndex seeds feeds, collections and genres with progress and reuses the cache', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const service = makeService(fake, clock);
  const progress: Array<{ done: number; total: number }> = [];
  const result = await service.ensureIndex({ onProgress: (p) => progress.push(p) });
  assert.equal(result.refreshed, true);
  assert.equal(result.failed, 0);
  assert.equal(result.indexed, 3);
  assert.equal(result.totalInArchive, 732743);
  assert.equal(result.seeded, 8, '3 home feeds + 3 collections + 2 matching genre pages returned items');
  assert.equal(progress[0].done, 0);
  assert.equal(progress[0].total, 23);
  assert.equal(progress.at(-1)?.done, 23);
  assert.equal(progress.at(-1)?.total, 23);
  assert.equal(fake.searchCalls.length, 23);
  assert.equal(service.indexed, 3);
  assert.equal(service.indexTotal, 732743);

  // Cached seeds: visible feeds do not refetch after seeding.
  const trending = await service.getTrending();
  assert.equal(trending.source, 'cache');
  assert.equal(fake.searchCalls.length, 23);

  // Fresh index: nothing to do, no requests.
  const again = await service.ensureIndex();
  assert.equal(again.refreshed, false);
  assert.equal(fake.searchCalls.length, 23);

  // Stale index: refreshes the 22 feeds. getTotal is still cached (24 h TTL), so it adds no request.
  clock.advance(13 * 60 * 60 * 1000);
  const stale = await service.ensureIndex();
  assert.equal(stale.refreshed, true);
  assert.equal(fake.searchCalls.length, 45);

  // Forced refresh clears the feed cache and re-fetches the total too.
  const forced = await service.ensureIndex({ force: true });
  assert.equal(forced.refreshed, true);
  assert.equal(fake.searchCalls.length, 68);
  assert.ok(
    fake.searchCalls.slice(45).some((c) => c.rows === 0 && c.q === BASE),
    'the forced refresh asks for the total again',
  );
});

test('ensureIndex survives an offline archive and reports failed sections', async () => {
  const fake = new FakeArchive();
  fake.offline = true;
  const clock = createClock();
  const service = makeService(fake, clock);
  const result = await service.ensureIndex();
  assert.equal(result.refreshed, true);
  assert.equal(result.failed, 23);
  assert.equal(result.indexed, 0);
  assert.equal(result.totalInArchive, null);
  assert.equal(await service.getTotal(), null);
});

test('the local index survives a new service instance through storage', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const store = new Map<string, string>();
  const storage: IndexStorage = {
    load: () => {
      const raw = store.get('index');
      return raw ? JSON.parse(raw) : null;
    },
    save: (snapshot) => {
      store.set('index', JSON.stringify(snapshot));
    },
    clear: () => store.delete('index'),
  };
  const first = makeService(fake, clock, { storage });
  await first.getTrending();
  await first.getTotal();
  assert.ok(store.has('index'));

  fake.offline = true;
  const second = makeService(fake, clock, { storage });
  assert.equal(second.indexed, 2);
  assert.equal(second.indexTotal, 732743);
  assert.equal(fake.searchCalls.length, 2, 'loading from storage makes no requests');
  // Local search works offline from the persisted index.
  const outcome = await second.search('electric');
  assert.equal(outcome.archiveTried, false);
  assert.equal(outcome.local.songs[0].item.identifier, 'electric-night');
  const deadFeed = await second.getRecentlyAdded();
  assert.equal(deadFeed.status, 'error');
});

test('storage quota failures trim the index and never break feeds', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  let saved: PersistedIndex | null = null;
  let attempts = 0;
  const storage: IndexStorage = {
    load: () => null,
    save: (snapshot) => {
      attempts += 1;
      if (snapshot.items.length > 1) throw new Error('QuotaExceededError');
      saved = snapshot;
    },
    clear: () => {},
  };
  const service = makeService(fake, clock, { storage });
  const res = await service.getTrending();
  assert.equal(res.status, 'ok');
  assert.equal(res.items.length, 2);
  assert.ok(attempts >= 2, 'service retried after trimming');
  assert.ok(saved);
  assert.equal(saved.items.length, 1);
  assert.equal(service.indexed, 1, 'trimmed index is what remains in memory');

  const alwaysFails: IndexStorage = {
    load: () => null,
    save: () => {
      throw new Error('QuotaExceededError');
    },
    clear: () => {},
  };
  const second = makeService(fake, clock, { storage: alwaysFails, now: () => clock.now() + 1000 });
  const ok = await second.getGenrePage('rock');
  assert.equal(ok.status, 'ok');
  assert.equal(ok.items.length, 1);
});

test('corrupt persisted snapshots are ignored', () => {
  const fake = new FakeArchive();
  const clock = createClock();
  const storage: IndexStorage = { load: () => ({ version: 1, items: 'nope' }), save: () => {}, clear: () => {} };
  const service = makeService(fake, clock, { storage });
  assert.equal(service.indexed, 0);
  const throwing: IndexStorage = {
    load: () => {
      throw new Error('broken');
    },
    save: () => {},
    clear: () => {},
  };
  assert.equal(makeService(fake, clock, { storage: throwing }).indexed, 0);
});

test('clearAll removes the index, caches and stored snapshot', async () => {
  const fake = new FakeArchive();
  routedResponder(fake);
  const clock = createClock();
  const storage = { items: [] as PersistedIndex[], load: () => storage.items.at(-1) ?? null, save: (s: PersistedIndex) => void storage.items.push(s), clear: () => void storage.items.splice(0) };
  const service = makeService(fake, clock, { storage });
  await service.getTrending();
  assert.equal(service.indexed, 2);
  service.clearAll();
  assert.equal(service.indexed, 0);
  assert.equal(service.indexTotal, null);
  assert.equal(storage.items.length, 0);
  const callsBefore = fake.searchCalls.length;
  const again = await service.getTrending();
  assert.equal(again.source, 'live');
  assert.equal(fake.searchCalls.length, callsBefore + 1);
});

