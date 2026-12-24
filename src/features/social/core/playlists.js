// Shared playlists (feature 69).
// A signed-in playlist has a share link served by the backend and can be
// updated later. A guest playlist travels inside the link itself, so sharing
// works with no account. Local copies are never deleted by a failed push.

import { readJson, writeJson } from '../../account/core/storage.js';
import { createEmitter } from '../../account/core/emitter.js';
import {
  SocialError,
  generateShareId,
  sanitizePlaylist,
  uuid,
  validatePlaylistDescription,
  validatePlaylistTitle,
} from './records.js';

const LOCAL_PREFIX = 'lumen.social.playlists.';

/** @param {string} text */
function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** @param {string} code */
function fromBase64Url(code) {
  const base64 = code.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

/**
 * Encode a playlist into a short link-safe code (no account needed).
 * @param {{ title: string, description?: string, ownerName?: string, trackIds: string[] }} playlist
 */
export function encodePlaylistCode(playlist) {
  const title = validatePlaylistTitle(playlist.title);
  if (!title.ok) throw new SocialError('invalid-title', 'Enter a title.');
  const description = validatePlaylistDescription(playlist.description);
  const payload = {
    v: 1,
    t: title.value,
    d: description.ok ? description.value : '',
    o: String(playlist.ownerName || '').slice(0, 40),
    n: (playlist.trackIds || []).filter((/** @type {any} */ id) => typeof id === 'string').slice(0, 200),
  };
  return toBase64Url(JSON.stringify(payload));
}

/**
 * @param {string} code
 * @returns {{ title: string, description: string, ownerName: string, trackIds: string[] } | null}
 */
export function decodePlaylistCode(code) {
  try {
    const raw = JSON.parse(fromBase64Url(String(code || '').trim()));
    if (!raw || raw.v !== 1) return null;
    const title = validatePlaylistTitle(raw.t);
    if (!title.ok) return null;
    return {
      title: title.value,
      description: typeof raw.d === 'string' ? raw.d.slice(0, 200) : '',
      ownerName: typeof raw.o === 'string' ? raw.o.slice(0, 40) : '',
      trackIds: Array.isArray(raw.n) ? raw.n.filter((/** @type {any} */ id) => typeof id === 'string').slice(0, 200) : [],
    };
  } catch {
    return null;
  }
}

/**
 * Read a playlist code or link pasted by the user.
 * @param {string} input
 * @returns {{ kind: 'local', playlist: { title: string, description: string, ownerName: string, trackIds: string[] } } | { kind: 'remote', shareId: string } | null}
 */
export function parseShareInput(input) {
  const text = String(input || '').trim();
  if (!text) return null;
  let code = text;
  const hashIndex = text.indexOf('#/playlist/');
  if (hashIndex >= 0) {
    code = text.slice(hashIndex + '#/playlist/'.length);
  } else {
    const queryMatch = /[?&]playlist=([^&#\s]+)/.exec(text);
    if (queryMatch) code = decodeURIComponent(queryMatch[1]);
  }
  // Drop anything after the code (query or trailing slash).
  code = code.split(/[?&#/\s]/)[0];
  if (code.startsWith('local:')) {
    const playlist = decodePlaylistCode(code.slice('local:'.length));
    return playlist ? { kind: 'local', playlist } : null;
  }
  if (/^[A-Za-z0-9_-]{6,64}$/.test(code)) return { kind: 'remote', shareId: code };
  return null;
}

/** @param {any} a @param {any} b */
function sameTracks(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  return a.every((/** @type {any} */ id, /** @type {number} */ i) => id === b[i]);
}

/**
 * @param {Object} options
 * @param {any} options.backend
 * @param {{ current: () => { id: string, displayName: string, isGuest: boolean } }} options.identity
 * @param {Storage} options.storage
 * @param {{ read: () => any, write: (snapshot: any) => boolean }} options.library Library adapter from the account area.
 * @param {() => void} [options.onLibraryChange]
 * @param {() => number} [options.now]
 * @param {() => string} [options.shareBase] Returns the page URL without a hash, e.g. "https://lumen.example/".
 */
export function createPlaylistService(options) {
  const { backend, identity, storage, library } = options;
  const now = options.now || (() => Date.now());
  const onLibraryChange = options.onLibraryChange || (() => {});
  const shareBase =
    options.shareBase ||
    (() => (globalThis.location ? `${globalThis.location.origin}${globalThis.location.pathname}` : ''));
  const emitter = createEmitter();

  /** @returns {any[]} */
  function readLocal() {
    const raw = readJson(storage, LOCAL_PREFIX + identity.current().id, []);
    if (!Array.isArray(raw)) return [];
    return raw.map(sanitizePlaylist).filter(Boolean);
  }

  /** @param {any[]} list */
  function writeLocal(list) {
    writeJson(storage, LOCAL_PREFIX + identity.current().id, list);
  }

  /** @param {any} item */
  function upsertLocal(item) {
    const list = readLocal();
    const index = list.findIndex((p) => p.id === item.id);
    if (index >= 0) list[index] = item;
    else list.push(item);
    writeLocal(list);
  }

  /** @param {string} id */
  function findLocal(id) {
    return readLocal().find((p) => p.id === id) || null;
  }

  /** @param {any} item */
  async function tryPush(item) {
    if (identity.current().isGuest) return false;
    try {
      await backend.putPlaylist(item);
      return true;
    } catch {
      // Offline or rejected: the local copy stays. The next push retries on edit.
      return false;
    }
  }

  return {
    /** My shared playlists, newest first. Merges local and backend copies. */
    async list() {
      /** @type {Map<string, any>} */
      const merged = new Map();
      for (const item of readLocal()) merged.set(item.id, item);
      const me = identity.current();
      if (!me.isGuest) {
        try {
          const remote = await backend.listPlaylists(me.id);
          let changed = false;
          for (const item of remote) {
            const local = merged.get(item.id);
            if (!local || item.updatedAt > local.updatedAt) {
              merged.set(item.id, item);
              changed = true;
            }
          }
          if (changed) writeLocal([...merged.values()]);
        } catch {
          // Local list is still valid.
        }
      }
      return [...merged.values()]
        .filter((p) => !p.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },

    /**
     * @param {{ title: string, description?: string, trackIds?: string[] }} input
     * @returns {Promise<{ playlist: any, synced: boolean }>}
     */
    async create(input) {
      const title = validatePlaylistTitle(input.title);
      if (!title.ok) throw new SocialError('invalid-title', 'Enter a title.');
      const description = validatePlaylistDescription(input.description);
      if (!description.ok) throw new SocialError('invalid-description', 'Description is too long.');
      const me = identity.current();
      const playlist = {
        id: uuid(),
        ownerId: me.id,
        ownerName: me.displayName,
        title: title.value,
        description: description.value,
        trackIds: (input.trackIds || []).filter((/** @type {any} */ id) => typeof id === 'string'),
        shareId: generateShareId(),
        visibility: 'link',
        updatedAt: now(),
        deleted: false,
      };
      upsertLocal(playlist);
      const synced = await tryPush(playlist);
      emitter.emit('playlists');
      return { playlist, synced };
    },

    /**
     * @param {string} id
     * @param {{ title?: string, description?: string, trackIds?: string[] }} patch
     */
    async update(id, patch) {
      const current = findLocal(id);
      if (!current || current.deleted) throw new SocialError('not-found', 'Playlist not found.');
      const next = { ...current };
      if (patch.title !== undefined) {
        const title = validatePlaylistTitle(patch.title);
        if (!title.ok) throw new SocialError('invalid-title', 'Enter a title.');
        next.title = title.value;
      }
      if (patch.description !== undefined) {
        const description = validatePlaylistDescription(patch.description);
        if (!description.ok) throw new SocialError('invalid-description', 'Description is too long.');
        next.description = description.value;
      }
      if (patch.trackIds !== undefined) {
        next.trackIds = patch.trackIds.filter((/** @type {any} */ value) => typeof value === 'string');
      }
      next.updatedAt = now();
      upsertLocal(next);
      const synced = await tryPush(next);
      emitter.emit('playlists');
      return { playlist: next, synced };
    },

    /** @param {string} id @param {string} trackId */
    async addTrack(id, trackId) {
      const current = findLocal(id);
      if (!current || current.deleted) throw new SocialError('not-found', 'Playlist not found.');
      if (current.trackIds.includes(trackId)) return { playlist: current, synced: true };
      return this.update(id, { trackIds: [...current.trackIds, trackId] });
    },

    /** @param {string} id @param {string} trackId */
    async removeTrack(id, trackId) {
      const current = findLocal(id);
      if (!current || current.deleted) throw new SocialError('not-found', 'Playlist not found.');
      return this.update(id, { trackIds: current.trackIds.filter((/** @type {string} */ value) => value !== trackId) });
    },

    /** Remove a playlist. The tombstone is kept so a sync does not bring it back. @param {string} id */
    async remove(id) {
      const current = findLocal(id);
      if (!current) return;
      const next = { ...current, deleted: true, updatedAt: now() };
      upsertLocal(next);
      await tryPush(next);
      emitter.emit('playlists');
    },

    /** @param {string} id */
    async linkFor(id) {
      const item = findLocal(id);
      if (!item || item.deleted) throw new SocialError('not-found', 'Playlist not found.');
      const base = shareBase();
      if (identity.current().isGuest) {
        const code = encodePlaylistCode({ title: item.title, description: item.description, ownerName: item.ownerName, trackIds: item.trackIds });
        return `${base}#/playlist/local:${code}`;
      }
      return `${base}#/playlist/${item.shareId}`;
    },

    /**
     * Open a shared link or code. Returns { playlist, local } where local is
     * true when the playlist travelled inside the link.
     * @param {string} input
     */
    async openShare(input) {
      const parsed = parseShareInput(input);
      if (!parsed) throw new SocialError('invalid-link', 'That is not a valid Lumen playlist link.');
      if (parsed.kind === 'local') {
        return { playlist: { ...parsed.playlist, shareId: null, id: null }, local: true };
      }
      const playlist = await backend.getPlaylistByShareId(parsed.shareId);
      if (!playlist || playlist.deleted) throw new SocialError('not-found', 'Playlist not found.');
      return { playlist, local: false };
    },

    /**
     * Add a shared playlist to the local library (lumen.account.library.v1).
     * The library is local-first; sync pushes it when signed in.
     * @param {{ title: string, trackIds: string[] }} shared
     * @returns {Promise<string>} the library playlist id
     */
    async importToLibrary(shared) {
      const title = validatePlaylistTitle(shared.title);
      if (!title.ok) throw new SocialError('invalid-title', 'Enter a title.');
      const trackIds = (shared.trackIds || []).filter((/** @type {any} */ id) => typeof id === 'string');
      const snapshot = library.read();
      const existing = (snapshot.playlists || []).find(
        (/** @type {any} */ p) => !p.deleted && p.title === title.value && sameTracks(p.trackIds || [], trackIds),
      );
      if (existing) return existing.id;
      const id = uuid();
      const timestamp = now();
      snapshot.playlists = [...(snapshot.playlists || []), { id, title: title.value, trackIds, updatedAt: timestamp, deleted: false }];
      snapshot.updatedAt = Math.max(snapshot.updatedAt || 0, timestamp);
      library.write(snapshot);
      onLibraryChange();
      return id;
    },

    /** @param {(table: string) => void} listener */
    onChange(listener) {
      return emitter.on(listener);
    },
  };
}
