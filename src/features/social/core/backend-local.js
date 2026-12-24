// Local demo backend. Keeps every social table in one Storage key and tells
// other tabs about changes over BroadcastChannel. Used by the demo page, the
// tests, and as a fallback when no Supabase config is present.

import { readJson, writeJson } from '../../account/core/storage.js';
import { createEmitter } from '../../account/core/emitter.js';
import { SocialError, sanitizeActivity, sanitizeComment, sanitizePlaylist, sanitizeProfile } from './records.js';

const DB_KEY = 'lumen.demo.backend.v1';
const CHANNEL_NAME = 'lumen.demo.backend.events';

/** @returns {{ profiles: Record<string, any>, follows: any[], activity: Record<string, any>, playlists: Record<string, any>, comments: any[], reports: any[], tastes: Record<string, any> }} */
function emptyDb() {
  return { profiles: {}, follows: [], activity: {}, playlists: {}, comments: [], reports: [], tastes: {} };
}

/**
 * @param {{ storage: Storage, now?: () => number, channelName?: string }} options
 */
export function createLocalBackend(options) {
  const storage = options.storage;
  const now = options.now || (() => Date.now());
  const emitter = createEmitter();
  /** @type {any} */
  let channel = null;
  if (typeof BroadcastChannel === 'function') {
    try {
      channel = new BroadcastChannel(options.channelName || CHANNEL_NAME);
      channel.onmessage = (/** @type {MessageEvent} */ event) => {
        if (event.data && event.data.type === 'changed') emitter.emit(event.data.table);
      };
      // In Node the channel would keep the process alive after the tests finish.
      if (typeof channel.unref === 'function') channel.unref();
    } catch {
      channel = null;
    }
  }

  function load() {
    const raw = readJson(storage, DB_KEY, null);
    const db = emptyDb();
    if (raw && typeof raw === 'object') {
      db.profiles = raw.profiles && typeof raw.profiles === 'object' ? raw.profiles : {};
      db.follows = Array.isArray(raw.follows) ? raw.follows : [];
      db.activity = raw.activity && typeof raw.activity === 'object' ? raw.activity : {};
      db.playlists = raw.playlists && typeof raw.playlists === 'object' ? raw.playlists : {};
      db.comments = Array.isArray(raw.comments) ? raw.comments : [];
      db.reports = Array.isArray(raw.reports) ? raw.reports : [];
      db.tastes = raw.tastes && typeof raw.tastes === 'object' ? raw.tastes : {};
    }
    return db;
  }

  /** @param {any} db @param {string} table */
  function save(db, table) {
    if (!writeJson(storage, DB_KEY, db)) throw new SocialError('storage-full', 'Storage is full.');
    emitter.emit(table);
    try {
      channel?.postMessage({ type: 'changed', table });
    } catch {
      // Channel closed.
    }
  }

  return {
    kind: 'local',
    /** Subscribe to any table change (also fires for changes from other tabs). */
    /** @param {(table: string) => void} listener */
    onChange(listener) {
      return emitter.on(listener);
    },
    close() {
      try {
        channel?.close();
      } catch {
        // Already closed.
      }
    },

    /** @param {string} query */
    async searchProfiles(query) {
      const q = String(query || '').trim().toLowerCase();
      const db = load();
      let profiles = Object.values(db.profiles).map(sanitizeProfile).filter(Boolean);
      if (q) {
        profiles = profiles.filter(
          (p) => p.handle.toLowerCase().includes(q) || p.displayName.toLowerCase().includes(q),
        );
      }
      return profiles.sort((a, b) => a.handle.localeCompare(b.handle)).slice(0, 20);
    },

    /** @param {string} userId */
    async getProfile(userId) {
      const profile = sanitizeProfile(load().profiles[userId]);
      return profile || null;
    },

    /** @param {any} profile */
    async putProfile(profile) {
      const clean = sanitizeProfile(normalizeProfileInput(profile));
      if (!clean) throw new SocialError('invalid-profile', 'Profile is not valid.');
      const db = load();
      const taken = Object.values(db.profiles).some(
        (p) => p.id !== clean.id && String(p.handle).toLowerCase() === clean.handle,
      );
      if (taken) throw new SocialError('handle-taken', 'This handle is already taken.');
      db.profiles[clean.id] = { ...clean, updatedAt: clean.updatedAt || now() };
      save(db, 'profiles');
      return db.profiles[clean.id];
    },

    /** @param {string} userId */
    async listFollowing(userId) {
      return load()
        .follows.filter((f) => f.followerId === userId)
        .map((f) => f.followeeId);
    },

    /** @param {string} userId @param {string} targetId */
    async follow(userId, targetId) {
      if (userId === targetId) throw new SocialError('self-follow', 'You cannot follow yourself.');
      const db = load();
      if (!db.profiles[targetId]) throw new SocialError('not-found', 'Profile not found.');
      if (!db.follows.some((f) => f.followerId === userId && f.followeeId === targetId)) {
        db.follows.push({ followerId: userId, followeeId: targetId, createdAt: now() });
        save(db, 'follows');
      }
    },

    /** @param {string} userId @param {string} targetId */
    async unfollow(userId, targetId) {
      const db = load();
      const before = db.follows.length;
      db.follows = db.follows.filter((f) => !(f.followerId === userId && f.followeeId === targetId));
      if (db.follows.length !== before) save(db, 'follows');
    },

    /** @param {string} userId */
    async listFollowers(userId) {
      return load()
        .follows.filter((f) => f.followeeId === userId)
        .map((f) => f.followerId);
    },

    /** @param {string} userId @param {any} activity */
    async putActivity(userId, activity) {
      const db = load();
      if (activity == null) {
        if (db.activity[userId]) {
          delete db.activity[userId];
          save(db, 'activity');
        }
        return;
      }
      const clean = sanitizeActivity({ ...activity, userId });
      if (!clean) throw new SocialError('invalid-activity', 'Activity is not valid.');
      db.activity[userId] = clean;
      save(db, 'activity');
    },

    /** @param {string[]} userIds */
    async getActivities(userIds) {
      const wanted = new Set(userIds);
      const db = load();
      return Object.values(db.activity)
        .map(sanitizeActivity)
        .filter((a) => a && wanted.has(a.userId));
    },

    /** @param {string} ownerId */
    async listPlaylists(ownerId) {
      return Object.values(load().playlists)
        .map(sanitizePlaylist)
        .filter((p) => p && p.ownerId === ownerId && !p.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt);
    },

    /** @param {any} playlist */
    async putPlaylist(playlist) {
      const clean = sanitizePlaylist(playlist);
      if (!clean) throw new SocialError('invalid-playlist', 'Playlist is not valid.');
      const db = load();
      const clash = Object.values(db.playlists).some((p) => p.id !== clean.id && p.shareId === clean.shareId);
      if (clash) clean.shareId = clean.shareId + 'x';
      db.playlists[clean.id] = clean;
      save(db, 'playlists');
      return clean;
    },

    /** @param {string} shareId */
    async getPlaylistByShareId(shareId) {
      return (
        Object.values(load().playlists)
          .map(sanitizePlaylist)
          .find((p) => p && !p.deleted && p.shareId === shareId) || null
      );
    },

    /** @param {{ type: 'track' | 'playlist', id: string }} target */
    async listComments(target) {
      return load()
        .comments.map((/** @type {any} */ c) => sanitizeComment(fromDbComment(c)))
        .filter((c) => c && c.status === 'visible' && c.targetType === target.type && c.targetId === target.id)
        .sort((a, b) => a.createdAt - b.createdAt);
    },

    /** @param {any} comment */
    async addComment(comment) {
      const clean = sanitizeComment(comment);
      if (!clean) throw new SocialError('invalid-comment', 'Comment is not valid.');
      if (!clean.authorId) throw new SocialError('auth-required', 'Sign in to comment.');
      const db = load();
      db.comments.push(toDbComment({ ...clean, id: clean.id || `c_${now()}_${Math.random().toString(36).slice(2, 8)}`, createdAt: now() }));
      save(db, 'comments');
      return clean;
    },

    /** @param {string} userId @param {string} commentId */
    async deleteComment(userId, commentId) {
      const db = load();
      const comment = db.comments.find((c) => c.id === commentId);
      if (!comment) return;
      if (fromDbComment(comment).authorId !== userId) throw new SocialError('forbidden', 'You can only delete your own comments.');
      comment.status = 'removed';
      save(db, 'comments');
    },

    /** @param {string} userId @param {string} commentId @param {string} reason */
    async reportComment(userId, commentId, reason) {
      const db = load();
      db.reports.push({ commentId, reporterId: userId, reason: String(reason || '').slice(0, 200), createdAt: now() });
      save(db, 'reports');
    },

    /** @param {string} userId @param {any} summary */
    async putTaste(userId, summary) {
      const db = load();
      db.tastes[userId] = { ...sanitizeTaste(summary), updatedAt: now() };
      save(db, 'tastes');
    },

    /** @param {string} userId */
    async getTaste(userId) {
      const raw = load().tastes[userId];
      return raw ? sanitizeTaste(raw) : null;
    },
  };
}

/** @param {any} profile */
function normalizeProfileInput(profile) {
  return {
    id: profile.id,
    handle: profile.handle,
    displayName: profile.displayName,
    bio: profile.bio,
    accent: profile.accent,
    shareActivity: profile.shareActivity,
    shareTaste: profile.shareTaste,
    updatedAt: profile.updatedAt,
  };
}

/** @param {any} c */
function toDbComment(c) {
  return {
    id: c.id,
    targetType: c.targetType,
    targetId: c.targetId,
    authorId: c.authorId,
    authorName: c.authorName,
    body: c.body,
    createdAt: c.createdAt,
    status: c.status || 'visible',
  };
}

/** @param {any} c */
function fromDbComment(c) {
  return c;
}

/** @param {any} summary */
export function sanitizeTaste(summary) {
  const source = summary && typeof summary === 'object' ? summary : {};
  return {
    topArtists: Array.isArray(source.topArtists)
      ? source.topArtists
          .filter((/** @type {any} */ a) => a && typeof a.name === 'string')
          .slice(0, 20)
          .map((/** @type {any} */ a) => ({ name: a.name.slice(0, 80), count: Number(a.count) || 0 }))
      : [],
    topTracks: Array.isArray(source.topTracks)
      ? source.topTracks
          .filter((/** @type {any} */ t) => t && typeof t.id === 'string')
          .slice(0, 20)
          .map((/** @type {any} */ t) => ({
            id: t.id.slice(0, 80),
            title: String(t.title || '').slice(0, 120),
            artist: String(t.artist || '').slice(0, 120),
            count: Number(t.count) || 0,
          }))
      : [],
    plays: Number(source.plays) || 0,
  };
}
