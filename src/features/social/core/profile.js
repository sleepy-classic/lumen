// User profiles (feature 66). A profile is public on Lumen once saved while
// signed in. As a guest it stays on this device. Sharing flags start OFF.

import { createEmitter } from '../../account/core/emitter.js';
import {
  SocialError,
  validateBio,
  validateDisplayName,
  validateHandle,
} from './records.js';

export const ACCENTS = Object.freeze(['violet', 'teal', 'amber', 'rose', 'sky']);

/** @param {string} seed */
export function pickAccent(seed) {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return ACCENTS[hash % ACCENTS.length];
}

/**
 * @param {{ backend: any, identity: { current: () => { id: string, displayName: string, isGuest: boolean }, setGuestName: (name: string) => void }, now?: () => number }} options
 */
export function createProfileService(options) {
  const backend = options.backend;
  const identity = options.identity;
  const now = options.now || (() => Date.now());
  const emitter = createEmitter();

  return {
    /** @returns {Promise<any | null>} */
    async getMine() {
      return backend.getProfile(identity.current().id);
    },

    /** @param {string} userId */
    async get(userId) {
      return backend.getProfile(userId);
    },

    /** @param {string} query */
    async search(query) {
      return backend.searchProfiles(query);
    },

    /**
     * Validate and save the profile. Sharing flags keep their current value
     * unless given explicitly; both default to OFF for a new profile.
     * @param {{ handle?: string, displayName?: string, bio?: string, accent?: string, shareActivity?: boolean, shareTaste?: boolean }} input
     */
    async saveMine(input) {
      const me = identity.current();
      const handle = validateHandle(input.handle);
      if (!handle.ok) throw new SocialError('invalid-handle', 'Invalid handle.');
      const name = validateDisplayName(input.displayName);
      if (!name.ok) throw new SocialError('invalid-name', 'Invalid display name.');
      const bio = validateBio(input.bio);
      if (!bio.ok) throw new SocialError('invalid-bio', 'Bio is too long.');
      const existing = await backend.getProfile(me.id);
      const profile = {
        id: me.id,
        handle: handle.value,
        displayName: name.value,
        bio: bio.value,
        accent: ACCENTS.includes(input.accent || '') ? input.accent : existing?.accent || pickAccent(me.id),
        shareActivity: typeof input.shareActivity === 'boolean' ? input.shareActivity : existing?.shareActivity === true,
        shareTaste: typeof input.shareTaste === 'boolean' ? input.shareTaste : existing?.shareTaste === true,
        updatedAt: now(),
      };
      const saved = await backend.putProfile(profile);
      if (me.isGuest) identity.setGuestName(saved.displayName);
      emitter.emit(saved);
      return saved;
    },

    /**
     * Turn one sharing flag on or off. Turning a flag off also clears the
     * data that was shared under it.
     * @param {{ shareActivity?: boolean, shareTaste?: boolean }} flags
     */
    async setSharing(flags) {
      const me = identity.current();
      const existing = await backend.getProfile(me.id);
      if (!existing) throw new SocialError('no-profile', 'Save your profile first.');
      const next = { ...existing, updatedAt: now() };
      if (typeof flags.shareActivity === 'boolean') next.shareActivity = flags.shareActivity;
      if (typeof flags.shareTaste === 'boolean') next.shareTaste = flags.shareTaste;
      const saved = await backend.putProfile(next);
      if (flags.shareActivity === false) await backend.putActivity(me.id, null);
      if (flags.shareTaste === false) {
        await backend.putTaste(me.id, { topArtists: [], topTracks: [], plays: 0 });
      }
      emitter.emit(saved);
      return saved;
    },

    /** @param {(profile: any) => void} listener */
    onChange(listener) {
      return emitter.on(listener);
    },
  };
}
