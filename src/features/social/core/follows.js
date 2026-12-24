// Follow friends (feature 67). One-way follow. No contact upload: people are
// found by handle or display name only.

import { readJson, writeJson } from '../../account/core/storage.js';

/**
 * @param {{ backend: any, identity: { current: () => { id: string, isGuest: boolean } }, storage: Storage }} options
 */
export function createFollowService(options) {
  const backend = options.backend;
  const identity = options.identity;
  const storage = options.storage;

  /** @param {string} id */
  const cacheKey = (id) => `lumen.social.follows.${id}`;

  function readCache() {
    const cached = readJson(storage, cacheKey(identity.current().id), []);
    return Array.isArray(cached) ? cached.filter((/** @type {any} */ v) => typeof v === 'string') : [];
  }

  /** @param {string[]} ids */
  function writeCache(ids) {
    writeJson(storage, cacheKey(identity.current().id), ids);
  }

  async function refresh() {
    const ids = await backend.listFollowing(identity.current().id);
    writeCache(ids);
    return ids;
  }

  return {
    /** Following ids. Falls back to the local cache when the network fails. */
    async listFollowing() {
      try {
        return await refresh();
      } catch (error) {
        const cached = readCache();
        if (cached.length > 0 || identity.current().isGuest) return cached;
        throw error;
      }
    },

    /** @param {string} targetId */
    async follow(targetId) {
      const me = identity.current();
      await backend.follow(me.id, targetId);
      const previous = readCache();
      if (!previous.includes(targetId)) writeCache([...previous, targetId]);
    },

    /** @param {string} targetId */
    async unfollow(targetId) {
      const me = identity.current();
      await backend.unfollow(me.id, targetId);
      writeCache(readCache().filter((id) => id !== targetId));
    },

    /** @param {string} targetId */
    async isFollowing(targetId) {
      try {
        return (await refresh()).includes(targetId);
      } catch {
        return readCache().includes(targetId);
      }
    },

    /** Profiles of the people I follow. Missing profiles (deleted) are skipped. */
    async listProfiles() {
      const ids = await this.listFollowing();
      const profiles = await Promise.all(ids.map((/** @type {string} */ id) => backend.getProfile(id).catch(() => null)));
      return profiles.filter(Boolean);
    },
  };
}
