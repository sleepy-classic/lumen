import { useSyncExternalStore } from 'react';
import * as store from './store';
import type { RepeatMode, SleepTimer, Track } from './types';
import { clamp } from './format';
import { translate } from './i18n';
import { showToast } from './ui';
import { recordLibraryListen } from './library';
import { isTrackAllowedByBridge, notifyTrackStart } from './playback-gate';
import coverColorsJson from '../data/cover-palette.json';
import type {
  AudioSettings,
  EqPresetId,
  EqSettings,
  LoopState,
  Palette,
  PlayerApp,
  QualitySetting,
  Track as PlayerTrack,
} from '../features/player';

type PlayerEngineModule = typeof import('../features/player');

export interface PlayerSnapshot {
  currentId: string | null;
  playing: boolean;
  buffering: boolean;
  error: string | null;
  muted: boolean;
  volume: number;
  source: string;
  sourceId: string;
  shuffle: boolean;
  repeat: RepeatMode;
  queueLen: number;
  queueIndex: number;
  sleep: SleepTimer;
  trackVersion: number;
  /* Audio settings owned by the player module. */
  speed: number;
  crossfadeSeconds: number;
  gapless: boolean;
  eq: EqSettings;
  bassBoostDb: number;
  normalizeLoudness: boolean;
  targetLoudness: number;
  quality: QualitySetting;
  dataSaver: boolean;
  carMode: boolean;
  coverBackground: boolean;
  visualizer: boolean;
  sleepFadeSeconds: number;
  loop: LoopState;
  palette: Palette | null;
  fading: boolean;
}

const listeners = new Set<() => void>();
const positionListeners = new Set<() => void>();

let app: PlayerApp | null = null;
/* The module player engine (two decks, audio graph, waveform, Media Session) is
   loaded on first use, so the home screen does not pay for it up front. */
let engine: PlayerEngineModule | null = null;
let engineLoading: Promise<void> | null = null;
const pendingOps: Array<(a: PlayerApp) => void> = [];
let prefetchArmed = false;
let pendingLocale: 'en' | 'de' = store.getState().settings.lang;
let restoredShuffle = false;
let restoredRepeat: RepeatMode = 'off';
let host: HTMLDivElement | null = null;
let currentTrack: Track | null = null;
let playing = false;
let buffering = false;
let error: string | null = null;
let position = 0;
let positionAt = 0;
let trackVersion = 0;
let volume = 1;
let muted = false;
let source = '';
let sourceId = '';
let palette: Palette | null = null;
let pendingRestore: { id: string; at: number } | null = null;
let lastSleepJson = 'null';
let lastLegacyCrossfade: boolean | null = null;
let listenSince: number | null = null;
let lastQueueSave = 0;
let lastStartedId: string | null = null;
/** Saved queue restored from storage but not yet loaded into the decks (no network until play). */
let lazyQueue: { ids: string[]; order: number[]; index: number; position: number } | null = null;

const DEFAULT_LOOP: LoopState = { a: null, b: null, active: false };

// Archive.org cover images send no CORS headers, so the palette loader reads a
// precomputed dominant colour for catalog covers instead of tainting a canvas.
const coverColors: Record<string, string> = coverColorsJson;
function catalogCoverPixels(url: string, size: number): Uint8ClampedArray | null {
  const hex = coverColors[url];
  if (!hex) return null;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
    data[i + 3] = 255;
  }
  return data;
}

function moduleTrack(track: Track): PlayerTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    album: track.album,
    url: track.src,
    duration: track.duration,
    artwork: [{ src: track.cover, sizes: '512x512', type: 'image/jpeg' }],
  };
}

function currentSleep(): SleepTimer {
  const st = app?.sleepTimer.state;
  if (!st || st.mode === 'off') return null;
  if (st.mode === 'end-of-track') return { mode: 'track', endsAt: Date.now() };
  // The module scheduler counts with performance.now(); the shell UI uses wall-clock time.
  return { mode: 'time', endsAt: Date.now() + Math.max(0, st.remainingMs || 0) };
}

function currentSettings(): AudioSettings | null {
  return app ? app.settings : null;
}

let snapshot: PlayerSnapshot = makeSnapshot();

function makeSnapshot(): PlayerSnapshot {
  const settings = currentSettings();
  const queue = app?.core.queue;
  const hasQueue = (queue?.length ?? 0) > 0;
  const legacyQueue = hasQueue ? null : store.getState().queue;
  const sleep = currentSleep();
  return {
    currentId: currentTrack?.id ?? null,
    playing,
    buffering,
    error,
    muted,
    volume,
    source,
    sourceId,
    shuffle: settings?.shuffle ?? restoredShuffle,
    repeat: settings?.repeat ?? restoredRepeat,
    queueLen: hasQueue ? (queue?.length ?? 0) : lazyQueue?.ids.length ?? legacyQueue?.ids.length ?? 0,
    queueIndex: hasQueue ? (queue?.currentOrderPosition ?? 0) : lazyQueue?.index ?? legacyQueue?.index ?? 0,
    sleep,
    trackVersion,
    speed: settings?.speed ?? 1,
    crossfadeSeconds: settings?.crossfadeSeconds ?? 0,
    gapless: settings?.gapless ?? true,
    eq: settings?.eq ?? { enabled: false, preset: 'flat', gains: new Array(10).fill(0) },
    bassBoostDb: settings?.bassBoostDb ?? 0,
    normalizeLoudness: settings?.normalizeLoudness ?? false,
    targetLoudness: settings?.targetLoudness ?? -14,
    quality: settings?.quality ?? 'auto',
    dataSaver: settings?.dataSaver ?? false,
    carMode: settings?.carMode ?? false,
    coverBackground: settings?.coverBackground ?? true,
    visualizer: settings?.visualizer ?? true,
    sleepFadeSeconds: settings?.sleepFadeSeconds ?? 5,
    loop: app?.core.loopState ?? DEFAULT_LOOP,
    palette,
    fading: app?.core.snapshot.fading ?? false,
  };
}

function emit(): void {
  snapshot = makeSnapshot();

  // Keep the legacy shell store in step (queue, sleep and the old crossfade flag).
  const sleep = snapshot.sleep;
  const sleepJson = JSON.stringify(sleep);
  if (sleepJson !== lastSleepJson) {
    lastSleepJson = sleepJson;
    store.setSleepTimer(sleep);
  }
  const legacyCrossfade = snapshot.crossfadeSeconds > 0;
  if (lastLegacyCrossfade !== legacyCrossfade) {
    lastLegacyCrossfade = legacyCrossfade;
    if (store.getState().settings.crossfade !== legacyCrossfade) store.setSettings({ crossfade: legacyCrossfade });
  }
  listeners.forEach((l) => l());
}

function notifyPos(): void {
  positionAt = performance.now();
  positionListeners.forEach((l) => l());
}

function applyVolume(): void {
  const level = muted ? 0 : clamp(volume, 0, 1);
  const graph = app?.graph;
  if (graph) {
    try {
      graph.master.gain.value = level;
    } catch {
      /* ignore */
    }
  }
  for (const a of app?.audio ?? []) {
    try {
      a.volume = level;
    } catch {
      /* iOS ignores element volume; the Web Audio master gain handles it */
    }
  }
}

function updateStoreQueue(): void {
  if (lazyQueue) {
    store.saveQueue(
      {
        ids: lazyQueue.ids,
        order: lazyQueue.order,
        index: lazyQueue.index,
        source,
        sourceId,
        position: lazyQueue.position,
        shuffle: app?.settings.shuffle ?? restoredShuffle,
        repeat: app?.settings.repeat ?? restoredRepeat,
        volume,
        muted,
      },
      true,
    );
    return;
  }
  if (!app) {
    const legacy = store.getState().queue;
    store.saveQueue({ ...legacy, volume, muted }, true);
    return;
  }
  const q = app.core.queue;
  const natural = q.naturalTracks;
  const ids = natural.map((t) => t.id);
  store.saveQueue(
    {
      ids,
      order: q.orderIndices,
      index: q.currentOrderPosition,
      source,
      sourceId,
      // Keep the saved resume point until the deck has restored it.
      position:
        pendingRestore && pendingRestore.id === (currentTrack?.id ?? app.core.currentTrack?.id) ? pendingRestore.at : app.core.currentTime,
      shuffle: app.settings.shuffle,
      repeat: app.settings.repeat,
      volume,
      muted,
    },
    true,
  );
}

function flushListen(completed = false): void {
  if (listenSince === null) return;
  const delta = performance.now() - listenSince;
  listenSince = performance.now();
  if (delta > 400 && currentTrack) recordLibraryListen(currentTrack, delta, completed);
}

function syncFromState(): void {
  if (!app) return;
  const snap = app.core.snapshot;
  const wasPlaying = playing;
  playing = snap.playing;
  buffering = snap.buffering;
  if (snap.playing) error = null;
  if (snap.track) {
    const shell = currentTrack?.id === snap.track.id ? currentTrack : store.resolveTrack(snap.track.id);
    if (shell) currentTrack = shell;
  }
  if (playing && currentTrack && lastStartedId !== currentTrack.id) {
    lastStartedId = currentTrack.id;
    notifyTrackStart(currentTrack);
  }
  if (playing && !wasPlaying && currentTrack && listenSince === null) listenSince = performance.now();
  if (!playing && wasPlaying) {
    flushListen();
    listenSince = null;
  }
  if (!playing) listenSince = null;
  applyVolume();
  updateStoreQueue();
  emit();
}

function syncFromTrack(track: PlayerTrack): void {
  flushListen();
  const wasPlaying = app?.core.isPlaying ?? playing;
  const shell = store.resolveTrack(track.id);
  if (shell) currentTrack = shell;
  listenSince = wasPlaying ? performance.now() : null;
  trackVersion += 1;
  error = null;
  position = 0;
  positionAt = performance.now();
  if (pendingRestore && pendingRestore.id !== track.id) pendingRestore = null;
  if (wasPlaying && shell && lastStartedId !== shell.id) {
    lastStartedId = shell.id;
    notifyTrackStart(shell);
  }
  updateStoreQueue();
  emit();
  notifyPos();
}

function loadEngine(): Promise<void> {
  if (engine) return Promise.resolve();
  if (!engineLoading) {
    engineLoading = import('../features/player')
      .then((mod) => {
        engine = mod;
        engineLoading = null;
        ensureApp();
        const queued = pendingOps.splice(0);
        const a = app;
        if (a) {
          for (const op of queued) {
            try {
              op(a);
            } catch (err) {
              console.error('Lumen player action failed', err);
            }
          }
        }
      })
      .catch((err) => {
        engineLoading = null;
        console.error('Lumen player engine failed to load', err);
      });
  }
  return engineLoading;
}

/** Runs a player action now, or as soon as the lazily loaded engine is ready. */
function withApp(fn: (a: PlayerApp) => void): void {
  if (app) {
    fn(app);
    return;
  }
  pendingOps.push(fn);
  void loadEngine();
}

function armEnginePrefetch(): void {
  if (prefetchArmed) return;
  prefetchArmed = true;
  const kick = () => {
    void loadEngine();
  };
  for (const name of ['pointerdown', 'touchstart', 'keydown'] as const) {
    window.addEventListener(name, kick, { capture: true, passive: true, once: true });
  }
}

/** Starts loading the audio engine ahead of the first playback action. */
export function prepare(): void {
  void loadEngine();
}

function ensureApp(): PlayerApp | null {
  if (app) return app;
  if (!engine) return null;
  const { createPlayerApp } = engine;
  host = document.createElement('div');
  host.id = 'lm-decks';
  host.hidden = true;
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);

  app = createPlayerApp({
    container: host,
    tracks: [],
    locale: store.getState().settings.lang,
    mountUi: false,
    network: () => {
      const connection = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
      return {
        saveData: connection?.saveData === true || (typeof navigator !== 'undefined' && navigator.onLine === false),
        effectiveType: connection?.effectiveType,
      };
    },
    paletteOptions: {
      loadPixels: async (url, size) => catalogCoverPixels(url, size),
    },
    onPalette(p) {
      palette = p;
      emit();
    },
    onTrackChange(track) {
      syncFromTrack(track);
    },
    onError() {
      error = 'stream';
      emit();
    },
  });

  // Restore the saved position once the active deck knows its metadata.
  for (const a of app.audio) {
    a.addEventListener('loadedmetadata', () => {
      if (!pendingRestore || !app || !currentTrack || pendingRestore.id !== currentTrack.id) return;
      const target = pendingRestore.at;
      pendingRestore = null;
      app.seek(target);
      position = target;
      notifyPos();
    });
  }

  const core = app.core.events;
  core.on('state', () => {
    syncFromState();
  });
  core.on('time', (time) => {
    position = time;
    positionAt = performance.now();
    if (app?.core.isPlaying && Date.now() - lastQueueSave > 4000) {
      lastQueueSave = Date.now();
      updateStoreQueue();
    }
    notifyPos();
  });
  core.on('error', () => {
    if (!currentTrack) return;
    error = 'stream';
    playing = false;
    buffering = false;
    emit();
  });
  core.on('ended', () => {
    flushListen(true);
    listenSince = null;
    playing = false;
    updateStoreQueue();
    emit();
  });

  // Flush listening time and the resume point when the page is hidden or left.
  const persistNow = () => {
    flushListen();
    if (app) updateStoreQueue();
  };
  window.addEventListener('pagehide', persistNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') persistNow();
  });
  // Save listening time regularly so a reload or navigation never loses a long session.
  window.setInterval(() => {
    if (app?.core.isPlaying && document.visibilityState !== 'hidden') flushListen();
  }, 4000);
  const refreshNetworkPolicy = () => {
    app?.refreshPolicy();
  };
  window.addEventListener('online', refreshNetworkPolicy);
  window.addEventListener('offline', refreshNetworkPolicy);

  // Restore shuffle, repeat, language and volume that were saved before the engine loaded.
  app.updateSettings({ shuffle: restoredShuffle, repeat: restoredRepeat });
  app.setLocale(pendingLocale);
  applyVolume();

  // Mirror the module's stored crossfade value into the legacy store without overriding it.
  lastLegacyCrossfade = app.settings.crossfadeSeconds > 0;
  if (store.getState().settings.crossfade !== lastLegacyCrossfade) store.setSettings({ crossfade: lastLegacyCrossfade });
  return app;
}

/* ---------- lazy restore ---------- */

/** Loads the restored queue into the module decks on the first real playback action. */
function materialize(autoplay: boolean, opts: { seekAt?: number; startIndex?: number } = {}): boolean {
  if (!app || !lazyQueue) return false;
  const a = app;
  const lq = lazyQueue;
  const state = store.getState();
  const offlineOnly = state.settings.offlineOnly === true;
  let blocked = false;
  const tracks = lq.ids
    .map((id) => store.resolveTrack(id))
    .filter((t): t is Track => Boolean(t))
    .filter((t) => {
      if (!offlineOnly || t.source === 'local' || state.pinned.includes(t.id)) return true;
      blocked = true;
      return false;
    })
    .map((t) => moduleTrack(t));
  if (!tracks.length) {
    lazyQueue = null;
    if (blocked) showToast(translate(state.settings.lang, 'toastOfflineOnlyBlocked'));
    return false;
  }
  const validOrder =
    lq.order.length === tracks.length && lq.order.every((i) => i >= 0 && i < tracks.length);
  const order = validOrder ? lq.order : tracks.map((_, i) => i);
  const orderIndex = Math.max(0, Math.min(order.length - 1, lq.index));
  const startIndex = opts.startIndex ?? order[orderIndex] ?? 0;
  const startTrack = tracks[startIndex] ?? tracks[0]!;
  const at = opts.seekAt ?? lq.position;
  lazyQueue = null;
  if (at > 0.5) pendingRestore = { id: startTrack.id, at };
  position = at;
  positionAt = performance.now();
  a.updateTracks(tracks, { startIndex, autoplay });
  applyVolume();
  return true;
}

/* ---------- transport ---------- */

function playNow(a: PlayerApp): void {
  if (!a.core.currentTrack) {
    if (!materialize(true)) return;
  } else {
    const state = store.getState();
    const active = store.resolveTrack(a.core.currentTrack.id);
    if (state.settings.offlineOnly === true && active && active.source !== 'local' && !state.pinned.includes(active.id)) {
      showToast(translate(state.settings.lang, 'toastOfflineOnlyBlocked'));
      return;
    }
    a.play();
  }
  error = null;
  applyVolume();
  emit();
}

export function play(): void {
  withApp(playNow);
}

export function pause(): void {
  if (!app) return;
  app.pause();
  updateStoreQueue();
  emit();
}

export function toggle(): void {
  if (app?.core.isPlaying) pause();
  else play();
}

export function next(): void {
  withApp((a) => {
    pendingRestore = null;
    if (!a.core.currentTrack && !materialize(false, { seekAt: 0 })) return;
    a.next();
    applyVolume();
  });
}

export function prev(): void {
  withApp((a) => {
    pendingRestore = null;
    if (!a.core.currentTrack && !materialize(false, { seekAt: 0 })) return;
    a.previous();
    applyVolume();
  });
}

function seekNow(a: PlayerApp, seconds: number): void {
  pendingRestore = null;
  if (!a.core.currentTrack) {
    if (!materialize(false, { seekAt: Math.max(0, seconds) })) return;
    position = Math.max(0, seconds);
    positionAt = performance.now();
    notifyPos();
    return;
  }
  a.seek(seconds);
}

export function seek(seconds: number): void {
  if (!app && lazyQueue) {
    const target = Math.max(0, seconds);
    lazyQueue.position = target;
    position = target;
    positionAt = performance.now();
    notifyPos();
    return;
  }
  withApp((a) => seekNow(a, seconds));
}

export function retry(): void {
  if (!currentTrack) return;
  withApp((a) => {
    if (!a.core.currentTrack) {
      materialize(true);
      return;
    }
    const idx = a.core.queue.currentIndex;
    const tracks = a.core.queue.naturalTracks;
    if (idx < 0 || !tracks.length) return;
    error = null;
    pendingRestore = { id: currentTrack!.id, at: Math.max(0, a.core.currentTime) };
    a.updateTracks(tracks, { startIndex: idx, autoplay: true });
    applyVolume();
    emit();
  });
}

export function setVolume(v: number): void {
  volume = clamp(v, 0, 1);
  if (muted && volume > 0) muted = false;
  applyVolume();
  updateStoreQueue();
  emit();
}

export function toggleMute(): void {
  muted = !muted;
  applyVolume();
  updateStoreQueue();
  emit();
}

export function toggleShuffle(): void {
  withApp((a) => {
    a.updateSettings({ shuffle: !a.settings.shuffle });
    updateStoreQueue();
    emit();
  });
}

export function cycleRepeat(): void {
  withApp((a) => {
    const nextMode: RepeatMode = a.settings.repeat === 'off' ? 'all' : a.settings.repeat === 'all' ? 'one' : 'off';
    a.updateSettings({ repeat: nextMode });
    updateStoreQueue();
    emit();
  });
}

export function setRepeat(mode: RepeatMode): void {
  withApp((a) => {
    a.updateSettings({ repeat: mode });
    updateStoreQueue();
    emit();
  });
}

export function playContext(ids: string[], index: number, src: string, srcId = '', opts: { shuffle?: boolean } = {}): void {
  /* Explicit-filter hook: bridge.isAllowed runs before anything is queued. */
  const wantedId = ids[index];
  const state = store.getState();
  const offlineOnly = state.settings.offlineOnly === true;
  let blockedByOffline = false;
  /* Cache live-concert tracks so queues and playlists can resolve them again later. */
  const liveToCache: Track[] = [];
  for (const id of ids) {
    const track = store.resolveTrack(id);
    if (track && track.showId && !store.getState().trackCache[track.id]) liveToCache.push(track);
  }
  if (liveToCache.length) store.cacheTracks(liveToCache);
  const filtered = ids.filter((id) => {
    const track = store.resolveTrack(id);
    if (!track || !isTrackAllowedByBridge(track)) return false;
    if (offlineOnly && track.source !== 'local' && !state.pinned.includes(track.id)) {
      blockedByOffline = true;
      return false;
    }
    return true;
  });
  const clean = filtered;
  if (!clean.length) {
    if (blockedByOffline) showToast(translate(state.settings.lang, 'toastOfflineOnlyBlocked'));
    return;
  }
  const wanted = wantedId && clean.includes(wantedId) ? wantedId : clean[0];
  const startIndex = Math.max(0, clean.indexOf(wanted));
  source = src;
  sourceId = srcId;
  error = null;
  pendingRestore = null;
  lazyQueue = null;
  withApp((a) => {
    pendingRestore = null;
    lazyQueue = null;
    source = src;
    sourceId = srcId;
    error = null;
    a.updateSettings({ shuffle: opts.shuffle === true });
    a.updateTracks(
      clean.map((id) => moduleTrack(store.resolveTrack(id)!)),
      { startIndex, autoplay: true },
    );
    applyVolume();
    updateStoreQueue();
    emit();
  });
}

export function playTrack(track: Track, context?: { ids: string[]; source: string; sourceId?: string; shuffle?: boolean }): void {
  if (!isTrackAllowedByBridge(track)) return;
  const state = store.getState();
  if (state.settings.offlineOnly === true && track.source !== 'local' && !state.pinned.includes(track.id)) {
    showToast(translate(state.settings.lang, 'toastOfflineOnlyBlocked'));
    return;
  }
  store.cacheTrack(track);
  if (context) {
    const ids = context.ids.includes(track.id) ? context.ids : [track.id, ...context.ids];
    playContext(ids, ids.indexOf(track.id), context.source, context.sourceId || '', { shuffle: context.shuffle });
    return;
  }
  if (app?.core.currentTrack?.id === track.id) {
    play();
    return;
  }
  playContext([track.id], 0, 'track', track.albumId);
}

export function addToQueue(track: Track, next = false): void {
  store.cacheTrack(track);
  withApp((a) => {
    pendingRestore = null;
    if (a.core.queue.length === 0 && lazyQueue) materialize(false, { seekAt: 0 });
    if (a.core.queue.length === 0) {
      playContext([track.id], 0, 'queue', '');
      return;
    }
    a.core.addToQueue(moduleTrack(track), next);
    applyVolume();
    updateStoreQueue();
    emit();
  });
}

export function jumpToQueue(pos: number): void {
  withApp((a) => {
    pendingRestore = null;
    if (!a.core.currentTrack) {
      if (lazyQueue && lazyQueue.order[pos] !== undefined) {
        pendingRestore = null;
        materialize(true, { startIndex: lazyQueue.order[pos], seekAt: 0 });
        pendingRestore = null;
        return;
      }
      if (!materialize(false, { seekAt: 0 })) return;
    }
    a.core.jumpToQueue(pos, true);
    applyVolume();
    updateStoreQueue();
    emit();
  });
}

export function removeFromQueue(pos: number): void {
  withApp((a) => {
    if (!a.core.currentTrack && lazyQueue) materialize(false, { seekAt: 0 });
    if (a.core.removeFromQueue(pos)) {
      updateStoreQueue();
      emit();
    }
  });
}

export function queueSnapshot(): { pos: number; current: boolean; track: Track }[] {
  const q = app?.core.queue;
  if ((!q || q.length === 0) && lazyQueue) {
    const out: { pos: number; current: boolean; track: Track }[] = [];
    lazyQueue.order.forEach((naturalIndex, pos) => {
      const track = store.resolveTrack(lazyQueue!.ids[naturalIndex] ?? '');
      if (track) out.push({ pos, current: pos === lazyQueue!.index, track });
    });
    return out;
  }
  if (!q) return [];
  const natural = q.naturalTracks;
  const order = q.orderIndices;
  const cur = q.currentOrderPosition;
  const out: { pos: number; current: boolean; track: Track }[] = [];
  order.forEach((naturalIndex, pos) => {
    const mt = natural[naturalIndex];
    if (!mt) return;
    const track = store.resolveTrack(mt.id);
    if (track) out.push({ pos, current: pos === cur, track });
  });
  return out;
}

/* ---------- A-B loop ---------- */

export function setLoopA(): void {
  withApp((a) => {
    a.setLoopA();
    emit();
  });
}

export function setLoopB(): void {
  withApp((a) => {
    a.setLoopB();
    emit();
  });
}

export function clearLoop(): void {
  if (!app) return;
  app.clearLoop();
  emit();
}

/* ---------- sleep timer ---------- */

export function setSleepTimer(minutes: number | 'track' | null): void {
  withApp((a) => {
    if (minutes == null) a.setSleepOff();
    else if (minutes === 'track') a.setSleepEndOfTrack();
    else a.setSleepMinutes(minutes);
    emit();
  });
}

/* ---------- module settings ---------- */

export function updateAudioSettings(patch: Partial<AudioSettings>): void {
  withApp((a) => {
    a.updateSettings(patch);
    applyVolume();
    if (patch.shuffle !== undefined || patch.repeat !== undefined) updateStoreQueue();
    emit();
  });
}

export function updateEq(patch: Partial<EqSettings>): void {
  withApp((a) => {
    a.updateEq(patch);
    emit();
  });
}

export function setCarMode(on: boolean): void {
  withApp((a) => {
    a.setCarMode(on);
    emit();
  });
}

export function setDataSaver(on: boolean): void {
  withApp((a) => {
    a.setDataSaver(on);
    emit();
  });
}

export function setLocale(locale: 'en' | 'de'): void {
  pendingLocale = locale;
  if (!app) return;
  app.setLocale(locale);
  emit();
}

export interface PeakResult {
  peaks: Float32Array | null;
}

/** Loads the decoded waveform peaks for a track through the module's peak cache. */
export async function loadWaveformPeaks(track: Track): Promise<Float32Array | null> {
  await loadEngine();
  const a = app ?? ensureApp();
  if (!a) return null;
  const mt = moduleTrack(track);
  const policy = a.getPolicy();
  try {
    const record = policy.decodePeaks
      ? await a.peaks.get(mt, { useCache: true, decode: true, network: true })
      : await a.peaks.get(mt, { useCache: policy.useCachedPeaks, decode: false, network: false });
    return record ? record.peaks : null;
  } catch {
    return null;
  }
}

/* ---------- restore ---------- */

export function initPlayer(): void {
  if (app) return;
  armEnginePrefetch();
  const q = store.getState().queue;
  volume = clamp(typeof q.volume === 'number' ? q.volume : 1, 0, 1);
  muted = q.muted === true;
  source = q.source || '';
  sourceId = q.sourceId || '';
  restoredShuffle = q.shuffle === true;
  restoredRepeat = q.repeat || 'off';
  pendingLocale = store.getState().settings.lang;
  if (!q.ids.length) {
    emit();
    return;
  }
  const ids = q.ids.filter((id) => store.resolveTrack(id));
  if (!ids.length) {
    emit();
    return;
  }
  const validOrder = q.order.length === ids.length && q.order.every((i) => i >= 0 && i < ids.length);
  const order = validOrder ? q.order : ids.map((_, i) => i);
  const orderIndex = Math.max(0, Math.min(order.length - 1, Number(q.index) || 0));
  const startIndex = order[orderIndex] ?? 0;
  const startId = ids[startIndex];
  const at = Math.max(0, Number(q.position) || 0);
  // Keep the restored queue in the adapter until the first playback action so
  // loading a page never starts fetching audio tracks or the audio engine.
  lazyQueue = { ids, order, index: orderIndex, position: at };
  currentTrack = startId ? (store.resolveTrack(startId) ?? null) : null;
  position = at;
  positionAt = performance.now();
  trackVersion += 1;
  emit();
}

/* ---------- energy for the living background ---------- */

export interface Energy {
  level: number;
  bass: number;
  mid: number;
  high: number;
  beat: number;
  playing: boolean;
}

const energy: Energy = { level: 0.16, bass: 0.16, mid: 0.16, high: 0.1, beat: 0, playing: false };
let prevBass = 0.16;
let freqBuf: Uint8Array<ArrayBuffer> | null = null;
let freqFor: AnalyserNode | null = null;

export function sampleEnergy(t: number): Energy {
  let tb: number, tm: number, th: number, tl: number;
  const analyser = app?.graph?.analyser ?? null;
  const isPlayingNow = app?.core.isPlaying ?? false;
  if (analyser && isPlayingNow) {
    const size = analyser.frequencyBinCount;
    if (!freqBuf || freqFor !== analyser || freqBuf.length !== size) {
      freqBuf = new Uint8Array(new ArrayBuffer(size));
      freqFor = analyser;
    }
    analyser.getByteFrequencyData(freqBuf);
    const n = freqBuf.length;
    const avg = (from: number, to: number) => {
      const b = Math.min(to, n);
      let s = 0;
      for (let i = from; i < b; i++) s += freqBuf![i];
      return s / Math.max(1, b - from) / 255;
    };
    tb = Math.min(1, avg(0, 5) * 1.35);
    tm = Math.min(1, avg(5, 20) * 1.7);
    th = Math.min(1, avg(20, 48) * 2.4);
    tl = Math.min(1, (tb * 0.45 + tm * 0.4 + th * 0.15) * 1.5);
  } else if (isPlayingNow) {
    tb = Math.max(0, 0.5 + 0.28 * Math.sin(t * 2.1) + 0.14 * Math.sin(t * 5.3 + 1.3) + 0.08 * Math.sin(t * 8.7));
    tm = Math.max(0, 0.45 + 0.3 * Math.sin(t * 1.7 + 0.6));
    th = Math.max(0, 0.3 + 0.25 * Math.sin(t * 3.9 + 2.1));
    tl = (tb + tm + th) / 3;
  } else {
    const idle = 0.16 + 0.05 * Math.sin(t * 0.7);
    tb = idle;
    tm = idle;
    th = idle * 0.6;
    tl = idle;
  }
  const k = 0.14;
  energy.bass += (tb - energy.bass) * k;
  energy.mid += (tm - energy.mid) * k;
  energy.high += (th - energy.high) * k;
  energy.level += (tl - energy.level) * k;
  const diff = energy.bass - prevBass;
  prevBass = energy.bass;
  if (diff > 0.085 && energy.bass > 0.42) energy.beat = 1;
  energy.beat *= 0.9;
  energy.playing = isPlayingNow;
  return energy;
}

export function burstEnergy(): void {
  energy.beat = 1;
  energy.level = Math.min(1, energy.level + 0.25);
  energy.bass = Math.min(1, energy.bass + 0.2);
}

/* ---------- React hooks ---------- */

export function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getSnapshot(): PlayerSnapshot {
  return snapshot;
}

export function usePlayer<T>(selector: (s: PlayerSnapshot) => T): T {
  return useSyncExternalStore(subscribe, () => selector(snapshot), () => selector(snapshot));
}

export function subscribePosition(cb: () => void): () => void {
  positionListeners.add(cb);
  return () => {
    positionListeners.delete(cb);
  };
}

export function getPosition(): number {
  return app && app.core.currentTrack ? app.core.currentTime : position;
}

export function getPositionAt(): number {
  return positionAt;
}

export function getDuration(): number {
  if (app && app.core.currentTrack) {
    const d = app.core.duration;
    if (Number.isFinite(d) && d > 0) return d;
  }
  return currentTrack?.duration || 0;
}

export function isPlaying(): boolean {
  return app ? app.core.isPlaying : playing;
}

export const player = {
  play,
  pause,
  toggle,
  next,
  prev,
  seek,
  setVolume,
  toggleMute,
  toggleShuffle,
  cycleRepeat,
  setRepeat,
  playContext,
  playTrack,
  addToQueue,
  jumpToQueue,
  removeFromQueue,
  queueSnapshot,
  setLoopA,
  setLoopB,
  clearLoop,
  setSleepTimer,
  retry,
  updateAudioSettings,
  updateEq,
  setCarMode,
  setDataSaver,
  setLocale,
  loadWaveformPeaks,
  sampleEnergy,
  burstEnergy,
  getPosition,
  getPositionAt,
  getDuration,
  isPlaying,
  getSnapshot,
  prepare,
  init: initPlayer,
};

export type { EqPresetId, EqSettings, AudioSettings, Palette };
