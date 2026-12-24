import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { fetchLyrics, LyricsError } from './lrclib';
import { hasReadableLyrics } from './lrc';
import { makeLyricsT, type LyricsT } from './strings';
import {
  activeLineIndex,
  backingToPlayerVolume,
  COUNT_IN_BEATS,
  COUNT_IN_BPM,
  countInState,
  countInTotalMs,
  interpolatePosition,
  karaokeStartPosition,
} from './sync';
import { translateLines } from './translate';
import type {
  CountInState,
  KaraokePrefs,
  LyricDoc,
  LyricLine,
  LyricsLang,
  LyricsLoadState,
  LyricsTrack,
  TranslateState,
} from './types';

const PREFS_KEY = 'lumen.lyrics.prefs.v1';
const DEFAULT_PREFS: KaraokePrefs = { hideNext: false, backing: 0.35 };

function readPrefs(): KaraokePrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const p = JSON.parse(raw) as Partial<KaraokePrefs>;
    return {
      hideNext: Boolean(p.hideNext),
      backing: typeof p.backing === 'number' && Number.isFinite(p.backing) ? Math.min(1, Math.max(0, p.backing)) : DEFAULT_PREFS.backing,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function writePrefs(prefs: KaraokePrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* storage blocked: prefs stay in memory */
  }
}

export interface LyricsControllerArgs {
  track: LyricsTrack | null;
  /** Player position in seconds, sampled by the shell. */
  position: number;
  /** Optional `performance.now()` time when the shell sampled `position`. */
  positionAt?: number;
  playing: boolean;
  lang?: LyricsLang;
  reducedMotion?: boolean;
  fetchImpl?: typeof fetch;
  onSeek?: (seconds: number) => void;
  onPlay?: () => void;
  onSetVolume?: (volume: number) => void;
  getVolume?: () => number;
  /** Default second language for the translate toggle. */
  defaultTarget?: string;
}

export interface LyricsController {
  lang: LyricsLang;
  t: LyricsT;
  track: LyricsTrack | null;
  reducedMotion: boolean;
  load: LyricsLoadState;
  doc: LyricDoc | null;
  lines: LyricLine[];
  readable: boolean;
  position: number;
  activeIndex: number;
  karaoke: boolean;
  prefs: KaraokePrefs;
  countIn: CountInState | null;
  trans: TranslateState;
  target: string | null;
  defaultTarget: string;
  retry: () => void;
  seekToLine: (index: number) => void;
  toggleKaraoke: () => void;
  setHideNext: (value: boolean) => void;
  setBacking: (value: number) => void;
  startCountIn: () => void;
  cancelCountIn: () => void;
  setTarget: (code: string | null) => void;
}

function prefersReduced(): boolean {
  try {
    return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

/**
 * All lyrics state for one track: loading from LRCLIB, synced-line tracking,
 * karaoke (hide next line, count-in, backing volume) and translation.
 * The player stays in the shell. This hook only calls `onSeek`, `onPlay`,
 * `onSetVolume` and `getVolume`.
 */
export function useLyricsController(args: LyricsControllerArgs): LyricsController {
  const { track, position, positionAt, playing, fetchImpl, onSeek, onPlay, onSetVolume, getVolume } = args;
  const lang: LyricsLang = args.lang === 'de' ? 'de' : 'en';
  const t = useMemo(() => makeLyricsT(lang), [lang]);
  const reducedMotion = args.reducedMotion ?? prefersReduced();
  const defaultTarget = args.defaultTarget || (lang === 'de' ? 'en' : 'de');

  const [load, setLoad] = useState<LyricsLoadState>({ status: 'idle' });
  const [reloadKey, setReloadKey] = useState(0);
  const [target, setTargetState] = useState<string | null>(null);
  const [trans, setTrans] = useState<TranslateState>({ status: 'off', target: null, lines: [] });
  const [karaoke, setKaraoke] = useState(false);
  const [prefs, setPrefs] = useState<KaraokePrefs>(() => readPrefs());
  const [countIn, setCountIn] = useState<CountInState | null>(null);
  const [, setTick] = useState(0);

  const doc = load.status === 'ready' ? load.doc : null;
  const lines = useMemo(() => (doc && hasReadableLyrics(doc) ? doc.lines : []), [doc]);
  const readable = hasReadableLyrics(doc);

  // Latest callbacks and state for timers without re-subscribing.
  const cbRef = useRef({ onSeek, onPlay, onSetVolume, getVolume });
  cbRef.current = { onSeek, onPlay, onSetVolume, getVolume };
  const karaokeRef = useRef(false);
  const savedVolRef = useRef(1);
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  const countInStartRef = useRef(0);
  const countInActiveRef = useRef(false);
  const trackKey = track ? `${track.id}|${track.title}|${track.artist}|${track.album || ''}|${track.duration}` : '';
  const trackKeyRef = useRef(trackKey);
  trackKeyRef.current = trackKey;

  const stopKaraoke = useCallback(() => {
    if (!karaokeRef.current) return;
    karaokeRef.current = false;
    setKaraoke(false);
    cbRef.current.onSetVolume?.(savedVolRef.current);
  }, []);

  const cancelCountIn = useCallback(() => {
    countInActiveRef.current = false;
    setCountIn(null);
  }, []);

  // Load lyrics when the track changes.
  useEffect(() => {
    if (!track) {
      setLoad({ status: 'idle' });
      return;
    }
    const ctrl = new AbortController();
    setLoad({ status: 'loading' });
    fetchLyrics(track, { fetchImpl, signal: ctrl.signal })
      .then((d) => {
        if (ctrl.signal.aborted) return;
        setLoad({ status: 'ready', doc: d });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        if (err instanceof LyricsError && err.kind === 'aborted') return;
        const kind = err instanceof LyricsError ? err.kind : 'network';
        setLoad({ status: 'error', kind, message: err instanceof Error ? err.message : 'error' });
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey, reloadKey, fetchImpl]);

  // Track change resets karaoke, count-in and translation.
  useEffect(() => {
    cancelCountIn();
    stopKaraoke();
    setTargetState(null);
    setTrans({ status: 'off', target: null, lines: [] });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  // One light timer drives karaoke count-in and smooth line highlighting.
  useEffect(() => {
    const id = setInterval(() => {
      if (countInActiveRef.current) {
        const st = countInState(performance.now() - countInStartRef.current, COUNT_IN_BEATS, COUNT_IN_BPM);
        if (!st.active) {
          countInActiveRef.current = false;
          setCountIn(null);
          cbRef.current.onPlay?.();
        } else {
          setCountIn(st);
        }
      }
      if (playing || countInActiveRef.current) setTick((n) => (n + 1) % 1_000_000);
    }, 60);
    return () => clearInterval(id);
  }, [playing]);

  // Position smoothing between shell updates.
  const lastPosRef = useRef<number | null>(null);
  const posAtRef = useRef(0);
  if (lastPosRef.current !== position) {
    lastPosRef.current = position;
    posAtRef.current = positionAt ?? (typeof performance !== 'undefined' ? performance.now() : 0);
  }
  const now = typeof performance !== 'undefined' ? performance.now() : 0;
  const displayPos = interpolatePosition(position, posAtRef.current, now, playing);
  const activeIndex = useMemo(() => (doc && doc.synced && lines.length ? activeLineIndex(doc.lines, displayPos) : -1), [doc, lines, displayPos]);

  // Translation effect.
  useEffect(() => {
    if (!target || !doc || !readable) {
      setTrans({ status: 'off', target: null, lines: [] });
      return;
    }
    const texts = doc.lines.map((l) => l.text);
    const ctrl = new AbortController();
    setTrans({ status: 'loading', target, lines: new Array(texts.length).fill(null) });
    translateLines(texts, target, { fetchImpl, signal: ctrl.signal })
      .then((res) => {
        if (ctrl.signal.aborted) return;
        setTrans({ status: res.status === 'empty' ? 'ready' : res.status, target, lines: res.lines });
      })
      .catch((err: unknown) => {
        if (ctrl.signal.aborted) return;
        if ((err as Error)?.message === 'aborted') return;
        setTrans({ status: 'error', target, lines: new Array(texts.length).fill(null) });
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, doc, readable, fetchImpl]);

  const retry = useCallback(() => {
    setReloadKey((k) => k + 1);
  }, []);

  const seekToLine = useCallback(
    (index: number) => {
      const line = lines[index];
      if (!line || line.time == null) return;
      cancelCountIn();
      cbRef.current.onSeek?.(line.time);
    },
    [lines, cancelCountIn],
  );

  const toggleKaraoke = useCallback(() => {
    if (!doc?.synced || !lines.length) return;
    if (!karaokeRef.current) {
      savedVolRef.current = cbRef.current.getVolume?.() ?? 1;
      karaokeRef.current = true;
      setKaraoke(true);
      cbRef.current.onSetVolume?.(backingToPlayerVolume(savedVolRef.current, prefsRef.current.backing));
    } else {
      cancelCountIn();
      stopKaraoke();
    }
  }, [doc, lines, cancelCountIn, stopKaraoke]);

  const setHideNext = useCallback((value: boolean) => {
    setPrefs((p) => {
      const next = { ...p, hideNext: value };
      writePrefs(next);
      return next;
    });
  }, []);

  const setBacking = useCallback((value: number) => {
    const bounded = Math.min(1, Math.max(0, Number.isFinite(value) ? value : DEFAULT_PREFS.backing));
    setPrefs((p) => {
      const next = { ...p, backing: bounded };
      writePrefs(next);
      return next;
    });
    if (karaokeRef.current) {
      cbRef.current.onSetVolume?.(backingToPlayerVolume(savedVolRef.current, bounded));
    }
  }, []);

  const startCountIn = useCallback(() => {
    if (!doc?.synced || !lines.length) return;
    if (countInActiveRef.current) {
      cancelCountIn();
      return;
    }
    const total = COUNT_IN_BEATS;
    const startAt = karaokeStartPosition(doc.lines);
    // Jump to the lead-in first, then count four beats before asking the player to play.
    cbRef.current.onSeek?.(startAt);
    countInStartRef.current = performance.now();
    countInActiveRef.current = true;
    setCountIn({ active: true, beat: 1, total, remainingMs: countInTotalMs(total, COUNT_IN_BPM) });
  }, [doc, lines, cancelCountIn]);

  const setTarget = useCallback(
    (code: string | null) => {
      if (!code) {
        setTargetState(null);
        return;
      }
      setTargetState(code);
    },
    [],
  );

  return {
    lang,
    t,
    track,
    reducedMotion,
    load,
    doc,
    lines,
    readable,
    position: displayPos,
    activeIndex,
    karaoke,
    prefs,
    countIn,
    trans,
    target,
    defaultTarget,
    retry,
    seekToLine,
    toggleKaraoke,
    setHideNext,
    setBacking,
    startCountIn,
    cancelCountIn,
    setTarget,
  };
}

