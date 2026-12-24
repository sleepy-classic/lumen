import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS,
  FONT_SCALES,
  MODES,
  THEMES,
  getTheme,
  listThemeIds,
  resolveTheme,
  swatchColors,
  themeContrast,
  tokensFromTheme,
} from '../../src/features/design/themes.ts';
import { contrastRatio, normalizeHex, relativeLuminance } from '../../src/features/design/contrast.ts';
import {
  STORAGE_KEYS,
  createMemoryStorage,
  loadHomeOrder,
  loadSettings,
  sanitizeSettings,
  saveHomeOrder,
  saveSettings,
} from '../../src/features/design/store.ts';
import { defaultHomeOrder } from '../../src/features/design/home-order.ts';

test('five themes and two modes exist with stable ids', () => {
  assert.equal(THEMES.length, 5);
  assert.deepEqual(listThemeIds(), ['solar', 'tide', 'bloom', 'grove', 'iris']);
  assert.deepEqual([...MODES], ['dark', 'light']);
  assert.deepEqual([...FONT_SCALES], [0.9, 1, 1.1, 1.25]);
  for (const theme of THEMES) {
    assert.ok(theme.nameKey.startsWith('theme.'));
    assert.ok(theme.modes.dark && theme.modes.light);
  }
  assert.equal(getTheme('solar')?.id, 'solar');
  assert.equal(getTheme('missing'), undefined);
});

test('every shipped theme passes the 4.5:1 body-text gate in both modes', () => {
  for (const theme of THEMES) {
    for (const mode of MODES) {
      const resolved = resolveTheme({ themeId: theme.id, mode, customAccent: null });
      const report = themeContrast(resolved);
      const failing = report.checks.filter((c) => !c.passes).map((c) => `${c.id} ${c.ratio.toFixed(2)}`);
      assert.equal(report.passes, true, `${theme.id}/${mode} fails: ${failing.join(', ')}`);
      assert.ok(report.bodyRatio >= 4.5, `${theme.id}/${mode} body ratio ${report.bodyRatio}`);
      for (const check of report.checks) {
        assert.ok(check.ratio >= 4.5, `${theme.id}/${mode} ${check.id} = ${check.ratio}`);
      }
    }
  }
});

test('dark modes are dark and light modes are light', () => {
  for (const theme of THEMES) {
    const dark = resolveTheme({ themeId: theme.id, mode: 'dark', customAccent: null });
    const light = resolveTheme({ themeId: theme.id, mode: 'light', customAccent: null });
    assert.ok(relativeLuminance(dark.bg) < 0.03, `${theme.id} dark bg is not dark`);
    assert.ok(relativeLuminance(light.bg) > 0.7, `${theme.id} light bg is not light`);
    assert.equal(dark.accent, theme.modes.dark.accent);
    assert.equal(light.text, theme.modes.light.text);
  }
});

test('tokens cover every colour the stylesheets read', () => {
  const expected = [
    '--lu-bg', '--lu-surface', '--lu-surface-strong', '--lu-text', '--lu-text-muted',
    '--lu-accent', '--lu-accent-2', '--lu-accent-3', '--lu-on-accent', '--lu-accent-text',
    '--lu-aura-1', '--lu-aura-2', '--lu-aura-3', '--lu-aura-4', '--lu-border',
    '--lu-glass-hi', '--lu-glass-lo', '--lu-glass-inset', '--lu-glass-inset-strong',
    '--lu-edge-hi', '--lu-edge-lo', '--lu-edge-shade', '--lu-sheen', '--lu-shadow',
    '--lu-shadow-soft', '--lu-focus', '--lu-selection', '--lu-scrim', '--lu-track',
    '--lu-chip', '--lu-chip-hover', '--lu-danger', '--lu-success',
  ];
  const tokens = tokensFromTheme(resolveTheme(DEFAULT_SETTINGS));
  assert.deepEqual(Object.keys(tokens).sort(), [...expected].sort());
  for (const name of expected) assert.ok(tokens[name].length > 0, `${name} is empty`);
  // Focus ring colour is the readable accent text, so it reaches 4.5:1 on the ground.
  assert.equal(tokens['--lu-focus'], tokens['--lu-accent-text']);
  assert.ok(contrastRatio(tokens['--lu-focus'], tokens['--lu-bg']) >= 4.5);
  // Deterministic output for a given theme.
  assert.deepEqual(tokens, tokensFromTheme(resolveTheme(DEFAULT_SETTINGS)));
});

test('custom accent drives accent, aura and keeps the contrast gate green', () => {
  const accents = ['#e0457a', '#ffe066', '#1a2b8f', '#808080', '#00ffcc', '#ff0000', '#f5f5f5', '#101010'];
  for (const mode of MODES) {
    for (const hex of accents) {
      const resolved = resolveTheme({ themeId: 'solar', mode, customAccent: hex });
      assert.equal(resolved.accent, hex);
      assert.equal(resolved.aura[0], hex);
      assert.equal(resolved.accentSource, 'custom');
      assert.ok(contrastRatio(resolved.accentText, resolved.bg) >= 4.5, `${hex} ${mode} accentText`);
      assert.ok(contrastRatio(resolved.accentText, resolved.surfaceStrong) >= 4.5, `${hex} ${mode} accentText glass`);
      assert.ok(contrastRatio(resolved.onAccent, resolved.accent) >= 4.5, `${hex} ${mode} button ink`);
      const report = themeContrast(resolved);
      assert.equal(report.passes, true, `${hex} ${mode} should pass: ${JSON.stringify(report.checks.filter((c) => !c.passes))}`);
    }
  }
  // Hex is normalised and the theme accent is used when no custom accent is set.
  assert.equal(resolveTheme({ themeId: 'tide', mode: 'dark', customAccent: '#ABC' }).accent, '#aabbcc');
  const plain = resolveTheme({ themeId: 'tide', mode: 'dark', customAccent: null });
  assert.equal(plain.accentSource, 'theme');
  assert.equal(plain.accent, '#32e0c4');
  // Garbage falls back to the theme accent instead of breaking.
  assert.equal(normalizeHex('nope'), null);
  const fallback = resolveTheme({ themeId: 'tide', mode: 'dark', customAccent: 'nope' });
  assert.equal(fallback.accent, '#32e0c4');
});

test('unknown theme ids fall back to the first theme', () => {
  const resolved = resolveTheme({ themeId: 'does-not-exist', mode: 'light', customAccent: null });
  assert.equal(resolved.id, 'solar');
  assert.equal(resolved.mode, 'light');
});

test('swatchColors previews a theme in the requested mode', () => {
  const dark = swatchColors('grove', 'dark');
  const light = swatchColors('grove', 'light');
  assert.equal(dark.bg, '#06100b');
  assert.equal(light.bg, '#ecf4e9');
  assert.equal(dark.accent, '#9fe870');
  assert.notDeepEqual(dark.aura, light.aura);
  const custom = swatchColors('grove', 'dark', '#e0457a');
  assert.equal(custom.accent, '#e0457a');
});

test('sanitizeSettings coerces bad input and keeps valid values', () => {
  const base = { ...DEFAULT_SETTINGS, themeId: 'tide', language: 'de' as const };
  const cleaned = sanitizeSettings(
    {
      themeId: 'bloom',
      mode: 'light',
      customAccent: '#ABC',
      fontScale: 1.25,
      smoothMotion: false,
      haptics: false,
      language: 'en',
    },
    base,
  );
  assert.deepEqual(cleaned, {
    themeId: 'bloom',
    mode: 'light',
    customAccent: '#aabbcc',
    fontScale: 1.25,
    smoothMotion: false,
    haptics: false,
    language: 'en',
  });

  const junk = sanitizeSettings(
    { themeId: 'nope', mode: 'sepia', customAccent: 'red', fontScale: 3, smoothMotion: 'yes', haptics: 0, language: 'fr' },
    base,
  );
  assert.deepEqual(junk, base);

  // Invalid accent string falls back to the previous accent, not to "no accent".
  const keepAccent = sanitizeSettings({ customAccent: 'oops' }, { ...DEFAULT_SETTINGS, customAccent: '#123456' });
  assert.equal(keepAccent.customAccent, '#123456');
  // Explicit null clears the custom accent.
  assert.equal(sanitizeSettings({ customAccent: null }, { ...DEFAULT_SETTINGS, customAccent: '#123456' }).customAccent, null);
  assert.deepEqual(sanitizeSettings(null, DEFAULT_SETTINGS), DEFAULT_SETTINGS);
});

test('settings and home order persist on the device and survive bad data', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadHomeOrder(storage), defaultHomeOrder());

  const settings = { ...DEFAULT_SETTINGS, themeId: 'iris', mode: 'light' as const, fontScale: 1.1, customAccent: '#e0457a' };
  assert.equal(saveSettings(storage, settings), true);
  assert.equal(storage.getItem(STORAGE_KEYS.settings), JSON.stringify(settings));
  const loaded = loadSettings(storage);
  assert.deepEqual(loaded, settings);

  // Language option replaces the stored language as the base for missing fields.
  storage.setItem(STORAGE_KEYS.settings, JSON.stringify({ themeId: 'tide' }));
  const withLang = loadSettings(storage, { language: 'de' });
  assert.equal(withLang.language, 'de');
  assert.equal(withLang.themeId, 'tide');
  assert.equal(withLang.mode, DEFAULT_SETTINGS.mode);

  // Corrupt JSON never throws.
  storage.setItem(STORAGE_KEYS.settings, '{not json');
  assert.deepEqual(loadSettings(storage), DEFAULT_SETTINGS);

  assert.equal(saveHomeOrder(storage, ['pinned', 'continue', 'pinned', 'bogus']), true);
  assert.deepEqual(loadHomeOrder(storage), ['pinned', 'continue', 'made', 'trending', 'recent']);
  storage.setItem(STORAGE_KEYS.homeOrder, '42');
  assert.deepEqual(loadHomeOrder(storage), defaultHomeOrder());
});
