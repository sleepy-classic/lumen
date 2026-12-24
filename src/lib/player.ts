import { useSyncExternalStore } from 'react';
import * as store from './store';
import type { RepeatMode, SleepTimer, Track } from './types';
import { clamp } from './format';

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
}

const listeners = new Set<() => void>();
const positionListeners = new Set<() => void>();

let audio: HTMLAudioElement | null = null;
let graphTried = false;
let ctx: AudioContext | null = null;
let gain: GainNode | null = null;
let analyser: AnalyserNode | null = null;
let freq: any = null;
let graphConnected = false;
let bufferTimer: ReturnType<typeof setTimeout> | null = null;
let playAttempt = 0;
const HANDHELD_AUDIO =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '') ||
    ((navigator.maxTouchPoints || 0) > 1 && /Mac/.test(navigator.platform || '')));

let currentId: string | null = null;
let currentTrack: Track | null = null;
let loadedForId: string | null = null;
let playing = false;
let buffering = false;
let error: string | null = null;
let position = 0;
let positionAt = 0;
let pendingSeek: number | null = null;
let trackVersion = 0;

let queueIds: string[] = [];
let order: number[] = [];
let orderIndex = 0;
let shuffle = false;
let repeat: RepeatMode = 'off';
let source = '';
let sourceId = '';
let volume = 1;
let muted = false;

let rampId = 0;
let fadingOut = false;
let fadeInNext = false;
let listenAccumStart = 0;
let listenTrackedId: string | null = null;
let lastPosSave = 0;
let lastMediaPos = 0;
let sleepBusy = false;
let sleepInterval: ReturnType<typeof setInterval> | null = null;
let mediaSessionReady = false;

let snapshot: PlayerSnapshot = {
  currentId: null,
  playing: false,
  buffering: false,
  error: null,
  muted: false,
  volume: 1,
  source: '',
  sourceId: '',
  shuffle: false,
  repeat: 'off',
  queueLen: 0,
  queueIndex: 0,
  sleep: null,
  trackVersion: 0,
};

function emit(): void {
  snapshot = {
    currentId,
    playing,
    buffering,
    error,
    muted,
    volume,
    source,
    sourceId,
    shuffle,
    repeat,
    queueLen: queueIds.length,
    queueIndex: orderIndex,
    sleep: store.getState().sleepTimer,
    trackVersion,
  };
  listeners.forEach((l) => l());
}

function notifyPos(): void {
  positionAt = performance.now();
  positionListeners.forEach((l) => l());
}

function targetVolume(): number {
  return muted ? 0 : clamp(volume, 0, 1);
}

function hasLiveGraph(): boolean {
  return Boolean(graphConnected && gain && ctx && ctx.state === 'running');
}

function setOutput(level: number): void {
  const v = clamp(level, 0, 1);
  if (hasLiveGraph() && gain && ctx) {
    if (audio) audio.muted = false;
    try {
      gain.gain.cancelScheduledValues(ctx.currentTime);
      gain.gain.setValueAtTime(v, ctx.currentTime);
    } catch {
      gain.gain.value = v;
    }
  } else if (audio) {
    try {
      audio.muted = v <= 0.001;
      audio.volume = v;
    } catch {
      /* iOS uses the hardware volume buttons; mute above still works */
    }
  }
}

function cancelRamp(): void {
  rampId++;
}

function rampOutput(target: number, seconds: number): void {
  cancelRamp();
  const id = rampId;
  const a = audio;
  const startLevel = hasLiveGraph() && gain ? gain.gain.value : a ? a.volume : target;
  const start = performance.now();
  const dur = Math.max(30, seconds * 1000);
  const step = (now: number) => {
    if (id !== rampId) return;
    const p = Math.min(1, (now - start) / dur);
    const eased = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
    setOutput(startLevel + (target - startLevel) * eased);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function duration(): number {
  if (audio && Number.isFinite(audio.duration) && audio.duration > 0) return audio.duration;
  return currentTrack?.duration || 0;
}

function flushListen(): void {
  if (!currentTrack || !listenAccumStart) return;
  const delta = performance.now() - listenAccumStart;
  listenAccumStart = 0;
  if (delta > 500) store.recordListen(currentTrack, delta);
}

function persistQueue(force = false): void {
  store.saveQueue(
    {
      ids: [...queueIds],
      order: [...order],
      index: orderIndex,
      source,
      sourceId,
      position,
      shuffle,
      repeat,
      volume,
      muted,
    },
    force,
  );
}

/* ---------- audio element & WebAudio graph ---------- */

function clearBufferTimer(): void {
  if (bufferTimer != null) {
    clearTimeout(bufferTimer);
    bufferTimer = null;
  }
}

function armBufferTimer(ms = 15000): void {
  clearBufferTimer();
  bufferTimer = setTimeout(() => {
    bufferTimer = null;
    if (!buffering || playing) return;
    buffering = false;
    playing = false;
    error = 'stream';
    if (currentId) setMediaPlayback('paused');
    emit();
  }, ms);
}

function attachGraphSource(): void {
  if (!ctx || !gain || graphConnected) return;
  try {
    const src = ctx.createMediaElementSource(ensureAudio());
    src.connect(gain);
    graphConnected = true;
    setOutput(fadingOut ? 0 : targetVolume());
  } catch {
    graphConnected = false;
  }
}

function initGraph(): void {
  if (graphTried) return;
  graphTried = true;
  /* Phones keep the media element on its native output path. That keeps
     iOS playback, lock-screen controls and background audio reliable even
     when Web Audio stays suspended; desktop browsers get the live analyser. */
  if (HANDHELD_AUDIO) return;
  try {
    const AC: typeof AudioContext | undefined = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    gain = ctx.createGain();
    gain.gain.value = targetVolume();
    analyser = ctx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.72;
    gain.connect(analyser);
    analyser.connect(ctx.destination);
    freq = new Uint8Array(analyser.frequencyBinCount);
    ctx.addEventListener('statechange', () => {
      if (ctx?.state === 'running') attachGraphSource();
    });
    if (ctx.state === 'running') {
      attachGraphSource();
    } else {
      try {
        const resumed = ctx.resume();
        if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
      } catch {
        /* direct media output still plays */
      }
    }
  } catch {
    ctx = null;
    gain = null;
    analyser = null;
    freq = null;
    graphConnected = false;
  }
}

function ensureAudio(): HTMLAudioElement {
  if (audio) return audio;
  const a = new Audio();
  a.crossOrigin = 'anonymous';
  a.preload = 'metadata';
  (a as unknown as { playsInline: boolean }).playsInline = true;
  audio = a;

  a.addEventListener('loadedmetadata', () => {
    if (pendingSeek != null) {
      const d = Number.isFinite(a.duration) ? a.duration : 0;
      const t = clamp(pendingSeek, 0, Math.max(0, d - 0.25));
      pendingSeek = null;
      if (t > 0.05) {
        try {
          a.currentTime = t;
        } catch {
          /* seek before seekable is rare; keep 0 */
        }
      }
      position = t;
      notifyPos();
    }
    updatePositionState();
  });

  a.addEventListener('playing', () => {
    playing = true;
    buffering = false;
    clearBufferTimer();
    error = null;
    if (currentTrack) {
      if (!listenAccumStart) listenAccumStart = performance.now();
      if (listenTrackedId !== currentTrack.id) {
        listenTrackedId = currentTrack.id;
        store.recordListen(currentTrack, 0);
      }
    }
    if (fadeInNext) {
      fadeInNext = false;
      setOutput(0);
      rampOutput(targetVolume(), 1.3);
    } else if (!fadingOut) {
      setOutput(targetVolume());
    }
    setMediaPlayback('playing');
    updatePositionState();
    emit();
  });

  a.addEventListener('pause', () => {
    const wasPlaying = playing;
    playing = false;
    buffering = false;
    clearBufferTimer();
    if (wasPlaying) flushListen();
    cancelRamp();
    fadingOut = false;
    fadeInNext = false;
    setOutput(targetVolume());
    setMediaPlayback('paused');
    emit();
    persistQueue(true);
  });

  a.addEventListener('waiting', () => {
    if (!buffering) {
      buffering = true;
      emit();
    }
    if (playing) armBufferTimer();
  });

  const ready = () => {
    if (buffering && playing) {
      buffering = false;
      clearBufferTimer();
      emit();
    }
  };
  a.addEventListener('canplay', ready);
  a.addEventListener('canplaythrough', ready);

  a.addEventListener('ended', onEnded);

  a.addEventListener('error', () => {
    const code = a.error?.code;
    if (!currentId) return;
    // Ignore errors from an abandoned load while switching tracks.
    if (playing) flushListen();
    playing = false;
    buffering = false;
    clearBufferTimer();
    error = code === 4 ? 'unsupported' : 'stream';
    setMediaPlayback('paused');
    emit();
  });

  a.addEventListener('timeupdate', onTimeUpdate);
  initMediaSession();
  return a;
}

function onTimeUpdate(): void {
  const a = audio;
  if (!a) return;
  if (!pendingSeek) {
    position = a.currentTime || 0;
    notifyPos();
  }
  const d = duration();
  if (d > 0) {
    const remaining = d - position;
    const cross = store.getState().settings.crossfade;
    if (cross && playing && !fadingOut && d > 20 && remaining <= 2.4 && remaining > 0.05) {
      fadingOut = true;
      rampOutput(0, remaining);
    } else if (fadingOut && (!cross || remaining > 3 || remaining <= 0.02 || !playing)) {
      fadingOut = false;
      cancelRamp();
      setOutput(targetVolume());
    }
  }
  const now = performance.now();
  if (now - lastMediaPos > 900) {
    lastMediaPos = now;
    updatePositionState();
  }
  if (playing && Date.now() - lastPosSave > 5000) {
    lastPosSave = Date.now();
    persistQueue(false);
  }
}

function nextIndex(auto: boolean): number | null {
  if (!order.length) return null;
  if (orderIndex < order.length - 1) return orderIndex + 1;
  if (repeat === 'all') return 0;
  if (auto) return null;
  return null;
}

function onEnded(): void {
  const st = store.getState();
  if (st.sleepTimer && st.sleepTimer.mode === 'track') {
    store.setSleepTimer(null);
    fadeInNext = false;
    fadingOut = false;
    cancelRamp();
    playing = false;
    setMediaPlayback('paused');
    setOutput(targetVolume());
    emit();
    return;
  }
  if (repeat === 'one' && currentId) {
    fadeInNext = store.getState().settings.crossfade;
    seek(0);
    void startPlayback();
    return;
  }
  const idx = nextIndex(true);
  if (idx == null) {
    fadeInNext = false;
    fadingOut = false;
    playing = false;
    setMediaPlayback('paused');
    setOutput(targetVolume());
    emit();
    persistQueue(true);
    return;
  }
  orderIndex = idx;
  fadeInNext = store.getState().settings.crossfade;
  loadTrack(queueIds[order[orderIndex]], { autoplay: true });
}

/* ---------- media session ---------- */

function setMediaPlayback(state: 'playing' | 'paused' | 'none'): void {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    /* ignore */
  }
}

function initMediaSession(): void {
  if (mediaSessionReady || !('mediaSession' in navigator)) return;
  mediaSessionReady = true;
  const ms = navigator.mediaSession;
  const set = (action: MediaSessionAction, handler: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, handler);
    } catch {
      /* action not supported in this browser */
    }
  };
  set('play', () => void play());
  set('pause', () => pause());
  set('stop', () => {
    pause();
    seek(0);
  });
  set('previoustrack', () => prev());
  set('nexttrack', () => next());
  set('seekto', (d) => {
    if (typeof d.seekTime === 'number') seek(d.seekTime);
  });
  set('seekforward', () => seek(position + 10));
  set('seekbackward', () => seek(position - 10));
}

function updateMediaSession(track: Track): void {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist,
      album: track.album,
      artwork: [
        { src: track.cover, sizes: '512x512', type: 'image/jpeg' },
        { src: track.cover, sizes: '256x256', type: 'image/jpeg' },
      ],
    });
  } catch {
    /* ignore */
  }
}

function updatePositionState(): void {
  if (!('mediaSession' in navigator)) return;
  try {
    const d = duration();
    if (!(d > 0) || !Number.isFinite(d)) return;
    navigator.mediaSession.setPositionState({ duration: d, playbackRate: 1, position: clamp(position, 0, d) });
  } catch {
    /* ignore */
  }
}

/* ---------- playback core ---------- */

function loadTrack(id: string, opts: { autoplay?: boolean; startAt?: number } = {}): void {
  const track = store.resolveTrack(id);
  if (!track) {
    error = 'missing';
    playing = false;
    buffering = false;
    emit();
    return;
  }
  const a = ensureAudio();
  playAttempt++;
  clearBufferTimer();
  if (currentId && currentId !== id) flushListen();
  currentId = id;
  currentTrack = track;
  trackVersion++;
  position = Math.max(0, opts.startAt || 0);
  listenAccumStart = 0;
  listenTrackedId = null;
  pendingSeek = position > 0.25 ? position : null;
  fadingOut = false;
  fadeInNext = false;
  cancelRamp();
  error = null;
  buffering = !!opts.autoplay;
  playing = false;
  if (loadedForId !== id) {
    loadedForId = id;
    a.src = track.src;
    try {
      a.load();
    } catch {
      /* ignore */
    }
  } else if (pendingSeek != null) {
    try {
      a.currentTime = pendingSeek;
    } catch {
      /* ignore */
    }
    pendingSeek = null;
    notifyPos();
  }
  setOutput(targetVolume());
  updateMediaSession(track);
  updatePositionState();
  emit();
  persistQueue(true);
  if (opts.autoplay) void startPlayback();
}

function handlePlayError(err: unknown): void {
  const name = (err as DOMException)?.name;
  if (name === 'AbortError') return;
  clearBufferTimer();
  if (name === 'NotAllowedError') {
    // Autoplay policy: clear the spinner and wait for the next real tap.
    playing = false;
    buffering = false;
    emit();
    return;
  }
  if (currentId) {
    playing = false;
    buffering = false;
    error = 'stream';
    emit();
  }
}

async function startPlayback(): Promise<void> {
  const a = ensureAudio();
  initGraph();
  /* Resume Web Audio in the same gesture, without waiting on it. Calling
     play() synchronously is what keeps iOS media playback unlocked. */
  if (ctx && ctx.state === 'suspended') {
    try {
      const resumed = ctx.resume();
      if (resumed && typeof resumed.catch === 'function') resumed.catch(() => {});
    } catch {
      /* direct media output still plays */
    }
  }
  setOutput(targetVolume());
  if (a.preload !== 'auto') a.preload = 'auto';
  if (buffering) armBufferTimer();
  const attempt = ++playAttempt;
  let playPromise: Promise<void>;
  try {
    playPromise = a.play();
  } catch (err) {
    handlePlayError(err);
    return;
  }
  playPromise.then(
    () => {
      if (attempt !== playAttempt) return;
      /* A few embedded browsers resolve play() while staying paused. Never
         leave the player spinning forever in that state. */
      if (a.paused && !a.ended) {
        playing = false;
        buffering = false;
        clearBufferTimer();
        emit();
      }
    },
    (err) => {
      if (attempt !== playAttempt) return;
      handlePlayError(err);
    },
  );
  await playPromise.catch(() => {});
}

export async function play(): Promise<void> {
  if (!currentId) {
    if (queueIds.length) loadTrack(queueIds[order[0] ?? 0], { autoplay: true });
    return;
  }
  if (audio && audio.ended) seek(0);
  await startPlayback();
}

export function pause(): void {
  if (audio) audio.pause();
}

export function toggle(): void {
  if (playing) pause();
  else void play();
}

export function next(): void {
  const idx = nextIndex(false);
  if (idx == null) return;
  orderIndex = idx;
  loadTrack(queueIds[order[orderIndex]], { autoplay: true });
}

export function prev(): void {
  if (position > 3 || orderIndex <= 0) {
    seek(0);
    return;
  }
  orderIndex -= 1;
  loadTrack(queueIds[order[orderIndex]], { autoplay: true });
}

export function seek(seconds: number): void {
  const d = duration();
  const t = clamp(seconds, 0, Math.max(0, d - 0.05));
  position = t;
  if (!audio || !Number.isFinite(audio.duration) || audio.duration <= 0) {
    pendingSeek = t;
    notifyPos();
    return;
  }
  fadingOut = false;
  cancelRamp();
  setOutput(targetVolume());
  try {
    audio.currentTime = t;
  } catch {
    pendingSeek = t;
  }
  notifyPos();
  updatePositionState();
  persistQueue(true);
}

export function retry(): void {
  if (!currentId) return;
  const at = position;
  loadedForId = null;
  loadTrack(currentId, { autoplay: true, startAt: at });
}

export function setVolume(v: number): void {
  volume = clamp(v, 0, 1);
  if (muted && volume > 0) muted = false;
  if (!fadingOut) {
    cancelRamp();
    setOutput(targetVolume());
  }
  persistQueue(true);
  emit();
}

export function toggleMute(): void {
  muted = !muted;
  if (!fadingOut) {
    cancelRamp();
    setOutput(targetVolume());
  }
  persistQueue(true);
  emit();
}

function buildOrder(on: boolean, baseIndex: number): void {
  if (on) {
    const rest = queueIds.map((_, i) => i).filter((i) => i !== baseIndex);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [rest[i], rest[j]] = [rest[j], rest[i]];
    }
    order = [baseIndex, ...rest];
    orderIndex = 0;
  } else {
    order = queueIds.map((_, i) => i);
    orderIndex = Math.max(0, Math.min(queueIds.length - 1, baseIndex));
  }
  shuffle = on;
}

export function toggleShuffle(): void {
  const baseIndex = order.length ? order[orderIndex] : 0;
  buildOrder(!shuffle, baseIndex);
  emit();
  persistQueue(true);
}

export function cycleRepeat(): void {
  repeat = repeat === 'off' ? 'all' : repeat === 'all' ? 'one' : 'off';
  emit();
  persistQueue(true);
}

export function setRepeat(mode: RepeatMode): void {
  repeat = mode;
  emit();
  persistQueue(true);
}

/** Replaces the queue and starts playing at `index` in the given context. */
export function playContext(ids: string[], index: number, src: string, srcId = '', opts: { shuffle?: boolean } = {}): void {
  const clean = ids.filter((id) => store.resolveTrack(id));
  if (!clean.length) return;
  const wanted = ids[index] || clean[0];
  queueIds = clean;
  source = src;
  sourceId = srcId;
  const baseIndex = Math.max(0, queueIds.indexOf(wanted));
  if (opts.shuffle) buildOrder(true, baseIndex);
  else {
    shuffle = false;
    order = queueIds.map((_, i) => i);
    orderIndex = baseIndex;
  }
  loadTrack(queueIds[order[orderIndex]], { autoplay: true });
}

export function playTrack(track: Track, context?: { ids: string[]; source: string; sourceId?: string; shuffle?: boolean }): void {
  store.cacheTrack(track);
  if (context) {
    const ids = context.ids.includes(track.id) ? context.ids : [track.id, ...context.ids];
    const idx = ids.indexOf(track.id);
    playContext(ids, idx, context.source, context.sourceId || '', { shuffle: context.shuffle });
    return;
  }
  const currentBase = order.length ? order[orderIndex] : -1;
  if (currentBase >= 0 && queueIds[currentBase] === track.id) {
    void play();
    return;
  }
  playContext([track.id], 0, 'track', track.albumId);
}

export function addToQueue(track: Track, next = false): void {
  store.cacheTrack(track);
  if (!queueIds.length) {
    playContext([track.id], 0, 'queue', '');
    return;
  }
  if (next) {
    const baseCur = order[orderIndex];
    const insertBase = baseCur + 1;
    queueIds.splice(insertBase, 0, track.id);
    order = order.map((i) => (i >= insertBase ? i + 1 : i));
    order.splice(orderIndex + 1, 0, insertBase);
  } else {
    queueIds.push(track.id);
    order.push(queueIds.length - 1);
  }
  emit();
  persistQueue(true);
}

export function jumpToQueue(pos: number): void {
  if (pos < 0 || pos >= order.length || pos === orderIndex) return;
  orderIndex = pos;
  loadTrack(queueIds[order[orderIndex]], { autoplay: true });
}

export function removeFromQueue(pos: number): void {
  if (pos < 0 || pos >= order.length || pos === orderIndex) return;
  const baseIdx = order[pos];
  order.splice(pos, 1);
  queueIds.splice(baseIdx, 1);
  order = order.map((i) => (i > baseIdx ? i - 1 : i));
  if (pos < orderIndex) orderIndex -= 1;
  emit();
  persistQueue(true);
}

/** Removes all copies of a track that are not currently playing (used after unlike/unpin cleanup). */
export function queueSnapshot(): { pos: number; current: boolean; track: Track }[] {
  const out: { pos: number; current: boolean; track: Track }[] = [];
  order.forEach((base, pos) => {
    const t = store.resolveTrack(queueIds[base]);
    if (t) out.push({ pos, current: pos === orderIndex, track: t });
  });
  return out;
}

export function setSleepTimer(minutes: number | 'track' | null): void {
  if (minutes == null) store.setSleepTimer(null);
  else if (minutes === 'track') store.setSleepTimer({ mode: 'track', endsAt: Date.now() });
  else store.setSleepTimer({ mode: 'time', endsAt: Date.now() + minutes * 60_000 });
  if (minutes == null || minutes === 'track') sleepBusy = false;
  emit();
}

function startSleepTicker(): void {
  if (sleepInterval) return;
  sleepInterval = setInterval(() => {
    const st = store.getState().sleepTimer;
    if (!st || st.mode !== 'time' || sleepBusy) return;
    if (Date.now() < st.endsAt) return;
    sleepBusy = true;
    if (audio && playing) {
      rampOutput(0, 2.4);
      setTimeout(() => {
        if (audio) audio.pause();
        sleepBusy = false;
        cancelRamp();
        fadingOut = false;
        setOutput(targetVolume());
        store.setSleepTimer(null);
        emit();
      }, 2500);
    } else {
      sleepBusy = false;
      store.setSleepTimer(null);
      emit();
    }
  }, 500);
}

/* ---------- restore ---------- */

export function initPlayer(): void {
  const q = store.getState().queue;
  volume = q.volume;
  muted = q.muted;
  shuffle = q.shuffle;
  repeat = q.repeat;
  source = q.source;
  sourceId = q.sourceId;
  startSleepTicker();
  if (!q.ids.length) return;
  const ids = q.ids.filter((id) => store.resolveTrack(id));
  if (!ids.length) return;
  queueIds = ids;
  order = q.order.length === ids.length ? q.order.slice() : ids.map((_, i) => i);
  orderIndex = Math.max(0, Math.min(ids.length - 1, q.index));
  // If filtering removed items, rebuild the identity order safely.
  if (ids.length !== q.ids.length) {
    order = ids.map((_, i) => i);
    orderIndex = Math.max(0, Math.min(ids.length - 1, orderIndex));
  }
  const id = queueIds[order[orderIndex]];
  if (id) loadTrack(id, { autoplay: false, startAt: q.position || 0 });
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

export function sampleEnergy(t: number): Energy {
  let tb: number, tm: number, th: number, tl: number;
  if (hasLiveGraph() && analyser && freq && playing) {
    analyser.getByteFrequencyData(freq);
    const n = freq.length;
    const avg = (from: number, to: number) => {
      const b = Math.min(to, n);
      let s = 0;
      for (let i = from; i < b; i++) s += freq[i];
      return s / Math.max(1, b - from) / 255;
    };
    tb = Math.min(1, avg(0, 5) * 1.35);
    tm = Math.min(1, avg(5, 20) * 1.7);
    th = Math.min(1, avg(20, 48) * 2.4);
    tl = Math.min(1, (tb * 0.45 + tm * 0.4 + th * 0.15) * 1.5);
  } else if (playing) {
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
  energy.playing = playing;
  return energy;
}

/** A one-off pulse so the background reacts the instant a new track starts. */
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
  return position;
}

export function getPositionAt(): number {
  return positionAt;
}

export function getDuration(): number {
  return duration();
}

export function isPlaying(): boolean {
  return playing;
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
  setSleepTimer,
  retry,
  sampleEnergy,
  burstEnergy,
  getPosition,
  getPositionAt,
  getDuration,
  isPlaying,
  getSnapshot,
  init: initPlayer,
};
