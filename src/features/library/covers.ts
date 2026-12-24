// Playlist covers: deterministic generated SVG art and uploaded image checks.

import type { CoverPalette, ImageFileInput } from './types.ts';
import { hashString } from './normalize.ts';

export const COVER_PALETTE_KEYS: readonly CoverPalette[] = ['amber', 'moss', 'tide', 'dusk', 'clay', 'slate'];

export const COVER_PALETTES: Record<CoverPalette, { from: string; to: string; accent: string; ink: string }> = {
  amber: { from: '#2b1a0c', to: '#8a4b10', accent: '#f2b45c', ink: '#fff4e0' },
  moss: { from: '#102418', to: '#2c6238', accent: '#9fd47a', ink: '#f0fae8' },
  tide: { from: '#0c202e', to: '#1c587c', accent: '#7fd0e8', ink: '#eaf8ff' },
  dusk: { from: '#26143a', to: '#623682', accent: '#e0a0f0', ink: '#f9eeff' },
  clay: { from: '#331914', to: '#8d3e2c', accent: '#f0a07e', ink: '#fff1ea' },
  slate: { from: '#171d25', to: '#3f4e62', accent: '#b9c7d8', ink: '#f2f6fb' },
};

export const COVER_MAX_BYTES = 4 * 1024 * 1024;

export const COVER_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
];

export type CoverRejectReason = 'unsupported-type' | 'too-large';

export type CoverFileCheck = { ok: true } | { ok: false; reason: CoverRejectReason };

export function isCoverPalette(value: unknown): value is CoverPalette {
  return typeof value === 'string' && (COVER_PALETTE_KEYS as readonly string[]).includes(value);
}

/** Picks a palette from the playlist name so every playlist gets a stable look. */
export function paletteForName(name: string): CoverPalette {
  const index = hashString(name.trim() || 'lumen') % COVER_PALETTE_KEYS.length;
  return COVER_PALETTE_KEYS[index]!;
}

export function validateCoverImage(file: Pick<ImageFileInput, 'type' | 'size'>): CoverFileCheck {
  if (!COVER_MIME_TYPES.includes(file.type.toLowerCase())) {
    return { ok: false, reason: 'unsupported-type' };
  }
  if (file.size > COVER_MAX_BYTES) {
    return { ok: false, reason: 'too-large' };
  }
  return { ok: true };
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Up to two uppercase initials from the first words of the seed. */
export function coverMonogram(seed: string): string {
  const words = (seed ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '';
  const letters = words.slice(0, 2).map((word) => Array.from(word)[0] ?? '');
  return letters.join('').toUpperCase();
}

/**
 * Draws a 300 x 300 generated cover as SVG text.
 * The result depends only on palette and seed: no randomness, no external links, no scripts.
 */
export function generatedCoverSvg(cover: { palette: CoverPalette; seed: string }): string {
  const palette = COVER_PALETTES[cover.palette] ?? COVER_PALETTES.slate;
  const seed = cover.seed ?? '';
  const h1 = hashString(`${cover.palette}|${seed}|a`);
  const h2 = hashString(`${cover.palette}|${seed}|b`);
  const h3 = hashString(`${cover.palette}|${seed}|c`);
  const gradientId = `g${hashString(`${cover.palette}|${seed}`).toString(36)}`;

  const circleX = 110 + (h1 % 110);
  const circleY = 70 + (h2 % 80);
  const circleR = 74 + (h3 % 34);
  const ringX = 60 + (h2 % 190);
  const ringY = 80 + (h1 % 150);
  const ringR = 26 + (h3 % 22);
  const rectX = 24 + (h3 % 120);
  const rectY = 150 + (h1 % 60);
  const rectRotation = (h2 % 40) - 20;
  const waveOffset = h1 % 30;
  const monogram = coverMonogram(seed);

  const shapes: string[] = [];
  shapes.push(
    `<circle cx="${circleX}" cy="${circleY}" r="${circleR}" fill="${palette.accent}" fill-opacity="0.88"/>`,
  );
  shapes.push(
    `<circle cx="${ringX}" cy="${ringY}" r="${ringR}" fill="none" stroke="${palette.ink}" stroke-opacity="0.55" stroke-width="3"/>`,
  );
  shapes.push(
    `<rect x="${rectX}" y="${rectY}" width="118" height="34" rx="17" fill="${palette.from}" fill-opacity="0.55" transform="rotate(${rectRotation} ${rectX + 59} ${rectY + 17})"/>`,
  );
  shapes.push(
    `<path d="M0 ${226 + waveOffset} C 60 ${198 + waveOffset}, 120 ${252 + waveOffset}, 180 ${224 + waveOffset} S 270 ${204 + waveOffset}, 300 ${228 + waveOffset} L300 300 L0 300 Z" fill="${palette.from}" fill-opacity="0.72"/>`,
  );

  const monogramText = monogram
    ? `<text x="28" y="268" font-family="system-ui, sans-serif" font-size="72" font-weight="700" letter-spacing="2" fill="${palette.ink}">${escapeXml(monogram)}</text>`
    : '';

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" width="300" height="300">`,
    `<title>${escapeXml(seed || 'Lumen cover')}</title>`,
    `<defs><linearGradient id="${gradientId}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${palette.from}"/><stop offset="1" stop-color="${palette.to}"/></linearGradient></defs>`,
    `<rect width="300" height="300" fill="url(#${gradientId})"/>`,
    shapes.join(''),
    monogramText,
    `</svg>`,
  ].join('');
}

/** Data URL for direct use in an image element. */
export function generatedCoverDataUrl(cover: { palette: CoverPalette; seed: string }): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(generatedCoverSvg(cover))}`;
}
