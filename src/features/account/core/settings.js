// Account settings: language, explicit filter, private session, notifications.
// Pure functions only; the account service persists the result.

export const LANGUAGES = Object.freeze(['en', 'de']);
export const EXPLICIT_MODES = Object.freeze(['all', 'clean']);

/** @typedef {{ newFollower: boolean, comments: boolean, liveInvite: boolean, friendActivity: boolean }} NotificationPrefs */

export const NOTIFICATION_TYPES = Object.freeze(['newFollower', 'comments', 'liveInvite', 'friendActivity']);

/**
 * @typedef {Object} Settings
 * @property {'en' | 'de'} language
 * @property {'all' | 'clean'} explicitFilter
 * @property {boolean} privateSession
 * @property {NotificationPrefs} notifications
 */

/** @type {Settings} */
export const DEFAULT_SETTINGS = Object.freeze({
  language: 'en',
  explicitFilter: 'all',
  privateSession: false,
  notifications: Object.freeze({
    newFollower: true,
    comments: true,
    liveInvite: true,
    friendActivity: false,
  }),
});

/**
 * Merge unknown input into valid settings. Unknown keys are dropped and bad
 * values fall back to the base value. Never throws.
 * @param {any} input
 * @param {Settings} [base]
 * @returns {Settings}
 */
export function sanitizeSettings(input, base = DEFAULT_SETTINGS) {
  const source = input && typeof input === 'object' ? input : {};
  const baseNotifications = { ...DEFAULT_SETTINGS.notifications, ...(base.notifications || {}) };
  const rawNotifications = source.notifications && typeof source.notifications === 'object' ? source.notifications : {};
  /** @type {NotificationPrefs} */
  const notifications = {
    newFollower: coerceBool(rawNotifications.newFollower, baseNotifications.newFollower),
    comments: coerceBool(rawNotifications.comments, baseNotifications.comments),
    liveInvite: coerceBool(rawNotifications.liveInvite, baseNotifications.liveInvite),
    // "See what friends play" and its notifications are OFF by default.
    friendActivity: coerceBool(rawNotifications.friendActivity, baseNotifications.friendActivity),
  };
  return {
    language: LANGUAGES.includes(source.language) ? source.language : LANGUAGES.includes(base.language) ? base.language : 'en',
    explicitFilter: EXPLICIT_MODES.includes(source.explicitFilter)
      ? source.explicitFilter
      : EXPLICIT_MODES.includes(base.explicitFilter)
        ? base.explicitFilter
        : 'all',
    privateSession: coerceBool(source.privateSession, Boolean(base.privateSession)),
    notifications,
  };
}

/**
 * @param {any} value
 * @param {boolean} fallback
 * @returns {boolean}
 */
function coerceBool(value, fallback) {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * Private session stops sharing and taste tracking. It never blocks playback.
 * @param {Settings} settings
 */
export function canShareActivity(settings) {
  return !settings.privateSession;
}

/** @returns {'unsupported' | 'default' | 'granted' | 'denied'} */
export function getNotificationPermission() {
  const NotificationApi = /** @type {any} */ (globalThis).Notification;
  if (!NotificationApi || typeof NotificationApi.permission !== 'string') return 'unsupported';
  return NotificationApi.permission;
}

/**
 * Ask the browser for notification permission. Call this only from a click.
 * @returns {Promise<'unsupported' | 'default' | 'granted' | 'denied'>}
 */
export async function requestNotificationPermission() {
  const NotificationApi = /** @type {any} */ (globalThis).Notification;
  if (!NotificationApi || typeof NotificationApi.requestPermission !== 'function') return 'unsupported';
  try {
    return await NotificationApi.requestPermission();
  } catch {
    return 'denied';
  }
}
