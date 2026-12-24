/** Inline SVG icons. No emoji and no icon fonts. All icons are decorative (aria-hidden). */

export type IconName = 'play' | 'pause' | 'previous' | 'next';

const ICON_PATHS: Record<IconName, string[]> = {
  play: ['M8 5.5v13l10.5-6.5z'],
  pause: ['M7 5h3.6v14H7z', 'M13.4 5H17v14h-3.6z'],
  previous: ['M7 5h2.2v14H7z', 'M19 5v14L8.8 12z'],
  next: ['M15 5h2v14h-2z', 'M5 5l9.5 7L5 19z'],
};

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Creates an inline SVG icon element that inherits the text colour. */
export function createIcon(doc: Document, name: IconName, sizeEm = 1.25): SVGSVGElement {
  const svg = doc.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(sizeEm) + 'em');
  svg.setAttribute('height', String(sizeEm) + 'em');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'lm-icon');
  for (const d of ICON_PATHS[name]) {
    const path = doc.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  return svg;
}

/** Replaces an icon button's icon while keeping its accessible label. */
export function setIcon(button: HTMLElement, name: IconName): void {
  const existing = button.querySelector('svg');
  const doc = button.ownerDocument;
  const icon = createIcon(doc, name, 1.25);
  if (existing && existing.parentNode === button) button.replaceChild(icon, existing);
  else button.appendChild(icon);
}
