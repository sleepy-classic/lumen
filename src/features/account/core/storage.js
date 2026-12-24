// Storage helpers. Every key is prefixed with "lumen." so the shell can list them.

export const STORAGE_KEYS = Object.freeze({
  session: 'lumen.account.session',
  settings: 'lumen.account.settings',
  profilePrefix: 'lumen.account.profile.',
  library: 'lumen.account.library.v1',
  syncMeta: 'lumen.account.sync.meta',
  demoAccounts: 'lumen.demo.accounts',
});

/**
 * In-memory Storage implementation. Used by tests and as a fallback when
 * localStorage is blocked (private mode, quota, disabled cookies).
 * @param {Record<string, string>} [initial]
 */
export function createMemoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    /** @param {string} key */
    getItem(key) {
      return map.has(key) ? map.get(key) ?? null : null;
    },
    /** @param {string} key @param {string} value */
    setItem(key, value) {
      map.set(key, String(value));
    },
    /** @param {string} key */
    removeItem(key) {
      map.delete(key);
    },
    /** @param {number} index */
    key(index) {
      return [...map.keys()][index] ?? null;
    },
    get length() {
      return map.size;
    },
  };
}

/**
 * Return a working Storage, or an in-memory one when the browser blocks it.
 * @param {'localStorage' | 'sessionStorage'} [kind]
 */
export function safeStorage(kind = 'localStorage') {
  try {
    const store = /** @type {any} */ (globalThis)[kind];
    if (!store) throw new Error('unavailable');
    const probe = '__lumen_probe__';
    store.setItem(probe, '1');
    store.removeItem(probe);
    return /** @type {Storage} */ (store);
  } catch {
    return /** @type {Storage} */ (/** @type {unknown} */ (createMemoryStorage()));
  }
}

/**
 * Read and parse JSON. Returns the fallback for missing or broken data.
 * The value is intentionally unchecked: every caller sanitizes its own shape.
 * @param {Storage} storage
 * @param {string} key
 * @param {any} [fallback]
 * @returns {any}
 */
export function readJson(storage, key, fallback = null) {
  try {
    const raw = storage.getItem(key);
    if (raw == null) return fallback;
    const value = JSON.parse(raw);
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}

/**
 * @param {Storage} storage
 * @param {string} key
 * @param {any} value
 * @returns {boolean} true when the write went through.
 */
export function writeJson(storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** @param {Storage} storage @param {string} key */
export function removeKey(storage, key) {
  try {
    storage.removeItem(key);
  } catch {
    // Nothing to do: storage is unavailable.
  }
}

/** @returns {string} */
export function randomId(prefix = 'id') {
  const cryptoObj = globalThis.crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') {
    return `${prefix}_${cryptoObj.randomUUID()}`;
  }
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${random}`;
}
