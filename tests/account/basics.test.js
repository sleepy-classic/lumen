import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createI18n,
  MESSAGES,
  LOCALES,
  formatRelative,
} from '../../src/features/account/core/i18n.js';
import {
  DEFAULT_SETTINGS,
  sanitizeSettings,
  canShareActivity,
  getNotificationPermission,
  requestNotificationPermission,
} from '../../src/features/account/core/settings.js';
import {
  trackIsExplicit,
  isTrackAllowed,
  filterTracks,
} from '../../src/features/account/core/explicit.js';

test('i18n: every English key exists in German and the other way round', () => {
  const en = Object.keys(MESSAGES.en).sort();
  const de = Object.keys(MESSAGES.de).sort();
  assert.deepEqual(de, en);
  for (const locale of LOCALES) {
    for (const [key, value] of Object.entries(MESSAGES[locale])) {
      assert.ok(value.trim().length > 0, `${locale}:${key} is empty`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(value), `${locale}:${key} contains an emoji`);
    }
  }
});

test('i18n: t() interpolates, falls back to English, and keeps unknown keys visible', () => {
  const i18n = createI18n('de');
  assert.equal(i18n.t('friends.taste.score', { score: 87 }), '87% Übereinstimmung');
  i18n.setLocale('en');
  assert.equal(i18n.t('friends.taste.score', { score: 87 }), '87% match');
  assert.equal(i18n.t('does.not.exist'), 'does.not.exist');
  assert.equal(i18n.t('common.playedAgo', { time: '5 min ago' }), 'Played 5 min ago');
});

test('i18n: locale changes notify listeners and ignore unknown locales', () => {
  const i18n = createI18n('en');
  const seen = [];
  i18n.onLocaleChange((locale) => seen.push(locale));
  i18n.setLocale('fr');
  assert.equal(i18n.getLocale(), 'en');
  i18n.setLocale('de');
  assert.deepEqual(seen, ['de']);
});

test('i18n: formatRelative speaks English and German', () => {
  const now = 1_700_000_000_000;
  assert.match(formatRelative(now - 5 * 60_000, now, 'en'), /5 minutes ago/);
  assert.match(formatRelative(now - 2 * 3_600_000, now, 'de'), /vor 2 Stunden/);
});

test('settings: defaults keep friend sharing and its notification off', () => {
  assert.equal(DEFAULT_SETTINGS.notifications.friendActivity, false);
  assert.equal(DEFAULT_SETTINGS.notifications.newFollower, true);
  assert.equal(DEFAULT_SETTINGS.privateSession, false);
  assert.equal(DEFAULT_SETTINGS.explicitFilter, 'all');
  assert.equal(DEFAULT_SETTINGS.language, 'en');
});

test('settings: sanitizeSettings drops unknown keys and repairs bad values', () => {
  const clean = sanitizeSettings({
    language: 'fr',
    explicitFilter: 'nuclear',
    privateSession: 'yes',
    notifications: { friendActivity: true, newFollower: 'no', unknown: true },
    hacker: true,
  });
  assert.equal(clean.language, 'en');
  assert.equal(clean.explicitFilter, 'all');
  assert.equal(clean.privateSession, false);
  assert.equal(clean.notifications.friendActivity, true);
  assert.equal(clean.notifications.newFollower, true);
  assert.equal('unknown' in clean.notifications, false);
  assert.equal('hacker' in clean, false);
  assert.equal(sanitizeSettings(null).language, 'en');
});

test('settings: private session stops sharing, never playback', () => {
  assert.equal(canShareActivity({ ...DEFAULT_SETTINGS, privateSession: false }), true);
  assert.equal(canShareActivity({ ...DEFAULT_SETTINGS, privateSession: true }), false);
});

test('settings: notification permission helpers degrade without Notification', async () => {
  const original = globalThis.Notification;
  try {
    delete globalThis.Notification;
    assert.equal(getNotificationPermission(), 'unsupported');
    assert.equal(await requestNotificationPermission(), 'unsupported');
  } finally {
    if (original !== undefined) globalThis.Notification = original;
  }
});

test('explicit filter: metadata only, clean mode hides flagged tracks and keeps unknown ones', () => {
  const tracks = [
    { id: '1', title: 'Clean', explicit: false },
    { id: '2', title: 'Flagged', explicit: true },
    { id: '3', title: 'Rated', contentRating: 'explicit' },
    { id: '4', title: 'No label' },
    { id: '5', title: 'Says explicit in title only' },
  ];
  assert.equal(trackIsExplicit(tracks[1]), true);
  assert.equal(trackIsExplicit(tracks[2]), true);
  assert.equal(trackIsExplicit(tracks[4]), false);
  assert.equal(trackIsExplicit(null), false);
  assert.deepEqual(
    filterTracks(tracks, 'clean').map((t) => t.id),
    ['1', '4', '5'],
  );
  assert.equal(filterTracks(tracks, 'all').length, 5);
  assert.equal(isTrackAllowed(tracks[1], 'all'), true);
  assert.equal(isTrackAllowed(tracks[1], 'clean'), false);
  assert.deepEqual(filterTracks(null, 'clean'), []);
});
