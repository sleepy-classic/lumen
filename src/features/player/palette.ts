import type { Palette, Rgb } from './types';
import { clamp, clamp01, hashString, isFiniteNumber, type KeyValueStore } from './util';

export function clampRgb(color: Rgb): Rgb {
  const channel = (value: number) => clamp(Math.round(isFiniteNumber(value) ? value : 0), 0, 255);
  return { r: channel(color.r), g: channel(color.g), b: channel(color.b) };
}

/** Parses `#rgb` or `#rrggbb`. Returns null for anything else. */
export function hexToRgb(hex: string): Rgb | null {
  if (typeof hex !== 'string') return null;
  const value = hex.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(value)) {
    return {
      r: parseInt(value[0] + value[0], 16),
      g: parseInt(value[1] + value[1], 16),
      b: parseInt(value[2] + value[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(value)) {
    return {
      r: parseInt(value.slice(0, 2), 16),
      g: parseInt(value.slice(2, 4), 16),
      b: parseInt(value.slice(4, 6), 16),
    };
  }
  return null;
}

export function rgbToHex(color: Rgb): string {
  const c = clampRgb(color);
  const part = (value: number) => value.toString(16).padStart(2, '0');
  return `#${part(c.r)}${part(c.g)}${part(c.b)}`;
}

export interface Hsl {
  /** Hue 0..360. */
  h: number;
  /** Saturation 0..1. */
  s: number;
  /** Lightness 0..1. */
  l: number;
}

export function rgbToHsl(color: Rgb): Hsl {
  const c = clampRgb(color);
  const r = c.r / 255;
  const g = c.g / 255;
  const b = c.b / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return { h: h * 60, s, l };
}

export function hslToRgb(h: number, s: number, l: number): Rgb {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp01(s);
  const light = clamp01(l);
  const c = (1 - Math.abs(2 * light - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = light - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (hue < 60) [r, g, b] = [c, x, 0];
  else if (hue < 120) [r, g, b] = [x, c, 0];
  else if (hue < 180) [r, g, b] = [0, c, x];
  else if (hue < 240) [r, g, b] = [0, x, c];
  else if (hue < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  return clampRgb({ r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 });
}

/** WCAG relative luminance. */
export function relativeLuminance(color: Rgb): number {
  const c = clampRgb(color);
  const linear = (channel: number) => {
    const v = channel / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(c.r) + 0.7152 * linear(c.g) + 0.0722 * linear(c.b);
}

/** WCAG contrast ratio, 1..21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Mixes two colors. `amountOfB` 0 returns a, 1 returns b. */
export function mix(a: Rgb, b: Rgb, amountOfB: number): Rgb {
  const t = clamp01(amountOfB);
  return clampRgb({
    r: a.r + (b.r - a.r) * t,
    g: a.g + (b.g - a.g) * t,
    b: a.b + (b.b - a.b) * t,
  });
}

/**
 * Returns `color` when it already passes `ratio` on `background`.
 * Otherwise moves its HSL lightness (same hue and saturation) to the nearest passing value.
 * Falls back to pure white or black, which always reach 4.5:1 on any background.
 */
export function ensureContrast(color: Rgb, background: Rgb, ratio = 4.5): Rgb {
  if (contrastRatio(color, background) >= ratio) return clampRgb(color);
  const hsl = rgbToHsl(color);
  const white: Rgb = { r: 255, g: 255, b: 255 };
  const black: Rgb = { r: 0, g: 0, b: 0 };
  const towardsLight = contrastRatio(white, background) >= contrastRatio(black, background);
  const endpoint = towardsLight ? white : black;
  if (contrastRatio(endpoint, background) < ratio) return endpoint;

  const margin = 1e-4;
  const at = (t: number) => hslToRgb(hsl.h, hsl.s, hsl.l + ((towardsLight ? 1 : 0) - hsl.l) * t);
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i += 1) {
    const mid = (lo + hi) / 2;
    if (contrastRatio(at(mid), background) >= ratio + margin) hi = mid;
    else lo = mid;
  }
  // Nudge further if channel rounding dropped the result below the target.
  let result = at(hi);
  for (let step = 0; step < 60 && contrastRatio(result, background) < ratio; step += 1) {
    hi = Math.min(1, hi + 0.004);
    result = at(hi);
  }
  return contrastRatio(result, background) >= ratio ? result : endpoint;
}

/** Picks the readable text color on a filled background. Tries tinted light and dark first. */
export function bestTextOn(background: Rgb, ratio = 4.5): Rgb {
  const hsl = rgbToHsl(background);
  const light = hslToRgb(hsl.h, 0.2, 0.97);
  const dark = hslToRgb(hsl.h, 0.35, 0.08);
  const first = contrastRatio(light, background) >= contrastRatio(dark, background) ? light : dark;
  return ensureContrast(first, background, ratio);
}

/**
 * Extracts the dominant color from RGBA pixels (for example `ImageData.data`).
 * Colorful, mid-light pixels get more weight than near-black, near-white and gray pixels.
 * Returns null when no opaque pixel exists.
 */
export function extractDominantColor(
  pixels: ArrayLike<number>,
  options: { alphaThreshold?: number } = {},
): Rgb | null {
  const alphaThreshold = options.alphaThreshold ?? 128;
  const pixelCount = Math.floor(pixels.length / 4);
  if (pixelCount <= 0) return null;

  const collect = (skip: boolean): Rgb | null => {
    const weight = new Float64Array(64);
    const sumR = new Float64Array(64);
    const sumG = new Float64Array(64);
    const sumB = new Float64Array(64);
    let count = 0;
    for (let i = 0; i < pixelCount; i += 1) {
      const offset = i * 4;
      if (pixels[offset + 3] < alphaThreshold) continue;
      const r = pixels[offset];
      const g = pixels[offset + 1];
      const b = pixels[offset + 2];
      const hsl = rgbToHsl({ r, g, b });
      if (skip && (hsl.l < 0.05 || hsl.l > 0.95 || hsl.s < 0.08)) continue;
      let w = 0.12 + hsl.s;
      w *= 1 - Math.min(1, Math.abs(hsl.l - 0.5) * 1.4);
      const bucket = ((r >> 6) << 4) | ((g >> 6) << 2) | (b >> 6);
      weight[bucket] += w;
      sumR[bucket] += r * w;
      sumG[bucket] += g * w;
      sumB[bucket] += b * w;
      count += 1;
    }
    if (count === 0) return null;
    let best = 0;
    for (let i = 1; i < 64; i += 1) if (weight[i] > weight[best]) best = i;
    const total = weight[best];
    if (total <= 0) return null;
    return clampRgb({ r: sumR[best] / total, g: sumG[best] / total, b: sumB[best] / total });
  };

  return collect(true) ?? collect(false);
}

/** Derives a dark, accessible palette from one dominant cover color. */
export function derivePalette(base: Rgb): Palette {
  const safeBase = clampRgb(base);
  const hsl = rgbToHsl(safeBase);
  const bgSaturation = clamp(hsl.s * 0.45, 0.1, 0.38);
  const background = hslToRgb(hsl.h, bgSaturation, 0.075);
  const surface = hslToRgb(hsl.h, bgSaturation, 0.125);
  // Text must pass on the surface, which is lighter than the background, so it also passes on the background.
  const text = ensureContrast(hslToRgb(hsl.h, 0.22, 0.96), surface, 7);
  const textMuted = ensureContrast(hslToRgb(hsl.h, 0.16, 0.72), surface, 4.5);
  const accent = ensureContrast(safeBase, surface, 4.5);
  const accentOnBackground = ensureContrast(accent, background, 4.5);
  const accentFinal = contrastRatio(accentOnBackground, surface) >= 4.5 ? accentOnBackground : accent;
  const onAccent = bestTextOn(accentFinal, 4.5);
  const wavePlayed = accentFinal;
  const waveUnplayed = ensureContrast(hslToRgb(hsl.h, bgSaturation, 0.46), surface, 3);
  const border = hslToRgb(hsl.h, bgSaturation, 0.26);
  const visualizer = [
    accentFinal,
    ensureContrast(hslToRgb((hsl.h + 35) % 360, clamp(hsl.s * 0.8 + 0.1, 0, 1), 0.68), background, 3),
    textMuted,
  ];
  const round2 = (value: number) => Math.round(value * 100) / 100;
  return {
    base: safeBase,
    background,
    surface,
    text,
    textMuted,
    accent: accentFinal,
    onAccent,
    wavePlayed,
    waveUnplayed,
    border,
    visualizer,
    contrast: {
      textOnBackground: round2(contrastRatio(text, background)),
      textOnSurface: round2(contrastRatio(text, surface)),
      mutedOnBackground: round2(contrastRatio(textMuted, background)),
      mutedOnSurface: round2(contrastRatio(textMuted, surface)),
      accentOnBackground: round2(contrastRatio(accentFinal, background)),
      onAccent: round2(contrastRatio(onAccent, accentFinal)),
    },
  };
}

/** Extracts a dominant color from RGBA pixels and derives the palette. Null when no opaque pixel exists. */
export function pixelsToPalette(pixels: ArrayLike<number>, options: { alphaThreshold?: number } = {}): Palette | null {
  const base = extractDominantColor(pixels, options);
  return base ? derivePalette(base) : null;
}

/** Fallback palette used when no cover color is available. */
export const FALLBACK_PALETTE: Palette = derivePalette({ r: 122, g: 162, b: 247 });

/** CSS custom properties for a palette. The shell can map these to its own tokens. */
export function paletteToCssVars(palette: Palette, prefix = 'lm-player'): Record<string, string> {
  return {
    [`--${prefix}-bg`]: rgbToHex(palette.background),
    [`--${prefix}-surface`]: rgbToHex(palette.surface),
    [`--${prefix}-text`]: rgbToHex(palette.text),
    [`--${prefix}-text-muted`]: rgbToHex(palette.textMuted),
    [`--${prefix}-accent`]: rgbToHex(palette.accent),
    [`--${prefix}-on-accent`]: rgbToHex(palette.onAccent),
    [`--${prefix}-wave-played`]: rgbToHex(palette.wavePlayed),
    [`--${prefix}-wave-unplayed`]: rgbToHex(palette.waveUnplayed),
    [`--${prefix}-border`]: rgbToHex(palette.border),
    [`--${prefix}-viz-0`]: rgbToHex(palette.visualizer[0]),
    [`--${prefix}-viz-1`]: rgbToHex(palette.visualizer[1]),
    [`--${prefix}-viz-2`]: rgbToHex(palette.visualizer[2]),
    [`--${prefix}-surface-rgb`]: `${palette.surface.r} ${palette.surface.g} ${palette.surface.b}`,
  };
}

/** Writes palette variables to an element or a style declaration. Null removes them. */
export function applyPalette(target: HTMLElement | CSSStyleDeclaration, palette: Palette | null, prefix = 'lm-player'): void {
  const style = 'style' in target ? target.style : target;
  const vars = paletteToCssVars(palette ?? FALLBACK_PALETTE, prefix);
  for (const [name, value] of Object.entries(vars)) {
    if (palette) style.setProperty(name, value);
    else style.removeProperty(name);
  }
}

export type CrossOriginSetting = '' | 'anonymous' | 'use-credentials' | null;
export type CoverPixelsLoader = (url: string, size: number, crossOrigin: CrossOriginSetting) => Promise<ArrayLike<number> | null>;

/** Loads an image, crops it to a square and returns RGBA pixels of the downscaled copy. Null on any failure. */
export async function defaultLoadCoverPixels(
  url: string,
  size = 24,
  crossOrigin: CrossOriginSetting = 'anonymous',
): Promise<Uint8ClampedArray | null> {
  if (typeof document === 'undefined' && typeof OffscreenCanvas === 'undefined') return null;
  try {
    const image = new Image();
    if (crossOrigin !== null) image.crossOrigin = crossOrigin === '' ? 'anonymous' : crossOrigin;
    image.decoding = 'async';
    image.src = url;
    await new Promise<void>((resolve, reject) => {
      if (typeof image.decode === 'function') {
        image.decode().then(resolve, reject);
      } else {
        image.onload = () => resolve();
        image.onerror = () => reject(new Error('Cover image failed to load'));
      }
    });
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    if (width <= 0 || height <= 0) return null;
    const side = Math.min(width, height);
    const sx = (width - side) / 2;
    const sy = (height - side) / 2;
    if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
      return ctx.getImageData(0, 0, size, size).data;
    }
    const offscreen = new OffscreenCanvas(size, size);
    const ctx = offscreen.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(image, sx, sy, side, side, 0, 0, size, size);
    return ctx.getImageData(0, 0, size, size).data;
  } catch {
    return null;
  }
}

export interface CoverPaletteOptions {
  /** Downscaled square size in pixels. Default 24. */
  size?: number;
  crossOrigin?: CrossOriginSetting;
  storage?: Pick<KeyValueStore, 'getItem' | 'setItem'> | null;
  loadPixels?: CoverPixelsLoader;
  /** Memory cache entries before the oldest entry is dropped. Default 64. */
  maxEntries?: number;
}

const COVER_CACHE_PREFIX = 'lm.player.cover.v1:';

/**
 * Cover art to palette with memory cache, optional key-value cache and request dedupe.
 * Only the dominant base color is stored; the palette is derived again from it.
 */
export class CoverPaletteService {
  private readonly memo = new Map<string, Palette | null>();
  private readonly inflight = new Map<string, Promise<Palette | null>>();
  private readonly size: number;
  private readonly crossOrigin: CrossOriginSetting;
  private readonly storage: Pick<KeyValueStore, 'getItem' | 'setItem'> | null;
  private readonly loader: CoverPixelsLoader;
  private readonly maxEntries: number;

  constructor(options: CoverPaletteOptions = {}) {
    this.size = options.size ?? 24;
    this.crossOrigin = options.crossOrigin === undefined ? 'anonymous' : options.crossOrigin;
    this.storage = options.storage ?? null;
    this.loader = options.loadPixels ?? defaultLoadCoverPixels;
    this.maxEntries = Math.max(1, options.maxEntries ?? 64);
  }

  cacheKey(url: string): string {
    return `${COVER_CACHE_PREFIX}${hashString(url)}`;
  }

  /** Synchronous memory lookup: undefined means "not loaded yet". */
  peek(url: string): Palette | null | undefined {
    return this.memo.get(url);
  }

  private remember(url: string, palette: Palette | null): void {
    if (this.memo.has(url)) this.memo.delete(url);
    this.memo.set(url, palette);
    while (this.memo.size > this.maxEntries) {
      const oldest = this.memo.keys().next().value;
      if (oldest === undefined) break;
      this.memo.delete(oldest);
    }
  }

  async get(url: string, options: { allowNetwork?: boolean; useStorage?: boolean } = {}): Promise<Palette | null> {
    if (!url) return null;
    if (this.memo.has(url)) return this.memo.get(url) ?? null;
    const useStorage = options.useStorage !== false;
    if (useStorage && this.storage) {
      try {
        const stored = this.storage.getItem(this.cacheKey(url));
        const rgb = stored ? hexToRgb(stored) : null;
        if (rgb) {
          const palette = derivePalette(rgb);
          this.remember(url, palette);
          return palette;
        }
      } catch {
        // Storage can fail in private mode. Continue without it.
      }
    }
    if (options.allowNetwork === false) return null;
    const pending = this.inflight.get(url);
    if (pending) return pending;
    const task = this.load(url).finally(() => {
      this.inflight.delete(url);
    });
    this.inflight.set(url, task);
    return task;
  }

  private async load(url: string): Promise<Palette | null> {
    let pixels: ArrayLike<number> | null = null;
    try {
      pixels = await this.loader(url, this.size, this.crossOrigin);
    } catch {
      pixels = null;
    }
    const palette = pixels ? pixelsToPalette(pixels) : null;
    this.remember(url, palette);
    if (palette && this.storage) {
      try {
        this.storage.setItem(this.cacheKey(url), rgbToHex(palette.base));
      } catch {
        // Best effort.
      }
    }
    return palette;
  }

  /** Memory and storage lookup without network. */
  peekSync(url: string): Palette | null {
    if (this.memo.has(url)) return this.memo.get(url) ?? null;
    if (this.storage) {
      try {
        const stored = this.storage.getItem(this.cacheKey(url));
        const rgb = stored ? hexToRgb(stored) : null;
        if (rgb) {
          const palette = derivePalette(rgb);
          this.remember(url, palette);
          return palette;
        }
      } catch {
        // ignore
      }
    }
    return null;
  }

  /** Bytes of this service's storage entries, for the storage manager. */
  storageBytes(): number {
    if (!this.storage || typeof (this.storage as Storage).key !== 'function') return 0;
    const storage = this.storage as unknown as Storage;
    let total = 0;
    try {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(COVER_CACHE_PREFIX)) {
          total += (key.length + (storage.getItem(key)?.length ?? 0)) * 2;
        }
      }
    } catch {
      return 0;
    }
    return total;
  }
}

export { COVER_CACHE_PREFIX };
