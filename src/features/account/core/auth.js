// Auth adapters. Both return the same shapes:
//   session = { accessToken, refreshToken, expiresAt, user: { id, email } }

import { readJson, writeJson, STORAGE_KEYS } from './storage.js';

export class AuthError extends Error {
  /** @param {string} message @param {string} code */
  constructor(message, code) {
    super(message);
    this.name = 'AuthError';
    this.code = code;
  }
}

/**
 * @param {any} raw
 * @param {number} [now]
 * @returns {{ accessToken: string, refreshToken: string | null, expiresAt: number, user: { id: string, email: string } } | null}
 */
export function normalizeSession(raw, now = Date.now()) {
  if (!raw || typeof raw.access_token !== 'string' || !raw.user || !raw.user.id) return null;
  const expiresAt =
    typeof raw.expires_at === 'number'
      ? raw.expires_at * 1000
      : now + (typeof raw.expires_in === 'number' ? raw.expires_in : 3600) * 1000;
  return {
    accessToken: raw.access_token,
    refreshToken: typeof raw.refresh_token === 'string' ? raw.refresh_token : null,
    expiresAt,
    user: { id: String(raw.user.id), email: String(raw.user.email || '') },
  };
}

/**
 * @param {ReturnType<typeof import('./supabase.js').createSupabaseClient>} client
 */
export function createSupabaseAuth(client) {
  /** @param {any} error */
  function mapError(error) {
    const status = error && typeof error.status === 'number' ? error.status : 0;
    const message = String((error && error.message) || '').toLowerCase();
    if (status === 400 || status === 401 || message.includes('invalid') || message.includes('credentials')) {
      return new AuthError('Invalid email or password.', 'invalid-credentials');
    }
    if (message.includes('already') || status === 422) {
      return new AuthError('This email is already registered.', 'email-taken');
    }
    return new AuthError('Sign-in is not available right now.', 'unavailable');
  }

  return {
    kind: 'supabase',
    /** @param {string} email @param {string} password */
    async signUp(email, password) {
      try {
        const data = await client.signUp(email, password);
        return { session: normalizeSession(data), needsConfirmation: !data.session };
      } catch (error) {
        throw mapError(error);
      }
    },
    /** @param {string} email @param {string} password */
    async signIn(email, password) {
      try {
        const data = await client.signInWithPassword(email, password);
        const session = normalizeSession(data);
        if (!session) throw new AuthError('Sign-in is not available right now.', 'unavailable');
        return { session };
      } catch (error) {
        if (error instanceof AuthError) throw error;
        throw mapError(error);
      }
    },
    /** @param {{ refreshToken: string | null }} session */
    async refresh(session) {
      if (!session.refreshToken) return null;
      try {
        const data = await client.refreshSession(session.refreshToken);
        return normalizeSession(data);
      } catch {
        return null;
      }
    },
    /** @param {{ accessToken: string }} session */
    async signOut(session) {
      try {
        await client.signOut(session.accessToken);
      } catch {
        // The local session is cleared even when the server call fails.
      }
    },
  };
}

/** @param {string} text */
async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(`lumen-demo:${text}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Local demo auth. Accounts live in this browser only and are NOT secure.
 * It exists so the demo page and tests can run without a Supabase project.
 * @param {{ storage: Storage, now?: () => number, sessionMs?: number }} options
 */
export function createDemoAuth(options) {
  const storage = options.storage;
  const now = options.now || (() => Date.now());
  const sessionMs = options.sessionMs ?? 7 * 24 * 60 * 60 * 1000;
  /** @returns {Record<string, { id: string, email: string, passwordHash: string }>} */
  const loadAccounts = () => readJson(storage, STORAGE_KEYS.demoAccounts, {});

  /** @param {string} email @param {any} account */
  function makeSession(email, account) {
    return {
      accessToken: `demo.${btoa(account.id)}`,
      refreshToken: `demo-refresh.${btoa(account.id)}`,
      expiresAt: now() + sessionMs,
      user: { id: account.id, email },
    };
  }

  return {
    kind: 'demo',
    /** @param {string} email @param {string} password */
    async signUp(email, password) {
      const key = email.trim().toLowerCase();
      const accounts = loadAccounts();
      if (accounts[key]) throw new AuthError('This email is already registered.', 'email-taken');
      const id = `u_${(await sha256Hex(`${key}:${now()}:${Math.random()}`)).slice(0, 16)}`;
      const account = { id, email: key, passwordHash: await sha256Hex(password) };
      accounts[key] = account;
      writeJson(storage, STORAGE_KEYS.demoAccounts, accounts);
      return { session: makeSession(key, account), needsConfirmation: false };
    },
    /** @param {string} email @param {string} password */
    async signIn(email, password) {
      const key = email.trim().toLowerCase();
      const account = loadAccounts()[key];
      if (!account || account.passwordHash !== (await sha256Hex(password))) {
        throw new AuthError('Invalid email or password.', 'invalid-credentials');
      }
      return { session: makeSession(key, account) };
    },
    /** @param {{ user: { id: string, email: string } }} session */
    async refresh(session) {
      return {
        accessToken: `demo.${btoa(session.user.id)}`,
        refreshToken: `demo-refresh.${btoa(session.user.id)}`,
        expiresAt: now() + sessionMs,
        user: session.user,
      };
    },
    async signOut() {
      return undefined;
    },
  };
}
