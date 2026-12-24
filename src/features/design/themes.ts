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

export const THEMES: readonly ThemeDef[] = [
  {
    id: 'solar',
    nameKey: 'theme.solar',
    modes: {
      dark: {
        bg: '#0e0b09',
        surface: '#1b1613',
        surfaceStrong: '#241d18',
        text: '#fbf4ea',
        textMuted: '#c9bbac',
        accent: '#ffb25c',
        accent2: '#ff7e5f',
        accent3: '#ffe2a8',
        aura: ['#ff9a3d', '#e0457b', '#ffd27a', '#5b3fd6'],
      },
      light: {
        bg: '#f7f1e8',
        surface: '#fffbf5',
        surfaceStrong: '#fff5e8',
        text: '#201811',
        textMuted: '#5f5245',
        accent: '#e2701a',
        accent2: '#d9486f',
        accent3: '#ffcf85',
        aura: ['#ffb25c', '#ff8f8f', '#ffe3b0', '#b79cff'],
      },
    },
  },
  {
    id: 'tide',
    nameKey: 'theme.tide',
    modes: {
      dark: {
        bg: '#060d12',
        surface: '#0f1b22',
        surfaceStrong: '#15262f',
        text: '#eaf6f8',
        textMuted: '#a3bcc4',
        accent: '#3fd6c9',
        accent2: '#4c8dff',
        accent3: '#a9f0e4',
        aura: ['#19c3b6', '#2f6bff', '#7ff3e0', '#2a3fcf'],
      },
      light: {
        bg: '#eaf3f4',
        surface: '#f8fcfd',
        surfaceStrong: '#eff8fa',
        text: '#0c1e24',
        textMuted: '#3f5b65',
        accent: '#0d8a84',
        accent2: '#2563eb',
        accent3: '#7adfd4',
        aura: ['#7ce7dc', '#8fb6ff', '#c9f5f0', '#7a8cff'],
      },
    },
  },
  {
    id: 'bloom',
    nameKey: 'theme.bloom',
    modes: {
      dark: {
        bg: '#100810',
        surface: '#1e131c',
        surfaceStrong: '#2a1a26',
        text: '#fbeff5',
        textMuted: '#d0b6c5',
        accent: '#ff7ba9',
        accent2: '#b58cff',
        accent3: '#ffc4d9',
        aura: ['#ff5c93', '#9b5cff', '#ffb07a', '#ff8fd0'],
      },
      light: {
        bg: '#f8eef2',
        surface: '#fff9fb',
        surfaceStrong: '#fff1f6',
        text: '#25121c',
        textMuted: '#694858',
        accent: '#c42a6e',
        accent2: '#7c4ddb',
        accent3: '#f7a8c6',
        aura: ['#ffb3cd', '#d3b8ff', '#ffd9b8', '#ff9ccb'],
      },
    },
  },
  {
    id: 'grove',
    nameKey: 'theme.grove',
    modes: {
      dark: {
        bg: '#07100a',
        surface: '#112016',
        surfaceStrong: '#172b1d',
        text: '#eff7ec',
        textMuted: '#b0c3ab',
        accent: '#8fe06a',
        accent2: '#2dc7a0',
        accent3: '#d6f5a8',
        aura: ['#57c64b', '#1fb58c', '#c8ec6a', '#2f7aff'],
      },
      light: {
        bg: '#eef4ea',
        surface: '#fafdf7',
        surfaceStrong: '#f2f8ec',
        text: '#12200f',
        textMuted: '#475c43',
        accent: '#2f7d1f',
        accent2: '#0f8a6e',
        accent3: '#a9d989',
        aura: ['#b6e58f', '#8fdcc8', '#e7f3b0', '#9cc4ff'],
      },
    },
  },
  {
    id: 'iris',
    nameKey: 'theme.iris',
    modes: {
      dark: {
        bg: '#0a0916',
        surface: '#17152b',
        surfaceStrong: '#201d39',
        text: '#f1f0ff',
        textMuted: '#b8b4d8',
        accent: '#a695ff',
        accent2: '#5ca8ff',
        accent3: '#e0d4ff',
        aura: ['#7c5cff', '#3f8cff', '#d18cff', '#39d0ff'],
      },
      light: {
        bg: '#f0effa',
        surface: '#fbfaff',
        surfaceStrong: '#f3f1fe',
        text: '#14122b',
        textMuted: '#4e4a73',
        accent: '#5638e0',
        accent2: '#1f6fe0',
        accent3: '#c3b4ff',
        aura: ['#c0b2ff', '#9cc8ff', '#e4d4ff', '#9be5ff'],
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
  const tintedShadow = mix(theme.bg, '#000000', 0.65);
  const glassHi = dark ? alpha(mix(theme.surface, '#ffffff', 0.13), 0.66) : alpha('#ffffff', 0.72);
  const glassLo = dark
    ? alpha(mix(theme.surface, '#000000', 0.04), 0.5)
    : alpha(mix(theme.surface, theme.accent, 0.035), 0.46);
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
    '--lu-border': dark ? alpha('#ffffff', 0.11) : alpha(mix(theme.text, theme.bg, 0.4), 0.12),
    '--lu-glass-hi': glassHi,
    '--lu-glass-lo': glassLo,
    '--lu-glass-inset': dark ? alpha('#ffffff', 0.06) : alpha('#ffffff', 0.6),
    '--lu-glass-inset-strong': dark ? alpha('#ffffff', 0.1) : alpha('#ffffff', 0.78),
    '--lu-edge-hi': dark ? alpha('#ffffff', 0.24) : alpha('#ffffff', 0.9),
    '--lu-edge-lo': dark ? alpha('#ffffff', 0.07) : alpha(mix(theme.text, theme.bg, 0.5), 0.08),
    '--lu-edge-shade': dark ? alpha('#000000', 0.28) : alpha(mix(theme.text, theme.bg, 0.5), 0.07),
    '--lu-sheen': dark ? alpha(theme.aura[0], 0.22) : alpha('#ffffff', 0.8),
    '--lu-shadow': dark
      ? `0 30px 60px -30px ${alpha('#000000', 0.74)}, 0 8px 22px -12px ${alpha('#000000', 0.46)}`
      : `0 30px 60px -32px ${alpha(tintedShadow, 0.42)}, 0 8px 20px -12px ${alpha(tintedShadow, 0.16)}`,
    '--lu-shadow-soft': dark
      ? `0 16px 34px -20px ${alpha('#000000', 0.62)}, 0 4px 12px -8px ${alpha('#000000', 0.4)}`
      : `0 16px 34px -22px ${alpha(tintedShadow, 0.34)}, 0 4px 10px -8px ${alpha(tintedShadow, 0.12)}`,
    '--lu-focus': theme.accentText,
    '--lu-selection': dark ? alpha(theme.accent, 0.4) : alpha(theme.accent, 0.25),
    '--lu-scrim': dark ? alpha('#05060c', 0.58) : alpha('#ffffff', 0.38),
    '--lu-track': dark ? alpha('#ffffff', 0.14) : alpha(mix(theme.text, theme.bg, 0.35), 0.14),
    '--lu-chip': dark ? alpha('#ffffff', 0.08) : alpha('#ffffff', 0.62),
    '--lu-chip-hover': dark ? alpha('#ffffff', 0.14) : alpha('#ffffff', 0.86),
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
