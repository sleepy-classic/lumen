// Local-first sync for library playlists, favourites and preferences.
// Rules: local data is the source of truth on the device. Sync merges by
// newest change per item and never drops an item that only exists locally.

import { STORAGE_KEYS, readJson, writeJson } from './storage.js';
import { sanitizeSettings } from './settings.js';

/**
 * @typedef {Object} SyncPlaylist
 * @property {string} id
 * @property {string} title
 * @property {string[]} trackIds
 * @property {number} updatedAt
 * @property {boolean} [deleted]
 */

/**
 * @typedef {Object} SyncFavorite
 * @property {string} trackId
 * @property {number} updatedAt
 * @property {boolean} [deleted]
 */

/**
 * @typedef {Object} LibrarySnapshot
 * @property {1} version
 * @property {SyncPlaylist[]} playlists
 * @property {SyncFavorite[]} favorites
 * @property {{ value: import('./settings.js').Settings, updatedAt: number } | null} preferences
 * @property {number} updatedAt
 */

/** @param {any} value @returns {number} */
function timestamp(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** @returns {LibrarySnapshot} */
export function createEmptySnapshot() {
  return { version: 1, playlists: [], favorites: [], preferences: null, updatedAt: 0 };
}

/**
 * @param {any} input
 * @returns {SyncPlaylist[]}
 */
function sanitizePlaylists(input) {
  if (!Array.isArray(input)) return [];
  /** @type {Map<string, SyncPlaylist>} */
  const byId = new Map();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') continue;
    /** @type {SyncPlaylist} */
    const item = {
      id: raw.id,
      title: typeof raw.title === 'string' ? raw.title : '',
      trackIds: Array.isArray(raw.trackIds) ? raw.trackIds.filter((/** @type {any} */ id) => typeof id === 'string') : [],
      updatedAt: timestamp(raw.updatedAt),
      ...(raw.deleted === true ? { deleted: true } : {}),
    };
    const existing = byId.get(item.id);
    if (!existing || item.updatedAt >= existing.updatedAt) byId.set(item.id, item);
  }
  return [...byId.values()];
}

/**
 * @param {any} input
 * @returns {SyncFavorite[]}
 */
function sanitizeFavorites(input) {
  if (!Array.isArray(input)) return [];
  /** @type {Map<string, SyncFavorite>} */
  const byId = new Map();
  for (const raw of input) {
    if (!raw || typeof raw !== 'object' || typeof raw.trackId !== 'string' || raw.trackId === '') continue;
    /** @type {SyncFavorite} */
    const item = {
      trackId: raw.trackId,
      updatedAt: timestamp(raw.updatedAt),
      ...(raw.deleted === true ? { deleted: true } : {}),
    };
    const existing = byId.get(item.trackId);
    if (!existing || item.updatedAt >= existing.updatedAt) byId.set(item.trackId, item);
  }
  return [...byId.values()];
}

/**
 * Coerce any value (including null / remote JSON) into a valid snapshot.
 * @param {any} input
 * @returns {LibrarySnapshot}
 */
export function sanitizeSnapshot(input) {
  if (!input || typeof input !== 'object') return createEmptySnapshot();
  const rawPreferences = input.preferences;
  /** @type {LibrarySnapshot['preferences']} */
  let preferences = null;
  if (rawPreferences && typeof rawPreferences === 'object' && rawPreferences.value) {
    preferences = {
      value: sanitizeSettings(rawPreferences.value),
      updatedAt: typeof rawPreferences.updatedAt === 'number' ? rawPreferences.updatedAt : 0,
    };
  }
  return {
    version: 1,
    playlists: sanitizePlaylists(input.playlists),
    favorites: sanitizeFavorites(input.favorites),
    preferences,
    updatedAt: timestamp(input.updatedAt),
  };
}

/**
 * @template {{ id?: string, updatedAt: number }} T
 * @param {T[]} local
 * @param {T[]} remote
 * @param {(item: T) => string} keyOf
 * @returns {T[]}
 */
function mergeList(local, remote, keyOf) {
  /** @type {Map<string, any>} */
  const merged = new Map();
  for (const item of local) merged.set(keyOf(item), item);
  for (const item of remote) {
    const key = keyOf(item);
    const current = merged.get(key);
    if (!current || item.updatedAt > current.updatedAt) merged.set(key, item);
  }
  return [...merged.values()];
}

/**
 * Merge two snapshots. The newest change wins per item. Items that exist on
 * only one side are kept. Tombstones (deleted: true) travel like any item.
 * @param {LibrarySnapshot} local
 * @param {LibrarySnapshot} remote
 * @returns {LibrarySnapshot}
 */
export function mergeSnapshots(local, remote) {
  const a = sanitizeSnapshot(local);
  const b = sanitizeSnapshot(remote);
  const playlists = mergeList(a.playlists, b.playlists, (item) => item.id);
  const favorites = mergeList(a.favorites, b.favorites, (item) => item.trackId);
  /** @type {LibrarySnapshot['preferences']} */
  let preferences = a.preferences;
  if (b.preferences && (!preferences || b.preferences.updatedAt > preferences.updatedAt)) {
    preferences = b.preferences;
  }
  let updatedAt = Math.max(a.updatedAt, b.updatedAt);
  for (const item of [...playlists, ...favorites]) updatedAt = Math.max(updatedAt, item.updatedAt);
  if (preferences) updatedAt = Math.max(updatedAt, preferences.updatedAt);
  return { version: 1, playlists, favorites, preferences, updatedAt };
}

/**
 * Local library adapter. The shell may pass a different key or its own
 * adapter with the same { read, write } shape.
 * @param {Storage} storage
 * @param {string} [key]
 */
export function createLibraryAdapter(storage, key = STORAGE_KEYS.library) {
  return {
    /** @returns {LibrarySnapshot} */
    read() {
      return sanitizeSnapshot(readJson(storage, key, null));
    },
    /** @param {LibrarySnapshot} snapshot */
    write(snapshot) {
      return writeJson(storage, key, sanitizeSnapshot(snapshot));
    },
  };
}

/**
 * Demo / test remote that keeps "server" data in a Storage object.
 * @param {Storage} storage
 * @param {{ now?: () => number }} [options]
 */
export function createLocalRemote(storage, options = {}) {
  const now = options.now || (() => Date.now());
  /** @param {string} userId */
  const remoteKey = (userId) => `lumen.demo.remote.library.${userId}`;
  return {
    /** @param {string} userId */
    async pull(userId) {
      return readJson(storage, remoteKey(userId), null);
    },
    /** @param {string} userId @param {LibrarySnapshot} snapshot */
    async push(userId, snapshot) {
      writeJson(storage, remoteKey(userId), { ...sanitizeSnapshot(snapshot), updatedAt: now() });
      return true;
    },
  };
}

/**
 * Supabase remote for table lumen_user_library (RLS: auth.uid() = user_id).
 * @param {ReturnType<typeof import('./supabase.js').createSupabaseClient>} client
 * @param {{ now?: () => number }} [options]
 */
export function createSupabaseRemote(client, options = {}) {
  const now = options.now || (() => Date.now());
  return {
    /** @param {string} userId @param {string} accessToken */
    async pull(userId, accessToken) {
      const rows = await client.select('lumen_user_library', { user_id: `eq.${userId}`, select: 'data' }, { accessToken });
      return Array.isArray(rows) && rows[0] ? rows[0].data : null;
    },
    /** @param {string} userId @param {LibrarySnapshot} snapshot @param {string} accessToken */
    async push(userId, snapshot, accessToken) {
      await client.upsert(
        'lumen_user_library',
        { user_id: userId, data: sanitizeSnapshot(snapshot), updated_at: new Date(now()).toISOString() },
        { accessToken, onConflict: 'user_id' },
      );
      return true;
    },
  };
}

/**
 * @typedef {Object} SyncStatus
 * @property {'local-only' | 'syncing' | 'synced' | 'error'} state
 * @property {'guest' | 'offline' | 'network' | null} reason
 * @property {number} lastSyncAt
 * @property {boolean} pending
 */

/**
 * @param {Object} options
 * @param {{ read: () => LibrarySnapshot, write: (snapshot: LibrarySnapshot) => boolean }} options.adapter
 * @param {{ pull: (userId: string, accessToken: string) => Promise<any>, push: (userId: string, snapshot: LibrarySnapshot, accessToken: string) => Promise<any> }} options.remote
 * @param {() => Promise<{ userId: string, accessToken: string } | null>} options.getSession
 * @param {Storage} [options.storage]
 * @param {() => number} [options.now]
 * @param {() => boolean} [options.online]
 * @param {boolean} [options.autoSync]
 * @param {number} [options.autoDelayMs]
 * @param {(status: SyncStatus) => void} [options.onStatus]
 */
export function createSyncEngine(options) {
  const { adapter, remote, getSession } = options;
  const storage = options.storage || null;
  const now = options.now || (() => Date.now());
  const online = options.online || (() => (globalThis.navigator ? globalThis.navigator.onLine !== false : true));
  const autoSync = options.autoSync !== false;
  const autoDelayMs = options.autoDelayMs ?? 800;
  const onStatus = options.onStatus || (() => {});
  const meta = storage ? readJson(storage, STORAGE_KEYS.syncMeta, { lastSyncAt: 0 }) : { lastSyncAt: 0 };

  /** @type {SyncStatus} */
  let status = { state: 'local-only', reason: 'guest', lastSyncAt: typeof meta.lastSyncAt === 'number' ? meta.lastSyncAt : 0, pending: false };
  /** @type {Promise<SyncStatus> | null} */
  let running = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let timer = null;

  /** @param {Partial<SyncStatus>} patch */
  function setStatus(patch) {
    status = { ...status, ...patch };
    onStatus(status);
  }

  async function runSync() {
    /** @type {{ userId: string, accessToken: string } | null} */
    let session = null;
    try {
      session = await getSession();
    } catch {
      session = null;
    }
    if (!session) {
      setStatus({ state: 'local-only', reason: 'guest' });
      return status;
    }
    if (!online()) {
      setStatus({ state: 'local-only', reason: 'offline' });
      return status;
    }
    setStatus({ state: 'syncing', reason: null });
    try {
      const remoteSnapshot = sanitizeSnapshot(await remote.pull(session.userId, session.accessToken));
      // Read local again after the pull: the user may have changed data meanwhile.
      const localSnapshot = adapter.read();
      const merged = mergeSnapshots(localSnapshot, remoteSnapshot);
      // The shell adapter applies the merge to the on-device library asynchronously.
      await Promise.resolve(adapter.write(merged));
      await remote.push(session.userId, merged, session.accessToken);
      const lastSyncAt = now();
      if (storage) writeJson(storage, STORAGE_KEYS.syncMeta, { lastSyncAt });
      setStatus({ state: 'synced', reason: null, lastSyncAt, pending: false });
    } catch {
      // Keep local data untouched. The next sync tries again.
      setStatus({ state: 'error', reason: 'network', pending: true });
    }
    return status;
  }

  return {
    /** @returns {Promise<SyncStatus>} */
    sync() {
      if (running) return running;
      running = runSync().finally(() => {
        running = null;
      });
      return running;
    },
    getStatus() {
      return status;
    },
    /** Tell the engine that local data changed. Schedules a sync when signed in. */
    markLocalChange() {
      setStatus({ pending: true });
      if (!autoSync) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void runSync();
      }, autoDelayMs);
    },
    /** Re-run after a sign-in when the previous attempt failed because of guest mode. */
    refresh() {
      return this.sync();
    },
  };
}
