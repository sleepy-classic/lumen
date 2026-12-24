/**
 * Live background: a small canvas painted at low resolution and blurred by CSS
 * into a slow field of coloured light. It follows the theme, leans a few
 * pixels toward the pointer, and turns into a single still frame when motion
 * is off or the device asks for reduced motion.
 */

import { alpha, hexToRgb, rgbToHex } from './contrast.ts';
import type { Mode, ResolvedTheme } from './types.ts';

export interface LivePalette {
  bg: string;
  aura: [string, string, string, string];
  mode: Mode;
}

export interface LiveFrameState {
  time: number;
  palette: LivePalette;
  pointer?: { x: number; y: number } | null;
}

interface Blob {
  x: number;
  y: number;
  ax: number;
  ay: number;
  sx: number;
  sy: number;
  phase: number;
  radius: number;
  weight: number;
}

const BLOBS: readonly Blob[] = [
  { x: 0.3, y: 0.34, ax: 0.2, ay: 0.16, sx: 0.11, sy: 0.09, phase: 0.0, radius: 0.74, weight: 1.0 },
  { x: 0.78, y: 0.28, ax: 0.16, ay: 0.2, sx: -0.08, sy: 0.1, phase: 1.7, radius: 0.68, weight: 0.86 },
  { x: 0.56, y: 0.8, ax: 0.24, ay: 0.12, sx: 0.07, sy: -0.12, phase: 3.1, radius: 0.82, weight: 0.8 },
  { x: 0.12, y: 0.86, ax: 0.14, ay: 0.14, sx: -0.1, sy: -0.07, phase: 4.4, radius: 0.6, weight: 0.68 },
];

export function paletteFromTheme(theme: ResolvedTheme): LivePalette {
  return { bg: theme.bg, aura: [...theme.aura], mode: theme.mode };
}

/** Linearly blends two palettes in sRGB. `t` is clamped to 0..1. */
export function lerpPalette(from: LivePalette, to: LivePalette, t: number): LivePalette {
  const k = Math.max(0, Math.min(1, t));
  const blend = (a: string, b: string): string => {
    const ca = hexToRgb(a);
    const cb = hexToRgb(b);
    return rgbToHex(ca[0] + (cb[0] - ca[0]) * k, ca[1] + (cb[1] - ca[1]) * k, ca[2] + (cb[2] - ca[2]) * k);
  };
  return {
    bg: blend(from.bg, to.bg),
    aura: [
      blend(from.aura[0], to.aura[0]),
      blend(from.aura[1], to.aura[1]),
      blend(from.aura[2], to.aura[2]),
      blend(from.aura[3], to.aura[3]),
    ],
    mode: k >= 0.5 ? to.mode : from.mode,
  };
}

/**
 * Paints one frame into a context of the given pixel size. All coordinates
 * are normalised, so any internal resolution produces the same picture.
 */
export function drawLiveFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  state: LiveFrameState,
): void {
  if (width <= 0 || height <= 0) return;
  const { bg, aura, mode } = state.palette;
  const dark = mode === 'dark';
  const px = state.pointer?.x ?? 0;
  const py = state.pointer?.y ?? 0;
  const reach = Math.hypot(width, height) * 0.62;
  ctx.save();
  ctx.globalAlpha = 1;
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  BLOBS.forEach((blob, i) => {
    const cx = (blob.x + Math.sin(state.time * blob.sx + blob.phase) * blob.ax + px * 0.04) * width;
    const cy = (blob.y + Math.cos(state.time * blob.sy + blob.phase * 1.31) * blob.ay + py * 0.04) * height;
    const r = blob.radius * reach;
    const strength = (dark ? 0.86 : 0.8) * blob.weight;
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, alpha(aura[i], strength));
    grad.addColorStop(0.46, alpha(aura[i], strength * 0.42));
    grad.addColorStop(1, alpha(aura[i], 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  });

  // A soft diagonal beam from the top-right, like light through a window.
  const beam = ctx.createLinearGradient(width * 0.55, 0, width * 0.9, height * 0.9);
  beam.addColorStop(0, dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.34)');
  beam.addColorStop(0.55, 'rgba(255,255,255,0)');
  ctx.fillStyle = beam;
  ctx.fillRect(0, 0, width, height);

  // Vignette for depth.
  const vignette = ctx.createRadialGradient(
    width * 0.5,
    height * 0.42,
    Math.min(width, height) * 0.2,
    width * 0.5,
    height * 0.5,
    Math.hypot(width, height) * 0.64,
  );
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, dark ? 'rgba(0,0,0,0.46)' : 'rgba(22,16,40,0.12)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

export interface LiveBackground {
  /** Moves toward a new theme; snaps at once when motion is off. */
  setTheme(theme: ResolvedTheme): void;
  /** false freezes the picture on the current or next frame. */
  setMotion(smooth: boolean): void;
  /** Redraws the current frame immediately. */
  renderOnce(): void;
  destroy(): void;
}

export function createLiveBackground(options: {
  canvas: HTMLCanvasElement;
  reducedMotionQuery?: MediaQueryList | null;
}): LiveBackground {
  const { canvas } = options;
  const ctx = canvas.getContext('2d');
  const win = canvas.ownerDocument?.defaultView ?? (typeof window !== 'undefined' ? window : null);
  let mq: MediaQueryList | null = options.reducedMotionQuery ?? null;
  if (mq === null && win && typeof win.matchMedia === 'function') {
    try {
      mq = win.matchMedia('(prefers-reduced-motion: reduce)');
    } catch {
      mq = null;
    }
  }

  let smooth = true;
  let current: LivePalette = { bg: '#0e0b09', aura: ['#ff9a3d', '#e0457b', '#ffd27a', '#5b3fd6'], mode: 'dark' };
  let target: LivePalette = { ...current, aura: [...current.aura] };
  let time = 8.5;
  let raf = 0;
  let lastTs = 0;
  let destroyed = false;
  let pointer = { x: 0, y: 0 };
  let pointerTarget = { x: 0, y: 0 };

  const reduced = (): boolean => Boolean(mq?.matches);
  const animating = (): boolean => smooth && !reduced();

  const resize = (): void => {
    const w = win?.innerWidth || 1280;
    const h = win?.innerHeight || 720;
    const cw = 160;
    const ch = Math.max(70, Math.min(320, Math.round((cw * h) / Math.max(1, w))));
    if (canvas.width !== cw) canvas.width = cw;
    if (canvas.height !== ch) canvas.height = ch;
  };

  const paint = (): void => {
    if (!ctx) return;
    drawLiveFrame(ctx, canvas.width || 160, canvas.height || 90, { time, palette: current, pointer });
  };

  const frame = (ts: number): void => {
    raf = 0;
    if (destroyed || !animating()) return;
    const dt = Math.min(0.05, lastTs ? (ts - lastTs) / 1000 : 0.016);
    lastTs = ts;
    time += dt;
    const k = 1 - Math.exp(-dt * 2.4);
    current = lerpPalette(current, target, k);
    pointer = {
      x: pointer.x + (pointerTarget.x - pointer.x) * Math.min(1, dt * 5),
      y: pointer.y + (pointerTarget.y - pointer.y) * Math.min(1, dt * 5),
    };
    paint();
    raf = win?.requestAnimationFrame ? win.requestAnimationFrame(frame) : 0;
  };

  const ensureLoop = (): void => {
    if (destroyed) return;
    if (!animating()) {
      if (raf && win?.cancelAnimationFrame) win.cancelAnimationFrame(raf);
      raf = 0;
      current = { ...target, aura: [...target.aura] };
      paint();
      return;
    }
    lastTs = 0;
    if (!raf && win?.requestAnimationFrame) raf = win.requestAnimationFrame(frame);
  };

  const onResize = (): void => {
    resize();
    paint();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (!animating()) return;
    const w = win?.innerWidth || 1;
    const h = win?.innerHeight || 1;
    pointerTarget = {
      x: Math.max(-1, Math.min(1, (event.clientX / w) * 2 - 1)),
      y: Math.max(-1, Math.min(1, (event.clientY / h) * 2 - 1)),
    };
  };

  const onVisibility = (): void => {
    if (!win) return;
    if (win.document.hidden) {
      if (raf && win.cancelAnimationFrame) win.cancelAnimationFrame(raf);
      raf = 0;
    } else {
      ensureLoop();
    }
  };

  const onMotionPreference = (): void => ensureLoop();

  resize();
  paint();
  if (win) {
    win.addEventListener('resize', onResize, { passive: true });
    win.addEventListener('pointermove', onPointerMove, { passive: true });
    win.document.addEventListener('visibilitychange', onVisibility);
  }
  if (mq && typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', onMotionPreference);
  }
  ensureLoop();

  return {
    setTheme(theme: ResolvedTheme): void {
      target = paletteFromTheme(theme);
      if (!animating()) {
        current = { ...target, aura: [...target.aura] };
        paint();
      }
    },
    setMotion(next: boolean): void {
      smooth = next;
      ensureLoop();
    },
    renderOnce(): void {
      resize();
      paint();
    },
    destroy(): void {
      destroyed = true;
      if (raf && win?.cancelAnimationFrame) win.cancelAnimationFrame(raf);
      raf = 0;
      if (win) {
        win.removeEventListener('resize', onResize);
        win.removeEventListener('pointermove', onPointerMove);
        win.document.removeEventListener('visibilitychange', onVisibility);
      }
      if (mq && typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', onMotionPreference);
      }
    },
  };
}
