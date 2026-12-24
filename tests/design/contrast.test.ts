import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MIN_BODY_CONTRAST,
  contrastRatio,
  ensureContrast,
  evaluateResolvedTheme,
  floorRatio,
  formatRatio,
  mix,
  normalizeHex,
  pickInk,
  relativeLuminance,
} from '../../src/features/design/contrast.ts';
import { resolveTheme } from '../../src/features/design/themes.ts';
import type { ResolvedTheme } from '../../src/features/design/types.ts';

test('normalizeHex accepts short and long forms and rejects junk', () => {
  assert.equal(normalizeHex('#ABC'), '#aabbcc');
  assert.equal(normalizeHex('ffb25c'), '#ffb25c');
  assert.equal(normalizeHex('  #E0457A '), '#e0457a');
  assert.equal(normalizeHex('#12345'), null);
  assert.equal(normalizeHex('rgb(1,2,3)'), null);
  assert.equal(normalizeHex('#gggggg'), null);
  assert.equal(normalizeHex(''), null);
});

test('WCAG reference ratios', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#ffffff', '#ffffff'), 1);
  assert.equal(relativeLuminance('#ffffff'), 1);
  assert.equal(relativeLuminance('#000000'), 0);
  const grey = contrastRatio('#777777', '#ffffff');
  assert.ok(grey > 4.4 && grey < 4.5, `#777 on white should be just below 4.5, got ${grey}`);
  assert.equal(contrastRatio('#111111', '#ffffff'), contrastRatio('#ffffff', '#111111'));
});

test('mix and pickInk', () => {
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080');
  assert.equal(mix('#000000', '#ffffff', 0), '#000000');
  assert.equal(mix('#000000', '#ffffff', 1), '#ffffff');
  assert.equal(pickInk('#ffb25c'), '#0a0a0f');
  assert.equal(pickInk('#5638e0'), '#ffffff');
});

test('ensureContrast lifts a failing colour to at least 4.5:1', () => {
  const lifted = ensureContrast('#777777', ['#ffffff'], MIN_BODY_CONTRAST, '#000000');
  assert.ok(contrastRatio(lifted, '#ffffff') >= 4.5, `${lifted} should pass on white`);
  // A colour that already passes is returned unchanged.
  assert.equal(ensureContrast('#ffb25c', ['#0e0b09'], 4.5), '#ffb25c');
  // Must pass against every background, not only the first.
  const both = ensureContrast('#8a8a8a', ['#ffffff', '#f7f1e8', '#fffbf5'], 4.5, '#000000');
  for (const bg of ['#ffffff', '#f7f1e8', '#fffbf5']) {
    assert.ok(contrastRatio(both, bg) >= 4.5);
  }
});

test('evaluateResolvedTheme passes a good theme and fails bad body text', () => {
  const good = resolveTheme({ themeId: 'iris', mode: 'dark', customAccent: null });
  const goodReport = evaluateResolvedTheme(good);
  assert.equal(goodReport.passes, true);
  assert.equal(goodReport.checks.length, 9);
  assert.ok(goodReport.bodyRatio >= 4.5);
  for (const check of goodReport.checks) {
    assert.equal(check.required, 4.5);
    assert.ok(check.ratio >= 4.5, `${check.id} is ${check.ratio}`);
  }

  const bad: ResolvedTheme = { ...good, text: '#5a5a66' };
  const badReport = evaluateResolvedTheme(bad);
  assert.equal(badReport.passes, false);
  assert.ok(badReport.bodyRatio < 4.5);
  const failedIds = badReport.checks.filter((c) => !c.passes).map((c) => c.id);
  assert.ok(failedIds.includes('text-surface'));

  // Light theme with washed-out muted text fails on the raised glass well.
  const light = resolveTheme({ themeId: 'solar', mode: 'light', customAccent: null });
  const washed: ResolvedTheme = { ...light, textMuted: mix(light.textMuted, light.surfaceStrong, 0.55) };
  const washedReport = evaluateResolvedTheme(washed);
  assert.equal(washedReport.passes, false);
  assert.ok(washedReport.checks.some((c) => c.id === 'muted-surface-strong' && !c.passes));
});

test('formatRatio and floorRatio never overstate', () => {
  assert.equal(formatRatio(9.846, 'en', 2), '9.85:1');
  assert.equal(formatRatio(9.846, 'de', 2), '9,85:1');
  assert.equal(floorRatio(4.579, 1), 4.5);
  assert.equal(floorRatio(4.599, 2), 4.59);
  assert.equal(formatRatio(floorRatio(4.599, 1), 'en', 1), '4.5:1');
});
