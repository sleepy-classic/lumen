/**
 * Colour maths and WCAG 2.x contrast checks.
 * Pure functions only — no DOM.
 */

import type { ContrastCheck, ContrastPairId, ContrastReport, Mode, ResolvedTheme } from './types.ts';

export type Rgb = [number, number, number];

/** Minimum contrast ratio for body text (WCAG AA). */
export const MIN_BODY_CONTRAST = 4.5;

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Accepts `#abc`, `abc`, `#aabbcc`; returns lowercase `#aabbcc` or null. */
export function normalizeHex(input: string): string | null {
  const trimmed = input.trim();
  const match = HEX_RE.exec(trimmed);
  if (!match) return null;
  let body = match[1].toLowerCase();
  if (body.length === 3) {
    body = body[0] + body[0] + body[1] + body[1] + body[2] + body[2];
  }
  return `#${body}`;
}

export function isHex(input: string): boolean {
  return normalizeHex(input) !== null;
}

export function hexToRgb(hex: string): Rgb {
  const normalized = normalizeHex(hex);
  if (!normalized) throw new Error(`Invalid hex colour: ${hex}`);
  return [
    parseInt(normalized.slice(1, 3), 16),
    parseInt(normalized.slice(3, 5), 16),
    parseInt(normalized.slice(5, 7), 16),
  ];
}

function clampChannel(value: number): number {
  return Math.max(0, Math.min(255, Math.round(value)));
}

export function rgbToHex(r: number, g: number, b: number): string {
  const part = (v: number) => clampChannel(v).toString(16).padStart(2, '0');
  return `#${part(r)}${part(g)}${part(b)}`;
}

function srgbToLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** WCAG relative luminance in [0, 1]. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * srgbToLinear(r) + 0.7152 * srgbToLinear(g) + 0.0722 * srgbToLinear(b);
}

/** WCAG contrast ratio in [1, 21]. Order of arguments does not matter. */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

/** Mixes `b` into `a`; `weight` is the share of `b` (0..1). */
export function mix(a: string, b: string, weight: number): string {
  const w = Math.max(0, Math.min(1, weight));
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex(
    ca[0] + (cb[0] - ca[0]) * w,
    ca[1] + (cb[1] - ca[1]) * w,
    ca[2] + (cb[2] - ca[2]) * w,
  );
}

/** `rgba()` string from a hex colour and an alpha in [0, 1]. */
export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  const clamped = Math.max(0, Math.min(1, a));
  return `rgba(${r}, ${g}, ${b}, ${Number(clamped.toFixed(3))})`;
}

/** Returns the readable ink (near-black or white) for a filled colour. */
export function pickInk(bg: string): string {
  const dark = '#0a0a0f';
  const light = '#ffffff';
  return contrastRatio(dark, bg) >= contrastRatio(light, bg) ? dark : light;
}

/**
 * Returns `fg`, or the closest mix of `fg` toward `target` that reaches
 * `minimum` contrast against every colour in `backgrounds`.
 */
export function ensureContrast(
  fg: string,
  backgrounds: string[],
  minimum = MIN_BODY_CONTRAST,
  target = '#ffffff',
): string {
  const passesAll = (candidate: string) =>
    backgrounds.every((bg) => contrastRatio(candidate, bg) >= minimum);
  if (passesAll(fg)) return normalizeHex(fg) ?? fg;
  for (let step = 1; step <= 100; step += 1) {
    const candidate = mix(fg, target, step / 100);
    if (passesAll(candidate)) return candidate;
  }
  return target;
}

/** Formats a ratio like `9.84:1` (en) or `9,84:1` (de). */
export function formatRatio(ratio: number, language: 'en' | 'de' = 'en', digits = 2): string {
  const value = new Intl.NumberFormat(language === 'de' ? 'de-DE' : 'en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(ratio);
  return `${value}:1`;
}

/** Rounds a ratio down to one decimal so a pass is never overstated. */
export function floorRatio(ratio: number, digits = 1): number {
  const factor = Math.pow(10, digits);
  return Math.floor(ratio * factor) / factor;
}

interface PairSpec {
  id: ContrastPairId;
  fg: keyof Pick<ResolvedTheme, 'text' | 'textMuted' | 'accentText' | 'onAccent'>;
  bg: keyof Pick<ResolvedTheme, 'bg' | 'surface' | 'surfaceStrong' | 'accent'>;
}

const PAIRS: readonly PairSpec[] = [
  { id: 'text-bg', fg: 'text', bg: 'bg' },
  { id: 'text-surface', fg: 'text', bg: 'surface' },
  { id: 'text-surface-strong', fg: 'text', bg: 'surfaceStrong' },
  { id: 'muted-bg', fg: 'textMuted', bg: 'bg' },
  { id: 'muted-surface', fg: 'textMuted', bg: 'surface' },
  { id: 'muted-surface-strong', fg: 'textMuted', bg: 'surfaceStrong' },
  { id: 'accent-text-bg', fg: 'accentText', bg: 'bg' },
  { id: 'accent-text-surface', fg: 'accentText', bg: 'surface' },
  { id: 'on-accent-accent', fg: 'onAccent', bg: 'accent' },
];

/**
 * Checks a resolved theme. Every pair is body text or a text label, so all
 * pairs need 4.5:1. A theme passes only when every pair passes.
 */
export function evaluateResolvedTheme(theme: ResolvedTheme): ContrastReport {
  const checks: ContrastCheck[] = PAIRS.map(({ id, fg, bg }) => {
    const ratio = contrastRatio(theme[fg], theme[bg]);
    return {
      id,
      fg: theme[fg],
      bg: theme[bg],
      ratio,
      required: MIN_BODY_CONTRAST,
      passes: ratio >= MIN_BODY_CONTRAST,
    };
  });
  const bodyRatios = checks
    .filter((c) => c.id === 'text-bg' || c.id === 'text-surface')
    .map((c) => c.ratio);
  return {
    passes: checks.every((c) => c.passes),
    bodyRatio: Math.min(...bodyRatios),
    checks,
  };
}

/** A palette whose body text is readable on the raised glass well. */
export function readableMuted(text: string, bg: string, target: Mode): string {
  return ensureContrast(text, [bg], MIN_BODY_CONTRAST, target === 'dark' ? '#ffffff' : '#000000');
}
