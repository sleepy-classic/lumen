/**
 * Five Lumen themes, two modes, one optional custom accent.
 * Everything here is pure: resolveTheme() turns settings into a palette and
 * tokensFromTheme() turns that palette into the CSS custom properties the
 * stylesheets read (`--lu-*`). The core shell may override the same names.
 */

import {
  alpha,
  ensureContrast,
  evaluateResolvedTheme,
  mix,
  normalizeHex,
  pickInk,
} from './contrast.ts';
import type {
  ContrastReport,
  DesignSettings,
  Mode,
  ModePalette,
  ResolvedTheme,
  ThemeDef,
} from './types.ts';

export const MODES: readonly Mode[] = ['dark', 'light'];
export const FONT_SCALES: readonly number[] = [0.9, 1, 1.1, 1.25];
export const LANGUAGE_CODES = ['en', 'de'] as const;

export const DEFAULT_SETTINGS: DesignSettings = {
  themeId: 'solar',
  mode: 'dark',
  customAccent: null,
  fontScale: 1,
  smoothMotion: true,
  haptics: true,
  language: 'en',
};

/* Prism identity, five colour worlds. Each pairs cool ink glass with one lit
   accent and two chromatic side-lights. Palettes are deliberately new: no
   legacy warm-brown or cyan-card values remain. */
export const THEMES: readonly ThemeDef[] = [
  {
    id: 'solar',
    nameKey: 'theme.solar',
    modes: {
      dark: {
        bg: '#08090d',
        surface: '#12141c',
        surfaceStrong: '#1c1f2b',
        text: '#f8f6f1',
        textMuted: '#aeb3c2',
        accent: '#ff6b3d',
        accent2: '#68c8ff',
        accent3: '#ffd166',
        aura: ['#ff6b3d', '#3d7dff', '#ffd166', '#ff3d81'],
      },
      light: {
        bg: '#f5f0e8',
        surface: '#fffbf4',
        surfaceStrong: '#f8ecde',
        text: '#17130f',
        textMuted: '#5a5148',
        accent: '#c4470f',
        accent2: '#0b68c9',
        accent3: '#ffc65c',
        aura: ['#ffb38a', '#8bc7ff', '#ffe08a', '#ff9ab8'],
      },
    },
  },
  {
    id: 'tide',
    nameKey: 'theme.tide',
    modes: {
      dark: {
        bg: '#040d12',
        surface: '#0c1920',
        surfaceStrong: '#13262f',
        text: '#f0f8f8',
        textMuted: '#a1bac1',
        accent: '#32e0c4',
        accent2: '#3e8bff',
        accent3: '#bdf7ee',
        aura: ['#16d4c0', '#2f6bff', '#7cf7e4', '#1f3bd0'],
      },
      light: {
        bg: '#eaf3f2',
        surface: '#f7fcfb',
        surfaceStrong: '#e5f3f1',
        text: '#0b1e23',
        textMuted: '#3c5962',
        accent: '#08776f',
        accent2: '#1f5fe0',
        accent3: '#5fd8cc',
        aura: ['#74e2d6', '#85b2ff', '#c3f5ee', '#6f86ff'],
      },
    },
  },
  {
    id: 'bloom',
    nameKey: 'theme.bloom',
    modes: {
      dark: {
        bg: '#100711',
        surface: '#1e101d',
        surfaceStrong: '#2b1829',
        text: '#fcf0f6',
        textMuted: '#ceb5c3',
        accent: '#ff6ea7',
        accent2: '#a78bfa',
        accent3: '#ffc79d',
        aura: ['#ff4d8d', '#8b5cf6', '#ffb27a', '#ff93d4'],
      },
      light: {
        bg: '#f8edf2',
        surface: '#fff9fc',
        surfaceStrong: '#fbeaf2',
        text: '#25121c',
        textMuted: '#654454',
        accent: '#b52062',
        accent2: '#6d3fd6',
        accent3: '#f29dbf',
        aura: ['#ffb0cf', '#cdb4ff', '#ffd4b2', '#ff8fc6'],
      },
    },
  },
  {
    id: 'grove',
    nameKey: 'theme.grove',
    modes: {
      dark: {
        bg: '#06100b',
        surface: '#0e1c14',
        surfaceStrong: '#16291d',
        text: '#eff8ee',
        textMuted: '#aac2ab',
        accent: '#9fe870',
        accent2: '#2fd4ad',
        accent3: '#e2f7a6',
        aura: ['#6cd85c', '#1fcfa2', '#d3f06a', '#3f8cff'],
      },
      light: {
        bg: '#ecf4e9',
        surface: '#f9fdf6',
        surfaceStrong: '#e8f3e2',
        text: '#11200f',
        textMuted: '#435b40',
        accent: '#2a741b',
        accent2: '#0b7f65',
        accent3: '#9bcf7a',
        aura: ['#b2e38b', '#8ad9c5', '#e2f0a5', '#94beff'],
      },
    },
  },
  {
    id: 'iris',
    nameKey: 'theme.iris',
    modes: {
      dark: {
        bg: '#080919',
        surface: '#111329',
        surfaceStrong: '#1a1c3a',
        text: '#f2f1ff',
        textMuted: '#b5b2d6',
        accent: '#a795ff',
        accent2: '#58b8ff',
        accent3: '#e6d6ff',
        aura: ['#7c5cff', '#2f8cff', '#d08cff', '#36d6ff'],
      },
      light: {
        bg: '#efeefa',
        surface: '#fbfaff',
        surfaceStrong: '#eae7fb',
        text: '#13112a',
        textMuted: '#4c486e',
        accent: '#4c32d6',
        accent2: '#1a63d8',
        accent3: '#bcaeff',
        aura: ['#bcaeff', '#98c6ff', '#e0d2ff', '#93e2ff'],
      },
    },
  },
];

export function getTheme(id: string, themes: readonly ThemeDef[] = THEMES): ThemeDef | undefined {
  return themes.find((theme) => theme.id === id);
}

export function listThemeIds(themes: readonly ThemeDef[] = THEMES): string[] {
  return themes.map((theme) => theme.id);
}

/**
 * Resolves settings into a final palette. Unknown theme ids fall back to the
 * default theme. A custom accent replaces `accent` and leads the live aura;
 * the readable accent text and button ink are recomputed so text stays legible.
 */
export function resolveTheme(
  settings: Pick<DesignSettings, 'themeId' | 'mode' | 'customAccent'>,
  themes: readonly ThemeDef[] = THEMES,
): ResolvedTheme {
  const mode: Mode = settings.mode === 'light' ? 'light' : 'dark';
  const def = getTheme(settings.themeId, themes) ?? themes[0];
  const palette: ModePalette = def.modes[mode];
  const custom = settings.customAccent ? normalizeHex(settings.customAccent) : null;
  const accent = custom ?? palette.accent;
  const accentSource = custom ? 'custom' : 'theme';
  const backgrounds = [palette.bg, palette.surface, palette.surfaceStrong];
  const accentText = ensureContrast(
    accent,
    backgrounds,
    4.5,
    mode === 'dark' ? '#ffffff' : '#000000',
  );
  const ink = pickInk(accent);
  const onAccent = ensureContrast(ink, [accent], 4.5, ink === '#ffffff' ? '#ffffff' : '#000000');
  const aura: [string, string, string, string] = custom
    ? [custom, palette.aura[1], palette.aura[2], palette.aura[3]]
    : [...palette.aura];
  return {
    id: def.id,
    nameKey: def.nameKey,
    mode,
    bg: palette.bg,
    surface: palette.surface,
    surfaceStrong: palette.surfaceStrong,
    text: palette.text,
    textMuted: palette.textMuted,
    accent,
    accent2: palette.accent2,
    accent3: palette.accent3,
    aura,
    accentText,
    onAccent,
    accentSource,
  };
}

/** Contrast report for a resolved theme. The gate for applying a theme. */
export function themeContrast(resolved: ResolvedTheme): ContrastReport {
  return evaluateResolvedTheme(resolved);
}

/** One-line summary used in the picker and in tests. */
export function themeStatus(resolved: ResolvedTheme): { passes: boolean; bodyRatio: number; report: ContrastReport } {
  const report = themeContrast(resolved);
  return { passes: report.passes, bodyRatio: report.bodyRatio, report };
}

/**
 * CSS custom properties for a resolved theme. Every name is prefixed `--lu-`.
 * Core shell integration: the shell may define static tokens in its own
 * stylesheet or map its tokens onto these names; this function only sets the
 * colours and glass materials that change with theme, mode and accent.
 */
export function tokensFromTheme(theme: ResolvedTheme): Record<string, string> {
  const dark = theme.mode === 'dark';
  const tintedShadow = mix(theme.bg, '#000000', 0.68);
  const glassHi = dark ? alpha(mix(theme.surface, '#ffffff', 0.18), 0.74) : alpha('#ffffff', 0.84);
  const glassLo = dark
    ? alpha(mix(theme.surface, theme.accent2, 0.05), 0.58)
    : alpha(mix(theme.surface, theme.accent, 0.03), 0.54);
  return {
    '--lu-bg': theme.bg,
    '--lu-surface': theme.surface,
    '--lu-surface-strong': theme.surfaceStrong,
    '--lu-text': theme.text,
    '--lu-text-muted': theme.textMuted,
    '--lu-accent': theme.accent,
    '--lu-accent-2': theme.accent2,
    '--lu-accent-3': theme.accent3,
    '--lu-on-accent': theme.onAccent,
    '--lu-accent-text': theme.accentText,
    '--lu-aura-1': theme.aura[0],
    '--lu-aura-2': theme.aura[1],
    '--lu-aura-3': theme.aura[2],
    '--lu-aura-4': theme.aura[3],
    '--lu-border': dark ? alpha(mix('#ffffff', theme.accent2, 0.12), 0.14) : alpha(mix(theme.text, theme.bg, 0.35), 0.13),
    '--lu-glass-hi': glassHi,
    '--lu-glass-lo': glassLo,
    '--lu-glass-inset': dark ? alpha('#ffffff', 0.08) : alpha('#ffffff', 0.7),
    '--lu-glass-inset-strong': dark ? alpha('#ffffff', 0.14) : alpha('#ffffff', 0.86),
    '--lu-edge-hi': dark ? alpha('#ffffff', 0.34) : alpha('#ffffff', 0.96),
    '--lu-edge-lo': dark ? alpha('#ffffff', 0.08) : alpha(mix(theme.text, theme.bg, 0.5), 0.09),
    '--lu-edge-shade': dark ? alpha('#000000', 0.36) : alpha(mix(theme.text, theme.bg, 0.5), 0.08),
    '--lu-sheen': dark ? alpha(theme.accent2, 0.26) : alpha('#ffffff', 0.86),
    '--lu-shadow': dark
      ? `0 36px 70px -30px ${alpha('#000000', 0.82)}, 0 10px 24px -14px ${alpha(mix(theme.bg, theme.accent2, 0.25), 0.55)}`
      : `0 36px 70px -34px ${alpha(tintedShadow, 0.44)}, 0 10px 24px -14px ${alpha(tintedShadow, 0.18)}`,
    '--lu-shadow-soft': dark
      ? `0 18px 38px -22px ${alpha('#000000', 0.68)}, 0 4px 12px -8px ${alpha('#000000', 0.44)}`
      : `0 18px 38px -24px ${alpha(tintedShadow, 0.36)}, 0 4px 10px -8px ${alpha(tintedShadow, 0.13)}`,
    '--lu-focus': theme.accentText,
    '--lu-selection': dark ? alpha(theme.accent, 0.42) : alpha(theme.accent, 0.24),
    '--lu-scrim': dark ? alpha('#03040a', 0.62) : alpha('#ffffff', 0.42),
    '--lu-track': dark ? alpha('#ffffff', 0.16) : alpha(mix(theme.text, theme.bg, 0.35), 0.14),
    '--lu-chip': dark ? alpha('#ffffff', 0.09) : alpha('#ffffff', 0.64),
    '--lu-chip-hover': dark ? alpha('#ffffff', 0.16) : alpha('#ffffff', 0.88),
    '--lu-danger': dark ? '#ff9b9b' : '#b3261e',
    '--lu-success': dark ? '#9be9a8' : '#166534',
  };
}

/** Default tokens for first paint (Solar, dark) without JavaScript. */
export const FALLBACK_TOKENS: Record<string, string> = tokensFromTheme(
  resolveTheme(DEFAULT_SETTINGS),
);

/** Theme preview swatch colours: background + live lights + accent, for one mode. */
export function swatchColors(
  themeId: string,
  mode: Mode,
  customAccent: string | null = null,
): { bg: string; aura: [string, string, string, string]; accent: string; text: string; surface: string } {
  const resolved = resolveTheme({ themeId, mode, customAccent });
  return {
    bg: resolved.bg,
    aura: resolved.aura,
    accent: resolved.accent,
    text: resolved.text,
    surface: resolved.surface,
  };
}
