import type { Locale } from './types';
import { t } from './strings';
import { clamp, clamp01, isFiniteNumber } from './util';

export interface SpectrumOptions {
  /** First frequency bin to use. Default 1 (bin 0 is DC). */
  minBin?: number;
  /** End bin (exclusive). Default the full array length. */
  maxBin?: number;
}

/**
 * Maps analyser frequency data (0..255 per bin) to bar heights (0..1).
 * Bar ranges grow logarithmically and each bar mixes the average and the maximum of its bins.
 */
export function computeSpectrumBars(freqData: ArrayLike<number>, barCount: number, options: SpectrumOptions = {}): Float32Array {
  const bars = Math.max(1, Math.floor(barCount));
  const out = new Float32Array(bars);
  const length = freqData?.length ?? 0;
  if (length === 0) return out;
  const minBin = clamp(Math.floor(options.minBin ?? 1), 0, Math.max(0, length - 1));
  const maxBin = clamp(Math.floor(options.maxBin ?? length), Math.min(length, minBin + 1), length);
  const origin = Math.max(1, minBin);
  const ratio = Math.max(1, maxBin / origin);
  for (let i = 0; i < bars; i += 1) {
    const f0 = i / bars;
    const f1 = (i + 1) / bars;
    let lo = Math.floor(origin * ratio ** f0);
    let hi = Math.ceil(origin * ratio ** f1);
    if (hi <= lo) hi = lo + 1;
    lo = clamp(lo, 0, length - 1);
    hi = clamp(hi, lo + 1, length);
    let sum = 0;
    let max = 0;
    for (let bin = lo; bin < hi; bin += 1) {
      const value = freqData[bin];
      sum += value;
      if (value > max) max = value;
    }
    const average = sum / (hi - lo);
    out[i] = clamp01((average * 0.6 + max * 0.4) / 255);
  }
  return out;
}

/** Attack/release smoothing. `dtMs` is the time since the last frame. */
export function smoothSpectrum(
  previous: ArrayLike<number>,
  next: ArrayLike<number>,
  dtMs: number,
  attackMs = 40,
  releaseMs = 240,
): Float32Array {
  const count = Math.max(previous.length, next.length);
  const out = new Float32Array(count);
  const dt = clamp(isFiniteNumber(dtMs) ? dtMs : 16.7, 0, 500);
  for (let i = 0; i < count; i += 1) {
    const prev = previous[i] ?? 0;
    const target = next[i] ?? 0;
    const tau = target > prev ? Math.max(1, attackMs) : Math.max(1, releaseMs);
    const factor = 1 - Math.exp(-dt / tau);
    out[i] = prev + (target - prev) * factor;
  }
  return out;
}

export const DEFAULT_VISUALIZER_COLORS = ['#8ab4f8', '#b8c4ff', '#f2b8c6'];

export interface VisualizerOptions {
  canvas: HTMLCanvasElement;
  analyser: AnalyserNode;
  /** Document for the visibility listener and default visibility check. */
  doc?: Document | null;
  /** Number of bars. Default 48. */
  bars?: number;
  /** Frame cap. Default 60. Data saver passes 12. */
  maxFps?: number;
  /** True or a function for `prefers-reduced-motion`. Static frame, no loop. */
  reducedMotion?: boolean | (() => boolean);
  /** Visibility source. Default: document.visibilityState is not `hidden`. */
  visibility?: () => boolean;
  raf?: (callback: FrameRequestCallback) => number;
  caf?: (id: number) => void;
  colors?: string[];
  locale?: Locale;
  label?: string;
}

/**
 * Spectrum visualizer driven by one AnalyserNode and one requestAnimationFrame loop.
 * The loop stops while the page is hidden. With reduced motion the visualizer draws one
 * static frame and redraws only on `invalidate()` or when the page becomes visible again.
 */
export class Visualizer {
  private readonly canvas: HTMLCanvasElement;
  private readonly analyser: AnalyserNode;
  private readonly doc: Document | null;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly raf: (callback: FrameRequestCallback) => number;
  private readonly caf: (id: number) => void;
  private readonly visibility: () => boolean;
  private readonly reducedMotionOption: boolean | (() => boolean);
  private readonly barCount: number;
  private colors: string[];
  private maxFps: number;
  private started = false;
  private destroyed = false;
  private frameId: number | null = null;
  private data: Uint8Array<ArrayBuffer> | null = null;
  private levels: Float32Array | null = null;
  private lastFrameTs = 0;
  private lastDrawTs = -Infinity;
  private hadFirstDraw = false;
  private readonly visibilityCleanup: (() => void) | null = null;

  constructor(options: VisualizerOptions) {
    this.canvas = options.canvas;
    this.analyser = options.analyser;
    this.doc = options.doc ?? (typeof document !== 'undefined' ? document : null);
    this.raf = options.raf ?? ((callback) => requestAnimationFrame(callback));
    this.caf = options.caf ?? ((id) => cancelAnimationFrame(id));
    this.visibility = options.visibility ?? (() => !this.doc || this.doc.visibilityState !== 'hidden');
    this.reducedMotionOption = options.reducedMotion ?? false;
    this.barCount = clamp(Math.floor(options.bars ?? 48), 8, 128);
    this.maxFps = clamp(options.maxFps ?? 60, 1, 60);
    this.colors = options.colors && options.colors.length > 0 ? [...options.colors] : [...DEFAULT_VISUALIZER_COLORS];
    try {
      this.ctx = this.canvas.getContext('2d');
    } catch {
      this.ctx = null;
    }
    try {
      this.canvas.setAttribute('role', 'img');
      this.canvas.setAttribute('aria-label', options.label ?? t(options.locale ?? 'en', 'visualizer'));
    } catch {
      // ignore
    }
    if (this.doc && typeof this.doc.addEventListener === 'function') {
      const listener = () => this.onVisibilityChange();
      this.doc.addEventListener('visibilitychange', listener);
      this.visibilityCleanup = () => this.doc?.removeEventListener('visibilitychange', listener);
    }
  }

  get isRunning(): boolean {
    return this.started;
  }

  get isReducedMotion(): boolean {
    if (typeof this.reducedMotionOption === 'function') {
      try {
        return this.reducedMotionOption() === true;
      } catch {
        return false;
      }
    }
    return this.reducedMotionOption === true;
  }

  start(): void {
    if (this.destroyed || this.started) return;
    this.started = true;
    if (this.isReducedMotion) {
      this.renderStatic();
      return;
    }
    if (!this.visibility()) return;
    this.schedule();
  }

  stop(): void {
    this.started = false;
    this.cancelFrame();
  }

  /** Redraws now: one static frame in reduced motion, or a normal frame when the loop is stopped. */
  invalidate(): void {
    if (this.destroyed) return;
    if (this.isReducedMotion) {
      this.renderStatic();
      return;
    }
    if (!this.started) this.drawFrame(16.7);
    // A running loop picks up new colours and sizes on its next frame.
  }

  setColors(colors: string[]): void {
    if (colors.length > 0) this.colors = [...colors];
    if (this.isReducedMotion && this.started) this.renderStatic();
  }

  setMaxFps(fps: number): void {
    this.maxFps = clamp(isFiniteNumber(fps) ? fps : 60, 1, 60);
    this.hadFirstDraw = false;
  }

  /** Called by the visibilitychange listener. Public so tests can trigger it directly. */
  onVisibilityChange(): void {
    if (this.destroyed || !this.started) return;
    if (!this.visibility()) {
      this.cancelFrame();
      return;
    }
    if (this.isReducedMotion) {
      this.renderStatic();
      return;
    }
    this.lastFrameTs = 0;
    this.schedule();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.started = false;
    this.cancelFrame();
    this.visibilityCleanup?.();
    this.ctx?.clearRect?.(0, 0, this.canvas.width, this.canvas.height);
  }

  // ---------------------------------------------------------------- internals

  private schedule(): void {
    if (this.frameId !== null || !this.started || this.destroyed) return;
    this.frameId = this.raf((ts) => this.frame(ts));
  }

  private cancelFrame(): void {
    if (this.frameId === null) return;
    const id = this.frameId;
    this.frameId = null;
    try {
      this.caf(id);
    } catch {
      // ignore
    }
  }

  private frame(timestamp: number): void {
    this.frameId = null;
    if (!this.started || this.destroyed) return;
    if (!this.visibility()) return;
    if (this.isReducedMotion) {
      this.renderStatic();
      return;
    }
    const ts = isFiniteNumber(timestamp) ? timestamp : 0;
    const minInterval = 1000 / this.maxFps;
    if (this.hadFirstDraw && ts - this.lastDrawTs < minInterval - 0.5) {
      this.schedule();
      return;
    }
    const dt = this.hadFirstDraw ? clamp(ts - this.lastFrameTs, 1, 250) : 16.7;
    this.lastFrameTs = ts;
    this.lastDrawTs = ts;
    this.hadFirstDraw = true;
    this.drawFrame(dt);
    this.schedule();
  }

  private readSpectrum(): Float32Array {
    const analyser = this.analyser;
    const binCount = Math.max(1, Math.floor(analyser.frequencyBinCount || 1));
    if (!this.data || this.data.length !== binCount) this.data = new Uint8Array(new ArrayBuffer(binCount));
    try {
      analyser.getByteFrequencyData(this.data);
    } catch {
      this.data.fill(0);
    }
    return computeSpectrumBars(this.data, this.barCount, { minBin: 1, maxBin: binCount });
  }

  private drawFrame(dtMs: number): void {
    const next = this.readSpectrum();
    const previous = this.levels && this.levels.length === next.length ? this.levels : new Float32Array(next.length);
    this.levels = smoothSpectrum(previous, next, dtMs);
    this.paint(this.levels);
  }

  private renderStatic(): void {
    if (!this.visibility()) return;
    const bars = this.readSpectrum();
    this.levels = bars;
    this.paint(bars);
  }

  private paint(levels: Float32Array): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const canvas = this.canvas;
    const win = this.doc?.defaultView ?? (typeof window !== 'undefined' ? window : null);
    const dpr = clamp(win?.devicePixelRatio ?? 1, 1, 3);
    const cssWidth = Math.max(1, Math.round(canvas.clientWidth || canvas.width / dpr || 300));
    const cssHeight = Math.max(1, Math.round(canvas.clientHeight || canvas.height / dpr || 56));
    const pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    const pixelHeight = Math.max(1, Math.round(cssHeight * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;

    ctx.save();
    if (typeof ctx.setTransform === 'function') ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    else ctx.scale?.(dpr, dpr);
    ctx.clearRect(0, 0, cssWidth, cssHeight);
    const count = levels.length;
    if (count === 0) {
      ctx.restore();
      return;
    }
    const pitch = cssWidth / count;
    const barWidth = Math.max(1.5, pitch * 0.62);
    const maxHeight = Math.max(2, cssHeight - 4);
    for (let i = 0; i < count; i += 1) {
      const amplitude = clamp01(levels[i]);
      const barHeight = Math.max(2, amplitude * maxHeight);
      const x = i * pitch + (pitch - barWidth) / 2;
      const y = (cssHeight - barHeight) / 2;
      ctx.fillStyle = this.colors[i % this.colors.length];
      if (typeof ctx.roundRect === 'function') {
        const radius = Math.min(barWidth / 2, 2);
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, radius);
        ctx.fill();
      } else {
        ctx.fillRect(x, y, barWidth, barHeight);
      }
    }
    ctx.restore();
  }
}
