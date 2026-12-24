/* Renders the Lumen app icon set into public/icons/ from one vector source. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'icons');
await mkdir(outDir, { recursive: true });

function mark(scale = 1) {
  const c = 256;
  const s = scale;
  const r = 132 * s;
  const inner = 78 * s;
  const stroke = 22 * s;
  return `
  <g>
    <circle cx="${c}" cy="${c}" r="${(r + 34 * s).toFixed(1)}" fill="url(#disc)" fill-opacity="0.55" stroke="#ffffff" stroke-opacity="0.18" stroke-width="${(2.5 * s).toFixed(1)}"/>
    <circle cx="${c}" cy="${c}" r="${r.toFixed(1)}" fill="none" stroke="url(#ring)" stroke-width="${stroke.toFixed(1)}"/>
    <circle cx="${c}" cy="${c}" r="${(r + 2 * s).toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.35" stroke-width="${(2 * s).toFixed(1)}"/>
    <circle cx="${c}" cy="${c}" r="${inner.toFixed(1)}" fill="url(#core)"/>
    <ellipse cx="${(c - 27 * s).toFixed(1)}" cy="${(c - 35 * s).toFixed(1)}" rx="${(44 * s).toFixed(1)}" ry="${(24 * s).toFixed(1)}" fill="#ffffff" fill-opacity="0.62" transform="rotate(-28 ${c} ${c})"/>
    <circle cx="${(c + 136 * s).toFixed(1)}" cy="${(c - 118 * s).toFixed(1)}" r="${(20 * s).toFixed(1)}" fill="#ffffff"/>
    <circle cx="${(c + 136 * s).toFixed(1)}" cy="${(c - 118 * s).toFixed(1)}" r="${(34 * s).toFixed(1)}" fill="#9fe6ff" fill-opacity="0.35"/>
    <path d="M${(c - 176 * s).toFixed(1)} ${(c + 118 * s).toFixed(1)} Q${c} ${(c + 58 * s).toFixed(1)} ${(c + 176 * s).toFixed(1)} ${(c + 118 * s).toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.5" stroke-width="${(10 * s).toFixed(1)}" stroke-linecap="round"/>
  </g>`;
}

function defs() {
  return `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#12235c"/>
      <stop offset="0.5" stop-color="#080e2a"/>
      <stop offset="1" stop-color="#040715"/>
    </linearGradient>
    <radialGradient id="g1" cx="0.2" cy="0.14" r="0.72">
      <stop offset="0" stop-color="#3aa8ff" stop-opacity="0.9"/>
      <stop offset="1" stop-color="#3aa8ff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g2" cx="0.9" cy="0.24" r="0.62">
      <stop offset="0" stop-color="#ff7bd0" stop-opacity="0.72"/>
      <stop offset="1" stop-color="#ff7bd0" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="g3" cx="0.5" cy="1.06" r="0.78">
      <stop offset="0" stop-color="#5a6bff" stop-opacity="0.9"/>
      <stop offset="1" stop-color="#5a6bff" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="ring" x1="0.08" y1="0.02" x2="0.92" y2="0.98">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.4" stop-color="#9fe6ff"/>
      <stop offset="0.75" stop-color="#7fdcff"/>
      <stop offset="1" stop-color="#5a6bff"/>
    </linearGradient>
    <radialGradient id="core" cx="0.36" cy="0.32" r="0.76">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.5" stop-color="#b9f0ff"/>
      <stop offset="1" stop-color="#6a8bff"/>
    </radialGradient>
    <radialGradient id="disc" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.6" stop-color="#9fe6ff" stop-opacity="0.35"/>
      <stop offset="1" stop-color="#5a6bff" stop-opacity="0.1"/>
    </radialGradient>
  </defs>`;
}

function iconSvg({ rounded = true, scale = 1 } = {}) {
  const rx = rounded ? 112 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs()}
  <rect width="512" height="512" rx="${rx}" fill="url(#bg)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#g1)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#g2)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#g3)"/>
  ${mark(scale)}
  <rect x="2" y="2" width="508" height="508" rx="${Math.max(rx - 2, 0)}" fill="none" stroke="#ffffff" stroke-opacity="0.14" stroke-width="4"/>
</svg>`;
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${defs()}
  <rect width="64" height="64" rx="15" fill="url(#bg)"/>
  <rect width="64" height="64" rx="15" fill="url(#g1)"/>
  <rect width="64" height="64" rx="15" fill="url(#g3)"/>
  <g transform="translate(32 32) scale(0.105) translate(-256 -256)">${mark(1)}</g>
</svg>`;

await writeFile(path.join(outDir, 'favicon.svg'), favicon);

async function png(svg, size, file) {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(outDir, file));
}

await png(iconSvg({ rounded: true, scale: 1 }), 192, 'icon-192.png');
await png(iconSvg({ rounded: true, scale: 1 }), 512, 'icon-512.png');
await png(iconSvg({ rounded: false, scale: 0.8 }), 512, 'icon-maskable-512.png');
await png(iconSvg({ rounded: false, scale: 0.92 }), 180, 'apple-touch-icon.png');

console.log('icons written to public/icons');
