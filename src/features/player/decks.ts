import type { Track } from './types';
import type { FadeShape } from './crossfade';
import { scheduleDeckGain, type DeckChannel } from './audio-graph';
import { clamp, isFiniteNumber } from './util';

export type DeckEvent =
  | 'ended'
  | 'timeupdate'
  | 'durationchange'
  | 'loadedmetadata'
  | 'error'
  | 'playing'
  | 'waiting'
  | 'canplay'
  | 'pause'
  | 'play';

export type DeckEventHandler = (detail?: unknown) => void;

/**
 * One audio source. `HtmlDeck` is the browser implementation over `HTMLAudioElement`.
 * Tests use a fake deck with the same shape.
 */
export interface Deck {
  readonly slot: string;
  track: Track | null;
  readonly duration: number;
  readonly currentTime: number;
  readonly paused: boolean;
  load(track: Track, url: string, options: { preload: 'none' | 'metadata' | 'auto'; autoplay?: boolean }): void;
  play(): Promise<void>;
  pause(): void;
  seek(seconds: number): void;
  setRate(rate: number): void;
  setGain(value: number, seconds?: number, shape?: FadeShape): void;
  on(event: DeckEvent, handler: DeckEventHandler): () => void;
  dispose(): void;
}

const DECK_EVENTS: readonly DeckEvent[] = [
  'ended',
  'timeupdate',
  'durationchange',
  'loadedmetadata',
  'error',
  'playing',
  'waiting',
  'canplay',
  'pause',
  'play',
];

/**
 * Deck over one `HTMLAudioElement`.
 * With a DeckChannel, gain changes use Web Audio curves; without it they fall back to `element.volume`.
 */
export class HtmlDeck implements Deck {
  private readonly handlers = new Map<DeckEvent, Set<DeckEventHandler>>();
  private readonly cleanups: Array<() => void> = [];
  private channel: DeckChannel | null = null;
  private gainValue = 1;
  track: Track | null = null;

  constructor(
    readonly slot: string,
    readonly element: HTMLAudioElement,
    channel: DeckChannel | null = null,
  ) {
    try {
      element.preload = 'metadata';
      element.setAttribute('playsinline', '');
    } catch {
      // ignore
    }
    this.setChannel(channel);
    for (const type of DECK_EVENTS) {
      const listener = () => this.emit(type);
      element.addEventListener(type, listener);
      this.cleanups.push(() => element.removeEventListener(type, listener));
    }
  }

  /** Connects this deck to the audio graph. Pass null to detach the gain routing (element volume is used). */
  setChannel(channel: DeckChannel | null): void {
    this.channel = channel;
    if (channel) {
      try {
        channel.gain.gain.value = this.gainValue;
      } catch {
        // ignore
      }
    }
  }

  get connected(): boolean {
    return this.channel !== null;
  }

  get duration(): number {
    const value = this.element.duration;
    if (isFiniteNumber(value) && value > 0) return value;
    const hint = this.track?.duration;
    return isFiniteNumber(hint) && hint > 0 ? hint : 0;
  }

  get currentTime(): number {
    const value = this.element.currentTime;
    return isFiniteNumber(value) && value > 0 ? value : 0;
  }

  get paused(): boolean {
    return this.element.paused;
  }

  load(track: Track, url: string, options: { preload: 'none' | 'metadata' | 'auto'; autoplay?: boolean }): void {
    this.track = track;
    this.gainValue = 1;
    if (this.channel) {
      try {
        this.channel.gain.gain.value = 1;
      } catch {
        // ignore
      }
    } else {
      try {
        this.element.volume = 1;
      } catch {
        // ignore
      }
    }
    try {
      this.element.preload = options.preload;
      this.element.src = url;
      this.element.load();
    } catch {
      // A missing load() or src setter must not break state handling.
    }
    if (options.autoplay) {
      this.play().catch(() => undefined);
    }
  }

  play(): Promise<void> {
    try {
      const result = this.element.play();
      if (result && typeof result.then === 'function') return result;
      return Promise.resolve();
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  pause(): void {
    try {
      this.element.pause();
    } catch {
      // ignore
    }
  }

  seek(seconds: number): void {
    const target = Math.max(0, isFiniteNumber(seconds) ? seconds : 0);
    try {
      this.element.currentTime = target;
    } catch {
      // ignore
    }
  }

  setRate(rate: number): void {
    const value = clamp(isFiniteNumber(rate) ? rate : 1, 0.25, 4);
    try {
      this.element.playbackRate = value;
      const element = this.element as HTMLAudioElement & {
        preservesPitch?: boolean;
        webkitPreservesPitch?: boolean;
        mozPreservesPitch?: boolean;
      };
      if ('preservesPitch' in element) element.preservesPitch = true;
      element.webkitPreservesPitch = true;
      element.mozPreservesPitch = true;
    } catch {
      // ignore
    }
  }

  setGain(value: number, seconds = 0, shape: FadeShape = 'linear'): void {
    const target = Math.max(0, isFiniteNumber(value) ? value : 1);
    const from = this.gainValue;
    this.gainValue = target;
    if (this.channel) {
      scheduleDeckGain(this.channel.gain, from, target, seconds, shape, this.channel.now());
      return;
    }
    // Without the Web Audio graph only an instant element volume change is possible.
    try {
      this.element.volume = clamp(target, 0, 1);
    } catch {
      // ignore
    }
  }

  on(event: DeckEvent, handler: DeckEventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => {
      this.handlers.get(event)?.delete(handler);
    };
  }

  private emit(event: DeckEvent): void {
    const set = this.handlers.get(event);
    if (!set) return;
    for (const handler of [...set]) handler();
  }

  dispose(): void {
    for (const cleanup of this.cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
    this.handlers.clear();
    this.pause();
    this.track = null;
    try {
      this.element.removeAttribute('src');
      this.element.load();
    } catch {
      // ignore
    }
    this.channel?.disconnect();
    this.channel = null;
  }
}
