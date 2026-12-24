/**
 * Device-local persistence for settings and home section order.
 * Uses localStorage when available, with an in-memory fallback so tests and
 * private browsing modes keep working.
 */

import { isLanguage } from './i18n.ts';
import { DEFAULT_SETTINGS, FONT_SCALES, THEMES } from './themes.ts';
import { normalizeHex } from './contrast.ts';
import type { DesignSettings, Language, Mode, StorageLike } from './types.ts';
import { homeOrderKey, normalizeHomeOrder } from './home-order.ts';

export const STORAGE_KEYS = {
  settings: 'lumen.design.settings.v1',
  homeOrder: 'lumen.design.home-order.v1',
} as const;

/** In-memory storage that follows the StorageLike shape. */
export function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? (map.get(key) as string) : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

/** Returns window.localStorage when it is usable, else a fresh memory store. */
export function getDefaultStorage(): StorageLike {
  try {
    const storage = (globalThis as { localStorage?: StorageLike }).localStorage;
    if (!storage) return createMemoryStorage();
    const probe = 'lumen.design.probe';
    storage.setItem(probe, '1');
    storage.removeItem?.(probe);
    return storage;
  } catch {
    return createMemoryStorage();
  }
}

export function loadJson<T>(storage: StorageLike, key: string, fallback: T): T {
  try {
    const raw = storage.getItem(key);
    if (raw === null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function saveJson(storage: StorageLike, key: string, value: unknown): boolean {
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/**
 * Coerces any value into valid settings. Bad fields fall back to `base`.
 * Unknown theme ids fall back to the base theme.
 */
export function sanitizeSettings(input: unknown, base: DesignSettings = DEFAULT_SETTINGS): DesignSettings {
  const raw = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const themeIds = THEMES.map((theme) => theme.id);
  const themeId =
    typeof raw.themeId === 'string' && themeIds.includes(raw.themeId) ? raw.themeId : base.themeId;
  const mode: Mode = raw.mode === 'light' || raw.mode === 'dark' ? raw.mode : base.mode;
  const customParsed = typeof raw.customAccent === 'string' ? normalizeHex(raw.customAccent) : null;
  const customAccent =
    raw.customAccent === null ? null : customParsed ?? base.customAccent;
  const fontScale =
    typeof raw.fontScale === 'number' && FONT_SCALES.includes(raw.fontScale) ? raw.fontScale : base.fontScale;
  const smoothMotion =
    typeof raw.smoothMotion === 'boolean' ? raw.smoothMotion : base.smoothMotion;
  const haptics = typeof raw.haptics === 'boolean' ? raw.haptics : base.haptics;
  const language: Language = isLanguage(raw.language) ? raw.language : base.language;
  return { themeId, mode, customAccent, fontScale, smoothMotion, haptics, language };
}

export function loadSettings(
  storage: StorageLike,
  options: { language?: Language; base?: DesignSettings } = {},
): DesignSettings {
  const base = { ...(options.base ?? DEFAULT_SETTINGS) };
  if (options.language) base.language = options.language;
  const stored = loadJson<unknown>(storage, STORAGE_KEYS.settings, null);
  return sanitizeSettings(stored, base);
}

export function saveSettings(storage: StorageLike, settings: DesignSettings): boolean {
  return saveJson(storage, STORAGE_KEYS.settings, sanitizeSettings(settings));
}

export function loadHomeOrder(storage: StorageLike): ReturnType<typeof normalizeHomeOrder> {
  return normalizeHomeOrder(loadJson<unknown>(storage, homeOrderKey(), null));
}

export function saveHomeOrder(storage: StorageLike, order: readonly string[]): boolean {
  return saveJson(storage, homeOrderKey(), normalizeHomeOrder(order));
}
