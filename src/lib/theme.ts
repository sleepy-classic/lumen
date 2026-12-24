import themesData from '../data/themes.json';
export type ThemeId = 'midnight' | 'ember' | 'mint' | 'ice' | 'sunset';

export interface CanvasTheme {
  bg0: string;
  bg1: string;
  bg2: string;
  orb: [string, string, string];
  orbAlpha: number;
  blend: 'screen' | 'source-over';
  ribbon: string;
  dust: string;
  ring: string;
  core: string;
}

export interface Theme {
  id: ThemeId;
  name: { en: string; de: string };
  mode: 'dark' | 'light';
  swatch: [string, string, string];
  probe: string[];
  vars: Record<string, string>;
  canvas: CanvasTheme;
}

export const THEMES = themesData.themes as unknown as Theme[];
export const DEFAULT_THEME = themesData.default as ThemeId;
export const themeMap = new Map<string, Theme>(THEMES.map((t) => [t.id, t]));

export function getTheme(id: string | undefined): Theme {
  return themeMap.get(id || DEFAULT_THEME) || THEMES[0];
}

/* ---------- colour maths (WCAG 2.x) ---------- */
export type RGB = [number, number, number];

export function hexToRgb(hex: string): RGB {
  let h = hex.trim().replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h, 16);
  if (Number.isNaN(n) || h.length !== 6) return [0, 0, 0];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export function rgbToHex([r, g, b]: RGB): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}
export function parseColor(s: string): [number, number, number, number] {
  const m = s.match(/rgba?\(([^)]+)\)/);
  if (m) {
    const p = m[1].split(',').map((v) => parseFloat(v));
    return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1];
  }
  const [r, g, b] = hexToRgb(s);
  return [r, g, b, 1];
}
export function composite(fg: string | [number, number, number, number], bg: RGB): RGB {
  const [r, g, b, a] = typeof fg === 'string' ? parseColor(fg) : fg;
  return [r * a + bg[0] * (1 - a), g * a + bg[1] * (1 - a), b * a + bg[2] * (1 - a)];
}
export function luminance([r, g, b]: RGB): number {
  const f = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
export function contrast(a: RGB | string, b: RGB | string): number {
  const ca = typeof a === 'string' ? hexToRgb(a) : a;
  const cb = typeof b === 'string' ? hexToRgb(b) : b;
  const la = luminance(ca);
  const lb = luminance(cb);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
export function mixHex(a: string, b: string, t: number): string {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return rgbToHex([ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]);
}
export function rgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
export function rotateHue(hex: string, deg: number): string {
  let [r, g, b] = hexToRgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  h = (h + deg + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const seg = Math.floor(h / 60) % 6;
  const table: Array<[number, number, number]> = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ];
  const [rr, gg, bb] = table[seg];
  return rgbToHex([(rr + m) * 255, (gg + m) * 255, (bb + m) * 255]);
}

/** Returns a valid 6-digit hex colour or null. */
export function normalizeHex(input: string): string | null {
  const s = String(input || '').trim();
  const m = s.match(/^#?([0-9a-fA-F]{6})$/);
  if (m) return '#' + m[1].toLowerCase();
  const m3 = s.match(/^#?([0-9a-fA-F]{3})$/);
  if (m3) return '#' + m3[1].split('').map((c) => c + c).join('').toLowerCase();
  return null;
}

/**
 * Derives a full set of accent tokens from one custom colour so that every
 * derived pair stays readable: text on accent >= 4.5:1, accent text on glass
 * >= 4.5:1 over the theme's worst-case backdrop (pure white).
 */
export function deriveAccent(accentHex: string, mode: 'dark' | 'light'): Record<string, string> {
  let accent = accentHex.toLowerCase();
  let accentInk: string;
  let accentDeep: string;
  if (mode === 'dark') {
    // Push the fill light enough for dark ink; push text colour light enough for glass.
    let guard = 0;
    while (contrast(accent, '#071021') < 5 && guard++ < 40) accent = mixHex(accent, '#ffffff', 0.06);
    accentInk = '#071021';
    accentDeep = accent;
    guard = 0;
    while (contrast(accentDeep, '#ffffff') < 4.8 && guard++ < 60) accentDeep = mixHex(accentDeep, '#ffffff', 0.05);
  } else {
    // Light glass can sit over dark cover art (down to about #e0e0e0 once composited),
    // so darken until the accent text clears 4.5:1 on that worst case too.
    let guard = 0;
    while (contrast(accent, '#ffffff') < 6.3 && guard++ < 80) accent = mixHex(accent, '#000000', 0.05);
    accentInk = '#ffffff';
    accentDeep = accent;
    guard = 0;
    while (contrast(accentDeep, '#ffffff') < 6.3 && guard++ < 80) accentDeep = mixHex(accentDeep, '#000000', 0.05);
  }
  return {
    '--accent': accent,
    '--accent-ink': accentInk,
    '--accent-deep': accentDeep,
    '--accent-soft': rgba(accent, mode === 'dark' ? 0.18 : 0.12),
    '--focus': accentDeep,
    '--art-1': accent,
    '--art-2': rotateHue(accent, 38),
    '--art-3': rotateHue(accent, -52),
  };
}

export interface ResolvedTheme {
  theme: Theme;
  vars: Record<string, string>;
  canvas: CanvasTheme;
}

export function resolveTheme(themeId: string | undefined, customAccent?: string | null): ResolvedTheme {
  const theme = getTheme(themeId);
  const vars: Record<string, string> = { ...theme.vars };
  let canvas: CanvasTheme = { ...theme.canvas, orb: [...theme.canvas.orb] as [string, string, string] };
  const custom = customAccent ? normalizeHex(customAccent) : null;
  if (custom) {
    const acc = deriveAccent(custom, theme.mode);
    Object.assign(vars, acc);
    const orb: [string, string, string] = [acc['--art-1'], acc['--art-2'], acc['--art-3']];
    canvas = {
      ...canvas,
      orb,
      blend: theme.mode === 'dark' ? 'screen' : 'source-over',
      ribbon: theme.mode === 'dark' ? mixHex(acc['--art-1'], '#ffffff', 0.55) : acc['--accent-deep'],
      ring: theme.mode === 'dark' ? mixHex(acc['--art-1'], '#ffffff', 0.65) : acc['--accent-deep'],
    };
  }
  return { theme, vars, canvas };
}

export function applyTheme(themeId: string | undefined, customAccent?: string | null): ResolvedTheme {
  const resolved = resolveTheme(themeId, customAccent);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(resolved.vars)) root.style.setProperty(k, v);
  root.setAttribute('data-theme', resolved.theme.id);
  root.setAttribute('data-lum', resolved.theme.mode);
  root.style.colorScheme = resolved.theme.mode;
  root.style.backgroundColor = resolved.vars['--bg-0'];
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved.vars['--bg-0']);
  try {
    localStorage.setItem('lumen.vars.v1', JSON.stringify({ vars: resolved.vars, mode: resolved.theme.mode, theme: resolved.theme.id, bg: resolved.vars['--bg-0'] }));
  } catch {
    /* storage may be full or blocked */
  }
  return resolved;
}
