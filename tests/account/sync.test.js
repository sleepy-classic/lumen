import test from 'node:test';
import assert from 'node:assert/strict';

import { createMemoryStorage } from '../../src/features/account/core/storage.js';
import {
  createEmptySnapshot,
  createLibraryAdapter,
  createLocalRemote,
  createSyncEngine,
  mergeSnapshots,
  sanitizeSnapshot,
} from '../../src/features/account/core/sync.js';

const local = (playlists, extra = {}) => ({
  version: 1,
  playlists,
  favorites: [],
  preferences: null,
  updatedAt: 10,
  ...extra,
});

test('merge: keeps local-only and remote-only playlists and picks the newest change', () => {
  const localSnap = local([
    { id: 'a', title: 'Local only', trackIds: ['t1'], updatedAt: 10 },
    { id: 'b', title: 'Old title', trackIds: ['t2'], updatedAt: 5 },
    { id: 'c', title: 'Kept local', trackIds: ['t3'], updatedAt: 20 },
  ]);
  const remoteSnap = local(
    [
      { id: 'b', title: 'New title', trackIds: ['t2', 't9'], updatedAt: 15 },
      { id: 'c', title: 'Stale remote', trackIds: [], updatedAt: 4 },
      { id: 'd', title: 'Remote only', trackIds: ['t4'], updatedAt: 8 },
    ],
    { updatedAt: 30 },
  );
  const merged = mergeSnapshots(localSnap, remoteSnap);
  const byId = Object.fromEntries(merged.playlists.map((p) => [p.id, p.title]));
  assert.deepEqual(byId, {
    a: 'Local only',
    b: 'New title',
    c: 'Kept local',
    d: 'Remote only',
  });
  assert.equal(merged.updatedAt, 30);
});

test('merge: tombstones win when newer and never come back from a stale remote', () => {
  const localSnap = local([{ id: 'x', title: 'Gone', trackIds: [], updatedAt: 50, deleted: true }]);
  const remoteSnap = local([{ id: 'x', title: 'Still there', trackIds: ['t'], updatedAt: 40 }]);
  const merged = mergeSnapshots(localSnap, remoteSnap);
  assert.equal(merged.playlists.length, 1);
  assert.equal(merged.playlists[0].deleted, true);
});

test('merge: preferences use newest updatedAt; favourites merge by track id', () => {
  const localSnap = {
    ...createEmptySnapshot(),
    favorites: [
      { trackId: 't1', updatedAt: 5 },
      { trackId: 't2', updatedAt: 9, deleted: true },
    ],
    preferences: { value: { language: 'en', explicitFilter: 'all', privateSession: false, notifications: {} }, updatedAt: 100 },
  };
  const remoteSnap = {
    ...createEmptySnapshot(),
    favorites: [
      { trackId: 't1', updatedAt: 2, deleted: true },
      { trackId: 't3', updatedAt: 6 },
    ],
    preferences: { value: { language: 'de', explicitFilter: 'clean', privateSession: false, notifications: {} }, updatedAt: 200 },
  };
  const merged = mergeSnapshots(localSnap, remoteSnap);
  assert.equal(merged.preferences.value.language, 'de');
  assert.equal(merged.preferences.value.explicitFilter, 'clean');
  const favorites = Object.fromEntries(merged.favorites.map((f) => [f.trackId, f.deleted === true]));
  assert.deepEqual(favorites, { t1: false, t2: true, t3: false });
});

test('sanitizeSnapshot survives null, garbage and bad item shapes', () => {
  assert.deepEqual(sanitizeSnapshot(null), createEmptySnapshot());
  const clean = sanitizeSnapshot({
    playlists: [null, { id: 5 }, { id: 'ok', title: 7, trackIds: ['a', 3, 'b'], updatedAt: 'x' }],
    favorites: 'nope',
    updatedAt: -4,
  });
  assert.equal(clean.playlists.length, 1);
  assert.deepEqual(clean.playlists[0], { id: 'ok', title: '', trackIds: ['a', 'b'], updatedAt: 0 });
  assert.equal(clean.updatedAt, 0);
});

test('sync engine: guest stays local-only and never calls the remote', async () => {
  const storage = createMemoryStorage();
  const adapter = createLibraryAdapter(storage);
  let pullCalls = 0;
  const engine = createSyncEngine({
    adapter,
    storage,
    autoSync: false,
    getSession: async () => null,
    remote: {
      async pull() {
        pullCalls += 1;
        return null;
      },
      async push() {
        pullCalls += 1;
      },
    },
  });
  const status = await engine.sync();
  assert.equal(status.state, 'local-only');
  assert.equal(status.reason, 'guest');
  assert.equal(pullCalls, 0);
});

test('sync engine: offline degrades to local-only', async () => {
  const engine = createSyncEngine({
    adapter: createLibraryAdapter(createMemoryStorage()),
    autoSync: false,
    online: () => false,
    getSession: async () => ({ userId: 'u1', accessToken: 'tok' }),
    remote: {
      async pull() {
        throw new Error('should not be called');
      },
      async push() {},
    },
  });
  const status = await engine.sync();
  assert.equal(status.state, 'local-only');
  assert.equal(status.reason, 'offline');
});

test('sync engine: pushes local data on first sync, then merges remote data', async () => {
  const storage = createMemoryStorage();
  const adapter = createLibraryAdapter(storage);
  const remoteStorage = createMemoryStorage();
  const remote = createLocalRemote(remoteStorage);
  adapter.write({
    ...createEmptySnapshot(),
    playlists: [{ id: 'local-1', title: 'Mine', trackIds: ['t1'], updatedAt: 100 }],
  });
  const engine = createSyncEngine({
    adapter,
    storage,
    autoSync: false,
    now: () => 500,
    getSession: async () => ({ userId: 'u1', accessToken: 'tok' }),
    remote,
  });
  const first = await engine.sync();
  assert.equal(first.state, 'synced');
  assert.equal(first.pending, false);
  assert.equal(first.lastSyncAt, 500);
  const pushed = await remote.pull('u1');
  assert.equal(pushed.playlists[0].title, 'Mine');

  // Another device adds a playlist on the "server".
  await remote.push('u1', {
    ...pushed,
    playlists: [...pushed.playlists, { id: 'remote-1', title: 'Theirs', trackIds: [], updatedAt: 600 }],
  });
  const second = await engine.sync();
  assert.equal(second.state, 'synced');
  const merged = adapter.read();
  assert.deepEqual(merged.playlists.map((p) => p.id).sort(), ['local-1', 'remote-1']);
});

test('sync engine: a failed push keeps local data and reports an error', async () => {
  const storage = createMemoryStorage();
  const adapter = createLibraryAdapter(storage);
  adapter.write({
    ...createEmptySnapshot(),
    playlists: [{ id: 'keep-me', title: 'Keep', trackIds: [], updatedAt: 1 }],
  });
  const engine = createSyncEngine({
    adapter,
    storage,
    autoSync: false,
    getSession: async () => ({ userId: 'u1', accessToken: 'tok' }),
    remote: {
      async pull() {
        return { ...createEmptySnapshot(), playlists: [{ id: 'other', title: 'Other', trackIds: [], updatedAt: 2 }] };
      },
      async push() {
        throw new Error('offline');
      },
    },
  });
  const status = await engine.sync();
  assert.equal(status.state, 'error');
  assert.equal(status.pending, true);
  const ids = adapter.read().playlists.map((p) => p.id).sort();
  assert.deepEqual(ids, ['keep-me', 'other']);
});

test('sync engine: markLocalChange sets pending and does not sync in guest mode', async () => {
  let calls = 0;
  const engine = createSyncEngine({
    adapter: createLibraryAdapter(createMemoryStorage()),
    autoSync: false,
    getSession: async () => {
      calls += 1;
      return null;
    },
    remote: {
      async pull() {
        return null;
      },
      async push() {},
    },
  });
  engine.markLocalChange();
  assert.equal(engine.getStatus().pending, true);
  assert.equal(calls, 0);
});
