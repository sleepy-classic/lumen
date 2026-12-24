import type { AudioSettings, DataPolicy, LoopState, RepeatMode, Track } from './types';
import { AbLoop, type SetLoopResult } from './ab-loop';
import { CROSSFADE_MAX_SECONDS, SPEED_MAX, SPEED_MIN, defaultSettings, resolveDataPolicy, resolveStream } from './audio-settings';
import { crossfadeDuration } from './crossfade';
import type { Deck } from './decks';
import { PlayQueue } from './queue';
import { clamp, Emitter, isFiniteNumber, realScheduler, type Scheduler } from './util';

export interface PlaybackSnapshot {
  track: Track | null;
  queueIndex: number;
  queueLength: number;
  playing: boolean;
  buffering: boolean;
  currentTime: number;
  duration: number;
  speed: number;
  repeat: RepeatMode;
  shuffle: boolean;
  crossfadeSeconds: number;
  gapless: boolean;
  /** True while two decks overlap or one deck fades out. */
  fading: boolean;
  ended: boolean;
  /** True while the sleep timer fades the active deck out. */
  fadingOut: boolean;
  loop: LoopState;
}

export type TrackChangeReason = 'load' | 'manual' | 'auto';

export interface PlaybackEvents {
  state: [PlaybackSnapshot];
  track: [Track, TrackChangeReason];
  time: [number, number];
  /** The queue played to its end. */
  ended: [];
  /** The active track ended naturally. `advanced` is true when the player moved to another track. */
  trackend: [{ advanced: boolean }];
  loop: [LoopState];
  error: [Error];
}

export interface PlaybackCoreOptions {
  tracks?: Track[];
  startIndex?: number;
  /** Creates the two decks ('a' and 'b'). One is active, the other preloads the next track. */
  createDeck: (slot: 'a' | 'b') => Deck;
  scheduler?: Scheduler;
  settings?: Partial<AudioSettings>;
  /** Called whenever a track is loaded or preloaded, so policy changes apply at once. */
  policy?: () => DataPolicy;
  resolveUrl?: (track: Track, policy: DataPolicy) => string;
  /** Interval of the playback tick in ms. Default 40. */
  tickMs?: number;
  /** How early the next deck starts when gapless playback is on, in seconds. Default 0.12. */
  gaplessLeadSeconds?: number;
  /** Return false to stop at the end of the current track instead of advancing (sleep "end of track"). */
  shouldAutoAdvance?: () => boolean;
}

type TransitionKind = 'crossfade' | 'gapless';

/** Rounds a fade length to whole milliseconds so gain automation gets clean numbers. */
function roundSeconds(seconds: number): number {
  return Math.round(seconds * 1000) / 1000;
}

interface ActiveFade {
  outgoing: Deck;
  endsAt: number;
  timerId: number;
  kind: TransitionKind;
}

interface SleepFade {
  timerId: number;
}

/**
 * Transport and audio behaviour on two shared decks.
 * Owns queue order, auto advance, crossfade, gapless handoff, playback speed and A-B loop.
 * Equalizer, bass boost and normalisation live in the AudioGraph; this class only calls the decks.
 */
export class PlaybackCore {
  readonly events = new Emitter<PlaybackEvents>();
  readonly queue: PlayQueue;
  readonly abLoop = new AbLoop();

  private readonly decks: [Deck, Deck];
  private active: 0 | 1 = 0;
  private readonly scheduler: Scheduler;
  private readonly createDeck: PlaybackCoreOptions['createDeck'];
  private readonly policyProvider: () => DataPolicy;
  private readonly resolveUrl: (track: Track, policy: DataPolicy) => string;
  private readonly tickMs: number;
  private readonly gaplessLead: number;
  private readonly shouldAutoAdvance?: () => boolean;
  private readonly cleanups: Array<() => void> = [];

  private crossfadeSeconds = 0;
  private gapless = true;
  private speed = 1;
  private playing = false;
  private buffering = false;
  private ended = false;
  private fade: ActiveFade | null = null;
  private sleepFade: SleepFade | null = null;
  private tickerId: number | null = null;
  private disposed = false;

  constructor(options: PlaybackCoreOptions) {
    const settings: AudioSettings = { ...defaultSettings(), ...(options.settings ?? {}) };
    this.scheduler = options.scheduler ?? realScheduler;
    this.createDeck = options.createDeck;
    this.tickMs = Math.max(10, options.tickMs ?? 40);
    this.gaplessLead = clamp(isFiniteNumber(options.gaplessLeadSeconds) ? options.gaplessLeadSeconds : 0.12, 0.02, 0.5);
    this.shouldAutoAdvance = options.shouldAutoAdvance;
    this.crossfadeSeconds = clamp(settings.crossfadeSeconds, 0, CROSSFADE_MAX_SECONDS);
    this.gapless = settings.gapless;
    this.speed = clamp(settings.speed, SPEED_MIN, SPEED_MAX);
    this.policyProvider = options.policy ?? (() => resolveDataPolicy(settings));
    this.resolveUrl = options.resolveUrl ?? ((track, policy) => resolveStream(track, policy.effectiveQuality));
    this.queue = new PlayQueue([], { shuffle: settings.shuffle, repeat: settings.repeat });

    const deckA = this.createDeck('a');
    const deckB = this.createDeck('b');
    this.decks = [deckA, deckB];
    for (const deck of this.decks) {
      this.cleanups.push(deck.on('ended', () => this.handleDeckEnded(deck)));
      this.cleanups.push(deck.on('waiting', () => this.handleDeckWaiting(deck)));
      this.cleanups.push(deck.on('playing', () => this.handleDeckPlaying(deck)));
      this.cleanups.push(deck.on('canplay', () => this.handleDeckPlaying(deck)));
      this.cleanups.push(deck.on('error', () => this.handleDeckError(deck)));
      this.cleanups.push(deck.on('durationchange', () => this.handleDurationChange(deck)));
    }

    const tracks = options.tracks ?? [];
    if (tracks.length > 0) this.load(tracks, options.startIndex ?? 0, { autoplay: false });
  }

  // ---------------------------------------------------------------- getters

  get activeDeck(): Deck {
    return this.decks[this.active];
  }

  get standbyDeck(): Deck {
    return this.decks[1 - this.active];
  }

  get activeSlot(): 'a' | 'b' {
    return this.decks[this.active].slot === 'b' ? 'b' : 'a';
  }

  get currentTrack(): Track | null {
    return this.queue.current;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentTime(): number {
    return this.activeDeck.currentTime;
  }

  get duration(): number {
    return this.activeDuration();
  }

  get loopState(): LoopState {
    return this.abLoop.state;
  }

  get snapshot(): PlaybackSnapshot {
    const track = this.queue.current;
    return {
      track,
      queueIndex: this.queue.currentIndex,
      queueLength: this.queue.length,
      playing: this.playing,
      buffering: this.buffering,
      currentTime: this.activeDeck.currentTime,
      duration: this.activeDuration(),
      speed: this.speed,
      repeat: this.queue.repeat,
      shuffle: this.queue.shuffle,
      crossfadeSeconds: this.crossfadeSeconds,
      gapless: this.gapless,
      fading: this.fade !== null,
      ended: this.ended,
      fadingOut: this.sleepFade !== null,
      loop: this.abLoop.state,
    };
  }

  // ---------------------------------------------------------------- loading and transport

  /** Replaces the queue and starts at `startIndex` (index in the natural track list). */
  load(tracks: Track[], startIndex = 0, options: { autoplay?: boolean } = {}): void {
    if (this.disposed) return;
    this.finishTransition();
    this.cancelSleepFade();
    this.stopTicker();
    this.pauseDeckRaw(this.decks[0]);
    this.pauseDeckRaw(this.decks[1]);
    this.active = 0;
    this.decks[0].setGain(1, 0);
    this.decks[1].setGain(0, 0);
    this.queue.setTracks(tracks, startIndex);
    this.playing = false;
    this.buffering = false;
    this.ended = false;
    this.abLoop.clear();
    this.events.emit('loop', this.abLoop.state);
    const track = this.queue.current;
    if (!track) {
      this.emitState();
      return;
    }
    this.startOnActiveDeck(track, 'load', options.autoplay === true);
  }

  play(): void {
    if (this.disposed) return;
    const track = this.queue.current;
    if (!track) return;
    this.cancelSleepFade();
    if (this.ended) {
      this.ended = false;
      const entry = this.queue.rewindToStart();
      if (entry) {
        this.startOnActiveDeck(entry.track, 'load', true);
        return;
      }
    }
    const deck = this.activeDeck;
    if (this.playing && !deck.paused) return;
    if (this.fade) {
      this.playing = true;
      this.startTicker();
      this.emitState();
      return;
    }
    const duration = this.activeDuration();
    if (duration > 0 && deck.currentTime >= duration - 0.02) deck.seek(0);
    this.startPlaying(deck);
    this.emitState();
  }

  pause(): void {
    if (this.disposed) return;
    if (this.fade) this.finishTransition();
    this.cancelSleepFade();
    this.pauseDeckRaw(this.activeDeck);
    this.activeDeck.setGain(1, 0);
    this.playing = false;
    this.stopTicker();
    this.emitState();
  }

  toggle(): void {
    if (this.playing) this.pause();
    else this.play();
  }

  seek(seconds: number): void {
    if (this.disposed || !this.queue.current) return;
    if (this.fade) this.finishTransition();
    const duration = this.activeDuration();
    const target = clamp(isFiniteNumber(seconds) ? seconds : 0, 0, duration > 0 ? duration : Number.MAX_SAFE_INTEGER);
    this.activeDeck.seek(target);
    this.events.emit('time', target, duration);
    this.emitState();
  }

  seekBy(delta: number): void {
    this.seek(this.activeDeck.currentTime + (isFiniteNumber(delta) ? delta : 0));
  }

  /** Manual next. Returns false when the queue has no next entry. */
  next(): boolean {
    if (this.disposed || !this.queue.current) return false;
    if (this.fade) this.finishTransition();
    this.cancelSleepFade();
    const entry = this.queue.advance(false);
    if (!entry) return false;
    this.startOnActiveDeck(entry.track, 'manual', this.playing);
    return true;
  }

  /** Adds a track after the current entry (next) or at the end of the queue. */
  addToQueue(track: Track, next = false): void {
    if (this.disposed) return;
    this.queue.insert(track, next);
    this.preloadNext();
    this.emitState();
  }

  /** Jumps to a play-order position and starts that track. */
  jumpToQueue(orderPosition: number, autoplay = true): boolean {
    if (this.disposed || this.queue.length === 0) return false;
    if (orderPosition === this.queue.currentOrderPosition) {
      if (autoplay) this.play();
      return true;
    }
    const entry = this.queue.jumpTo(orderPosition);
    if (!entry) return false;
    if (this.fade) this.finishTransition();
    this.cancelSleepFade();
    this.startOnActiveDeck(entry.track, 'manual', autoplay);
    return true;
  }

  /** Removes an upcoming entry without touching the current track. */
  removeFromQueue(orderPosition: number): boolean {
    if (this.disposed) return false;
    if (!this.queue.removeAt(orderPosition)) return false;
    this.preloadNext();
    this.emitState();
    return true;
  }

  /** Previous track, or restart the current track when it has played for more than 3 seconds. */
  prev(): void {
    if (this.disposed || !this.queue.current) return;
    if (this.fade) this.finishTransition();
    this.cancelSleepFade();
    if (this.activeDeck.currentTime > 3) {
      this.seek(0);
      return;
    }
    const entry = this.queue.prev();
    if (!entry) {
      this.seek(0);
      return;
    }
    this.startOnActiveDeck(entry.track, 'manual', this.playing);
  }

  // ---------------------------------------------------------------- settings that live in the core

  setSpeed(rate: number): void {
    this.speed = clamp(isFiniteNumber(rate) ? rate : 1, SPEED_MIN, SPEED_MAX);
    for (const deck of this.decks) deck.setRate(this.speed);
    this.emitState();
  }

  setCrossfade(seconds: number): void {
    this.crossfadeSeconds = Math.round(clamp(isFiniteNumber(seconds) ? seconds : 0, 0, CROSSFADE_MAX_SECONDS) * 10) / 10;
    this.preloadNext();
    this.emitState();
  }

  setGapless(on: boolean): void {
    this.gapless = on === true;
    this.preloadNext();
    this.emitState();
  }

  setRepeat(mode: RepeatMode): void {
    this.queue.setRepeat(mode);
    this.preloadNext();
    this.emitState();
  }

  setShuffle(on: boolean): void {
    this.queue.setShuffle(on === true);
    this.preloadNext();
    this.emitState();
  }

  /** Re-evaluates data policy (for example after data saver changed) and updates the preload. */
  refreshPolicy(): void {
    this.preloadNext();
  }

  // ---------------------------------------------------------------- A-B loop

  setLoopA(): SetLoopResult {
    const result = this.abLoop.setA(this.activeDeck.currentTime);
    this.events.emit('loop', result.state);
    this.emitState();
    return result;
  }

  setLoopB(): SetLoopResult {
    const result = this.abLoop.setB(this.activeDeck.currentTime);
    this.events.emit('loop', result.state);
    this.emitState();
    return result;
  }

  clearLoop(): void {
    const state = this.abLoop.clear();
    this.events.emit('loop', state);
    this.emitState();
  }

  // ---------------------------------------------------------------- sleep fade

  /** Fades the active deck out over `seconds`, then pauses. A second call replaces the first. */
  fadeOutAndPause(seconds: number): void {
    if (this.disposed || !this.queue.current) return;
    if (this.fade) this.finishTransition();
    if (this.sleepFade) {
      this.scheduler.clearTimeout(this.sleepFade.timerId);
      this.sleepFade = null;
    }
    const fade = clamp(isFiniteNumber(seconds) ? seconds : 0, 0, 30);
    const deck = this.activeDeck;
    if (fade <= 0.001) {
      this.pause();
      return;
    }
    deck.setGain(0, fade, 'out');
    const timerId = this.scheduler.setTimeout(() => {
      if (!this.sleepFade) return;
      this.sleepFade = null;
      this.pause();
    }, fade * 1000 + 5);
    this.sleepFade = { timerId };
    this.emitState();
  }

  // ---------------------------------------------------------------- tick

  /** One playback tick. Runs every `tickMs` while playing; public so tests can drive it directly. */
  tick(): void {
    if (this.disposed || !this.playing || !this.queue.current) return;
    const deck = this.activeDeck;
    const time = deck.currentTime;
    const duration = this.activeDuration();
    this.events.emit('time', time, duration);
    if (this.fade) return;

    const loopTarget = this.abLoop.check(time);
    if (loopTarget !== null) {
      deck.seek(loopTarget);
      this.events.emit('time', loopTarget, duration);
      return;
    }

    if (this.sleepFade) return;
    if (!this.canAutoAdvance()) return;
    const next = this.queue.peekNext(true);
    if (!next || next.same || duration <= 0) return;
    const remaining = duration - time;
    if (remaining <= 0) return;

    if (this.crossfadeSeconds > 0) {
      if (remaining <= this.crossfadeSeconds + 0.02 && time >= 0.5) {
        const fadeSeconds = roundSeconds(Math.max(0.05, crossfadeDuration(remaining, this.crossfadeSeconds)));
        this.beginTransition(next.track, 'crossfade', fadeSeconds);
      }
      return;
    }

    if (this.gapless && remaining <= this.gaplessLead && this.standbyHas(next.track)) {
      this.beginTransition(next.track, 'gapless', roundSeconds(Math.max(0.02, remaining)));
    }
  }

  // ---------------------------------------------------------------- deck events

  private handleDeckEnded(deck: Deck): void {
    if (this.disposed || deck !== this.activeDeck || this.fade) return;
    const time = deck.currentTime;
    const loopTarget = this.abLoop.check(time);
    if (loopTarget !== null) {
      deck.seek(loopTarget);
      this.safePlay(deck);
      return;
    }
    if (!this.canAutoAdvance()) {
      this.playing = false;
      this.stopTicker();
      this.pauseDeckRaw(deck);
      this.events.emit('trackend', { advanced: false });
      this.emitState();
      return;
    }
    const entry = this.queue.advance(true);
    if (!entry) {
      this.finishQueue();
      return;
    }
    if (entry.same) {
      deck.seek(0);
      this.safePlay(deck);
      this.events.emit('trackend', { advanced: false });
      this.emitState();
      return;
    }
    this.events.emit('trackend', { advanced: true });
    const standbyIndex: 0 | 1 = this.active === 0 ? 1 : 0;
    const standby = this.decks[standbyIndex];
    const policy = this.policyProvider();
    if (this.gapless && policy.preloadNext && standby.track?.id === entry.track.id) {
      // Gapless handoff without preload lead (for example after a background tab did not tick).
      standby.seek(0);
      standby.setRate(this.speed);
      standby.setGain(1, 0);
      this.active = standbyIndex;
      this.abLoop.clear();
      this.events.emit('loop', this.abLoop.state);
      this.playing = true;
      this.buffering = false;
      this.startTicker();
      this.safePlay(standby);
      this.pauseDeckRaw(deck);
      deck.setGain(0, 0);
      this.events.emit('track', entry.track, 'auto');
      this.emitState();
      this.preloadNext();
      return;
    }
    this.startOnActiveDeck(entry.track, 'auto', true);
  }

  private handleDeckWaiting(deck: Deck): void {
    if (this.disposed || deck !== this.activeDeck || this.buffering) return;
    this.buffering = true;
    this.emitState();
  }

  private handleDeckPlaying(deck: Deck): void {
    if (this.disposed || deck !== this.activeDeck) return;
    if (this.buffering) {
      this.buffering = false;
      this.emitState();
    }
    if (this.playing && this.tickerId === null) this.startTicker();
  }

  private handleDeckError(deck: Deck): void {
    if (this.disposed || deck !== this.activeDeck) return;
    this.events.emit('error', new Error('The audio element reported an error'));
  }

  private handleDurationChange(deck: Deck): void {
    if (this.disposed || deck !== this.activeDeck) return;
    this.emitState();
  }

  // ---------------------------------------------------------------- internal helpers

  private canAutoAdvance(): boolean {
    return this.shouldAutoAdvance ? this.shouldAutoAdvance() !== false : true;
  }

  private activeDuration(): number {
    const fromDeck = this.activeDeck.duration;
    if (isFiniteNumber(fromDeck) && fromDeck > 0) return fromDeck;
    const hint = this.queue.current?.duration;
    return isFiniteNumber(hint) && hint > 0 ? hint : 0;
  }

  private standbyHas(track: Track): boolean {
    return this.standbyDeck.track?.id === track.id;
  }

  private startOnActiveDeck(track: Track, reason: TrackChangeReason, autoplay: boolean): void {
    this.cancelSleepFade();
    const deck = this.activeDeck;
    const policy = this.policyProvider();
    deck.load(track, this.resolveUrl(track, policy), { preload: policy.preload, autoplay: false });
    deck.seek(0);
    deck.setRate(this.speed);
    deck.setGain(1, 0);
    this.buffering = false;
    this.ended = false;
    this.abLoop.clear();
    this.events.emit('loop', this.abLoop.state);
    if (autoplay) {
      this.startPlaying(deck);
    } else {
      this.playing = false;
      this.stopTicker();
    }
    this.events.emit('track', track, reason);
    this.emitState();
    this.preloadNext();
  }

  private preloadNext(): void {
    if (this.disposed || this.fade) return;
    const standby = this.standbyDeck;
    const policy = this.policyProvider();
    const wantsPreload = this.crossfadeSeconds > 0 || this.gapless;
    const entry = this.queue.peekNext(true);
    if (!policy.preloadNext || !wantsPreload || !entry || entry.same) {
      if (!standby.paused) this.pauseDeckRaw(standby);
      return;
    }
    if (standby.track?.id === entry.track.id) {
      standby.seek(0);
      standby.setGain(0, 0);
      standby.setRate(this.speed);
      return;
    }
    standby.load(entry.track, this.resolveUrl(entry.track, policy), { preload: policy.preload === 'none' ? 'metadata' : policy.preload, autoplay: false });
    standby.seek(0);
    standby.setRate(this.speed);
    standby.setGain(0, 0);
  }

  private beginTransition(track: Track, kind: TransitionKind, fadeSeconds: number): void {
    const outgoingIndex = this.active;
    const outgoing = this.decks[outgoingIndex];
    const incomingIndex: 0 | 1 = outgoingIndex === 0 ? 1 : 0;
    const incoming = this.decks[incomingIndex];
    const policy = this.policyProvider();
    const needsLoad = incoming.track?.id !== track.id;
    if (needsLoad) {
      incoming.load(track, this.resolveUrl(track, policy), { preload: policy.preload, autoplay: false });
    }
    incoming.seek(0);
    incoming.setRate(this.speed);
    if (kind === 'crossfade') {
      incoming.setGain(0, 0);
      incoming.setGain(1, fadeSeconds, 'in');
      outgoing.setGain(0, fadeSeconds, 'out');
    } else {
      incoming.setGain(1, 0);
      outgoing.setGain(0, fadeSeconds, 'out');
    }

    const advanced = this.queue.advance(true);
    this.active = incomingIndex;
    this.abLoop.clear();
    this.events.emit('loop', this.abLoop.state);
    this.playing = true;
    this.buffering = false;
    this.ended = false;
    this.startTicker();
    this.safePlay(incoming);

    const fadeMs = fadeSeconds * 1000;
    const timerId = this.scheduler.setTimeout(() => this.finishTransition(), fadeMs + 5);
    this.fade = { outgoing, endsAt: this.scheduler.now() + fadeMs, timerId, kind };
    this.events.emit('trackend', { advanced: advanced !== null });
    this.events.emit('track', track, 'auto');
    this.emitState();
  }

  private finishTransition(): void {
    const fade = this.fade;
    if (!fade) return;
    this.fade = null;
    this.scheduler.clearTimeout(fade.timerId);
    this.pauseDeckRaw(fade.outgoing);
    fade.outgoing.setGain(0, 0);
    this.activeDeck.setGain(1, 0);
    this.preloadNext();
    this.emitState();
  }

  private finishQueue(): void {
    this.playing = false;
    this.ended = true;
    this.buffering = false;
    this.stopTicker();
    const deck = this.activeDeck;
    this.pauseDeckRaw(deck);
    deck.setGain(1, 0);
    this.events.emit('ended');
    this.emitState();
  }

  private startPlaying(deck: Deck): void {
    this.playing = true;
    this.ended = false;
    this.startTicker();
    this.safePlay(deck);
  }

  private safePlay(deck: Deck): void {
    let result: Promise<void>;
    try {
      result = deck.play();
    } catch (error) {
      this.handlePlayFailure(deck, error);
      return;
    }
    if (result && typeof result.then === 'function') {
      result.catch((error: unknown) => this.handlePlayFailure(deck, error));
    }
  }

  private handlePlayFailure(deck: Deck, error: unknown): void {
    if (this.disposed || deck !== this.activeDeck || !this.playing) return;
    this.playing = false;
    this.buffering = false;
    this.stopTicker();
    this.events.emit('error', error instanceof Error ? error : new Error(String(error)));
    this.emitState();
  }

  private pauseDeckRaw(deck: Deck): void {
    try {
      deck.pause();
    } catch {
      // ignore
    }
  }

  private cancelSleepFade(): void {
    if (!this.sleepFade) return;
    this.scheduler.clearTimeout(this.sleepFade.timerId);
    this.sleepFade = null;
    if (!this.fade) this.activeDeck.setGain(1, 0);
  }

  private startTicker(): void {
    if (this.tickerId !== null) return;
    this.tickerId = this.scheduler.setInterval(() => this.tick(), this.tickMs);
  }

  private stopTicker(): void {
    if (this.tickerId === null) return;
    this.scheduler.clearInterval(this.tickerId);
    this.tickerId = null;
  }

  private emitState(): void {
    this.events.emit('state', this.snapshot);
  }

  destroy(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.playing = false;
    this.buffering = false;
    this.stopTicker();
    if (this.fade) this.scheduler.clearTimeout(this.fade.timerId);
    this.fade = null;
    if (this.sleepFade) this.scheduler.clearTimeout(this.sleepFade.timerId);
    this.sleepFade = null;
    for (const cleanup of this.cleanups.splice(0)) cleanup();
    for (const deck of this.decks) {
      this.pauseDeckRaw(deck);
      deck.dispose();
    }
    this.events.clear();
  }
}
