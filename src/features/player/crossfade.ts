import { clamp01, isFiniteNumber } from './util';

/** Fade shapes. `in` and `out` are equal-power curves for crossfades. */
export type FadeShape = 'in' | 'out' | 'linear';

/** Shape value at normalised time t (0..1). `in` rises from 0 to 1, `out` falls from 1 to 0. */
export function fadeShape(shape: FadeShape, t: number): number {
  const x = clamp01(t);
  if (shape === 'in') return Math.sin((x * Math.PI) / 2);
  if (shape === 'out') return Math.cos((x * Math.PI) / 2);
  return x;
}

/** Gain at normalised time t for a fade from `from` to `to`. */
export function fadeValue(from: number, to: number, t: number, shape: FadeShape = 'linear'): number {
  const shaped = fadeShape(shape, t);
  return shape === 'out' ? to + (from - to) * shaped : from + (to - from) * shaped;
}

/** Curve for `AudioParam.setValueCurveAtTime`. */
export function fadeCurve(from: number, to: number, shape: FadeShape, points = 32): Float32Array {
  const count = Math.max(2, Math.floor(points));
  const curve = new Float32Array(count);
  for (let i = 0; i < count; i += 1) curve[i] = fadeValue(from, to, i / (count - 1), shape);
  return curve;
}

/** Crossfade length for a fade that starts with `remainingSeconds` left in the current track. */
export function crossfadeDuration(remainingSeconds: number, settingSeconds: number): number {
  if (!isFiniteNumber(remainingSeconds) || !isFiniteNumber(settingSeconds)) return 0;
  if (remainingSeconds <= 0 || settingSeconds <= 0) return 0;
  return Math.min(remainingSeconds, settingSeconds);
}
