import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DICTIONARIES,
  MESSAGE_KEYS,
  createTranslator,
  detectLanguage,
  en,
  de,
  formatClock,
  formatDayMonth,
  formatDuration,
  formatHoursMinutes,
  formatNumber,
  formatWeekdayDate,
  interpolate,
  translate,
  translatePlural,
} from '../../src/features/design/i18n.ts';

const EMOJI = /\p{Extended_Pictographic}/u;

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

test('English and German dictionaries have exactly the same keys', () => {
  const enKeys = Object.keys(en).sort();
  const deKeys = Object.keys(de).sort();
  assert.deepEqual(deKeys, enKeys);
  assert.deepEqual(MESSAGE_KEYS.slice().sort(), enKeys);
  assert.ok(enKeys.length > 150, `expected a full dictionary, got ${enKeys.length} keys`);
});

test('every string is non-empty, placeholder-matched, curly-quoted and emoji-free', () => {
  for (const key of MESSAGE_KEYS) {
    for (const lang of ['en', 'de'] as const) {
      const value = DICTIONARIES[lang][key];
      assert.equal(typeof value, 'string', `${lang}.${key}`);
      assert.ok(value.trim().length > 0, `${lang}.${key} is empty`);
      assert.equal(EMOJI.test(value), false, `${lang}.${key} contains an emoji or pictograph`);
      assert.equal(value.includes('...'), false, `${lang}.${key} uses three dots instead of …`);
      assert.equal(value.includes('"'), false, `${lang}.${key} uses a straight double quote`);
      assert.deepEqual(
        placeholders(value),
        placeholders(en[key]),
        `${lang}.${key} placeholders differ from English`,
      );
    }
  }
});

test('plural keys exist in both languages', () => {
  const pluralKeys = Object.keys(en).filter((k) => k.endsWith('_other'));
  assert.ok(pluralKeys.length >= 7);
  for (const key of pluralKeys) {
    const one = key.replace(/_other$/, '_one');
    assert.ok(one in en, `missing en ${one}`);
    assert.ok(one in de, `missing de ${one}`);
    assert.ok(key in de, `missing de ${key}`);
  }
});

test('interpolation replaces known placeholders and leaves unknown ones', () => {
  assert.equal(interpolate('Hello {name}, {n} left', { name: 'Mara', n: 3 }), 'Hello Mara, 3 left');
  assert.equal(interpolate('Hello {name}', {}), 'Hello {name}');
  assert.equal(interpolate('No vars', { name: 'x' }), 'No vars');
});

test('plural selection follows English and German rules', () => {
  assert.equal(translatePlural('en', 'count.songs_other', 1), '1 song');
  assert.equal(translatePlural('en', 'count.songs_other', 0), '0 songs');
  assert.equal(translatePlural('en', 'count.songs_other', 7), '7 songs');
  assert.equal(translatePlural('de', 'count.songs_other', 1), '1 Song');
  assert.equal(translatePlural('de', 'count.songs_other', 2), '2 Songs');
  assert.equal(translatePlural('en', 'count.mixes_other', 4), '4 mixes');
  assert.equal(translatePlural('de', 'count.mixes_other', 4), '4 Mixe');
  assert.equal(translatePlural('de', 'home.addedDaysAgo_other', 1), 'Vor 1 Tag hinzugefügt');
  assert.equal(translatePlural('de', 'home.addedDaysAgo_other', 3), 'Vor 3 Tagen hinzugefügt');
  const t = createTranslator('de');
  assert.equal(t('home.greeting.line', { greeting: t('home.greeting.evening'), name: 'Mara' }), 'Guten Abend, Mara.');
  assert.equal(t.plural('count.plays_other', 34), '34 Wiedergaben diese Woche');
  assert.equal(t.language, 'de');
});

test('German copy reads naturally at key touch points', () => {
  assert.equal(translate('de', 'tab.home'), 'Start');
  assert.equal(translate('de', 'section.continue'), 'Weiterhören');
  assert.equal(translate('de', 'section.made'), 'Für dich gemacht');
  assert.equal(translate('de', 'section.trending'), 'Im Trend');
  assert.equal(translate('de', 'w.nowPlaying'), 'Läuft gerade');
  assert.equal(translate('de', 'w.sleepTimer'), 'Einschlaftimer');
  assert.equal(translate('de', 'panel.contrast'), 'Kontrastprüfung');
  assert.equal(translate('de', 'theme.bloom'), 'Blüte');
  // Unknown keys fall through to the key itself rather than throwing.
  assert.equal(translate('de', 'missing.key' as never), 'missing.key');
});

test('detectLanguage prefers German browser languages', () => {
  assert.equal(detectLanguage({ language: 'de-DE', languages: ['de-DE', 'en-US'] }), 'de');
  assert.equal(detectLanguage({ language: 'de-AT' }), 'de');
  assert.equal(detectLanguage({ language: 'en-GB', languages: ['en-GB'] }), 'en');
  assert.equal(detectLanguage({ language: 'fr-FR' }), 'en');
  assert.equal(detectLanguage({ languages: ['de-CH', 'fr'] }), 'de');
  assert.equal(detectLanguage(null), 'en');
  assert.equal(detectLanguage(undefined), 'en');
});

test('date, time and number formatting use Intl for each language', () => {
  const d = new Date(2026, 11, 24, 21, 48, 0);
  assert.equal(formatDuration(214), '3:34');
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(59.6), '1:00');
  assert.equal(formatClock(d, 'en'), '21:48');
  assert.equal(formatClock(d, 'de'), '21:48');
  const enDay = formatDayMonth(d, 'en');
  const deDay = formatDayMonth(d, 'de');
  assert.ok(enDay.includes('24') && enDay.includes('December'), enDay);
  assert.ok(deDay.includes('24') && deDay.includes('Dezember'), deDay);
  const enFull = formatWeekdayDate(d, 'en');
  const deFull = formatWeekdayDate(d, 'de');
  // 24 December 2026 is a Thursday.
  assert.ok(enFull.includes('Thursday'), enFull);
  assert.ok(deFull.includes('Donnerstag'), deFull);
  assert.ok(enDay.includes('24') && enDay.includes('December') && !enDay.includes('Thursday'), enDay);
  assert.equal(formatHoursMinutes(112, 'en'), '1 h 52 min');
  assert.equal(formatHoursMinutes(112, 'de'), '1 Std. 52 Min.');
  assert.equal(formatHoursMinutes(45, 'en'), '45 min');
  assert.equal(formatHoursMinutes(60, 'de'), '1 Std.');
  assert.equal(formatNumber(1234.5, 'de'), new Intl.NumberFormat('de-DE').format(1234.5));
});
