import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  LibraryError,
  computeTrackStats,
  evaluateSmartRules,
  statsLookupFromMap,
  validateSmartRules,
  type SmartRule,
  type SmartRules,
} from '../../src/features/library/index.ts';
import { DAY, T0, createKit, makeEvent, makeTrack } from './helpers.ts';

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

function seedTracks() {
  const tracks = [
    makeTrack('seed-trk-1', { title: 'Rock One', artist: 'The Rollers', genre: 'Rock', year: 1999, likedAt: T0 - 2 * DAY, addedAt: T0 - 5 * DAY }),
    makeTrack('seed-trk-2', { title: 'Rock Two', artist: 'The Rollers', genre: 'Rock', year: 2005, explicit: true, addedAt: T0 - 40 * DAY }),
    makeTrack('seed-trk-3', { title: 'Jazz One', artist: 'Miles', genre: 'Jazz', year: 1959, addedAt: T0 - 400 * DAY }),
    makeTrack('seed-trk-4', { title: 'Folk One', artist: 'Bard', genre: 'Folk', year: null, addedAt: T0 - 10 * DAY }),
    makeTrack('seed-trk-5', { title: 'Electronic One', artist: 'Synth', genre: 'Electronic', year: 2015, addedAt: T0 - 1 * DAY }),
  ];
  const events = [
    makeEvent('seed-ev-1', 'seed-trk-1', T0 - 3 * DAY, 1000),
    makeEvent('seed-ev-2', 'seed-trk-1', T0 - 2 * DAY, 1000),
    makeEvent('seed-ev-3', 'seed-trk-1', T0 - 1 * DAY, 1000),
    ...Array.from({ length: 8 }, (_, index) => makeEvent(`seed-ev-j${index}`, 'seed-trk-3', T0 - (10 - index) * DAY, 500)),
  ];
  return { tracks, events };
}

describe('smart rules', () => {
  it('accepts valid rule sets for every field and operator', () => {
    const validRules: SmartRule[] = [
      { field: 'genre', op: 'is', value: 'Rock' },
      { field: 'genre', op: 'contains', value: 'oc' },
      { field: 'genre', op: 'notContains', value: 'Pop' },
      { field: 'artist', op: 'is', value: 'Miles' },
      { field: 'artist', op: 'contains', value: 'roll' },
      { field: 'artist', op: 'notContains', value: 'Bard' },
      { field: 'year', op: 'eq', value: 1999 },
      { field: 'year', op: 'gte', value: 1990 },
      { field: 'year', op: 'lte', value: 2010 },
      { field: 'year', op: 'between', value: 1990, value2: 1999 },
      { field: 'liked', value: true },
      { field: 'playedCount', op: 'eq', value: 0 },
      { field: 'playedCount', op: 'gte', value: 3 },
      { field: 'playedCount', op: 'lte', value: 9 },
      { field: 'playedCount', op: 'between', value: 1, value2: 5 },
      { field: 'addedDate', op: 'inLastDays', value: 30 },
      { field: 'addedDate', op: 'olderThanDays', value: 30 },
      { field: 'addedDate', op: 'between', value: T0 - DAY, value2: T0 },
    ];
    for (const rule of validRules) {
      assert.deepEqual(validateSmartRules({ match: 'all', rules: [rule] } as SmartRules), [], JSON.stringify(rule));
    }
    assert.deepEqual(validateSmartRules({ match: 'any', rules: validRules.slice(0, 12), limit: 10 } as SmartRules), []);
  });

  it('reports each kind of rule problem with a rule index and i18n key', () => {
    const keys = (rules: unknown): string[] => validateSmartRules(rules).map((error) => error.key);

    assert.deepEqual(keys(null), ['smart.error.emptyRules']);
    assert.deepEqual(keys({ match: 'all', rules: [] }), ['smart.error.emptyRules']);
    assert.deepEqual(keys({ match: 'some', rules: [{ field: 'liked', value: true }] }), ['smart.error.match']);
    assert.deepEqual(keys({ match: 'all', rules: [], limit: 0 }), ['smart.error.emptyRules', 'smart.error.limit']);

    const many = Array.from({ length: 13 }, () => ({ field: 'liked', value: true }));
    assert.deepEqual(keys({ match: 'all', rules: many }), ['smart.error.tooManyRules']);

    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'genre', op: 'like', value: 'Rock' }] }), ['smart.error.op']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'artist', op: 'is', value: '  ' }] }), ['smart.error.textValue']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'year', op: 'eq', value: 99 }] }), ['smart.error.year']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'year', op: 'eq', value: 1999.5 }] }), ['smart.error.year']);
    assert.deepEqual(
      keys({ match: 'all', rules: [{ field: 'year', op: 'between', value: 2000, value2: 1990 }] }),
      ['smart.error.range'],
    );
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'year', op: 'between', value: 2000 }] }), ['smart.error.year']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'liked', value: 'yes' }] }), ['smart.error.value']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'playedCount', op: 'gte', value: -1 }] }), ['smart.error.numberValue']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'playedCount', op: 'eq', value: '3' }] }), ['smart.error.numberValue']);
    assert.deepEqual(
      keys({ match: 'all', rules: [{ field: 'playedCount', op: 'between', value: 5, value2: 2 }] }),
      ['smart.error.range'],
    );
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'addedDate', op: 'inLastDays', value: 0 }] }), ['smart.error.days']);
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'addedDate', op: 'inLastDays', value: 1.5 }] }), ['smart.error.days']);
    assert.deepEqual(
      keys({ match: 'all', rules: [{ field: 'addedDate', op: 'between', value: 200, value2: 100 }] }),
      ['smart.error.range'],
    );
    assert.deepEqual(keys({ match: 'all', rules: [{ field: 'tempo', op: 'eq', value: 1 }] }), ['smart.error.op']);

    const mixed = validateSmartRules({
      match: 'all',
      rules: [{ field: 'liked', value: true }, { field: 'genre', op: 'is', value: '' }],
    });
    assert.equal(mixed.length, 1);
    assert.equal(mixed[0]!.ruleIndex, 1);
    assert.equal(mixed[0]!.key, 'smart.error.textValue');
  });

  it('evaluates genre and artist text rules without case or accents', async () => {
    const kit = await createKit(seedTracks());
    const preview = (rules: SmartRule[], match: 'all' | 'any' = 'all') =>
      kit.lib.previewSmartRules({ match, rules }).map((track) => track.title);

    assert.deepEqual(preview([{ field: 'genre', op: 'is', value: 'rock' }]), ['Rock One', 'Rock Two']);
    assert.deepEqual(preview([{ field: 'genre', op: 'contains', value: 'ock' }]), ['Rock One', 'Rock Two']);
    assert.deepEqual(preview([{ field: 'genre', op: 'notContains', value: 'o' }]), ['Jazz One']);
    assert.deepEqual(preview([{ field: 'artist', op: 'is', value: 'THE ROLLERS' }]), ['Rock One', 'Rock Two']);
    assert.deepEqual(preview([{ field: 'artist', op: 'contains', value: 'roller' }]), ['Rock One', 'Rock Two']);
    assert.deepEqual(preview([{ field: 'artist', op: 'notContains', value: 'the' }]), ['Electronic One', 'Folk One', 'Jazz One']);

    // Accents and case are ignored on both sides.
    const accented = await createKit({
      tracks: [
        makeTrack('seed-trk-a', { title: 'Dr Feelgood', artist: 'Mötley Crüe', genre: 'Rock' }),
        makeTrack('seed-trk-b', { title: 'Other', artist: 'Someone', genre: 'Pop' }),
      ],
    });
    assert.deepEqual(
      accented.lib.previewSmartRules({ match: 'all', rules: [{ field: 'artist', op: 'is', value: 'motley crue' }] }).map((t) => t.title),
      ['Dr Feelgood'],
    );
    assert.deepEqual(
      accented.lib.previewSmartRules({ match: 'all', rules: [{ field: 'genre', op: 'contains', value: 'RÖCK' }] }).map((t) => t.title),
      ['Dr Feelgood'],
    );
  });

  it('evaluates year rules and excludes tracks without a year', async () => {
    const kit = await createKit(seedTracks());
    const preview = (rule: SmartRule) => kit.lib.previewSmartRules({ match: 'all', rules: [rule] }).map((track) => track.title);

    assert.deepEqual(preview({ field: 'year', op: 'gte', value: 2000 }), ['Electronic One', 'Rock Two']);
    assert.deepEqual(preview({ field: 'year', op: 'lte', value: 1999 }), ['Jazz One', 'Rock One']);
    assert.deepEqual(preview({ field: 'year', op: 'eq', value: 1959 }), ['Jazz One']);
    assert.deepEqual(preview({ field: 'year', op: 'between', value: 1990, value2: 2010 }), ['Rock One', 'Rock Two']);
  });

  it('evaluates liked, playedCount and addedDate rules', async () => {
    const kit = await createKit(seedTracks());
    const preview = (rule: SmartRule) => kit.lib.previewSmartRules({ match: 'all', rules: [rule] }).map((track) => track.title);

    assert.deepEqual(preview({ field: 'liked', value: true }), ['Rock One']);
    assert.deepEqual(preview({ field: 'liked', value: false }), ['Electronic One', 'Folk One', 'Jazz One', 'Rock Two']);

    assert.deepEqual(preview({ field: 'playedCount', op: 'gte', value: 3 }), ['Jazz One', 'Rock One']);
    assert.deepEqual(preview({ field: 'playedCount', op: 'eq', value: 0 }), ['Electronic One', 'Folk One', 'Rock Two']);
    assert.deepEqual(preview({ field: 'playedCount', op: 'between', value: 2, value2: 5 }), ['Rock One']);
    assert.deepEqual(preview({ field: 'playedCount', op: 'lte', value: 7 }), ['Electronic One', 'Folk One', 'Rock One', 'Rock Two']);

    // "now" is T0. Rock One was added exactly 5 days ago and is included.
    assert.deepEqual(preview({ field: 'addedDate', op: 'inLastDays', value: 5 }), ['Electronic One', 'Rock One']);
    assert.deepEqual(preview({ field: 'addedDate', op: 'olderThanDays', value: 30 }), ['Jazz One', 'Rock Two']);
    assert.deepEqual(preview({ field: 'addedDate', op: 'between', value: T0 - 50 * DAY, value2: T0 - 20 * DAY }), ['Rock Two']);

    // Play stats come from recorded events and follow the rules after new plays.
    kit.advance(1000);
    const play = await kit.lib.recordPlay({ trackId: 'seed-trk-2', msPlayed: 1000 });
    assert.equal(play.recorded, true);
    assert.deepEqual(preview({ field: 'playedCount', op: 'gte', value: 1 }), ['Jazz One', 'Rock One', 'Rock Two']);
  });

  it('combines rules with all and any, applies limits after sorting', async () => {
    const kit = await createKit(seedTracks());
    const run = (rules: SmartRules) => kit.lib.previewSmartRules(rules).map((track) => track.title);

    assert.deepEqual(run({ match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }, { field: 'year', op: 'gte', value: 2000 }] }), ['Rock Two']);
    assert.deepEqual(
      run({ match: 'any', rules: [{ field: 'genre', op: 'is', value: 'Jazz' }, { field: 'genre', op: 'is', value: 'Folk' }] }),
      ['Folk One', 'Jazz One'],
    );

    const allYears = { field: 'year', op: 'gte', value: 1900 } as SmartRule;
    assert.deepEqual(run({ match: 'all', rules: [allYears], limit: 2 }), ['Electronic One', 'Jazz One']);
    assert.deepEqual(
      kit.lib
        .previewSmartRules({ match: 'all', rules: [allYears], limit: 2 }, { sort: { key: 'addedAt', direction: 'desc' } })
        .map((track) => track.title),
      ['Electronic One', 'Rock One'],
    );
    assert.deepEqual(run({ match: 'all', rules: [allYears], limit: 1 }), ['Electronic One']);

    // Query filters combine with the rules.
    assert.deepEqual(
      kit.lib.previewSmartRules({ match: 'all', rules: [allYears] }, { query: { genre: 'Rock' } }).map((t) => t.title),
      ['Rock One', 'Rock Two'],
    );
  });

  it('treats empty or missing rule sets as matching nothing', () => {
    const tracks = [makeTrack('seed-trk-1')];
    const lookup = statsLookupFromMap(computeTrackStats([]));
    assert.deepEqual(evaluateSmartRules({ match: 'all', rules: [] }, tracks, lookup, T0), []);
    assert.deepEqual(evaluateSmartRules(null, tracks, lookup, T0), []);
  });

  it('creates smart playlists, resolves tracks dynamically and updates counts', async () => {
    const kit = await createKit(seedTracks());
    const smart = await kit.lib.createSmartPlaylist({
      name: 'Rock list',
      description: 'All rock',
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });
    assert.equal(smart.kind, 'smart');
    assert.deepEqual(smart.trackIds, []);
    assert.deepEqual(smart.smartRules, { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }], limit: null });

    let tracks = kit.lib.getPlaylistTracks(smart.id);
    assert.deepEqual(tracks.map((t) => t.title), ['Rock One', 'Rock Two']);
    assert.equal(tracks[0]!.stats.playedCount, 3);
    assert.equal(kit.lib.listPlaylists()[0]!.trackCount, 2);

    // Changing a track changes the smart playlist without editing it.
    await kit.lib.updateTrack('seed-trk-4', { genre: 'rock' });
    tracks = kit.lib.getPlaylistTracks(smart.id);
    assert.deepEqual(tracks.map((t) => t.title), ['Folk One', 'Rock One', 'Rock Two']);
    assert.equal(kit.lib.listPlaylists()[0]!.trackCount, 3);

    // Explicit filter hides Rock Two from tracks and from the view count.
    await kit.lib.setExplicitFilter(true);
    assert.deepEqual(kit.lib.getPlaylistTracks(smart.id).map((t) => t.title), ['Folk One', 'Rock One']);
    assert.equal(kit.lib.listPlaylists()[0]!.trackCount, 2);

    // Manual edits are rejected on smart playlists.
    await expectCode(kit.lib.setPlaylistTracks(smart.id, ['seed-trk-1']), 'NOT_MANUAL_PLAYLIST');
    await expectCode(kit.lib.addTracksToPlaylist(smart.id, ['seed-trk-1']), 'NOT_MANUAL_PLAYLIST');
    await expectCode(kit.lib.removeTrackFromPlaylist(smart.id, 'seed-trk-1'), 'NOT_MANUAL_PLAYLIST');
    await expectCode(kit.lib.movePlaylistTrack(smart.id, 0, 1), 'NOT_MANUAL_PLAYLIST');
  });

  it('updates smart rules, validates them and persists them', async () => {
    const kit = await createKit(seedTracks());
    const smart = await kit.lib.createSmartPlaylist({
      name: 'Picks',
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });
    const updated = await kit.lib.updatePlaylist(smart.id, {
      name: 'Liked picks',
      smartRules: { match: 'all', rules: [{ field: 'liked', value: true }], limit: 5 },
    });
    assert.equal(updated.name, 'Liked picks');
    assert.deepEqual(updated.smartRules, { match: 'all', rules: [{ field: 'liked', value: true }], limit: 5 });
    assert.deepEqual(kit.lib.getPlaylistTracks(smart.id).map((t) => t.title), ['Rock One']);

    const bad = await expectCode(
      kit.lib.updatePlaylist(smart.id, { smartRules: { match: 'all', rules: [] } }),
      'INVALID_RULES',
    );
    assert.ok(Array.isArray(bad.details?.errors));
    await expectCode(
      kit.lib.createSmartPlaylist({ name: 'Bad', rules: { match: 'all', rules: [{ field: 'year', op: 'eq', value: 1 }] } }),
      'INVALID_RULES',
    );
    await expectCode(() => kit.lib.previewSmartRules({ match: 'all', rules: [] }), 'INVALID_RULES');

    const manual = await kit.lib.createPlaylist({ name: 'Manual' });
    await expectCode(
      kit.lib.updatePlaylist(manual.id, { smartRules: { match: 'all', rules: [{ field: 'liked', value: true }] } }),
      'NOT_SMART_PLAYLIST',
    );

    await kit.reopen();
    assert.deepEqual(kit.lib.getPlaylist(smart.id)?.smartRules, {
      match: 'all',
      rules: [{ field: 'liked', value: true }],
      limit: 5,
    });
    assert.deepEqual(kit.lib.getPlaylistTracks(smart.id).map((t) => t.title), ['Rock One']);
  });

  it('applies query filters, sorting and the explicit override to smart playlists', async () => {
    const kit = await createKit(seedTracks());
    const smart = await kit.lib.createSmartPlaylist({
      name: 'Rock list',
      rules: { match: 'all', rules: [{ field: 'genre', op: 'is', value: 'Rock' }] },
    });

    assert.deepEqual(
      kit.lib.getPlaylistTracks(smart.id, { sort: { key: 'title', direction: 'desc' } }).map((t) => t.title),
      ['Rock Two', 'Rock One'],
    );
    await kit.lib.setExplicitFilter(true);
    assert.deepEqual(
      kit.lib.getPlaylistTracks(smart.id, { query: { text: 'two' } }).map((t) => t.title),
      [],
    );
    assert.deepEqual(
      kit.lib.getPlaylistTracks(smart.id, { query: { text: 'two', explicit: 'include' } }).map((t) => t.title),
      ['Rock Two'],
    );
    assert.deepEqual(
      kit.lib.getPlaylistTracks(smart.id, { query: { explicit: 'only' } }).map((t) => t.title),
      ['Rock Two'],
    );
  });
});
