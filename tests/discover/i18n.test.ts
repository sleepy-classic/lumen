import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, STRING_KEYS, placeholdersOf, t } from '../../src/features/discover/i18n.ts';

// Emoji and pictograph ranges. The product rule is: no emoji and no drawn glyphs in UI strings.
const EMOJI_RE = /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{1F1E6}-\u{1F1FF}]/u;
// Arrows, triangles, geometric shapes and dingbats count as drawn glyphs for buttons.
const GLYPH_RE = /[\u2190-\u21FF\u25A0-\u25FF\u2B00-\u2BFF\u2700-\u27BF\u{1F780}-\u{1F7FF}]/u;

test('English and German define exactly the same keys', () => {
  const enKeys = Object.keys(STRINGS.en).sort();
  const deKeys = Object.keys(STRINGS.de).sort();
  assert.deepEqual(deKeys, enKeys);
  assert.deepEqual(STRING_KEYS.slice().sort(), enKeys);
  assert.ok(enKeys.length > 150, 'the UI dictionary is complete');
});

test('no string is empty and every placeholder matches across languages', () => {
  for (const key of STRING_KEYS) {
    assert.ok(STRINGS.en[key].trim().length > 0, `en ${key}`);
    assert.ok(STRINGS.de[key].trim().length > 0, `de ${key}`);
    assert.deepEqual(placeholdersOf(STRINGS.en[key]), placeholdersOf(STRINGS.de[key]), `placeholders of ${key}`);
  }
});

test('no UI string contains emoji or drawn button glyphs', () => {
  for (const lang of ['en', 'de'] as const) {
    for (const key of STRING_KEYS) {
      const value = STRINGS[lang][key];
      assert.ok(!EMOJI_RE.test(value), `emoji in ${lang}.${key}: ${value}`);
      assert.ok(!GLYPH_RE.test(value), `glyph in ${lang}.${key}: ${value}`);
    }
  }
});

test('t fills placeholders and leaves unknown ones visible', () => {
  assert.equal(t('en', 'count.showing', { shown: 10, total: '732,743' }), 'Showing 10 of 732,743 matching items in the free catalog.');
  assert.equal(t('de', 'count.showing', { shown: 10, total: '732.743' }), 'Es werden 10 von 732.743 passenden Einträgen im freien Katalog angezeigt.');
  assert.equal(t('en', 'common.licenceLinkLabel', { name: 'CC BY 4.0' }), 'Licence: CC BY 4.0. Opens in a new tab.');
  assert.equal(t('en', 'count.showing', { shown: 1 }), 'Showing 1 of {total} matching items in the free catalog.');
  assert.equal(t('en', 'home.title'), 'Discover free music');
});

test('German strings are actually German for key labels', () => {
  assert.equal(t('de', 'nav.home'), 'Start');
  assert.equal(t('de', 'home.releases.title'), 'Neue Veröffentlichungen');
  assert.equal(t('de', 'prompt.disclaimer').startsWith('Schlagwort-Regeln, keine KI.'), true);
  assert.equal(t('de', 'state.emptyFeed').includes('Archiv-Zählung ist 0'), true);
  assert.equal(t('en', 'prompt.disclaimer').startsWith('Keyword rules, not AI.'), true);
  assert.equal(t('en', 'common.ruleBased'), 'Rule-based. No AI is used.');
  assert.equal(t('de', 'common.ruleBased'), 'Regelbasiert. Es wird keine KI verwendet.');
});

test('voice error strings exist for every documented error group', () => {
  for (const key of ['search.voiceError.notAllowed', 'search.voiceError.noSpeech', 'search.voiceError.network', 'search.voiceError.generic'] as const) {
    assert.ok(t('en', key).length > 5, key);
    assert.ok(t('de', key).length > 5, key);
  }
});
