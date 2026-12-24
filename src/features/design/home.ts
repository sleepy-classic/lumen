/**
 * Home screen: greeting by time of day plus five shelves (continue listening,
 * made for you, trending songs, recently added, pinned playlists). Shelves can
 * be reordered by dragging the handle (Pointer Events, 1:1 tracking) or with
 * the arrow keys. The order is saved on the device.
 */

import type { DesignArea } from './controller.ts';
import { coverHtml, coverSvg, mosaicHtml } from './covers.ts';
import { DEMO_DATA, type ContinueItem, type DemoData } from './data.ts';
import { activeFocusKey, escapeHtml as esc, qs, qsa, restoreFocus } from './dom.ts';
import {
  emitLumenEvent,
  LUMEN_EVENTS,
  type LumenPlayDetail,
} from './events.ts';
import {
  HOME_SECTIONS,
  defaultHomeOrder,
  isDefaultHomeOrder,
  normalizeHomeOrder,
  reorderWithKey,
  type HomeSectionId,
} from './home-order.ts';
import { icon } from './icons.ts';
import {
  formatDuration,
  formatHoursMinutes,
  formatNumber,
  formatWeekdayDate,
  type MessageKey,
  type Translator,
} from './i18n.ts';
import { loadHomeOrder, saveHomeOrder } from './store.ts';

export type GreetingKey =
  | 'home.greeting.morning'
  | 'home.greeting.afternoon'
  | 'home.greeting.evening'
  | 'home.greeting.night';

/** Morning 05–11, afternoon 12–16, evening 17–21, night 22–04. */
export function greetingKeyForHour(hour: number): GreetingKey {
  const h = ((Math.floor(hour) % 24) + 24) % 24;
  if (h >= 5 && h < 12) return 'home.greeting.morning';
  if (h >= 12 && h < 17) return 'home.greeting.afternoon';
  if (h >= 17 && h < 22) return 'home.greeting.evening';
  return 'home.greeting.night';
}

export const SECTION_KEYS: Record<HomeSectionId, MessageKey> = {
  continue: 'section.continue',
  made: 'section.made',
  trending: 'section.trending',
  recent: 'section.recent',
  pinned: 'section.pinned',
};

const MIX_FIRST_TRACK: Record<string, string> = {
  morning: 'paper-lanterns',
  focus: 'glasshouse',
  kitchen: 'velvet-static',
  sunday: 'tidal-glass',
};

const PLAYLIST_FIRST_TRACK: Record<string, string> = {
  'late-night-kitchen': 'velvet-static',
  'sunday-pancakes': 'paper-lanterns',
  'rainy-window': 'tidal-glass',
  'long-drive-home': 'little-comets',
};

interface Ctx {
  area: DesignArea;
  data: DemoData;
  t: Translator;
}

function addedLabel(t: Translator, daysAgo: number): string {
  if (daysAgo <= 0) return t('home.addedToday');
  if (daysAgo === 1) return t('home.addedYesterday');
  return t.plural('home.addedDaysAgo_other', daysAgo);
}

function continueTitle(item: ContinueItem, t: Translator): string {
  return item.titleKey ? t(item.titleKey) : item.title ?? '';
}

function continueCardHtml(item: ContinueItem, index: number, ctx: Ctx): string {
  const { t } = ctx;
  const title = continueTitle(item, t);
  const pct = Math.round(item.progress * 100);
  const artist = item.titleKey ? t('home.mixMeta') : item.artist ?? '';
  return `<li class="lu-card lu-card--continue">
    <div class="lu-card__art">
      ${coverHtml(item.cover, `cont-${item.id}`)}
      <button type="button" class="lu-play lu-card__play" data-play="continue:${esc(item.id)}" data-focus-key="cont-play-${index}" aria-label="${esc(t('home.resume', { title }))}">${icon('play')}</button>
    </div>
    <div class="lu-card__body">
      <h3 class="lu-card__title">${esc(title)}</h3>
      <p class="lu-card__meta">${esc(artist)}</p>
      <div class="lu-progress" role="progressbar" aria-label="${esc(t('w.progressOf', { title }))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${esc(t('w.percentPlayed', { percent: pct }))}">
        <span class="lu-progress__fill" style="inline-size:${(item.progress * 100).toFixed(1)}%"></span>
      </div>
      <p class="lu-card__small">${esc(t('home.minLeft', { n: item.remainingMin }))}</p>
    </div>
  </li>`;
}

function madeCardHtml(ctx: Ctx): string {
  const { t, data } = ctx;
  return data.mixes
    .map((mix, i) => {
      const name = mix.name ?? t(mix.nameKey);
      return `<li class="lu-card lu-card--mix">
        <div class="lu-card__art">
          ${mosaicHtml(mix.covers, `mix-${mix.id}`)}
          <button type="button" class="lu-play lu-card__play" data-play="mix:${esc(mix.id)}" data-focus-key="made-play-${i}" aria-label="${esc(t('home.playMix', { name }))}">${icon('play')}</button>
        </div>
        <h3 class="lu-card__title">${esc(name)}</h3>
        <p class="lu-card__meta lu-clamp-2">${esc(mix.desc ?? t(mix.descKey))}</p>
        <p class="lu-card__small">${esc(t.plural('count.songs_other', mix.count))}</p>
      </li>`;
    })
    .join('');
}

function trendingHtml(ctx: Ctx): string {
  const { t, data } = ctx;
  return data.trending
    .map((item, i) => {
      const track = data.tracks[item.trackId];
      if (!track) return '';
      let trend: string;
      if (item.isNew) {
        trend = `<span class="lu-sr">${esc(t('home.trendNew'))}</span>`;
      } else if (item.change > 0) {
        trend = `<span class="lu-trend__mover" aria-hidden="true">${icon('trendUp')}+${item.change}</span><span class="lu-sr">${esc(t.plural('home.trendUp_other', item.change))}</span>`;
      } else if (item.change < 0) {
        const n = Math.abs(item.change);
        trend = `<span class="lu-trend__mover lu-trend__mover--down" aria-hidden="true">${icon('trendDown')}−${n}</span><span class="lu-sr">${esc(t.plural('home.trendDown_other', n))}</span>`;
      } else {
        trend = `<span class="lu-sr">${esc(t('home.trendSteady'))}</span>`;
      }
      return `<li class="lu-trend__row">
        <span class="lu-trend__rank" aria-hidden="true">${i + 1}</span>
        <span class="lu-sr">${esc(t('home.rank', { n: i + 1 }))}</span>
        <span class="lu-cover lu-cover--sm">${coverSvg(track.cover, `trend-${track.id}`)}</span>
        <div class="lu-trend__meta">
          <h3 class="lu-trend__title">${esc(track.title)}</h3>
          <p class="lu-trend__artist">${esc(track.artist)}</p>
        </div>
        <span class="lu-trend__chip">${trend}</span>
        <span class="lu-trend__dur" aria-hidden="true">${formatDuration(track.duration)}</span>
        <button type="button" class="lu-iconbtn lu-iconbtn--soft lu-iconbtn--sm" data-play="track:${esc(track.id)}" data-focus-key="trend-play-${i}" aria-label="${esc(t('home.playTrack', { title: track.title, artist: track.artist }))}">${icon('play')}</button>
      </li>`;
    })
    .join('');
}

function recentHtml(ctx: Ctx): string {
  const { t, data } = ctx;
  return data.albums
    .map((album, i) => {
      const tag = album.releaseTag
        ? `<span class="lu-tag lu-card__tag">${esc(album.releaseTag === 'out' ? t('w.outNow') : t('home.new'))}</span>`
        : '';
      return `<li class="lu-card lu-card--album">
        <div class="lu-card__art">
          ${coverHtml(album.cover, `album-${album.id}`)}
          ${tag}
          <button type="button" class="lu-play lu-card__play" data-play="album:${esc(album.id)}" data-focus-key="recent-play-${i}" aria-label="${esc(t('home.playAlbum', { title: album.title, artist: album.artist }))}">${icon('play')}</button>
        </div>
        <h3 class="lu-card__title">${esc(album.title)}</h3>
        <p class="lu-card__meta">${esc(album.artist)}</p>
        <p class="lu-card__small lu-meta-line"><span>${esc(t(album.typeKey))}</span><span>${esc(addedLabel(t, album.addedDaysAgo))}</span></p>
      </li>`;
    })
    .join('');
}

function pinnedHtml(ctx: Ctx): string {
  const { t, area, data } = ctx;
  return data.playlists
    .filter((playlist) => playlist.pinned)
    .map((playlist, i) => {
      const name = playlist.name ?? t(playlist.nameKey);
      return `<li class="lu-pin">
        <span class="lu-cover lu-pin__art">${coverSvg(playlist.covers[0], `pin-${playlist.id}`)}</span>
        <div class="lu-pin__meta">
          <h3 class="lu-pin__name">${esc(name)}</h3>
          <p class="lu-card__small lu-meta-line"><span>${esc(t.plural('count.songs_other', playlist.count))}</span><span>${esc(formatHoursMinutes(playlist.minutes, area.language))}</span></p>
        </div>
        <button type="button" class="lu-iconbtn lu-iconbtn--soft lu-iconbtn--sm lu-pin__play" data-play="playlist:${esc(playlist.id)}" data-focus-key="pin-play-${i}" aria-label="${esc(t('home.playPlaylist', { name }))}">${icon('play')}</button>
      </li>`;
    })
    .join('');
}

const SHELF_BODY: Record<HomeSectionId, (ctx: Ctx) => string> = {
  continue: (ctx) =>
    ctx.data.continueItems
      .map((item, i) => continueCardHtml(item, i, ctx))
      .join(''),
  made: (ctx) => madeCardHtml(ctx),
  trending: (ctx) => trendingHtml(ctx),
  recent: (ctx) => recentHtml(ctx),
  pinned: (ctx) => pinnedHtml(ctx),
};

function shelfHtml(id: HomeSectionId, ctx: Ctx): string {
  const { t } = ctx;
  const name = t(SECTION_KEYS[id]);
  const body = SHELF_BODY[id](ctx);
  const isList = id === 'trending';
  const railClass = isList ? 'lu-shelf__rail lu-shelf__rail--list' : id === 'pinned' ? 'lu-shelf__rail lu-shelf__rail--pins' : 'lu-shelf__rail';
  const inner = body || `<li class="lu-shelf__empty">${esc(t('home.empty'))}</li>`;
  return `<section class="lu-shelf" data-section="${id}" aria-labelledby="lu-shelf-${id}-title">
    <header class="lu-shelf__head">
      <button type="button" class="lu-handle" data-handle="${id}" data-focus-key="handle-${id}" aria-label="${esc(t('home.reorderHandle', { section: name }))}" aria-describedby="lu-reorder-hint">${icon('grip')}</button>
      <h2 class="lu-shelf__title" id="lu-shelf-${id}-title">${esc(name)}</h2>
      <button type="button" class="lu-textbtn lu-shelf__more" data-seeall="${id}" data-focus-key="see-${id}" aria-label="${esc(t('home.seeAllLabel', { section: name }))}"><span>${esc(t('home.seeAll'))}</span>${icon('chevronRight')}</button>
    </header>
    <ul class="${railClass}" aria-label="${esc(name)}">${inner}</ul>
  </section>`;
}

interface DragState {
  id: HomeSectionId;
  pointerId: number;
  handle: HTMLElement;
  section: HTMLElement;
  startY: number;
  originTop: number;
  dy: number;
  lastClientY: number;
  moved: boolean;
  originalOrder: HomeSectionId[];
  raf: number;
}

export interface HomeView {
  readonly order: HomeSectionId[];
  /** Moves a shelf programmatically and saves the new order. */
  moveSection(id: HomeSectionId, toIndex: number): void;
  resetOrder(): void;
  destroy(): void;
}

export function mountHomeScreen(
  el: HTMLElement,
  area: DesignArea,
  data: DemoData = DEMO_DATA,
): HomeView {
  el.classList.add('lu-app', 'lu-home');
  const win = el.ownerDocument?.defaultView ?? null;
  let order: HomeSectionId[] = loadHomeOrder(area.storage);
  let drag: DragState | null = null;

  const ctx = (): Ctx => ({ area, data, t: area.t });

  function updateResetButton(): void {
    const btn = qs<HTMLButtonElement>(el, '[data-reset-order]');
    if (btn) btn.hidden = isDefaultHomeOrder(order);
  }

  function render(): void {
    const key = activeFocusKey(el);
    const t = area.t;
    const now = area.now();
    const greeting = t('home.greeting.line', {
      greeting: t(greetingKeyForHour(now.getHours())),
      name: data.profile.name,
    });
    const c = ctx();
    el.innerHTML = `
      <header class="lu-greeting">
        <div class="lu-greeting__main">
          <h1 class="lu-greeting__title">${esc(greeting)}</h1>
          <p class="lu-greeting__sub">
            <span>${esc(t('home.subtitle', { minutes: formatNumber(data.listening.totalMinutes, area.language) }))}</span>
            <span>${esc(t.plural('home.mixesReady_other', data.mixes.length))}</span>
          </p>
        </div>
        <p class="lu-greeting__date">${esc(formatWeekdayDate(now, area.language))}</p>
      </header>
      <div class="lu-reorder">
        <p class="lu-reorder__hint" id="lu-reorder-hint">${icon('grip')}<span>${esc(t('home.reorderHint'))}</span></p>
        <button type="button" class="lu-textbtn lu-reorder__reset" data-reset-order data-focus-key="reset-order" ${isDefaultHomeOrder(order) ? 'hidden' : ''}>${icon('reset')}<span>${esc(t('home.resetOrder'))}</span></button>
      </div>
      <div class="lu-shelves">${order.map((id) => shelfHtml(id, c)).join('')}</div>`;
    restoreFocus(el, key);
  }

  function liveSections(): HTMLElement[] {
    return qsa<HTMLElement>(el, '.lu-shelf');
  }

  function shelfId(node: Element | null): HomeSectionId | null {
    const id = (node as HTMLElement | null)?.dataset.section;
    return id && (HOME_SECTIONS as readonly string[]).includes(id) ? (id as HomeSectionId) : null;
  }

  function announceMove(id: HomeSectionId): void {
    const position = order.indexOf(id) + 1;
    area.announce(
      area.t('home.moved', {
        section: area.t(SECTION_KEYS[id]),
        position,
        total: order.length,
      }),
    );
  }

  function persistOrder(announce: boolean, id?: HomeSectionId): void {
    saveHomeOrder(area.storage, order);
    emitLumenEvent(el, LUMEN_EVENTS.order, { order: [...order] });
    updateResetButton();
    if (announce && id) announceMove(id);
    area.pulse('snap');
  }

  // -------------------------------------------------------------------------
  // Pointer drag: 1:1 tracking, live slot swap with FLIP, auto-scroll, Esc cancels
  // -------------------------------------------------------------------------

  function updateDrag(clientY: number): void {
    const d = drag;
    if (!d) return;
    const s = d.section;
    const parent = s.parentElement;
    if (!parent) return;
    const rect = s.getBoundingClientRect();
    const layoutTop = rect.top - d.dy;
    const targetTop = d.originTop + (clientY - d.startY);
    d.dy = targetTop - layoutTop;
    s.style.transform = `translate3d(0, ${d.dy.toFixed(2)}px, 0)`;

    const parentTop = parent.getBoundingClientRect().top;
    let guard = 0;
    while (guard < 6) {
      guard += 1;
      const center = targetTop + s.offsetHeight / 2;
      const next = s.nextElementSibling as HTMLElement | null;
      if (next && shelfId(next) && center > parentTop + next.offsetTop + next.offsetHeight / 2) {
        swapWith(next, 1);
        continue;
      }
      const prev = s.previousElementSibling as HTMLElement | null;
      if (prev && shelfId(prev) && center < parentTop + prev.offsetTop + prev.offsetHeight / 2) {
        swapWith(prev, -1);
        continue;
      }
      break;
    }
  }

  function swapWith(other: HTMLElement, dir: 1 | -1): void {
    const d = drag;
    if (!d) return;
    const s = d.section;
    const parent = s.parentElement;
    if (!parent) return;
    const before = new Map<HTMLElement, number>();
    liveSections().forEach((node) => {
      if (node !== s) before.set(node, node.getBoundingClientRect().top);
    });
    if (dir > 0) parent.insertBefore(other, s);
    else parent.insertBefore(s, other);
    order = normalizeHomeOrder(liveSections().map((node) => node.dataset.section));
    if (area.motionOn() && typeof s.animate === 'function') {
      before.forEach((oldTop, node) => {
        const delta = oldTop - node.getBoundingClientRect().top;
        if (Math.abs(delta) > 0.5) {
          node.animate(
            [{ transform: `translateY(${delta.toFixed(1)}px)` }, { transform: 'translateY(0px)' }],
            { duration: 200, easing: 'cubic-bezier(0.2, 0.75, 0.2, 1)' },
          );
        }
      });
    }
    // Keep the dragged shelf glued to the pointer after its slot changed.
    const rect = s.getBoundingClientRect();
    const newLayoutTop = rect.top - d.dy;
    const targetTop = d.originTop + (d.lastClientY - d.startY);
    d.dy = targetTop - newLayoutTop;
    s.style.transform = `translate3d(0, ${d.dy.toFixed(2)}px, 0)`;
  }

  function autoScrollTick(): void {
    const d = drag;
    if (!d) return;
    if (win) {
      const y = d.lastClientY;
      const h = win.innerHeight || 800;
      const edge = 76;
      let delta = 0;
      if (y < edge) delta = -Math.min(22, Math.ceil((edge - y) / 4) + 3);
      else if (y > h - edge) delta = Math.min(22, Math.ceil((y - (h - edge)) / 4) + 3);
      if (delta !== 0) {
        const before = win.scrollY;
        win.scrollBy(0, delta);
        if (win.scrollY !== before) updateDrag(y);
      }
      d.raf = typeof win.requestAnimationFrame === 'function' ? win.requestAnimationFrame(autoScrollTick) : 0;
    }
  }

  const onDragKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && drag) {
      event.preventDefault();
      finishDrag(false);
    }
  };

  const onDragMove = (event: PointerEvent): void => {
    const d = drag;
    if (!d || event.pointerId !== d.pointerId) return;
    event.preventDefault();
    d.lastClientY = event.clientY;
    if (Math.abs(event.clientY - d.startY) > 3) d.moved = true;
    updateDrag(event.clientY);
  };

  const onDragEnd = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    finishDrag(true);
  };

  const onDragCancel = (event: PointerEvent): void => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    finishDrag(false);
  };

  function finishDrag(commit: boolean): void {
    const d = drag;
    if (!d) return;
    drag = null;
    if (d.raf && win?.cancelAnimationFrame) win.cancelAnimationFrame(d.raf);
    // Listeners live on the window and capture on the stable home root: a slot
    // swap moves the handle in the DOM, which would drop the handle's capture.
    win?.removeEventListener('pointermove', onDragMove);
    win?.removeEventListener('pointerup', onDragEnd);
    win?.removeEventListener('pointercancel', onDragCancel);
    win?.removeEventListener('keydown', onDragKey, true);
    try {
      el.releasePointerCapture?.(d.pointerId);
    } catch {
      /* pointer capture may already be gone */
    }
    el.classList.remove('lu-home--dragging');
    const s = d.section;
    s.classList.remove('lu-shelf--dragging');
    let from = d.dy;
    if (!commit) {
      from = 0;
      order = normalizeHomeOrder(d.originalOrder);
      const parent = s.parentElement;
      if (parent) {
        order.forEach((id) => {
          const node = qs<HTMLElement>(parent, `[data-section="${id}"]`);
          if (node) parent.appendChild(node);
        });
      }
    }
    s.style.transform = '';
    if (commit && area.motionOn() && Math.abs(from) > 0.5 && typeof s.animate === 'function') {
      s.animate(
        [{ transform: `translateY(${from.toFixed(1)}px)` }, { transform: 'translateY(0px)' }],
        { duration: 260, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    }
    if (commit) {
      if (d.moved) {
        persistOrder(true, d.id);
      } else {
        updateResetButton();
      }
    } else {
      updateResetButton();
    }
    const handle = qs<HTMLElement>(el, `[data-handle="${d.id}"]`);
    handle?.focus({ preventScroll: true });
  }

  const onPointerDown = (event: PointerEvent): void => {
    if (drag) return;
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const handle = target.closest<HTMLElement>('[data-handle]');
    if (!handle || !el.contains(handle)) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const id = shelfId(handle.closest('.lu-shelf'));
    const section = handle.closest<HTMLElement>('.lu-shelf');
    if (!id || !section) return;
    event.preventDefault();
    const rect = section.getBoundingClientRect();
    drag = {
      id,
      pointerId: event.pointerId,
      handle,
      section,
      startY: event.clientY,
      originTop: rect.top,
      dy: 0,
      lastClientY: event.clientY,
      moved: false,
      originalOrder: [...order],
      raf: 0,
    };
    try {
      el.setPointerCapture(event.pointerId);
    } catch {
      /* capture is best-effort */
    }
    win?.addEventListener('pointermove', onDragMove);
    win?.addEventListener('pointerup', onDragEnd);
    win?.addEventListener('pointercancel', onDragCancel);
    win?.addEventListener('keydown', onDragKey, true);
    el.classList.add('lu-home--dragging');
    section.classList.add('lu-shelf--dragging');
    section.style.transform = 'translate3d(0, 0px, 0)';
    if (win && typeof win.requestAnimationFrame === 'function') {
      drag.raf = win.requestAnimationFrame(autoScrollTick);
    }
  };

  // -------------------------------------------------------------------------
  // Keyboard reorder, reset and play events
  // -------------------------------------------------------------------------

  const onKeyDown = (event: KeyboardEvent): void => {
    if (drag) return;
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const handle = target.closest<HTMLElement>('[data-handle]');
    if (!handle || !el.contains(handle)) return;
    const id = shelfId(handle.closest('.lu-shelf'));
    if (!id) return;
    if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const result = reorderWithKey(order, id, event.key);
    if (!result.moved) return;
    order = result.order;
    render();
    const nextHandle = qs<HTMLElement>(el, `[data-handle="${id}"]`);
    try {
      nextHandle?.focus({ preventScroll: true });
    } catch {
      nextHandle?.focus();
    }
    persistOrder(true, id);
  };

  function resetOrder(): void {
    order = defaultHomeOrder();
    render();
    saveHomeOrder(area.storage, order);
    emitLumenEvent(el, LUMEN_EVENTS.order, { order: [...order] });
    updateResetButton();
    area.announce(area.t('home.orderReset'));
    area.pulse('tap');
    const reset = qs<HTMLElement>(el, '[data-reset-order]');
    const active = el.ownerDocument?.activeElement;
    if (reset && active === reset) {
      try {
        qs<HTMLElement>(el, '[data-handle]')?.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }

  function resolvePlay(kind: LumenPlayDetail['kind'], id: string): Pick<LumenPlayDetail, 'title' | 'trackId'> {
    const t = area.t;
    if (kind === 'track') {
      const track = data.tracks[id];
      return track ? { title: track.title, trackId: track.id } : {};
    }
    if (kind === 'album') {
      const album = data.albums.find((a) => a.id === id);
      return album ? { title: album.title, trackId: album.trackId } : {};
    }
    if (kind === 'mix') {
      const mix = data.mixes.find((m) => m.id === id);
      return { title: mix ? mix.name ?? t(mix.nameKey) : id, trackId: MIX_FIRST_TRACK[id] };
    }
    if (kind === 'playlist') {
      const playlist = data.playlists.find((p) => p.id === id);
      return { title: playlist ? playlist.name ?? t(playlist.nameKey) : id, trackId: PLAYLIST_FIRST_TRACK[id] };
    }
    const item = data.continueItems.find((c) => c.id === id);
    if (item) {
      return { title: continueTitle(item, t), trackId: item.trackId ?? (item.id === 'cont-morning-mix' ? 'paper-lanterns' : undefined) };
    }
    return {};
  }

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    if (target.closest('[data-reset-order]')) {
      resetOrder();
      return;
    }
    const seeAll = target.closest<HTMLElement>('[data-seeall]');
    if (seeAll && el.contains(seeAll)) {
      emitLumenEvent(el, LUMEN_EVENTS.navigate, {
        section: seeAll.dataset.seeall ?? '',
        target: 'all',
      });
      return;
    }
    const play = target.closest<HTMLElement>('[data-play]');
    if (play && el.contains(play)) {
      const raw = play.dataset.play ?? '';
      const sep = raw.indexOf(':');
      const kind = (sep === -1 ? 'track' : raw.slice(0, sep)) as LumenPlayDetail['kind'];
      const id = sep === -1 ? raw : raw.slice(sep + 1);
      const detail: LumenPlayDetail = { kind, id, source: 'home', ...resolvePlay(kind, id) };
      area.pulse('tap');
      emitLumenEvent(el, LUMEN_EVENTS.play, detail);
    }
  };

  render();
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('keydown', onKeyDown);
  el.addEventListener('click', onClick);

  const unsubscribe = area.subscribe((change) => {
    if (change.reason.split(',').includes('language')) render();
  });

  const view: HomeView = {
    get order() {
      return [...order];
    },
    moveSection(id: HomeSectionId, toIndex: number): void {
      const from = order.indexOf(id);
      if (from === -1) return;
      const next = [...order];
      const [item] = next.splice(from, 1);
      next.splice(Math.max(0, Math.min(next.length, toIndex)), 0, item);
      order = normalizeHomeOrder(next);
      render();
      persistOrder(true, id);
    },
    resetOrder,
    destroy(): void {
      if (drag) finishDrag(false);
      unsubscribe();
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('click', onClick);
    },
  };
  return view;
}
