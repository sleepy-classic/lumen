/* Pure timing helpers for synced lyrics and karaoke mode. No runtime imports. */
import type { CountInState, KaraokePrefs, LyricLine } from './types';

/** Index of the line that is active at `position` (seconds), or -1 before the first line. */
export function activeLineIndex(lines: LyricLine[], position: number): number {
  if (!lines.length) return -1;
  let lo = 0;
  let hi = lines.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const t = lines[mid].time;
    if (t == null) return -1;
    if (t <= position) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

/**
 * Smooths the player position between shell updates.
 * `positionAtMs` is the `performance.now()` time when the shell sampled `position`.
 * While playing, the position advances at most `maxExtrapolationMs` so a stalled
 * player never runs away from the highlighted line.
 */
export function interpolatePosition(
  position: number,
  positionAtMs: number | undefined,
  nowMs: number,
  playing: boolean,
  maxExtrapolationMs = 1200,
): number {
  if (!playing || positionAtMs == null) return Math.max(0, position);
  const elapsed = Math.max(0, Math.min(maxExtrapolationMs, nowMs - positionAtMs));
  return Math.max(0, position) + elapsed / 1000;
}

/** Start position for a count-in: just before the first synced line, never below zero. */
export function karaokeStartPosition(lines: LyricLine[], leadInSeconds = 1.5): number {
  const first = lines.find((l) => l.time != null);
  if (!first || first.time == null) return 0;
  return Math.max(0, first.time - leadInSeconds);
}

export const COUNT_IN_BEATS = 4;
export const COUNT_IN_BPM = 90;

export function countInTotalMs(beats = COUNT_IN_BEATS, bpm = COUNT_IN_BPM): number {
  return (beats * 60_000) / bpm;
}

/** Visual state of the count-in at `elapsedMs` after it started. */
export function countInState(elapsedMs: number, beats = COUNT_IN_BEATS, bpm = COUNT_IN_BPM): CountInState {
  const beatMs = 60_000 / bpm;
  const total = beats * beatMs;
  if (elapsedMs >= total) return { active: false, beat: beats, total: beats, remainingMs: 0 };
  const elapsed = Math.max(0, elapsedMs);
  const beat = Math.min(beats, Math.floor(elapsed / beatMs) + 1);
  return { active: true, beat, total: beats, remainingMs: Math.max(0, Math.ceil(total - elapsed)) };
}

/** True when the line at `index` is the next line and karaoke mode must hide it. */
export function isNextLineHidden(index: number, activeIndex: number, prefs: Pick<KaraokePrefs, 'hideNext'>, karaokeOn: boolean): boolean {
  if (!karaokeOn || !prefs.hideNext) return false;
  if (!Number.isFinite(index)) return false;
  return index === activeIndex + 1;
}

/** Clamps the backing volume and returns the volume to send to the player. */
export function backingToPlayerVolume(baseVolume: number, backing: number): number {
  const base = Number.isFinite(baseVolume) ? Math.min(1, Math.max(0, baseVolume)) : 1;
  const b = Number.isFinite(backing) ? Math.min(1, Math.max(0, backing)) : 1;
  return base * b;
}

/** `m:ss` for short tracks, `h:mm:ss` for long ones. Negative values clamp to zero. */
export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Text of the line that should be highlighted now, for screen-reader labels and tests. */
export function activeLineText(lines: LyricLine[], position: number): string | null {
  const i = activeLineIndex(lines, position);
  return i >= 0 ? lines[i].text : null;
}
