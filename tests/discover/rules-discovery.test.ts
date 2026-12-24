import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  COLLECTIONS,
  COUNTRIES,
  GENRES,
  MIXES,
  MOODS,
  detectGenreIds,
  findCollection,
  findCountry,
  findGenre,
  findMix,
  findMood,
  matchedTerms,
  matchesGenre,
  matchesMix,
  matchesMood,
  meaningfulTags,
  subjectClause,
} from '../../src/features/discover/rules.ts';
import {
  NEW_RELEASE_WINDOW_DAYS,
  collectionQuery,
  countryQuery,
  genreQuery,
  isoDay,
  localGenreItems,
  localMixItems,
  localMoodItems,
  mixQuery,
  moodQuery,
  newReleasesQuery,
} from '../../src/features/discover/discovery.ts';
import { buildRadioQueue, computeSimilar, genreLabel } from '../../src/features/discover/similar.ts';
import {
  createSwipeState,
  currentCard,
  isSwipeDone,
  swipeProgress,
  swipeReducer,
} from '../../src/features/discover/swipe.ts';
import { CATALOG_BASE_QUERY } from '../../src/features/discover/archive.ts';
import { makeItem } from './helpers.ts';

/* ------------------------------- rules ------------------------------- */

test('rule definitions are complete, unique and localised', () => {
  assert.equal(GENRES.length, 16);
  assert.equal(MOODS.length, 8);
  assert.equal(MIXES.length, 3);
  assert.equal(COLLECTIONS.length, 3);
  assert.ok(COUNTRIES.length >= 20);
  for (const list of [GENRES, MOODS] as const) {
    const ids = new Set(list.map((r) => r.id));
    assert.equal(ids.size, list.length);
    for (const rule of list) {
      assert.ok(rule.labelEn.length > 0 && rule.labelDe.length > 0, rule.id);
      assert.ok(rule.subjects.length > 0, rule.id);
      for (const term of [...rule.subjects, ...rule.keywords]) {
        assert.ok(!/["\\]/.test(term), `unsafe term ${term} in ${rule.id}`);
        assert.equal(term, term.trim());
      }
    }
  }
  const countryIds = new Set(COUNTRIES.map((c) => c.id));
  assert.equal(countryIds.size, COUNTRIES.length);
  for (const mix of MIXES) {
    assert.ok(mix.include.length > 0 && mix.exclude.length > 0, mix.id);
    assert.ok(mix.summaryEn.length > 0 && mix.summaryDe.length > 0, mix.id);
  }
  assert.deepEqual(COLLECTIONS.map((c) => c.id), ['netlabels', 'audio_music', 'opensource_audio']);
  assert.ok(findGenre('jazz'));
  assert.ok(findMood('calm'));
  assert.ok(findMix('sleep'));
  assert.ok(findCollection('netlabels'));
  assert.ok(findCountry('germany'));
  assert.equal(findGenre('polka'), undefined);
});

test('subjectClause quotes terms and strips query syntax', () => {
  assert.equal(subjectClause(['rock', 'hard rock']), 'subject:("rock" OR "hard rock")');
  assert.equal(subjectClause(['a"b\\c']), 'subject:("a b c")');
  assert.equal(subjectClause(['', '  ']), 'subject:("")');
});

test('archive query builders stay inside the free catalog', () => {
  const jazz = genreQuery('jazz');
  assert.ok(jazz.startsWith(`${CATALOG_BASE_QUERY} AND subject:(`));
  assert.ok(jazz.includes('"jazz"'));
  assert.ok(moodQuery('calm').includes('"relaxation"'));
  assert.equal(collectionQuery('netlabels'), `${CATALOG_BASE_QUERY} AND collection:(netlabels)`);
  assert.ok(countryQuery('germany').includes('"germany" OR "deutschland"'));
  const sleep = mixQuery('sleep');
  assert.ok(sleep.startsWith(CATALOG_BASE_QUERY));
  assert.ok(sleep.includes('AND NOT subject:('));
  assert.ok(sleep.includes('"lullaby"'));
  assert.throws(() => genreQuery('polka'), RangeError);
  assert.throws(() => moodQuery('grumpy'), RangeError);
  assert.throws(() => collectionQuery('etree'), RangeError);
  assert.throws(() => countryQuery('atlantis'), RangeError);
  assert.throws(() => mixQuery('party'), RangeError);
});

test('newReleasesQuery covers the last 365 days and excludes the future', () => {
  const now = Date.UTC(2026, 11, 24, 9, 30, 0);
  assert.equal(isoDay(now), '2026-12-24');
  const q = newReleasesQuery(now);
  assert.ok(q.startsWith(`${CATALOG_BASE_QUERY} AND date:[2025-12-24 TO 2026-12-24]`));
  assert.equal(NEW_RELEASE_WINDOW_DAYS, 365);
});

test('matchedTerms is word-bounded, diacritic-insensitive and option-gated for descriptions', () => {
  const item = makeItem({
    identifier: 'x',
    title: 'Calm Sea',
    subject: ['Dubstep', 'Rock music', '  '],
    description: 'A relaxing song about the sea.',
  });
  assert.deepEqual(matchedTerms(item, ['rock']), ['rock']);
  assert.deepEqual(matchedTerms(item, ['dub']), [], 'dub must not match dubstep');
  assert.deepEqual(matchedTerms(item, ['calm']), ['calm']);
  assert.deepEqual(matchedTerms(item, ['relaxing']), []);
  assert.deepEqual(matchedTerms(item, ['relaxing'], { includeDescription: true }), ['relaxing']);
  assert.deepEqual(matchedTerms(item, ['fröhlich']), []);
});

test('local matching helpers for genre, mood and mix rules', () => {
  const rock = makeItem({ identifier: 'rock', title: 'Loud', subject: ['Rock', 'garage rock'], description: '', downloads: 10 });
  const rockLive = makeItem({ identifier: 'rock-live', title: 'Live Loud', subject: ['rock'], description: '', downloads: 99 });
  const podcast = makeItem({ identifier: 'podcast', title: 'Talk', subject: ['podcast'], description: 'A calm talk about rock music', downloads: 100 });
  const ambient = makeItem({ identifier: 'ambient', title: 'Drift', subject: ['ambient', 'relaxation'], description: '', downloads: 5 });
  const titleMood = makeItem({ identifier: 'title-mood', title: 'Peaceful Morning', subject: ['folk'], description: '', downloads: 1 });

  assert.equal(matchesGenre(rock, 'rock'), true);
  assert.equal(matchesGenre(podcast, 'rock'), false, 'description is not used for genre matching');
  assert.equal(matchesMood(ambient, 'calm'), true);
  assert.equal(matchesMood(titleMood, 'calm'), true);
  assert.equal(matchesMood(podcast, 'calm'), true);
  assert.equal(matchesMix(rock, 'workout'), true);
  assert.equal(matchesMix(podcast, 'workout'), false, 'excluded tags win');
  assert.equal(matchesMix(ambient, 'workout'), false);
  assert.equal(matchesMix(ambient, 'sleep'), true);
  assert.deepEqual(detectGenreIds(rock).sort(), ['rock']);
  assert.deepEqual(meaningfulTags(podcast), [], 'generic tags are dropped');
  assert.deepEqual(meaningfulTags(rock), ['rock', 'garage rock']);
});

test('meaningfulTags drops duplicates, generic and overly long tags', () => {
  const item = makeItem({
    identifier: 'tags',
    subject: ['Music', 'jazz', 'JAZZ', 'Jazz', 'x'.repeat(60), 'bebop'],
  });
  assert.deepEqual(meaningfulTags(item), ['jazz', 'bebop']);
});

test('localGenreItems ranks by matched terms then downloads', () => {
  const items = [
    makeItem({ identifier: 'one', subject: ['rock'], downloads: 500 }),
    makeItem({ identifier: 'two', subject: ['rock', 'hard rock', 'punk rock'], downloads: 10 }),
    makeItem({ identifier: 'none', subject: ['jazz'], downloads: 9999 }),
  ];
  const res = localGenreItems(items, 'rock', 10);
  assert.deepEqual(res.items.map((i) => i.identifier), ['two', 'one']);
  assert.equal(res.matched, 2);
  assert.equal(localGenreItems(items, 'rock', 1).items.length, 1);
  assert.equal(localGenreItems(items, 'rock', 1).matched, 2);
  assert.throws(() => localGenreItems(items, 'polka'), RangeError);
});

test('localMoodItems and localMixItems apply mood and mix rules', () => {
  const items = [
    makeItem({ identifier: 'relax', subject: ['relaxation'], downloads: 10 }),
    makeItem({ identifier: 'sleepy', subject: ['ambient', 'relaxation'], description: 'music for sleep', downloads: 20 }),
    makeItem({ identifier: 'talk', subject: ['podcast'], description: 'calm talk', downloads: 30 }),
    makeItem({ identifier: 'metal', subject: ['metal'], downloads: 40 }),
  ];
  assert.deepEqual(localMoodItems(items, 'calm', 10).items.map((i) => i.identifier).sort(), ['relax', 'sleepy', 'talk']);
  assert.deepEqual(localMixItems(items, 'sleep', 10).items.map((i) => i.identifier).sort(), ['relax', 'sleepy']);
  const workout = localMixItems(items, 'workout', 10);
  assert.deepEqual(workout.items.map((i) => i.identifier), ['metal']);
  assert.throws(() => localMoodItems(items, 'grumpy'), RangeError);
  assert.throws(() => localMixItems(items, 'party'), RangeError);
});

/* ------------------------------ similar ------------------------------ */

function similarFixture() {
  const seed = makeItem({
    identifier: 'seed',
    title: 'Seed Song',
    creator: 'ProleteR',
    subject: ['hip-hop', 'jazz', 'lo-fi'],
    downloads: 100,
  });
  const sameArtist = makeItem({ identifier: 'same-artist', title: 'Another', creator: 'ProleteR', subject: ['beats'], downloads: 100 });
  const tagMatch = makeItem({ identifier: 'tag-match', title: 'Sampled', creator: 'Someone', subject: ['jazz', 'lo-fi'], downloads: 80 });
  // "swing" is a jazz tag, so this item shares the jazz genre without sharing any seed tag.
  const genreMatch = makeItem({ identifier: 'genre-match', title: 'Swing', creator: 'Other', subject: ['swing'], downloads: 70 });
  const weak = makeItem({ identifier: 'weak', title: 'Other', creator: 'Nobody', subject: ['polka'], downloads: 500 });
  return { seed, sameArtist, tagMatch, genreMatch, weak };
}

test('computeSimilar explains same artist, shared tag and same genre matches', () => {
  const { seed, sameArtist, tagMatch, genreMatch, weak } = similarFixture();
  const matches = computeSimilar(seed, [seed, sameArtist, tagMatch, genreMatch, weak, sameArtist]);
  assert.deepEqual(matches.map((m) => m.item.identifier), ['same-artist', 'tag-match', 'genre-match']);
  const artist = matches[0];
  assert.deepEqual(artist.reasons, ['same-artist']);
  assert.equal(artist.score, 5);
  const tag = matches[1];
  assert.ok(tag.reasons.includes('shared-tag'));
  assert.ok(tag.reasons.includes('same-genre'));
  assert.deepEqual(tag.sharedTags.sort(), ['jazz', 'lo fi']);
  assert.ok(tag.sharedGenres.includes('jazz'));
  assert.equal(tag.score, 5);
  const genre = matches[2];
  assert.deepEqual(genre.reasons, ['same-genre']);
  assert.deepEqual(genre.sharedGenres, ['jazz']);
  assert.equal(genre.score, 2);
  assert.equal(genreLabel('jazz', 'en'), 'Jazz');
  assert.equal(genreLabel('jazz', 'de'), 'Jazz');
  assert.equal(genreLabel('unknown', 'en'), 'unknown');
});

test('computeSimilar respects limit, minScore and missing seed data', () => {
  const { seed, sameArtist, tagMatch, genreMatch } = similarFixture();
  const pool = [sameArtist, tagMatch, genreMatch];
  assert.equal(computeSimilar(seed, pool, { limit: 1 }).length, 1);
  assert.equal(computeSimilar(seed, pool, { limit: 1 })[0].item.identifier, 'same-artist');
  assert.deepEqual(computeSimilar(seed, pool, { minScore: 5 }).map((m) => m.item.identifier), ['same-artist', 'tag-match']);
  assert.deepEqual(computeSimilar(seed, pool, { minScore: 5.1 }), []);
  const emptySeed = makeItem({ identifier: 'empty', title: 'Untitled', creator: '', subject: [] });
  assert.deepEqual(computeSimilar(emptySeed, pool), []);
});

test('buildRadioQueue interleaves similar tracks and respects size', () => {
  const seed = makeItem({ identifier: 'seed', title: 'Seed', creator: 'Artist', subject: ['rock', 'jazz'] });
  const candidates = [
    makeItem({ identifier: 'a1', creator: 'Artist', subject: ['blues'] }),
    makeItem({ identifier: 'a2', creator: 'Artist', subject: ['blues'] }),
    makeItem({ identifier: 'a3', creator: 'Artist', subject: ['blues'] }),
    makeItem({ identifier: 'o1', creator: 'X', subject: ['rock'] }),
    makeItem({ identifier: 'o2', creator: 'Y', subject: ['jazz'] }),
    makeItem({ identifier: 'o3', creator: 'Z', subject: ['rock'] }),
    makeItem({ identifier: 'o4', creator: 'W', subject: ['jazz'] }),
    makeItem({ identifier: 'o1', creator: 'X', subject: ['rock'] }),
  ];
  const queue = buildRadioQueue(seed, candidates, { size: 8 });
  assert.equal(queue.insufficient, false);
  assert.equal(queue.entries.length, 8);
  assert.equal(queue.entries[0].reason, 'seed');
  assert.deepEqual(queue.entries.map((e) => e.item.identifier), ['seed', 'o1', 'a1', 'o2', 'o3', 'a2', 'o4', 'a3']);
  assert.equal(queue.entries[1].reason, 'shared-tag');
  assert.equal(queue.entries[2].reason, 'same-artist');
  assert.ok(queue.entries[1].sharedTags.includes('rock'));
  assert.ok(queue.entries[1].sharedGenres.includes('rock'));

  const short = buildRadioQueue(seed, candidates, { size: 3 });
  assert.deepEqual(short.entries.map((e) => e.item.identifier), ['seed', 'o1', 'a1']);

  const lonely = buildRadioQueue(seed, [makeItem({ identifier: 'x', creator: 'Other', subject: ['polka'] })]);
  assert.equal(lonely.insufficient, true);
  assert.deepEqual(lonely.entries.map((e) => e.item.identifier), ['seed']);
});

/* ------------------------------- swipe ------------------------------- */

test('swipe reducer keeps, skips, undoes and finishes', () => {
  const initial = createSwipeState(['a', 'b', 'c']);
  assert.equal(currentCard(initial), 'a');
  assert.equal(isSwipeDone(initial), false);
  assert.deepEqual(swipeProgress(initial), { position: 1, total: 3, remaining: 3 });

  const kept = swipeReducer(initial, { type: 'keep' });
  assert.deepEqual(kept.kept, ['a']);
  assert.equal(currentCard(kept), 'b');
  assert.deepEqual(initial.kept, [], 'reducer is immutable');

  const skipped = swipeReducer(kept, { type: 'skip' });
  assert.deepEqual(skipped.skipped, ['b']);
  assert.equal(currentCard(skipped), 'c');
  assert.deepEqual(swipeProgress(skipped), { position: 3, total: 3, remaining: 1 });

  const undoneSkip = swipeReducer(skipped, { type: 'undo' });
  assert.deepEqual(undoneSkip.skipped, []);
  assert.equal(currentCard(undoneSkip), 'b');
  const undoneKeep = swipeReducer(undoneSkip, { type: 'undo' });
  assert.deepEqual(undoneKeep.kept, []);
  assert.equal(currentCard(undoneKeep), 'a');
  assert.equal(swipeReducer(undoneKeep, { type: 'undo' }), undoneKeep, 'undo at start is a no-op');

  const done = swipeReducer(swipeReducer(swipeReducer(initial, { type: 'skip' }), { type: 'skip' }), { type: 'skip' });
  assert.equal(isSwipeDone(done), true);
  assert.equal(currentCard(done), null);
  assert.equal(swipeReducer(done, { type: 'keep' }), done, 'keep after the end is a no-op');
  assert.equal(swipeReducer(done, { type: 'skip' }), done, 'skip after the end is a no-op');
  assert.deepEqual(swipeProgress(done), { position: 3, total: 3, remaining: 0 });
});

test('swipe deck handles empty queues, setQueue and reset', () => {
  const empty = createSwipeState<string>();
  assert.equal(isSwipeDone(empty), true);
  assert.equal(currentCard(empty), null);
  assert.deepEqual(swipeProgress(empty), { position: 0, total: 0, remaining: 0 });
  assert.equal(swipeReducer(empty, { type: 'keep' }), empty);

  const deck = swipeReducer(empty, { type: 'setQueue', queue: ['x', 'y'] });
  assert.equal(currentCard(deck), 'x');
  const afterKeep = swipeReducer(deck, { type: 'keep' });
  const reset = swipeReducer(afterKeep, { type: 'reset' });
  assert.deepEqual(reset.queue, ['x', 'y']);
  assert.equal(reset.index, 0);
  assert.deepEqual(reset.kept, []);
  assert.deepEqual(reset.history, []);
});
