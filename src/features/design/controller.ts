/**
 * Design controller: one object that owns theme settings, applies the
 * `--lu-*` tokens to a root element, persists settings on the device, drives
 * the live background and tells mounted views when something changed.
 */

import { normalizeHex } from './contrast.ts';
import {
  devicePrefersReducedMotion,
  VISUALLY_HIDDEN_STYLE,
} from './dom.ts';
import {
  hapticNamed,
  supportsHaptics as detectHaptics,
  type HapticName,
  type HapticNavigator,
} from './haptics.ts';
import { createTranslator, detectLanguage, type Language, type Translator } from './i18n.ts';
import { createLiveBackground, type LiveBackground } from './live-background.ts';
import { getDefaultStorage, loadSettings, sanitizeSettings, saveSettings } from './store.ts';
import { resolveTheme, themeContrast, tokensFromTheme } from './themes.ts';
import type {
  ContrastReport,
  DesignSettings,
  ResolvedTheme,
  StorageLike,
  ThemeListener,
} from './types.ts';

export interface DesignChange {
  settings: DesignSettings;
  resolved: ResolvedTheme;
  report: ContrastReport;
  /** Which settings keys changed, or `init`. */
  reason: string;
}

export interface DesignAreaOptions {
  /** Element that receives the theme tokens and data attributes. */
  root: HTMLElement;
  storage?: StorageLike;
  language?: Language;
  settings?: Partial<DesignSettings>;
  now?: () => Date;
  liveCanvas?: HTMLCanvasElement | null;
  hapticNav?: HapticNavigator | null;
  /** Overrides the system reduced-motion check (tests). */
  prefersReducedMotion?: () => boolean;
  announce?: (message: string) => void;
}

export interface DesignArea {
  readonly settings: DesignSettings;
  readonly resolved: ResolvedTheme;
  readonly report: ContrastReport;
  readonly language: Language;
  readonly t: Translator;
  readonly storage: StorageLike;
  now(): Date;
  prefersReducedMotion(): boolean;
  /** True when smooth motion is on and the device does not ask for less. */
  motionOn(): boolean;
  supportsHaptics(): boolean;
  /** Applies a patch. Refuses themes that fail the 4.5:1 body-text gate. */
  update(patch: Partial<DesignSettings>): { applied: boolean; report: ContrastReport };
  setLanguage(language: Language): void;
  pulse(name: HapticName): boolean;
  announce(message: string): void;
  subscribe(listener: (change: DesignChange) => void): () => void;
  destroy(): void;
}

export function createDesignArea(options: DesignAreaOptions): DesignArea {
  const { root } = options;
  const storage = options.storage ?? getDefaultStorage();
  const nav = (globalThis as { navigator?: { language?: string; languages?: readonly string[] } }).navigator;
  const doc = root.ownerDocument ?? (typeof document !== 'undefined' ? document : null);

  const base = loadSettings(storage, {
    language: options.language ?? detectLanguage(nav),
  });
  let settings: DesignSettings = sanitizeSettings({ ...base, ...(options.settings ?? {}) }, base);
  let resolved: ResolvedTheme = resolveTheme(settings);
  let report: ContrastReport = themeContrast(resolved);
  // If a stored or injected theme fails the gate, fall back to the default theme.
  if (!report.passes) {
    settings = sanitizeSettings({ ...settings, themeId: 'solar', customAccent: null }, base);
    resolved = resolveTheme(settings);
    report = themeContrast(resolved);
  }
  let translator: Translator = createTranslator(settings.language);
  const listeners = new Set<(change: DesignChange) => void>();

  const reducedByOption = typeof options.prefersReducedMotion === 'function';
  let motionQuery: MediaQueryList | null = null;
  if (!reducedByOption && typeof globalThis.matchMedia === 'function') {
    try {
      motionQuery = globalThis.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      motionQuery = null;
    }
  }
  const prefersReducedMotion = (): boolean => {
    if (reducedByOption) return Boolean(options.prefersReducedMotion?.());
    if (motionQuery) return motionQuery.matches;
    return devicePrefersReducedMotion();
  };
  const motionOn = (): boolean => settings.smoothMotion && !prefersReducedMotion();

  // Live background
  const live: LiveBackground | null = options.liveCanvas
    ? createLiveBackground({ canvas: options.liveCanvas, reducedMotionQuery: reducedByOption ? null : motionQuery })
    : null;
  live?.setTheme(resolved);
  live?.setMotion(motionOn());

  // Live region for announcements
  let liveRegion: HTMLElement | null = null;
  if (!options.announce) {
    const host = doc?.body ?? root;
    liveRegion = doc?.createElement('div') ?? null;
    if (liveRegion) {
      liveRegion.className = 'lu-sr-only';
      liveRegion.setAttribute('data-lumen-live', '');
      liveRegion.setAttribute('role', 'status');
      liveRegion.setAttribute('aria-live', 'polite');
      liveRegion.setAttribute('aria-atomic', 'true');
      liveRegion.style.cssText = VISUALLY_HIDDEN_STYLE;
      host.appendChild(liveRegion);
    }
  }

  const applyRoot = (): void => {
    const tokens = tokensFromTheme(resolved);
    for (const [name, value] of Object.entries(tokens)) {
      root.style.setProperty(name, value);
    }
    root.style.setProperty('--lu-font-scale', String(settings.fontScale));
    root.style.colorScheme = resolved.mode;
    root.dataset.theme = resolved.id;
    root.dataset.mode = resolved.mode;
    root.dataset.motion = motionOn() ? 'smooth' : 'off';
    root.dataset.reducedMotion = prefersReducedMotion() ? 'true' : 'false';
    root.dataset.lang = settings.language;
    // Keep the browser UI (form controls, scrollbars, system surfaces) in step.
    const meta = doc?.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', resolved.bg);
  };

  const notify = (reason: string): void => {
    const payload: DesignChange = { settings, resolved, report, reason };
    for (const listener of [...listeners]) listener(payload);
  };

  const update = (patch: Partial<DesignSettings>): { applied: boolean; report: ContrastReport } => {
    const next = sanitizeSettings({ ...settings, ...patch }, settings);
    const nextResolved = resolveTheme(next);
    const nextReport = themeContrast(nextResolved);
    if (!nextReport.passes) {
      return { applied: false, report: nextReport };
    }
    const changedKeys = (Object.keys(patch) as Array<keyof DesignSettings>).filter(
      (key) => next[key] !== settings[key],
    );
    const languageChanged = changedKeys.includes('language');
    const motionChanged =
      changedKeys.includes('smoothMotion') || languageChanged || changedKeys.length === 0;
    const themeChanged =
      changedKeys.includes('themeId') ||
      changedKeys.includes('mode') ||
      changedKeys.includes('customAccent') ||
      changedKeys.includes('language');
    settings = next;
    resolved = nextResolved;
    report = nextReport;
    translator = createTranslator(settings.language);
    const reason = changedKeys.length > 0 ? changedKeys.join(',') : 'none';
    applyRoot();
    saveSettings(storage, settings);
    if (themeChanged) live?.setTheme(resolved);
    if (motionChanged) live?.setMotion(motionOn());
    notify(reason);
    return { applied: true, report };
  };

  const announce = (message: string): void => {
    if (options.announce) {
      options.announce(message);
      return;
    }
    if (!liveRegion) return;
    liveRegion.textContent = '';
    const target = liveRegion;
    const write = () => {
      target.textContent = message;
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(write);
    else setTimeout(write, 20);
  };

  if (motionQuery && typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', () => {
      applyRoot();
      live?.setMotion(motionOn());
      notify('motion-preference');
    });
  }

  applyRoot();

  const area: DesignArea = {
    get settings() {
      return settings;
    },
    get resolved() {
      return resolved;
    },
    get report() {
      return report;
    },
    get language() {
      return settings.language;
    },
    get t() {
      return translator;
    },
    storage,
    now: options.now ?? (() => new Date()),
    prefersReducedMotion,
    motionOn,
    supportsHaptics: () => detectHaptics(options.hapticNav ?? undefined),
    update,
    setLanguage(language: Language) {
      update({ language });
    },
    pulse(name: HapticName) {
      return hapticNamed(name, settings.haptics, options.hapticNav);
    },
    announce,
    subscribe(listener: (change: DesignChange) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    destroy() {
      listeners.clear();
      live?.destroy();
      liveRegion?.remove();
    },
  };
  return area;
}

/** Re-exported so consumers only need one import for custom accent checks. */
export function isValidAccent(value: string): boolean {
  return normalizeHex(value) !== null;
}

/** Adapter that lets a host pass its own theme listener type. */
export type { ThemeListener };
