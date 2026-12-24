/**
 * Hand-drawn SVG icon set. One grid (24 × 24), one stroke weight (1.75),
 * round caps and joins. No emoji, no icon font, no external asset.
 */

export const ICONS = {
  play: '<path d="M8.4 5.4v13.2L19 12z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  pause:
    '<rect x="6.8" y="5.2" width="3.8" height="13.6" rx="1.4" fill="currentColor" stroke="none"/><rect x="13.4" y="5.2" width="3.8" height="13.6" rx="1.4" fill="currentColor" stroke="none"/>',
  previous:
    '<path d="M6.4 5.5v13" stroke-width="2"/><path d="M18.4 6.6v10.8L9.6 12z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  next: '<path d="M17.6 5.5v13" stroke-width="2"/><path d="M5.6 6.6v10.8L14.4 12z" fill="currentColor" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/>',
  shuffle:
    '<path d="M3.5 7h2.9c4.6 0 6.1 10 10.7 10h3.4"/><path d="M17 4.6 20.4 7 17 9.4"/><path d="M3.5 17h2.9c1.8 0 3.1-1.5 4.4-3.4"/><path d="M13.5 9.7C14.6 8.2 15.8 7 17.4 7h3.1"/><path d="M17 14.6 20.4 17 17 19.4"/>',
  heart:
    '<path d="M12 19.8s-7.2-4.3-7.2-9.4A4.1 4.1 0 0 1 12 7.8a4.1 4.1 0 0 1 7.2 2.6c0 5.1-7.2 9.4-7.2 9.4z"/>',
  heartFilled:
    '<path d="M12 19.8s-7.2-4.3-7.2-9.4A4.1 4.1 0 0 1 12 7.8a4.1 4.1 0 0 1 7.2 2.6c0 5.1-7.2 9.4-7.2 9.4z" fill="currentColor"/>',
  grip:
    '<g fill="currentColor" stroke="none"><circle cx="9" cy="7" r="1.4"/><circle cx="15" cy="7" r="1.4"/><circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/><circle cx="9" cy="17" r="1.4"/><circle cx="15" cy="17" r="1.4"/></g>',
  check: '<path d="m5 12.6 4.4 4.4L19 7.4"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="3" fill="currentColor" stroke="none"/>',
  sun: '<circle cx="12" cy="12" r="3.9"/><path d="M12 2.8v2.3M12 18.9v2.3M2.8 12h2.3M18.9 12h2.3M5.5 5.5l1.6 1.6M16.9 16.9l1.6 1.6M18.5 5.5l-1.6 1.6M7.1 16.9l-1.6 1.6"/>',
  moon: '<path d="M19.6 14.3A7.8 7.8 0 0 1 9.7 4.4a7.8 7.8 0 1 0 9.9 9.9z"/>',
  lock: '<rect x="5" y="10.4" width="14" height="10.2" rx="3"/><path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4"/><circle cx="12" cy="15.5" r="1.3" fill="currentColor" stroke="none"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.2 2"/>',
  target:
    '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.7"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  move: '<path d="M4.5 7.5 9 12l-4.5 4.5M11.5 7.5 16 12l-4.5 4.5"/><path d="M19.2 6.8v10.4"/>',
  unwind:
    '<path d="M3 8.8c2.2 0 2.2 2 4.5 2s2.3-2 4.5-2 2.3 2 4.5 2 2.3-2 4.5-2"/><path d="M3 15.2c2.2 0 2.2 2 4.5 2s2.3-2 4.5-2 2.3 2 4.5 2 2.3-2 4.5-2"/>',
  spark:
    '<path d="M12 3.4c.7 4.7 3.4 7.4 8.1 8.1-4.7.7-7.4 3.4-8.1 8.1-.7-4.7-3.4-7.4-8.1-8.1 4.7-.7 7.4-3.4 8.1-8.1z"/>',
  download: '<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19.5h14"/>',
  pin: '<path d="M9.5 3.6h5l-.8 5.1 3 3.1v1.8H7.3v-1.8l3-3.1z"/><path d="M12 13.6v6.8"/>',
  trendUp: '<path d="M4 16.5 10 10.5l3.5 3.5L20 7.5"/><path d="M14.5 7.5H20V13"/>',
  trendDown: '<path d="M4 7.5 10 13.5l3.5-3.5L20 16.5"/><path d="M14.5 16.5H20V11"/>',
  reset: '<path d="M4.6 12a7.4 7.4 0 1 0 2.3-5.4"/><path d="M4.6 4.6V9H9"/>',
  home: '<path d="M4 11.6 12 4.6l8 7"/><path d="M6.3 10.2v9.3h11.4v-9.3"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="2.2"/><rect x="13" y="4" width="7" height="7" rx="2.2"/><rect x="4" y="13" width="7" height="7" rx="2.2"/><rect x="13" y="13" width="7" height="7" rx="2.2"/>',
  palette:
    '<path d="M12 3.6a8.4 8.4 0 1 0 0 16.8c1.4 0 2-1 1.6-2.1-.4-1.3.3-2.4 1.7-2.4h1.9a3.2 3.2 0 0 0 3.2-3.2c0-4.7-3.7-9.1-8.4-9.1z"/><g fill="currentColor" stroke="none"><circle cx="8.1" cy="10.2" r="1.15"/><circle cx="12" cy="7.7" r="1.15"/><circle cx="15.9" cy="9.7" r="1.15"/></g>',
  share: '<path d="M12 15V4.2M8 8.2 12 4.2l4 4"/><path d="M5 12.6v4.9a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4.9"/>',
  chevronRight: '<path d="m9 5.5 6.5 6.5L9 18.5"/>',
} as const;

export type IconName = keyof typeof ICONS;

/** Returns an inline SVG string for an icon. Decorative by default. */
export function icon(name: IconName, className = ''): string {
  const body = ICONS[name];
  const cls = className ? `lu-icon ${className}` : 'lu-icon';
  return `<svg class="${cls}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

/**
 * The Lumen mark: a bright disc inside a broken aperture ring.
 * Three arcs open clockwise; the mark reads as light passing through glass.
 */
export function lumenMark(className = ''): string {
  const cls = className ? `lu-mark ${className}` : 'lu-mark';
  return `<svg class="${cls}" viewBox="0 0 32 32" width="32" height="32" fill="none" aria-hidden="true" focusable="false"><circle cx="16" cy="16" r="4.6" fill="currentColor"/><path d="M16 4.2A11.8 11.8 0 0 1 27.8 16" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"/><path d="M28 18.6A12 12 0 0 1 11.2 27.9" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" opacity=".72"/><path d="M4.4 14.4A12 12 0 0 1 13.2 4.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" opacity=".48"/></svg>`;
}
