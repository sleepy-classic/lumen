// Music taste match (feature 73).
// Local play counts build a taste profile. Only a small summary (top artists
// and top tracks) can be shared with followers, and only after opt-in.
// A private session records nothing.

import { readJson, writeJson } from '../../account/core/storage.js';
import { SocialError } from './records.js';

/**
 * @typedef {{ topArtists: { name: string, count: number }[], topTracks: { id: string, title: string, artist: string, count: number }[], plays: number }} TasteSummary
 */

/** @returns {TasteSummary} */
export function emptySummary() {
  return { topArtists: [], topTracks: [], plays: 0 };
}

/**
 * Turn the local play counts into a compact summary.
 * @param {{ artists: Record<string, number>, tracks: Record<string, { id: string, title: string, artist: string, count: number }>, plays: number }} taste
 * @param {number} [limit]
 * @returns {TasteSummary}
 */
export function summarizeTaste(taste, limit = 10) {
  const artists = Object.entries((taste && taste.artists) || {})
    .map(([name, count]) => ({ name, count: Number(count) || 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .slice(0, limit);
  const tracks = Object.values((taste && taste.tracks) || {})
    .map((track) => ({ id: track.id, title: track.title, artist: track.artist, count: Number(track.count) || 0 }))
    .sort((a, b) => b.count - a.count || a.title.localeCompare(b.title))
    .slice(0, limit);
  return { topArtists: artists, topTracks: tracks, plays: Number(taste && taste.plays) || 0 };
}

/** @param {TasteSummary} a @param {TasteSummary} b */
function cosine(a, b) {
  const mapA = new Map((a.topArtists || []).map((item) => [item.name.toLowerCase(), item.count]));
  const mapB = new Map((b.topArtists || []).map((item) => [item.name.toLowerCase(), item.count]));
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (const count of mapA.values()) normA += count * count;
  for (const count of mapB.values()) normB += count * count;
  for (const [name, countA] of mapA) {
    const countB = mapB.get(name);
    if (countB) dot += countA * countB;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * @typedef {Object} TasteMatch
 * @property {number} score 0..100
 * @property {string[]} sharedArtists
 * @property {{ id: string, title: string, artist: string }[]} sharedTracks
 * @property {'low' | 'ok'} confidence
 */

/**
 * Compare two summaries. The score mixes artist cosine similarity (75%) and
 * shared-track Jaccard overlap (25%). Identical summaries score 100.
 * @param {TasteSummary} mine
 * @param {TasteSummary} theirs
 * @returns {TasteMatch}
 */
export function computeTasteMatch(mine, theirs) {
  const a = { ...emptySummary(), ...(mine || {}) };
  const b = { ...emptySummary(), ...(theirs || {}) };
  const artistScore = cosine(a, b);
  const idsA = new Set((a.topTracks || []).map((track) => track.id));
  const idsB = new Set((b.topTracks || []).map((track) => track.id));
  let shared = 0;
  for (const id of idsA) if (idsB.has(id)) shared += 1;
  const union = idsA.size + idsB.size - shared;
  const trackScore = union > 0 ? shared / union : 0;
  const raw = 0.75 * artistScore + 0.25 * trackScore;
  const score = Math.max(0, Math.min(100, Math.round(raw * 100)));

  const countsB = new Map((b.topArtists || []).map((item) => [item.name.toLowerCase(), item]));
  const sharedArtists = (a.topArtists || [])
    .filter((item) => countsB.has(item.name.toLowerCase()))
    .map((item) => ({ name: countsB.get(item.name.toLowerCase())?.name || item.name, weight: Math.min(item.count, countsB.get(item.name.toLowerCase())?.count || 0) }))
    .sort((x, y) => y.weight - x.weight)
    .map((item) => item.name);

  const trackIndexB = new Map((b.topTracks || []).map((track) => [track.id, track]));
  const sharedTracks = (a.topTracks || [])
    .filter((track) => trackIndexB.has(track.id))
    .map((track) => ({ id: track.id, title: track.title, artist: track.artist }));

  const confident = a.plays >= 5 && b.plays >= 5 && (a.topArtists || []).length >= 2 && (b.topArtists || []).length >= 2;
  return {
    score,
    sharedArtists: sharedArtists.slice(0, 5),
    sharedTracks: sharedTracks.slice(0, 5),
    confidence: confident ? 'ok' : 'low',
  };
}

/**
 * @param {{ backend: any, identity: { current: () => { id: string, isGuest: boolean } }, account: { isPrivateSession: () => boolean }, storage: Storage, now?: () => number }} options
 */
export function createTasteService(options) {
  const { backend, identity, storage, account } = options;
  const now = options.now || (() => Date.now());

  const key = () => `lumen.social.taste.${identity.current().id}`;

  function read() {
    const raw = readJson(storage, key(), null);
    return {
      artists: raw && typeof raw.artists === 'object' && raw.artists ? raw.artists : {},
      tracks: raw && typeof raw.tracks === 'object' && raw.tracks ? raw.tracks : {},
      plays: raw && typeof raw.plays === 'number' ? raw.plays : 0,
      updatedAt: raw && typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    };
  }

  /** @param {any} taste */
  function write(taste) {
    writeJson(storage, key(), taste);
  }

  /** @param {{ shareTaste?: boolean }} [filter] */
  async function publish(filter) {
    const me = identity.current();
    if (me.isGuest) return false;
    try {
      const profile = await backend.getProfile(me.id);
      if (!profile || profile.shareTaste !== true) return false;
      if (filter && filter.shareTaste !== true) return false;
      await backend.putTaste(me.id, summarizeTaste(read()));
      return true;
    } catch {
      return false;
    }
  }

  return {
    /** @returns {TasteSummary} */
    summary() {
      return summarizeTaste(read());
    },

    /** Top artists from the local store. */
    /** @param {number} [limit] */
    topArtists(limit = 5) {
      return summarizeTaste(read(), limit).topArtists;
    },

    /**
     * Record one play. Nothing is recorded during a private session.
     * Publishes the summary when the profile shares taste.
     * @param {{ id: string, title?: string, artist?: string }} track
     * @returns {Promise<{ recorded: boolean, published: boolean, reason?: string }>}
     */
    async recordPlay(track) {
      if (account.isPrivateSession()) return { recorded: false, published: false, reason: 'private' };
      if (!track || typeof track.id !== 'string' || !track.id || typeof track.artist !== 'string' || !track.artist.trim()) {
        return { recorded: false, published: false, reason: 'invalid-track' };
      }
      const taste = read();
      const artist = track.artist.trim().slice(0, 80);
      const title = String(track.title || '').trim().slice(0, 120);
      taste.artists[artist] = (taste.artists[artist] || 0) + 1;
      const previous = taste.tracks[track.id];
      taste.tracks[track.id] = {
        id: track.id,
        title: title || previous?.title || '',
        artist,
        count: (previous?.count || 0) + 1,
      };
      taste.plays += 1;
      taste.updatedAt = now();
      write(taste);
      const published = await publish();
      return { recorded: true, published };
    },

    async publishSummary() {
      return publish();
    },

    /**
     * Turn taste sharing on or off. Turning it off clears the remote summary.
     * @param {boolean} enabled
     */
    async setSharing(enabled) {
      const me = identity.current();
      if (me.isGuest) throw new SocialError('auth-required', 'Sign in to share your taste.');
      const profile = await backend.getProfile(me.id);
      if (!profile) throw new SocialError('no-profile', 'Save your profile first.');
      const saved = await backend.putProfile({ ...profile, shareTaste: enabled === true, updatedAt: now() });
      if (enabled) await publish({ shareTaste: true });
      else await backend.putTaste(me.id, { topArtists: [], topTracks: [], plays: 0 });
      return saved;
    },

    /** Erase the local taste data and the shared summary. */
    async reset() {
      write({ artists: {}, tracks: {}, plays: 0, updatedAt: now() });
      const me = identity.current();
      if (!me.isGuest) {
        try {
          await backend.putTaste(me.id, { topArtists: [], topTracks: [], plays: 0 });
        } catch {
          // The local reset already happened.
        }
      }
    },

    /** @param {string} userId */
    async friendTaste(userId) {
      return backend.getTaste(userId);
    },
  };
}
