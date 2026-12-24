import type { LoopState } from './types';
import { clamp, isFiniteNumber } from './util';

/** Shortest allowed A-B section in seconds. */
export const AB_MIN_LENGTH_SECONDS = 1;

export type SetLoopResult =
  | { ok: true; state: LoopState }
  | { ok: false; reason: 'no-a' | 'too-short'; state: LoopState };

/**
 * A-B loop state for one track. Pure logic: the playback core feeds it the current time
 * and seeks back to A when `check` returns a target.
 */
export class AbLoop {
  private a: number | null = null;
  private b: number | null = null;

  get state(): LoopState {
    return { a: this.a, b: this.b, active: this.a !== null && this.b !== null };
  }

  /** Sets A. An existing B that is too close to the new A is dropped. */
  setA(time: number): { ok: true; state: LoopState } {
    const a = clamp(isFiniteNumber(time) ? time : 0, 0, Number.MAX_SAFE_INTEGER);
    this.a = a;
    if (this.b !== null && this.b - a < AB_MIN_LENGTH_SECONDS) this.b = null;
    return { ok: true, state: this.state };
  }

  /** Sets B. Needs an A at least `AB_MIN_LENGTH_SECONDS` earlier. */
  setB(time: number): SetLoopResult {
    if (this.a === null) return { ok: false, reason: 'no-a', state: this.state };
    const b = isFiniteNumber(time) ? time : -Infinity;
    if (!Number.isFinite(b) || b - this.a < AB_MIN_LENGTH_SECONDS) {
      return { ok: false, reason: 'too-short', state: this.state };
    }
    this.b = b;
    return { ok: true, state: this.state };
  }

  clear(): LoopState {
    this.a = null;
    this.b = null;
    return this.state;
  }

  /** Returns the seek target (A) when time has reached B, otherwise null. */
  check(time: number): number | null {
    if (this.a === null || this.b === null) return null;
    return time >= this.b ? this.a : null;
  }
}
