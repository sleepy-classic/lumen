import type { Locale, LoopState } from './types';
import { t } from './strings';
import { clamp, clamp01, formatTime, isFiniteNumber } from './util';

export interface WaveformColors {
  played: string;
  unplayed: string;
  thumb: string;
  loopRegion: string;
  loopMarker: string;
}

export const DEFAULT_WAVEFORM_COLORS: WaveformColors = {
  played: '#8ab4f8',
  unplayed: 'rgba(255, 255, 255, 0.28)',
  thumb: '#ffffff',
  loopRegion: 'rgba(138, 180, 248, 0.20)',
  loopMarker: '#f2b8c6',
};

/** Maps a pointer x position to a 0..1 progress value, clamped to the bar. */
export function progressFromClientX(clientX: number, left: number, width: number): number {
  if (!isFiniteNumber(clientX) || !isFiniteNumber(left) || !isFiniteNumber(width) || width <= 0) return 0;
  return clamp01((clientX - left) / width);
}

/** Resamples peaks to a bar count. Each bar takes the largest peak it covers. */
export function resamplePeaks(peaks: ArrayLike<number>, bars: number): Float32Array {
  const count = Math.max(0, Math.floor(bars));
  const out = new Float32Array(count);
  const length = peaks?.length ?? 0;
  if (count === 0 || length === 0) return out;
  for (let i = 0; i < count; i += 1) {
    const start = Math.floor((i * length) / count);
    const end = Math.min(length, Math.max(start + 1, Math.floor(((i + 1) * length) / count)));
    let max = 0;
    for (let j = start; j < end; j += 1) {
      const value = Math.abs(peaks[j]);
      if (value > max) max = value;
    }
    out[i] = max;
  }
  return out;
}

/** Display gain for quiet tracks. Capped at 4x so noise does not fill the bar. */
export function displayGain(peaks: ArrayLike<number> | null | undefined): number {
  if (!peaks || peaks.length === 0) return 1;
  let max = 0;
  for (let i = 0; i < peaks.length; i += 1) {
    const value = Math.abs(peaks[i]);
    if (value > max) max = value;
  }
  if (max < 0.02) return 1;
  return Math.min(4, 0.92 / max);
}

/** Bar count for a width in CSS pixels: about one bar per 6 px. */
export function barCountForWidth(widthCss: number): number {
  if (!isFiniteNumber(widthCss) || widthCss <= 0) return 24;
  return Math.round(clamp(widthCss / 6, 24, 180));
}

export interface WaveformSeekBarOptions {
  doc?: Document;
  peaks?: ArrayLike<number> | null;
  duration?: number;
  position?: number;
  locale?: Locale;
  /** Track title, used for the aria label "Seek in {title}". */
  title?: string;
  /** Fixed aria label. Overrides the title-based label. */
  label?: string;
  /** Height of the bar in CSS pixels. Default 56, above the 44 px touch minimum. */
  height?: number;
  /** Window resize fallback when ResizeObserver is missing. */
  observeResize?: boolean;
  /** Throttle in ms for live `onScrub` calls while dragging. 0 calls on every move. */
  livePreviewMs?: number;
  colors?: Partial<WaveformColors>;
  onChange?: (seconds: number) => void;
  onScrub?: (seconds: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
}

interface ScrubState {
  pointerId: number;
  seconds: number;
  lastPreviewAt: number;
}

const KEY_STEP_SECONDS = 5;
const KEY_STEP_LARGE_SECONDS = 15;

/**
 * Canvas waveform seek bar with pointer, touch and keyboard scrubbing.
 * The thumb and the played part follow the pointer at once; `onScrub` gives throttled
 * preview positions while dragging and `onChange` fires with the committed position.
 */
export class WaveformSeekBar {
  readonly element: HTMLDivElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private readonly doc: Document;
  private readonly win: (Window & typeof globalThis) | null;
  private readonly height: number;
  private readonly livePreviewMs: number;
  private peaks: ArrayLike<number> | null;
  private duration: number;
  private position: number;
  private scrub: ScrubState | null = null;
  private loop: LoopState | null = null;
  private locale: Locale;
  private title: string;
  private fixedLabel: string | null;
  private colors: WaveformColors;
  private dpr = 1;
  private destroyed = false;
  private resizeObserver: ResizeObserver | null = null;
  private readonly cleanups: Array<() => void> = [];

  onChange?: (seconds: number) => void;
  onScrub?: (seconds: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;

  constructor(options: WaveformSeekBarOptions = {}) {
    this.doc = options.doc ?? document;
    this.win = (this.doc.defaultView as (Window & typeof globalThis) | null) ?? null;
    this.peaks = options.peaks ?? null;
    this.duration = isFiniteNumber(options.duration) && options.duration > 0 ? options.duration : 0;
    this.position = isFiniteNumber(options.position) ? clamp(options.position, 0, Math.max(0, this.duration)) : 0;
    this.locale = options.locale ?? 'en';
    this.title = options.title ?? '';
    this.fixedLabel = options.label ?? null;
    this.height = Math.max(44, options.height ?? 56);
    this.livePreviewMs = options.livePreviewMs ?? 150;
    this.colors = { ...DEFAULT_WAVEFORM_COLORS, ...(options.colors ?? {}) };
    this.onChange = options.onChange;
    this.onScrub = options.onScrub;
    this.onScrubStart = options.onScrubStart;
    this.onScrubEnd = options.onScrubEnd;

    this.element = this.doc.createElement('div');
    this.element.className = 'lm-wave';
    this.element.setAttribute('role', 'slider');
    this.element.setAttribute('tabindex', '0');
    this.element.setAttribute('aria-orientation', 'horizontal');
    this.element.style.setProperty('--lm-wave-height', `${this.height}px`);
    this.element.style.height = `${this.height}px`;

    this.canvas = this.doc.createElement('canvas');
    this.canvas.className = 'lm-wave__canvas';
    this.canvas.setAttribute('aria-hidden', 'true');
    this.canvas.style.width = '100%';
    this.canvas.style.height = `${this.height}px`;
    this.canvas.style.display = 'block';
    this.canvas.style.pointerEvents = 'none';
    this.element.appendChild(this.canvas);

    this.ctx = this.createContext();
    this.bindEvents();
    this.observeResize(options.observeResize !== false);
    this.syncAria();
    this.draw();
  }

  private createContext(): CanvasRenderingContext2D | null {
    try {
      return this.canvas.getContext('2d');
    } catch {
      return null;
    }
  }

  private listen(target: EventTarget, type: string, handler: EventListener, options?: AddEventListenerOptions): void {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  private bindEvents(): void {
    this.listen(this.element, 'pointerdown', ((event: PointerEvent) => this.handlePointerDown(event)) as EventListener);
    this.listen(this.element, 'pointermove', ((event: PointerEvent) => this.handlePointerMove(event)) as EventListener);
    this.listen(this.element, 'pointerup', ((event: PointerEvent) => this.handlePointerEnd(event, true)) as EventListener);
    this.listen(this.element, 'pointercancel', ((event: PointerEvent) => this.handlePointerEnd(event, false)) as EventListener);
    this.listen(this.element, 'lostpointercapture', ((event: PointerEvent) => this.handlePointerEnd(event, true)) as EventListener);
    this.listen(this.element, 'keydown', ((event: KeyboardEvent) => this.handleKeyDown(event)) as EventListener);
  }

  private observeResize(enabled: boolean): void {
    if (!enabled) return;
    const Observer = (this.win as unknown as { ResizeObserver?: typeof ResizeObserver } | null)?.ResizeObserver ??
      (typeof ResizeObserver !== 'undefined' ? ResizeObserver : undefined);
    if (Observer) {
      try {
        this.resizeObserver = new Observer(() => this.resize());
        this.resizeObserver.observe(this.element);
      } catch {
        this.resizeObserver = null;
      }
    }
  }

  // ---------------------------------------------------------------- public API

  /** Current displayed position in seconds: the drag position while scrubbing, else playback. */
  getDisplaySeconds(): number {
    if (this.scrub) return this.scrub.seconds;
    return clamp(this.position, 0, Math.max(0, this.duration));
  }

  get isScrubbing(): boolean {
    return this.scrub !== null;
  }

  getDuration(): number {
    return this.duration;
  }

  setDuration(seconds: number): void {
    const next = isFiniteNumber(seconds) && seconds > 0 ? seconds : 0;
    if (next === this.duration) return;
    this.duration = next;
    if (!this.scrub) this.position = clamp(this.position, 0, next);
    this.syncAria();
    this.draw();
  }

  /** Playback position update. Ignored while the user is scrubbing so the thumb follows the pointer. */
  setPosition(seconds: number): void {
    if (!isFiniteNumber(seconds)) return;
    const next = clamp(seconds, 0, Math.max(0, this.duration));
    if (next === this.position) return;
    this.position = next;
    if (this.scrub) return;
    this.syncAria();
    this.draw();
  }

  setPeaks(peaks: ArrayLike<number> | null): void {
    this.peaks = peaks && peaks.length > 0 ? peaks : null;
    this.draw();
  }

  setLoop(loop: LoopState | null): void {
    this.loop = loop;
    this.draw();
  }

  setColors(colors: Partial<WaveformColors>): void {
    this.colors = { ...this.colors, ...colors };
    this.draw();
  }

  setTitle(title: string): void {
    this.title = title;
    this.syncAria();
  }

  setLocale(locale: Locale): void {
    this.locale = locale;
    this.syncAria();
  }

  /** Re-measures the element and redraws. Safe to call at any time. */
  resize(): void {
    if (this.destroyed) return;
    const rect = this.element.getBoundingClientRect();
    const width = rect.width > 0 ? rect.width : this.canvas.width / Math.max(1, this.dpr) || 0;
    const cssWidth = Math.max(1, Math.round(width || 320));
    const dpr = Math.max(1, (this.win?.devicePixelRatio ?? 1) || 1);
    this.dpr = dpr;
    const pixelWidth = Math.max(1, Math.round(cssWidth * dpr));
    const pixelHeight = Math.max(1, Math.round(this.height * dpr));
    if (this.canvas.width !== pixelWidth) this.canvas.width = pixelWidth;
    if (this.canvas.height !== pixelHeight) this.canvas.height = pixelHeight;
    this.draw();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.scrub = null;
    for (const cleanup of this.cleanups.splice(0)) {
      try {
        cleanup();
      } catch {
        // ignore
      }
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.element.remove();
  }

  // ---------------------------------------------------------------- pointer input

  private secondsFromClientX(clientX: number): number {
    const rect = this.element.getBoundingClientRect();
    const progress = progressFromClientX(clientX, rect.left, rect.width);
    return progress * this.duration;
  }

  private handlePointerDown(event: PointerEvent): void {
    if (this.duration <= 0) return;
    if (event.pointerType === 'mouse' && typeof event.button === 'number' && event.button !== 0) return;
    event.preventDefault();
    const seconds = this.secondsFromClientX(event.clientX);
    this.scrub = { pointerId: event.pointerId, seconds, lastPreviewAt: -Infinity };
    try {
      (event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId);
    } catch {
      // Pointer capture is optional.
    }
    try {
      (this.element as HTMLElement).focus?.({ preventScroll: true });
    } catch {
      // ignore
    }
    this.onScrubStart?.();
    this.emitPreview(seconds, true);
    this.syncAria();
    this.draw();
  }

  private handlePointerMove(event: PointerEvent): void {
    const scrub = this.scrub;
    if (!scrub || (typeof scrub.pointerId === 'number' && event.pointerId !== scrub.pointerId)) return;
    if (this.duration <= 0) return;
    event.preventDefault();
    const seconds = this.secondsFromClientX(event.clientX);
    scrub.seconds = seconds;
    this.emitPreview(seconds, false);
    this.syncAria();
    this.draw();
  }

  private handlePointerEnd(event: PointerEvent, commit: boolean): void {
    const scrub = this.scrub;
    if (!scrub) return;
    if (typeof scrub.pointerId === 'number' && event.pointerId !== scrub.pointerId) return;
    const seconds = scrub.seconds;
    this.scrub = null;
    try {
      (event.currentTarget as HTMLElement | null)?.releasePointerCapture?.(event.pointerId);
    } catch {
      // ignore
    }
    this.onScrubEnd?.();
    if (commit) {
      this.position = clamp(seconds, 0, Math.max(0, this.duration));
      this.syncAria();
      this.draw();
      this.onChange?.(this.position);
    } else {
      this.syncAria();
      this.draw();
    }
  }

  private emitPreview(seconds: number, force: boolean): void {
    if (!this.onScrub) return;
    if (this.livePreviewMs < 0) return;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const scrub = this.scrub;
    if (scrub && !force && this.livePreviewMs > 0 && now - scrub.lastPreviewAt < this.livePreviewMs) return;
    if (scrub) scrub.lastPreviewAt = now;
    this.onScrub(seconds);
  }

  // ---------------------------------------------------------------- keyboard input

  private handleKeyDown(event: KeyboardEvent): void {
    if (this.duration <= 0) return;
    const step = event.shiftKey ? KEY_STEP_LARGE_SECONDS : KEY_STEP_SECONDS;
    let target: number | null = null;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        target = this.getDisplaySeconds() + step;
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        target = this.getDisplaySeconds() - step;
        break;
      case 'PageUp':
        target = this.getDisplaySeconds() + KEY_STEP_LARGE_SECONDS;
        break;
      case 'PageDown':
        target = this.getDisplaySeconds() - KEY_STEP_LARGE_SECONDS;
        break;
      case 'Home':
        target = 0;
        break;
      case 'End':
        target = this.duration;
        break;
      default:
        return;
    }
    event.preventDefault();
    const seconds = clamp(target, 0, this.duration);
    this.onScrubStart?.();
    this.position = seconds;
    this.syncAria();
    this.draw();
    this.onScrubEnd?.();
    this.onChange?.(seconds);
  }

  // ---------------------------------------------------------------- aria and drawing

  private syncAria(): void {
    const seconds = this.getDisplaySeconds();
    const label = this.fixedLabel ?? (this.title ? t(this.locale, 'seekBar', { title: this.title }) : t(this.locale, 'seekBarIdle'));
    this.element.setAttribute('aria-label', label);
    this.element.setAttribute('aria-valuemin', '0');
    this.element.setAttribute('aria-valuemax', String(Math.round(this.duration * 10) / 10));
    this.element.setAttribute('aria-valuenow', String(Math.round(seconds * 10) / 10));
    this.element.setAttribute(
      'aria-valuetext',
      t(this.locale, 'position', { current: formatTime(seconds), duration: formatTime(this.duration) }),
    );
  }

  /** Draws the current peaks, loop region and thumb. Works in CSS pixels scaled by DPR. */
  private draw(): void {
    const ctx = this.ctx;
    if (!ctx || this.destroyed) return;
    const scale = this.dpr;
    const cssWidth = this.canvas.width / scale;
    const cssHeight = this.canvas.height / scale;
    if (cssWidth <= 0 || cssHeight <= 0) return;
    const width = cssWidth;
    const height = cssHeight;
    const progress = this.duration > 0 ? clamp01(this.getDisplaySeconds() / this.duration) : 0;

    ctx.save();
    ctx.clearRect(0, 0, width, height);

    const peaks = this.peaks;
    if (peaks && peaks.length > 0) {
      const bars = barCountForWidth(width);
      const heights = resamplePeaks(peaks, bars);
      const gain = displayGain(peaks);
      const pitch = width / bars;
      const barWidth = Math.max(1.5, pitch * 0.58);
      const maxHeight = height - 6;
      for (let i = 0; i < bars; i += 1) {
        const amplitude = clamp01(heights[i] * gain);
        const barHeight = Math.max(2, amplitude * maxHeight);
        const x = i * pitch + (pitch - barWidth) / 2;
        const y = (height - barHeight) / 2;
        const played = (i + 0.5) / bars <= progress;
        this.fillBar(ctx, x, y, barWidth, barHeight, played ? this.colors.played : this.colors.unplayed);
      }
    } else {
      // Placeholder while peaks load (or when data saver skips decoding): a slim track with a fill.
      const trackHeight = 4;
      const y = (height - trackHeight) / 2;
      this.fillBar(ctx, 0, y, width, trackHeight, this.colors.unplayed);
      const playedWidth = width * progress;
      if (playedWidth > 0) this.fillBar(ctx, 0, y, playedWidth, trackHeight, this.colors.played);
    }

    const loop = this.loop;
    if (loop && loop.a !== null && this.duration > 0) {
      const toX = (seconds: number) => clamp01(seconds / this.duration) * width;
      const xA = toX(loop.a);
      if (loop.b !== null) {
        const xB = Math.max(toX(loop.b), xA + 1);
        ctx.fillStyle = this.colors.loopRegion;
        ctx.fillRect(xA, 0, xB - xA, height);
        this.fillBar(ctx, xB - 1, 0, 2, height, this.colors.loopMarker);
      }
      this.fillBar(ctx, clamp(xA - 1, 0, width - 2), 0, 2, height, this.colors.loopMarker);
    }

    const thumbX = clamp(progress * width - 1.5, 0, Math.max(0, width - 3));
    this.fillBar(ctx, thumbX, 2, 3, Math.max(1, height - 4), this.colors.thumb);
    ctx.restore();
  }

  private fillBar(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
    color: string,
  ): void {
    const scale = this.dpr;
    ctx.fillStyle = color;
    const px = x * scale;
    const py = y * scale;
    const pw = Math.max(1, width * scale);
    const ph = Math.max(1, height * scale);
    if (typeof ctx.roundRect === 'function') {
      const radius = Math.min(pw / 2, 2 * scale);
      ctx.beginPath();
      ctx.roundRect(px, py, pw, ph, radius);
      ctx.fill();
    } else {
      ctx.fillRect(px, py, pw, ph);
    }
  }
}
