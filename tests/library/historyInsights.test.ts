import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LibraryError,
  pickSongOfTheDay,
  validateSmartRules,
  type Badge,
  type BadgeId,
} from '../../src/features/library/index.ts';
import { DAY, T0, createKit, localTime, makeEvent, makePlaylist, makeTrack } from './helpers.ts';

async function expectCode(value: unknown, code: string): Promise<LibraryError> {
  try {
    await (typeof value === 'function' ? (value as () => unknown)() : value);
  } catch (error) {
    assert.ok(error instanceof LibraryError, `expected LibraryError, got ${String(error)}`);
    assert.equal((error as LibraryError).code, code);
    return error as LibraryError;
  }
  assert.fail(`expected LibraryError ${code}`);
  throw new Error('unreachable');
}

function historyTracks() {
  return [
    makeTrack('seed-h1', { title: 'Rock One', artist: 'The Rollers', genre: 'Rock', year: 1999, addedAt: localTime(-4) }),
    makeTrack('seed-h2', { title: 'Rock Two', artist: 'The Rollers', genre: 'Rock', year: 2002, explicit: true, addedAt: localTime(-2) }),
    makeTrack('seed-h3', { title: 'Jazz One', artist: 'Miles', genre: 'Jazz', year: 1959, audio: { key: 'audio:seed-h3', fileName: 'h3.mp3', mime: 'audio/mpeg', size: 100 }, addedAt: localTime(-40), likedAt: T0 - 5000 }),
    makeTrack('seed-h4', { title: 'Folk One', artist: 'Bard', genre: 'Folk', year: 2001, addedAt: localTime(-1) }),
    makeTrack('seed-h5', { title: 'Electronic One', artist: 'Synth', genre: 'Electronic', year: 2012, addedAt: localTime(-90) }),
    makeTrack('seed-h6', { title: 'No Artist', artist: '', genre: '', addedAt: localTime(-3) }),
  ];
}

function badgeById(badges: Badge[], id: BadgeId): Badge {
  const badge = badges.find((item) => item.id === id);
  assert.ok(badge, `badge ${id} missing`);
  return badge;
}

describe('play history', () => {
  it('records plays, aggregates per-track stats and skips unknown tracks', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    assert.deepEqual(kit.lib.getTrackStats('seed-h1'), { playedCount: 0, lastPlayedAt: null, totalMsPlayed: 0 });

    const first = await kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 1000, completed: true });
    assert.equal(first.recorded, true);
    if (!first.recorded) throw new Error('unreachable');
    assert.deepEqual(first.event, { id: 'ev_1', trackId: 'seed-h1', startedAt: T0, msPlayed: 1000, completed: true });

    kit.advance(5000);
    const second = await kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 2500 });
    assert.equal(second.recorded, true);
    if (second.recorded) {
      assert.equal(second.event.startedAt, T0 + 5000);
      assert.equal(second.event.completed, false);
    }

    assert.deepEqual(kit.lib.getTrackStats('seed-h1'), { playedCount: 2, lastPlayedAt: T0 + 5000, totalMsPlayed: 3500 });
    const skipped = await kit.lib.recordPlay({ trackId: 'missing', msPlayed: 100 });
    assert.deepEqual(skipped, { recorded: false, reason: 'unknown-track' });
    assert.equal(kit.lib.listPlayEvents().length, 2);

    await expectCode(kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: -1 }), 'INVALID_PLAY');
    await expectCode(kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: Number.NaN }), 'INVALID_PLAY');
    await expectCode(kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 10, startedAt: Number.POSITIVE_INFINITY }), 'INVALID_PLAY');
    assert.equal(kit.lib.listPlayEvents().length, 2);

    await kit.reopen();
    assert.equal(kit.lib.listPlayEvents().length, 2);
    assert.equal(kit.lib.getTrackStats('seed-h1').playedCount, 2);

    assert.deepEqual(await kit.lib.clearHistory(), { removed: 2 });
    assert.deepEqual(kit.lib.listPlayEvents(), []);
    assert.equal(kit.lib.getTrackStats('seed-h1').playedCount, 0);
    await kit.reopen();
    assert.equal(kit.lib.listPlayEvents().length, 0);
  });

  it('pauses history writes during a private session until it is switched off', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    const settings = await kit.lib.setPrivateSession(true);
    assert.equal(settings.privateSession, true);
    assert.equal(kit.lib.isPrivateSession(), true);

    const skipped = await kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 60000 });
    assert.deepEqual(skipped, { recorded: false, reason: 'private-session' });
    assert.deepEqual(kit.lib.listPlayEvents(), []);
    assert.deepEqual(kit.lib.getListeningTimeToday(), { msPlayed: 0, minutes: 0, plays: 0 });
    assert.equal(badgeById(kit.lib.getBadges(), 'first-play').earned, false);

    // Existing history stays readable, and the switch survives a reload.
    await kit.reopen();
    assert.equal(kit.lib.isPrivateSession(), true);
    assert.deepEqual(await kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 1000 }), {
      recorded: false,
      reason: 'private-session',
    });

    await kit.lib.setPrivateSession(false);
    const recorded = await kit.lib.recordPlay({ trackId: 'seed-h1', msPlayed: 1000 });
    assert.equal(recorded.recorded, true);
    assert.equal(kit.lib.listPlayEvents().length, 1);
  });

  it('lists recently played tracks once, newest first, with filters, sort and limit', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    assert.deepEqual(kit.lib.getRecentlyPlayed(), []);

    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: T0 - 3000, msPlayed: 1000 });
    await kit.lib.recordPlay({ trackId: 'seed-h2', startedAt: T0 - 2000, msPlayed: 1000 });
    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: T0 - 1000, msPlayed: 2000 });

    const recent = kit.lib.getRecentlyPlayed();
    assert.deepEqual(recent.map((track) => track.id), ['seed-h1', 'seed-h2']);
    assert.equal(recent[0]!.stats.playedCount, 2);
    assert.equal(recent[0]!.stats.lastPlayedAt, T0 - 1000);
    assert.equal(recent[0]!.stats.totalMsPlayed, 3000);

    assert.deepEqual(kit.lib.getRecentlyPlayed({ limit: 1 }).map((track) => track.id), ['seed-h1']);
    assert.deepEqual(kit.lib.getRecentlyPlayed({ limit: 0 }), []);
    assert.deepEqual(kit.lib.getRecentlyPlayed({ sort: { key: 'title', direction: 'asc' } }).map((t) => t.title), ['Rock One', 'Rock Two']);
    assert.deepEqual(kit.lib.getRecentlyPlayed({ query: { text: 'two' }, limit: 5 }).map((track) => track.id), ['seed-h2']);

    await kit.lib.setExplicitFilter(true);
    assert.deepEqual(kit.lib.getRecentlyPlayed().map((track) => track.id), ['seed-h1']);
    assert.deepEqual(kit.lib.getRecentlyPlayed({ query: { explicit: 'only' } }).map((track) => track.id), ['seed-h2']);
  });

  it('lists recently added tracks with filters, sort and limit', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    assert.deepEqual(kit.lib.getRecentlyAdded().map((track) => track.id), [
      'seed-h4',
      'seed-h2',
      'seed-h6',
      'seed-h1',
      'seed-h3',
      'seed-h5',
    ]);
    assert.deepEqual(kit.lib.getRecentlyAdded({ limit: 2 }).map((track) => track.id), ['seed-h4', 'seed-h2']);
    assert.deepEqual(kit.lib.getRecentlyAdded({ query: { genre: 'Rock' } }).map((track) => track.id), ['seed-h2', 'seed-h1']);
    assert.deepEqual(kit.lib.getRecentlyAdded({ query: { liked: true } }).map((track) => track.id), ['seed-h3']);
    assert.deepEqual(
      kit.lib.getRecentlyAdded({ sort: { key: 'title', direction: 'asc' }, limit: 6 }).map((track) => track.title),
      ['Electronic One', 'Folk One', 'Jazz One', 'No Artist', 'Rock One', 'Rock Two'],
    );
    await kit.lib.setExplicitFilter(true);
    assert.deepEqual(kit.lib.getRecentlyAdded().map((track) => track.id), ['seed-h4', 'seed-h6', 'seed-h1', 'seed-h3', 'seed-h5']);
  });

  it('sums listening time for the local day only', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    const events = [
      makeEvent('seed-ev-1', 'seed-h1', localTime(0, 0, 0), 60000),
      makeEvent('seed-ev-2', 'seed-h1', localTime(0, 9, 30), 120000),
      makeEvent('seed-ev-3', 'seed-h1', localTime(-1, 23, 59), 300000),
      makeEvent('seed-ev-4', 'seed-h1', localTime(1, 0, 0), 90000),
    ];
    for (const event of events) {
      await kit.lib.recordPlay({ trackId: event.trackId, startedAt: event.startedAt, msPlayed: event.msPlayed });
    }

    // T0 is local noon on 15 June 2026.
    assert.deepEqual(kit.lib.getListeningTimeToday(), { msPlayed: 180000, minutes: 3, plays: 2 });
    assert.deepEqual(kit.lib.getListeningTimeToday(localTime(0, 23, 59)), { msPlayed: 180000, minutes: 3, plays: 2 });
    assert.deepEqual(kit.lib.getListeningTimeToday(localTime(-1, 12)), { msPlayed: 300000, minutes: 5, plays: 1 });
    assert.deepEqual(kit.lib.getListeningTimeToday(localTime(1, 8)), { msPlayed: 90000, minutes: 2, plays: 1 });
    assert.deepEqual(kit.lib.getListeningTimeToday(localTime(2, 8)), { msPlayed: 0, minutes: 0, plays: 0 });
  });

  it('finds the top artist of the rolling last 7 days with deterministic tie-breaks', async () => {
    const events = [
      makeEvent('seed-ev-1', 'seed-h1', T0 - 6 * DAY, 60000),
      makeEvent('seed-ev-2', 'seed-h1', T0 - 7 * DAY, 999999), // exactly 7 days ago: outside the window
      makeEvent('seed-ev-3', 'seed-h2', T0 - 2 * DAY, 60000),
      makeEvent('seed-ev-4', 'seed-h3', T0 - 3 * DAY, 120000),
      makeEvent('seed-ev-5', 'seed-h4', T0 - 1 * DAY, 30000),
      makeEvent('seed-ev-6', 'seed-h4', T0 + 1000, 900000), // in the future for T0
      makeEvent('seed-ev-7', 'seed-h6', T0 - 1 * DAY, 500000), // empty artist is ignored
      makeEvent('seed-ev-8', 'missing', T0 - 1 * DAY, 500000), // unknown track is ignored
    ];
    const kit = await createKit({ tracks: historyTracks(), events });

    // The Rollers and Miles both have 120000 ms; The Rollers win on play count (2 vs 1).
    assert.deepEqual(kit.lib.getTopArtistOfWeek(T0), { artist: 'The Rollers', msPlayed: 120000, plays: 2 });
    // Three days later the window is (T0 - 4 days, T0 + 3 days] and Bard's future play counts.
    assert.deepEqual(kit.lib.getTopArtistOfWeek(T0 + 3 * DAY), { artist: 'Bard', msPlayed: 930000, plays: 2 });
    assert.equal(kit.lib.getTopArtistOfWeek(T0 + 30 * DAY), null);

    const empty = await createKit({ tracks: historyTracks() });
    assert.equal(empty.lib.getTopArtistOfWeek(), null);

    // Equal time and equal plays fall back to the artist name.
    const tie = await createKit({
      tracks: [makeTrack('seed-z', { artist: 'Zed' }), makeTrack('seed-a', { artist: 'Alpha' })],
      events: [makeEvent('seed-ev-z', 'seed-z', T0 - 1000, 5000), makeEvent('seed-ev-a', 'seed-a', T0 - 1000, 5000)],
    });
    assert.deepEqual(tie.lib.getTopArtistOfWeek(T0), { artist: 'Alpha', msPlayed: 5000, plays: 1 });
  });

  it('tracks listening streaks from consecutive local days', async () => {
    const kit = await createKit({ tracks: historyTracks() });
    assert.deepEqual(kit.lib.getListeningStreaks(T0), { current: 0, longest: 0, playedToday: false, lastPlayedDay: null });

    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: localTime(-2, 9), msPlayed: 1000 });
    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: localTime(-1, 23, 30), msPlayed: 1000 });
    await kit.lib.recordPlay({ trackId: 'seed-h2', startedAt: localTime(0, 8), msPlayed: 1000 });
    assert.deepEqual(kit.lib.getListeningStreaks(T0), { current: 3, longest: 3, playedToday: true, lastPlayedDay: '2026-06-15' });
    assert.deepEqual(kit.lib.getStreakInfo(T0), { current: 3, longest: 3, playedToday: true, lastPlayedDay: '2026-06-15' });

    // The next day without a play keeps the streak alive through yesterday.
    assert.deepEqual(kit.lib.getListeningStreaks(localTime(1, 12)), { current: 3, longest: 3, playedToday: false, lastPlayedDay: '2026-06-15' });
    // After a full day without a play the current streak ends; the longest stays.
    assert.deepEqual(kit.lib.getListeningStreaks(localTime(2, 12)), { current: 0, longest: 3, playedToday: false, lastPlayedDay: '2026-06-15' });

    // A new play starts a fresh streak. Two plays on one day count as one day.
    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: localTime(2, 13), msPlayed: 1000 });
    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: localTime(2, 15), msPlayed: 1000 });
    assert.deepEqual(kit.lib.getListeningStreaks(localTime(2, 16)), { current: 1, longest: 3, playedToday: true, lastPlayedDay: '2026-06-17' });

    // A private session does not extend the streak: on the next day the streak is alive
    // only through yesterday, and today stays unplayed.
    await kit.lib.setPrivateSession(true);
    await kit.lib.recordPlay({ trackId: 'seed-h1', startedAt: localTime(3, 12), msPlayed: 1000 });
    await kit.lib.setPrivateSession(false);
    assert.deepEqual(kit.lib.getListeningStreaks(localTime(3, 12)), { current: 1, longest: 3, playedToday: false, lastPlayedDay: '2026-06-17' });
  });
});

describe('song of the day', () => {
  it('picks deterministically from likes and history, with fallbacks and the explicit filter', () => {
    const played = makeTrack('t-played', { title: 'Played' });
    const liked = makeTrack('t-liked', { title: 'Liked', likedAt: T0, audio: null });
    const other = makeTrack('t-other', { title: 'Other' });
    const events = [makeEvent('ev-1', 't-played', T0 - 1000, 1000)];

    // Liked or played songs with audio form the pool.
    assert.equal(pickSongOfTheDay([played, liked, other], events, { now: T0, explicitFilter: false })?.id, 't-played');

    // Without history or likes, all playable songs are candidates, picked by a stable hash.
    const first = pickSongOfTheDay([played, other], [], { now: T0, explicitFilter: false });
    const second = pickSongOfTheDay([played, other], [], { now: T0, explicitFilter: false });
    assert.ok(first && ['t-played', 't-other'].includes(first.id));
    assert.equal(first.id, second?.id);

    // Events after "now" do not count as history: only the played track is in the pool.
    const futureLiked = makeTrack('t-future', { title: 'Future' });
    assert.equal(
      pickSongOfTheDay(
        [played, futureLiked],
        [makeEvent('ev-f', 't-future', T0 + DAY, 1000), makeEvent('ev-p', 't-played', T0 - 1000, 1000)],
        { now: T0, explicitFilter: false },
      )?.id,
      't-played',
    );

    const explicit = makeTrack('t-explicit', { title: 'Explicit', explicit: true });
    const clean = makeTrack('t-clean', { title: 'Clean', audio: { key: 'k', fileName: 'c.mp3', mime: 'audio/mpeg', size: 1 } });
    assert.equal(pickSongOfTheDay([explicit], [], { now: T0, explicitFilter: true }), null);
    assert.equal(pickSongOfTheDay([explicit, clean], [], { now: T0, explicitFilter: true })?.id, 't-clean');
    assert.equal(pickSongOfTheDay([explicit], [], { now: T0, explicitFilter: false })?.id, 't-explicit');
    assert.equal(pickSongOfTheDay([], [], { now: T0, explicitFilter: false }), null);

    // Over a week the pick changes, but stays stable within each day.
    const pool = Array.from({ length: 8 }, (_, index) => makeTrack(`t-${index}`, { title: `Song ${index}` }));
    const weekPicks = Array.from({ length: 7 }, (_, day) => pickSongOfTheDay(pool, [], { now: localTime(day), explicitFilter: false })!.id);
    assert.ok(new Set(weekPicks).size >= 2);
    assert.equal(weekPicks[3], pickSongOfTheDay(pool, [], { now: localTime(3, 23), explicitFilter: false })!.id);
  });

  it('serves the song of the day through the library, including empty and explicit cases', async () => {
    const empty = await createKit();
    assert.equal(empty.lib.getSongOfTheDay(T0), null);

    const kit = await createKit({ tracks: historyTracks() });
    const song = kit.lib.getSongOfTheDay(T0);
    assert.ok(song);
    assert.equal(song.id, kit.lib.getSongOfTheDay(T0)?.id);
    assert.equal(kit.lib.getSongOfTheDay(localTime(0, 23)).id, song.id);

    const explicitOnly = await createKit({ tracks: [makeTrack('seed-x', { title: 'X', explicit: true })] });
    assert.equal(explicitOnly.lib.getSongOfTheDay(T0)?.id, 'seed-x');
    await explicitOnly.lib.setExplicitFilter(true);
    assert.equal(explicitOnly.lib.getSongOfTheDay(T0), null);
  });
});

describe('daily mixes', () => {
  function mixSeed() {
    return {
      tracks: [
        makeTrack('seed-m1', { title: 'R1', artist: 'Roller', genre: 'Rock', year: 1994, addedAt: localTime(-10) }),
        makeTrack('seed-m2', { title: 'R2', artist: 'Roller', genre: 'Rock', year: 1998, addedAt: localTime(-3) }),
        makeTrack('seed-m3', { title: 'J1', artist: 'Miles', genre: 'Jazz', year: 1959, addedAt: localTime(-200) }),
        makeTrack('seed-m4', { title: 'J2', artist: 'Miles', genre: 'Jazz', year: 1965, addedAt: localTime(-2), likedAt: T0 - DAY }),
        makeTrack('seed-m5', { title: 'P1', artist: 'Popper', genre: 'Pop', year: 2014, addedAt: localTime(-1) }),
        makeTrack('seed-m6', { title: 'X1', artist: 'Roller', genre: 'Rock', year: 1996, explicit: true, addedAt: localTime(-5) }),
      ],
      events: [
        makeEvent('seed-ev-1', 'seed-m1', localTime(-2), 150000),
        makeEvent('seed-ev-2', 'seed-m2', localTime(-1), 150000),
        makeEvent('seed-ev-3', 'seed-m3', localTime(-3), 150000),
      ],
    };
  }

  it('builds seeded smart mixes in a stable order for the day', async () => {
    const kit = await createKit(mixSeed());
    const mixes = kit.lib.getDailyMixes(T0);
    assert.equal(mixes.length, 3);
    assert.deepEqual(mixes.map((mix) => mix.kind), ['artist', 'genre', 'liked']);

    const artistMix = mixes[0]!;
    assert.equal(artistMix.titleKey, 'mix.artist.title');
    assert.deepEqual(artistMix.titleParams, { artist: 'Roller' });
    assert.deepEqual(artistMix.tracks.map((track) => track.id).sort(), ['seed-m1', 'seed-m2', 'seed-m6']);

    const likedMix = mixes[2]!;
    assert.equal(likedMix.titleKey, 'mix.liked.title');
    assert.deepEqual(likedMix.tracks.map((track) => track.id), ['seed-m4']);
    assert.ok(likedMix.rules.rules.some((rule) => rule.field === 'liked'));

    for (const mix of mixes) {
      assert.ok(mix.tracks.length > 0 && mix.tracks.length <= 20);
      assert.equal(mix.rules.limit, 20);
      assert.deepEqual(validateSmartRules(mix.rules), [], JSON.stringify(mix.rules));
      assert.ok(mix.titleKey.startsWith('mix.'));
    }

    // Stable within the same local day.
    const again = kit.lib.getDailyMixes(localTime(0, 23, 59));
    assert.deepEqual(
      again.map((mix) => ({ key: mix.key, ids: mix.tracks.map((track) => track.id) })),
      mixes.map((mix) => ({ key: mix.key, ids: mix.tracks.map((track) => track.id) })),
    );
  });

  it('rotates genre seeds across days, clamps counts and supports more mixes', async () => {
    const kit = await createKit(mixSeed());
    const sequences = new Set<string>();
    for (let day = 0; day < 14; day += 1) {
      const mixes = kit.lib.getDailyMixes(localTime(day));
      assert.equal(mixes.length, 3);
      sequences.add(mixes.map((mix) => mix.key).join('|'));
    }
    assert.ok(sequences.size >= 2, 'genre rotation should change the mixes across days');

    const one = kit.lib.getDailyMixes(T0, { count: 0 });
    assert.equal(one.length, 1);
    assert.equal(one[0]!.kind, 'artist');

    const six = kit.lib.getDailyMixes(T0, { count: 6 });
    assert.equal(six.length, 6);
    assert.deepEqual(six.map((mix) => mix.kind), ['artist', 'genre', 'liked', 'discovery', 'decade', 'artist']);
    const decade = six[4]!;
    assert.equal(decade.titleKey, 'mix.decade.title');
    assert.deepEqual(decade.titleParams, { decade: '1990' });
    assert.deepEqual(decade.tracks.map((track) => track.id).sort(), ['seed-m1', 'seed-m2', 'seed-m6']);
    const discovery = six[3]!;
    assert.equal(discovery.titleKey, 'mix.discovery.title');
    assert.deepEqual(discovery.tracks.map((track) => track.id).sort(), ['seed-m4', 'seed-m5', 'seed-m6']);
    assert.equal(kit.lib.getDailyMixes(T0, { count: 99 }).length, 6);

    const short = kit.lib.getDailyMixes(T0, { count: 3, limitPerMix: 1 });
    assert.ok(short.every((mix) => mix.tracks.length === 1));
    assert.ok(short.every((mix) => mix.rules.limit === 1));
  });

  it('applies the explicit filter to mixes and handles empty libraries and play counts', async () => {
    const kit = await createKit(mixSeed());
    await kit.lib.setExplicitFilter(true);
    const filtered = kit.lib.getDailyMixes(T0, { count: 6 });
    assert.ok(filtered.length >= 3);
    for (const mix of filtered) {
      assert.ok(mix.tracks.length > 0);
      assert.ok(mix.tracks.every((track) => track.explicit === false));
      assert.ok(!mix.tracks.some((track) => track.id === 'seed-m6'));
    }
    assert.deepEqual(filtered[0]!.tracks.map((track) => track.id).sort(), ['seed-m1', 'seed-m2']);

    const empty = await createKit();
    assert.deepEqual(empty.lib.getDailyMixes(T0), []);

    // A fresh library with no history and no likes gets discovery and recent mixes;
    // the relaxed discovery fallback is skipped because the stricter mix exists.
    const fresh = await createKit({
      tracks: [makeTrack('seed-f1', { title: 'New', addedAt: localTime(-1) })],
    });
    const freshMixes = fresh.lib.getDailyMixes(T0, { count: 3 });
    assert.deepEqual(freshMixes.map((mix) => mix.kind), ['discovery', 'recent']);
    assert.deepEqual(freshMixes[0]!.tracks.map((track) => track.id), ['seed-f1']);
    assert.deepEqual(freshMixes[1]!.tracks.map((track) => track.id), ['seed-f1']);
  });
});

describe('badges', () => {
  it('computes play, listening time, artist, genre and streak badges with earned timestamps', async () => {
    const tracks = [
      ...Array.from({ length: 5 }, (_, index) =>
        makeTrack(`seed-a${index + 1}`, { title: `Song ${index + 1}`, artist: `Artist ${index + 1}`, genre: `Genre ${index + 1}` }),
      ),
      makeTrack('seed-a6', { title: 'Song 6', artist: 'Artist 6', genre: 'Genre 6' }),
    ];
    const events = [
      ...Array.from({ length: 5 }, (_, index) => makeEvent(`seed-ev-${index}`, `seed-a${index + 1}`, T0 - 10000 + index * 1000, 360000)),
      ...Array.from({ length: 5 }, (_, index) => makeEvent(`seed-ev-x${index}`, 'seed-a1', T0 - 5000 + index * 1000, 360000)),
      makeEvent('seed-ev-future', 'seed-a6', T0 + 50000, 1000),
    ];
    const kit = await createKit({ tracks, events });

    const badges = kit.lib.getBadges(T0);
    assert.equal(badges.length, 13);
    assert.deepEqual(badges.map((badge) => badge.id), [
      'first-play',
      'ten-plays',
      'hundred-plays',
      'one-hour',
      'ten-hours',
      'five-artists',
      'genre-explorer',
      'librarian',
      'curator',
      'collector',
      'streak-3',
      'streak-7',
      'streak-30',
    ]);

    const firstPlay = badgeById(badges, 'first-play');
    assert.deepEqual([firstPlay.earned, firstPlay.progress, firstPlay.target, firstPlay.earnedAt], [true, 1, 1, T0 - 10000]);
    assert.equal(firstPlay.labelKey, 'badge.firstPlay.label');
    assert.equal(firstPlay.descriptionKey, 'badge.firstPlay.description');

    // Ten in-window plays; the future play is ignored at T0.
    const tenPlays = badgeById(badges, 'ten-plays');
    assert.deepEqual([tenPlays.earned, tenPlays.progress, tenPlays.target, tenPlays.earnedAt], [true, 10, 10, T0 - 1000]);
    const hundred = badgeById(badges, 'hundred-plays');
    assert.deepEqual([hundred.earned, hundred.progress, hundred.target, hundred.earnedAt], [false, 10, 100, null]);

    // 10 plays x 6 minutes reach one hour on the 10th play.
    const oneHour = badgeById(badges, 'one-hour');
    assert.deepEqual([oneHour.earned, oneHour.progress, oneHour.target, oneHour.earnedAt], [true, 3600000, 3600000, T0 - 1000]);
    const tenHours = badgeById(badges, 'ten-hours');
    assert.deepEqual([tenHours.earned, tenHours.progress, tenHours.earnedAt], [false, 3600000, null]);

    const fiveArtists = badgeById(badges, 'five-artists');
    assert.deepEqual([fiveArtists.earned, fiveArtists.progress, fiveArtists.earnedAt], [true, 5, T0 - 6000]);
    const genres = badgeById(badges, 'genre-explorer');
    assert.deepEqual([genres.earned, genres.progress, genres.earnedAt], [true, 5, T0 - 6000]);

    // All in-window plays are on the same local day, so the streak is one day long.
    const streak = badgeById(badges, 'streak-3');
    assert.deepEqual([streak.earned, streak.progress, streak.earnedAt], [false, 1, null]);

    // Later, the future play counts; progress stops at the target.
    const later = kit.lib.getBadges(T0 + 100000);
    assert.equal(badgeById(later, 'ten-plays').progress, 10);
    assert.equal(badgeById(later, 'five-artists').progress, 5);
    assert.equal(badgeById(later, 'hundred-plays').progress, 11);
    assert.deepEqual(
      [badgeById(later, 'five-artists').earned, badgeById(later, 'five-artists').earnedAt],
      [true, T0 - 6000],
    );
    assert.equal(badgeById(later, 'streak-3').progress, 1);
  });

  it('awards streak badges on the day a run reaches 3, 7 and 30 days', async () => {
    const track = makeTrack('seed-s', { title: 'Daily' });
    const events = Array.from({ length: 30 }, (_, day) =>
      makeEvent(`seed-ev-${day}`, 'seed-s', localTime(-29 + day, 8), 1000),
    );
    const kit = await createKit({ tracks: [track], events });
    const badges = kit.lib.getBadges(T0);
    const streak3 = badgeById(badges, 'streak-3');
    const streak7 = badgeById(badges, 'streak-7');
    const streak30 = badgeById(badges, 'streak-30');
    // Day 1 is localTime(-29), so day 3 is localTime(-27) and day 30 is localTime(0).
    assert.deepEqual([streak3.earned, streak3.earnedAt], [true, localTime(-27, 8)]);
    assert.deepEqual([streak7.earned, streak7.earnedAt], [true, localTime(-23, 8)]);
    assert.deepEqual([streak30.earned, streak30.earnedAt], [true, localTime(0, 8)]);
    assert.deepEqual(kit.lib.getListeningStreaks(T0), { current: 30, longest: 30, playedToday: true, lastPlayedDay: '2026-06-15' });
  });

  it('tracks librarian, curator and collector badges from library actions', async () => {
    const tracks = Array.from({ length: 25 }, (_, index) => {
      const withAudio = index < 10;
      return makeTrack(`seed-b${index}`, {
        title: `Song ${index}`,
        audio: withAudio ? { key: `audio:seed-b${index}`, fileName: `b${index}.mp3`, mime: 'audio/mpeg', size: 1000 + index } : null,
        source: withAudio ? 'local' : 'placeholder',
        addedAt: withAudio ? T0 - (10 - index) * 1000 : T0 - 50000,
        likedAt: T0 - (25 - index) * 1000,
      });
    });
    const kit = await createKit({ tracks });

    let badges = kit.lib.getBadges(T0);
    // 10 songs with audio: the 10th one was added last (index 9 -> T0 - 1000).
    const librarian = badgeById(badges, 'librarian');
    assert.deepEqual([librarian.earned, librarian.progress, librarian.target, librarian.earnedAt], [true, 10, 10, T0 - 1000]);
    // 25 liked songs: earnedAt is the like time of the 25th like (index 24 -> T0 - 1000).
    const collector = badgeById(badges, 'collector');
    assert.deepEqual([collector.earned, collector.progress, collector.target, collector.earnedAt], [true, 25, 25, T0 - 1000]);

    let curator = badgeById(badges, 'curator');
    assert.deepEqual([curator.earned, curator.progress, curator.earnedAt], [false, 0, null]);

    await kit.lib.createPlaylist({ name: 'One' });
    kit.advance(1000);
    await kit.lib.createPlaylist({ name: 'Two' });
    kit.advance(1000);
    const three = await kit.lib.createPlaylist({ name: 'Three' });
    kit.advance(1000);
    await kit.lib.createPlaylist({ name: 'Four' });
    badges = kit.lib.getBadges();
    curator = badgeById(badges, 'curator');
    assert.deepEqual([curator.earned, curator.progress, curator.earnedAt], [true, 3, three.createdAt]);

    // Playlists in the bin do not count towards the curator badge.
    const four = kit.lib.listPlaylists().find((playlist) => playlist.name === 'Four')!;
    await kit.lib.deletePlaylist(three.id);
    await kit.lib.deletePlaylist(four.id);
    curator = badgeById(kit.lib.getBadges(), 'curator');
    assert.deepEqual([curator.earned, curator.progress, curator.earnedAt], [false, 2, null]);
  });

  it('reflects current state for song of the day, home summary and pinned playlists', async () => {
    const kit = await createKit({
      tracks: historyTracks(),
      events: [makeEvent('seed-ev-1', 'seed-h1', localTime(0, 9), 120000)],
    });
    const pinned = await kit.lib.createPlaylist({ name: 'Pinned mix', trackIds: ['seed-h1'] });
    await kit.lib.setPinned(pinned.id, true);
    await kit.lib.createPlaylist({ name: 'Unpinned' });

    const summary = kit.lib.getHomeSummary({ now: T0, recentLimit: 2, mixCount: 2 });
    assert.equal(summary.now, T0);
    assert.deepEqual(summary.recentlyPlayed.map((track) => track.id), ['seed-h1']);
    assert.equal(summary.recentlyAdded.length, 2);
    assert.deepEqual(summary.pinnedPlaylists.map((playlist) => playlist.name), ['Pinned mix']);
    assert.deepEqual(summary.listeningToday, { msPlayed: 120000, minutes: 2, plays: 1 });
    assert.deepEqual(summary.topArtistOfWeek, { artist: 'The Rollers', msPlayed: 120000, plays: 1 });
    assert.equal(summary.streaks.current, 1);
    assert.equal(summary.streaks.playedToday, true);
    assert.ok(summary.songOfTheDay);
    assert.equal(summary.dailyMixes.length, 2);
    assert.equal(summary.badges.length, 13);
    assert.equal(badgeById(summary.badges, 'first-play').earned, true);
  });
});
