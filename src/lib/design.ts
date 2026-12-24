import { useSyncExternalStore } from 'react';
import { createDesignArea, type DesignArea, type DesignChange } from '../features/design/controller.ts';
import type { WidgetBoard } from '../features/design/widgets.ts';
import * as store from './store';

/* One design area for the whole shell: it owns the theme settings, writes the
   --lu-* tokens and data-* attributes to <html>, and keeps the shell language
   in step. Views subscribe through useDesignVersion() or area.subscribe(). */

let area: DesignArea | null = null;
let version = 0;
const listeners = new Set<() => void>();
let activeBoard: WidgetBoard | null = null;

export function initDesign(): DesignArea {
  if (area) return area;
  const root = document.documentElement;
  let storage: Storage | undefined;
  try {
    storage = window.localStorage;
  } catch {
    storage = undefined;
  }
  const created = createDesignArea({
    root,
    storage,
    language: store.getState().settings.lang,
  });
  area = created;
  root.lang = created.language;
  if (store.getState().settings.lang !== created.language) {
    store.setSettings({ lang: created.language });
  }
  created.subscribe((change: DesignChange) => {
    const lang = change.settings.language;
    if (store.getState().settings.lang !== lang) store.setSettings({ lang });
    if (document.documentElement.lang !== lang) document.documentElement.lang = lang;
    version += 1;
    for (const listener of [...listeners]) listener();
  });
  return created;
}

export function getDesignArea(): DesignArea {
  return area ?? initDesign();
}

export function subscribeDesign(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Re-renders React views when the design area changes (theme, language, motion...). */
export function useDesignVersion(): number {
  return useSyncExternalStore(subscribeDesign, () => version, () => version);
}

/** The mounted widget board (only when Home is visible), so shell events can feed it. */
export function setActiveBoard(board: WidgetBoard | null): void {
  activeBoard = board;
}

export function getActiveBoard(): WidgetBoard | null {
  return activeBoard;
}

export function getDesignState(): {
  themeId: string;
  mode: string;
  customAccent: string | null;
  fontScale: number;
  smoothMotion: boolean;
  haptics: boolean;
  language: string;
  bg: string;
  accent: string;
  bodyRatio: number;
  passes: boolean;
  theme: string;
  lang: string;
} {
  const a = getDesignArea();
  return {
    themeId: a.settings.themeId,
    mode: a.settings.mode,
    customAccent: a.settings.customAccent,
    fontScale: a.settings.fontScale,
    smoothMotion: a.settings.smoothMotion,
    haptics: a.settings.haptics,
    language: a.language,
    bg: a.resolved.bg,
    accent: a.resolved.accent,
    bodyRatio: a.report.bodyRatio,
    passes: a.report.passes,
    theme: a.resolved.id,
    lang: a.language,
  };
}
