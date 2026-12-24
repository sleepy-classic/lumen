import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLyricDoc, hasReadableLyrics, parseLrc, parseLrcOffset, parsePlain } from '../../src/features/lyrics/lrc';
import {
  activeLineIndex,
  activeLineText,
  backingToPlayerVolume,
  countInState,
  countInTotalMs,
  formatTime,
  interpolatePosition,
  isNextLineHidden,
  karaokeStartPosition,
} from '../../src/features/lyrics/sync';
import {
  artistScore,
  buildGetUrl,
  buildSearchUrl,
  durationScore,
  normalizeName,
  scoreCandidate,
  selectBestCandidate,
  titleScore,
} from '../../src/features/lyrics/match';
import { batchLines, buildTranslateUrl, decodeEntities, parseMyMemory, translateLines } from '../../src/features/lyrics/translate';
import { clearLyricsCache, fetchLyrics, LyricsError } from '../../src/features/lyrics/lrclib';
import { lyricsT } from '../../src/features/lyrics/strings';
import type { LrclibRecord, LyricsTrack } from '../../src/features/lyrics/types';

/* ---------- LRC parsing ---------- */

test('parseLrc reads common timestamp forms and sorts by time', () => {
  const raw = ['[00:12.50] second line', '[00:05.2] first line', '[01:02:250] third line', '[00:05.250] first line again'].join('\n');
  // [00:05.2] and [00:05.250] are the same time, so the later text line is the one shown at 5.25 s.
  const lines = parseLrc(raw);
  assert.deepEqual(
    lines.map((l) => l.time),
    [5.2, 5.25, 12.5, 62.25],
  );
  assert.equal(lines[2].text, 'second line');
});

test('parseLrc expands several tags on one line and skips metadata', () => {
  const raw = ['[ar:ProleteR]', '[ti:April Showers]', '[00:10.00][00:20.00] March winds', '[00:15.00] '].join('\n');
  const lines = parseLrc(raw);
  assert.deepEqual(lines, [
    { time: 10, text: 'March winds' },
    { time: 20, text: 'March winds' },
  ]);
});

test('parseLrc applies the LRC offset tag', () => {
  const raw = ['[offset:500]', '[00:10.00] shifted earlier'].join('\n');
  assert.equal(parseLrcOffset(raw), 500);
  assert.equal(parseLrc(raw)[0].time, 9.5);
});

test('parseLrc drops timed blank lines, dedupes and handles empty input', () => {
  const raw = ['[00:01.00]', '[00:02.00] hello', '[00:02.000] hello', '[00:03.00] world'].join('\n');
  assert.deepEqual(parseLrc(raw), [
    { time: 2, text: 'hello' },
    { time: 3, text: 'world' },
  ]);
  assert.deepEqual(parseLrc(''), []);
});

test('parsePlain keeps text lines and drops blank ones', () => {
  assert.deepEqual(parsePlain('Line one\r\n\r\n  Line two  \n'), [
    { time: null, text: 'Line one' },
    { time: null, text: 'Line two' },
  ]);
});

const baseRecord: LrclibRecord = {
  id: 26054882,
  trackName: 'April Showers',
  artistName: 'ProleteR',
  albumName: 'Curses From The Past',
  duration: 269.06,
  instrumental: false,
  plainLyrics: 'March winds and April showers',
  syncedLyrics: '[00:10.00] March winds and April showers',
};

test('buildLyricDoc prefers synced, then plain, then instrumental, then none', () => {
  const synced = buildLyricDoc(baseRecord);
  assert.equal(synced.kind, 'synced');
  assert.equal(synced.synced, true);
  assert.equal(synced.providerUrl, 'https://lrclib.net/lyrics/26054882');

  const plain = buildLyricDoc({ ...baseRecord, syncedLyrics: null });
  assert.equal(plain.kind, 'plain');
  assert.equal(plain.synced, false);
  assert.equal(plain.lines.length, 1);

  const instrumental = buildLyricDoc({ ...baseRecord, syncedLyrics: null, plainLyrics: null, instrumental: true });
  assert.equal(instrumental.kind, 'instrumental');
  assert.equal(hasReadableLyrics(instrumental), false);

  const none = buildLyricDoc({ ...baseRecord, syncedLyrics: null, plainLyrics: null, instrumental: false });
  assert.equal(none.kind, 'none');
  assert.equal(hasReadableLyrics(none), false);
  assert.equal(hasReadableLyrics(synced), true);
  assert.equal(hasReadableLyrics(plain), true);
});

test('buildLyricDoc treats blank-only lyrics as none, not as lyrics', () => {
  const doc = buildLyricDoc({ ...baseRecord, syncedLyrics: '[00:01.00]   ', plainLyrics: '\n\n', instrumental: false });
  assert.equal(doc.kind, 'none');
  assert.deepEqual(doc.lines, []);
});

/* ---------- sync ---------- */

const lines = parseLrc('[00:10.00] one\n[00:20.00] two\n[00:30.00] three');

test('activeLineIndex finds the line that is playing', () => {
  assert.equal(activeLineIndex(lines, 0), -1);
  assert.equal(activeLineIndex(lines, 9.99), -1);
  assert.equal(activeLineIndex(lines, 10), 0);
  assert.equal(activeLineIndex(lines, 19.5), 0);
  assert.equal(activeLineIndex(lines, 20), 1);
  assert.equal(activeLineIndex(lines, 500), 2);
  assert.equal(activeLineIndex([], 12), -1);
  assert.equal(activeLineIndex(parsePlain('a\nb'), 12), -1);
  assert.equal(activeLineText(lines, 21), 'two');
});

test('interpolatePosition advances only while playing and caps extrapolation', () => {
  assert.equal(interpolatePosition(10, 1000, 1500, false), 10);
  assert.equal(interpolatePosition(10, undefined, 1500, true), 10);
  assert.equal(interpolatePosition(10, 1000, 1500, true), 10.5);
  assert.equal(interpolatePosition(10, 1000, 99_000, true), 11.2);
  assert.equal(interpolatePosition(-5, undefined, 0, false), 0);
});

test('karaokeStartPosition starts just before the first line', () => {
  assert.equal(karaokeStartPosition(lines), 8.5);
  assert.equal(karaokeStartPosition(parseLrc('[00:01.00] early')), 0);
  assert.equal(karaokeStartPosition([]), 0);
});

test('countInState counts four beats at 90 BPM and then ends', () => {
  const total = countInTotalMs();
  assert.ok(Math.abs(total - 2666.67) < 1);
  assert.deepEqual(countInState(0), { active: true, beat: 1, total: 4, remainingMs: Math.ceil(total) });
  assert.equal(countInState(700).beat, 2);
  assert.equal(countInState(1400).beat, 3);
  assert.equal(countInState(2100).beat, 4);
  assert.equal(countInState(total).active, false);
  assert.equal(countInState(total + 500).remainingMs, 0);
});

test('isNextLineHidden hides only the upcoming line in karaoke mode', () => {
  assert.equal(isNextLineHidden(1, 0, { hideNext: true }, true), true);
  assert.equal(isNextLineHidden(2, 0, { hideNext: true }, true), false);
  assert.equal(isNextLineHidden(0, 0, { hideNext: true }, true), false);
  assert.equal(isNextLineHidden(0, -1, { hideNext: true }, true), true);
  assert.equal(isNextLineHidden(1, 0, { hideNext: false }, true), false);
  assert.equal(isNextLineHidden(1, 0, { hideNext: true }, false), false);
});

test('backingToPlayerVolume scales and clamps the player volume', () => {
  assert.equal(backingToPlayerVolume(1, 0.35), 0.35);
  assert.equal(backingToPlayerVolume(0.8, 0.5), 0.4);
  assert.equal(backingToPlayerVolume(1, 2), 1);
  assert.equal(backingToPlayerVolume(1, -1), 0);
  assert.equal(backingToPlayerVolume(Number.NaN, 0.5), 0.5);
});

test('formatTime formats minutes and hours', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(62.9), '1:02');
  assert.equal(formatTime(-3), '0:00');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(Number.NaN), '0:00');
});

/* ---------- matching ---------- */

test('normalizeName strips case, diacritics, brackets and punctuation', () => {
  assert.equal(normalizeName('  Café (Remastered) [Live] & More! '), 'cafe and more');
  assert.equal(normalizeName("Don't Say Goodbye"), 'don t say goodbye');
});

test('title, artist and duration scores follow the documented thresholds', () => {
  assert.equal(titleScore('April Showers', 'april showers'), 1);
  assert.equal(titleScore('April Showers (Remastered)', 'April Showers'), 1);
  assert.equal(titleScore('Goldberg Variations, BWV 988: Variatio 26', 'Variatio 26'), 0.8);
  assert.equal(titleScore('Completely Different', 'April Showers'), 0);
  assert.equal(artistScore('ProleteR', 'proleter'), 1);
  assert.equal(artistScore('Kai Engel', 'Kai Engel Ensemble'), 0.7);
  assert.equal(artistScore('Boogie Belgique', 'ProleteR'), 0);
  assert.equal(durationScore(269, 269.4), 1);
  assert.equal(durationScore(265, 269), 0.6);
  assert.equal(durationScore(258, 269), 0.25);
  assert.equal(durationScore(173, 319), 0);
  assert.equal(durationScore(undefined, 269), 0);
});

test('selectBestCandidate picks the exact match and rejects a wrong duration', () => {
  const q = { title: 'April Showers', artist: 'ProleteR', duration: 269 };
  const other = { ...baseRecord, id: 1, artistName: 'Someone Else', duration: 269 };
  const short = { ...baseRecord, id: 2, duration: 120 };
  const exact = { ...baseRecord, id: 3 };
  const best = selectBestCandidate([other, short, exact], q);
  assert.equal(best?.id, 3);
  assert.equal(selectBestCandidate([other, short], q), null);
  // Kain Engel "Waking Stars": LRCLIB lists a 173 s version, the catalog track is 319 s.
  const waking = { id: 40102643, trackName: 'Waking Stars', artistName: 'Kai Engel', duration: 173, instrumental: true, plainLyrics: null, syncedLyrics: null };
  assert.equal(selectBestCandidate([waking], { title: 'Waking Stars', artist: 'Kai Engel', duration: 319 }), null);
});

test('scoreCandidate prefers a synced record over an instrumental flag on a tie', () => {
  const q = { title: 'April Showers', artist: 'ProleteR', duration: 269 };
  const instr = { ...baseRecord, syncedLyrics: null, plainLyrics: null, instrumental: true };
  const synced = { ...baseRecord };
  assert.ok(scoreCandidate(synced, q) > scoreCandidate(instr, q));
  assert.equal(scoreCandidate(instr, q) > 0, true);
});

test('URL builders set the right query fields', () => {
  const q = { title: 'April Showers', artist: 'ProleteR', album: 'Curses From Past Times', duration: 269.4 };
  const get = new URL(buildGetUrl('https://lrclib.net/api/', q));
  assert.equal(get.pathname, '/api/get');
  assert.equal(get.searchParams.get('artist_name'), 'ProleteR');
  assert.equal(get.searchParams.get('track_name'), 'April Showers');
  assert.equal(get.searchParams.get('album_name'), 'Curses From Past Times');
  assert.equal(get.searchParams.get('duration'), '269');
  const search = new URL(buildSearchUrl('https://lrclib.net/api', q, 'fields'));
  assert.equal(search.searchParams.get('track_name'), 'April Showers');
  assert.equal(search.searchParams.get('artist_name'), 'ProleteR');
  const free = new URL(buildSearchUrl('https://lrclib.net/api', q, 'q'));
  assert.equal(free.searchParams.get('q'), 'April Showers ProleteR');
});

/* ---------- LRCLIB client with a stubbed fetch ---------- */

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
}

const april: LyricsTrack = { id: 't1', title: 'April Showers', artist: 'ProleteR', album: 'Curses From Past Times', duration: 269 };

test('fetchLyrics uses the exact /get record when it exists', async () => {
  clearLyricsCache();
  const calls: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/get')) return jsonResponse(baseRecord);
    return jsonResponse([]);
  }) as typeof fetch;
  const doc = await fetchLyrics(april, { fetchImpl: fakeFetch, useCache: false });
  assert.equal(doc.kind, 'synced');
  assert.equal(doc.lines.length, 1);
  assert.equal(calls.length, 1);
  assert.ok(calls[0].includes('track_name=April+Showers'));
});

test('fetchLyrics falls back to /search on 404 and keeps only a strict match', async () => {
  clearLyricsCache();
  const calls: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    calls.push(url);
    if (url.includes('/api/get')) return jsonResponse({ message: 'not found' }, 404);
    if (url.includes('/api/search') && url.includes('track_name=')) return jsonResponse([{ ...baseRecord, id: 77, duration: 268 }]);
    return jsonResponse([]);
  }) as typeof fetch;
  const doc = await fetchLyrics(april, { fetchImpl: fakeFetch, useCache: false });
  assert.equal(doc.kind, 'synced');
  assert.equal(doc.providerId, 77);
  assert.equal(calls.length, 2);
});

test('fetchLyrics returns none when every request misses or nothing matches', async () => {
  clearLyricsCache();
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/get')) return jsonResponse({}, 404);
    if (url.includes('Waking')) {
      return jsonResponse([{ id: 40102643, trackName: 'Waking Stars', artistName: 'Kai Engel', duration: 173, instrumental: true, plainLyrics: null, syncedLyrics: null }]);
    }
    return jsonResponse([]);
  }) as typeof fetch;
  const waking: LyricsTrack = { id: 't2', title: 'Waking Stars', artist: 'Kai Engel', album: 'Evening Colors', duration: 319 };
  const doc = await fetchLyrics(waking, { fetchImpl: fakeFetch, useCache: false });
  assert.equal(doc.kind, 'none');
  assert.deepEqual(doc.lines, []);
  assert.equal(doc.providerId, null);
});

test('fetchLyrics maps an instrumental record to an instrumental document', async () => {
  clearLyricsCache();
  const fakeFetch = (async () =>
    jsonResponse({ id: 9, trackName: 'Black Train', artistName: 'Boogie Belgique', duration: 310, instrumental: true, plainLyrics: null, syncedLyrics: null })) as typeof fetch;
  const doc = await fetchLyrics({ id: 't3', title: 'Black Train', artist: 'Boogie Belgique', duration: 310 }, { fetchImpl: fakeFetch, useCache: false });
  assert.equal(doc.kind, 'instrumental');
  assert.equal(doc.instrumental, true);
});

test('fetchLyrics raises typed errors for server and network failures', async () => {
  clearLyricsCache();
  const http500 = (async () => jsonResponse({ message: 'boom' }, 500)) as typeof fetch;
  await assert.rejects(
    () => fetchLyrics(april, { fetchImpl: http500, useCache: false }),
    (err: unknown) => err instanceof LyricsError && err.kind === 'http',
  );
  const offline = (async () => {
    throw new TypeError('Failed to fetch');
  }) as typeof fetch;
  await assert.rejects(
    () => fetchLyrics(april, { fetchImpl: offline, useCache: false }),
    (err: unknown) => err instanceof LyricsError && err.kind === 'network',
  );
});

/* ---------- translation ---------- */

test('buildTranslateUrl and batchLines respect the MyMemory limits', () => {
  const url = new URL(buildTranslateUrl('Hello\nWorld', 'de'));
  assert.equal(url.origin + url.pathname, 'https://api.mymemory.translated.net/get');
  assert.equal(url.searchParams.get('q'), 'Hello\nWorld');
  assert.equal(url.searchParams.get('langpair'), 'Autodetect|de');
  const batches = batchLines(['a'.repeat(250), '', 'b'.repeat(250), 'c'.repeat(50)]);
  assert.deepEqual(batches, [[0], [2, 3]]);
  // Two lines that fit together stay in one batch (250 + 1 + 160 < 420).
  assert.deepEqual(batchLines(['a'.repeat(250), 'b'.repeat(160), 'c'.repeat(40)]), [[0, 1], [2]]);
  assert.deepEqual(batchLines(['', '  ']), []);
});

test('decodeEntities and parseMyMemory read real-style replies', () => {
  assert.equal(decodeEntities('&quot;Come in!&quot; &amp; more &#39;yes&#39;'), '"Come in!" & more \'yes\'');
  const ok = parseMyMemory({ responseStatus: 200, responseData: { translatedText: 'Märzwinde und Aprilregen\nMachen Platz' } }, 2);
  assert.deepEqual(ok, { ok: true, quota: false, lines: ['Märzwinde und Aprilregen', 'Machen Platz'] });
  const mismatch = parseMyMemory({ responseStatus: 200, responseData: { translatedText: 'only one line' } }, 2);
  assert.equal(mismatch.ok, false);
  const quota = parseMyMemory({ responseStatus: 429, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS' } }, 1);
  assert.equal(quota.quota, true);
  const quotaFlag = parseMyMemory({ responseStatus: 200, quotaFinished: true, responseData: { translatedText: 'x' } }, 1);
  assert.equal(quotaFlag.quota, true);
  assert.equal(parseMyMemory(null, 1).ok, false);
});

test('translateLines batches lines and returns one translation per line', async () => {
  const seen: string[] = [];
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    seen.push(url);
    return jsonResponse({ responseStatus: 200, responseData: { translatedText: 'Zeile eins\nZeile zwei' } });
  }) as typeof fetch;
  const res = await translateLines(['Line one', '', 'Line two'], 'de', { fetchImpl: fakeFetch, useCache: false });
  assert.equal(res.status, 'ready');
  assert.deepEqual(res.lines, ['Zeile eins', null, 'Zeile zwei']);
  assert.equal(seen.length, 1, 'both text lines travel in one batch');
  assert.equal(new URL(seen[0]).searchParams.get('q'), 'Line one\nLine two');
});

test('translateLines falls back to single-line requests when a batch loses its line breaks', async () => {
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const q = new URL(String(input)).searchParams.get('q') || '';
    if (q.includes('\n')) return jsonResponse({ responseStatus: 200, responseData: { translatedText: 'one blob' } });
    return jsonResponse({ responseStatus: 200, responseData: { translatedText: `DE:${q}` } });
  }) as typeof fetch;
  const res = await translateLines(['alpha', 'beta'], 'de', { fetchImpl: fakeFetch, useCache: false });
  assert.equal(res.status, 'ready');
  assert.deepEqual(res.lines, ['DE:alpha', 'DE:beta']);
});

test('translateLines marks a run as partial when one line cannot be translated', async () => {
  const fakeFetch = (async (input: RequestInfo | URL) => {
    const q = new URL(String(input)).searchParams.get('q') || '';
    const count = q.split('\n').length;
    if (q.includes('\n')) return jsonResponse({ responseStatus: 200, responseData: { translatedText: 'one blob' } });
    if (q === 'beta') return jsonResponse({ message: 'nope' }, 500);
    return jsonResponse({ responseStatus: 200, responseData: { translatedText: new Array(count).fill('DE').join('\n') } });
  }) as typeof fetch;
  const res = await translateLines(['alpha', 'beta'], 'de', { fetchImpl: fakeFetch, useCache: false });
  assert.equal(res.status, 'partial');
  assert.deepEqual(res.lines, ['DE', null]);
});

test('translateLines reports the quota honestly and leaves lines untranslated', async () => {
  const fakeFetch = (async () =>
    jsonResponse({ responseStatus: 429, responseData: { translatedText: 'MYMEMORY WARNING: YOU USED ALL AVAILABLE FREE TRANSLATIONS FOR TODAY.' } })) as typeof fetch;
  const res = await translateLines(['alpha', 'beta'], 'de', { fetchImpl: fakeFetch, useCache: false });
  assert.equal(res.status, 'quota');
  assert.deepEqual(res.lines, [null, null]);
});

test('translateLines skips more than 80 lines and reports partial', async () => {
  let calls = 0;
  const fakeFetch = (async (input: RequestInfo | URL) => {
    calls++;
    const q = new URL(String(input)).searchParams.get('q') || '';
    const count = q.split('\n').length;
    return jsonResponse({ responseStatus: 200, responseData: { translatedText: new Array(count).fill('x').join('\n') } });
  }) as typeof fetch;
  const texts = Array.from({ length: 90 }, (_, i) => `line ${i}`);
  const res = await translateLines(texts, 'de', { fetchImpl: fakeFetch, useCache: false });
  assert.equal(res.status, 'partial');
  assert.equal(res.lines.slice(0, 80).every((v) => v === 'x'), true);
  assert.equal(res.lines.slice(80).every((v) => v == null), true);
  assert.ok(calls > 0 && calls < 10);
});

test('translateLines returns empty for empty input', async () => {
  const res = await translateLines(['', '   '], 'de', { useCache: false });
  assert.equal(res.status, 'empty');
});

/* ---------- strings ---------- */

test('English and German strings exist for every key', () => {
  const keys = [
    'lyricsTitle',
    'lyricsEmptyTitle',
    'lyricsEmptyBody',
    'lyricsKaraokeNote',
    'lyricsTranslateNote',
    'lyricsStartCountIn',
    'lyricsBackToPlayer',
  ];
  for (const lang of ['en', 'de'] as const) {
    const t = (key: string, vars?: Record<string, string | number>) => lyricsT(lang, key, vars);
    for (const k of keys) {
      assert.notEqual(t(k), k, `${lang}:${k}`);
    }
  }
  assert.equal(lyricsT('de', 'lyricsCountInReady', { beat: 2, total: 4 }), 'Fertig machen — 2 von 4');
  assert.equal(lyricsT('en', 'lyricsCountInReady', { beat: 2, total: 4 }), 'Get ready — 2 of 4');
  assert.equal(lyricsT('en', 'lyricsKaraokeNote').includes('cannot remove the lead vocal'), true);
});
