// Identity for the social area: the signed-in account when there is one, a
// local guest identity otherwise. The guest identity never leaves the device.

import { readJson, writeJson, randomId } from '../../account/core/storage.js';

const GUEST_KEY = 'lumen.social.guest';

/**
 * @param {{ account: ReturnType<typeof import('../../account/core/account.js').createAccountService>, storage: Storage }} options
 */
export function createIdentityProvider(options) {
  const account = options.account;
  const storage = options.storage;

  /** @returns {{ id: string, displayName: string, isGuest: boolean }} */
  function current() {
    const state = account.getState();
    if (!state.isGuest && state.user) {
      const name = state.profile.displayName || state.user.email.split('@')[0] || 'Listener';
      return { id: state.user.id, displayName: name, isGuest: false };
    }
    let guest = readJson(storage, GUEST_KEY, null);
    if (!guest || typeof guest.id !== 'string') {
      guest = { id: randomId('guest'), displayName: '' };
      writeJson(storage, GUEST_KEY, guest);
    }
    return { id: guest.id, displayName: guest.displayName || 'Guest', isGuest: true };
  }

  return {
    current,
    /** @param {string} name */
    setGuestName(name) {
      const guest = readJson(storage, GUEST_KEY, null);
      if (!guest || typeof guest.id !== 'string') return;
      writeJson(storage, GUEST_KEY, { ...guest, displayName: String(name || '').trim().slice(0, 40) });
    },
  };
}
