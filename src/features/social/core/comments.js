// Comments on songs and playlists (feature 71).
// Honest limits: comments need the backend and moderation. Signed-in users
// write; guests can read. The client throttles posting; the SQL in
// docs/social.md adds server-side rules and a report table for moderators.

import { readJson, writeJson } from '../../account/core/storage.js';
import { createEmitter } from '../../account/core/emitter.js';
import { SocialError, uuid, validateCommentBody } from './records.js';

const RATE_KEY = 'lumen.social.commentRate';
const RATE_WINDOW_MS = 60 * 1000;
export const MAX_COMMENTS_PER_MINUTE = 5;

/** @param {{ type: 'track' | 'playlist', id: string }} target */
function assertTarget(target) {
  if (!target || (target.type !== 'track' && target.type !== 'playlist') || typeof target.id !== 'string' || !target.id) {
    throw new SocialError('invalid-target', 'Invalid comment target.');
  }
}

/**
 * @param {{ backend: any, identity: { current: () => { id: string, displayName: string, isGuest: boolean } }, storage: Storage, now?: () => number, maxPerMinute?: number }} options
 */
export function createCommentService(options) {
  const { backend, identity, storage } = options;
  const now = options.now || (() => Date.now());
  const maxPerMinute = options.maxPerMinute ?? MAX_COMMENTS_PER_MINUTE;
  const emitter = createEmitter();

  /** @returns {number[]} */
  function recentPosts() {
    const raw = readJson(storage, RATE_KEY, []);
    const cutoff = now() - RATE_WINDOW_MS;
    return Array.isArray(raw) ? raw.filter((/** @type {any} */ value) => typeof value === 'number' && value > cutoff) : [];
  }

  return {
    /** @param {{ type: 'track' | 'playlist', id: string }} target */
    async list(target) {
      assertTarget(target);
      return backend.listComments(target);
    },

    /**
     * @param {{ type: 'track' | 'playlist', id: string }} target
     * @param {string} body
     */
    async add(target, body) {
      assertTarget(target);
      const me = identity.current();
      if (me.isGuest) throw new SocialError('auth-required', 'Sign in to write a comment.');
      const valid = validateCommentBody(body);
      if (!valid.ok) {
        throw new SocialError(valid.value.length === 0 ? 'empty' : 'too-long', 'Invalid comment.');
      }
      const recent = recentPosts();
      if (recent.length >= maxPerMinute) {
        throw new SocialError('rate-limited', 'You are posting too fast.');
      }
      const comment = {
        id: uuid(),
        targetType: target.type,
        targetId: target.id,
        authorId: me.id,
        authorName: me.displayName,
        body: valid.value,
        createdAt: now(),
        status: 'visible',
      };
      const saved = await backend.addComment(comment);
      recent.push(now());
      writeJson(storage, RATE_KEY, recent);
      emitter.emit(target);
      return saved;
    },

    /** @param {{ id: string, authorId: string }} comment */
    async remove(comment) {
      const me = identity.current();
      if (me.isGuest) throw new SocialError('auth-required', 'Sign in to continue.');
      if (!comment || comment.authorId !== me.id) throw new SocialError('forbidden', 'You can only delete your own comments.');
      await backend.deleteComment(me.id, comment.id);
      emitter.emit(null);
    },

    /** @param {{ id: string }} comment @param {string} [reason] */
    async report(comment, reason = '') {
      const me = identity.current();
      if (me.isGuest) throw new SocialError('auth-required', 'Sign in to report a comment.');
      if (!comment || typeof comment.id !== 'string') throw new SocialError('not-found', 'Comment not found.');
      await backend.reportComment(me.id, comment.id, reason);
    },

    /** @param {(target: any) => void} listener */
    onChange(listener) {
      return emitter.on(listener);
    },
  };
}
