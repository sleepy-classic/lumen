// Public entry for the account area (features 99-105).
// The shell calls createAccountArea() once and passes the result around.

import { createAccountService, AccountError, isValidEmail, isValidPassword } from './core/account.js';
import { createDemoAuth, createSupabaseAuth, AuthError, normalizeSession } from './core/auth.js';
import { createI18n, formatDateTime, formatRelative, LOCALES, MESSAGES } from './core/i18n.js';
import {
  DEFAULT_SETTINGS,
  NOTIFICATION_TYPES,
  canShareActivity,
  getNotificationPermission,
  requestNotificationPermission,
  sanitizeSettings,
} from './core/settings.js';
import { filterTracks, isTrackAllowed, trackIsExplicit } from './core/explicit.js';
import {
  createLibraryAdapter,
  createLocalRemote,
  createSyncEngine,
  createSupabaseRemote,
  createEmptySnapshot,
  mergeSnapshots,
  sanitizeSnapshot,
} from './core/sync.js';
import { createSupabaseClient, createRealtime, assertPublicKey, decodeJwtPayload, SupabaseError, toQuery } from './core/supabase.js';
import { STORAGE_KEYS, createMemoryStorage, safeStorage } from './core/storage.js';
export { createAccountView } from './ui/account-view.js';

export {
  AccountError,
  AuthError,
  normalizeSession,
  createAccountService,
  createDemoAuth,
  createSupabaseAuth,
  createI18n,
  createLibraryAdapter,
  createLocalRemote,
  createSyncEngine,
  createSupabaseRemote,
  createSupabaseClient,
  createRealtime,
  createEmptySnapshot,
  mergeSnapshots,
  sanitizeSnapshot,
  assertPublicKey,
  decodeJwtPayload,
  SupabaseError,
  toQuery,
  DEFAULT_SETTINGS,
  NOTIFICATION_TYPES,
  LOCALES,
  MESSAGES,
  STORAGE_KEYS,
  createMemoryStorage,
  safeStorage,
  sanitizeSettings,
  canShareActivity,
  getNotificationPermission,
  requestNotificationPermission,
  filterTracks,
  isTrackAllowed,
  trackIsExplicit,
  isValidEmail,
  isValidPassword,
  formatDateTime,
  formatRelative,
};

/**
 * Wire storage, auth, sync, the account service and i18n.
 *
 * @param {Object} [options]
 * @param {Storage} [options.storage] Defaults to localStorage with memory fallback.
 * @param {Storage} [options.sessionStorage] Defaults to options.storage.
 * @param {{ url: string, anonKey: string }} [options.supabase] Public-safe config. When absent, a local demo auth and a local demo remote are used.
 * @param {any} [options.auth] Custom auth adapter: { kind, signUp, signIn, refresh, signOut }.
 * @param {any} [options.remote] Custom sync remote: { pull, push }.
 * @param {{ read: () => any, write: (snapshot: any) => boolean }} [options.adapter] Custom library adapter (defaults to key lumen.account.library.v1).
 * @param {boolean} [options.autoSync] Defaults to true (sync 800 ms after a local change).
 * @param {() => boolean} [options.online]
 * @param {() => number} [options.now]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createAccountArea(options = {}) {
  const storage = options.storage || safeStorage('localStorage');
  const sessionStorage = options.sessionStorage || options.storage || safeStorage('localStorage');
  const now = options.now || (() => Date.now());
  const supabase = options.supabase
    ? createSupabaseClient({ url: options.supabase.url, anonKey: options.supabase.anonKey, fetchImpl: options.fetchImpl })
    : null;
  const auth = options.auth || (supabase ? createSupabaseAuth(supabase) : createDemoAuth({ storage, now }));
  const remote = options.remote || (supabase ? createSupabaseRemote(supabase, { now }) : createLocalRemote(storage, { now }));
  const adapter = options.adapter || createLibraryAdapter(storage);

  // The sync engine asks the account for a fresh token; the account holds the
  // sync engine for status. Wire both through one reference.
  /** @type {ReturnType<typeof createAccountService> | null} */
  let accountRef = null;
  const sync = createSyncEngine({
    adapter,
    remote,
    storage,
    now,
    online: options.online,
    autoSync: options.autoSync !== false,
    onStatus: () => {
      accountRef?.notifyChange();
    },
    getSession: async () => {
      if (!accountRef) return null;
      const accessToken = await accountRef.getAccessToken();
      const state = accountRef.getState();
      if (!accessToken || !state.user) return null;
      return { userId: state.user.id, accessToken };
    },
  });

  const account = createAccountService({ storage, sessionStorage, auth, sync, adapter, now });
  accountRef = account;

  const i18n = createI18n(account.getSettings().language);
  account.onChange((state) => {
    if (state.settings.language !== i18n.getLocale()) i18n.setLocale(state.settings.language);
  });

  return {
    storage,
    sessionStorage,
    supabase,
    auth,
    remote,
    adapter,
    sync,
    account,
    i18n,
    /** @param {'en' | 'de'} language */
    setLanguage(language) {
      return account.updateSettings({ language });
    },
  };
}
