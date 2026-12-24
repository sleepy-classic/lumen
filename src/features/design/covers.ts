/**
 * Procedural cover art. Every sleeve is crisp vector geometry drawn in code,
 * so the catalogue needs no image files and no network requests.
 */

import { mix } from './contrast.ts';

export type CoverMotif = 'rings' | 'horizon' | 'tide' | 'prism' | 'eclipse' | 'bloom' | 'bars' | 'orb';

export interface CoverSpec {
  motif: CoverMotif;
  /** [primary, deep ground, highlight] */
  colors: [string, string, string];
}

function safeId(uid: string): string {
  return uid.replace(/[^a-zA-Z0-9_-]/g, '') || 'c';
}

function motifBody(spec: CoverSpec, id: string): string {
  const [c1, c2, c3] = spec.colors;
  const main = `url(#m-${id})`;
  const mainRad = `url(#r-${id})`;
  switch (spec.motif) {
    case 'rings':
      return [
        `<circle cx="100" cy="100" r="82" fill="none" stroke="${c1}" stroke-opacity=".45" stroke-width="2"/>`,
        `<circle cx="100" cy="100" r="66" fill="none" stroke="${c1}" stroke-width="14" stroke-opacity=".92"/>`,
        `<circle cx="100" cy="100" r="66" fill="none" stroke="${c3}" stroke-width="2" stroke-dasharray="46 369" stroke-linecap="round" transform="rotate(-62 100 100)"/>`,
        `<circle cx="100" cy="100" r="46" fill="none" stroke="${c3}" stroke-width="2.5" stroke-opacity=".8"/>`,
        `<circle cx="100" cy="100" r="28" fill="${c2}"/>`,
        `<circle cx="100" cy="100" r="12" fill="${c3}"/>`,
        `<circle cx="100" cy="100" r="4" fill="${c2}"/>`,
        `<circle cx="166" cy="54" r="6" fill="${c3}"/>`,
      ].join('');
    case 'horizon':
      return [
        `<circle cx="100" cy="124" r="58" fill="${main}"/>`,
        `<rect x="0" y="124" width="200" height="76" fill="${c2}" opacity=".72"/>`,
        `<rect x="0" y="123" width="200" height="2" fill="${c3}" opacity=".9"/>`,
        `<rect x="24" y="62" width="152" height="2" rx="1" fill="${c3}" opacity=".45"/>`,
        `<rect x="18" y="134" width="164" height="5" rx="2.5" fill="${c1}" opacity=".88"/>`,
        `<rect x="40" y="148" width="120" height="4" rx="2" fill="${c3}" opacity=".62"/>`,
        `<rect x="56" y="162" width="88" height="4" rx="2" fill="${c1}" opacity=".56"/>`,
        `<rect x="72" y="177" width="56" height="4" rx="2" fill="${c3}" opacity=".42"/>`,
      ].join('');
    case 'tide':
      return [
        `<circle cx="146" cy="54" r="34" fill="none" stroke="${c1}" stroke-width="2" opacity=".5"/>`,
        `<circle cx="146" cy="54" r="19" fill="${c3}" opacity=".92"/>`,
        `<path d="M0 120 C 34 92, 66 144, 100 116 S 168 92, 200 112 L200 200 L0 200 Z" fill="${c1}" opacity=".9"/>`,
        `<path d="M0 142 C 36 114, 70 166, 104 140 S 170 120, 200 138 L200 200 L0 200 Z" fill="${c3}" opacity=".82"/>`,
        `<path d="M0 166 C 38 144, 72 188, 108 164 S 172 146, 200 162 L200 200 L0 200 Z" fill="${c2}" opacity=".94"/>`,
        `<path d="M0 120 C 34 92, 66 144, 100 116 S 168 92, 200 112" fill="none" stroke="${c3}" stroke-width="3" stroke-linecap="round"/>`,
        `<path d="M0 142 C 36 114, 70 166, 104 140 S 170 120, 200 138" fill="none" stroke="${c2}" stroke-width="2" stroke-linecap="round" opacity=".7"/>`,
      ].join('');
    case 'prism':
      return [
        `<path d="M200 0 L200 60 L112 132 L62 96 Z" fill="${main}" opacity=".62"/>`,
        `<path d="M86 152 L190 152 L40 200 L0 200 Z" fill="${c1}" opacity=".34"/>`,
        `<path d="M138 74 L190 152 L86 152 Z" fill="${c3}" opacity=".2"/>`,
        `<path d="M138 74 L190 152 L86 152 Z" fill="none" stroke="${c3}" stroke-width="3.2" stroke-linejoin="round"/>`,
        `<path d="M138 74 L138 196" stroke="${c3}" stroke-width="1.6" stroke-dasharray="3 8" stroke-linecap="round" opacity=".7"/>`,
        `<circle cx="44" cy="48" r="10" fill="${c1}"/>`,
        `<circle cx="44" cy="48" r="20" fill="none" stroke="${c1}" stroke-width="1.6" opacity=".5"/>`,
      ].join('');
    case 'eclipse':
      return [
        `<circle cx="100" cy="94" r="72" fill="${c1}" opacity=".16"/>`,
        `<circle cx="100" cy="94" r="62" fill="none" stroke="${c1}" stroke-width="1.5" opacity=".5"/>`,
        `<circle cx="100" cy="94" r="47" fill="${c2}"/>`,
        `<circle cx="100" cy="94" r="51" fill="none" stroke="${main}" stroke-width="6.5"/>`,
        `<circle cx="86" cy="80" r="11" fill="${c1}" opacity=".32"/>`,
        `<circle cx="36" cy="40" r="2.2" fill="${c3}"/>`,
        `<circle cx="166" cy="34" r="1.7" fill="${c3}" opacity=".85"/>`,
        `<circle cx="170" cy="160" r="2.4" fill="${c1}"/>`,
        `<circle cx="38" cy="156" r="1.6" fill="${c1}" opacity=".85"/>`,
        `<path d="M28 176 H172" stroke="${c3}" stroke-width="2.2" stroke-linecap="round" opacity=".5"/>`,
      ].join('');
    case 'bloom': {
      const petals: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        const fill = i % 2 === 0 ? c1 : c3;
        const opacity = i % 2 === 0 ? 0.86 : 0.62;
        petals.push(
          `<ellipse cx="0" cy="-42" rx="21" ry="46" fill="${fill}" opacity="${opacity}" transform="rotate(${i * 60})"/>`,
        );
      }
      return [
        `<g transform="translate(100 100)">${petals.join('')}<circle r="21" fill="${c2}"/><circle r="10" fill="${c3}"/><circle r="3.4" fill="${c2}"/></g>`,
      ].join('');
    }
    case 'bars': {
      const xs = [24, 47, 70, 93, 116, 139, 162];
      const heights = [40, 76, 54, 106, 68, 90, 48];
      const bars = xs
        .map((x, i) => {
          const h = heights[i];
          const opacity = i % 2 === 0 ? 0.96 : 0.68;
          return `<rect x="${x}" y="${158 - h}" width="15" height="${h}" rx="7.5" fill="${main}" opacity="${opacity}"/>`;
        })
        .join('');
      return [
        `<circle cx="100" cy="40" r="11" fill="${c3}"/>`,
        bars,
        `<path d="M16 168 H184" stroke="${c3}" stroke-width="2.2" stroke-linecap="round" opacity=".5"/>`,
      ].join('');
    }
    case 'orb':
    default:
      return [
        `<circle cx="100" cy="100" r="84" fill="none" stroke="${c1}" stroke-width="1.6" opacity=".5" stroke-dasharray="2 9" stroke-linecap="round"/>`,
        `<circle cx="100" cy="100" r="62" fill="${mainRad}"/>`,
        `<ellipse cx="100" cy="100" rx="88" ry="24" fill="none" stroke="${c3}" stroke-width="2.6" opacity=".72" transform="rotate(-24 100 100)"/>`,
        `<ellipse cx="100" cy="100" rx="88" ry="24" fill="none" stroke="${c1}" stroke-width="1.6" opacity=".6" transform="rotate(34 100 100)"/>`,
        `<circle cx="151" cy="145" r="7.5" fill="${c3}"/>`,
        `<circle cx="48" cy="54" r="4" fill="${c1}"/>`,
      ].join('');
  }
}

/**
 * Returns a complete inline SVG for a cover. `uid` must be unique on the page
 * so gradient ids never collide.
 */
export function coverSvg(spec: CoverSpec, uid: string, className = ''): string {
  const id = safeId(uid);
  const [c1, c2, c3] = spec.colors;
  const deep = mix(c2, '#000000', 0.38);
  const cls = className ? `lu-cover__svg ${className}` : 'lu-cover__svg';
  return (
    `<svg class="${cls}" viewBox="0 0 200 200" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">` +
    `<defs>` +
    `<linearGradient id="b-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c2}"/><stop offset="1" stop-color="${deep}"/></linearGradient>` +
    `<linearGradient id="m-${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c3}"/><stop offset=".55" stop-color="${c1}"/><stop offset="1" stop-color="${mix(c1, c2, 0.45)}"/></linearGradient>` +
    `<radialGradient id="r-${id}" cx=".34" cy=".3" r=".82"><stop offset="0" stop-color="${c3}"/><stop offset=".45" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient>` +
    `</defs>` +
    `<rect width="200" height="200" fill="url(#b-${id})"/>` +
    motifBody(spec, id) +
    `<rect x="0.75" y="0.75" width="198.5" height="198.5" fill="none" stroke="rgba(255,255,255,0.16)" stroke-width="1.5"/>` +
    `</svg>`
  );
}

/** Cover art inside a sized frame; `label` is optional alt-style text for standalone use. */
export function coverHtml(spec: CoverSpec, uid: string, className = ''): string {
  const cls = className ? `lu-cover ${className}` : 'lu-cover';
  return `<span class="${cls}">${coverSvg(spec, uid)}</span>`;
}

/** A 2 × 2 mosaic used for mixes and playlists. */
export function mosaicHtml(covers: readonly CoverSpec[], uid: string, className = ''): string {
  const four = [covers[0], covers[1], covers[2], covers[3] ?? covers[0]];
  const cls = className ? `lu-cover lu-mosaic ${className}` : 'lu-cover lu-mosaic';
  return `<span class="${cls}">${four
    .map((cover, i) => `<span class="lu-mosaic__cell">${coverSvg(cover, `${uid}-${i}`)}</span>`)
    .join('')}</span>`;
}
