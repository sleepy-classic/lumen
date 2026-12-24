/**
 * Wires the design area's lumen:* events to the real shell player, library
 * and router. Home shelves and the twelve widgets emit these; there is still
 * only one player in the app (the shell's module-backed player).
 */

import { albumTracks, mixMap, tracks as catalogTracks } from './catalog';
import { getActiveBoard, getDesignArea } from './design';
import * as library from './library';
import { player } from './player';
import { navigate } from './router';
import * as store from './store';
import { showToast } from './ui';
import { translate } from './i18n';
import { LUMEN_EVENTS } from '../features/design/events.ts';
import type {
  LumenNavigateDetail,
  LumenPlayerDetail,
  LumenPlayDetail,
  LumenShareDetail,
  LumenShuffleDetail,
  LumenSleepDetail,
} from '../features/design/events.ts';

const MIX_ALIASES: Record<string, string> = {
  morning: 'first-light',
  focus: 'focus-field',
  kitchen: 'beats-and-dust',
  sunday: 'golden-hour',
};

const MOOD_MIX: Record<string, string> = {
  focus: 'focus-field',
  move: 'beats-and-dust',
  unwind: 'late-night-glass',
  spark: 'after-hours',
};

const NAV_TARGETS: Record<string, string> = {
  continue: '/library?tab=recent',
  made: '/for-you',
  trending: '/discover',
  recent: '/library?tab=recent',
  pinned: '/library?tab=playlists',
};

function nothingToPlay(): void {
  const area = getDesignArea();
  showToast(translate(store.getState().settings.lang, 'designNothingToPlay'));
  area.announce(translate(store.getState().settings.lang, 'designNothingToPlay'));
}

/** Makes sure the track can be resolved by the shell player (catalog, cache or local). */
function ensurePlayable(id: string): boolean {
  if (!id) return false;
  if (store.resolveTrack(id)) return true;
  const lt = library.getTrack(id);
  if (!lt) return false;
  const shell = library.toShellTrack(lt);
  if (!shell) return false;
  store.cacheTrack(shell);
  return true;
}

function start(ids: string[], source: string, sourceId: string, opts: { shuffle?: boolean } = {}): void {
  const clean = [...new Set(ids)].filter(ensurePlayable);
  if (!clean.length) {
    nothingToPlay();
    return;
  }
  player.playContext(clean, 0, source, sourceId, opts);
  syncDesignBoard();
  window.setTimeout(syncDesignBoard, 60);
}

export function syncDesignBoard(): void {
  const board = getActiveBoard();
  if (!board) return;
  const snap = player.getSnapshot();
  if (!snap.currentId) return;
  const shellTrack = store.resolveTrack(snap.currentId);
  if (!shellTrack) return;
  const duration = player.getDuration() || shellTrack.duration || 1;
  const progress = Math.max(0, Math.min(1, player.getPosition() / duration));
  board.setPlayer({
    trackId: snap.currentId,
    playing: snap.playing,
    progress,
    liked: library.isLiked(snap.currentId),
  });
}

function idsForPlay(detail: LumenPlayDetail): { ids: string[]; source: string; sourceId: string; shuffle?: boolean } {
  const { kind, id } = detail;
  if (kind === 'track') {
    return { ids: [detail.trackId ?? id], source: 'home', sourceId: id };
  }
  if (kind === 'album') {
    const ids = albumTracks.get(id)?.map((t) => t.id) ?? [];
    return { ids, source: 'album', sourceId: id };
  }
  if (kind === 'mix') {
    if (id === 'daily') {
      const summary = library.getHomeSummary();
      const daily = summary?.dailyMixes?.[0]?.tracks.map((t) => t.id) ?? [];
      const ids = daily.length ? daily : (mixMap.get('after-hours')?.trackIds ?? []);
      return { ids, source: 'mix', sourceId: 'daily' };
    }
    const shellId = MIX_ALIASES[id] ?? id;
    return { ids: mixMap.get(shellId)?.trackIds ?? [], source: 'mix', sourceId: shellId };
  }
  if (kind === 'playlist') {
    if (id === 'liked') {
      return { ids: library.listLiked().map((t) => t.id), source: 'likes', sourceId: 'liked' };
    }
    return { ids: library.getPlaylistTracks(id).map((t) => t.id), source: 'playlist', sourceId: id };
  }
  /* continue */
  return { ids: detail.trackId ? [detail.trackId] : [], source: 'recent', sourceId: id };
}

export function installDesignEvents(): () => void {
  const onPlay = (event: Event): void => {
    const detail = (event as CustomEvent<LumenPlayDetail>).detail;
    if (!detail) return;
    const target = idsForPlay(detail);
    start(target.ids, target.source, target.sourceId, target.shuffle ? { shuffle: true } : {});
  };

  const onPlayer = (event: Event): void => {
    const detail = (event as CustomEvent<LumenPlayerDetail>).detail;
    if (!detail) return;
    const snap = player.getSnapshot();
    if (detail.action === 'like') {
      const lt = library.getTrack(detail.trackId);
      if (!lt) return;
      const shell = library.toShellTrack(lt);
      if (!shell) return;
      void library.toggleLike(shell).then((liked) => {
        const board = getActiveBoard();
        if (board && board.player.trackId === detail.trackId) board.setPlayer({ liked });
        syncDesignBoard();
      });
      return;
    }
    if (detail.action === 'toggle') {
      if (snap.currentId) {
        player.toggle();
      } else {
        const board = getActiveBoard();
        const id = detail.trackId || board?.player.trackId || '';
        start([id], 'design', id);
        return;
      }
      syncDesignBoard();
      return;
    }
    if (detail.action === 'next' || detail.action === 'prev') {
      if (snap.currentId && snap.queueLen > 0) {
        if (detail.action === 'next') player.next();
        else player.prev();
        syncDesignBoard();
        window.setTimeout(syncDesignBoard, 80);
      } else {
        const board = getActiveBoard();
        const id = detail.trackId || board?.player.trackId || '';
        start([id], 'design', id);
      }
    }
  };

  const onSleep = (event: Event): void => {
    const detail = (event as CustomEvent<LumenSleepDetail>).detail;
    if (!detail) return;
    if (detail.state === 'started' && typeof detail.minutes === 'number') {
      player.setSleepTimer(detail.minutes);
    } else if (detail.state === 'stopped') {
      player.setSleepTimer(null);
    } else if (detail.state === 'finished') {
      player.pause();
      player.setSleepTimer(null);
    }
  };

  const onShuffle = (event: Event): void => {
    const detail = (event as CustomEvent<LumenShuffleDetail>).detail;
    if (!detail) return;
    if (!detail.active) {
      player.updateAudioSettings({ shuffle: false });
      return;
    }
    const all = library.toShellTracks(library.listTracks({ query: { explicit: 'include' } }));
    if (all.length) store.cacheTracks(all);
    const ids = all.length ? all.map((t) => t.id) : catalogTracks.map((t) => t.id);
    start(ids, 'shuffle', 'all', { shuffle: true });
  };

  const onMood = (event: Event): void => {
    const detail = (event as CustomEvent<{ mood: string | null }>).detail;
    if (!detail?.mood) return;
    const shellId = MOOD_MIX[detail.mood];
    if (!shellId) return;
    const ids = mixMap.get(shellId)?.trackIds ?? [];
    start(ids, 'mood', detail.mood, { shuffle: true });
  };

  const onNavigate = (event: Event): void => {
    const detail = (event as CustomEvent<LumenNavigateDetail>).detail;
    if (!detail) return;
    const to = (detail.section && NAV_TARGETS[detail.section]) || '/library';
    navigate(to);
  };

  const onShare = (event: Event): void => {
    const detail = (event as CustomEvent<LumenShareDetail>).detail;
    if (!detail) return;
    showToast(getDesignArea().t('share.saved', { file: detail.file }));
  };

  const handlers: Array<[string, EventListener]> = [
    [LUMEN_EVENTS.play, onPlay],
    [LUMEN_EVENTS.player, onPlayer],
    [LUMEN_EVENTS.sleep, onSleep],
    [LUMEN_EVENTS.shuffle, onShuffle],
    [LUMEN_EVENTS.mood, onMood],
    [LUMEN_EVENTS.navigate, onNavigate],
    [LUMEN_EVENTS.share, onShare],
  ];
  for (const [name, handler] of handlers) document.addEventListener(name, handler);
  return () => {
    for (const [name, handler] of handlers) document.removeEventListener(name, handler);
  };
}
