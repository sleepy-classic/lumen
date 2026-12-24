// Account service: guest by default, optional sign-in, settings, profile and
// sync. Playback never depends on this module.

import { createEmitter } from './emitter.js';
import { STORAGE_KEYS, readJson, writeJson, removeKey } from './storage.js';
import { DEFAULT_SETTINGS, sanitizeSettings } from './settings.js';
import { createLibraryAdapter } from './sync.js';

export class AccountError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'AccountError';
    this.code = code;
  }
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** @param {string} email */
export function isValidEmail(email) {
  return typeof email === 'string' && EMAIL_PATTERN.test(email.trim());
}

/** @param {string} password */
export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 8;
}

/** @param {any} value */
export function sanitizeProfileName(value) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, 40);
}

/**
 * @typedef {Object} AccountOptions
 * @property {Storage} storage Device storage for settings, profile and the library.
 * @property {Storage} [sessionStorage] Where the session lives. Defaults to storage.
 * @property {{ kind: string, signUp: Function, signIn: Function, refresh: Function, signOut: Function } | null} [auth]
 * @property {ReturnType<typeof import('./sync.js').createSyncEngine> | null} [sync]
 * @property {{ read: () => any, write: (snapshot: any) => boolean }} [adapter]
 * @property {() => number} [now]
 */

/**
 * @param {AccountOptions} options
 */
export function createAccountService(options) {
  const storage = options.storage;
  const sessionStorage = options.sessionStorage || storage;
  const auth = options.auth || null;
  const sync = options.sync || null;
  const adapter = options.adapter || createLibraryAdapter(storage);
  const now = options.now || (() => Date.now());
  const emitter = createEmitter();

  /** @type {{ accessToken: string, refreshToken: string | null, expiresAt: number, user: { id: string, email: string } } | null} */
  let session = null;

  /** @returns {{ settings: import('./settings.js').Settings, updatedAt: number }} */
  function loadSettingsRecord() {
    const raw = readJson(storage, STORAGE_KEYS.settings, null);
    if (raw && typeof raw === 'object' && raw.settings) {
      return {
        settings: sanitizeSettings(raw.settings),
        updatedAt: typeof raw.updatedAt === 'number' ? raw.updatedAt : 0,
      };
    }
    // Plain settings object (written by an earlier version) or nothing yet.
    return { settings: sanitizeSettings(raw || DEFAULT_SETTINGS), updatedAt: 0 };
  }

  let settingsRecord = loadSettingsRecord();

  /** @param {string} identityKey */
  function readProfile(identityKey) {
    const raw = readJson(storage, STORAGE_KEYS.profilePrefix + identityKey, null);
    return { displayName: sanitizeProfileName(raw?.displayName) };
  }

  /** @param {any} nextSettings @param {number} updatedAt @param {{ syncToLibrary?: boolean }} [opts] */
  function saveSettings(nextSettings, updatedAt, opts = {}) {
    settingsRecord = { settings: sanitizeSettings(nextSettings), updatedAt };
    writeJson(storage, STORAGE_KEYS.settings, settingsRecord);
    if (opts.syncToLibrary) {
      const snapshot = adapter.read();
      snapshot.preferences = { value: settingsRecord.settings, updatedAt };
      snapshot.updatedAt = Math.max(snapshot.updatedAt || 0, updatedAt);
      adapter.write(snapshot);
    }
  }

  /** @param {{ accessToken: string, refreshToken: string | null, expiresAt: number, user: { id: string, email: string } }} next */
  function persistSession(next) {
    session = next;
    writeJson(sessionStorage, STORAGE_KEYS.session, next);
  }

  function clearSession() {
    session = null;
    removeKey(sessionStorage, STORAGE_KEYS.session);
  }

  /** @returns {string} */
  function identityKey() {
    return session ? session.user.id : 'guest';
  }

  function state() {
    const isGuest = !session;
    return {
      mode: isGuest ? 'guest' : 'account',
      isGuest,
      user: session ? { ...session.user } : null,
      settings: settingsRecord.settings,
      profile: readProfile(identityKey()),
      demo: Boolean(auth && auth.kind === 'demo'),
      sync: sync ? sync.getStatus() : { state: 'local-only', reason: 'guest', lastSyncAt: 0, pending: false },
    };
  }

  function emit() {
    emitter.emit(state());
  }

  if (sync && typeof sync.getStatus === 'function') {
    // The sync engine reports through onStatus; the UI re-reads getStatus().
    // Nothing to subscribe to here because onStatus is passed at creation.
  }

  /** After a sync, adopt newer settings from the merged library snapshot. */
  function adoptSyncedPreferences() {
    const snapshot = adapter.read();
    const remotePreferences = snapshot.preferences;
    if (!remotePreferences) return;
    if (remotePreferences.updatedAt > settingsRecord.updatedAt) {
      saveSettings(remotePreferences.value, remotePreferences.updatedAt);
    }
  }

  /** @param {any} nextSession */
  async function activate(nextSession) {
    const guestProfile = readProfile('guest');
    persistSession({ ...nextSession, user: { id: String(nextSession.user.id), email: String(nextSession.user.email || '') } });
    // Carry the guest display name over on the first sign-in.
    const existing = readJson(storage, STORAGE_KEYS.profilePrefix + identityKey(), null);
    if (!existing && guestProfile.displayName) {
      writeJson(storage, STORAGE_KEYS.profilePrefix + identityKey(), guestProfile);
    }
    if (sync) {
      await sync.sync();
      adoptSyncedPreferences();
    }
    emit();
  }

  /**
   * Return a valid access token, refreshing when it expires within a minute.
   * @returns {Promise<string | null>}
   */
  async function getAccessToken() {
    if (!session) return null;
    if (session.expiresAt - now() > 60000) return session.accessToken;
    if (!auth || !session.refreshToken) {
      clearSession();
      return null;
    }
    const refreshed = await auth.refresh(session);
    if (!refreshed) {
      clearSession();
      return null;
    }
    persistSession(refreshed);
    return refreshed.accessToken;
  }

  return {
    /** Restore a saved session (if any). Safe to call more than once. */
    async init() {
      const stored = readJson(sessionStorage, STORAGE_KEYS.session, null);
      if (stored && stored.accessToken && stored.user && stored.user.id) {
        session = stored;
        if (stored.expiresAt <= now()) {
          await getAccessToken();
        }
      } else {
        session = null;
      }
      settingsRecord = loadSettingsRecord();
      emit();
      return state();
    },

    getState: state,
    /** Re-emit the current state (used by the wiring factory for sync status). */
    notifyChange() {
      emit();
    },
    getSettings() {
      return settingsRecord.settings;
    },
    getProfile() {
      return readProfile(identityKey());
    },
    /** @param {(state: any) => void} listener */
    onChange(listener) {
      return emitter.on(listener);
    },
    /** @returns {{ userId: string, accessToken: string } | null} */
    getSession() {
      if (!session) return null;
      return { userId: session.user.id, accessToken: session.accessToken };
    },
    getAccessToken,
    isGuest() {
      return !session;
    },
    isSignedIn() {
      return Boolean(session);
    },
    isPrivateSession() {
      return settingsRecord.settings.privateSession;
    },

    /**
     * @param {string} email
     * @param {string} password
     * @returns {Promise<{ needsConfirmation: boolean }>}
     */
    async signUp(email, password) {
      if (!isValidEmail(email)) throw new AccountError('invalid-email', 'Enter a valid email address.');
      if (!isValidPassword(password)) throw new AccountError('weak-password', 'Use at least 8 characters.');
      if (!auth) throw new AccountError('unavailable', 'Sign-in is not available right now.');
      let result;
      try {
        result = await auth.signUp(email.trim().toLowerCase(), password);
      } catch (error) {
        throw toAccountError(error);
      }
      if (!result || !result.session) return { needsConfirmation: true };
      await activate(result.session);
      return { needsConfirmation: false };
    },

    /**
     * @param {string} email
     * @param {string} password
     */
    async signIn(email, password) {
      if (!isValidEmail(email)) throw new AccountError('invalid-email', 'Enter a valid email address.');
      if (!isValidPassword(password)) throw new AccountError('weak-password', 'Use at least 8 characters.');
      if (!auth) throw new AccountError('unavailable', 'Sign-in is not available right now.');
      let result;
      try {
        result = await auth.signIn(email.trim().toLowerCase(), password);
      } catch (error) {
        throw toAccountError(error);
      }
      if (!result || !result.session) throw new AccountError('unavailable', 'Sign-in is not available right now.');
      await activate(result.session);
    },

    /** Sign out. Local playlists and local settings stay on the device. */
    async signOut() {
      const current = session;
      if (current && auth) {
        try {
          await auth.signOut(current);
        } catch {
          // The local session is cleared either way.
        }
      }
      clearSession();
      if (sync) await sync.sync();
      emit();
    },

    /** @param {{ displayName?: string }} patch */
    updateProfile(patch) {
      const current = readProfile(identityKey());
      const next = { displayName: sanitizeProfileName(patch.displayName ?? current.displayName) };
      writeJson(storage, STORAGE_KEYS.profilePrefix + identityKey(), next);
      emit();
      return next;
    },

    /**
     * Update one or more settings. Accepted keys: language, explicitFilter,
     * privateSession, notifications (partial).
     * @param {any} patch
     */
    updateSettings(patch) {
      const current = settingsRecord.settings;
      const source = patch && typeof patch === 'object' ? patch : {};
      const merged = {
        ...current,
        ...source,
        notifications: { ...current.notifications, ...(source.notifications || {}) },
      };
      saveSettings(merged, now(), { syncToLibrary: true });
      if (sync) sync.markLocalChange();
      emit();
      return settingsRecord.settings;
    },

    /** Run a sync now and adopt newer settings. Returns the sync status. */
    async syncNow() {
      if (!sync) return { state: 'local-only', reason: 'guest', lastSyncAt: 0, pending: false };
      const status = await sync.sync();
      adoptSyncedPreferences();
      emit();
      return status;
    },
  };
}

/** @param {any} error */
function toAccountError(error) {
  const code = error && typeof error.code === 'string' ? error.code : 'unavailable';
  return new AccountError(code, error instanceof Error ? error.message : 'Sign-in failed');
}
