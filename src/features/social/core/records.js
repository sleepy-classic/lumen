// Record shapes and validators shared by the local demo backend, the Supabase
// backend and the UI.

import { randomId } from '../../account/core/storage.js';

export class SocialError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'SocialError';
    this.code = code;
  }
}

const HANDLE_PATTERN = /^[a-z0-9_]{3,20}$/;
const SHARE_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

/** @returns {string} 10 characters, easy to read aloud. */
export function generateShareId() {
  const cryptoObj = globalThis.crypto;
  let out = '';
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(10);
    cryptoObj.getRandomValues(bytes);
    for (const byte of bytes) out += SHARE_ALPHABET[byte % SHARE_ALPHABET.length];
    return out;
  }
  for (let i = 0; i < 10; i += 1) out += SHARE_ALPHABET[Math.floor(Math.random() * SHARE_ALPHABET.length)];
  return out;
}

/** @param {any} handle */
export function validateHandle(handle) {
  if (typeof handle !== 'string') return { ok: false, value: '' };
  const value = handle.trim().toLowerCase();
  return { ok: HANDLE_PATTERN.test(value), value };
}

/** @param {any} name */
export function validateDisplayName(name) {
  if (typeof name !== 'string') return { ok: false, value: '' };
  const value = name.trim().replace(/\s+/g, ' ');
  return { ok: value.length >= 1 && value.length <= 40, value };
}

/** @param {any} bio */
export function validateBio(bio) {
  if (bio == null) return { ok: true, value: '' };
  if (typeof bio !== 'string') return { ok: false, value: '' };
  const value = bio.trim();
  return { ok: value.length <= 120, value };
}

/** @param {any} title */
export function validatePlaylistTitle(title) {
  if (typeof title !== 'string') return { ok: false, value: '' };
  const value = title.trim();
  return { ok: value.length >= 1 && value.length <= 80, value };
}

/** @param {any} description */
export function validatePlaylistDescription(description) {
  if (description == null) return { ok: true, value: '' };
  if (typeof description !== 'string') return { ok: false, value: '' };
  const value = description.trim();
  return { ok: value.length <= 200, value };
}

/** @param {any} body */
export function validateCommentBody(body) {
  if (typeof body !== 'string') return { ok: false, value: '' };
  const value = body.replace(/\r\n/g, '\n').trim();
  return { ok: value.length >= 1 && value.length <= 500, value };
}

/**
 * @param {any} raw
 * @returns {any}
 */
export function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const handle = validateHandle(raw.handle);
  const name = validateDisplayName(raw.displayName);
  const bio = validateBio(raw.bio);
  if (!raw.id || !handle.ok || !name.ok) return null;
  return {
    id: String(raw.id),
    handle: handle.value,
    displayName: name.value,
    bio: bio.ok ? bio.value : '',
    accent: typeof raw.accent === 'string' ? raw.accent.slice(0, 16) : 'violet',
    shareActivity: raw.shareActivity === true,
    shareTaste: raw.shareTaste === true,
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
  };
}

/**
 * @param {any} raw
 * @returns {any}
 */
export function sanitizePlaylist(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') return null;
  return {
    id: raw.id,
    ownerId: typeof raw.ownerId === 'string' ? raw.ownerId : '',
    ownerName: typeof raw.ownerName === 'string' ? raw.ownerName.slice(0, 40) : '',
    title: typeof raw.title === 'string' ? raw.title.slice(0, 80) : '',
    description: typeof raw.description === 'string' ? raw.description.slice(0, 200) : '',
    trackIds: Array.isArray(raw.trackIds) ? raw.trackIds.filter((/** @type {any} */ id) => typeof id === 'string') : [],
    shareId: typeof raw.shareId === 'string' && raw.shareId ? raw.shareId : generateShareId(),
    visibility: 'link',
    updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
    deleted: raw.deleted === true,
  };
}

/**
 * @param {any} raw
 * @returns {any}
 */
export function sanitizeComment(raw) {
  if (!raw || typeof raw !== 'object' || !raw.id) return null;
  const body = validateCommentBody(raw.body);
  if (!body.ok) return null;
  const targetType = raw.targetType === 'playlist' ? 'playlist' : 'track';
  return {
    id: String(raw.id),
    targetType,
    targetId: String(raw.targetId || ''),
    authorId: String(raw.authorId || ''),
    authorName: String(raw.authorName || 'Guest').slice(0, 40),
    body: body.value,
    createdAt: typeof raw.createdAt === 'number' ? raw.createdAt : 0,
    status: raw.status === 'visible' || raw.status === 'hidden' || raw.status === 'removed' ? raw.status : 'visible',
  };
}

/**
 * @param {any} raw
 * @returns {any}
 */
export function sanitizeActivity(raw) {
  if (!raw || typeof raw !== 'object' || !raw.track || typeof raw.track !== 'object') return null;
  if (typeof raw.track.id !== 'string' || raw.track.id === '') return null;
  return {
    userId: String(raw.userId || ''),
    track: {
      id: raw.track.id,
      title: typeof raw.track.title === 'string' ? raw.track.title.slice(0, 120) : '',
      artist: typeof raw.track.artist === 'string' ? raw.track.artist.slice(0, 120) : '',
      licence: typeof raw.track.licence === 'string' ? raw.track.licence.slice(0, 80) : '',
    },
    playedAt: typeof raw.playedAt === 'number' ? raw.playedAt : 0,
  };
}

/** @returns {string} A UUID v4 for tables that use uuid keys. */
export function uuid() {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  return randomId('c').slice(2).padEnd(32, '0').slice(0, 32).replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}
