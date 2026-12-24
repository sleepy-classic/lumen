import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createAccountArea,
  createMemoryStorage,
  createDemoAuth,
} from '../../src/features/account/index.js';
import {
  createSocialArea,
  createPlaybackBridge,
  createLocalBackend,
} from '../../src/features/social/index.js';

test('integration: guest profile and playlist work, comments and follows need a real sign-in', async () => {
  const serverStorage = createMemoryStorage();
  const accountsStorage = createMemoryStorage();
  const now = () => 5_000_000;
  const auth = createDemoAuth({ storage: accountsStorage, now });
  const backend = createLocalBackend({ storage: serverStorage, now });

  const accountArea = createAccountArea({ storage: createMemoryStorage(), sessionStorage: createMemoryStorage(), auth, now });
  await accountArea.account.init();
  const social = createSocialArea({ accountArea, backend, now, shareBase: () => 'https://lumen.test/' });

  const me = social.identity.current();
  assert.equal(me.isGuest, true);
  const saved = await social.profile.saveMine({ handle: 'guest_listener', displayName: 'Guest Listener' });
  assert.equal(saved.shareActivity, false);
  assert.equal(social.identity.current().displayName, 'Guest Listener');

  const { playlist } = await social.playlists.create({ title: 'Guest picks', trackIds: ['t1'] });
  const link = await social.playlists.linkFor(playlist.id);
  assert.match(link, /#\/playlist\/local:/);

  await assert.rejects(() => social.comments.add({ type: 'track', id: 't1' }, 'Hi'), (e) => e.code === 'auth-required');
  assert.deepEqual(await social.comments.list({ type: 'track', id: 't1' }), []);

  const bridge = createPlaybackBridge(social);
  assert.equal((await bridge.onTrackStart({ id: 't1', title: 'One', artist: 'A' })).shared, false);
  assert.equal(accountArea.account.getSettings().explicitFilter, 'all');
  assert.equal(bridge.isAllowed({ id: 'x', explicit: true }), true);
  accountArea.account.updateSettings({ explicitFilter: 'clean' });
  assert.equal(bridge.isAllowed({ id: 'x', explicit: true }), false);
  assert.equal(bridge.isAllowed({ id: 'y' }), true);
});
