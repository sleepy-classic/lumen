import { useEffect, useRef, useState } from 'react';
import { LiveSearchPanel } from '../components/Live';
import { loadShows } from '../lib/shows';
import { useT } from '../lib/i18n';
import { navigate, useRoute } from '../lib/router';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { showToast } from '../lib/ui';
import type { Track as ShellTrack } from '../lib/types';
import type {
  CatalogItem,
  DiscoverHandle,
  DiscoverService,
  DiscoverView,
  StringKey,
  Track as DiscoverTrack,
  TrackResolution,
} from '../features/discover';

type BrowseKind = 'genre' | 'mood' | 'collection' | 'country';
type DiscoverModule = typeof import('../features/discover');

let shared: { mod: DiscoverModule; service: DiscoverService } | null = null;
let loading: Promise<{ mod: DiscoverModule; service: DiscoverService }> | null = null;

function loadModule(): Promise<{ mod: DiscoverModule; service: DiscoverService }> {
  if (shared) return Promise.resolve(shared);
  if (!loading) {
    loading = import('../features/discover').then((mod) => {
      const service = new mod.DiscoverService({ rows: 24, maxIndexItems: 1200, timeoutMs: 12000 });
      shared = { mod, service };
      return shared;
    });
  }
  return loading;
}

function viewPath(view: DiscoverView): string {
  switch (view) {
    case 'search':
      return '/search';
    case 'browse':
      return '/discover/browse';
    case 'mixes':
      return '/discover/mixes';
    case 'radio':
      return '/discover/radio';
    case 'prompt':
      return '/discover/prompt';
    default:
      return '/discover';
  }
}

function samePath(pathname: string, target: string): boolean {
  try {
    return decodeURIComponent(pathname) === target;
  } catch {
    return pathname === target;
  }
}

function moduleToast(key: string, params?: Record<string, string | number>): void {
  if (!shared) return;
  showToast(shared.mod.t(store.getState().settings.lang, key as StringKey, params));
}

function shellTrack(track: DiscoverTrack, item: CatalogItem | null): ShellTrack {
  const artist = track.artist || item?.creator || 'Unknown artist';
  const year = item?.date ? Number(item.date.slice(0, 4)) || undefined : undefined;
  return {
    id: `disc:${track.id}`,
    title: track.title || track.fileName,
    artist,
    albumArtist: artist,
    album: track.album || item?.title || 'Internet Archive',
    albumId: `disc:${track.identifier}`,
    genre: item?.subjects[0] || 'Archive',
    year,
    trackNo: Number(track.trackNumber) || 0,
    duration: track.durationSec ?? 0,
    size: track.sizeBytes ?? 0,
    src: track.url,
    license: {
      code: track.license.name,
      name: track.license.name,
      url: track.license.url,
    },
    cover: '',
    sourceUrl: `https://archive.org/details/${encodeURIComponent(track.identifier)}`,
    source: 'archive',
  };
}

function failureMessage(res: TrackResolution): string {
  const reason = res.reason || '';
  if (reason === 'license') return 'track.licence';
  if (reason === 'no-mp3') return 'track.noMp3';
  if (reason === 'not-found') return 'track.notFound';
  if (reason === 'invalid') return 'track.invalid';
  return res.status === 'error' ? 'track.error' : 'track.notFound';
}

/** Re-checks the module licence allow-list and hands the tracks to the single shell player. */
function playResolved(tracks: DiscoverTrack[], startTrackId: string | null, item: CatalogItem | null, identifier: string): void {
  if (!shared) return;
  const { mod } = shared;
  const allowed = tracks.filter((track) => mod.isAllowedLicense(track.license.url));
  if (allowed.length === 0) {
    moduleToast('track.licence');
    return;
  }
  let start = 0;
  if (startTrackId) {
    const idx = allowed.findIndex((track) => track.id === startTrackId);
    if (idx >= 0) start = idx;
  }
  const shells = allowed.map((track) => shellTrack(track, item));
  store.cacheTracks(shells);
  const ids = shells.map((track) => track.id);
  player.playContext(ids, start, 'discover', identifier);
}

const inFlight = new Set<string>();

async function playIdentifier(identifier: string, trackId?: string): Promise<void> {
  if (!shared || !identifier || inFlight.has(`id:${identifier}`)) return;
  inFlight.add(`id:${identifier}`);
  moduleToast('common.loadingTracks');
  try {
    const res = await shared.service.resolveTracks(identifier, { force: true });
    if (res.status === 'ok' && res.tracks.length > 0) {
      playResolved(res.tracks, trackId ?? null, res.item, identifier);
    } else {
      moduleToast(failureMessage(res));
    }
  } catch {
    moduleToast('track.error');
  } finally {
    inFlight.delete(`id:${identifier}`);
  }
}

async function playRadioQueue(identifiers: string[]): Promise<void> {
  if (!shared || inFlight.has('radio')) return;
  const batch = identifiers.filter(Boolean).slice(0, 10);
  if (batch.length === 0) return;
  inFlight.add('radio');
  moduleToast('common.loadingTracks');
  try {
    const { mod, service } = shared;
    const results: Array<{ track: DiscoverTrack; item: CatalogItem | null } | null> = [];
    for (let i = 0; i < batch.length; i += 4) {
      const chunk = batch.slice(i, i + 4);
      const done = await Promise.all(
        chunk.map(async (id) => {
          try {
            const res = await service.resolveTracks(id, { force: true });
            if (res.status !== 'ok') return null;
            const track = res.tracks.find((tr) => mod.isAllowedLicense(tr.license.url));
            return track ? { track, item: res.item } : null;
          } catch {
            return null;
          }
        }),
      );
      results.push(...done);
    }
    const playable = results.filter((entry): entry is { track: DiscoverTrack; item: CatalogItem | null } => entry !== null);
    if (playable.length === 0) {
      moduleToast('radio.queueEmpty');
      return;
    }
    const shells = playable.map((entry) => shellTrack(entry.track, entry.item));
    store.cacheTracks(shells);
    player.playContext(
      shells.map((track) => track.id),
      0,
      'discover-radio',
      batch[0],
    );
    const skipped = batch.length - playable.length;
    if (skipped > 0 && shared) {
      showToast(
        shared.mod.t(store.getState().settings.lang, 'radio.queueStarted', {
          playable: playable.length,
          total: batch.length,
          skipped,
        }),
      );
    }
  } catch {
    moduleToast('track.error');
  } finally {
    inFlight.delete('radio');
  }
}

export function DiscoverPage({ view, browseKind, browseId }: { view: DiscoverView; browseKind?: BrowseKind; browseId?: string }) {
  const { t } = useT();
  const route = useRoute();
  const lang = store.useStore((s) => s.settings.lang);
  const containerRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<DiscoverHandle | null>(null);
  const langRef = useRef(lang);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const initialQuery = new URLSearchParams(route.search).get('q') || '';
  const [liveQuery, setLiveQuery] = useState(initialQuery);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  useEffect(() => {
    if (view === 'search') {
      void loadShows();
      setLiveQuery(initialQuery);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, initialQuery]);

  /* The discover module keeps its input outside React; mirror it so the live
     concert matches update while typing. */
  const onSearchInput = (event: Event) => {
    const target = event.target as HTMLInputElement | null;
    if (target && target.id === 'ld-search-input') setLiveQuery(target.value);
  };

  useEffect(() => {
    let destroyed = false;
    let handle: DiscoverHandle | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    const container = containerRef.current;
    if (!container) return;
    setReady(false);
    setError('');
    container.replaceChildren();

    const stop = (event: Event) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
    };

    const onClickCapture = (event: Event) => {
      const me = event as MouseEvent;
      const target = me.target as HTMLElement | null;
      const el = target?.closest?.('[data-action]') as HTMLElement | null;
      if (!el || !container.contains(el)) return;
      const action = el.dataset.action || '';

      if (action === 'view' || action === 'browse-open' || action === 'browse-back') {
        let targetPath: string | null = null;
        if (action === 'view') {
          targetPath = viewPath((el.dataset.view || 'home') as DiscoverView);
        } else if (action === 'browse-open') {
          const kind = el.dataset.kind || '';
          const id = el.dataset.id || '';
          if (!['genre', 'mood', 'collection', 'country'].includes(kind) || !id) return;
          targetPath = `/discover/${kind}/${encodeURIComponent(id)}`;
        } else {
          targetPath = '/discover/browse';
        }
        if (!targetPath || samePath(window.location.pathname, targetPath)) return;
        stop(event);
        navigate(targetPath);
        return;
      }

      if (action === 'play-item') {
        stop(event);
        const id = el.dataset.id || '';
        if (id) void playIdentifier(id);
        return;
      }
      if (action === 'play-track') {
        stop(event);
        const trackId = el.dataset.trackId || '';
        const card = el.closest('.ld-card');
        const radioButton = card?.querySelector<HTMLElement>('[data-action="radio-item"]');
        const id = radioButton?.dataset.id || '';
        if (id) void playIdentifier(id, trackId || undefined);
        return;
      }
      if (action === 'radio-play') {
        stop(event);
        const scope = el.closest('.ld-view') || container;
        const ids = [...scope.querySelectorAll<HTMLElement>('.ld-list--cols [data-action="play-item"]')]
          .map((node) => node.dataset.id || '')
          .filter(Boolean);
        void playRadioQueue(ids);
        return;
      }
      if (action === 'swipe-preview') {
        stop(event);
        const card = el.closest('.ld-swipe-card');
        const title = card?.querySelector('h4')?.textContent?.trim() || '';
        if (!title) return;
        const cards = [...container.querySelectorAll<HTMLElement>('.ld-view .ld-card')];
        const match = cards.find((node) => node.querySelector('h4')?.textContent?.trim() === title);
        const id = match?.querySelector<HTMLElement>('[data-action="play-item"]')?.dataset.id || '';
        if (id) void playIdentifier(id);
        else moduleToast('track.notFound');
        return;
      }
      if (action.startsWith('player-')) {
        stop(event);
      }
    };

    (async () => {
      try {
        const { mod, service } = await loadModule();
        if (destroyed || !containerRef.current) return;
        handle = mod.mountDiscover(container, {
          service,
          lang: langRef.current,
          initialView: view,
        });
        handleRef.current = handle;
        // The module's own header and fixed player must not ship in the shell:
        // browsing UI stays, playback goes through the one shell player above.
        handle.element.querySelector('.ld-top')?.remove();
        handle.element.querySelector('.ld-player')?.remove();
        handle.element.querySelector('.ld-audio')?.remove();
        container.addEventListener('click', onClickCapture, true);
        container.addEventListener('input', onSearchInput, true);

        if (view === 'browse' && browseKind && browseId) {
          const openTile = () => {
            if (destroyed || !handle) return false;
            const tile = [...handle.element.querySelectorAll<HTMLElement>('[data-action="browse-open"]')].find(
              (node) => node.dataset.kind === browseKind && node.dataset.id === browseId,
            );
            if (!tile) return false;
            tile.click();
            return true;
          };
          if (!openTile()) {
            let tries = 0;
            timer = setInterval(() => {
              tries += 1;
              if (openTile() || tries > 20) {
                if (timer) clearInterval(timer);
                timer = null;
              }
            }, 50);
          }
        }
        if (!destroyed) setReady(true);
      } catch {
        if (!destroyed) setError(t('searchOfflineNote'));
      }
    })();

    return () => {
      destroyed = true;
      if (timer) clearInterval(timer);
      container.removeEventListener('click', onClickCapture, true);
      container.removeEventListener('input', onSearchInput, true);
      if (handle) handle.destroy();
      handleRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, browseKind, browseId]);

  useEffect(() => {
    if (!ready) return;
    handleRef.current?.setLanguage(lang);
  }, [lang, ready]);

  const query = new URLSearchParams(route.search).get('q') || '';
  useEffect(() => {
    if (!ready || view !== 'search') return;
    const root = handleRef.current?.element;
    if (!root) return;
    const input = root.querySelector<HTMLInputElement>('#ld-search-input');
    if (!input) return;
    if (input.value === query && query === '') return;
    if (input.value !== query) {
      input.value = query;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (query.trim()) {
      const form = root.querySelector<HTMLFormElement>('#ld-search-form');
      form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    }
  }, [query, ready, view, route.search]);

  return (
    <div className="page page-discover">
      {view === 'search' && <LiveSearchPanel query={liveQuery} />}
      <div ref={containerRef} className="discover-mount" />
      {!ready && !error && (
        <p className="note glass glass-1" role="status">
          {t('searchSearching')}
        </p>
      )}
      {error && (
        <p className="note glass glass-1 form-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
