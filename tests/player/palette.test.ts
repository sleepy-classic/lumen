import { describe, expect, it } from './_test-api';
import {
  COVER_CACHE_PREFIX,
  CoverPaletteService,
  FALLBACK_PALETTE,
  applyPalette,
  clampRgb,
  contrastRatio,
  derivePalette,
  ensureContrast,
  extractDominantColor,
  hexToRgb,
  hslToRgb,
  mix,
  paletteToCssVars,
  pixelsToPalette,
  relativeLuminance,
  rgbToHex,
  rgbToHsl,
  type CoverPaletteOptions,
} from '../../src/features/player/palette';
import type { Rgb } from '../../src/features/player/types';
import { MemoryKeyValueStore, createDom, solidPixels } from './helpers';

describe('color math', () => {
  it('parses and formats hex colors', () => {
    expect(hexToRgb('#ff8000')).toEqual({ r: 255, g: 128, b: 0 });
    expect(hexToRgb('abc')).toEqual({ r: 170, g: 187, b: 204 });
    expect(hexToRgb('#ABCDEF')).toEqual({ r: 171, g: 205, b: 239 });
    expect(hexToRgb('nope')).toBeNull();
    expect(hexToRgb('#12345')).toBeNull();
    expect(rgbToHex({ r: 255, g: 128, b: 0 })).toBe('#ff8000');
    expect(rgbToHex({ r: 300, g: -4, b: 15.6 })).toBe('#ff0010');
    expect(clampRgb({ r: Number.NaN, g: 1.2, b: 999 })).toEqual({ r: 0, g: 1, b: 255 });
  });

  it('round-trips between RGB and HSL', () => {
    const samples: Rgb[] = [
      { r: 255, g: 0, b: 0 },
      { r: 0, g: 128, b: 255 },
      { r: 12, g: 200, b: 90 },
      { r: 128, g: 128, b: 128 },
      { r: 0, g: 0, b: 0 },
      { r: 255, g: 255, b: 255 },
    ];
    for (const sample of samples) {
      const hsl = rgbToHsl(sample);
      const back = hslToRgb(hsl.h, hsl.s, hsl.l);
      expect(Math.abs(back.r - sample.r)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.g - sample.g)).toBeLessThanOrEqual(1);
      expect(Math.abs(back.b - sample.b)).toBeLessThanOrEqual(1);
    }
    expect(rgbToHsl({ r: 255, g: 0, b: 0 })).toMatchObject({ h: 0, s: 1, l: 0.5 });
    expect(rgbToHsl({ r: 0, g: 255, b: 0 }).h).toBeCloseTo(120, 5);
    expect(rgbToHsl({ r: 0, g: 0, b: 255 }).h).toBeCloseTo(240, 5);
    expect(hslToRgb(360, 1, 0.5).r).toBe(255);
    expect(hslToRgb(-120, 1, 0.5).b).toBe(255);
  });

  it('computes WCAG luminance and contrast', () => {
    expect(relativeLuminance({ r: 255, g: 255, b: 255 })).toBeCloseTo(1, 6);
    expect(relativeLuminance({ r: 0, g: 0, b: 0 })).toBe(0);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 })).toBeCloseTo(21, 5);
    expect(contrastRatio({ r: 255, g: 255, b: 255 }, { r: 0, g: 0, b: 0 })).toBe(
      contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }),
    );
    expect(contrastRatio({ r: 100, g: 100, b: 100 }, { r: 100, g: 100, b: 100 })).toBeCloseTo(1, 10);
    expect(contrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 })).toBeGreaterThanOrEqual(4.5);
    expect(mix({ r: 0, g: 0, b: 0 }, { r: 100, g: 200, b: 50 }, 0.5)).toEqual({ r: 50, g: 100, b: 25 });
    expect(mix({ r: 0, g: 0, b: 0 }, { r: 100, g: 200, b: 50 }, 5)).toEqual({ r: 100, g: 200, b: 50 });
  });

  it('keeps passing colors and lifts or darkens failing colors to the target ratio', () => {
    const white: Rgb = { r: 255, g: 255, b: 255 };
    const black: Rgb = { r: 0, g: 0, b: 0 };
    expect(ensureContrast(white, black, 4.5)).toEqual(white);

    const red: Rgb = { r: 255, g: 0, b: 0 };
    expect(contrastRatio(red, white)).toBeLessThan(4.5);
    const onWhite = ensureContrast(red, white, 4.5);
    expect(contrastRatio(onWhite, white)).toBeGreaterThanOrEqual(4.5);
    expect(rgbToHsl(onWhite).s).toBeGreaterThan(0.5); // still clearly red, only darker

    const blue: Rgb = { r: 0, g: 0, b: 255 };
    const onDark = ensureContrast(blue, { r: 16, g: 16, b: 16 }, 4.5);
    expect(contrastRatio(onDark, { r: 16, g: 16, b: 16 })).toBeGreaterThanOrEqual(4.5);
    expect(rgbToHsl(onDark).s).toBeGreaterThan(0.5);

    // Mid gray backgrounds work in both directions.
    const mid: Rgb = { r: 118, g: 118, b: 118 };
    const onMid = ensureContrast({ r: 130, g: 130, b: 130 }, mid, 4.5);
    expect(contrastRatio(onMid, mid)).toBeGreaterThanOrEqual(4.5);
  });

  it('passes 4.5:1 for every text color of every derived palette', () => {
    const bases: Rgb[] = [];
    for (let hue = 0; hue < 360; hue += 6) {
      bases.push(hslToRgb(hue, 0.85, 0.5));
      bases.push(hslToRgb(hue + 3, 0.35, 0.35));
      bases.push(hslToRgb(hue + 4, 1, 0.7));
    }
    bases.push({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }, { r: 128, g: 128, b: 128 }, { r: 255, g: 255, b: 0 }, { r: 0, g: 255, b: 0 });
    for (const base of bases) {
      const palette = derivePalette(base);
      expect(contrastRatio(palette.text, palette.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.text, palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.textMuted, palette.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.textMuted, palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.accent, palette.background)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.accent, palette.surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.onAccent, palette.accent)).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.textOnBackground).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.textOnSurface).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.mutedOnBackground).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.mutedOnSurface).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.accentOnBackground).toBeGreaterThanOrEqual(4.5);
      expect(palette.contrast.onAccent).toBeGreaterThanOrEqual(4.5);
      expect(relativeLuminance(palette.background)).toBeLessThan(0.05);
      expect(relativeLuminance(palette.background)).toBeLessThan(relativeLuminance(palette.surface));
      expect(palette.visualizer.length).toBe(3);
    }
  });

  it('derives the same palette every time and exposes CSS variables', () => {
    const a = derivePalette({ r: 30, g: 144, b: 255 });
    const b = derivePalette({ r: 30, g: 144, b: 255 });
    expect(a).toEqual(b);
    const vars = paletteToCssVars(a);
    expect(vars['--lm-player-bg']).toBe(rgbToHex(a.background));
    expect(vars['--lm-player-text']).toBe(rgbToHex(a.text));
    expect(vars['--lm-player-accent']).toBe(rgbToHex(a.accent));
    expect(vars['--lm-player-viz-0']).toBe(rgbToHex(a.visualizer[0]));
    expect(Object.keys(paletteToCssVars(a, 'custom')).every((key) => key.startsWith('--custom-'))).toBe(true);
    const fallback = FALLBACK_PALETTE;
    expect(contrastRatio(fallback.text, fallback.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('dominant color extraction', () => {
  it('returns the solid color of a uniform image', () => {
    expect(extractDominantColor(solidPixels(64, [20, 120, 220, 255]))).toEqual({ r: 20, g: 120, b: 220 });
  });

  it('picks the dominant cluster and prefers colorful pixels over gray ones', () => {
    // 70 % blue, 30 % red -> the blue bucket wins.
    const blue = solidPixels(70, [20, 60, 220, 255]);
    const red = solidPixels(30, [220, 40, 30, 255]);
    const mixed = new Uint8ClampedArray(blue.length + red.length);
    mixed.set(blue, 0);
    mixed.set(red, blue.length);
    const dominant = extractDominantColor(mixed)!;
    expect(dominant.b).toBeGreaterThan(180);
    expect(dominant.r).toBeLessThan(80);

    // A small vivid logo on a gray field still wins over the gray.
    const gray = solidPixels(90, [128, 128, 128, 255]);
    const logo = solidPixels(10, [240, 30, 30, 255]);
    const withLogo = new Uint8ClampedArray(gray.length + logo.length);
    withLogo.set(gray, 0);
    withLogo.set(logo, gray.length);
    const picked = extractDominantColor(withLogo)!;
    expect(picked.r).toBeGreaterThan(200);
    expect(picked.g).toBeLessThan(80);
  });

  it('ignores transparent pixels and returns null when nothing opaque exists', () => {
    expect(extractDominantColor(solidPixels(10, [10, 20, 30, 0]))).toBeNull();
    expect(extractDominantColor(new Uint8ClampedArray(0))).toBeNull();
    const pixels = new Uint8ClampedArray(8 * 4);
    pixels.set([0, 200, 120, 255], 0); // one opaque green pixel
    expect(extractDominantColor(pixels)).toEqual({ r: 0, g: 200, b: 120 });
    expect(extractDominantColor(pixels, { alphaThreshold: 255 })).not.toBeNull();
  });

  it('falls back to near-white and near-black pixels when nothing else exists', () => {
    expect(extractDominantColor(solidPixels(8, [250, 250, 250, 255]))).toEqual({ r: 250, g: 250, b: 250 });
    expect(extractDominantColor(solidPixels(8, [4, 4, 4, 255]))).toEqual({ r: 4, g: 4, b: 4 });
  });

  it('turns pixels into an accessible palette', () => {
    const palette = pixelsToPalette(solidPixels(16, [200, 60, 40, 255]));
    expect(palette).not.toBeNull();
    expect(palette).toEqual(derivePalette({ r: 200, g: 60, b: 40 }));
    expect(pixelsToPalette(solidPixels(4, [0, 0, 0, 0]))).toBeNull();
  });
});

describe('CoverPaletteService', () => {
  function setup(overrides: Partial<CoverPaletteOptions> = {}) {
    let loads = 0;
    const store = overrides.storage === undefined ? new MemoryKeyValueStore() : overrides.storage;
    const service = new CoverPaletteService({
      storage: store,
      loadPixels: async () => {
        loads += 1;
        return solidPixels(9, [30, 90, 200, 255]);
      },
      ...overrides,
    });
    return { service, store, loads: () => loads };
  }

  it('loads pixels once, derives the palette, caches it in memory and in storage', async () => {
    const { service, store, loads } = setup();
    const url = 'https://art.test/cover.jpg';
    expect(service.peek(url)).toBeUndefined();
    expect(service.peekSync(url)).toBeNull();

    const palette = await service.get(url);
    expect(palette).toEqual(derivePalette({ r: 30, g: 90, b: 200 }));
    expect(loads()).toBe(1);
    expect(store!.getItem(service.cacheKey(url))).toBe('#1e5ac8');
    expect(service.peek(url)).toEqual(palette);
    expect(service.peekSync(url)).toEqual(palette);

    // Second call uses the memory cache.
    const again = await service.get(url);
    expect(again).toEqual(palette);
    expect(loads()).toBe(1);
  });

  it('dedupes concurrent loads and reads back from storage in a new instance', async () => {
    const { service, store, loads } = setup();
    const url = 'https://art.test/a.jpg';
    const [a, b] = await Promise.all([service.get(url), service.get(url)]);
    expect(a).toBe(b);
    expect(loads()).toBe(1);

    let secondLoads = 0;
    const second = new CoverPaletteService({
      storage: store,
      loadPixels: async () => {
        secondLoads += 1;
        return solidPixels(4, [1, 2, 3, 255]);
      },
    });
    expect(second.peekSync(url)).toEqual(a);
    expect(await second.get(url)).toEqual(a);
    expect(secondLoads).toBe(0);
  });

  it('handles missing, failing and non-color pixels, and caches null results', async () => {
    const failing = setup({
      loadPixels: async () => {
        throw new Error('tainted canvas');
      },
    });
    expect(await failing.service.get('https://art.test/x.jpg')).toBeNull();
    expect(await failing.service.get('https://art.test/x.jpg')).toBeNull();
    expect(failing.loads()).toBe(0);

    const empty = setup({ loadPixels: async () => solidPixels(4, [0, 0, 0, 0]) });
    expect(await empty.service.get('https://art.test/y.jpg')).toBeNull();
    expect(empty.service.peek('https://art.test/y.jpg')).toBeNull();
    expect(empty.store!.getItem(empty.service.cacheKey('https://art.test/y.jpg'))).toBeNull();
    expect(await empty.service.get('')).toBeNull();
  });

  it('skips the network when asked and allows that for data saver fallbacks', async () => {
    const { service, loads } = setup();
    expect(await service.get('https://art.test/z.jpg', { allowNetwork: false })).toBeNull();
    expect(loads()).toBe(0);
  });

  it('evicts old memory entries and counts storage bytes of its own keys', async () => {
    const { service, store } = setup({ maxEntries: 2 });
    await service.get('https://art.test/1.jpg');
    await service.get('https://art.test/2.jpg');
    await service.get('https://art.test/3.jpg');
    expect(service.peek('https://art.test/1.jpg')).toBeUndefined();
    expect(service.peek('https://art.test/2.jpg')).not.toBeUndefined();
    expect(service.peek('https://art.test/3.jpg')).not.toBeUndefined();
    expect(service.storageBytes()).toBeGreaterThan(0);
    store!.setItem('unrelated', 'value');
    const before = service.storageBytes();
    store!.setItem(`${COVER_CACHE_PREFIX}other`, 'abc');
    expect(service.storageBytes()).toBeGreaterThan(before);
  });
});

describe('applyPalette', () => {
  it('writes and removes custom properties on an element', () => {
    const dom = createDom();
    try {
      const element = dom.document.createElement('div');
      const palette = derivePalette({ r: 200, g: 80, b: 40 });
      applyPalette(element, palette);
      expect(element.style.getPropertyValue('--lm-player-bg')).toBe(rgbToHex(palette.background));
      expect(element.style.getPropertyValue('--lm-player-text')).toBe(rgbToHex(palette.text));
      expect(element.style.getPropertyValue('--lm-player-accent')).toBe(rgbToHex(palette.accent));
      applyPalette(element, null);
      expect(element.style.getPropertyValue('--lm-player-bg')).toBe('');
      applyPalette(element, palette, 'shell');
      expect(element.style.getPropertyValue('--shell-bg')).toBe(rgbToHex(palette.background));
    } finally {
      dom.cleanup();
    }
  });
});
