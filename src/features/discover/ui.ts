/**
 * Framework-free DOM UI for the discover feature.
 * mountDiscover(root, options) renders the whole area and returns a small handle.
 * The UI only uses textContent / DOM APIs for archive data (no innerHTML for data).
 */
import { DiscoverService } from './service.ts';
import type {
  DiscoverServiceOptions,
  EnsureIndexResult,
  FeedQuery,
  LyricsOutcome,
  MixResult,
  PromptPlaylistResult,
  RadioResult,
  SearchOutcome,
  SimilarResult,
  TrackFailureReason,
  TrackResolution,
} from './service.ts';
import type { FetchLike } from './archive.ts';
import type { IndexStorage } from './catalog.ts';
import { formatCount, formatDuration, debounce, mapLimit } from './text.ts';
import type { Debounced } from './text.ts';
import { COLLECTIONS, COUNTRIES, GENRES, MIXES, MOODS, findCollection, findCountry, findGenre, findMood } from './rules.ts';
import type { MixId } from './rules.ts';
import { genreLabel } from './similar.ts';
import { createSwipeState, currentCard, isSwipeDone, swipeProgress, swipeReducer } from './swipe.ts';
import type { SwipeAction, SwipeState } from './swipe.ts';
import { createVoiceSearch, voiceLangFor } from './search.ts';
import type { VoiceErrorCode, VoiceSearchAdapter } from './search.ts';
import { ensureDiscoverStyles } from './styles.ts';
import { t } from './i18n.ts';
import type { StringKey } from './i18n.ts';
import type {
  ArchiveErrorKind,
  ArtistHit,
  CatalogItem,
  FeedResult,
  Language,
  LicenseInfo,
  LyricHit,
  RadioEntry,
  SimilarMatch,
  SimilarReason,
  SongHit,
  Track,
} from './types.ts';

export type DiscoverView = 'home' | 'search' | 'browse' | 'mixes' | 'radio' | 'prompt';
type BrowseKind = 'root' | 'genre' | 'mood' | 'collection' | 'country';
type SearchMode = 'catalog' | 'lyrics';

const VIEWS: DiscoverView[] = ['home', 'search', 'browse', 'mixes', 'radio', 'prompt'];
const NAV_KEYS: Record<DiscoverView, StringKey> = {
  home: 'nav.home',
  search: 'nav.search',
  browse: 'nav.browse',
  mixes: 'nav.mixes',
  radio: 'nav.radio',
  prompt: 'nav.prompt',
};
/** Preview length for swipe cards, in seconds. */
export const PREVIEW_SECONDS = 30;
const SEARCH_DEBOUNCE_MS = 300;
const SWIPE_THRESHOLD_PX = 80;

export interface MountDiscoverOptions {
  service?: DiscoverService;
  /** Options used when the UI creates its own DiscoverService. */
  serviceOptions?: DiscoverServiceOptions;
  fetch?: FetchLike;
  storage?: IndexStorage | null;
  lang?: Language;
  initialView?: DiscoverView;
  voice?: VoiceSearchAdapter;
}

export interface DiscoverHandle {
  readonly element: HTMLElement;
  readonly service: DiscoverService;
  setLanguage(lang: Language): void;
  setView(view: DiscoverView): void;
  destroy(): void;
}

/* ------------------------------------------------------------------ */
/* DOM helpers                                                         */
/* ------------------------------------------------------------------ */

type Child = Node | string | number | false | null | undefined | Child[];

function appendChildren(parent: Element, children: Child[]): void {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) {
      appendChildren(parent, child);
    } else if (child instanceof Node) {
      parent.append(child);
    } else {
      parent.append(document.createTextNode(String(child)));
    }
  }
}

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props?: Record<string, unknown> | null,
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') {
        el.className = String(value);
      } else if (key === 'dataset') {
        Object.assign(el.dataset, value as Record<string, string>);
      } else if (key === 'text') {
        el.textContent = String(value);
      } else if (key === 'value' && 'value' in el) {
        (el as unknown as { value: string }).value = String(value);
      } else if (value === true) {
        el.setAttribute(key, '');
      } else {
        el.setAttribute(key, String(value));
      }
    }
  }
  appendChildren(el, children);
  return el;
}

/* ------------------------------------------------------------------ */
/* UI state                                                            */
/* ------------------------------------------------------------------ */

interface RadioPreviewState {
  identifier: string | null;
  status: 'idle' | 'loading' | 'ready' | 'empty' | 'error';
  track: Track | null;
  reason?: TrackFailureReason;
}

interface UiState {
  lang: Language;
  view: DiscoverView;
  indexProgress: { done: number; total: number } | null;
  indexPartialFailures: number;
  home: {
    trending: FeedResult<CatalogItem> | null;
    releases: FeedResult<CatalogItem> | null;
    recent: FeedResult<CatalogItem> | null;
  };
  search: {
    query: string;
    mode: SearchMode;
    outcome: SearchOutcome | null;
    lyrics: LyricsOutcome | null;
    busy: boolean;
    failed: boolean;
    voice: { listening: boolean; messageKey: StringKey | null };
  };
  browse: { kind: BrowseKind; id: string | null; feed: FeedResult<CatalogItem> | null; busy: boolean };
  mixes: Partial<Record<MixId, MixResult>>;
  mixing: MixId | null;
  radio: {
    seed: CatalogItem | null;
    seeds: FeedResult<CatalogItem> | null;
    seedsLoaded: boolean;
    result: RadioResult | null;
    busy: boolean;
    playingQueue: boolean;
    focusSwipe: boolean;
    swipe: SwipeState<CatalogItem>;
    preview: RadioPreviewState;
  };
  prompt: { text: string; result: PromptPlaylistResult | null; busy: boolean; failed: boolean };
  player: {
    current: Track | null;
    queue: Track[];
    queueIndex: number;
    playing: boolean;
    loading: boolean;
    previewOnly: boolean;
    position: number;
    duration: number;
    errorKey: StringKey | null;
  };
}

function failedFeed(service: DiscoverService, error: ArchiveErrorKind | 'unknown' = 'unknown'): FeedResult<CatalogItem> {
  return {
    status: 'error',
    items: [],
    total: 0,
    totalKnown: false,
    indexed: service.indexed,
    indexTotal: service.indexTotal,
    source: 'none',
    fetchedAt: Date.now(),
    stale: false,
    filteredOut: 0,
    error,
    query: '',
  };
}

function settledFeed(service: DiscoverService, settled: PromiseSettledResult<FeedResult<CatalogItem>>): FeedResult<CatalogItem> {
  if (settled.status === 'fulfilled') return settled.value;
  return failedFeed(service);
}

/* ------------------------------------------------------------------ */
/* mountDiscover                                                       */
/* ------------------------------------------------------------------ */

export function mountDiscover(root: HTMLElement, options: MountDiscoverOptions = {}): DiscoverHandle {
  ensureDiscoverStyles(document);

  const service =
    options.service ??
    new DiscoverService({
      ...(options.serviceOptions ?? {}),
      fetch: options.fetch ?? options.serviceOptions?.fetch,
      storage: options.storage === undefined ? options.serviceOptions?.storage : options.storage,
      rows: options.serviceOptions?.rows ?? 24,
    });
  const voice: VoiceSearchAdapter = options.voice ?? createVoiceSearch();

  const state: UiState = {
    lang: options.lang ?? 'en',
    view: options.initialView ?? 'home',
    indexProgress: null,
    indexPartialFailures: 0,
    home: { trending: null, releases: null, recent: null },
    search: { query: '', mode: 'catalog', outcome: null, lyrics: null, busy: false, failed: false, voice: { listening: false, messageKey: null } },
    browse: { kind: 'root', id: null, feed: null, busy: false },
    mixes: {},
    mixing: null,
    radio: {
      seed: null,
      seeds: null,
      seedsLoaded: false,
      result: null,
      busy: false,
      playingQueue: false,
      focusSwipe: false,
      swipe: createSwipeState<CatalogItem>([]),
      preview: { identifier: null, status: 'idle', track: null },
    },
    prompt: { text: '', result: null, busy: false, failed: false },
    player: { current: null, queue: [], queueIndex: 0, playing: false, loading: false, previewOnly: false, position: 0, duration: 0, errorKey: null },
  };

  const itemRegistry = new Map<string, CatalogItem>();
  const trackRegistry = new Map<string, Track>();
  const tr = (key: StringKey, vars?: Record<string, string | number>): string => t(state.lang, key, vars);

  /* ----------------------------- shell ----------------------------- */

  const rootEl = h('div', { class: 'ld-root', lang: state.lang });
  const brandNameEl = h('p', { class: 'ld-brand-name' }, tr('app.brand'));
  const brandAreaEl = h('p', { class: 'ld-brand-area' }, tr('app.area'));
  const langGroupEl = h('div', { class: 'ld-lang', role: 'group' });
  const langButtons = new Map<Language, HTMLButtonElement>();
  for (const lang of ['en', 'de'] as const) {
    const btn = h('button', { class: 'ld-chip', type: 'button', 'data-action': 'lang', 'data-lang': lang, 'data-focus': `lang:${lang}` }, tr(lang === 'en' ? 'lang.en' : 'lang.de'));
    langButtons.set(lang, btn);
    langGroupEl.append(btn);
  }
  const navEl = h('nav', { class: 'ld-nav' });
  const navButtons = new Map<DiscoverView, HTMLButtonElement>();
  for (const view of VIEWS) {
    const btn = h('button', { class: 'ld-tab', type: 'button', 'data-action': 'view', 'data-view': view, 'data-focus': `nav:${view}` });
    navButtons.set(view, btn);
    navEl.append(btn);
  }
  const indexBarEl = h('div', { class: 'ld-indexbar' });
  const mainEl = h('main', { class: 'ld-main' });
  const playerEl = h('section', { class: 'ld-player', 'aria-label': tr('player.region') });
  const liveEl = h('div', { class: 'ld-live ld-sr', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const audio = document.createElement('audio');
  audio.preload = 'none';
  audio.className = 'ld-audio';
  audio.setAttribute('aria-hidden', 'true');

  const topEl = h('div', { class: 'ld-top' }, h('header', { class: 'ld-header' }, h('div', { class: 'ld-brand' }, brandNameEl, brandAreaEl), langGroupEl), navEl, indexBarEl);
  rootEl.append(topEl, mainEl, playerEl, liveEl, audio);
  root.replaceChildren(rootEl);

  function announce(text: string): void {
    liveEl.textContent = '';
    liveEl.textContent = text;
  }
  function announceKey(key: StringKey, vars?: Record<string, string | number>): void {
    announce(tr(key, vars));
  }

  /* --------------------------- formatting --------------------------- */

  function locale(): string {
    return state.lang === 'de' ? 'de-DE' : 'en-US';
  }
  function formatTime(ms: number): string {
    try {
      return new Date(ms).toLocaleString(locale(), { dateStyle: 'medium', timeStyle: 'short' });
    } catch {
      return new Date(ms).toISOString();
    }
  }
  function artistName(entity: { creator?: string; artist?: string }): string {
    const name = entity.creator ?? entity.artist ?? '';
    return name.trim() !== '' ? name : tr('common.unknownArtist');
  }
  function licenceLink(license: LicenseInfo): HTMLAnchorElement {
    return h(
      'a',
      {
        class: 'ld-licence',
        href: license.url,
        target: '_blank',
        rel: 'license noopener noreferrer',
        'aria-label': tr('common.licenceLinkLabel', { name: license.name }),
      },
      license.name,
    );
  }
  function errorText(feed: { error?: string; httpStatus?: number }): string {
    switch (feed.error) {
      case 'network':
      case 'aborted':
        return tr('state.errorNetwork');
      case 'http':
        return tr('state.errorHttp', { status: feed.httpStatus ?? '?' });
      case 'parse':
        return tr('state.errorParse');
      default:
        return tr('state.errorGeneric');
    }
  }
  function countLine(feed: FeedResult<CatalogItem>): string {
    const shown = feed.items.length;
    if (feed.totalKnown) {
      return shown >= feed.total
        ? tr('count.allShown', { total: formatCount(feed.total, state.lang) })
        : tr('count.showing', { shown, total: formatCount(feed.total, state.lang) });
    }
    return tr('count.localKnown', { shown });
  }
  function sourceLine(feed: FeedResult<CatalogItem>): string {
    if (feed.source === 'local-index') return tr('common.sourceLocalIndex');
    if (feed.source === 'cache') {
      return feed.stale
        ? tr('common.sourceStaleCache', { time: formatTime(feed.fetchedAt) })
        : tr('common.sourceCache', { time: formatTime(feed.fetchedAt) });
    }
    return '';
  }
  function retryButton(action: string, section?: string, mix?: string): HTMLButtonElement {
    return h(
      'button',
      {
        class: 'ld-btn',
        type: 'button',
        'data-action': action,
        'data-section': section,
        'data-mix': mix,
        'data-focus': `retry:${action}:${section ?? ''}:${mix ?? ''}`,
      },
      tr('common.retry'),
    );
  }
  function failureKey(reason: TrackFailureReason | undefined, status: TrackResolution['status']): StringKey {
    switch (reason) {
      case 'no-mp3':
        return 'track.noMp3';
      case 'license':
        return 'track.licence';
      case 'not-found':
        return 'track.notFound';
      case 'invalid':
        return 'track.invalid';
      default:
        return status === 'error' ? 'track.error' : 'track.notFound';
    }
  }
  function voiceErrorKey(code: VoiceErrorCode): StringKey {
    if (code === 'not-allowed' || code === 'service-not-allowed') return 'search.voiceError.notAllowed';
    if (code === 'no-speech') return 'search.voiceError.noSpeech';
    if (code === 'network') return 'search.voiceError.network';
    return 'search.voiceError.generic';
  }

  /* ------------------------- shared widgets ------------------------- */

  function playButton(item: CatalogItem): HTMLButtonElement {
    const artist = artistName(item);
    return h(
      'button',
      {
        class: 'ld-btn ld-btn--primary',
        type: 'button',
        'data-action': 'play-item',
        'data-id': item.identifier,
        'data-focus': `play:${item.identifier}`,
        'aria-label': tr('item.playLabel', { title: item.title, artist }),
      },
      tr('common.play'),
    );
  }
  function radioButton(item: CatalogItem): HTMLButtonElement {
    return h(
      'button',
      {
        class: 'ld-btn',
        type: 'button',
        'data-action': 'radio-item',
        'data-id': item.identifier,
        'data-focus': `radio:${item.identifier}`,
        'aria-label': tr('item.radioLabel', { title: item.title }),
      },
      tr('item.radio'),
    );
  }
  function swipeButton(item: CatalogItem): HTMLButtonElement {
    return h(
      'button',
      {
        class: 'ld-btn ld-btn--ghost',
        type: 'button',
        'data-action': 'swipe-item',
        'data-id': item.identifier,
        'data-focus': `swipe:${item.identifier}`,
        'aria-label': tr('item.swipeLabel', { title: item.title }),
      },
      tr('item.swipe'),
    );
  }

  function itemCard(item: CatalogItem, opts: { showWeek?: boolean } = {}): HTMLElement {
    itemRegistry.set(item.identifier, item);
    const tags = item.subjects.slice(0, 3).join(', ');
    return h(
      'article',
      { class: 'ld-card' },
      h('h4', null, item.title),
      h('p', { class: 'ld-card-artist' }, artistName(item)),
      h(
        'p',
        { class: 'ld-meta' },
        licenceLink(item.license),
        h('span', null, tr('common.downloads', { count: formatCount(item.downloads, state.lang) })),
        opts.showWeek && item.weekDownloads !== null
          ? h('span', null, tr('common.weekDownloads', { count: formatCount(item.weekDownloads, state.lang) }))
          : null,
      ),
      tags !== '' ? h('p', { class: 'ld-tags' }, tags) : null,
      h('div', { class: 'ld-actions' }, playButton(item), radioButton(item), swipeButton(item)),
    );
  }

  function matchLabels(fields: string[]): string {
    const labels: string[] = [];
    for (const field of fields) {
      const key = `search.match.${field}` as StringKey;
      const label = tr(key);
      if (label !== key && !labels.includes(label)) labels.push(label);
    }
    return labels.join(', ');
  }

  function songCard(hit: SongHit): HTMLElement {
    const item = hit.item;
    itemRegistry.set(item.identifier, item);
    const track = hit.track;
    if (track) trackRegistry.set(track.id, track);
    const title = track ? track.title : item.title;
    const artist = track ? artistName({ artist: track.artist }) : artistName(item);
    const extra = [matchLabels(hit.matchedIn)];
    if (track && track.durationSec) extra.push(tr('item.durationLabel', { duration: formatDuration(track.durationSec) }));
    const extraText = extra.filter((s) => s !== '').join(' | ');
    return h(
      'article',
      { class: 'ld-card' },
      h('h4', null, title),
      h('p', { class: 'ld-card-artist' }, artist),
      h(
        'p',
        { class: 'ld-meta' },
        licenceLink(item.license),
        h('span', null, tr('common.downloads', { count: formatCount(item.downloads, state.lang) })),
        extraText !== '' ? h('span', null, extraText) : null,
      ),
      h(
        'div',
        { class: 'ld-actions' },
        track
          ? h(
              'button',
              {
                class: 'ld-btn ld-btn--primary',
                type: 'button',
                'data-action': 'play-track',
                'data-track-id': track.id,
                'data-focus': `playtrack:${track.id}`,
                'aria-label': tr('item.playLabel', { title: track.title, artist }),
              },
              tr('common.play'),
            )
          : playButton(item),
        radioButton(item),
        swipeButton(item),
      ),
    );
  }

  function lyricCard(hit: LyricHit): HTMLElement {
    const item = hit.item;
    itemRegistry.set(item.identifier, item);
    return h(
      'article',
      { class: 'ld-card' },
      h('h4', null, item.title),
      h('p', { class: 'ld-card-artist' }, artistName(item)),
      h(
        'p',
        { class: 'ld-meta' },
        licenceLink(item.license),
        h('span', null, tr('common.downloads', { count: formatCount(item.downloads, state.lang) })),
        h('span', null, tr('search.lyricMatchLabel', { terms: hit.matchedTerms.join(', ') })),
      ),
      h('p', { class: 'ld-snippet' }, hit.snippet),
      h('div', { class: 'ld-actions' }, playButton(item), radioButton(item), swipeButton(item)),
    );
  }

  function artistCard(hit: ArtistHit): HTMLElement {
    const item = hit.topItem;
    itemRegistry.set(item.identifier, item);
    return h(
      'article',
      { class: 'ld-card' },
      h('h4', null, hit.name),
      h('p', { class: 'ld-card-artist' }, tr('search.artistCount', { count: formatCount(hit.itemCount, state.lang) })),
      h('p', { class: 'ld-meta' }, licenceLink(item.license), h('span', null, item.title)),
      h('div', { class: 'ld-actions' }, radioButton(item), swipeButton(item)),
    );
  }

  function renderFeedBlock(feed: FeedResult<CatalogItem> | null, opts: { retryAction: string; section?: string; emptyKey?: StringKey; showWeek?: boolean }): HTMLElement {
    const wrap = h('div', { class: 'ld-feed' });
    if (!feed) {
      wrap.append(h('p', { class: 'ld-loading' }, tr('common.loading')));
      return wrap;
    }
    if (feed.status === 'error') {
      wrap.append(h('div', { class: 'ld-state' }, h('p', null, errorText(feed)), retryButton(opts.retryAction, opts.section)));
      return wrap;
    }
    if (feed.status === 'empty') {
      const message = feed.filteredOut > 0 ? tr('state.emptyAfterFilter', { returned: feed.filteredOut }) : tr(opts.emptyKey ?? 'state.emptyFeed');
      wrap.append(h('div', { class: 'ld-state' }, h('p', null, message), retryButton(opts.retryAction, opts.section)));
      return wrap;
    }
    wrap.append(h('p', { class: 'ld-count' }, countLine(feed)));
    if (feed.source !== 'live') wrap.append(h('p', { class: 'ld-source' }, sourceLine(feed)));
    wrap.append(h('div', { class: 'ld-list ld-list--cols' }, feed.items.map((item) => itemCard(item, { showWeek: opts.showWeek }))));
    return wrap;
  }

  /* ------------------------------ chrome ----------------------------- */

  function renderChrome(): void {
    rootEl.lang = state.lang;
    brandNameEl.textContent = tr('app.brand');
    brandAreaEl.textContent = tr('app.area');
    langGroupEl.setAttribute('aria-label', tr('app.langLabel'));
    for (const [lang, btn] of langButtons) {
      btn.textContent = tr(lang === 'en' ? 'lang.en' : 'lang.de');
      btn.setAttribute('aria-pressed', String(state.lang === lang));
    }
    navEl.setAttribute('aria-label', tr('nav.label'));
    for (const [view, btn] of navButtons) {
      btn.textContent = tr(NAV_KEYS[view]);
      if (state.view === view) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    }
    playerEl.setAttribute('aria-label', tr('player.region'));
    renderIndexBar();
  }

  function renderIndexBar(): void {
    if (state.indexProgress) {
      indexBarEl.textContent = tr('index.building', { done: state.indexProgress.done, total: state.indexProgress.total > 0 ? state.indexProgress.total : '…' });
      return;
    }
    const indexed = service.indexed;
    const total = service.indexTotal;
    let text =
      total !== null
        ? tr('index.coverage', { indexed: formatCount(indexed, state.lang), total: formatCount(total, state.lang) })
        : tr('index.coverageUnknown', { indexed: formatCount(indexed, state.lang) });
    if (state.indexPartialFailures > 0) text += ` ${tr('index.partialFailure', { failed: state.indexPartialFailures })}`;
    indexBarEl.textContent = text;
  }

  /* ------------------------------- home ------------------------------ */

  function renderHomeView(): HTMLElement {
    const section = (key: string, titleKey: StringKey, rankKey: StringKey, feed: FeedResult<CatalogItem> | null, showWeek: boolean): HTMLElement =>
      h(
        'section',
        { class: 'ld-section', 'aria-labelledby': `ld-home-${key}` },
        h('h3', { id: `ld-home-${key}` }, tr(titleKey)),
        h('p', { class: 'ld-note' }, tr(rankKey)),
        renderFeedBlock(feed, { retryAction: 'home-retry', showWeek }),
      );
    return h(
      'section',
      { class: 'ld-view', 'aria-labelledby': 'ld-home-h' },
      h('h2', { id: 'ld-home-h', tabindex: '-1' }, tr('home.title')),
      h('p', { class: 'ld-lead' }, tr('home.intro')),
      section('trending', 'home.trending.title', 'common.rankWeek', state.home.trending, true),
      section('releases', 'home.releases.title', 'common.rankDate', state.home.releases, false),
      section('recent', 'home.recent.title', 'common.rankAdded', state.home.recent, false),
    );
  }

  async function loadHome(): Promise<void> {
    if (state.view === 'home') renderMain('restore');
    const [trending, releases, recent] = await Promise.allSettled([
      service.getTrending({ limit: 12 }),
      service.getNewReleases({ limit: 12 }),
      service.getRecentlyAdded({ limit: 12 }),
    ]);
    state.home.trending = settledFeed(service, trending);
    state.home.releases = settledFeed(service, releases);
    state.home.recent = settledFeed(service, recent);
    if (state.view === 'home') renderMain('restore');
    renderIndexBar();
  }

  /* ------------------------------ search ----------------------------- */

  let searchSeq = 0;
  const debouncedSearch: Debounced<[]> = debounce(() => {
    void runSearch();
  }, SEARCH_DEBOUNCE_MS);

  function searchInput(): HTMLInputElement | null {
    return mainEl.querySelector<HTMLInputElement>('#ld-search-input');
  }

  function renderSearchView(): HTMLElement {
    const s = state.search;
    const voiceBtn = voice.supported
      ? h('button', { class: 'ld-btn', type: 'button', id: 'ld-voice-btn', 'data-action': 'voice-toggle', 'data-focus': 'voice-toggle', 'aria-pressed': String(s.voice.listening) }, tr(s.voice.listening ? 'search.voiceStop' : 'search.voice'))
      : null;
    const modeButtons = (
      [
        ['catalog', 'search.mode.catalog'],
        ['lyrics', 'search.mode.lyrics'],
      ] as const
    ).map(([mode, key]) =>
      h(
        'button',
        { class: 'ld-chip', type: 'button', 'data-action': 'search-mode', 'data-mode': mode, 'data-focus': `search-mode:${mode}`, 'aria-pressed': String(s.mode === mode) },
        tr(key),
      ),
    );
    const input = h('input', {
      class: 'ld-input',
      id: 'ld-search-input',
      type: 'search',
      value: s.query,
      placeholder: tr('search.placeholder'),
      autocomplete: 'off',
      enterkeyhint: 'search',
      'aria-label': tr('search.inputLabel'),
    });
    input.addEventListener('input', () => {
      state.search.query = input.value;
      onSearchQueryChanged();
    });
    return h(
      'section',
      { class: 'ld-view', 'aria-labelledby': 'ld-search-h' },
      h('h2', { id: 'ld-search-h', tabindex: '-1' }, tr('search.title')),
      h(
        'form',
        { class: 'ld-form', id: 'ld-search-form', role: 'search', novalidate: true },
        h('label', { class: 'ld-field-label', for: 'ld-search-input' }, tr('search.inputLabel')),
        h('div', { class: 'ld-row' }, input, voiceBtn, h('button', { class: 'ld-btn ld-btn--primary', type: 'submit', 'data-focus': 'search-submit' }, tr('search.submit'))),
        h(
          'div',
          { class: 'ld-chips', role: 'group', 'aria-label': tr('search.mode.label') },
          modeButtons,
        ),
        h('p', { class: 'ld-note', id: 'ld-search-mode-note' }, s.mode === 'lyrics' ? tr('search.lyricsNote') : ''),
        voice.supported ? h('p', { class: 'ld-note', id: 'ld-voice-msg', role: 'status' }, voiceMessageText()) : null,
        voice.supported ? h('p', { class: 'ld-note' }, tr('search.voiceNote')) : null,
      ),
      h('div', { id: 'ld-search-results', class: 'ld-search-results' }),
    );
  }

  function voiceMessageText(): string {
    const v = state.search.voice;
    if (v.listening && !v.messageKey) return tr('search.listening');
    return v.messageKey ? tr(v.messageKey) : '';
  }

  function updateSearchVoiceUi(): void {
    if (state.view !== 'search') return;
    const v = state.search.voice;
    const btn = mainEl.querySelector<HTMLButtonElement>('#ld-voice-btn');
    if (btn) {
      btn.textContent = tr(v.listening ? 'search.voiceStop' : 'search.voice');
      btn.setAttribute('aria-pressed', String(v.listening));
    }
    const msg = mainEl.querySelector<HTMLElement>('#ld-voice-msg');
    if (msg) msg.textContent = voiceMessageText();
  }

  function onSearchQueryChanged(): void {
    const input = searchInput();
    const raw = input ? input.value : state.search.query;
    state.search.query = raw;
    searchSeq += 1;
    state.search.voice.messageKey = null;
    if (raw.trim().length < 2) {
      debouncedSearch.cancel();
      state.search.busy = false;
      state.search.failed = false;
      state.search.outcome = null;
      state.search.lyrics = null;
      renderSearchResults();
      return;
    }
    state.search.busy = true;
    state.search.failed = false;
    renderSearchResults();
    debouncedSearch();
  }

  async function runSearch(opts: { live?: boolean | 'fallback' } = {}): Promise<void> {
    const seq = ++searchSeq;
    const query = state.search.query.trim();
    const mode = state.search.mode;
    if (query.length < 2) {
      state.search.busy = false;
      state.search.failed = false;
      state.search.outcome = null;
      state.search.lyrics = null;
      renderSearchResults();
      return;
    }
    state.search.busy = true;
    state.search.failed = false;
    renderSearchResults();
    try {
      if (mode === 'lyrics') {
        const res = await service.searchLyrics(query, { live: opts.live ?? 'fallback' });
        if (seq !== searchSeq) return;
        state.search.lyrics = res;
        state.search.outcome = null;
      } else {
        const res = await service.search(query, { live: opts.live ?? 'fallback' });
        if (seq !== searchSeq) return;
        state.search.outcome = res;
        state.search.lyrics = null;
      }
    } catch {
      if (seq !== searchSeq) return;
      state.search.failed = true;
    }
    if (seq !== searchSeq) return;
    state.search.busy = false;
    if (state.view === 'search') renderSearchResults();
    renderIndexBar();
  }

  function setSearchMode(mode: SearchMode): void {
    if (state.search.mode === mode) return;
    state.search.mode = mode;
    debouncedSearch.cancel();
    searchSeq += 1;
    state.search.busy = false;
    state.search.failed = false;
    if (state.view === 'search') {
      mainEl.querySelectorAll<HTMLButtonElement>('[data-action="search-mode"]').forEach((btn) => {
        btn.setAttribute('aria-pressed', String(btn.dataset.mode === mode));
      });
      const note = mainEl.querySelector<HTMLElement>('#ld-search-mode-note');
      if (note) note.textContent = mode === 'lyrics' ? tr('search.lyricsNote') : '';
    }
    if (state.search.query.trim().length >= 2) void runSearch();
    else renderSearchResults();
  }

  function toggleVoice(): void {
    if (!voice.supported) {
      state.search.voice.messageKey = 'search.voiceUnsupported';
      updateSearchVoiceUi();
      announceKey('search.voiceUnsupported');
      return;
    }
    if (state.search.voice.listening) {
      voice.stop();
      return;
    }
    state.search.voice.messageKey = null;
    voice.start({
      lang: voiceLangFor(state.lang),
      onResult: (text, isFinal) => {
        state.search.query = text;
        const input = searchInput();
        if (input) input.value = text;
        if (isFinal) {
          debouncedSearch.cancel();
          searchSeq += 1;
          void runSearch();
        } else {
          searchSeq += 1;
          state.search.busy = true;
          renderSearchResults();
        }
      },
      onError: (code) => {
        state.search.voice.listening = false;
        state.search.voice.messageKey = voiceErrorKey(code);
        updateSearchVoiceUi();
        if (state.search.voice.messageKey) announce(tr(state.search.voice.messageKey));
      },
      onStateChange: (listening) => {
        state.search.voice.listening = listening;
        updateSearchVoiceUi();
      },
    });
  }

  function archiveButton(): HTMLButtonElement {
    return h('button', { class: 'ld-btn', type: 'button', 'data-action': 'search-archive', 'data-focus': 'search-archive' }, tr('search.archiveButton'));
  }

  function localHint(indexed: number, indexTotal: number | null): string {
    return indexTotal !== null && indexTotal > indexed
      ? tr('search.localEmptyHint', { indexed: formatCount(indexed, state.lang), total: formatCount(indexTotal, state.lang) })
      : tr('search.localEmptyHintUnknown', { indexed: formatCount(indexed, state.lang) });
  }

  function searchResultNodes(): Child[] {
    const q = state.search.query.trim();
    if (q === '') return [];
    if (q.length < 2) return [h('p', { class: 'ld-note' }, tr('search.tooShort'))];
    if (state.search.failed) {
      return [h('div', { class: 'ld-state' }, h('p', null, tr('state.errorGeneric')), retryButton('search-retry'))];
    }
    if (state.search.busy) {
      return [h('p', { class: 'ld-loading' }, tr('search.busy')), h('p', { class: 'ld-note', 'aria-hidden': 'true' }, tr('search.searchingArchive'))];
    }
    return state.search.mode === 'lyrics' ? lyricsResultNodes() : catalogResultNodes();
  }

  function catalogResultNodes(): Child[] {
    const outcome = state.search.outcome;
    if (!outcome) return [];
    const local = outcome.local;
    const localHits = local.counts.songs + local.counts.artists + local.counts.albums + local.counts.lyrics;
    const nodes: Child[] = [];
    nodes.push(h('p', { class: 'ld-count' }, tr('search.localSummary', { songs: local.counts.songs, artists: local.counts.artists, albums: local.counts.albums, lyrics: local.counts.lyrics })));
    nodes.push(h('p', { class: 'ld-note' }, localHint(outcome.indexed, outcome.indexTotal)));
    if (!outcome.archiveTried) {
      nodes.push(h('div', { class: 'ld-actions' }, archiveButton()));
    }
    if (localHits === 0) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('search.noLocal'))));
    }
    if (local.songs.length > 0) {
      nodes.push(h('h3', null, tr('search.section.songs')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, local.songs.map(songCard)));
    }
    if (local.artists.length > 0) {
      nodes.push(h('h3', null, tr('search.section.artists')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, local.artists.map(artistCard)));
    }
    if (local.albums.length > 0) {
      nodes.push(h('h3', null, tr('search.section.albums')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, local.albums.map((album) => itemCard(album.item))));
    }
    if (local.lyrics.length > 0) {
      nodes.push(h('h3', null, tr('search.section.lyrics')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, local.lyrics.map(lyricCard)));
    }
    const archive = outcome.archive;
    if (archive) {
      nodes.push(h('h3', { tabindex: '-1', 'data-focus': 'search-archive-heading' }, tr('search.section.archive')));
      if (archive.status === 'ok') {
        nodes.push(h('p', { class: 'ld-count' }, countLine(archive)));
        if (archive.source !== 'live') nodes.push(h('p', { class: 'ld-source' }, sourceLine(archive)));
        nodes.push(h('div', { class: 'ld-list ld-list--cols' }, archive.items.map((item) => itemCard(item))));
      } else if (archive.status === 'empty') {
        const message = archive.filteredOut > 0 ? tr('state.emptyAfterFilter', { returned: archive.filteredOut }) : localHits === 0 ? tr('search.emptyLive', { query: outcome.query }) : tr('state.emptyFeed');
        nodes.push(h('div', { class: 'ld-state' }, h('p', null, message)));
      } else {
        nodes.push(h('div', { class: 'ld-state' }, h('p', null, errorText(archive)), retryButton('search-archive')));
      }
    }
    if (!archive && localHits === 0 && outcome.archiveTried) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('search.empty', { query: outcome.query }))));
    }
    return nodes;
  }

  function lyricsResultNodes(): Child[] {
    const lyr = state.search.lyrics;
    if (!lyr) return [];
    const nodes: Child[] = [];
    nodes.push(h('p', { class: 'ld-count' }, tr('search.localSummary', { songs: 0, artists: 0, albums: 0, lyrics: lyr.local.length })));
    nodes.push(h('p', { class: 'ld-note' }, tr('search.lyricsNote')));
    nodes.push(h('p', { class: 'ld-note' }, localHint(lyr.indexed, lyr.indexTotal)));
    if (!lyr.archiveTried) nodes.push(h('div', { class: 'ld-actions' }, archiveButton()));
    if (lyr.local.length === 0) nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('search.noLocal'))));
    if (lyr.local.length > 0) {
      nodes.push(h('h3', null, tr('search.section.lyrics')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, lyr.local.map(lyricCard)));
    }
    const archive = lyr.archive;
    if (archive) {
      nodes.push(h('h3', { tabindex: '-1', 'data-focus': 'search-archive-heading' }, tr('search.section.archive')));
      if (archive.status === 'ok') {
        if (lyr.archiveHits.length > 0) {
          nodes.push(h('p', { class: 'ld-count' }, countLine(archive)));
          nodes.push(h('div', { class: 'ld-list ld-list--cols' }, lyr.archiveHits.map(lyricCard)));
        } else {
          nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('search.emptyLyrics', { query: lyr.query }))));
        }
      } else if (archive.status === 'empty') {
        const message = archive.filteredOut > 0 ? tr('state.emptyAfterFilter', { returned: archive.filteredOut }) : tr('search.emptyLyrics', { query: lyr.query });
        nodes.push(h('div', { class: 'ld-state' }, h('p', null, message)));
      } else {
        nodes.push(h('div', { class: 'ld-state' }, h('p', null, errorText(archive)), retryButton('search-archive')));
      }
    } else if (lyr.archiveTried && lyr.local.length === 0) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('search.emptyLyrics', { query: lyr.query }))));
    }
    return nodes;
  }

  function renderSearchResults(): void {
    const container = mainEl.querySelector<HTMLElement>('#ld-search-results');
    if (!container) return;
    const hadFocusInResults = Boolean(container.contains(document.activeElement));
    const nodes = searchResultNodes();
    container.replaceChildren();
    appendChildren(container, nodes);
    if (hadFocusInResults) {
      const target = container.querySelector<HTMLElement>('[data-focus="search-archive-heading"]');
      if (target) target.focus({ preventScroll: true });
    }
  }

  /* ------------------------------ browse ----------------------------- */

  function browseChip(kind: Exclude<BrowseKind, 'root'>, id: string, label: string, ariaKey: StringKey): HTMLButtonElement {
    return h(
      'button',
      {
        class: 'ld-chip',
        type: 'button',
        'data-action': 'browse-open',
        'data-kind': kind,
        'data-id': id,
        'data-focus': `browse:${kind}:${id}`,
        'aria-label': tr(ariaKey, { name: label }),
      },
      label,
    );
  }

  function browseTitleAndNote(kind: BrowseKind, id: string): { name: string; title: string; note: string } | null {
    const de = state.lang === 'de';
    if (kind === 'genre') {
      const g = findGenre(id);
      if (!g) return null;
      const name = de ? g.labelDe : g.labelEn;
      return { name, title: tr('browse.genreTitle', { name }), note: tr('browse.genreNote') };
    }
    if (kind === 'mood') {
      const m = findMood(id);
      if (!m) return null;
      const name = de ? m.labelDe : m.labelEn;
      return { name, title: tr('browse.moodTitle', { name }), note: tr('browse.moodNote') };
    }
    if (kind === 'collection') {
      const c = findCollection(id);
      if (!c) return null;
      const name = de ? c.labelDe : c.labelEn;
      return { name, title: tr('browse.collectionTitle', { name }), note: de ? c.summaryDe : c.summaryEn };
    }
    const country = findCountry(id);
    if (!country) return null;
    const name = de ? country.labelDe : country.labelEn;
    return { name, title: tr('browse.countryTitle', { name }), note: tr('browse.countriesNote') };
  }

  function renderBrowseView(): HTMLElement {
    const b = state.browse;
    const de = state.lang === 'de';
    const nodes: Child[] = [h('h2', { id: 'ld-browse-h', tabindex: '-1' }, tr('browse.title'))];
    if (b.kind === 'root' || !b.id) {
      nodes.push(
        h(
          'section',
          { class: 'ld-section', 'aria-labelledby': 'ld-browse-genres' },
          h('h3', { id: 'ld-browse-genres' }, tr('browse.genres')),
          h('div', { class: 'ld-chips' }, GENRES.map((g) => browseChip('genre', g.id, de ? g.labelDe : g.labelEn, 'browse.openGenre'))),
        ),
        h(
          'section',
          { class: 'ld-section', 'aria-labelledby': 'ld-browse-moods' },
          h('h3', { id: 'ld-browse-moods' }, tr('browse.moods')),
          h('p', { class: 'ld-note' }, tr('browse.moodsNote')),
          h('div', { class: 'ld-chips' }, MOODS.map((m) => browseChip('mood', m.id, de ? m.labelDe : m.labelEn, 'browse.openMood'))),
        ),
        h(
          'section',
          { class: 'ld-section', 'aria-labelledby': 'ld-browse-collections' },
          h('h3', { id: 'ld-browse-collections' }, tr('browse.collections')),
          h('p', { class: 'ld-note' }, tr('browse.collectionsNote')),
          h(
            'div',
            { class: 'ld-list ld-list--cols' },
            COLLECTIONS.map((c) => {
              const name = de ? c.labelDe : c.labelEn;
              return h(
                'article',
                { class: 'ld-card' },
                h('h4', null, name),
                h('p', { class: 'ld-tags' }, de ? c.summaryDe : c.summaryEn),
                h(
                  'div',
                  { class: 'ld-actions' },
                  h(
                    'button',
                    { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'browse-open', 'data-kind': 'collection', 'data-id': c.id, 'data-focus': `browse:collection:${c.id}`, 'aria-label': tr('browse.openCollection', { name }) },
                    tr('browse.openChart'),
                  ),
                ),
              );
            }),
          ),
        ),
        h(
          'section',
          { class: 'ld-section', 'aria-labelledby': 'ld-browse-countries' },
          h('h3', { id: 'ld-browse-countries' }, tr('browse.countries')),
          h('p', { class: 'ld-note' }, tr('browse.countriesNote')),
          h('div', { class: 'ld-chips' }, COUNTRIES.map((c) => browseChip('country', c.id, de ? c.labelDe : c.labelEn, 'browse.openCountry'))),
        ),
      );
      return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-browse-h' }, ...nodes);
    }
    const info = browseTitleAndNote(b.kind, b.id);
    if (!info) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('state.errorGeneric'))));
      return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-browse-h' }, ...nodes);
    }
    nodes.push(
      h('div', { class: 'ld-actions' }, h('button', { class: 'ld-btn', type: 'button', 'data-action': 'browse-back', 'data-focus': 'browse-back' }, tr('common.back'))),
      h('h3', null, info.title),
      h('p', { class: 'ld-note' }, info.note),
      h('p', { class: 'ld-note' }, tr('common.rankDownloads')),
      b.busy ? h('p', { class: 'ld-loading' }, tr('common.loading')) : renderFeedBlock(b.feed, { retryAction: 'browse-retry' }),
    );
    return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-browse-h' }, ...nodes);
  }

  async function openBrowse(kind: BrowseKind, id: string): Promise<void> {
    if (kind === 'root') return;
    state.browse = { kind, id, feed: null, busy: true };
    if (state.view !== 'browse') {
      state.view = 'browse';
      renderChrome();
    }
    renderMain('heading');
    window.scrollTo?.({ top: 0 });
    try {
      const q: FeedQuery = { limit: 12 };
      let feed: FeedResult<CatalogItem>;
      if (kind === 'genre') feed = await service.getGenrePage(id, q);
      else if (kind === 'mood') feed = await service.getMoodPage(id, q);
      else if (kind === 'collection') feed = await service.getCollectionChart(id, q);
      else feed = await service.getCountryChart(id, q);
      if (state.browse.kind !== kind || state.browse.id !== id) return;
      state.browse = { kind, id, feed, busy: false };
    } catch {
      if (state.browse.kind !== kind || state.browse.id !== id) return;
      state.browse = { kind, id, feed: failedFeed(service), busy: false };
    }
    if (state.view === 'browse') renderMain('restore');
    renderIndexBar();
  }

  /* ------------------------------ mixes ------------------------------ */

  function renderMixResult(result: MixResult): HTMLElement {
    const feed = result.feed;
    if (feed.status === 'ok') {
      return h(
        'div',
        { class: 'ld-feed' },
        result.localFallback ? h('p', { class: 'ld-note' }, tr('mixes.localFallback', { count: feed.items.length })) : null,
        h('p', { class: 'ld-count' }, countLine(feed)),
        feed.source !== 'live' && !result.localFallback ? h('p', { class: 'ld-source' }, sourceLine(feed)) : null,
        h('div', { class: 'ld-list ld-list--cols' }, feed.items.map((item) => itemCard(item))),
      );
    }
    if (feed.status === 'empty') {
      return h('div', { class: 'ld-state' }, h('p', null, tr('mixes.empty')), retryButton('mix-build', undefined, result.mixId));
    }
    return h('div', { class: 'ld-state' }, h('p', null, errorText(feed)), retryButton('mix-build', undefined, result.mixId));
  }

  function renderMixesView(): HTMLElement {
    const de = state.lang === 'de';
    const nodes: Child[] = [
      h('h2', { id: 'ld-mixes-h', tabindex: '-1' }, tr('mixes.title')),
      h('p', { class: 'ld-disclaimer' }, tr('mixes.intro')),
    ];
    for (const mix of MIXES) {
      const name = de ? mix.labelDe : mix.labelEn;
      const summary = de ? mix.summaryDe : mix.summaryEn;
      const result = state.mixes[mix.id];
      const busy = state.mixing === mix.id;
      nodes.push(
        h(
          'section',
          { class: 'ld-section', 'aria-labelledby': `ld-mix-${mix.id}` },
          h('h3', { id: `ld-mix-${mix.id}`, tabindex: '-1' }, name),
          h('p', { class: 'ld-note' }, summary),
          h('p', { class: 'ld-tags' }, tr('mixes.include', { tags: mix.include.join(', ') })),
          h('p', { class: 'ld-tags' }, tr('mixes.exclude', { tags: mix.exclude.join(', ') })),
          h('p', { class: 'ld-note' }, tr('common.ruleBased')),
          h(
            'div',
            { class: 'ld-actions' },
            h(
              'button',
              { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'mix-build', 'data-mix': mix.id, 'data-focus': `mix:${mix.id}`, disabled: busy },
              t(state.lang, 'mixes.build', { name }),
            ),
          ),
          busy && !result ? h('p', { class: 'ld-loading' }, tr('common.loading')) : result ? renderMixResult(result) : null,
        ),
      );
    }
    return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-mixes-h' }, ...nodes);
  }

  async function buildMix(mixId: MixId): Promise<void> {
    state.mixing = mixId;
    renderMain('restore');
    try {
      const result = await service.getMix(mixId, { limit: 12 });
      state.mixes[mixId] = result;
      if (result.feed.status === 'ok') announceKey('mixes.titleResult', { name: state.lang === 'de' ? result.definition.labelDe : result.definition.labelEn });
      else if (result.feed.status === 'empty') announceKey('mixes.empty');
    } catch {
      /* keep the previous result; the loading flag is cleared below */
    }
    state.mixing = null;
    if (state.view === 'mixes') {
      renderMain('restore');
      // The build button was disabled while loading, so focus was lost. Put it on the mix heading.
      if (!document.activeElement || document.activeElement === document.body) {
        mainEl.querySelector<HTMLElement>(`#ld-mix-${mixId}`)?.focus({ preventScroll: true });
      }
    }
    renderIndexBar();
  }

  /* --------------------------- radio + swipe -------------------------- */

  function reasonText(reason: SimilarReason, match: Pick<SimilarMatch, 'sharedTags' | 'sharedGenres'>): string {
    if (reason === 'same-artist') return tr('radio.reason.sameArtist');
    if (reason === 'shared-tag') return tr('radio.reason.sharedTag', { tag: match.sharedTags[0] ?? '' });
    return tr('radio.reason.sameGenre', { genre: genreLabel(match.sharedGenres[0] ?? '', state.lang) });
  }

  function entryReasonText(entry: RadioEntry): string {
    if (entry.reason === 'seed') return tr('radio.reason.seed');
    return reasonText(entry.reason, entry);
  }

  function seedCard(item: CatalogItem): HTMLElement {
    itemRegistry.set(item.identifier, item);
    const artist = artistName(item);
    return h(
      'article',
      { class: 'ld-card' },
      h('h4', null, item.title),
      h('p', { class: 'ld-card-artist' }, artist),
      h(
        'p',
        { class: 'ld-meta' },
        licenceLink(item.license),
        item.weekDownloads !== null ? h('span', null, tr('common.weekDownloads', { count: formatCount(item.weekDownloads, state.lang) })) : null,
      ),
      h(
        'div',
        { class: 'ld-actions' },
        h(
          'button',
          { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'radio-seed', 'data-id': item.identifier, 'data-focus': `seed:${item.identifier}`, 'aria-label': tr('radio.seedButton', { title: item.title, artist }) },
          tr('radio.seedAction'),
        ),
      ),
    );
  }

  function queueRow(entry: RadioEntry, index: number): HTMLElement {
    const item = entry.item;
    itemRegistry.set(item.identifier, item);
    const artist = artistName(item);
    return h(
      'div',
      { class: 'ld-card', role: 'listitem' },
      h('p', { class: 'ld-tags' }, entryReasonText(entry)),
      h('h4', null, item.title),
      h('p', { class: 'ld-card-artist' }, artist),
      h('p', { class: 'ld-meta' }, licenceLink(item.license), h('span', null, tr('common.downloads', { count: formatCount(item.downloads, state.lang) }))),
      h(
        'div',
        { class: 'ld-actions' },
        h(
          'button',
          { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'play-item', 'data-id': item.identifier, 'data-focus': `qplay:${item.identifier}:${index}`, 'aria-label': tr('radio.playEntryLabel', { title: item.title, artist }) },
          tr('common.play'),
        ),
      ),
    );
  }

  function swipeCardNode(card: CatalogItem, result: RadioResult): HTMLElement {
    itemRegistry.set(card.identifier, card);
    const match = result.similar.matches.find((m) => m.item.identifier === card.identifier);
    const reasons = match ? match.reasons.map((reason) => reasonText(reason, match)).join(', ') : '';
    const preview = state.radio.preview;
    const isCurrent = preview.identifier === card.identifier;
    const playingThis = state.player.previewOnly && state.player.playing && isCurrent && Boolean(preview.track) && state.player.current?.id === preview.track?.id;
    const progress = swipeProgress(state.radio.swipe);
    const cardEl = h(
      'div',
      {
        class: 'ld-swipe-card',
        tabindex: '0',
        role: 'group',
        'data-focus': 'swipe-card',
        'aria-label': tr('swipe.cardLabel', { position: progress.position, total: progress.total, title: card.title, artist: artistName(card) }),
      },
      h('h4', null, card.title),
      h('p', { class: 'ld-card-artist' }, artistName(card)),
      h('p', { class: 'ld-meta' }, licenceLink(card.license), h('span', null, tr('common.downloads', { count: formatCount(card.downloads, state.lang) }))),
      reasons !== '' ? h('p', { class: 'ld-tags' }, reasons) : null,
      previewBox(isCurrent, playingThis),
    );
    attachSwipeGestures(cardEl);
    return cardEl;
  }

  function previewBox(isCurrent: boolean, playingThis: boolean): HTMLElement {
    const preview = state.radio.preview;
    if (!isCurrent || preview.status === 'idle' || preview.status === 'loading') {
      return h('div', { class: 'ld-preview-box' }, h('p', { class: 'ld-note' }, tr('swipe.previewLoading')));
    }
    if (preview.status === 'ready' && preview.track) {
      const track = preview.track;
      trackRegistry.set(track.id, track);
      const metaParts = [tr('common.previewNote')];
      if (track.durationSec) metaParts.push(formatDuration(track.durationSec));
      return h(
        'div',
        { class: 'ld-preview-box' },
        h('p', { class: 'ld-tags' }, metaParts.join(' | ')),
        h(
          'button',
          {
            class: 'ld-btn ld-btn--primary',
            type: 'button',
            'data-action': 'swipe-preview',
            'data-focus': 'swipe-preview',
            'aria-label': tr(playingThis ? 'swipe.pausePreview' : 'swipe.playPreview'),
          },
          tr(playingThis ? 'common.pause' : 'swipe.playPreview'),
        ),
      );
    }
    let messageKey: StringKey = 'swipe.notFound';
    if (preview.status === 'empty') {
      if (preview.reason === 'no-mp3') messageKey = 'swipe.noMp3';
      else if (preview.reason === 'license') messageKey = 'swipe.licenceMissing';
    }
    return h('div', { class: 'ld-preview-box' }, h('p', { class: 'ld-note' }, tr(messageKey)));
  }

  function attachSwipeGestures(cardEl: HTMLElement): void {
    let startX = 0;
    let startY = 0;
    let dx = 0;
    let dragging = false;
    let activePointer: number | null = null;

    cardEl.addEventListener('pointerdown', (event: PointerEvent) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      const target = event.target as HTMLElement | null;
      if (target && target.closest('button, a, input, textarea')) return;
      activePointer = event.pointerId;
      startX = event.clientX;
      startY = event.clientY;
      dx = 0;
      dragging = false;
      try {
        cardEl.setPointerCapture(event.pointerId);
      } catch {
        /* pointer capture is optional */
      }
    });
    cardEl.addEventListener('pointermove', (event: PointerEvent) => {
      if (activePointer !== event.pointerId) return;
      const moveX = event.clientX - startX;
      const moveY = event.clientY - startY;
      if (!dragging) {
        if (Math.abs(moveX) < 10 || Math.abs(moveX) < Math.abs(moveY)) return;
        dragging = true;
        cardEl.classList.add('ld-dragging');
      }
      dx = moveX;
      cardEl.style.transform = `translateX(${dx}px) rotate(${dx / 40}deg)`;
    });
    const finish = (event: PointerEvent): void => {
      if (activePointer !== event.pointerId) return;
      activePointer = null;
      if (!dragging) return;
      dragging = false;
      cardEl.classList.remove('ld-dragging');
      if (dx > SWIPE_THRESHOLD_PX) dispatchSwipe('keep');
      else if (dx < -SWIPE_THRESHOLD_PX) dispatchSwipe('skip');
      else cardEl.style.transform = '';
    };
    cardEl.addEventListener('pointerup', finish);
    cardEl.addEventListener('pointercancel', finish);
    cardEl.addEventListener('keydown', (event: KeyboardEvent) => {
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        dispatchSwipe('skip');
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        dispatchSwipe('keep');
      }
    });
  }

  function renderSwipeSection(result: RadioResult): HTMLElement {
    const sw = state.radio.swipe;
    const card = currentCard(sw);
    const progress = swipeProgress(sw);
    const nodes: Child[] = [
      h('h3', { id: 'ld-swipe-h', tabindex: '-1' }, tr('swipe.title')),
      h('p', { class: 'ld-note' }, tr('swipe.intro')),
    ];
    if (sw.queue.length === 0) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('swipe.empty'))));
      return h('section', { class: 'ld-swipe', 'aria-labelledby': 'ld-swipe-h' }, ...nodes);
    }
    if (card) {
      nodes.push(swipeCardNode(card, result));
    } else {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('swipe.done', { total: sw.queue.length, kept: sw.kept.length, skipped: sw.skipped.length }))));
    }
    if (sw.queue.length > 0) {
      nodes.push(h('p', { class: 'ld-count' }, tr('swipe.progress', { position: progress.position, total: progress.total })));
    }
    nodes.push(
      h(
        'div',
        { class: 'ld-swipe-actions' },
        h('button', { class: 'ld-btn', type: 'button', 'data-action': 'swipe-skip', 'data-focus': 'swipe-skip', disabled: card === null }, tr('swipe.skip')),
        h('button', { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'swipe-keep', 'data-focus': 'swipe-keep', disabled: card === null }, tr('swipe.keep')),
        h('button', { class: 'ld-btn ld-btn--ghost', type: 'button', 'data-action': 'swipe-undo', 'data-focus': 'swipe-undo', disabled: sw.history.length === 0 }, tr('swipe.undo')),
      ),
    );
    if (sw.kept.length > 0) {
      nodes.push(h('h4', null, tr('swipe.keptTitle')));
      nodes.push(h('div', { class: 'ld-list ld-list--cols' }, sw.kept.map((item) => itemCard(item))));
    }
    return h('section', { class: 'ld-swipe', 'aria-labelledby': 'ld-swipe-h' }, ...nodes);
  }

  function renderRadioView(): HTMLElement {
    const r = state.radio;
    const nodes: Child[] = [h('h2', { id: 'ld-radio-h', tabindex: '-1' }, tr('radio.title'))];
    if (!r.seed) {
      nodes.push(h('p', { class: 'ld-lead' }, tr('radio.pickSeed')));
      if (r.seeds && r.seeds.status === 'ok') {
        nodes.push(h('p', { class: 'ld-count' }, countLine(r.seeds)));
        nodes.push(h('div', { class: 'ld-list ld-list--cols' }, r.seeds.items.slice(0, 6).map(seedCard)));
      } else if (r.seeds && (r.seeds.status === 'error' || r.seeds.status === 'empty')) {
        nodes.push(renderFeedBlock(r.seeds, { retryAction: 'radio-load-seeds' }));
      } else {
        nodes.push(h('p', { class: 'ld-loading' }, tr('common.loading')));
      }
      return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-radio-h' }, ...nodes);
    }
    const seed = r.seed;
    itemRegistry.set(seed.identifier, seed);
    nodes.push(h('p', { class: 'ld-note' }, tr('radio.reason.seed')));
    nodes.push(itemCard(seed));
    nodes.push(
      h(
        'div',
        { class: 'ld-actions' },
        h(
          'button',
          { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'radio-play', 'data-focus': 'radio-play', disabled: r.busy || r.playingQueue || r.result?.insufficient === true },
          tr(r.playingQueue ? 'common.loadingTracks' : 'common.playAllRadio'),
        ),
        h('button', { class: 'ld-btn ld-btn--ghost', type: 'button', 'data-action': 'radio-other', 'data-focus': 'radio-other' }, tr('radio.changeSeed')),
      ),
    );
    if (r.busy) {
      nodes.push(h('p', { class: 'ld-loading' }, tr('radio.loading')));
      return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-radio-h' }, ...nodes);
    }
    const result = r.result;
    if (!result) {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('state.errorGeneric'))));
      return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-radio-h' }, ...nodes);
    }
    const similar: SimilarResult = result.similar;
    if (similar.error) nodes.push(h('p', { class: 'ld-note' }, tr('radio.similarLiveError')));
    if (similar.messageKey === 'similar.noSeedData') nodes.push(h('p', { class: 'ld-note' }, tr('radio.noSeedData')));
    else if (result.insufficient) nodes.push(h('p', { class: 'ld-note' }, tr('radio.insufficient')));
    if (similar.totalInArchive !== null) nodes.push(h('p', { class: 'ld-count' }, tr('radio.similarTotal', { total: formatCount(similar.totalInArchive, state.lang) })));
    nodes.push(h('h3', null, tr('radio.queueTitle')));
    nodes.push(h('p', { class: 'ld-note' }, tr('radio.queueNote')));
    nodes.push(h('div', { class: 'ld-list ld-list--cols', role: 'list' }, result.entries.map((entry, index) => queueRow(entry, index))));
    nodes.push(renderSwipeSection(result));
    return h('section', { class: 'ld-view', 'aria-labelledby': 'ld-radio-h' }, ...nodes);
  }

  async function loadSeeds(): Promise<void> {
    state.radio.seedsLoaded = true;
    state.radio.seeds = null;
    if (state.view === 'radio' && !state.radio.seed) renderMain('restore');
    let res: FeedResult<CatalogItem>;
    try {
      res = await service.getTrending({ limit: 6 });
    } catch {
      res = failedFeed(service);
    }
    state.radio.seeds = res;
    if (state.view === 'radio' && !state.radio.seed) renderMain('restore');
    renderIndexBar();
  }

  function stopPreviewIfPlaying(): void {
    if (state.player.previewOnly) {
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      state.player.position = 0;
      state.player.playing = false;
      renderPlayerBar();
    }
  }

  async function openRadioFor(item: CatalogItem, opts: { swipe?: boolean } = {}): Promise<void> {
    stopPreviewIfPlaying();
    state.view = 'radio';
    state.radio.seed = item;
    state.radio.result = null;
    state.radio.busy = true;
    state.radio.playingQueue = false;
    state.radio.swipe = createSwipeState<CatalogItem>([]);
    state.radio.preview = { identifier: null, status: 'idle', track: null };
    state.radio.focusSwipe = Boolean(opts.swipe);
    renderChrome();
    renderMain('heading');
    window.scrollTo?.({ top: 0 });
    let result: RadioResult | null = null;
    try {
      result = await service.buildArtistRadio(item, { size: 20 });
    } catch {
      result = null;
    }
    if (state.radio.seed?.identifier !== item.identifier || state.view !== 'radio') return;
    state.radio.busy = false;
    state.radio.result = result;
    state.radio.swipe = createSwipeState<CatalogItem>(result ? result.similar.matches.slice(0, 12).map((m) => m.item) : []);
    renderMain('restore');
    renderIndexBar();
    if (state.radio.focusSwipe) {
      state.radio.focusSwipe = false;
      const swipeHeading = mainEl.querySelector<HTMLElement>('#ld-swipe-h');
      swipeHeading?.scrollIntoView?.({ block: 'start' });
      swipeHeading?.focus?.({ preventScroll: true });
    }
    if (result) void ensurePreviewForCurrentCard();
  }

  async function ensurePreviewForCurrentCard(): Promise<void> {
    const card = currentCard(state.radio.swipe);
    if (!card) {
      state.radio.preview = { identifier: null, status: 'idle', track: null };
      return;
    }
    state.radio.preview = { identifier: card.identifier, status: 'loading', track: null };
    if (state.view === 'radio') renderMain('restore');
    let res: TrackResolution;
    try {
      res = await service.resolveTracks(card);
    } catch {
      res = { identifier: card.identifier, status: 'error', tracks: [], item: card, reason: 'unknown' };
    }
    const current = currentCard(state.radio.swipe);
    if (!current || current.identifier !== card.identifier || state.view !== 'radio') return;
    if (res.status === 'ok' && res.tracks.length > 0) {
      state.radio.preview = { identifier: card.identifier, status: 'ready', track: res.tracks[0] };
    } else {
      state.radio.preview = { identifier: card.identifier, status: res.status === 'empty' ? 'empty' : 'error', track: null, reason: res.reason };
    }
    renderMain('restore');
    renderIndexBar();
  }

  function dispatchSwipe(action: 'keep' | 'skip' | 'undo'): void {
    const sw = state.radio.swipe;
    if (sw.queue.length === 0) return;
    if (action !== 'undo' && isSwipeDone(sw)) return;
    stopPreviewIfPlaying();
    const next = swipeReducer(sw, { type: action } as SwipeAction<CatalogItem>);
    if (next === sw) return;
    state.radio.swipe = next;
    renderMain('restore');
    void ensurePreviewForCurrentCard();
  }

  function toggleSwipePreview(): void {
    const preview = state.radio.preview;
    const track = preview.track;
    if (!track || preview.status !== 'ready') return;
    const player = state.player;
    if (player.previewOnly && player.current?.id === track.id) {
      if (player.playing) {
        audio.pause();
      } else {
        startAudio();
      }
      return;
    }
    playTrackNow(track, { preview: true });
  }

  async function playRadioQueue(): Promise<void> {
    const result = state.radio.result;
    if (!result || state.radio.playingQueue) return;
    state.radio.playingQueue = true;
    renderMain('restore');
    const batch = result.entries.slice(0, 10);
    let playable: Track[] = [];
    let skipped = 0;
    try {
      const resolved = await mapLimit(batch, 4, async (entry) => ({ entry, res: await service.resolveTracks(entry.item).catch((): TrackResolution => ({ identifier: entry.item.identifier, status: 'error', tracks: [], item: entry.item, reason: 'unknown' })) }));
      const ordered = resolved.filter((r) => r.res.status === 'ok' && r.res.tracks.length > 0);
      playable = ordered.map((r) => r.res.tracks[0]);
      skipped = batch.length - ordered.length;
    } catch {
      playable = [];
      skipped = batch.length;
    }
    state.radio.playingQueue = false;
    if (state.view === 'radio') renderMain('restore');
    renderIndexBar();
    if (playable.length === 0) {
      state.player.errorKey = 'radio.queueEmpty';
      renderPlayerBar();
      announceKey('radio.queueEmpty');
      return;
    }
    playTrackNow(playable[0], { queue: playable, queueIndex: 0 });
    announce(skipped > 0 ? tr('radio.queueStarted', { playable: playable.length, total: batch.length, skipped }) : tr('radio.queueStartedAll', { playable: playable.length }));
  }

  /* ------------------------------ prompt ----------------------------- */

  let promptSeq = 0;

  function exampleKey(which: string): StringKey {
    if (which === '2') return 'prompt.example2';
    if (which === '3') return 'prompt.example3';
    return 'prompt.example1';
  }

  function renderPromptView(): HTMLElement {
    const p = state.prompt;
    const textarea = h('textarea', {
      class: 'ld-input',
      id: 'ld-prompt-input',
      rows: '2',
      placeholder: tr('prompt.placeholder'),
      'aria-label': tr('prompt.inputLabel'),
    });
    textarea.value = p.text;
    textarea.addEventListener('input', () => {
      state.prompt.text = textarea.value;
    });
    const examples = (['1', '2', '3'] as const).map((which) =>
      h('button', { class: 'ld-chip', type: 'button', 'data-action': 'prompt-example', 'data-example': which, 'data-focus': `prompt-example:${which}` }, tr(exampleKey(which))),
    );
    return h(
      'section',
      { class: 'ld-view', 'aria-labelledby': 'ld-prompt-h' },
      h('h2', { id: 'ld-prompt-h', tabindex: '-1' }, tr('prompt.title')),
      h('p', { class: 'ld-disclaimer' }, tr('prompt.disclaimer')),
      h(
        'form',
        { class: 'ld-form', id: 'ld-prompt-form', novalidate: true },
        h('label', { class: 'ld-field-label', for: 'ld-prompt-input' }, tr('prompt.inputLabel')),
        textarea,
        h('div', { class: 'ld-row' }, h('button', { class: 'ld-btn ld-btn--primary', type: 'submit', 'data-focus': 'prompt-submit' }, tr('prompt.build'))),
        h('p', { class: 'ld-note' }, tr('prompt.examplesLabel')),
        h('div', { class: 'ld-chips' }, examples),
      ),
      h('div', { id: 'ld-prompt-results', class: 'ld-prompt-results' }),
    );
  }

  function ruleLabels(rules: Array<{ labelEn: string; labelDe: string }>): string {
    const de = state.lang === 'de';
    return rules.map((r) => (de ? r.labelDe : r.labelEn)).join(', ');
  }

  function promptResultNodes(): Child[] {
    if (state.prompt.busy) return [h('p', { class: 'ld-loading' }, tr('prompt.building'))];
    if (state.prompt.failed) return [h('div', { class: 'ld-state' }, h('p', null, tr('prompt.error')), retryButton('prompt-retry'))];
    const result = state.prompt.result;
    if (!result) return [];
    const parsed = result.parsed;
    const de = state.lang === 'de';
    const ruleLines: Child[] = [];
    ruleLines.push(h('p', { class: 'ld-tags' }, parsed.includes.length > 0 ? tr('prompt.rules.included', { rules: ruleLabels(parsed.includes) }) : tr('prompt.rules.none')));
    if (parsed.excludes.length > 0) ruleLines.push(h('p', { class: 'ld-tags' }, tr('prompt.rules.excluded', { rules: ruleLabels(parsed.excludes) })));
    if (parsed.limit !== null) ruleLines.push(h('p', { class: 'ld-tags' }, tr('prompt.rules.limit', { limit: parsed.limit })));
    if (parsed.ignoredWords.length > 0) ruleLines.push(h('p', { class: 'ld-tags' }, tr('prompt.rules.ignored', { words: parsed.ignoredWords.join(', ') })));
    void de;
    const rulesCard = h('div', { class: 'ld-card' }, h('h4', null, tr('prompt.titleResult')), ...ruleLines);
    const nodes: Child[] = [];
    if (result.status === 'no-rules') {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('prompt.noRules'))));
      nodes.push(rulesCard);
      return nodes;
    }
    if (result.status === 'empty') {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('prompt.empty'))));
      nodes.push(rulesCard);
      return nodes;
    }
    if (result.status === 'error') {
      nodes.push(h('div', { class: 'ld-state' }, h('p', null, tr('prompt.error')), result.feed ? h('p', null, errorText(result.feed)) : null, retryButton('prompt-retry')));
      nodes.push(rulesCard);
      return nodes;
    }
    if (result.localFallback) nodes.push(h('p', { class: 'ld-note' }, tr('prompt.localFallback', { count: result.items.length })));
    if (result.totalKnown) nodes.push(h('p', { class: 'ld-count' }, tr('prompt.hits', { count: formatCount(result.total, state.lang) })));
    else nodes.push(h('p', { class: 'ld-count' }, tr('count.localKnown', { shown: result.items.length })));
    nodes.push(rulesCard);
    nodes.push(h('div', { class: 'ld-list ld-list--cols' }, result.items.map((item) => itemCard(item))));
    return nodes;
  }

  function renderPromptResults(): void {
    const container = mainEl.querySelector<HTMLElement>('#ld-prompt-results');
    if (!container) return;
    const hadFocus = Boolean(container.contains(document.activeElement));
    container.replaceChildren();
    appendChildren(container, promptResultNodes());
    if (hadFocus) container.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  }

  async function runPrompt(): Promise<void> {
    const seq = ++promptSeq;
    const text = state.prompt.text;
    state.prompt.busy = true;
    state.prompt.failed = false;
    state.prompt.result = null;
    renderPromptResults();
    try {
      const result = await service.playlistFromPrompt(text);
      if (seq !== promptSeq) return;
      state.prompt.result = result;
    } catch {
      if (seq !== promptSeq) return;
      state.prompt.failed = true;
    }
    if (seq !== promptSeq) return;
    state.prompt.busy = false;
    if (state.view === 'prompt') renderPromptResults();
    renderIndexBar();
    const result = state.prompt.result;
    if (result) {
      if (result.status === 'ok') announce(tr('prompt.hits', { count: result.totalKnown ? formatCount(result.total, state.lang) : result.items.length }));
      else if (result.status === 'no-rules') announceKey('prompt.noRules');
      else if (result.status === 'empty') announceKey('prompt.empty');
      else announceKey('prompt.error');
    }
  }

  /* ------------------------------ player ----------------------------- */

  function previewTotal(track: Track): number {
    return Math.min(PREVIEW_SECONDS, track.durationSec ?? PREVIEW_SECONDS);
  }

  function playerTimeText(): string {
    const p = state.player;
    if (!p.current) return '';
    const total = p.previewOnly ? previewTotal(p.current) : p.duration || p.current.durationSec || 0;
    return `${formatDuration(p.position)} / ${formatDuration(total)}`;
  }

  function updatePlayerTimeDom(): void {
    const el = playerEl.querySelector<HTMLElement>('#ld-player-time');
    if (el) el.textContent = playerTimeText();
  }

  function renderPlayerBar(): void {
    const p = state.player;
    const active = document.activeElement as HTMLElement | null;
    const focusKey = active && playerEl.contains(active) ? active.getAttribute('data-focus') : null;
    const nodes: Child[] = [];
    if (!p.current) {
      nodes.push(
        h(
          'div',
          { class: 'ld-player-row' },
          h('p', { class: 'ld-player-note' }, tr('player.nothing')),
          p.errorKey ? h('p', { class: 'ld-player-error', role: 'alert' }, tr(p.errorKey)) : null,
        ),
      );
    } else {
      const track = p.current;
      const artist = artistName({ artist: track.artist });
      nodes.push(
        h(
          'div',
          { class: 'ld-player-row' },
          h(
            'div',
            { class: 'ld-player-info' },
            h('p', { class: 'ld-player-title' }, track.title),
            h('p', { class: 'ld-player-meta' }, h('span', null, artist), licenceLink(track.license), h('span', null, tr(p.previewOnly ? 'common.previewNote' : 'common.fullTrack'))),
          ),
          h(
            'div',
            { class: 'ld-player-controls' },
            h('span', { class: 'ld-player-time', id: 'ld-player-time' }, playerTimeText()),
            p.loading ? h('span', { class: 'ld-player-note' }, tr('player.loading')) : null,
            h(
              'button',
              { class: 'ld-btn ld-btn--primary', type: 'button', 'data-action': 'player-toggle', 'data-focus': 'player-toggle', 'aria-label': tr(p.playing ? 'player.pause' : 'player.play') },
              tr(p.playing ? 'common.pause' : 'common.play'),
            ),
            p.queue.length > 1
              ? h(
                  'button',
                  { class: 'ld-btn', type: 'button', 'data-action': 'player-next', 'data-focus': 'player-next', 'aria-label': tr('player.next'), disabled: p.previewOnly || p.queueIndex + 1 >= p.queue.length },
                  tr('common.next'),
                )
              : null,
            h('button', { class: 'ld-btn ld-btn--ghost', type: 'button', 'data-action': 'player-stop', 'data-focus': 'player-stop', 'aria-label': tr('player.stop') }, tr('common.stop')),
          ),
        ),
      );
      if (p.errorKey) nodes.push(h('p', { class: 'ld-player-error', role: 'alert' }, tr(p.errorKey)));
    }
    playerEl.replaceChildren();
    appendChildren(playerEl, [h('div', { class: 'ld-player-inner' }, ...nodes)]);
    if (focusKey) {
      const escaped = focusKey.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      playerEl.querySelector<HTMLElement>(`[data-focus="${escaped}"]`)?.focus({ preventScroll: true });
    }
  }

  function startAudio(): void {
    const track = state.player.current;
    if (!track) return;
    if (state.player.errorKey) {
      state.player.errorKey = null;
      renderPlayerBar();
    }
    if (!audio.getAttribute('src')) audio.src = track.url;
    const attempt = audio.play();
    if (attempt && typeof attempt.catch === 'function') {
      attempt.catch((error: unknown) => {
        const name = error && typeof error === 'object' ? (error as { name?: string }).name : '';
        // Pausing, finishing a preview or loading another track aborts a pending play() call. That is not a failure.
        if (name === 'AbortError') return;
        if (state.player.current?.id !== track.id) return;
        state.player.errorKey = 'common.playbackError';
        state.player.loading = false;
        state.player.playing = false;
        renderPlayerBar();
      });
    }
  }

  function playTrackNow(track: Track, opts: { preview?: boolean; queue?: Track[]; queueIndex?: number } = {}): void {
    const p = state.player;
    p.current = track;
    p.previewOnly = Boolean(opts.preview);
    p.queue = opts.queue ?? [];
    p.queueIndex = opts.queueIndex ?? 0;
    p.position = 0;
    p.duration = track.durationSec ?? 0;
    p.errorKey = null;
    p.loading = true;
    p.playing = false;
    playerEl.setAttribute('aria-label', `${tr('player.region')}: ${tr('common.nowPlaying')} ${track.title}`);
    audio.pause();
    audio.src = track.url;
    audio.preload = 'auto';
    renderPlayerBar();
    startAudio();
  }

  function finishPreview(): void {
    audio.pause();
    try {
      audio.currentTime = 0;
    } catch {
      /* ignore */
    }
    state.player.position = 0;
    state.player.playing = false;
    renderPlayerBar();
    announceKey('common.previewFinished');
    if (state.view === 'radio') renderMain('restore');
  }

  function playNext(): void {
    const p = state.player;
    if (p.previewOnly || !p.current) return;
    const next = p.queueIndex + 1;
    if (next < p.queue.length) {
      playTrackNow(p.queue[next], { queue: p.queue, queueIndex: next });
    } else {
      audio.pause();
      p.playing = false;
      renderPlayerBar();
      announceKey('common.endOfQueue');
    }
  }

  function stopPlayer(): void {
    const hadPlayerFocus = Boolean(document.activeElement && playerEl.contains(document.activeElement));
    audio.pause();
    audio.removeAttribute('src');
    try {
      audio.load();
    } catch {
      /* ignore */
    }
    state.player = { current: null, queue: [], queueIndex: 0, playing: false, loading: false, previewOnly: false, position: 0, duration: 0, errorKey: null };
    playerEl.setAttribute('aria-label', tr('player.region'));
    renderPlayerBar();
    if (state.view === 'radio') renderMain('restore');
    if (hadPlayerFocus) mainEl.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }

  function togglePlayer(): void {
    const p = state.player;
    if (!p.current) return;
    if (p.playing) {
      audio.pause();
    } else {
      startAudio();
    }
  }

  function showPlayerError(key: StringKey): void {
    state.player.errorKey = key;
    renderPlayerBar();
    announceKey(key);
  }

  audio.addEventListener('play', () => {
    state.player.playing = true;
    state.player.loading = false;
    renderPlayerBar();
    if (state.view === 'radio' && state.player.previewOnly) renderMain('restore');
  });
  audio.addEventListener('pause', () => {
    if (state.player.playing) {
      state.player.playing = false;
      renderPlayerBar();
      if (state.view === 'radio' && state.player.previewOnly) renderMain('restore');
    }
  });
  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration) && audio.duration > 0) {
      state.player.duration = audio.duration;
      updatePlayerTimeDom();
    }
  });
  audio.addEventListener('canplay', () => {
    if (state.player.loading) {
      state.player.loading = false;
      renderPlayerBar();
    }
  });
  audio.addEventListener('waiting', () => {
    if (state.player.current && !state.player.loading) {
      state.player.loading = true;
      renderPlayerBar();
    }
  });
  audio.addEventListener('error', () => {
    if (!audio.getAttribute('src')) return;
    state.player.errorKey = 'common.playbackError';
    state.player.playing = false;
    state.player.loading = false;
    renderPlayerBar();
    announceKey('common.playbackError');
  });
  audio.addEventListener('ended', () => {
    if (state.player.previewOnly) {
      finishPreview();
      return;
    }
    if (state.player.queueIndex + 1 < state.player.queue.length) playNext();
    else {
      state.player.playing = false;
      renderPlayerBar();
      announceKey('common.endOfQueue');
    }
  });
  audio.addEventListener('timeupdate', () => {
    if (!state.player.current) return;
    state.player.position = audio.currentTime;
    if (state.player.previewOnly && audio.currentTime >= PREVIEW_SECONDS - 0.05) {
      finishPreview();
      return;
    }
    updatePlayerTimeDom();
  });

  async function playItemById(identifier: string): Promise<void> {
    const item = itemRegistry.get(identifier) ?? service.index.get(identifier);
    if (!item) return;
    announceKey('common.loadingTracks');
    try {
      const res = await service.resolveTracks(item);
      if (res.status === 'ok' && res.tracks.length > 0) {
        playTrackNow(res.tracks[0], { queue: res.tracks, queueIndex: 0 });
      } else {
        showPlayerError(failureKey(res.reason, res.status));
      }
    } catch {
      showPlayerError('track.error');
    }
    renderIndexBar();
  }

  /* --------------------------- view rendering ------------------------ */

  function renderCurrentView(): HTMLElement {
    switch (state.view) {
      case 'search':
        return renderSearchView();
      case 'browse':
        return renderBrowseView();
      case 'mixes':
        return renderMixesView();
      case 'radio':
        return renderRadioView();
      case 'prompt':
        return renderPromptView();
      default:
        return renderHomeView();
    }
  }

  function focusSelector(key: string): string {
    return `[data-focus="${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"]`;
  }

  function renderMain(mode: 'restore' | 'heading' = 'restore'): void {
    const active = document.activeElement as HTMLElement | null;
    const hadFocus = Boolean(active && mainEl.contains(active));
    const focusKey = hadFocus && active ? active.getAttribute('data-focus') : null;
    mainEl.replaceChildren(renderCurrentView());
    renderIndexBar();
    if (state.view === 'search') renderSearchResults();
    if (state.view === 'prompt') renderPromptResults();
    if (mode === 'heading') {
      const heading = mainEl.querySelector<HTMLElement>('h2');
      heading?.focus({ preventScroll: true });
      return;
    }
    if (focusKey) {
      const target = mainEl.querySelector<HTMLElement>(focusSelector(focusKey));
      if (target) {
        target.focus({ preventScroll: true });
        return;
      }
    }
    if (hadFocus) mainEl.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  }

  function setView(view: DiscoverView): void {
    if (!VIEWS.includes(view)) return;
    state.view = view;
    renderChrome();
    renderMain('heading');
    window.scrollTo?.({ top: 0 });
    if (view === 'search') {
      const input = searchInput();
      if (input) input.focus({ preventScroll: true });
      if (state.search.query.trim().length >= 2 && !state.search.busy && !state.search.outcome && !state.search.lyrics) {
        void runSearch();
      }
    }
    if (view === 'radio') {
      if (!state.radio.seed && !state.radio.seedsLoaded) void loadSeeds();
      else if (state.radio.seeds && state.radio.seeds.status === 'error' && !state.radio.seedsLoaded) void loadSeeds();
      if (state.radio.seed && state.radio.result && !state.radio.preview.identifier) void ensurePreviewForCurrentCard();
    }
  }

  function setLanguage(lang: Language): void {
    if (lang !== 'en' && lang !== 'de') return;
    if (state.lang === lang) return;
    if (state.search.voice.listening) {
      voice.abort();
      state.search.voice.listening = false;
    }
    state.lang = lang;
    renderChrome();
    renderMain('restore');
    renderPlayerBar();
  }

  async function runEnsureIndex(force = false): Promise<void> {
    if (state.indexProgress) return;
    state.indexProgress = { done: 0, total: 0 };
    renderIndexBar();
    try {
      const res: EnsureIndexResult = await service.ensureIndex({
        force,
        onProgress: (progress) => {
          state.indexProgress = progress;
          renderIndexBar();
        },
      });
      state.indexProgress = null;
      state.indexPartialFailures = res.refreshed && res.failed > 0 ? res.failed : 0;
    } catch {
      state.indexProgress = null;
      state.indexPartialFailures = 0;
    }
    renderIndexBar();
  }

  /* ------------------------------ events ----------------------------- */

  function handleClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (!target) return;
    const el = target.closest<HTMLElement>('[data-action]');
    if (!el || !rootEl.contains(el)) return;
    const action = el.dataset.action ?? '';
    const id = el.dataset.id ?? '';
    switch (action) {
      case 'lang':
        setLanguage(el.dataset.lang === 'de' ? 'de' : 'en');
        break;
      case 'view':
        setView(el.dataset.view as DiscoverView);
        break;
      case 'play-item':
        void playItemById(id);
        break;
      case 'play-track': {
        const track = trackRegistry.get(el.dataset.trackId ?? '');
        if (track) playTrackNow(track, { queue: [track], queueIndex: 0 });
        break;
      }
      case 'radio-item': {
        const item = itemRegistry.get(id);
        if (item) void openRadioFor(item, { swipe: false });
        break;
      }
      case 'swipe-item': {
        const item = itemRegistry.get(id);
        if (item) void openRadioFor(item, { swipe: true });
        break;
      }
      case 'home-retry':
        void loadHome();
        break;
      case 'search-archive':
        void runSearch({ live: true });
        break;
      case 'search-retry':
        void runSearch();
        break;
      case 'search-mode':
        setSearchMode(el.dataset.mode === 'lyrics' ? 'lyrics' : 'catalog');
        break;
      case 'voice-toggle':
        toggleVoice();
        break;
      case 'browse-open': {
        const kind = el.dataset.kind as BrowseKind;
        if (kind && kind !== 'root' && id !== '') void openBrowse(kind, id);
        break;
      }
      case 'browse-back':
        state.browse = { kind: 'root', id: null, feed: null, busy: false };
        renderMain('heading');
        window.scrollTo?.({ top: 0 });
        break;
      case 'browse-retry':
        if (state.browse.kind !== 'root' && state.browse.id) void openBrowse(state.browse.kind, state.browse.id);
        break;
      case 'mix-build':
        void buildMix((el.dataset.mix ?? el.dataset.section ?? '') as MixId);
        break;
      case 'radio-seed': {
        const item = itemRegistry.get(id);
        if (item) void openRadioFor(item);
        break;
      }
      case 'radio-load-seeds':
        state.radio.seedsLoaded = false;
        state.radio.seeds = null;
        if (state.view === 'radio') renderMain('restore');
        void loadSeeds();
        break;
      case 'radio-other':
        stopPreviewIfPlaying();
        state.radio.seed = null;
        state.radio.result = null;
        state.radio.busy = false;
        state.radio.swipe = createSwipeState<CatalogItem>([]);
        state.radio.preview = { identifier: null, status: 'idle', track: null };
        renderMain('heading');
        if (!state.radio.seedsLoaded) void loadSeeds();
        else if (state.radio.seeds && state.radio.seeds.status === 'error') {
          state.radio.seedsLoaded = false;
          void loadSeeds();
        }
        break;
      case 'radio-play':
        void playRadioQueue();
        break;
      case 'swipe-keep':
        dispatchSwipe('keep');
        break;
      case 'swipe-skip':
        dispatchSwipe('skip');
        break;
      case 'swipe-undo':
        dispatchSwipe('undo');
        break;
      case 'swipe-preview':
        toggleSwipePreview();
        break;
      case 'prompt-example': {
        const text = tr(exampleKey(el.dataset.example ?? '1'));
        state.prompt.text = text;
        const textarea = mainEl.querySelector<HTMLTextAreaElement>('#ld-prompt-input');
        if (textarea) textarea.value = text;
        void runPrompt();
        break;
      }
      case 'prompt-retry':
        void runPrompt();
        break;
      case 'player-toggle':
        togglePlayer();
        break;
      case 'player-stop':
        stopPlayer();
        break;
      case 'player-next':
        playNext();
        break;
      default:
        break;
    }
  }

  function handleSubmit(event: Event): void {
    const form = event.target as HTMLFormElement | null;
    if (!form || !rootEl.contains(form)) return;
    if (form.id === 'ld-search-form') {
      event.preventDefault();
      debouncedSearch.cancel();
      const input = searchInput();
      if (input) state.search.query = input.value;
      void runSearch();
    } else if (form.id === 'ld-prompt-form') {
      event.preventDefault();
      const textarea = form.querySelector<HTMLTextAreaElement>('#ld-prompt-input');
      if (textarea) state.prompt.text = textarea.value;
      void runPrompt();
    }
  }

  rootEl.addEventListener('click', handleClick);
  rootEl.addEventListener('submit', handleSubmit);

  /* ----------------------------- bootstrap --------------------------- */

  renderChrome();
  renderMain('heading');
  renderPlayerBar();
  renderIndexBar();

  if (state.view === 'search') {
    const input = searchInput();
    if (input) input.focus({ preventScroll: true });
    if (state.search.query.trim().length >= 2) void runSearch();
  }
  if (state.view === 'radio' && !state.radio.seed) void loadSeeds();
  void loadHome();
  void runEnsureIndex();

  return {
    element: rootEl,
    service,
    setLanguage,
    setView,
    destroy(): void {
      debouncedSearch.cancel();
      voice.abort();
      try {
        audio.pause();
        audio.removeAttribute('src');
      } catch {
        /* ignore */
      }
      rootEl.removeEventListener('click', handleClick);
      rootEl.removeEventListener('submit', handleSubmit);
      rootEl.remove();
    },
  };
}
