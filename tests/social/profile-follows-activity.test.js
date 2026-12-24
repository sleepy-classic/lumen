import test from 'node:test';
import assert from 'node:assert/strict';

import { createSocialWorld } from './helpers.js';
import { isPlayingNow } from '../../src/features/social/core/activity.js';

test('profile: validation rejects bad handle, name and bio', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  await assert.rejects(() => alice.profile.saveMine({ handle: 'ab', displayName: 'Alice' }), (e) => e.code === 'invalid-handle');
  await assert.rejects(() => alice.profile.saveMine({ handle: 'Has Space', displayName: 'Alice' }), (e) => e.code === 'invalid-handle');
  await assert.rejects(() => alice.profile.saveMine({ handle: 'alice', displayName: '   ' }), (e) => e.code === 'invalid-name');
  await assert.rejects(() => alice.profile.saveMine({ handle: 'alice', displayName: 'Alice', bio: 'x'.repeat(121) }), (e) => e.code === 'invalid-bio');
});

test('profile: sharing flags default to off, handle is unique, search works', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');

  const saved = await alice.profile.saveMine({ handle: 'Alice_Music', displayName: 'Alice', bio: 'Hi' });
  assert.equal(saved.handle, 'alice_music');
  assert.equal(saved.shareActivity, false);
  assert.equal(saved.shareTaste, false);

  await assert.rejects(() => bob.profile.saveMine({ handle: 'alice_music', displayName: 'Bob' }), (e) => e.code === 'handle-taken');
  const bobSaved = await bob.profile.saveMine({ handle: 'bob', displayName: 'Bob Builder' });

  const byHandle = await bob.profile.search('ALICE');
  assert.deepEqual(byHandle.map((p) => p.id), ['alice']);
  const byName = await bob.profile.search('builder');
  assert.deepEqual(byName.map((p) => p.id), ['bob']);
  assert.deepEqual(await bob.profile.search('zzz'), []);
  assert.equal(bobSaved.shareActivity, false);
});

test('follows: follow, unfollow, no self follow, profile list', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');
  await alice.profile.saveMine({ handle: 'alice', displayName: 'Alice' });
  await bob.profile.saveMine({ handle: 'bob', displayName: 'Bob' });

  await assert.rejects(() => bob.follows.follow('bob'), (e) => e.code === 'self-follow');
  await bob.follows.follow('alice');
  assert.deepEqual(await bob.follows.listFollowing(), ['alice']);
  assert.equal(await bob.follows.isFollowing('alice'), true);
  const profiles = await bob.follows.listProfiles();
  assert.equal(profiles[0].handle, 'alice');
  assert.deepEqual(await alice.follows.listFollowing(), []);

  await bob.follows.unfollow('alice');
  assert.deepEqual(await bob.follows.listFollowing(), []);
  assert.equal(await bob.follows.isFollowing('alice'), false);
});

test('activity: shared only after opt-in, only for followers, paused in private session', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');
  const charlie = world.user('charlie', 'Charlie');
  await alice.profile.saveMine({ handle: 'alice', displayName: 'Alice' });
  await bob.profile.saveMine({ handle: 'bob', displayName: 'Bob' });
  await charlie.profile.saveMine({ handle: 'charlie', displayName: 'Charlie' });
  await bob.follows.follow('alice');
  await charlie.follows.follow('alice');

  const track = { id: 't1', title: 'Morning Light', artist: 'The Free Ones', licence: 'CC BY 4.0' };

  // Sharing is off by default: nothing is published.
  const off = await alice.activity.publishPlayed(track);
  assert.deepEqual(off, { shared: false, reason: 'off' });
  assert.deepEqual(await bob.activity.feed(), []);

  // Turn sharing on.
  await alice.profile.setSharing({ shareActivity: true });
  const shared = await alice.activity.publishPlayed(track);
  assert.equal(shared.shared, true);

  const feed = await bob.activity.feed();
  assert.equal(feed.length, 1);
  assert.equal(feed[0].displayName, 'Alice');
  assert.equal(feed[0].track.title, 'Morning Light');
  assert.equal(feed[0].track.licence, 'CC BY 4.0');
  assert.equal((await charlie.activity.feed()).length, 1);

  // People who do not follow Alice see nothing.
  const dave = world.user('dave', 'Dave');
  await dave.profile.saveMine({ handle: 'dave', displayName: 'Dave' });
  assert.deepEqual(await dave.activity.feed(), []);

  // Private session: nothing new is shared, and syncWithPrivacy removes the old track.
  alice.account.private = true;
  assert.deepEqual(await alice.activity.publishPlayed(track), { shared: false, reason: 'private' });
  await alice.activity.syncWithPrivacy(true);
  assert.deepEqual(await bob.activity.feed(), []);
  alice.account.private = false;

  // Sharing again, then turning sharing off removes the track.
  await alice.activity.publishPlayed(track);
  assert.equal((await bob.activity.feed()).length, 1);
  await alice.profile.setSharing({ shareActivity: false });
  assert.deepEqual(await bob.activity.feed(), []);
});

test('activity: guests never share', async () => {
  const world = createSocialWorld();
  const guest = world.user('guest_1', 'Guest', { isGuest: true });
  const result = await guest.activity.publishPlayed({ id: 't1', title: 'X', artist: 'Y' });
  assert.deepEqual(result, { shared: false, reason: 'guest' });
});

test('isPlayingNow only counts recent plays inside the window', () => {
  const now = 10_000_000;
  assert.equal(isPlayingNow(now - 1000, now), true);
  assert.equal(isPlayingNow(now - 11 * 60 * 1000, now), false);
  assert.equal(isPlayingNow(now + 5000, now), false);
});
