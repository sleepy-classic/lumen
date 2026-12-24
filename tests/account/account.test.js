import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAccountArea,
  createAccountService,
  createDemoAuth,
  createLocalRemote,
  createMemoryStorage,
  AccountError,
} from '../../src/features/account/index.js';

/**
 * Build two devices that share one demo auth database and one fake remote.
 */
function makeWorld() {
  let clock = 1_000_000;
  const now = () => (clock += 1000);
  const accountsStorage = createMemoryStorage();
  const remoteStorage = createMemoryStorage();
  const auth = createDemoAuth({ storage: accountsStorage, now });
  const makeDevice = () =>
    createAccountArea({
      storage: createMemoryStorage(),
      sessionStorage: createMemoryStorage(),
      auth,
      remote: createLocalRemote(remoteStorage, { now }),
      autoSync: false,
      now,
    });
  return { now, remoteStorage, auth, deviceA: makeDevice(), deviceB: makeDevice() };
}

test('guest mode is the default and needs no account', async () => {
  const { deviceA } = makeWorld();
  const state = await deviceA.account.init();
  assert.equal(state.mode, 'guest');
  assert.equal(state.isGuest, true);
  assert.equal(state.user, null);
  assert.equal(state.sync.state, 'local-only');
  assert.equal(deviceA.account.isPrivateSession(), false);
});

test('sign up validates email and password', async () => {
  const { deviceA } = makeWorld();
  await deviceA.account.init();
  await assert.rejects(() => deviceA.account.signUp('not-an-email', 'longenough'), (error) => {
    assert.ok(error instanceof AccountError);
    assert.equal(error.code, 'invalid-email');
    return true;
  });
  await assert.rejects(() => deviceA.account.signUp('a@b.co', 'short'), (error) => error.code === 'weak-password');
});

test('sign up, sign out and sign in again; local library stays on the device', async () => {
  const { deviceA } = makeWorld();
  await deviceA.account.init();
  deviceA.adapter.write({
    version: 1,
    playlists: [{ id: 'p1', title: 'Lo-fi study', trackIds: ['t1'], updatedAt: 5 }],
    favorites: [],
    preferences: null,
    updatedAt: 5,
  });
  const result = await deviceA.account.signUp('Alice@Example.com', 'correct horse');
  assert.equal(result.needsConfirmation, false);
  assert.equal(deviceA.account.getState().mode, 'account');
  assert.equal(deviceA.account.getState().user.email, 'alice@example.com');
  assert.equal(deviceA.account.getState().sync.state, 'synced');

  await deviceA.account.signOut();
  assert.equal(deviceA.account.getState().mode, 'guest');
  assert.equal(deviceA.adapter.read().playlists[0].title, 'Lo-fi study');

  // A wrong password is rejected, the right one signs in.
  await assert.rejects(() => deviceA.account.signIn('alice@example.com', 'wrong password'), (error) => error.code === 'invalid-credentials');
  await deviceA.account.signIn('alice@example.com', 'correct horse');
  assert.equal(deviceA.account.getState().mode, 'account');
  assert.equal(deviceA.adapter.read().playlists.length, 1);
});

test('duplicate email is refused', async () => {
  const { deviceA, deviceB } = makeWorld();
  await deviceA.account.init();
  await deviceB.account.init();
  await deviceA.account.signUp('same@example.com', 'password1');
  await assert.rejects(() => deviceB.account.signUp('same@example.com', 'password2'), (error) => error.code === 'email-taken');
});

test('display name is per identity and survives sign in', async () => {
  const { deviceA } = makeWorld();
  await deviceA.account.init();
  deviceA.account.updateProfile({ displayName: 'Guest Name' });
  assert.equal(deviceA.account.getState().profile.displayName, 'Guest Name');
  await deviceA.account.signUp('name@example.com', 'password1');
  assert.equal(deviceA.account.getState().profile.displayName, 'Guest Name');
  deviceA.account.updateProfile({ displayName: '  New Name  ' });
  assert.equal(deviceA.account.getState().profile.displayName, 'New Name');
});

test('settings persist, validate and change the i18n locale', async () => {
  const { deviceA } = makeWorld();
  await deviceA.account.init();
  const next = deviceA.account.updateSettings({
    language: 'de',
    explicitFilter: 'clean',
    privateSession: true,
    notifications: { friendActivity: true },
  });
  assert.equal(next.language, 'de');
  assert.equal(next.explicitFilter, 'clean');
  assert.equal(next.privateSession, true);
  assert.equal(next.notifications.friendActivity, true);
  assert.equal(next.notifications.newFollower, true);
  assert.equal(deviceA.i18n.getLocale(), 'de');
  assert.equal(deviceA.account.isPrivateSession(), true);
  assert.equal(deviceA.i18n.t('settings.private'), 'Private Sitzung');
});

test('sync across two devices merges playlists and settings without losing local data', async () => {
  const { deviceA, deviceB, now } = makeWorld();
  await deviceA.account.init();
  await deviceB.account.init();

  await deviceA.account.signUp('sync@example.com', 'password1');
  const aState = deviceA.account.getState();
  // Device A already had a local playlist and a newer local setting.
  const snapA = deviceA.adapter.read();
  snapA.playlists.push({ id: 'only-a', title: 'From A', trackIds: ['t1'], updatedAt: 100 });
  snapA.updatedAt = 100;
  deviceA.adapter.write(snapA);
  deviceA.account.updateSettings({ explicitFilter: 'clean' });
  await deviceA.account.syncNow();

  await deviceB.account.signIn('sync@example.com', 'password1');
  assert.equal(deviceB.account.getSettings().explicitFilter, 'clean');
  assert.deepEqual(deviceB.adapter.read().playlists.map((p) => p.id), ['only-a']);

  // Device B adds its own playlist and switches the language.
  const snapB = deviceB.adapter.read();
  snapB.playlists.push({ id: 'only-b', title: 'From B', trackIds: ['t2'], updatedAt: 500 });
  snapB.updatedAt = 500;
  deviceB.adapter.write(snapB);
  deviceB.account.updateSettings({ language: 'de' });
  await deviceB.account.syncNow();

  // Device A has a newer playlist change that must survive the merge.
  const snapA2 = deviceA.adapter.read();
  snapA2.playlists = snapA2.playlists.map((p) => (p.id === 'only-a' ? { ...p, title: 'From A v2', updatedAt: 900 } : p));
  snapA2.updatedAt = 900;
  deviceA.adapter.write(snapA2);
  await deviceA.account.syncNow();

  const merged = deviceA.adapter.read();
  const byId = Object.fromEntries(merged.playlists.map((p) => [p.id, p.title]));
  assert.deepEqual(byId, { 'only-a': 'From A v2', 'only-b': 'From B' });
  // B's newer language setting wins on A.
  assert.equal(deviceA.account.getSettings().language, 'de');
  assert.equal(deviceA.i18n.getLocale(), 'de');
  // B adopted A's explicit filter when it signed in, so it is still "clean" after the merge.
  assert.equal(deviceA.account.getSettings().explicitFilter, 'clean');
  // B pulls A's newer playlist on its next sync.
  await deviceB.account.syncNow();
  assert.equal(deviceB.adapter.read().playlists.find((p) => p.id === 'only-a').title, 'From A v2');
  assert.equal(typeof now(), 'number');
});

test('an expired access token is refreshed before sync', async () => {
  let refreshes = 0;
  let clock = 10_000;
  const storage = createMemoryStorage();
  const sessionStorage = createMemoryStorage();
  const auth = {
    kind: 'custom',
    async signUp() {
      return { session: null };
    },
    async signIn() {
      return {
        session: { accessToken: 'old-token', refreshToken: 'r1', expiresAt: clock + 120_000, user: { id: 'u1', email: 'x@y.co' } },
      };
    },
    async refresh(session) {
      refreshes += 1;
      return { accessToken: 'new-token', refreshToken: 'r2', expiresAt: clock + 3_600_000, user: session.user };
    },
    async signOut() {},
  };
  const seenTokens = [];
  const area = createAccountArea({
    storage,
    sessionStorage,
    auth,
    autoSync: false,
    now: () => clock,
    remote: {
      async pull(userId, token) {
        seenTokens.push(token);
        return null;
      },
      async push(userId, snapshot, token) {
        seenTokens.push(token);
      },
    },
  });
  await area.account.init();
  await area.account.signIn('x@y.co', 'password1');
  clock += 120_000; // token is inside the 60 second refresh window
  await area.account.syncNow();
  assert.equal(refreshes, 1);
  // Sign-in synced once with the first token; the later sync used the refreshed token.
  assert.deepEqual(seenTokens, ['old-token', 'old-token', 'new-token', 'new-token']);
});

test('sync is local-only without an auth adapter, and sign-up reports unavailability', async () => {
  const storage = createMemoryStorage();
  const service = createAccountService({ storage, auth: null, sync: null, now: () => 1 });
  await service.init();
  assert.equal(service.getState().mode, 'guest');
  await assert.rejects(() => service.signUp('a@b.co', 'password1'), (error) => error.code === 'unavailable');
  await assert.rejects(() => service.signIn('a@b.co', 'password1'), (error) => error.code === 'unavailable');
});
