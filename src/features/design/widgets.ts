/**
 * Twelve small glass widgets for the home page. Each widget is one
 * `<article class="lu-widget lu-glass">` so the core shell can place the board
 * anywhere, or pick single widgets out of the board with CSS.
 *
 * Playback state is local (a demo player) and is mirrored to the shell through
 * `lumen:player` events; the shell can push authoritative state back in with
 * `board.setPlayer()`.
 */

import { coverHtml, coverSvg, mosaicHtml } from './covers.ts';
import { DEMO_DATA, peakBucket, type DemoData, type Track } from './data.ts';
import { activeFocusKey, escapeHtml as esc, qs, qsa, restoreFocus } from './dom.ts';
import {
  emitLumenEvent,
  LUMEN_EVENTS,
  type LumenPlayerDetail,
  type LumenPlayDetail,
} from './events.ts';
import { icon, lumenMark } from './icons.ts';
import {
  formatClock,
  formatDayMonth,
  formatDuration,
  formatHoursMinutes,
  formatNumber,
  formatWeekdayDate,
  type MessageKey,
  type Translator,
} from './i18n.ts';
import {
  SLEEP_TIMER_OPTIONS,
  formatCountdown,
  idleSleepTimer,
  sleepTimerRemaining,
  startSleepTimer,
  stopSleepTimer,
  type SleepTimerState,
} from './sleep-timer.ts';
import type { DesignArea } from './controller.ts';

export type WidgetId =
  | 'now-playing'
  | 'recently-played'
  | 'favourite-playlist'
  | 'daily-mix'
  | 'song-of-the-day'
  | 'listening-time'
  | 'top-artist'
  | 'new-releases'
  | 'mood-buttons'
  | 'sleep-timer'
  | 'shuffle-all'
  | 'lock-screen';

/** Order chosen so the 12-column grid tiles with no gaps at every breakpoint. */
export const WIDGET_IDS: readonly WidgetId[] = [
  'now-playing',
  'lock-screen',
  'favourite-playlist',
  'listening-time',
  'recently-played',
  'song-of-the-day',
  'daily-mix',
  'new-releases',
  'mood-buttons',
  'top-artist',
  'sleep-timer',
  'shuffle-all',
];

export const WIDGET_TITLES: Record<WidgetId, MessageKey> = {
  'now-playing': 'w.nowPlaying',
  'recently-played': 'w.recentlyPlayed',
  'favourite-playlist': 'w.favourite',
  'daily-mix': 'w.dailyMix',
  'song-of-the-day': 'w.songOfDay',
  'listening-time': 'w.listening',
  'top-artist': 'w.topArtist',
  'new-releases': 'w.newReleases',
  'mood-buttons': 'w.mood',
  'sleep-timer': 'w.sleepTimer',
  'shuffle-all': 'w.shuffle',
  'lock-screen': 'w.lockScreen',
};

export interface PlayerState {
  trackId: string;
  playing: boolean;
  /** 0..1 */
  progress: number;
  liked: boolean;
}

export interface WidgetBoardOptions {
  data?: DemoData;
  player?: Partial<PlayerState>;
  /** Clock for the sleep timer, in milliseconds. Defaults to Date.now. */
  nowMs?: () => number;
}

export interface WidgetBoard {
  readonly player: PlayerState;
  readonly mood: string | null;
  readonly shuffleActive: boolean;
  setPlayer(patch: Partial<PlayerState>): void;
  destroy(): void;
}

interface Dragless {
  el: HTMLElement;
  area: DesignArea;
  data: DemoData;
  t: Translator;
}

function head(ctx: Dragless, id: WidgetId, aside = ''): string {
  const titleId = `lu-w-${id}-title`;
  return `<header class="lu-w__head"><h3 class="lu-w__title" id="${titleId}">${esc(ctx.t(WIDGET_TITLES[id]))}</h3>${aside}</header>`;
}

export function mountWidgetBoard(
  el: HTMLElement,
  area: DesignArea,
  options: WidgetBoardOptions = {},
): WidgetBoard {
  const data = options.data ?? DEMO_DATA;
  const nowMs = options.nowMs ?? (() => Date.now());
  el.classList.add('lu-app', 'lu-widgets-root');

  const fallbackTrackId = data.nowPlaying.trackId;
  const queue: string[] = Array.from(
    new Set([fallbackTrackId, ...data.recentlyPlayedIds, 'paper-lanterns']),
  ).filter((id) => Boolean(data.tracks[id]));

  let player: PlayerState = {
    trackId: data.tracks[fallbackTrackId] ? fallbackTrackId : queue[0],
    playing: true,
    progress: data.nowPlaying.progress,
    liked: data.nowPlaying.liked,
    ...(options.player ?? {}),
  };
  if (!data.tracks[player.trackId]) player.trackId = queue[0];

  let mood: string | null = null;
  let shuffleActive = false;
  let sleep: SleepTimerState = idleSleepTimer(30);
  let sleepDone = false;
  let sleepInterval: ReturnType<typeof setInterval> | null = null;

  const ctx = (): Dragless => ({ el, area, data, t: area.t });
  const currentTrack = (): Track => data.tracks[player.trackId] ?? data.tracks[queue[0]] ?? Object.values(data.tracks)[0];

  // -------------------------------------------------------------------------
  // Markup per widget
  // -------------------------------------------------------------------------

  function nowPlayingHtml(): string {
    const t = area.t;
    const track = currentTrack();
    const pct = Math.round(player.progress * 100);
    const likeLabel = player.liked ? t('w.unlike', { title: track.title }) : t('w.like', { title: track.title });
    const eq = `<span class="lu-eq" data-eq data-playing="${player.playing}" aria-hidden="true"><i></i><i></i><i></i><i></i></span>`;
    return (
      head(ctx(), 'now-playing', eq) +
      `<div class="lu-now">
        <div class="lu-now__art">
          <span class="lu-now__glow" aria-hidden="true"></span>
          ${coverHtml(track.cover, `now-${track.id}`)}
        </div>
        <div class="lu-now__meta">
          <p class="lu-now__title">${esc(track.title)}</p>
          <p class="lu-now__artist">${esc(track.artist)}</p>
          <p class="lu-w__sub">${esc(track.album)}</p>
          <div class="lu-progress" data-player-progress role="progressbar" aria-label="${esc(t('w.progressOf', { title: track.title }))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${esc(t('w.percentPlayed', { percent: pct }))}">
            <span class="lu-progress__fill" data-player-fill style="inline-size:${(player.progress * 100).toFixed(1)}%"></span>
          </div>
          <div class="lu-now__controls">
            <button type="button" class="lu-iconbtn lu-iconbtn--ghost" data-like data-focus-key="now-like" aria-pressed="${player.liked}" aria-label="${esc(likeLabel)}">${icon(player.liked ? 'heartFilled' : 'heart')}</button>
            <button type="button" class="lu-iconbtn lu-iconbtn--ghost" data-player="prev" data-focus-key="now-prev" aria-label="${esc(t('w.previous'))}">${icon('previous')}</button>
            <button type="button" class="lu-play lu-play--lg" data-player="toggle" data-player-primary data-focus-key="now-toggle" aria-label="${esc(player.playing ? t('w.pauseNamed', { title: track.title }) : t('w.playNamed', { title: track.title }))}">${icon(player.playing ? 'pause' : 'play')}</button>
            <button type="button" class="lu-iconbtn lu-iconbtn--ghost" data-player="next" data-focus-key="now-next" aria-label="${esc(t('w.next'))}">${icon('next')}</button>
          </div>
        </div>
      </div>`
    );
  }

  function recentlyPlayedHtml(): string {
    const t = area.t;
    const rows = data.recentlyPlayedIds
      .map((id) => data.tracks[id])
      .filter(Boolean)
      .map(
        (track) => `<li class="lu-row">
          <span class="lu-cover lu-cover--xs">${coverSvg(track.cover, `recent-${track.id}`)}</span>
          <span class="lu-row__meta">
            <span class="lu-row__title">${esc(track.title)}</span>
            <span class="lu-row__sub">${esc(track.artist)}</span>
          </span>
          <span class="lu-row__side" aria-hidden="true">${formatDuration(track.duration)}</span>
          <button type="button" class="lu-iconbtn lu-iconbtn--soft lu-iconbtn--sm" data-widget-play="track" data-id="${esc(track.id)}" data-focus-key="recent-${esc(track.id)}" aria-label="${esc(t('home.playTrack', { title: track.title, artist: track.artist }))}">${icon('play')}</button>
        </li>`,
      )
      .join('');
    return head(ctx(), 'recently-played') + `<ul class="lu-list">${rows}</ul>`;
  }

  function favouritePlaylistHtml(): string {
    const t = area.t;
    const playlist = data.playlists.find((p) => p.id === data.favouritePlaylistId) ?? data.playlists[0];
    if (!playlist) return head(ctx(), 'favourite-playlist');
    const name = playlist.name ?? t(playlist.nameKey);
    const [front, second, third] = playlist.covers;
    const aside = `<span class="lu-w__aside lu-w__aside--accent" aria-hidden="true">${icon('heartFilled')}</span>`;
    return (
      head(ctx(), 'favourite-playlist', aside) +
      `<div class="lu-fav">
        <div class="lu-fav__stack" aria-hidden="true">
          <span class="lu-cover lu-fav__card lu-fav__card--3">${coverSvg(third ?? front, `fav-${playlist.id}-2`)}</span>
          <span class="lu-cover lu-fav__card lu-fav__card--2">${coverSvg(second ?? front, `fav-${playlist.id}-1`)}</span>
          <span class="lu-cover lu-fav__card lu-fav__card--1">${coverSvg(front, `fav-${playlist.id}-0`)}</span>
        </div>
        <div class="lu-fav__meta">
          <p class="lu-fav__name">${esc(name)}</p>
          <p class="lu-meta-line"><span>${esc(t.plural('count.songs_other', playlist.count))}</span><span>${esc(formatHoursMinutes(playlist.minutes, area.language))}</span></p>
          <button type="button" class="lu-btn lu-btn--accent lu-btn--sm" data-widget-play="playlist" data-id="${esc(playlist.id)}" data-focus-key="fav-play" aria-label="${esc(t('home.playPlaylist', { name }))}">${icon('play')}<span>${esc(t('w.play'))}</span></button>
        </div>
      </div>`
    );
  }

  function dailyMixHtml(): string {
    const t = area.t;
    const mix = data.dailyMix;
    const name = t('made.dailyName', { n: mix.number });
    return (
      head(ctx(), 'daily-mix') +
      `<div class="lu-mix">
        <div class="lu-mix__art">${mosaicHtml(mix.covers, 'daily')}</div>
        <div class="lu-mix__meta">
          <p class="lu-mix__name">${esc(name)}</p>
          <p class="lu-w__sub lu-clamp-2">${esc(mix.artists)}</p>
          <button type="button" class="lu-btn lu-btn--soft lu-btn--sm" data-widget-play="mix" data-id="daily" data-focus-key="daily-play" aria-label="${esc(t('home.playMix', { name }))}">${icon('play')}<span>${esc(t('w.play'))}</span></button>
        </div>
      </div>`
    );
  }

  function songOfDayHtml(): string {
    const t = area.t;
    const track = data.tracks[data.songOfDayId];
    if (!track) return head(ctx(), 'song-of-the-day');
    const lines = (track.lyric ?? [track.title]).slice(0, 2);
    const aside = `<span class="lu-w__aside">${esc(formatDayMonth(area.now(), area.language))}</span>`;
    const quote = lines.map((line) => esc(line)).join('<br>');
    return (
      head(ctx(), 'song-of-the-day', aside) +
      `<blockquote class="lu-sotd__quote"><p>“${quote}…”</p></blockquote>
      <div class="lu-sotd__meta">
        <div class="lu-sotd__text">
          <p class="lu-row__title">${esc(track.title)}</p>
          <p class="lu-row__sub"><span>${esc(track.artist)}</span><span>${esc(track.album)}</span></p>
        </div>
        <button type="button" class="lu-play lu-play--md" data-widget-play="track" data-id="${esc(track.id)}" data-focus-key="sotd-play" aria-label="${esc(t('w.playNamed', { title: track.title }))}">${icon('play')}</button>
      </div>`
    );
  }

  function listeningTimeHtml(): string {
    const t = area.t;
    const { totalMinutes, goalMinutes, buckets } = data.listening;
    const max = Math.max(1, ...buckets);
    const peak = peakBucket(buckets);
    const pct = Math.min(100, Math.round((totalMinutes / goalMinutes) * 100));
    const peakTime = `${String(peak.hour).padStart(2, '0')}:00`;
    const bars = buckets
      .map((value, i) => {
        const height = value === 0 ? 4 : Math.max(8, Math.round((value / max) * 100));
        return `<span class="lu-bars__bar${i === peak.index ? ' is-peak' : ''}" data-zero="${value === 0}" style="--h:${height}%" aria-hidden="true"></span>`;
      })
      .join('');
    const axis = `<div class="lu-bars__axis" aria-hidden="true"><span>${esc(t('w.hourShort', { h: 0 }))}</span><span>${esc(t('w.hourShort', { h: 8 }))}</span><span>${esc(t('w.hourShort', { h: 16 }))}</span><span>${esc(t('w.hourShort', { h: 22 }))}</span></div>`;
    return (
      head(ctx(), 'listening-time') +
      `<div class="lu-listen">
        <p class="lu-listen__value"><span class="lu-listen__num">${esc(formatNumber(totalMinutes, area.language))}</span><span class="lu-listen__unit">${esc(t('unit.min'))}</span></p>
        <p class="lu-listen__goal">${totalMinutes >= goalMinutes ? `${esc(t('w.listeningReached'))} · ` : ''}${esc(t('w.listeningGoal', { goal: goalMinutes }))}</p>
        <div class="lu-progress" role="progressbar" aria-label="${esc(t('w.listeningOf', { total: totalMinutes, goal: goalMinutes }))}" aria-valuemin="0" aria-valuemax="${goalMinutes}" aria-valuenow="${totalMinutes}">
          <span class="lu-progress__fill" style="inline-size:${pct}%"></span>
        </div>
        <div class="lu-bars" role="img" aria-label="${esc(t('w.chartLabel', { n: peak.minutes, time: peakTime }))}">${bars}</div>
        ${axis}
      </div>`
    );
  }

  function topArtistHtml(): string {
    const t = area.t;
    const top = data.topArtist;
    return (
      head(ctx(), 'top-artist') +
      `<div class="lu-artist">
        <span class="lu-cover lu-cover--round lu-artist__art">${coverSvg(top.cover, 'top-artist')}</span>
        <div class="lu-artist__meta">
          <p class="lu-artist__name">${esc(top.name)}</p>
          <p class="lu-w__sub">${esc(t.plural('count.plays_other', top.plays))}</p>
          <span class="lu-chip lu-chip--static">${esc(t(top.genreKey))}</span>
        </div>
      </div>`
    );
  }

  function newReleasesHtml(): string {
    const t = area.t;
    const items = data.newReleaseAlbumIds
      .map((id) => data.albums.find((album) => album.id === id))
      .filter(Boolean)
      .map((album) => {
        if (!album) return '';
        const tag = album.releaseTag === 'out' ? t('w.outNow') : t('home.new');
        return `<li class="lu-rel">
          <span class="lu-cover lu-rel__art">${coverSvg(album.cover, `rel-${album.id}`)}
            <button type="button" class="lu-play lu-play--sm lu-rel__play" data-widget-play="album" data-id="${esc(album.id)}" data-focus-key="rel-${esc(album.id)}" aria-label="${esc(t('home.playAlbum', { title: album.title, artist: album.artist }))}">${icon('play')}</button>
          </span>
          <span class="lu-rel__title">${esc(album.title)}</span>
          <span class="lu-rel__artist">${esc(album.artist)}</span>
          <span class="lu-tag lu-tag--soft">${esc(tag)}</span>
        </li>`;
      })
      .join('');
    return head(ctx(), 'new-releases') + `<ul class="lu-rel-rail">${items}</ul>`;
  }

  function moodButtonsHtml(): string {
    const t = area.t;
    const activeDef = data.moods.find((m) => m.id === mood);
    const status = activeDef ? t('w.moodActive', { mood: t(activeDef.labelKey) }) : t('w.moodIdle');
    const chips = data.moods
      .map(
        (m) => `<button type="button" class="lu-mood" data-mood="${esc(m.id)}" data-focus-key="mood-${esc(m.id)}" aria-pressed="${mood === m.id}">${icon(m.icon)}<span>${esc(t(m.labelKey))}</span></button>`,
      )
      .join('');
    return (
      head(ctx(), 'mood-buttons') +
      `<p class="lu-w__sub lu-mood__status" data-mood-status aria-live="polite">${esc(status)}</p>
      <div class="lu-moods" role="group" aria-label="${esc(t('w.mood'))}">${chips}</div>`
    );
  }

  function shuffleHtml(): string {
    const t = area.t;
    const count = formatNumber(data.profile.libraryCount, area.language);
    const status = shuffleActive ? t('w.shuffleOn', { count }) : t('w.libraryMeta', { count });
    return (
      head(ctx(), 'shuffle-all') +
      `<div class="lu-shuffle">
        <button type="button" class="lu-shuffle__btn" data-shuffle data-focus-key="shuffle" aria-pressed="${shuffleActive}">
          <span class="lu-shuffle__glyph" aria-hidden="true">${icon('shuffle')}</span>
          <span class="lu-shuffle__text"><span class="lu-shuffle__label">${esc(t('w.shuffleAll'))}</span><span class="lu-shuffle__meta">${esc(t.plural('count.songs_other', data.profile.libraryCount))}</span></span>
          <span class="lu-shuffle__state" aria-hidden="true">${icon(shuffleActive ? 'check' : 'play')}</span>
        </button>
        <p class="lu-w__sub" data-shuffle-status aria-live="polite">${esc(status)}</p>
      </div>`
    );
  }

  function sleepRunning(): boolean {
    return sleep.endsAt !== null && !sleepDone;
  }

  function sleepHtml(): string {
    const t = area.t;
    const running = sleepRunning();
    const remaining = sleepTimerRemaining(sleep, nowMs());
    const stateName = running ? 'running' : sleepDone ? 'finished' : 'idle';
    const status = running
      ? t('w.sleepRunning', { time: formatCountdown(remaining) })
      : sleepDone
        ? t('w.sleepFinished')
        : t('w.sleepIdle');
    const options = SLEEP_TIMER_OPTIONS.map(
      (m) => `<button type="button" class="lu-seg__btn" data-sleep-min="${m}" data-focus-key="sleep-min-${m}" aria-pressed="${sleep.minutes === m}" ${running ? 'disabled' : ''}>${esc(t('w.sleepMinutes', { n: m }))}</button>`,
    ).join('');
    const aside = `<span class="lu-w__aside" aria-hidden="true">${icon('moon')}</span>`;
    const action = running
      ? `<button type="button" class="lu-btn lu-btn--soft" data-sleep-action="stop" data-focus-key="sleep-action">${icon('stop')}<span>${esc(t('w.sleepStop'))}</span></button>`
      : `<button type="button" class="lu-btn lu-btn--accent" data-sleep-action="start" data-focus-key="sleep-action">${icon('clock')}<span>${esc(t('w.sleepStart'))}</span></button>`;
    return (
      head(ctx(), 'sleep-timer', aside) +
      `<div class="lu-sleep" data-sleep-widget data-state="${stateName}">
        <div class="lu-seg" role="group" aria-label="${esc(t('w.sleepLength'))}">${options}</div>
        <p class="lu-sleep__status" data-sleep-status aria-live="polite">${esc(status)}</p>
        <div class="lu-sleep__actions">${action}</div>
      </div>`
    );
  }

  function lockScreenHtml(): string {
    const t = area.t;
    const track = currentTrack();
    const pct = Math.round(player.progress * 100);
    const now = area.now();
    const aside = `<span class="lu-w__aside" aria-hidden="true">${icon('lock')}</span>`;
    return (
      head(ctx(), 'lock-screen', aside) +
      `<div class="lu-lock" data-playing="${player.playing}">
        <div class="lu-lock__top">
          <span class="lu-lock__time">${esc(formatClock(now, area.language))}</span>
          <span class="lu-lock__date">${esc(formatWeekdayDate(now, area.language))}</span>
        </div>
        <div class="lu-lock__art">${coverHtml(track.cover, `lock-${track.id}`)}</div>
        <div class="lu-lock__meta">
          <span class="lu-lock__title">${esc(track.title)}</span>
          <span class="lu-lock__artist">${esc(track.artist)}</span>
        </div>
        <div class="lu-progress lu-progress--lock" data-player-progress role="progressbar" aria-label="${esc(t('w.progressOf', { title: track.title }))}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-valuetext="${esc(t('w.percentPlayed', { percent: pct }))}">
          <span class="lu-progress__fill" data-player-fill style="inline-size:${(player.progress * 100).toFixed(1)}%"></span>
        </div>
        <div class="lu-lock__controls">
          <button type="button" class="lu-iconbtn lu-iconbtn--glass" data-player="prev" data-focus-key="lock-prev" aria-label="${esc(t('w.previous'))}">${icon('previous')}</button>
          <button type="button" class="lu-play lu-play--md lu-play--glass" data-player="toggle" data-player-primary data-focus-key="lock-toggle" aria-label="${esc(player.playing ? t('w.pauseNamed', { title: track.title }) : t('w.playNamed', { title: track.title }))}">${icon(player.playing ? 'pause' : 'play')}</button>
          <button type="button" class="lu-iconbtn lu-iconbtn--glass" data-player="next" data-focus-key="lock-next" aria-label="${esc(t('w.next'))}">${icon('next')}</button>
        </div>
        <div class="lu-lock__brand" aria-hidden="true">${lumenMark()}<span>Lumen</span></div>
      </div>`
    );
  }

  function widgetHtml(id: WidgetId): string {
    switch (id) {
      case 'now-playing':
        return nowPlayingHtml();
      case 'recently-played':
        return recentlyPlayedHtml();
      case 'favourite-playlist':
        return favouritePlaylistHtml();
      case 'daily-mix':
        return dailyMixHtml();
      case 'song-of-the-day':
        return songOfDayHtml();
      case 'listening-time':
        return listeningTimeHtml();
      case 'top-artist':
        return topArtistHtml();
      case 'new-releases':
        return newReleasesHtml();
      case 'mood-buttons':
        return moodButtonsHtml();
      case 'sleep-timer':
        return sleepHtml();
      case 'shuffle-all':
        return shuffleHtml();
      case 'lock-screen':
      default:
        return lockScreenHtml();
    }
  }

  // -------------------------------------------------------------------------
  // Mount + re-render
  // -------------------------------------------------------------------------

  el.innerHTML = `<div class="lu-board" data-board>${WIDGET_IDS.map(
    (id) =>
      `<article class="lu-widget lu-glass" data-widget="${id}" aria-labelledby="lu-w-${id}-title">${widgetHtml(id)}</article>`,
  ).join('')}</div>`;

  function renderAll(): void {
    const key = activeFocusKey(el);
    WIDGET_IDS.forEach((id) => {
      const node = qs<HTMLElement>(el, `[data-widget="${id}"]`);
      if (node) node.innerHTML = widgetHtml(id);
    });
    restoreFocus(el, key);
  }

  function renderWidget(id: WidgetId, focusKey?: string | null): void {
    const node = qs<HTMLElement>(el, `[data-widget="${id}"]`);
    if (!node) return;
    const key = focusKey === undefined ? activeFocusKey(el) : focusKey;
    node.innerHTML = widgetHtml(id);
    restoreFocus(el, key);
  }

  function syncPlayerDom(): void {
    const t = area.t;
    const track = currentTrack();
    const pct = Math.round(player.progress * 100);
    qsa<HTMLElement>(el, '[data-player-primary]').forEach((btn) => {
      btn.innerHTML = icon(player.playing ? 'pause' : 'play');
      btn.setAttribute(
        'aria-label',
        player.playing ? t('w.pauseNamed', { title: track.title }) : t('w.playNamed', { title: track.title }),
      );
    });
    qsa<HTMLElement>(el, '[data-player-progress]').forEach((bar) => {
      bar.setAttribute('aria-label', t('w.progressOf', { title: track.title }));
      bar.setAttribute('aria-valuenow', String(pct));
      bar.setAttribute('aria-valuetext', t('w.percentPlayed', { percent: pct }));
      const fill = qs<HTMLElement>(bar, '[data-player-fill]');
      if (fill) fill.style.inlineSize = `${(player.progress * 100).toFixed(1)}%`;
    });
    qsa<HTMLElement>(el, '[data-eq]').forEach((eq) => eq.setAttribute('data-playing', String(player.playing)));
    const like = qs<HTMLElement>(el, '[data-like]');
    if (like) {
      like.setAttribute('aria-pressed', String(player.liked));
      like.setAttribute('aria-label', player.liked ? t('w.unlike', { title: track.title }) : t('w.like', { title: track.title }));
      like.innerHTML = icon(player.liked ? 'heartFilled' : 'heart');
    }
    const lock = qs<HTMLElement>(el, '[data-widget="lock-screen"] .lu-lock');
    if (lock) lock.setAttribute('data-playing', String(player.playing));
  }

  // -------------------------------------------------------------------------
  // Sleep timer
  // -------------------------------------------------------------------------

  function clearSleepInterval(): void {
    if (sleepInterval !== null) {
      clearInterval(sleepInterval);
      sleepInterval = null;
    }
  }

  function tickSleep(): void {
    if (sleep.endsAt === null || sleepDone) {
      clearSleepInterval();
      return;
    }
    const remaining = sleepTimerRemaining(sleep, nowMs());
    if (remaining <= 0) {
      clearSleepInterval();
      sleepDone = true;
      sleep = stopSleepTimer(sleep);
      renderWidget('sleep-timer');
      area.announce(area.t('w.sleepFinished'));
      area.pulse('done');
      emitLumenEvent(el, LUMEN_EVENTS.sleep, { state: 'finished', minutes: sleep.minutes });
      return;
    }
    const status = qs<HTMLElement>(el, '[data-sleep-status]');
    if (status) status.textContent = area.t('w.sleepRunning', { time: formatCountdown(remaining) });
  }

  function ensureSleepInterval(): void {
    clearSleepInterval();
    sleepInterval = setInterval(tickSleep, 250);
  }

  // -------------------------------------------------------------------------
  // Events
  // -------------------------------------------------------------------------

  function playerDetail(source: 'now-playing' | 'lock-screen'): LumenPlayerDetail {
    return {
      action: 'toggle',
      trackId: player.trackId,
      playing: player.playing,
      liked: player.liked,
      progress: player.progress,
      source,
    };
  }

  function handlePlayerControl(btn: HTMLElement): void {
    const action = btn.dataset.player as 'toggle' | 'next' | 'prev';
    const widget = btn.closest<HTMLElement>('[data-widget]')?.dataset.widget;
    const source = widget === 'lock-screen' ? 'lock-screen' : 'now-playing';
    const focusKey = btn.getAttribute('data-focus-key');
    if (action === 'toggle') {
      player = { ...player, playing: !player.playing };
      area.pulse('press');
      syncPlayerDom();
      emitLumenEvent(el, LUMEN_EVENTS.player, { ...playerDetail(source), action: 'toggle' });
      return;
    }
    const index = Math.max(0, queue.indexOf(player.trackId));
    const step = action === 'next' ? 1 : -1;
    const nextIndex = (index + step + queue.length) % queue.length;
    player = { ...player, trackId: queue[nextIndex], progress: 0, playing: true, liked: false };
    area.pulse('press');
    renderWidget('now-playing', source === 'now-playing' ? focusKey : undefined);
    renderWidget('lock-screen', source === 'lock-screen' ? focusKey : undefined);
    const track = currentTrack();
    area.announce(area.t('w.playbackStatus', { title: track.title, artist: track.artist }));
    emitLumenEvent(el, LUMEN_EVENTS.player, { ...playerDetail(source), action });
  }

  function handleWidgetPlay(btn: HTMLElement): void {
    const kind = (btn.dataset.widgetPlay ?? 'track') as LumenPlayDetail['kind'];
    const id = btn.dataset.id ?? '';
    const detail: LumenPlayDetail = { kind, id, source: 'widgets' };
    if (kind === 'track') {
      const track = data.tracks[id];
      if (track) {
        detail.title = track.title;
        detail.trackId = track.id;
      }
    } else if (kind === 'album') {
      const album = data.albums.find((a) => a.id === id);
      if (album) {
        detail.title = album.title;
        detail.trackId = album.trackId;
      }
    } else if (kind === 'playlist') {
      const playlist = data.playlists.find((p) => p.id === id);
      if (playlist) detail.title = playlist.name ?? area.t(playlist.nameKey);
    } else if (kind === 'mix') {
      detail.title = area.t('made.dailyName', { n: data.dailyMix.number });
    }
    area.pulse('tap');
    emitLumenEvent(el, LUMEN_EVENTS.play, detail);
  }

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const playerBtn = target.closest<HTMLElement>('[data-player]');
    if (playerBtn && el.contains(playerBtn)) {
      handlePlayerControl(playerBtn);
      return;
    }
    const likeBtn = target.closest<HTMLElement>('[data-like]');
    if (likeBtn && el.contains(likeBtn)) {
      player = { ...player, liked: !player.liked };
      area.pulse('tap');
      syncPlayerDom();
      const title = currentTrack().title;
      area.announce(area.t(player.liked ? 'w.liked' : 'w.unliked', { title }));
      emitLumenEvent(el, LUMEN_EVENTS.player, {
        action: 'like',
        trackId: player.trackId,
        playing: player.playing,
        liked: player.liked,
        progress: player.progress,
        source: 'now-playing',
      });
      return;
    }
    const playBtn = target.closest<HTMLElement>('[data-widget-play]');
    if (playBtn && el.contains(playBtn)) {
      handleWidgetPlay(playBtn);
      return;
    }
    const moodBtn = target.closest<HTMLElement>('[data-mood]');
    if (moodBtn && el.contains(moodBtn)) {
      const id = moodBtn.dataset.mood ?? null;
      mood = mood === id ? null : id;
      qsa<HTMLElement>(el, '[data-mood]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mood === mood)));
      const status = qs<HTMLElement>(el, '[data-mood-status]');
      const def = data.moods.find((m) => m.id === mood);
      if (status) status.textContent = def ? area.t('w.moodActive', { mood: area.t(def.labelKey) }) : area.t('w.moodIdle');
      area.pulse('tap');
      emitLumenEvent(el, LUMEN_EVENTS.mood, { mood });
      return;
    }
    const shuffleBtn = target.closest<HTMLElement>('[data-shuffle]');
    if (shuffleBtn && el.contains(shuffleBtn)) {
      shuffleActive = !shuffleActive;
      shuffleBtn.setAttribute('aria-pressed', String(shuffleActive));
      const state = qs<HTMLElement>(shuffleBtn, '.lu-shuffle__state');
      if (state) state.innerHTML = icon(shuffleActive ? 'check' : 'play');
      const count = formatNumber(data.profile.libraryCount, area.language);
      const text = shuffleActive
        ? area.t('w.shuffleOn', { count })
        : area.t('w.libraryMeta', { count });
      const status = qs<HTMLElement>(el, '[data-shuffle-status]');
      if (status) status.textContent = text;
      area.pulse('press');
      area.announce(text);
      emitLumenEvent(el, LUMEN_EVENTS.shuffle, { active: shuffleActive, count: data.profile.libraryCount });
      return;
    }
    const sleepMin = target.closest<HTMLElement>('[data-sleep-min]');
    if (sleepMin && el.contains(sleepMin)) {
      if (sleepRunning() || sleepMin.hasAttribute('disabled')) return;
      const minutes = Number(sleepMin.dataset.sleepMin);
      sleep = idleSleepTimer(Number.isFinite(minutes) ? minutes : 30);
      sleepDone = false;
      qsa<HTMLElement>(el, '[data-sleep-min]').forEach((b) =>
        b.setAttribute('aria-pressed', String(Number(b.dataset.sleepMin) === sleep.minutes)),
      );
      const status = qs<HTMLElement>(el, '[data-sleep-status]');
      if (status) status.textContent = area.t('w.sleepIdle');
      area.pulse('tap');
      return;
    }
    const sleepAction = target.closest<HTMLElement>('[data-sleep-action]');
    if (sleepAction && el.contains(sleepAction)) {
      const action = sleepAction.dataset.sleepAction;
      const key = sleepAction.getAttribute('data-focus-key');
      if (action === 'start') {
        sleep = startSleepTimer(sleep.minutes, nowMs());
        sleepDone = false;
        ensureSleepInterval();
        renderWidget('sleep-timer', key);
        area.pulse('press');
        area.announce(area.t('w.sleepStarted', { n: sleep.minutes }));
        emitLumenEvent(el, LUMEN_EVENTS.sleep, { state: 'started', minutes: sleep.minutes });
      } else if (action === 'stop') {
        clearSleepInterval();
        sleep = stopSleepTimer(sleep);
        sleepDone = false;
        renderWidget('sleep-timer', key);
        area.pulse('tap');
        area.announce(area.t('w.sleepStopped'));
        emitLumenEvent(el, LUMEN_EVENTS.sleep, { state: 'stopped', minutes: sleep.minutes });
      }
    }
  };

  el.addEventListener('click', onClick);

  const unsubscribe = area.subscribe((change) => {
    if (change.reason.split(',').includes('language')) {
      renderAll();
    }
  });

  const board: WidgetBoard = {
    get player() {
      return { ...player };
    },
    get mood() {
      return mood;
    },
    get shuffleActive() {
      return shuffleActive;
    },
    setPlayer(patch: Partial<PlayerState>): void {
      const previousTrack = player.trackId;
      const next: PlayerState = { ...player, ...patch };
      if (typeof next.progress === 'number') next.progress = Math.max(0, Math.min(1, next.progress));
      if (!data.tracks[next.trackId]) next.trackId = previousTrack;
      player = next;
      if (player.trackId !== previousTrack) {
        renderWidget('now-playing');
        renderWidget('lock-screen');
      } else {
        syncPlayerDom();
      }
    },
    destroy(): void {
      clearSleepInterval();
      unsubscribe();
      el.removeEventListener('click', onClick);
    },
  };
  return board;
}
