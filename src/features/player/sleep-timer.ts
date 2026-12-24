import type { SleepTimerState } from './types';
import { clamp, isFiniteNumber, type Scheduler } from './util';

export const SLEEP_MINUTE_OPTIONS = [5, 10, 15, 30, 45, 60] as const;
export const SLEEP_TIMER_TICK_MS = 250;

export interface SleepTimerOptions {
  scheduler: Scheduler;
  /** Fade-out length in seconds when the timer expires. 0 pauses at once. */
  fadeSeconds?: number;
  /** Called when the fade-out begins; usually `core.fadeOutAndPause(seconds)`. */
  onFadeStart?: (fadeSeconds: number) => void;
  /** Called when the timer expires; usually `core.pause()`. */
  onExpire?: () => void;
  onChange?: (state: SleepTimerState) => void;
}

/**
 * Sleep timer with three modes: a countdown in minutes (with fade-out), stop at the end of the
 * current track, or off. Time comes from the injected scheduler clock.
 */
export class SleepTimer {
  private readonly scheduler: Scheduler;
  private readonly onFadeStart?: (fadeSeconds: number) => void;
  private readonly onExpire?: () => void;
  private readonly onChange?: (state: SleepTimerState) => void;
  private fadeSeconds: number;
  private mode: 'off' | 'duration' | 'end-of-track' = 'off';
  private endsAt: number | null = null;
  private fading = false;
  private fadeStarted = false;
  private timerId: number | null = null;
  private lastEmittedSecond = -1;

  constructor(options: SleepTimerOptions) {
    this.scheduler = options.scheduler;
    this.fadeSeconds = clamp(isFiniteNumber(options.fadeSeconds) ? options.fadeSeconds : 5, 0, 30);
    this.onFadeStart = options.onFadeStart;
    this.onExpire = options.onExpire;
    this.onChange = options.onChange;
  }

  get state(): SleepTimerState {
    const remainingMs = this.endsAt !== null ? Math.max(0, this.endsAt - this.scheduler.now()) : 0;
    return { mode: this.mode, endsAt: this.endsAt, remainingMs, fading: this.fading };
  }

  setFadeSeconds(seconds: number): void {
    this.fadeSeconds = clamp(isFiniteNumber(seconds) ? seconds : 0, 0, 30);
  }

  /** Counts down from now and fades out at the end. */
  startMinutes(minutes: number): void {
    if (!isFiniteNumber(minutes) || minutes <= 0) {
      this.cancel();
      return;
    }
    this.clearTimer();
    this.mode = 'duration';
    this.endsAt = this.scheduler.now() + Math.min(minutes, 24 * 60) * 60000;
    this.fading = false;
    this.fadeStarted = false;
    this.lastEmittedSecond = -1;
    this.timerId = this.scheduler.setInterval(() => this.tick(), SLEEP_TIMER_TICK_MS);
    this.emitChange(true);
  }

  /** Stops when the current track ends. */
  startEndOfTrack(): void {
    this.clearTimer();
    this.mode = 'end-of-track';
    this.endsAt = null;
    this.fading = false;
    this.fadeStarted = false;
    this.emitChange(true);
  }

  cancel(): void {
    if (this.mode === 'off' && this.timerId === null) return;
    this.clearTimer();
    this.mode = 'off';
    this.endsAt = null;
    this.fading = false;
    this.fadeStarted = false;
    this.emitChange(true);
  }

  /** The player calls this when the current track ends naturally. */
  notifyTrackEnded(): void {
    if (this.mode !== 'end-of-track') return;
    this.expire();
  }

  /** Checks the clock. Runs on an interval while a countdown is active; public for tests. */
  tick(): void {
    if (this.mode !== 'duration' || this.endsAt === null) return;
    const now = this.scheduler.now();
    const remaining = this.endsAt - now;
    const fadeMs = clamp(this.fadeSeconds, 0, 30) * 1000;
    if (!this.fadeStarted && fadeMs > 0 && remaining <= fadeMs) {
      this.fadeStarted = true;
      this.fading = true;
      this.onFadeStart?.(clamp(this.fadeSeconds, 0, 30));
      this.emitChange(true);
    }
    if (remaining <= 0) {
      this.expire();
      return;
    }
    this.emitChange(false);
  }

  destroy(): void {
    this.clearTimer();
  }

  private expire(): void {
    this.clearTimer();
    this.mode = 'off';
    this.endsAt = null;
    this.fading = false;
    this.fadeStarted = false;
    this.emitChange(true);
    this.onExpire?.();
  }

  private clearTimer(): void {
    if (this.timerId !== null) {
      this.scheduler.clearInterval(this.timerId);
      this.timerId = null;
    }
  }

  private emitChange(force: boolean): void {
    if (!this.onChange) return;
    const state = this.state;
    const second = Math.ceil(state.remainingMs / 1000);
    if (!force && second === this.lastEmittedSecond) return;
    this.lastEmittedSecond = second;
    this.onChange(state);
  }
}
