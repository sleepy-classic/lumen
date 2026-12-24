import { describe, expect, it } from './_test-api';
import { de, en, intlLocale, interpolate, locales, strings, t, translator } from '../../src/features/player/strings';
import { EQ_PRESET_IDS, QUALITY_SETTINGS } from '../../src/features/player/audio-settings';
import { EQ_PRESET_LABEL_KEYS, QUALITY_LABEL_KEYS } from '../../src/features/player/player-view';
import { Emitter, clamp, clamp01, formatSpeed, formatTime, hashString, isFiniteNumber } from '../../src/features/player/util';

function placeholders(template: string): string[] {
  return [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

describe('strings', () => {
  it('has the same keys in English and German', () => {
    expect(locales).toEqual(['en', 'de']);
    expect(Object.keys(de).sort()).toEqual(Object.keys(en).sort());
    expect(strings.en).toBe(en);
    expect(strings.de).toBe(de);
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(typeof en[key]).toBe('string');
      expect(en[key].length).toBeGreaterThan(0);
      expect(typeof de[key]).toBe('string');
      expect(de[key].length).toBeGreaterThan(0);
    }
  });

  it('uses the same placeholders in both languages', () => {
    for (const key of Object.keys(en) as Array<keyof typeof en>) {
      expect(placeholders(de[key])).toEqual(placeholders(en[key]));
    }
  });

  it('contains no emoji and no drawn glyph characters', () => {
    const emoji = /\p{Extended_Pictographic}/u;
    const glyphs = /[\u2190-\u21FF\u2300-\u23FF\u25A0-\u27BF\u2B00-\u2BFF]/;
    for (const table of [en, de]) {
      for (const value of Object.values(table)) {
        expect(emoji.test(value)).toBe(false);
        expect(glyphs.test(value)).toBe(false);
      }
    }
  });

  it('interpolates placeholders and leaves unknown names alone', () => {
    expect(interpolate('Seek in {title}', { title: 'Blue Hour' })).toBe('Seek in Blue Hour');
    expect(interpolate('{a} of {b} at {c}', { a: 1, b: 2 })).toBe('1 of 2 at {c}');
    expect(interpolate('plain')).toBe('plain');
    expect(interpolate('x', {})).toBe('x');
    expect(t('en', 'sleepMinutes', { count: 10 })).toBe('10 min');
    expect(t('de', 'sleepMinutes', { count: 10 })).toBe('10 Min.');
    expect(t('de', 'seekBar', { title: 'Nacht' })).toBe('In Nacht spulen');
    expect(t('en', 'loopTooShort', { min: 1 })).toBe('B must be at least 1 s after A.');
    const deT = translator('de');
    expect(deT('play')).toBe('Abspielen');
    expect(deT('qualityLossless')).toBe('Verlustfrei');
    expect(intlLocale('en')).toBe('en-US');
    expect(intlLocale('de')).toBe('de-DE');
  });

  it('has labels for every equalizer preset and quality option', () => {
    for (const id of EQ_PRESET_IDS) {
      expect(en[EQ_PRESET_LABEL_KEYS[id]]).toBeTruthy();
      expect(de[EQ_PRESET_LABEL_KEYS[id]]).toBeTruthy();
    }
    for (const quality of QUALITY_SETTINGS) {
      expect(en[QUALITY_LABEL_KEYS[quality]]).toBeTruthy();
      expect(de[QUALITY_LABEL_KEYS[quality]]).toBeTruthy();
    }
    for (const key of ['storagePeaks', 'storagePalette', 'storageSettings', 'storageAudio', 'clearNamed', 'refresh'] as const) {
      expect(en[key]).toBeTruthy();
      expect(de[key]).toBeTruthy();
    }
  });
});

describe('util helpers', () => {
  it('formats time and speed', () => {
    expect(formatTime(0)).toBe('0:00');
    expect(formatTime(5)).toBe('0:05');
    expect(formatTime(59.9)).toBe('0:59');
    expect(formatTime(60)).toBe('1:00');
    expect(formatTime(200)).toBe('3:20');
    expect(formatTime(3599)).toBe('59:59');
    expect(formatTime(3600)).toBe('1:00:00');
    expect(formatTime(3661)).toBe('1:01:01');
    expect(formatTime(-3)).toBe('0:00');
    expect(formatTime(Number.NaN)).toBe('0:00');
    expect(formatSpeed(1)).toBe('1');
    expect(formatSpeed(1.25)).toBe('1.25');
    expect(formatSpeed(1.5)).toBe('1.5');
    expect(formatSpeed(0.75)).toBe('0.75');
    expect(clamp(5, 0, 3)).toBe(3);
    expect(clamp(-5, 0, 3)).toBe(0);
    expect(clamp01(1.5)).toBe(1);
    expect(isFiniteNumber(1)).toBe(true);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
    expect(isFiniteNumber('1')).toBe(false);
  });

  it('hashes strings deterministically and differently', () => {
    expect(hashString('cover-a')).toBe(hashString('cover-a'));
    expect(hashString('cover-a')).not.toBe(hashString('cover-b'));
    expect(hashString('')).toBeTruthy();
    expect(hashString('x'.repeat(500))).not.toBe(hashString('x'.repeat(499)));
  });

  it('emits events to current listeners only and supports off, clear and once-removal', () => {
    type Events = { ping: [number]; empty: [] };
    const emitter = new Emitter<Events>();
    const seen: number[] = [];
    const added: number[] = [];
    let registered = false;
    const first = (value: number) => {
      seen.push(value);
      if (!registered) {
        registered = true;
        emitter.on('ping', (late) => added.push(late));
      }
    };
    const off = emitter.on('ping', first);
    const offSecond = emitter.on('ping', (value) => seen.push(value * 10));
    emitter.emit('ping', 1);
    expect(seen).toEqual([1, 10]);
    // A listener added during an emit waits for the next emit.
    expect(added).toEqual([]);
    emitter.emit('ping', 2);
    expect(seen).toEqual([1, 10, 2, 20]);
    expect(added).toEqual([2]);
    off();
    offSecond();
    emitter.emit('ping', 3);
    expect(seen).toEqual([1, 10, 2, 20]);
    expect(added).toEqual([2, 3]);
    emitter.clear();
    emitter.emit('ping', 4);
    expect(added).toEqual([2, 3]);
    emitter.off('empty', () => undefined);
  });
});
