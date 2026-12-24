/**
 * Sleep timer state and countdown helpers. Pure and clock-injectable.
 */

export const SLEEP_TIMER_OPTIONS = [15, 30, 45, 60] as const;
export type SleepMinutes = (typeof SLEEP_TIMER_OPTIONS)[number];

export interface SleepTimerState {
  /** Chosen length in minutes. */
  minutes: number;
  /** Epoch milliseconds when the timer ends, or null when idle. */
  endsAt: number | null;
}

export function idleSleepTimer(minutes: number = 30): SleepTimerState {
  return { minutes, endsAt: null };
}

export function isSleepMinutes(value: number): value is SleepMinutes {
  return (SLEEP_TIMER_OPTIONS as readonly number[]).includes(value);
}

export function startSleepTimer(minutes: number, nowMs: number): SleepTimerState {
  const safeMinutes = isSleepMinutes(minutes) ? minutes : 30;
  return { minutes: safeMinutes, endsAt: nowMs + safeMinutes * 60_000 };
}

export function stopSleepTimer(state: SleepTimerState): SleepTimerState {
  return { minutes: state.minutes, endsAt: null };
}

export function sleepTimerRemaining(state: SleepTimerState, nowMs: number): number {
  if (state.endsAt === null) return state.minutes * 60_000;
  return Math.max(0, state.endsAt - nowMs);
}

export function isSleepTimerDone(state: SleepTimerState, nowMs: number): boolean {
  return state.endsAt !== null && nowMs >= state.endsAt;
}

/** "29:58" — rounds up so the display never shows 00:00 early. */
export function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
