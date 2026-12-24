/**
 * Standalone demo bootstrap. The core shell does not import this file; it is
 * only the entry for `standalone.html` and shows one way to wire the area:
 * create the controller, mount the four views, route tabs and act as a tiny
 * "shell" that turns `lumen:play` events into player state.
 */

import { createDesignArea, type DesignArea } from './controller.ts';
import { DEMO_DATA, type DemoData } from './data.ts';
import { escapeHtml as esc, qs, qsa } from './dom.ts';
import { LUMEN_EVENTS, type LumenPlayDetail } from './events.ts';
import { mountHomeScreen, type HomeView } from './home.ts';
import { icon, lumenMark, type IconName } from './icons.ts';
import type { MessageKey } from './i18n.ts';
import { mountShareStudio, type ShareStudioView } from './share-studio.ts';
import { mountThemePanel, type ThemePanelView } from './theme-panel.ts';
import { mountWidgetBoard, type WidgetBoard } from './widgets.ts';

export type DemoTab = 'home' | 'widgets' | 'theme' | 'share';

const TABS: readonly DemoTab[] = ['home', 'widgets', 'theme', 'share'];

const TAB_META: Record<DemoTab, { label: MessageKey; icon: IconName; panel: string }> = {
  home: { label: 'tab.home', icon: 'home', panel: 'panel-home' },
  widgets: { label: 'tab.widgets', icon: 'grid', panel: 'panel-widgets' },
  theme: { label: 'tab.theme', icon: 'palette', panel: 'panel-theme' },
  share: { label: 'tab.share', icon: 'share', panel: 'panel-share' },
};

export interface StandaloneApp {
  area: DesignArea;
  home: HomeView;
  board: WidgetBoard;
  panel: ThemePanelView;
  share: ShareStudioView;
  setTab(tab: DemoTab): void;
}

function isTab(value: string): value is DemoTab {
  return (TABS as readonly string[]).includes(value);
}

export function bootStandalone(doc: Document = document, data: DemoData = DEMO_DATA): StandaloneApp | null {
  if (!doc.body || !doc.body.hasAttribute('data-lumen-standalone')) return null;
  const root = doc.documentElement;
  const topbar = qs<HTMLElement>(doc, '#lu-topbar');
  const liveCanvas = qs<HTMLCanvasElement>(doc, '#lu-live-bg');
  const area = createDesignArea({ root, liveCanvas });

  let activeTab: DemoTab = 'home';

  const panelHome = qs<HTMLElement>(doc, '#panel-home');
  const widgetsMount = qs<HTMLElement>(doc, '#lu-widgets-mount');
  const panelTheme = qs<HTMLElement>(doc, '#panel-theme');
  const panelShare = qs<HTMLElement>(doc, '#panel-share');
  if (!panelHome || !widgetsMount || !panelTheme || !panelShare) return null;

  const home = mountHomeScreen(panelHome, area, data);
  const board = mountWidgetBoard(widgetsMount, area, { data });
  const panel = mountThemePanel(panelTheme, area);
  const share = mountShareStudio(panelShare, area);

  function renderChrome(): void {
    const t = area.t;
    if (topbar) {
      topbar.innerHTML = `
        <div class="lu-topbar__brand">
          <span class="lu-brand-mark" aria-hidden="true">${lumenMark()}</span>
          <span class="lu-brand-name">Lumen</span>
        </div>
        <div class="lu-tabs" role="tablist" aria-label="${esc(t('tabs.label'))}">
          ${TABS.map((id) => {
            const meta = TAB_META[id];
            const on = id === activeTab;
            return `<button type="button" role="tab" id="tab-${id}" class="lu-tab" aria-selected="${on}" aria-controls="${meta.panel}" tabindex="${on ? '0' : '-1'}" data-tab="${id}">${icon(meta.icon)}<span>${esc(t(meta.label))}</span></button>`;
          }).join('')}
        </div>
        <div class="lu-seg lu-seg--sm lu-topbar__lang" role="group" aria-label="${esc(t('lang.group'))}">
          <button type="button" class="lu-seg__btn" data-topbar-lang="en" aria-pressed="${area.language === 'en'}" aria-label="${esc(t('lang.en'))}" lang="en" translate="no">EN</button>
          <button type="button" class="lu-seg__btn" data-topbar-lang="de" aria-pressed="${area.language === 'de'}" aria-label="${esc(t('lang.de'))}" lang="de" translate="no">DE</button>
        </div>`;
    }
    const skip = qs<HTMLAnchorElement>(doc, '.lu-skip');
    if (skip) skip.textContent = t('skip.link');
    const widgetsHead = qs<HTMLElement>(doc, '[data-viewhead="widgets"]');
    if (widgetsHead) {
      widgetsHead.innerHTML = `<header class="lu-viewhead"><h2 class="lu-viewhead__title">${esc(t('tab.widgets'))}</h2><p class="lu-viewhead__sub">${esc(t('widgets.sub'))}</p></header>`;
    }
    const footer = qs<HTMLElement>(doc, '#lu-footer-note');
    if (footer) footer.textContent = t('demo.note');
    const noscript = qs<HTMLElement>(doc, '.lu-noscript');
    if (noscript) noscript.textContent = t('noscript');
    doc.title = t('doc.title');
  }

  function setTab(tab: DemoTab, options: { focus?: boolean; updateHash?: boolean } = {}): void {
    activeTab = tab;
    TABS.forEach((id) => {
      const meta = TAB_META[id];
      const on = id === tab;
      const tabBtn = qs<HTMLElement>(doc, `#tab-${id}`);
      const panelEl = qs<HTMLElement>(doc, `#${meta.panel}`);
      if (tabBtn) {
        tabBtn.setAttribute('aria-selected', String(on));
        tabBtn.tabIndex = on ? 0 : -1;
      }
      if (panelEl) panelEl.hidden = !on;
    });
    if (options.focus) {
      const btn = qs<HTMLElement>(doc, `#tab-${tab}`);
      try {
        btn?.focus({ preventScroll: true });
      } catch {
        btn?.focus();
      }
    }
    if (options.updateHash !== false) {
      try {
        if (doc.defaultView?.history) doc.defaultView.history.replaceState(null, '', `#${tab}`);
      } catch {
        /* history is unavailable on some origins */
      }
    }
  }

  if (topbar) {
    topbar.addEventListener('click', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      const tabBtn = target.closest<HTMLElement>('[data-tab]');
      if (tabBtn && tabBtn.dataset.tab && isTab(tabBtn.dataset.tab)) {
        setTab(tabBtn.dataset.tab);
        return;
      }
      const langBtn = target.closest<HTMLElement>('[data-topbar-lang]');
      if (langBtn) {
        const lang = langBtn.dataset.topbarLang;
        if (lang === 'en' || lang === 'de') {
          area.update({ language: lang });
          area.pulse('tap');
        }
      }
    });
    topbar.addEventListener('keydown', (event) => {
      const target = event.target as HTMLElement | null;
      if (!target || typeof target.closest !== 'function') return;
      if (!target.closest('[role="tab"]')) return;
      const index = TABS.indexOf(activeTab);
      let nextIndex: number | null = null;
      if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
      else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = TABS.length - 1;
      if (nextIndex !== null) {
        event.preventDefault();
        setTab(TABS[nextIndex], { focus: true });
      }
    });
  }

  // Demo shell wiring: a play request with a known track feeds the player.
  doc.addEventListener(LUMEN_EVENTS.play, (event) => {
    const detail = (event as CustomEvent<LumenPlayDetail>).detail;
    if (!detail || !detail.trackId) return;
    const track = data.tracks[detail.trackId];
    if (!track) return;
    board.setPlayer({ trackId: track.id, playing: true, progress: 0.04, liked: false });
    area.announce(area.t('w.playbackStatus', { title: track.title, artist: track.artist }));
  });

  area.subscribe(() => {
    if (root.lang !== area.language) root.lang = area.language;
    renderChrome();
    setTab(activeTab, { updateHash: false });
  });

  root.lang = area.language;
  renderChrome();

  const fromHash = (doc.defaultView?.location.hash ?? '').replace(/^#/, '');
  setTab(isTab(fromHash) ? fromHash : 'home', { updateHash: false });

  // Keep `aria-labelledby` on each panel in sync after every chrome render.
  qsa<HTMLElement>(doc, '[role="tabpanel"]').forEach((panelEl) => {
    if (!panelEl.hasAttribute('aria-labelledby')) {
      const id = panelEl.id.replace(/^panel-/, 'tab-');
      panelEl.setAttribute('aria-labelledby', id);
    }
  });

  return { area, home, board, panel, share, setTab };
}

if (typeof document !== 'undefined') {
  const start = (): void => {
    bootStandalone(document);
  };
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', start, { once: true });
  } else {
    start();
  }
}
