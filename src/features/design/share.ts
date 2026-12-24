/**
 * Share cards drawn on a 2D canvas: a lyric card and a recap card, each in
 * 1080 × 1350 (story) and 1200 × 630 (wide). Everything is drawn from theme
 * colours with system fonts and geometric glyphs of our own. No images, no
 * emoji, no network.
 *
 * The drawing functions take any CanvasRenderingContext2D-shaped object, so
 * unit tests can pass a recorder instead of a real canvas.
 */

import { alpha, mix, normalizeHex } from './contrast.ts';
import { DEMO_DATA, type DemoData } from './data.ts';
import type { CoverSpec } from './covers.ts';
import { createTranslator, formatNumber, type Language } from './i18n.ts';
import type { ResolvedTheme } from './types.ts';

export const SHARE_FORMATS = {
  story: { width: 1080, height: 1350 },
  wide: { width: 1200, height: 630 },
} as const;
export type ShareFormatId = keyof typeof SHARE_FORMATS;
export type ShareKind = 'lyric' | 'recap';

export const SHARE_FONTS = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'ui-serif, "Iowan Old Style", "Palatino Linotype", Georgia, serif',
} as const;

export type ShareFontFamily = keyof typeof SHARE_FONTS;

export function fontString(
  weight: number,
  size: number,
  family: ShareFontFamily = 'sans',
  italic = false,
): string {
  return `${italic ? 'italic ' : ''}${weight} ${Math.round(size)}px ${SHARE_FONTS[family]}`;
}

export interface LyricCardContent {
  kind: 'lyric';
  tag: string;
  lines: string[];
  title: string;
  artist: string;
  album: string;
  cover: CoverSpec;
  mark: string;
  note: string;
}

export interface RecapCardContent {
  kind: 'recap';
  tag: string;
  minutesText: string;
  minutesLabel: string;
  weekLabel: string;
  stats: Array<{ label: string; value: string }>;
  dayLabels: string[];
  dayMinutes: number[];
  mark: string;
  note: string;
}

export type ShareCardContent = LyricCardContent | RecapCardContent;

export interface ShareCardRequest {
  format: ShareFormatId;
  theme: ResolvedTheme;
  content: ShareCardContent;
}

export interface DrawnCard {
  kind: ShareKind;
  format: ShareFormatId;
  width: number;
  height: number;
}

/** Localised card content from the demo catalogue (or any compatible data). */
export function buildShareCardContent(
  kind: ShareKind,
  language: Language,
  data: DemoData = DEMO_DATA,
): ShareCardContent {
  const t = createTranslator(language);
  if (kind === 'lyric') {
    const track = data.tracks[data.songOfDayId];
    return {
      kind: 'lyric',
      tag: t('card.lyricTag'),
      lines: track.lyric && track.lyric.length > 0 ? track.lyric : [track.title],
      title: track.title,
      artist: track.artist,
      album: track.album,
      cover: track.cover,
      mark: t('card.listenMark'),
      note: t('card.listenNote'),
    };
  }
  const recap = data.recap;
  return {
    kind: 'recap',
    tag: t('card.recapTag'),
    minutesText: formatNumber(recap.totalMinutes, language),
    minutesLabel: t('card.minutes'),
    weekLabel: t('card.week'),
    stats: [
      { label: t('card.topArtist'), value: recap.topArtist },
      { label: t('card.topTrack'), value: recap.topTrack },
      { label: t('card.topGenre'), value: recap.topGenre ?? t(recap.topGenreKey) },
      { label: t('card.streak'), value: `${formatNumber(recap.streakDays, language)} ${t('card.streakUnit')}` },
    ],
    dayLabels: t('card.days').split(','),
    dayMinutes: [...recap.days],
    mark: t('card.listenMark'),
    note: t('card.listenNote'),
  };
}

// ---------------------------------------------------------------------------
// Low-level drawing helpers
// ---------------------------------------------------------------------------

export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** Wraps text to `maxWidth` using the context's current font. */
export function wrapText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const out: string[] = [];
  for (const paragraph of text.split('\n')) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      out.push('');
      continue;
    }
    let line = '';
    const flush = () => {
      if (line) {
        out.push(line);
        line = '';
      }
    };
    for (const word of words) {
      const attempt = line ? `${line} ${word}` : word;
      if (ctx.measureText(attempt).width <= maxWidth) {
        line = attempt;
        continue;
      }
      flush();
      if (ctx.measureText(word).width <= maxWidth) {
        line = word;
        continue;
      }
      let chunk = '';
      for (const ch of word) {
        if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
          out.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      line = chunk;
    }
    flush();
  }
  return out;
}

function ellipsize(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && ctx.measureText(out).width > maxWidth) {
    out = `${out.slice(0, -2)}…`;
  }
  return out;
}

export interface FitTextOptions {
  maxWidth: number;
  maxLines?: number;
  fontSize: number;
  minFontSize?: number;
  weight?: number;
  family?: ShareFontFamily;
  step?: number;
}

/** Fits text into a box by shrinking the font, then wrapping and ellipsizing. */
export function fitText(
  ctx: CanvasRenderingContext2D,
  text: string,
  options: FitTextOptions,
): { fontSize: number; lines: string[] } {
  const maxLines = options.maxLines ?? 1;
  const weight = options.weight ?? 500;
  const family = options.family ?? 'sans';
  const minSize = options.minFontSize ?? Math.round(options.fontSize * 0.55);
  const step = options.step ?? 2;
  for (let size = options.fontSize; size >= minSize; size -= step) {
    ctx.font = fontString(weight, size, family);
    const lines = wrapText(ctx, text, options.maxWidth);
    if (lines.length <= maxLines) return { fontSize: size, lines };
  }
  ctx.font = fontString(weight, minSize, family);
  const lines = wrapText(ctx, text, options.maxWidth);
  if (lines.length <= maxLines) return { fontSize: minSize, lines };
  const kept = lines.slice(0, maxLines);
  kept[kept.length - 1] = ellipsize(ctx, `${kept[kept.length - 1]}…`, options.maxWidth);
  return { fontSize: minSize, lines: kept };
}

/** One line, shrunk to fit, then ellipsized. Leaves the fitted font set. */
export function fitSingleLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  fontSize: number,
  weight = 600,
  family: ShareFontFamily = 'sans',
  minFontSize = Math.round(fontSize * 0.6),
): { fontSize: number; text: string } {
  for (let size = fontSize; size >= minFontSize; size -= 1) {
    ctx.font = fontString(weight, size, family);
    if (ctx.measureText(text).width <= maxWidth) return { fontSize: size, text };
  }
  ctx.font = fontString(weight, minFontSize, family);
  return { fontSize: minFontSize, text: ellipsize(ctx, text, maxWidth) };
}

function fillRound(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string | CanvasGradient,
): void {
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
}

/** Our Lumen mark: a bright disc inside a broken aperture ring. */
export function drawLumenMark(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineCap = 'round';
  const arcs: Array<[number, number, number]> = [
    [-Math.PI / 2, 0, 1],
    [0.22, Math.PI * 0.62, 0.72],
    [Math.PI * 0.82, Math.PI * 1.22, 0.48],
  ];
  for (const [start, end, opacity] of arcs) {
    ctx.globalAlpha = opacity;
    ctx.lineWidth = r * 0.28;
    ctx.beginPath();
    ctx.arc(cx, cy, r, start, end);
    ctx.stroke();
  }
  ctx.restore();
}

/** Our own opening-quote glyph: two round dots with tapered tails. */
export function drawQuoteGlyph(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
): void {
  ctx.save();
  ctx.fillStyle = color;
  const r = size * 0.21;
  for (let i = 0; i < 2; i += 1) {
    const ox = x + i * size * 0.54;
    const cx = ox + r;
    const cy = y + r;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(cx - r * 0.92, cy + r * 0.08);
    ctx.quadraticCurveTo(cx - r * 0.9, cy + r * 1.15, cx - r * 1.2, cy + r * 1.62);
    ctx.lineTo(cx - r * 0.1, cy + r * 1.5);
    ctx.quadraticCurveTo(cx + r * 0.5, cy + r * 0.95, cx + r * 0.55, cy + r * 0.42);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** Rounded album tile with a small geometric motif from the cover spec. */
export function drawAlbumTile(
  ctx: CanvasRenderingContext2D,
  spec: CoverSpec,
  x: number,
  y: number,
  size: number,
  r: number,
): void {
  const [c1, c2, c3] = spec.colors;
  ctx.save();
  roundRectPath(ctx, x, y, size, size, r);
  ctx.clip();
  const ground = ctx.createLinearGradient(x, y, x + size, y + size);
  ground.addColorStop(0, c2);
  ground.addColorStop(1, mix(c2, '#000000', 0.4));
  ctx.fillStyle = ground;
  ctx.fillRect(x, y, size, size);
  const cx = x + size / 2;
  const cy = y + size / 2;
  switch (spec.motif) {
    case 'horizon': {
      const sun = ctx.createLinearGradient(x, y, x + size, y + size);
      sun.addColorStop(0, c3);
      sun.addColorStop(0.55, c1);
      sun.addColorStop(1, mix(c1, c2, 0.4));
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(cx, y + size * 0.64, size * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c2;
      ctx.fillRect(x, y + size * 0.64, size, size * 0.36);
      ctx.fillStyle = c1;
      ctx.fillRect(x + size * 0.1, y + size * 0.7, size * 0.8, size * 0.028);
      ctx.fillStyle = c3;
      ctx.fillRect(x + size * 0.22, y + size * 0.78, size * 0.56, size * 0.022);
      break;
    }
    case 'bars': {
      const heights = [0.22, 0.42, 0.3, 0.56, 0.38, 0.48, 0.26];
      const barW = size * 0.072;
      const gap = size * 0.04;
      const total = heights.length * barW + (heights.length - 1) * gap;
      const startX = x + (size - total) / 2;
      const base = y + size * 0.8;
      ctx.fillStyle = c1;
      heights.forEach((h, i) => {
        const bh = h * size;
        fillRound(ctx, startX + i * (barW + gap), base - bh, barW, bh, barW / 2, i % 2 ? c3 : c1);
      });
      break;
    }
    case 'eclipse': {
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.03, size * 0.24, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c1;
      ctx.lineWidth = size * 0.035;
      ctx.beginPath();
      ctx.arc(cx, cy - size * 0.03, size * 0.27, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(x + size * 0.2, y + size * 0.2, size * 0.02, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'tide': {
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.moveTo(x, y + size * 0.62);
      ctx.quadraticCurveTo(x + size * 0.25, y + size * 0.48, x + size * 0.5, y + size * 0.62);
      ctx.quadraticCurveTo(x + size * 0.75, y + size * 0.76, x + size, y + size * 0.6);
      ctx.lineTo(x + size, y + size);
      ctx.lineTo(x, y + size);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.moveTo(x, y + size * 0.76);
      ctx.quadraticCurveTo(x + size * 0.3, y + size * 0.62, x + size * 0.58, y + size * 0.78);
      ctx.quadraticCurveTo(x + size * 0.8, y + size * 0.88, x + size, y + size * 0.76);
      ctx.lineTo(x + size, y + size);
      ctx.lineTo(x, y + size);
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'bloom': {
      ctx.fillStyle = c1;
      for (let i = 0; i < 6; i += 1) {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate((i * Math.PI) / 3);
        ctx.globalAlpha = i % 2 === 0 ? 0.86 : 0.62;
        ctx.fillStyle = i % 2 === 0 ? c1 : c3;
        ctx.beginPath();
        ctx.ellipse(0, -size * 0.21, size * 0.105, size * 0.23, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.06, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'prism': {
      ctx.fillStyle = c1;
      ctx.beginPath();
      ctx.moveTo(x + size, y);
      ctx.lineTo(x + size, y + size * 0.3);
      ctx.lineTo(x + size * 0.32, y + size);
      ctx.lineTo(x, y + size);
      ctx.lineTo(x, y + size * 0.64);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = c3;
      ctx.lineWidth = size * 0.03;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(x + size * 0.68, y + size * 0.34);
      ctx.lineTo(x + size * 0.94, y + size * 0.76);
      ctx.lineTo(x + size * 0.42, y + size * 0.76);
      ctx.closePath();
      ctx.stroke();
      break;
    }
    case 'orb': {
      const orb = ctx.createRadialGradient(
        cx - size * 0.1,
        cy - size * 0.12,
        size * 0.04,
        cx,
        cy,
        size * 0.32,
      );
      orb.addColorStop(0, c3);
      orb.addColorStop(0.45, c1);
      orb.addColorStop(1, c2);
      ctx.fillStyle = orb;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.31, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = c3;
      ctx.lineWidth = size * 0.014;
      ctx.beginPath();
      ctx.ellipse(cx, cy, size * 0.44, size * 0.12, -0.42, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'rings':
    default: {
      ctx.strokeStyle = c1;
      ctx.lineWidth = size * 0.07;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.32, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = c3;
      ctx.lineWidth = size * 0.014;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = c2;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.13, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = c3;
      ctx.beginPath();
      ctx.arc(cx, cy, size * 0.055, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + size * 0.83, y + size * 0.27, size * 0.028, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Card surfaces
// ---------------------------------------------------------------------------

function drawGround(ctx: CanvasRenderingContext2D, w: number, h: number, theme: ResolvedTheme): void {
  const dark = theme.mode === 'dark';
  ctx.save();
  ctx.fillStyle = theme.bg;
  ctx.fillRect(0, 0, w, h);
  const span = Math.max(w, h);
  const lights: Array<[number, number, number, string, number]> = [
    [0.08 * w, 0.06 * h, 0.82 * span, theme.aura[0], dark ? 0.62 : 0.78],
    [0.95 * w, 0.2 * h, 0.72 * span, theme.aura[1], dark ? 0.5 : 0.62],
    [0.82 * w, 0.98 * h, 0.78 * span, theme.aura[2], dark ? 0.36 : 0.56],
    [0.02 * w, 0.94 * h, 0.62 * span, theme.aura[3], dark ? 0.34 : 0.46],
  ];
  for (const [cx, cy, r, color, a] of lights) {
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    grad.addColorStop(0, alpha(color, a));
    grad.addColorStop(0.5, alpha(color, a * 0.42));
    grad.addColorStop(1, alpha(color, 0));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }
  // Fine aperture rings echoing the Lumen mark.
  ctx.strokeStyle = alpha(theme.accent3, dark ? 0.24 : 0.4);
  ctx.lineWidth = Math.max(2, w * 0.0022);
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i += 1) {
    ctx.globalAlpha = 0.7 - i * 0.2;
    ctx.beginPath();
    ctx.arc(w * 0.9, h * 0.06, span * (0.16 + i * 0.075), Math.PI * 0.42, Math.PI * 1.08);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  // Vignette for depth and legibility.
  const vignette = ctx.createRadialGradient(
    w * 0.5,
    h * 0.45,
    Math.min(w, h) * 0.25,
    w * 0.5,
    h * 0.5,
    Math.hypot(w, h) * 0.62,
  );
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(1, dark ? 'rgba(0,0,0,0.46)' : 'rgba(24,18,44,0.14)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

function drawGlassPanel(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  theme: ResolvedTheme,
): void {
  const dark = theme.mode === 'dark';
  ctx.save();
  ctx.shadowColor = dark ? 'rgba(0,0,0,0.55)' : 'rgba(24,18,44,0.22)';
  ctx.shadowBlur = Math.min(w, h) * 0.07;
  ctx.shadowOffsetY = Math.min(w, h) * 0.028;
  roundRectPath(ctx, x, y, w, h, r);
  ctx.fillStyle = alpha(theme.surface, dark ? 0.76 : 0.82);
  ctx.fill();
  ctx.restore();
  ctx.save();
  // Sheen: a soft highlight across the top-left corner.
  roundRectPath(ctx, x, y, w, h, r);
  ctx.clip();
  const sheen = ctx.createLinearGradient(x, y, x + w * 0.55, y + h * 0.5);
  sheen.addColorStop(0, dark ? 'rgba(255,255,255,0.11)' : 'rgba(255,255,255,0.55)');
  sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(x, y, w, h);
  roundRectPath(ctx, x + 1, y + 1, w - 2, h - 2, r - 1);
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.2)' : 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();
}

function drawPill(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  theme: ResolvedTheme,
  fontSize: number,
  height: number,
): number {
  ctx.save();
  ctx.font = fontString(650, fontSize, 'sans');
  const padX = fontSize * 0.95;
  const width = ctx.measureText(text).width + padX * 2;
  roundRectPath(ctx, x, y, width, height, height / 2);
  ctx.fillStyle = theme.accent;
  ctx.fill();
  ctx.fillStyle = theme.onAccent;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x + padX, y + height / 2 + fontSize * 0.04);
  ctx.restore();
  return width;
}

function drawStatTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  value: string,
  theme: ResolvedTheme,
  sizes: { label: number; value: number; pad: number; labelY: number; valueY: number },
): void {
  const dark = theme.mode === 'dark';
  fillRound(ctx, x, y, w, h, Math.min(28, h * 0.26), dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.56)');
  ctx.save();
  roundRectPath(ctx, x, y, w, h, Math.min(28, h * 0.26));
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.09)' : alpha(theme.text, 0.07);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  ctx.font = fontString(550, sizes.label, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(label, x + sizes.pad, y + sizes.labelY);
  const fitted = fitSingleLine(ctx, value, w - sizes.pad * 2, sizes.value, 650, 'sans');
  ctx.fillStyle = theme.text;
  ctx.fillText(fitted.text, x + sizes.pad, y + sizes.valueY);
  ctx.restore();
}

function drawBarChart(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  content: RecapCardContent,
  theme: ResolvedTheme,
  fontSize: number,
): void {
  const days = content.dayLabels;
  const values = content.dayMinutes;
  const count = Math.max(1, values.length);
  const max = Math.max(1, ...values);
  const peak = values.indexOf(max);
  const slot = w / count;
  const barW = Math.min(slot * 0.52, fontSize * 2.5);
  const labelSpace = fontSize * 1.9;
  const baseline = y + h - labelSpace;
  const dark = theme.mode === 'dark';
  ctx.save();
  // Baseline
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.12)' : alpha(theme.text, 0.12);
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x, baseline + 1);
  ctx.lineTo(x + w, baseline + 1);
  ctx.stroke();
  for (let i = 0; i < count; i += 1) {
    const value = values[i] ?? 0;
    const bh = Math.max(fontSize * 0.35, (value / max) * (h - labelSpace - fontSize * 0.4));
    const bx = x + i * slot + (slot - barW) / 2;
    const by = baseline - bh;
    const grad = ctx.createLinearGradient(0, by, 0, baseline);
    const isPeak = i === peak;
    grad.addColorStop(0, isPeak ? theme.accent : alpha(theme.accent, 0.62));
    grad.addColorStop(1, isPeak ? mix(theme.accent, theme.accent2, 0.65) : alpha(theme.accent2, 0.4));
    fillRound(ctx, bx, by, barW, bh, Math.min(barW / 2, fontSize * 0.42), grad);
    ctx.fillStyle = isPeak ? theme.text : theme.textMuted;
    ctx.font = fontString(isPeak ? 700 : 550, fontSize, 'sans');
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(days[i] ?? '', bx + barW / 2, baseline + fontSize * 1.55);
  }
  ctx.restore();
}

function drawFooterMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  centerY: number,
  wordmark: string,
  theme: ResolvedTheme,
  size: number,
  align: 'left' | 'right' = 'left',
): void {
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = fontString(700, size, 'sans');
  const textW = ctx.measureText(wordmark).width;
  const markR = size * 0.62;
  const gap = size * 0.42;
  const total = markR * 2 + gap + textW;
  const startX = align === 'right' ? x - total : x;
  drawLumenMark(ctx, startX + markR, centerY, markR, theme.text);
  ctx.fillStyle = theme.text;
  ctx.fillText(wordmark, startX + markR * 2 + gap, centerY + size * 0.02);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Lyric card
// ---------------------------------------------------------------------------

function drawLyricStory(
  ctx: CanvasRenderingContext2D,
  theme: ResolvedTheme,
  content: LyricCardContent,
): void {
  const dark = theme.mode === 'dark';
  drawGlassPanel(ctx, 44, 44, 992, 1262, 56, theme);
  // Wide lyric well so four long lines hold on any system serif without breaking.
  const left = 104;
  const right = 976;
  const width = right - left;

  drawPill(ctx, left, 120, content.tag, theme, 27, 58);
  drawLumenMark(ctx, right - 26, 149, 24, theme.text);

  drawQuoteGlyph(ctx, left, 228, 96, theme.accent);

  // Keep every lyric line whole (no one-word widows): shrink the type instead of wrapping.
  const fitted = fitText(ctx, content.lines.join('\n'), {
    maxWidth: width,
    maxLines: 4,
    fontSize: 88,
    minFontSize: 42,
    weight: 500,
    family: 'serif',
  });
  ctx.save();
  ctx.font = fontString(500, fitted.fontSize, 'serif');
  ctx.fillStyle = theme.text;
  ctx.textBaseline = 'alphabetic';
  const lineHeight = fitted.fontSize * 1.18;
  // Centre the lyric block between the quote glyph and the accent rule.
  const blockTop = 336;
  const blockBottom = 892;
  const blockH = fitted.lines.length * lineHeight;
  const startY = Math.round(blockTop + Math.max(0, (blockBottom - blockTop - blockH) / 2) + fitted.fontSize * 0.82);
  fitted.lines.forEach((line, i) => {
    ctx.fillText(line, left, startY + i * lineHeight);
  });
  ctx.restore();

  // Accent rule between lyric and attribution.
  fillRound(ctx, left, 900, 92, 9, 4.5, theme.accent);

  drawAlbumTile(ctx, content.cover, left, 1004, 176, 34);
  ctx.save();
  ctx.textBaseline = 'alphabetic';
  const metaX = left + 176 + 34;
  const metaW = right - metaX - 180;
  const title = fitSingleLine(ctx, content.title, metaW, 46, 700, 'sans');
  ctx.fillStyle = theme.text;
  ctx.fillText(title.text, metaX, 1064);
  const artist = fitSingleLine(ctx, content.artist, metaW, 33, 500, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(artist.text, metaX, 1114);
  const album = fitSingleLine(ctx, content.album, metaW, 27, 500, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(album.text, metaX, 1158);
  ctx.restore();
  drawFooterMark(ctx, right, 1120, content.mark, theme, 30, 'right');

  ctx.save();
  ctx.font = fontString(500, 22, 'sans');
  ctx.fillStyle = alpha(theme.textMuted, dark ? 0.9 : 0.95);
  ctx.textAlign = 'right';
  ctx.fillText(content.note, right, 1222);
  ctx.restore();
}

function drawLyricWide(
  ctx: CanvasRenderingContext2D,
  theme: ResolvedTheme,
  content: LyricCardContent,
): void {
  drawGlassPanel(ctx, 36, 36, 1128, 558, 48, theme);
  const left = 112;
  const lyricW = 600;

  drawPill(ctx, left, 84, content.tag, theme, 23, 50);
  // Mark sits in the gutter right of the sleeve, clear of the cover art.
  drawLumenMark(ctx, 1096, 112, 20, theme.text);

  drawQuoteGlyph(ctx, left, 168, 62, theme.accent);

  const fitted = fitText(ctx, content.lines.join('\n'), {
    maxWidth: lyricW,
    maxLines: 4,
    fontSize: 60,
    minFontSize: 34,
    weight: 500,
    family: 'serif',
  });
  ctx.save();
  ctx.font = fontString(500, fitted.fontSize, 'serif');
  ctx.fillStyle = theme.text;
  const lineHeight = fitted.fontSize * 1.16;
  const startY = 286;
  fitted.lines.forEach((line, i) => {
    ctx.fillText(line, left, startY + i * lineHeight);
  });
  ctx.restore();

  // Right column: sleeve, title, artist, mark.
  const colX = 786;
  const colW = 1084 - colX;
  const tile = 268;
  drawAlbumTile(ctx, content.cover, colX, 88, tile, 38);
  ctx.save();
  const title = fitSingleLine(ctx, content.title, colW, 38, 700, 'sans');
  ctx.fillStyle = theme.text;
  ctx.fillText(title.text, colX, 428);
  const artist = fitSingleLine(ctx, content.artist, colW, 27, 500, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(artist.text, colX, 470);
  ctx.restore();
  drawFooterMark(ctx, colX, 520, content.mark, theme, 25, 'left');

  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = fontString(500, 22, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(content.note, left, 520);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Recap card
// ---------------------------------------------------------------------------

function drawRecapStory(
  ctx: CanvasRenderingContext2D,
  theme: ResolvedTheme,
  content: RecapCardContent,
): void {
  const dark = theme.mode === 'dark';
  drawGlassPanel(ctx, 44, 44, 992, 1262, 56, theme);
  const left = 128;
  const right = 952;
  const width = right - left;

  drawPill(ctx, left, 120, content.tag, theme, 27, 58);
  drawLumenMark(ctx, right - 26, 149, 24, theme.text);

  // Headline number.
  ctx.save();
  ctx.font = fontString(300, 186, 'sans');
  ctx.fillStyle = theme.text;
  const minutesFit = fitSingleLine(ctx, content.minutesText, width, 186, 300, 'sans', 96);
  ctx.fillText(minutesFit.text, left - 8, 392);
  ctx.font = fontString(500, 36, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(content.minutesLabel, left, 446);
  ctx.restore();

  // Stats, 2 × 2 tiles.
  const gap = 22;
  const tileW = (width - gap) / 2;
  const tileH = 124;
  content.stats.slice(0, 4).forEach((stat, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drawStatTile(
      ctx,
      left + col * (tileW + gap),
      492 + row * (tileH + 20),
      tileW,
      tileH,
      stat.label,
      stat.value,
      theme,
      { label: 25, value: 38, pad: 28, labelY: 46, valueY: 96 },
    );
  });

  // Weekly bars.
  const chartX = left;
  const chartY = 800;
  const chartW = width;
  const chartH = 292;
  fillRound(
    ctx,
    chartX,
    chartY,
    chartW,
    chartH,
    32,
    dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.56)',
  );
  ctx.save();
  roundRectPath(ctx, chartX, chartY, chartW, chartH, 32);
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.09)' : alpha(theme.text, 0.07);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = fontString(600, 25, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(content.weekLabel, chartX + 30, chartY + 46);
  ctx.restore();
  drawFooterMark(ctx, right - 28, chartY + 38, content.mark, theme, 23, 'right');
  drawBarChart(ctx, chartX + 30, chartY + 70, chartW - 60, chartH - 94, content, theme, 24);

  ctx.save();
  ctx.textAlign = 'right';
  ctx.font = fontString(500, 22, 'sans');
  ctx.fillStyle = alpha(theme.textMuted, dark ? 0.9 : 0.95);
  ctx.fillText(content.note, right, 1222);
  ctx.restore();
}

function drawRecapWide(
  ctx: CanvasRenderingContext2D,
  theme: ResolvedTheme,
  content: RecapCardContent,
): void {
  const dark = theme.mode === 'dark';
  drawGlassPanel(ctx, 36, 36, 1128, 558, 48, theme);
  const left = 108;

  drawPill(ctx, left, 80, content.tag, theme, 22, 48);

  ctx.save();
  ctx.font = fontString(300, 122, 'sans');
  ctx.fillStyle = theme.text;
  const minutesFit = fitSingleLine(ctx, content.minutesText, 450, 122, 300, 'sans', 64);
  ctx.fillText(minutesFit.text, left - 6, 262);
  ctx.font = fontString(500, 29, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(content.minutesLabel, left, 304);
  ctx.restore();

  const gap = 12;
  const tileW = (460 - gap) / 2;
  const tileH = 86;
  content.stats.slice(0, 4).forEach((stat, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    drawStatTile(
      ctx,
      left + col * (tileW + gap),
      322 + row * (tileH + 12),
      tileW,
      tileH,
      stat.label,
      stat.value,
      theme,
      { label: 19, value: 27, pad: 18, labelY: 32, valueY: 68 },
    );
  });

  const chartX = 604;
  const chartY = 84;
  const chartW = 496;
  const chartH = 444;
  fillRound(
    ctx,
    chartX,
    chartY,
    chartW,
    chartH,
    36,
    dark ? 'rgba(255,255,255,0.07)' : 'rgba(255,255,255,0.56)',
  );
  ctx.save();
  roundRectPath(ctx, chartX, chartY, chartW, chartH, 36);
  ctx.strokeStyle = dark ? 'rgba(255,255,255,0.09)' : alpha(theme.text, 0.07);
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.font = fontString(600, 23, 'sans');
  ctx.fillStyle = theme.textMuted;
  ctx.fillText(content.weekLabel, chartX + 28, chartY + 46);
  ctx.restore();
  drawFooterMark(ctx, chartX + chartW - 26, chartY + 38, content.mark, theme, 21, 'right');
  drawBarChart(ctx, chartX + 28, chartY + 78, chartW - 56, chartH - 102, content, theme, 21);

  // Note sits under the stats block, clear of the tiles above it.
  ctx.save();
  ctx.font = fontString(500, 20, 'sans');
  ctx.fillStyle = alpha(theme.textMuted, dark ? 0.9 : 0.95);
  ctx.fillText(content.note, left, 568);
  ctx.restore();
}

// ---------------------------------------------------------------------------
// Public entry points
// ---------------------------------------------------------------------------

/** Draws one share card into the context at its exact pixel size. */
export function drawShareCard(
  ctx: CanvasRenderingContext2D,
  request: ShareCardRequest,
): DrawnCard {
  const dims = SHARE_FORMATS[request.format] ?? SHARE_FORMATS.story;
  const { width, height } = dims;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.globalAlpha = 1;
  ctx.fillStyle = request.theme.bg;
  ctx.fillRect(0, 0, width, height);
  drawGround(ctx, width, height, request.theme);
  const content = request.content;
  if (content.kind === 'lyric') {
    if (request.format === 'wide') drawLyricWide(ctx, request.theme, content);
    else drawLyricStory(ctx, request.theme, content);
  } else if (request.format === 'wide') {
    drawRecapWide(ctx, request.theme, content);
  } else {
    drawRecapStory(ctx, request.theme, content);
  }
  ctx.restore();
  return { kind: content.kind, format: request.format, width, height };
}

/** Sizes a real canvas and draws the card. */
export function renderShareToCanvas(
  canvas: HTMLCanvasElement,
  request: ShareCardRequest,
): DrawnCard {
  const dims = SHARE_FORMATS[request.format] ?? SHARE_FORMATS.story;
  canvas.width = dims.width;
  canvas.height = dims.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context is not available.');
  return drawShareCard(ctx, request);
}

/** Renders the canvas to a PNG blob. */
export function exportSharePng(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob !== 'function') {
      resolve(null);
      return;
    }
    try {
      canvas.toBlob((blob) => resolve(blob), 'image/png');
    } catch {
      resolve(null);
    }
  });
}

export function shareFileName(kind: ShareKind, format: ShareFormatId): string {
  const dims = SHARE_FORMATS[format] ?? SHARE_FORMATS.story;
  return `lumen-${kind}-${dims.width}x${dims.height}.png`;
}

/** Validates a hex-like input; re-exported for convenience in the studio. */
export function isShareHex(value: string): boolean {
  return normalizeHex(value) !== null;
}
