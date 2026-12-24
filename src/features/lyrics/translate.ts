/* Line-by-line translation through MyMemory (https://mymemory.translated.net).
   Free and keyless. No account, no key. Anonymous use is limited to about
   5000 characters a day for the whole network; when the limit is hit the
   module reports it honestly and keeps the source lines only.
   This is machine translation and is labelled as such in the UI. */
import type { LyricsLang } from './types';

export const MYMEMORY_BASE = 'https://api.mymemory.translated.net/get';

export interface TargetLang {
  code: string;
  /** Native name, shown as-is in both UI languages. */
  label: string;
}

export const TARGET_LANGS: TargetLang[] = [
  { code: 'de', label: 'Deutsch' },
  { code: 'en', label: 'English' },
  { code: 'fr', label: 'Français' },
  { code: 'es', label: 'Español' },
  { code: 'it', label: 'Italiano' },
  { code: 'pt', label: 'Português' },
];

/** MyMemory rejects queries above 500 bytes; keep a safety margin. */
export const MAX_BATCH_CHARS = 420;
export const MAX_TRANSLATE_LINES = 80;

export function translateNote(lang: LyricsLang): string {
  return lang === 'de'
    ? 'Maschinelle Übersetzung von MyMemory. Nicht von einem Menschen geprüft.'
    : 'Machine translation by MyMemory. Not checked by a person.';
}

export function buildTranslateUrl(text: string, target: string, source = 'Autodetect'): string {
  const u = new URL(MYMEMORY_BASE);
  u.searchParams.set('q', text);
  u.searchParams.set('langpair', `${source}|${target}`);
  return u.toString();
}

/** Groups line indexes into batches that stay under `MAX_BATCH_CHARS`. Empty lines are skipped. */
export function batchLines(texts: string[], maxChars = MAX_BATCH_CHARS): number[][] {
  const batches: number[][] = [];
  let current: number[] = [];
  let size = 0;
  texts.forEach((text, i) => {
    if (!text || !text.trim()) return;
    const len = text.length + 1;
    if (current.length && size + len > maxChars) {
      batches.push(current);
      current = [];
      size = 0;
    }
    current.push(i);
    size += len;
  });
  if (current.length) batches.push(current);
  return batches;
}

const ENTITIES: Record<string, string> = {
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&#x27;': "'",
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(?:quot|#39|apos|#x27|amp|lt|gt);/g, (m) => ENTITIES[m] || m);
}

export interface MyMemoryReply {
  ok: boolean;
  quota: boolean;
  lines: string[];
}

/** Reads one MyMemory response. Returns `lines` split by newline. */
export function parseMyMemory(json: unknown, expectedCount: number): MyMemoryReply {
  const fail: MyMemoryReply = { ok: false, quota: false, lines: [] };
  if (!json || typeof json !== 'object') return fail;
  const root = json as { responseStatus?: number | string; quotaFinished?: boolean; responseData?: { translatedText?: string } };
  const status = Number(root.responseStatus);
  if (root.quotaFinished || status === 429) return { ok: false, quota: true, lines: [] };
  if (status !== 200) return fail;
  const raw = root.responseData?.translatedText;
  if (typeof raw !== 'string' || !raw.trim()) return fail;
  if (/MYMEMORY WARNING/i.test(raw) || /QUERY LENGTH LIMIT/i.test(raw)) return { ok: false, quota: true, lines: [] };
  const lines = decodeEntities(raw).split(/\r?\n/).map((s) => s.trim());
  if (lines.length !== expectedCount) return fail;
  return { ok: true, quota: false, lines };
}

export interface TranslateResult {
  status: 'ready' | 'partial' | 'quota' | 'error' | 'empty';
  lines: (string | null)[];
}

export interface TranslateOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  source?: string;
  baseUrl?: string;
  now?: () => number;
  /** Skip the module cache (tests). */
  useCache?: boolean;
}

const TR_CACHE_KEY = 'lumen.lyrics.tr.v1';
const TR_CACHE_MAX = 600;
const MIN_GAP_MS = 220;
let memTr: Record<string, string> | null = null;
let lastTrAt = 0;

function trStorage(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

function readTrCache(): Record<string, string> {
  if (memTr) return memTr;
  try {
    const raw = trStorage()?.getItem(TR_CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    memTr = parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    memTr = {};
  }
  return memTr;
}

function writeTrCache(map: Record<string, string>): void {
  memTr = map;
  try {
    const entries = Object.entries(map).slice(-TR_CACHE_MAX);
    trStorage()?.setItem(TR_CACHE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    /* ignore */
  }
}

export function clearTranslateCache(): void {
  memTr = {};
  try {
    trStorage()?.removeItem(TR_CACHE_KEY);
  } catch {
    /* ignore */
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error('aborted'));
      return;
    }
    const onAbort = () => {
      clearTimeout(t);
      reject(new Error('aborted'));
    };
    const t = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function requestBatch(
  texts: string[],
  target: string,
  opts: TranslateOptions,
  allowRetry: boolean,
): Promise<MyMemoryReply> {
  const fetchImpl = opts.fetchImpl || fetch;
  const now = opts.now || Date.now;
  const wait = lastTrAt + MIN_GAP_MS - now();
  if (wait > 0) await sleep(wait, opts.signal);
  lastTrAt = now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const ctrl = new AbortController();
  const onAbort = () => ctrl.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    timer = setTimeout(() => ctrl.abort(), 12000);
    const url = opts.baseUrl
      ? `${opts.baseUrl}?q=${encodeURIComponent(texts.join('\n'))}&langpair=${encodeURIComponent(`${opts.source || 'Autodetect'}|${target}`)}`
      : buildTranslateUrl(texts.join('\n'), target, opts.source);
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { Accept: 'application/json' } });
    if (res.status === 429) {
      if (allowRetry) {
        await sleep(1500, opts.signal);
        return requestBatch(texts, target, opts, false);
      }
      return { ok: false, quota: true, lines: [] };
    }
    if (!res.ok) return { ok: false, quota: false, lines: [] };
    return parseMyMemory(await res.json(), texts.length);
  } catch (err) {
    if (opts.signal?.aborted || (err as Error)?.name === 'AbortError') throw new Error('aborted');
    return { ok: false, quota: false, lines: [] };
  } finally {
    if (timer) clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Translates lyric lines into `target`. Cached lines are reused.
 * Lines past `MAX_TRANSLATE_LINES` stay untranslated and mark the result `partial`.
 * Batch responses that do not keep the line count fall back to one request per line.
 */
export async function translateLines(texts: string[], target: string, opts: TranslateOptions = {}): Promise<TranslateResult> {
  const out: (string | null)[] = new Array(texts.length).fill(null);
  if (!texts.some((t) => t && t.trim())) return { status: 'empty', lines: out };
  const cache = opts.useCache === false ? {} : { ...readTrCache() };
  const cacheChanged = { value: false };
  const keyFor = (text: string) => `${target}|${text}`;
  let pending: number[] = [];
  texts.forEach((text, i) => {
    if (!text || !text.trim()) return;
    if (i >= MAX_TRANSLATE_LINES) return;
    const hit = cache[keyFor(text)];
    if (typeof hit === 'string') out[i] = hit;
    else pending.push(i);
  });

  let quota = false;
  let failed = 0;
  let partialByLimit = texts.slice(MAX_TRANSLATE_LINES).some((t) => t && t.trim());

  const groups = batchLines(pending.map((i) => texts[i])).map((g) => g.map((k) => pending[k]));
  for (const group of groups) {
    if (quota) break;
    const batchTexts = group.map((i) => texts[i]);
    let reply = await requestBatch(batchTexts, target, opts, true);
    if (!reply.ok && !reply.quota && batchTexts.length > 1) {
      // The batch came back in a different shape: try each line alone.
      for (const i of group) {
        if (quota) break;
        const single = await requestBatch([texts[i]], target, opts, true);
        if (single.ok && single.lines[0]) {
          out[i] = single.lines[0];
          cache[keyFor(texts[i])] = single.lines[0];
          cacheChanged.value = true;
        } else if (single.quota) {
          quota = true;
        } else {
          failed++;
        }
      }
      continue;
    }
    if (reply.quota) {
      quota = true;
      break;
    }
    if (!reply.ok) {
      failed += group.length;
      continue;
    }
    group.forEach((i, k) => {
      const tr = reply.lines[k];
      if (tr) {
        out[i] = tr;
        cache[keyFor(texts[i])] = tr;
        cacheChanged.value = true;
      }
    });
  }

  if (cacheChanged.value && opts.useCache !== false) writeTrCache(cache);
  if (quota) return { status: 'quota', lines: out };
  const missing = out.filter((v) => v == null).length;
  if (failed > 0 && missing > 0) return { status: missing === out.length ? 'error' : 'partial', lines: out };
  if (partialByLimit) return { status: 'partial', lines: out };
  return { status: 'ready', lines: out };
}
