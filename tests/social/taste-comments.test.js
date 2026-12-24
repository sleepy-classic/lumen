import test from 'node:test';
import assert from 'node:assert/strict';

import { createSocialWorld } from './helpers.js';
import { computeTasteMatch, summarizeTaste } from '../../src/features/social/core/taste.js';

const track = (id, title, artist) => ({ id, title, artist });

test('taste: records plays, skips private sessions and invalid tracks', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  assert.equal((await alice.taste.recordPlay(track('t1', 'A', 'Artist One'))).recorded, true);
  assert.equal((await alice.taste.recordPlay(null)).recorded, false);
  assert.equal((await alice.taste.recordPlay({ id: 't2', title: 'No artist' })).recorded, false);

  alice.account.private = true;
  assert.deepEqual(await alice.taste.recordPlay(track('t3', 'Private', 'Artist Two')), { recorded: false, published: false, reason: 'private' });
  alice.account.private = false;

  assert.equal(alice.taste.summary().plays, 1);
  assert.deepEqual(alice.taste.topArtists(), [{ name: 'Artist One', count: 1 }]);
});

test('taste: summary sorts by count and limit, match score is 100 for identical taste', () => {
  const taste = {
    artists: { A: 3, B: 1, C: 2 },
    tracks: {
      t1: { id: 't1', title: 'One', artist: 'A', count: 2 },
      t2: { id: 't2', title: 'Two', artist: 'C', count: 5 },
    },
    plays: 7,
  };
  const summary = summarizeTaste(taste, 2);
  assert.deepEqual(summary.topArtists.map((a) => a.name), ['A', 'C']);
  assert.deepEqual(summary.topTracks.map((t) => t.id), ['t2', 't1']);
  assert.equal(summary.plays, 7);

  const match = computeTasteMatch(summary, summary);
  assert.equal(match.score, 100);
  assert.equal(match.confidence, 'ok');
  assert.deepEqual(match.sharedArtists, ['A', 'C']);
  assert.equal(match.sharedTracks.length, 2);
});

test('taste: disjoint summaries score 0 and few plays lower confidence', () => {
  const mine = { topArtists: [{ name: 'A', count: 4 }, { name: 'B', count: 2 }], topTracks: [{ id: 't1', title: 'One', artist: 'A', count: 4 }], plays: 10 };
  const theirs = { topArtists: [{ name: 'X', count: 4 }, { name: 'Y', count: 2 }], topTracks: [{ id: 't9', title: 'Nine', artist: 'X', count: 4 }], plays: 10 };
  const match = computeTasteMatch(mine, theirs);
  assert.equal(match.score, 0);
  assert.deepEqual(match.sharedArtists, []);
  assert.deepEqual(match.sharedTracks, []);
  assert.equal(match.confidence, 'ok');

  const partial = computeTasteMatch(mine, { ...mine, plays: 2 });
  assert.equal(partial.confidence, 'low');
  assert.equal(partial.score, 100);
  assert.equal(computeTasteMatch(null, null).score, 0);
});

test('taste: sharing is opt-in and turning it off clears the remote summary', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  await alice.profile.saveMine({ handle: 'alice', displayName: 'Alice' });
  await alice.taste.recordPlay(track('t1', 'One', 'Artist A'));
  // Not shared yet.
  assert.equal((await alice.taste.recordPlay(track('t2', 'Two', 'Artist B'))).published, false);
  assert.equal(await alice.taste.friendTaste('alice'), null);

  await alice.taste.setSharing(true);
  const remote = await alice.taste.friendTaste('alice');
  assert.equal(remote.plays, 2);
  assert.equal(remote.topArtists.length, 2);
  assert.equal(remote.topTracks.length, 2);

  await alice.taste.setSharing(false);
  const cleared = await alice.taste.friendTaste('alice');
  assert.equal(cleared.plays, 0);
  assert.deepEqual(cleared.topArtists, []);
});

test('taste: guests cannot publish, reset clears local and remote', async () => {
  const world = createSocialWorld();
  const guest = world.user('guest_1', 'Guest', { isGuest: true });
  await assert.rejects(() => guest.taste.setSharing(true), (e) => e.code === 'auth-required');

  const alice = world.user('alice', 'Alice');
  await alice.profile.saveMine({ handle: 'alice', displayName: 'Alice' });
  await alice.taste.setSharing(true);
  await alice.taste.recordPlay(track('t1', 'One', 'Artist A'));
  assert.equal((await alice.taste.friendTaste('alice')).plays, 1);
  await alice.taste.reset();
  assert.equal(alice.taste.summary().plays, 0);
  assert.equal((await alice.taste.friendTaste('alice')).plays, 0);
});

test('comments: guests read but cannot post; validation and rate limit', async () => {
  const world = createSocialWorld();
  const target = { type: 'track', id: 'track-1' };
  const guest = world.user('guest_1', 'Guest', { isGuest: true });
  assert.deepEqual(await guest.comments.list(target), []);
  await assert.rejects(() => guest.comments.add(target, 'hello'), (e) => e.code === 'auth-required');

  const alice = world.user('alice', 'Alice');
  await assert.rejects(() => alice.comments.add(target, '   '), (e) => e.code === 'empty');
  await assert.rejects(() => alice.comments.add(target, 'x'.repeat(501)), (e) => e.code === 'too-long');
  await assert.rejects(() => alice.comments.add({ type: 'video', id: 'x' }, 'hi'), (e) => e.code === 'invalid-target');

  const first = await alice.comments.add(target, '  Great track!  ');
  assert.equal(first.body, 'Great track!');
  assert.equal(first.authorId, 'alice');
  const listed = await guest.comments.list(target);
  assert.equal(listed.length, 1);

  for (let i = 0; i < 4; i += 1) await alice.comments.add(target, `Comment ${i}`);
  await assert.rejects(() => alice.comments.add(target, 'One too many'), (e) => e.code === 'rate-limited');
  assert.equal((await guest.comments.list(target)).length, 5);
});

test('comments: only the author deletes; reports are stored for moderators', async () => {
  const world = createSocialWorld();
  const target = { type: 'playlist', id: 'pl-1' };
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');
  const comment = await alice.comments.add(target, 'Hello playlist');
  await assert.rejects(() => bob.comments.remove(comment), (e) => e.code === 'forbidden');

  const guest = world.user('guest_1', 'Guest', { isGuest: true });
  await assert.rejects(() => guest.comments.report(comment, 'spam'), (e) => e.code === 'auth-required');
  await bob.comments.report(comment, 'spam');

  await alice.comments.remove(comment);
  assert.deepEqual(await bob.comments.list(target), []);
});
