import type { Artwork, Track } from './types';
import { pickArtwork } from './audio-settings';
import { isFiniteNumber } from './util';

export type MediaSessionPlaybackState = 'none' | 'paused' | 'playing';

export interface MediaSessionPositionState {
  duration: number;
  playbackRate: number;
  position: number;
}

export interface MediaSessionActionDetails {
  action?: string;
  seekTime?: number | null;
  seekOffset?: number | null;
  fastSeek?: boolean | null;
}

/** The parts of `navigator.mediaSession` that the player uses. */
export interface MediaSessionLike {
  metadata: unknown;
  playbackState: MediaSessionPlaybackState;
  setActionHandler(action: string, handler: ((details: MediaSessionActionDetails) => void) | null): void;
  setPositionState?(state?: MediaSessionPositionState): void;
}

export type MediaMetadataFactory = (init: { title: string; artist: string; album?: string; artwork?: Artwork[] }) => unknown;

export const MEDIA_SESSION_ACTIONS = [
  'play',
  'pause',
  'nexttrack',
  'previoustrack',
  'seekto',
  'seekbackward',
  'seekforward',
  'stop',
] as const;

export type MediaSessionAction = (typeof MEDIA_SESSION_ACTIONS)[number];

export interface MediaSessionHandlers {
  play(): void;
  pause(): void;
  nexttrack(): void;
  previoustrack(): void;
  /** `time` is in seconds. */
  seekto?(time: number, fastSeek: boolean): void;
  seekbackward?(offsetSeconds: number): void;
  seekforward?(offsetSeconds: number): void;
  stop?(): void;
}

export const SEEK_STEP_SECONDS = 10;

/**
 * Validates a position state for the browser. Returns null when it would make
 * `setPositionState` throw (non-finite or non-positive duration, invalid position).
 */
export function clampPositionState(input: {
  duration: number;
  position: number;
  playbackRate?: number;
}): MediaSessionPositionState | null {
  if (!isFiniteNumber(input.duration) || input.duration <= 0) return null;
  if (!isFiniteNumber(input.position)) return null;
  const rate = isFiniteNumber(input.playbackRate) && input.playbackRate > 0 ? input.playbackRate : 1;
  return {
    duration: input.duration,
    position: Math.min(Math.max(input.position, 0), input.duration),
    playbackRate: rate,
  };
}

/** Lock screen artwork list. Data saver gets only the smallest image. */
export function resolveMediaArtwork(track: Track, variant: 'small' | 'large' = 'large'): Artwork[] {
  const valid = (track.artwork ?? []).filter((art) => typeof art.src === 'string' && art.src.length > 0);
  if (variant === 'small') {
    const smallest = pickArtwork(track, 'small');
    return smallest ? [smallest] : [];
  }
  return valid.map((art) => ({ src: art.src, sizes: art.sizes, type: art.type }));
}

function defaultMetadataFactory(init: { title: string; artist: string; album?: string; artwork?: Artwork[] }): unknown {
  if (typeof MediaMetadata !== 'undefined') {
    const clean: { title: string; artist: string; album?: string; artwork?: Artwork[] } = { title: init.title, artist: init.artist };
    if (init.album !== undefined) clean.album = init.album;
    if (init.artwork && init.artwork.length > 0) clean.artwork = init.artwork;
    return new MediaMetadata(clean);
  }
  return init;
}

function isMediaSessionLike(value: unknown): value is MediaSessionLike {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as MediaSessionLike).setActionHandler === 'function'
  );
}

function actionListener(action: MediaSessionAction, handlers: MediaSessionHandlers): ((details?: MediaSessionActionDetails) => void) | null {
  switch (action) {
    case 'play':
      return () => handlers.play();
    case 'pause':
      return () => handlers.pause();
    case 'nexttrack':
      return () => handlers.nexttrack();
    case 'previoustrack':
      return () => handlers.previoustrack();
    case 'stop':
      return handlers.stop ? () => handlers.stop?.() : null;
    case 'seekto':
      if (!handlers.seekto) return null;
      return (details) => {
        const time = details?.seekTime;
        if (isFiniteNumber(time)) handlers.seekto?.(time, details?.fastSeek === true);
      };
    case 'seekbackward':
      if (!handlers.seekbackward) return null;
      return (details) => {
        const offset = details?.seekOffset;
        handlers.seekbackward?.(isFiniteNumber(offset) && offset > 0 ? offset : SEEK_STEP_SECONDS);
      };
    case 'seekforward':
      if (!handlers.seekforward) return null;
      return (details) => {
        const offset = details?.seekOffset;
        handlers.seekforward?.(isFiniteNumber(offset) && offset > 0 ? offset : SEEK_STEP_SECONDS);
      };
    default:
      return null;
  }
}

/**
 * Media Session lock screen controls: metadata, artwork, playback state, action handlers
 * and position state. Works without the API (every method becomes a no-op).
 */
export class MediaSessionController {
  private readonly session: MediaSessionLike | null;
  private readonly metadataFactory: MediaMetadataFactory;
  private readonly registered = new Set<string>();

  constructor(options: { session?: MediaSessionLike | null; metadataFactory?: MediaMetadataFactory } = {}) {
    const auto =
      typeof navigator !== 'undefined' && 'mediaSession' in navigator
        ? (navigator as Navigator & { mediaSession?: unknown }).mediaSession
        : null;
    const candidate = options.session !== undefined ? options.session : auto;
    this.session = isMediaSessionLike(candidate) ? candidate : null;
    this.metadataFactory = options.metadataFactory ?? defaultMetadataFactory;
  }

  get supported(): boolean {
    return this.session !== null;
  }

  setTrack(track: Track, artwork?: Artwork[]): void {
    if (!this.session) return;
    const list = artwork ?? resolveMediaArtwork(track, 'large');
    const init: { title: string; artist: string; album?: string; artwork?: Artwork[] } = {
      title: track.title,
      artist: track.artist,
    };
    if (track.album !== undefined) init.album = track.album;
    if (list.length > 0) init.artwork = list;
    try {
      this.session.metadata = this.metadataFactory(init);
    } catch {
      // Metadata failures must not break playback.
    }
  }

  setPlaybackState(state: MediaSessionPlaybackState): void {
    if (!this.session) return;
    try {
      this.session.playbackState = state;
    } catch {
      // ignore
    }
  }

  /** Sets the lock screen position. Returns false when the state is invalid or unsupported. */
  setPosition(duration: number, position: number, playbackRate = 1): boolean {
    const session = this.session;
    if (!session || typeof session.setPositionState !== 'function') return false;
    const state = clampPositionState({ duration, position, playbackRate });
    if (!state) return false;
    try {
      session.setPositionState(state);
      return true;
    } catch {
      return false;
    }
  }

  /** Registers play, pause, next, previous, seekto, seek by step and optional stop handlers. */
  bind(handlers: MediaSessionHandlers): void {
    const session = this.session;
    if (!session) return;
    for (const action of MEDIA_SESSION_ACTIONS) {
      const listener = actionListener(action, handlers);
      try {
        session.setActionHandler(action, listener);
        if (listener) this.registered.add(action);
        else this.registered.delete(action);
      } catch {
        // The browser does not support this action. Skip it.
      }
    }
  }

  /** Removes metadata, handlers and position state. */
  clear(): void {
    const session = this.session;
    if (!session) return;
    for (const action of [...this.registered]) {
      try {
        session.setActionHandler(action, null);
      } catch {
        // ignore
      }
    }
    this.registered.clear();
    try {
      session.metadata = null;
      session.playbackState = 'none';
    } catch {
      // ignore
    }
    try {
      session.setPositionState?.();
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.clear();
  }
}
