/* Renders the new Lumen "Prism" identity into public/icons/ from one vector source.
   The mark is a tilted glass prism with a lit aperture: saturated spectrum on the
   outside, deep ink glass in the lens, a white-hot core. Drawn in SVG, then PNG. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'public', 'icons');
await mkdir(outDir, { recursive: true });

function defs() {
  return `
  <defs>
    <linearGradient id="tile" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#171a2a"/>
      <stop offset="0.48" stop-color="#0b0d17"/>
      <stop offset="1" stop-color="#05060c"/>
    </linearGradient>
    <radialGradient id="glowA" cx="0.14" cy="0.08" r="0.62">
      <stop offset="0" stop-color="#ff6b3d" stop-opacity="0.72"/>
      <stop offset="1" stop-color="#ff6b3d" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowB" cx="0.92" cy="0.9" r="0.66">
      <stop offset="0" stop-color="#4a8dff" stop-opacity="0.62"/>
      <stop offset="1" stop-color="#4a8dff" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowC" cx="0.86" cy="0.12" r="0.44">
      <stop offset="0" stop-color="#ffd166" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#ffd166" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="prism" x1="0.12" y1="0.04" x2="0.88" y2="0.96">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.18" stop-color="#ffe2a1"/>
      <stop offset="0.38" stop-color="#ff8a4c"/>
      <stop offset="0.56" stop-color="#ff4f8f"/>
      <stop offset="0.76" stop-color="#9a78ff"/>
      <stop offset="1" stop-color="#5ecbff"/>
    </linearGradient>
    <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.92"/>
      <stop offset="0.45" stop-color="#ffffff" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#ffffff" stop-opacity="0.58"/>
    </linearGradient>
    <radialGradient id="lens" cx="0.34" cy="0.28" r="0.86">
      <stop offset="0" stop-color="#2a2f48"/>
      <stop offset="0.48" stop-color="#10121e"/>
      <stop offset="1" stop-color="#06070e"/>
    </radialGradient>
    <radialGradient id="core" cx="0.38" cy="0.32" r="0.72">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="0.46" stop-color="#ffe7ae"/>
      <stop offset="1" stop-color="#ff8a3d"/>
    </radialGradient>
    <radialGradient id="coreHalo" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#ffd27a" stop-opacity="0.68"/>
      <stop offset="1" stop-color="#ffd27a" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="glassShade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="0.35" stop-color="#ffffff" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.38"/>
    </linearGradient>
    <clipPath id="capsuleClip">
      <rect x="181" y="68" width="150" height="376" rx="75"/>
    </clipPath>
  </defs>`;
}

/* Mark drawn around (256, 256); scale lets maskable icons sit safely inside the safe zone. */
function mark(scale = 1) {
  const tx = (256 * (1 - scale)).toFixed(2);
  return `
  <g transform="translate(${tx} ${tx}) scale(${scale})">
    <ellipse cx="256" cy="256" rx="205" ry="86" fill="none" stroke="#ffffff" stroke-opacity="0.22" stroke-width="4" transform="rotate(-38 256 256)"/>
    <ellipse cx="256" cy="256" rx="228" ry="112" fill="none" stroke="#8ed8ff" stroke-opacity="0.16" stroke-width="2.5" transform="rotate(-38 256 256)"/>
    <g transform="rotate(-38 256 256)">
      <rect x="177" y="64" width="158" height="384" rx="79" fill="#000000" fill-opacity="0.42"/>
      <rect x="181" y="68" width="150" height="376" rx="75" fill="url(#prism)"/>
      <g clip-path="url(#capsuleClip)">
        <rect x="181" y="68" width="150" height="376" fill="url(#glassShade)"/>
        <ellipse cx="232" cy="136" rx="34" ry="66" fill="#ffffff" fill-opacity="0.52" transform="rotate(-14 232 136)"/>
        <ellipse cx="318" cy="392" rx="22" ry="58" fill="#6fd8ff" fill-opacity="0.42" transform="rotate(-18 318 392)"/>
        <path d="M199 88 C 245 340 265 390 322 420" fill="none" stroke="#ffffff" stroke-opacity="0.26" stroke-width="5" stroke-linecap="round"/>
      </g>
      <rect x="181" y="68" width="150" height="376" rx="75" fill="none" stroke="url(#rim)" stroke-width="5"/>
    </g>
    <circle cx="256" cy="256" r="112" fill="url(#coreHalo)"/>
    <circle cx="256" cy="256" r="80" fill="url(#lens)"/>
    <circle cx="256" cy="256" r="80" fill="none" stroke="url(#rim)" stroke-width="5"/>
    <circle cx="256" cy="256" r="69" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="2"/>
    <circle cx="256" cy="256" r="27" fill="url(#core)"/>
    <ellipse cx="247" cy="245" rx="11" ry="7" fill="#ffffff" fill-opacity="0.86" transform="rotate(-28 247 245)"/>
    <path d="M214 222 A 58 58 0 0 1 272 202" fill="none" stroke="#ffffff" stroke-opacity="0.58" stroke-width="5" stroke-linecap="round"/>
    <circle cx="386" cy="142" r="13" fill="#ffffff"/>
    <circle cx="386" cy="142" r="33" fill="#ffd166" fill-opacity="0.28"/>
  </g>`;
}

function iconSvg({ rounded = true, scale = 1 } = {}) {
  const rx = rounded ? 116 : 0;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${defs()}
  <rect width="512" height="512" rx="${rx}" fill="url(#tile)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#glowA)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#glowB)"/>
  <rect width="512" height="512" rx="${rx}" fill="url(#glowC)"/>
  ${mark(scale)}
  <rect x="3" y="3" width="506" height="506" rx="${Math.max(rx - 3, 0)}" fill="none" stroke="#ffffff" stroke-opacity="0.16" stroke-width="6"/>
</svg>`;
}

const favicon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="64" height="64">${defs()}
  <rect width="64" height="64" rx="15" fill="url(#tile)"/>
  <rect width="64" height="64" rx="15" fill="url(#glowA)"/>
  <rect width="64" height="64" rx="15" fill="url(#glowB)"/>
  <g transform="translate(32 32) scale(0.111) translate(-256 -256)">${mark(1.06)}</g>
</svg>`;

await writeFile(path.join(outDir, 'lumen-mark.svg'), iconSvg({ rounded: true, scale: 1 }));
await writeFile(path.join(outDir, 'favicon.svg'), favicon);

async function png(svg, size, file) {
  await sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9, effort: 10 }).toFile(path.join(outDir, file));
}

await png(iconSvg({ rounded: true, scale: 1 }), 192, 'icon-192.png');
await png(iconSvg({ rounded: true, scale: 1 }), 512, 'icon-512.png');
await png(iconSvg({ rounded: false, scale: 0.78 }), 512, 'icon-maskable-512.png');
await png(iconSvg({ rounded: false, scale: 0.92 }), 180, 'apple-touch-icon.png');

console.log('Prism icon set written to public/icons');
