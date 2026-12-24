/**
 * Lumen design area — shared types.
 * The module is framework-free: every view is plain DOM and plain CSS.
 */

import type { MessageKey } from './i18n.ts';

export type Mode = 'dark' | 'light';
export type Language = 'en' | 'de';

/** A palette for one theme in one mode. All colours are `#rrggbb`. */
export interface ModePalette {
  /** Page ground behind the glass. */
  bg: string;
  /** Solid equivalent of a glass panel. Used for contrast checks. */
  surface: string;
  /** Solid equivalent of a raised glass well. Used for contrast checks. */
  surfaceStrong: string;
  /** Primary body text. */
  text: string;
  /** Secondary text. */
  textMuted: string;
  /** Primary accent (buttons, highlights, rings). */
  accent: string;
  /** Two companion light colours for the live background. */
  accent2: string;
  accent3: string;
  /** Four light colours for the live background, in order of weight. */
  aura: [string, string, string, string];
}

export interface ThemeDef {
  id: string;
  /** i18n key for the theme name. */
  nameKey: MessageKey;
  modes: Record<Mode, ModePalette>;
}

export interface DesignSettings {
  themeId: string;
  mode: Mode;
  /** `#rrggbb` or `null` to use the theme accent. */
  customAccent: string | null;
  /** 0.9 | 1 | 1.1 | 1.25 */
  fontScale: number;
  /** false freezes glass transitions and the live background. */
  smoothMotion: boolean;
  /** Uses navigator.vibrate where the device supports it. */
  haptics: boolean;
  language: Language;
}

/** The final palette after theme + mode + custom accent are resolved. */
export interface ResolvedTheme {
  id: string;
  nameKey: MessageKey;
  mode: Mode;
  bg: string;
  surface: string;
  surfaceStrong: string;
  text: string;
  textMuted: string;
  accent: string;
  accent2: string;
  accent3: string;
  aura: [string, string, string, string];
  /** Accent tone that reaches 4.5:1 on bg and glass. Used for accent text and focus rings. */
  accentText: string;
  /** Ink that sits on a filled accent button. */
  onAccent: string;
  /** `theme` when the accent comes from the theme, `custom` when the user picked it. */
  accentSource: 'theme' | 'custom';
}

export type ContrastPairId =
  | 'text-bg'
  | 'text-surface'
  | 'text-surface-strong'
  | 'muted-bg'
  | 'muted-surface'
  | 'muted-surface-strong'
  | 'accent-text-bg'
  | 'accent-text-surface'
  | 'on-accent-accent';

export interface ContrastCheck {
  id: ContrastPairId;
  fg: string;
  bg: string;
  ratio: number;
  required: number;
  passes: boolean;
}

export interface ContrastReport {
  passes: boolean;
  /** Lowest ratio among the body-text pairs (text on bg / glass). */
  bodyRatio: number;
  checks: ContrastCheck[];
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export type ThemeListener = (settings: DesignSettings, resolved: ResolvedTheme) => void;
