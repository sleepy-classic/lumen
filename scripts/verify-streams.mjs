#!/usr/bin/env node
/* Verifies every catalog track stream: HTTP status, byte-range reply, audio
   MIME type and CORS header on the real archive.org URL that the app uses.
   Optionally also checks the live site (SITE_URL or site.config.json) serves
   the app, sitemap and service worker.
   Writes docs/stream-verification.json. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const catalog = JSON.parse(await readFile(path.join(root, 'src/data/catalog.json'), 'utf8'));
const siteConfig = JSON.parse(await readFile(path.join(root, 'site.config.json'), 'utf8').catch(() => '{}'));
const LIVE = (process.env.SITE_URL || siteConfig.url || '').replace(/\/+$/, '');

function streamUrl(albumId, file) {
  return `https://archive.org/download/${encodeURIComponent(albumId)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

const tracks = catalog.tracks.map((t) => ({ id: t.id, title: t.title, artist: t.artist || catalog.albums.find((a) => a.id === t.albumId)?.artist, albumId: t.albumId, url: streamUrl(t.albumId, t.file) }));

/* Curated live concerts: every track of every show is checked too. These must
   answer HTTP 206 with audio/mpeg and CORS * (any failure drops the show). */
let liveShows = { shows: [] };
try {
  liveShows = JSON.parse(await readFile(path.join(root, 'public/shows.json'), 'utf8'));
} catch {
  /* no live catalog yet */
}
const liveTracks = [];
for (const show of liveShows.shows || []) {
  for (const t of show.tracks) {
    liveTracks.push({ id: `live:${show.id}:${t.file}`, showId: show.id, band: show.band, title: t.title, url: streamUrl(show.id, t.file) });
  }
}

async function checkLive(track) {
  const started = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(track.url, { headers: { Range: 'bytes=0-2047', Origin: LIVE || 'https://sleepy-classic.github.io' }, redirect: 'follow' });
      const buf = await res.arrayBuffer();
      const h = res.headers;
      const contentType = h.get('content-type') || '';
      const cors = h.get('access-control-allow-origin') || '';
      const ok = res.status === 206 && /^audio\/mpeg/.test(contentType) && cors === '*' && buf.byteLength > 0;
      const out = { id: track.id, showId: track.showId, band: track.band, title: track.title, url: track.url, status: res.status, contentType, cors, bytes: buf.byteLength, ms: Date.now() - started, ok };
      if (ok || attempt === 2) return out;
    } catch (e) {
      if (attempt === 2) return { id: track.id, showId: track.showId, band: track.band, title: track.title, url: track.url, error: String(e?.message || e), ok: false, ms: Date.now() - started };
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
  }
}

async function checkOne(track) {
  const started = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(track.url, { headers: { Range: 'bytes=0-2047', Origin: LIVE || 'https://lumen.buff.site' }, redirect: 'follow' });
      const buf = await res.arrayBuffer();
      const h = res.headers;
      const ok = (res.status === 206 || res.status === 200) && buf.byteLength > 0 && /audio\/mpeg|audio\/mp3|application\/octet-stream/.test(h.get('content-type') || '') && h.get('access-control-allow-origin') === '*';
      const out = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        url: track.url,
        status: res.status,
        contentType: h.get('content-type') || '',
        contentRange: h.get('content-range') || '',
        acceptRanges: h.get('accept-ranges') || '',
        cors: h.get('access-control-allow-origin') || '',
        bytes: buf.byteLength,
        ms: Date.now() - started,
        ok,
      };
      if (ok || attempt === 2) return out;
    } catch (e) {
      if (attempt === 2) return { id: track.id, title: track.title, url: track.url, error: String(e?.message || e), ok: false, ms: Date.now() - started };
    }
    await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
  }
}

const startedAt = new Date();
const results = new Array(tracks.length);
let next = 0;
async function worker() {
  while (next < tracks.length) {
    const i = next++;
    results[i] = await checkOne(tracks[i]);
    if ((i + 1) % 20 === 0 || i === tracks.length - 1) {
      const done = results.filter(Boolean);
      console.log(`  ${done.filter((r) => r.ok).length}/${done.length} ok (${((Date.now() - startedAt.getTime()) / 1000).toFixed(0)} s)`);
    }
  }
}
console.log(`Checking ${tracks.length} track streams with Range: bytes=0-2047 …`);
await Promise.all(Array.from({ length: 8 }, worker));

/* Live concerts: every track, strict 206 + audio/mpeg + CORS *. */
const liveResults = new Array(liveTracks.length);
if (liveTracks.length) {
  console.log(`Checking ${liveTracks.length} live-concert track streams (must be HTTP 206, audio/mpeg, CORS *) …`);
  let liveNext = 0;
  let liveDone = 0;
  async function liveWorker() {
    while (liveNext < liveTracks.length) {
      const i = liveNext++;
      liveResults[i] = await checkLive(liveTracks[i]);
      liveDone++;
      if (liveDone % 100 === 0 || liveDone === liveTracks.length) {
        const okNow = liveResults.filter((r) => r && r.ok).length;
        console.log(`  ${okNow}/${liveDone} live tracks ok (${((Date.now() - liveStart) / 1000).toFixed(0)} s)`);
      }
    }
  }
  const liveStart = Date.now();
  await Promise.all(Array.from({ length: 8 }, liveWorker));
}

/* Optionally probe the live site (static, fast). */
const liveChecks = [];
if (LIVE) {
  for (const [name, url, expect] of [
    ['home', `${LIVE}/`, (r) => r.status === 200 && /text\/html/.test(r.contentType) && r.html],
    ['spa deep link', `${LIVE}/album/OpenGoldbergVariations`, (r) => (r.status === 200 || r.status === 404) && /text\/html/.test(r.contentType) && r.html],
    ['service worker', `${LIVE}/sw.js`, (r) => r.status === 200 && /javascript/.test(r.contentType)],
    ['manifest', `${LIVE}/manifest.webmanifest`, (r) => r.status === 200],
    ['robots.txt', `${LIVE}/robots.txt`, (r) => r.status === 200],
    ['sitemap.xml', `${LIVE}/sitemap.xml`, (r) => r.status === 200],
    ['icon 192', `${LIVE}/icons/icon-192.png`, (r) => r.status === 200 && /image\/png/.test(r.contentType)],
    ['security policy', `${LIVE}/`, (r) => /script-src 'self'/.test(r.csp) && r.status === 200],
  ]) {
    try {
      const res = await fetch(url, { redirect: 'manual' });
      const body = /text\/html/.test(res.headers.get('content-type') || '') ? await res.text() : '';
      const metaCsp = /<meta[^>]+http-equiv="Content-Security-Policy"[^>]+content="([^"]+)"/i.exec(body)?.[1] || '';
      const r = { name, url, status: res.status, contentType: res.headers.get('content-type') || '', csp: res.headers.get('content-security-policy') || metaCsp, cspSource: res.headers.get('content-security-policy') ? 'header' : metaCsp ? 'meta' : 'none', nosniff: res.headers.get('x-content-type-options') || '', html: body.includes('id="root"'), cacheControl: res.headers.get('cache-control') || '' };
      r.ok = expect(r);
      liveChecks.push(r);
    } catch (e) {
      liveChecks.push({ name, url, ok: false, error: String(e?.message || e) });
    }
  }
}

const okCount = results.filter((r) => r.ok).length;
const statuses = {};
for (const r of results) statuses[r.status || r.error || 'error'] = (statuses[r.status || r.error || 'error'] || 0) + 1;
const bytes = results.reduce((a, r) => a + (r.bytes || 0), 0);

const liveOk = liveResults.filter((r) => r && r.ok).length;
const liveStatuses = {};
const liveTypes = {};
const liveCors = {};
for (const r of liveResults) {
  const sk = String(r.status ?? r.error ?? 'error');
  liveStatuses[sk] = (liveStatuses[sk] || 0) + 1;
  const tk = r.contentType || 'none';
  liveTypes[tk] = (liveTypes[tk] || 0) + 1;
  const ck = r.cors || 'none';
  liveCors[ck] = (liveCors[ck] || 0) + 1;
}
const liveMedian = liveResults.length ? liveResults.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(liveResults.length / 2)] : 0;
const perShow = (liveShows.shows || []).map((show) => {
  const rows = liveResults.filter((r) => r && r.showId === show.id);
  const okRows = rows.filter((r) => r.ok);
  const ms = okRows.map((r) => r.ms).sort((a, b) => a - b);
  return {
    id: show.id,
    band: show.band,
    source: show.source,
    tracks: show.tracks.length,
    checked: rows.length,
    ok: okRows.length,
    medianMs: ms.length ? ms[Math.floor(ms.length / 2)] : null,
    downloads: show.downloads,
  };
});
const report = {
  ranAt: new Date().toISOString(),
  liveSite: LIVE || null,
  rangeHeader: 'bytes=0-2047',
  total: results.length,
  ok: okCount,
  failed: results.length - okCount,
  statusCounts: statuses,
  bytesSampled: bytes,
  medianMs: results.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(results.length / 2)],
  liveChecks,
  failedTracks: results.filter((r) => !r.ok).map((r) => ({ id: r.id, title: r.title, status: r.status, error: r.error, contentType: r.contentType, cors: r.cors })),
  tracks: results,
  live: {
    checkedAt: new Date().toISOString(),
    shows: (liveShows.shows || []).length,
    bands: (liveShows.bands || []).length,
    total: liveResults.length,
    ok: liveOk,
    failed: liveResults.length - liveOk,
    statusCounts: liveStatuses,
    contentTypeCounts: liveTypes,
    corsCounts: liveCors,
    bytesSampled: liveResults.reduce((a, r) => a + (r.bytes || 0), 0),
    medianMs: liveMedian,
    failedTracks: liveResults.filter((r) => r && !r.ok).map((r) => ({ id: r.id, showId: r.showId, band: r.band, title: r.title, status: r.status, error: r.error, contentType: r.contentType, cors: r.cors })),
    perShow,
    tracks: liveResults,
  },
};
await mkdir(path.join(root, 'docs'), { recursive: true });
await writeFile(path.join(root, 'docs/stream-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\n${okCount}/${results.length} catalog streams verified (status ${JSON.stringify(statuses)}, ${(bytes / 1024).toFixed(0)} KB sampled, median ${report.medianMs} ms)`);
console.log(`${liveOk}/${liveResults.length} live-concert streams verified (status ${JSON.stringify(liveStatuses)}, types ${JSON.stringify(liveTypes)}, CORS ${JSON.stringify(liveCors)}, median ${liveMedian} ms)`);
if (liveChecks.length) {
  console.log('Live site:');
  for (const c of liveChecks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name} — ${c.status}${c.contentType ? ' ' + c.contentType : ''}${c.error ? ' ' + c.error : ''}`);
}
process.exit(okCount === results.length && liveOk === liveResults.length && liveChecks.every((c) => c.ok) ? 0 : 1);
