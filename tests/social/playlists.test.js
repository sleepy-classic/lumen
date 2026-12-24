import test from 'node:test';
import assert from 'node:assert/strict';

import { createSocialWorld } from './helpers.js';
import {
  decodePlaylistCode,
  encodePlaylistCode,
  parseShareInput,
} from '../../src/features/social/core/playlists.js';

test('playlist code: round trip with UTF-8 text', () => {
  const code = encodePlaylistCode({ title: 'Gute Nacht – Lieder', description: 'Ruhig', ownerName: 'Jörg', trackIds: ['a', 'b'] });
  const decoded = decodePlaylistCode(code);
  assert.deepEqual(decoded, {
    title: 'Gute Nacht – Lieder',
    description: 'Ruhig',
    ownerName: 'Jörg',
    trackIds: ['a', 'b'],
  });
  assert.equal(decodePlaylistCode('not-base64-json'), null);
  assert.equal(decodePlaylistCode(encodePlaylistCode({ title: 'x', trackIds: [] }).slice(0, -3)), null);
});

test('parseShareInput reads hash links, query links, raw codes and rejects junk', () => {
  const code = encodePlaylistCode({ title: 'Study', trackIds: ['t1'] });
  assert.deepEqual(parseShareInput(`https://lumen.test/#/playlist/local:${code}`), {
    kind: 'local',
    playlist: { title: 'Study', description: '', ownerName: '', trackIds: ['t1'] },
  });
  assert.deepEqual(parseShareInput(`local:${code}`), {
    kind: 'local',
    playlist: { title: 'Study', description: '', ownerName: '', trackIds: ['t1'] },
  });
  assert.deepEqual(parseShareInput('https://lumen.test/#/playlist/abcd2345'), { kind: 'remote', shareId: 'abcd2345' });
  assert.deepEqual(parseShareInput('https://lumen.test/?playlist=abcd2345'), { kind: 'remote', shareId: 'abcd2345' });
  assert.deepEqual(parseShareInput('abcd2345'), { kind: 'remote', shareId: 'abcd2345' });
  assert.equal(parseShareInput(''), null);
  assert.equal(parseShareInput('hello world'), null);
  assert.equal(parseShareInput('local:broken'), null);
});

test('guest playlist: share link carries the playlist, no account needed', async () => {
  const world = createSocialWorld();
  const guest = world.user('guest_1', 'Guest', { isGuest: true });
  await assert.rejects(() => guest.playlists.create({ title: '  ' }), (e) => e.code === 'invalid-title');

  const { playlist, synced } = await guest.playlists.create({ title: 'Kitchen', description: 'Morning', trackIds: ['t1'] });
  assert.equal(synced, false);
  await guest.playlists.addTrack(playlist.id, 't2');
  await guest.playlists.addTrack(playlist.id, 't2');
  const listed = await guest.playlists.list();
  assert.equal(listed.length, 1);
  assert.deepEqual(listed[0].trackIds, ['t1', 't2']);

  const link = await guest.playlists.linkFor(playlist.id);
  assert.match(link, /^https:\/\/lumen\.test\/#\/playlist\/local:/);

  const receiver = world.user('guest_2', 'Other guest', { isGuest: true });
  const opened = await receiver.playlists.openShare(link);
  assert.equal(opened.local, true);
  assert.equal(opened.playlist.title, 'Kitchen');
  assert.deepEqual(opened.playlist.trackIds, ['t1', 't2']);
});

test('signed-in playlist: updates reach people who open the link', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');
  const { playlist, synced } = await alice.playlists.create({ title: 'Focus', trackIds: ['t1'] });
  assert.equal(synced, true);
  const link = await alice.playlists.linkFor(playlist.id);
  assert.equal(link, `https://lumen.test/#/playlist/${playlist.shareId}`);

  const opened = await bob.playlists.openShare(link);
  assert.equal(opened.local, false);
  assert.equal(opened.playlist.title, 'Focus');

  await alice.playlists.update(playlist.id, { title: 'Deep Focus' });
  await alice.playlists.addTrack(playlist.id, 't9');
  const again = await bob.playlists.openShare(link);
  assert.equal(again.playlist.title, 'Deep Focus');
  assert.deepEqual(again.playlist.trackIds, ['t1', 't9']);
});

test('removed playlist: gone from list and unknown by link, tombstone kept locally', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  const bob = world.user('bob', 'Bob');
  const { playlist } = await alice.playlists.create({ title: 'Temp', trackIds: [] });
  const link = await alice.playlists.linkFor(playlist.id);
  await alice.playlists.remove(playlist.id);
  assert.deepEqual(await alice.playlists.list(), []);
  await assert.rejects(() => bob.playlists.openShare(link), (e) => e.code === 'not-found');
  await assert.rejects(() => alice.playlists.linkFor(playlist.id), (e) => e.code === 'not-found');
  await assert.rejects(() => bob.playlists.openShare('nonsense!!'), (e) => e.code === 'invalid-link');
});

test('import to library adds once and never duplicates the same tracks', async () => {
  const world = createSocialWorld();
  const bob = world.user('bob', 'Bob');
  const shared = { title: 'Shared mix', trackIds: ['t1', 't2'] };
  const id = await bob.playlists.importToLibrary(shared);
  const again = await bob.playlists.importToLibrary({ title: 'Shared mix', trackIds: ['t1', 't2'] });
  assert.equal(again, id);
  const snapshot = bob.library.read();
  assert.equal(snapshot.playlists.length, 1);
  assert.deepEqual(snapshot.playlists[0].trackIds, ['t1', 't2']);
  assert.equal(bob.libraryChanges(), 1);
});

test('local playlists survive a backend outage', async () => {
  const world = createSocialWorld();
  const alice = world.user('alice', 'Alice');
  await alice.playlists.create({ title: 'Offline safe', trackIds: ['t1'] });
  const original = world.backend.putPlaylist;
  world.backend.putPlaylist = async () => {
    throw new Error('offline');
  };
  const { synced } = await alice.playlists.update((await alice.playlists.list())[0].id, { title: 'Still local' });
  world.backend.putPlaylist = original;
  assert.equal(synced, false);
  const list = await alice.playlists.list();
  assert.equal(list[0].title, 'Still local');
});
