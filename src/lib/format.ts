import type { Lang } from './types';

export function locale(lang: Lang): string {
  return lang === 'de' ? 'de-DE' : 'en-GB';
}

/** m:ss, or h:mm:ss for long tracks. */
export function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds % 60);
  const m = Math.floor((seconds / 60) % 60);
  const h = Math.floor(seconds / 3600);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

export function fmtDuration(seconds: number, lang: Lang): string {
  const total = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(total / 60);
  const m = total % 60;
  const rtf = new Intl.NumberFormat(locale(lang));
  if (h > 0) {
    return lang === 'de' ? `${rtf.format(h)} Std. ${rtf.format(m)} Min.` : `${rtf.format(h)} hr ${rtf.format(m)} min`;
  }
  return lang === 'de' ? `${rtf.format(m)} Min.` : `${rtf.format(m)} min`;
}

export function fmtNumber(value: number, lang: Lang): string {
  return new Intl.NumberFormat(locale(lang)).format(value);
}

export function fmtDate(ts: number, lang: Lang, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long' }): string {
  try {
    return new Intl.DateTimeFormat(locale(lang), opts).format(new Date(ts));
  } catch {
    return new Date(ts).toDateString();
  }
}

export function fmtMonth(monthIndex: number, lang: Lang, style: 'short' | 'long' = 'short'): string {
  const d = new Date(2024, monthIndex, 1);
  return new Intl.DateTimeFormat(locale(lang), { month: style }).format(d);
}

export function fmtBytes(bytes: number, lang: Lang): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  const nf = new Intl.NumberFormat(locale(lang), { maximumFractionDigits: mb >= 100 ? 0 : 1 });
  return `${nf.format(mb)} MB`;
}

export function greetingKey(hour: number): 'morning' | 'day' | 'evening' | 'night' {
  if (hour >= 5 && hour < 11) return 'morning';
  if (hour >= 11 && hour < 17) return 'day';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

export function uid(prefix = 'id'): string {
  const rnd = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefix}-${rnd}`;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

export function esc(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
