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
};
await mkdir(path.join(root, 'docs'), { recursive: true });
await writeFile(path.join(root, 'docs/stream-verification.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\n${okCount}/${results.length} streams verified (status ${JSON.stringify(statuses)}, ${(bytes / 1024).toFixed(0)} KB sampled, median ${report.medianMs} ms)`);
if (liveChecks.length) {
  console.log('Live site:');
  for (const c of liveChecks) console.log(`  ${c.ok ? 'ok  ' : 'FAIL'} ${c.name} — ${c.status}${c.contentType ? ' ' + c.contentType : ''}${c.error ? ' ' + c.error : ''}`);
}
process.exit(okCount === results.length && liveChecks.every((c) => c.ok) ? 0 : 1);
