#!/usr/bin/env node
/* Live checks against the published site (https://lumen-fq3u1u.freebuff.site).
   - Mobile emulation (390×844, 2x DPR) with 4x CPU slowdown and Slow 4G network:
     LCP, CLS, INP (Event Timing), first-load transfer size.
   - Unthrottled mobile run: real playback from archive.org from the live site,
     currentTime advances, Media Session metadata, service worker + manifest,
     CSP, deep-link reload, offline shell after a reload with the network off.
   - Writes docs/live-report.json and screenshots/live-*.png. */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const PNG_OPTS = { compressionLevel: 9, effort: 10, palette: true, quality: 92, colours: 256, dither: 0.6 };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const siteConfig = JSON.parse(await readFile(path.join(root, 'site.config.json'), 'utf8'));
const LIVE = (process.env.SITE_URL || siteConfig.url).replace(/\/+$/, '');
const SHOTS = path.join(root, 'screenshots');
await mkdir(SHOTS, { recursive: true });
await mkdir(path.join(root, 'docs'), { recursive: true });

const pwRoot = path.join(os.homedir(), '.local', 'pwlibs');
try {
  await access(path.join(pwRoot, 'ready'));
  const libDir = path.join(pwRoot, 'root', 'usr', 'lib', 'x86_64-linux-gnu');
  process.env.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH ? `${libDir}:${process.env.LD_LIBRARY_PATH}` : libDir;
  process.env.FONTCONFIG_FILE = path.join(pwRoot, 'fonts.conf');
} catch {
  /* system libraries are present */
}

const checks = [];
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mobile = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: 'en-US' };

const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const report = { ranAt: new Date().toISOString(), url: LIVE, throttled: {}, playback: {}, screenshots: [] };

/* ------------------------------------------------ 1. throttled field data */
console.log('Throttled mobile load (Slow 4G, 4x CPU slowdown) …');
{
  const ctx = await browser.newContext(mobile);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable');
  await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: Math.round((1.6 * 1024 * 1024) / 8), uploadThroughput: Math.round((750 * 1024) / 8), connectionType: 'cellular4g' });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await page.addInitScript(() => {
    window.__perf = { lcp: 0, lcpEl: '', cls: 0, lcpAt: 0, shifts: [], fcp: 0, events: [] };
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.startTime > window.__perf.lcp) {
            window.__perf.lcp = e.startTime;
            window.__perf.lcpEl = e.element ? `${e.element.tagName.toLowerCase()}${e.element.className ? '.' + String(e.element.className).split(' ')[0] : ''}` : e.url || 'unknown';
            window.__perf.lcpAt = e.startTime;
          }
        }
      }).observe({ type: 'largest-contentful-paint', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (!e.hadRecentInput) {
            window.__perf.cls += e.value;
            if (e.value > 0.001) window.__perf.shifts.push({ value: +e.value.toFixed(4), at: Math.round(e.startTime) });
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) window.__perf.events.push({ name: e.name, duration: Math.round(e.duration), at: Math.round(e.startTime), interactionId: e.interactionId || 0, target: e.target ? `${e.target.tagName.toLowerCase()}${e.target.className ? '.' + String(e.target.className).split(' ')[0] : ''}` : '' });
      }).observe({ type: 'event', buffered: true, durationThreshold: 16 });
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') window.__perf.fcp = e.startTime;
      }).observe({ type: 'paint', buffered: true });
    } catch {}
  });

  const t0 = Date.now();
  await page.goto(LIVE + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('.page-home', { timeout: 45000 });
  const homeReadyMs = await page.evaluate(() => Math.round(performance.now()));
  const dcl = Date.now() - t0;
  await page.waitForFunction(() => window.__perf && window.__perf.lcp > 0, null, { timeout: 30000 }).catch(() => {});
  await sleep(1200);

  // Snapshot the real first load (the home route only) before the INP interactions load Settings.
  const firstLoad = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const resBy = (re) => res.filter((r) => re.test(r.name));
    const sum = (arr) => arr.reduce((a, r) => a + (r.transferSize || 0), 0);
    const enc = (arr) => arr.reduce((a, r) => a + (r.encodedBodySize || 0), 0);
    const js = resBy(/\/assets\/.*\.js/);
    const css = resBy(/\/assets\/.*\.css/);
    const img = resBy(/\.(png|jpe?g|webp|svg|ico)(\?|$)/);
    const fonts = resBy(/\.(woff2?|ttf|otf)(\?|$)/);
    const third = res.filter((r) => { try { const h = new URL(r.name).host; return h !== location.host && !/(^|\.)archive\.org$/.test(h); } catch { return false; } });
    return {
      navBytes: nav ? nav.transferSize : 0,
      jsBytes: sum(js),
      cssBytes: sum(css),
      totalTransferBytes: (nav ? nav.transferSize : 0) + sum(res),
      encodedBodyBytes: (nav ? nav.encodedBodySize : 0) + enc(res),
      jsEncoded: enc(js),
      cssEncoded: enc(css),
      imageBytes: sum(img),
      fontBytes: sum(fonts),
      thirdPartyBytes: sum(third),
      thirdPartyHosts: [...new Set(third.map((r) => new URL(r.name).host))],
      requests: res.length + 1,
      resources: res.map((r) => ({ name: r.name.replace(/^https?:\/\/[^/]+/, ''), type: r.initiatorType, transfer: r.transferSize, encoded: r.encodedBodySize, duration: Math.round(r.duration) })),
    };
  });

  // Interactions to measure INP: open Settings via the gear, switch design themes, go back home.
  await page.locator('.topbar-gear').click();
  await page.waitForSelector('.page-settings .theme-picker', { timeout: 15000 });
  await sleep(500);
  await page.locator('.theme-picker [data-theme-id="tide"]').click();
  await sleep(500);
  await page.locator('.theme-picker [data-theme-id="solar"]').click();
  await sleep(500);
  await page.goBack();
  await page.waitForSelector('.page-home.lu-home', { timeout: 35000 });
  await sleep(700);

  const perf = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0];
    const res = performance.getEntriesByType('resource');
    const pick = (name) => performance.getEntriesByName(name)[0] || null;
    const lcpEntry = (window.__perf && window.__perf.lcp) || 0;
    const boot = pick('first-contentful-paint');
    const resBy = (re) => res.filter((r) => re.test(r.name));
    const sum = (arr) => arr.reduce((a, r) => a + (r.transferSize || 0), 0);
    const enc = (arr) => arr.reduce((a, r) => a + (r.encodedBodySize || 0), 0);
    const events = (window.__perf.events || []).filter((e) => e.interactionId);
    const inp = events.length ? Math.max(...events.map((e) => e.duration)) : 0;
    const js = resBy(/\/assets\/.*\.js/);
    const css = resBy(/\/assets\/.*\.css/);
    const img = resBy(/\.(png|jpe?g|webp|svg|ico)(\?|$)/);
    const fonts = resBy(/\.(woff2?|ttf|otf)(\?|$)/);
    const third = res.filter((r) => { try { const h = new URL(r.name).host; return h !== location.host && !/(^|\.)archive\.org$/.test(h); } catch { return false; } });
    return {
      lcp: Math.round((window.__perf.lcp || 0) * 10) / 10,
      lcpEl: window.__perf.lcpEl,
      fcp: Math.round((window.__perf.fcp || 0) * 10) / 10,
      cls: +(window.__perf.cls || 0).toFixed(4),
      shifts: window.__perf.shifts || [],
      inp: Math.round(inp),
      interactions: events.length,
      eventDurations: events.map((e) => Math.round(e.duration)),
      eventDetail: events.map((e) => ({ name: e.name, duration: Math.round(e.duration), at: e.at ?? 0, target: e.target || '', id: e.interactionId || 0 })),
      ttfb: nav ? Math.round(nav.responseStart) : 0,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
      load: nav ? Math.round(nav.loadEventEnd) : 0,
      navTransfer: nav ? nav.transferSize : 0,
      cpuThrottled: true,
      dcl: 0,
    };
  });
  perf.firstLoad = firstLoad;
  perf.dcl = dcl;
  perf.homeReadyMs = homeReadyMs;
  report.throttled = perf;
  await sharp(await page.screenshot({ animations: 'disabled' })).png(PNG_OPTS).toFile(path.join(SHOTS, 'live-throttled-home.png'));
  report.screenshots.push('live-throttled-home.png');

  check('Throttled mobile LCP is fast (< 2.5 s)', perf.lcp > 0 && perf.lcp < 2500, `${perf.lcp} ms on ${perf.lcpEl} (Slow 4G, 4x CPU)`);
  check('Throttled mobile CLS is good (< 0.1)', perf.cls < 0.1, `${perf.cls}`);
  check('Observed INP (event timing) is good (≤ 200 ms)', perf.interactions > 0 && perf.inp <= 200, `${perf.inp} ms over ${perf.interactions} interactions`);
  check('First load stays well under 200 KB before images (unthrottled bytes)', perf.firstLoad.jsEncoded + perf.firstLoad.cssEncoded < 200 * 1024, `JS ${(perf.firstLoad.jsEncoded / 1024).toFixed(1)} KB + CSS ${(perf.firstLoad.cssEncoded / 1024).toFixed(1)} KB compressed (encoded); transferred JS ${(perf.firstLoad.jsBytes / 1024).toFixed(1)} KB + CSS ${(perf.firstLoad.cssBytes / 1024).toFixed(1)} KB; whole first load ${(perf.firstLoad.totalTransferBytes / 1024).toFixed(1)} KB in ${perf.firstLoad.requests} requests`);
  check('No external fonts or third-party trackers load', perf.firstLoad.fontBytes === 0 && perf.firstLoad.thirdPartyBytes === 0, `fonts ${perf.firstLoad.fontBytes} B, third party ${perf.firstLoad.thirdPartyBytes} B`);

  /* Lazy live-concert shelf: shows.json must stay outside the JS bundle. */
  await page.waitForSelector('[data-testid="live-tonight"] [data-show-card]', { timeout: 30000 }).catch(() => {});
  const liveShelf = await page.evaluate(() => {
    const res = performance.getEntriesByType('resource').filter((r) => /\/shows\.json(\?|$)/.test(r.name));
    return {
      cards: document.querySelectorAll('[data-testid="live-tonight"] [data-show-card]').length,
      first: Boolean(document.querySelector('[data-testid="live-tonight"]')) && document.querySelector('.page-home > .section') === document.querySelector('[data-testid="live-tonight"]'),
      jsonRequests: res.length,
      jsonEncoded: res[0] ? res[0].encodedBodySize : 0,
      jsonTransfer: res[0] ? res[0].transferSize : 0,
      jsonStartMs: res[0] ? Math.round(res[0].startTime) : 0,
    };
  });
  report.liveShelf = liveShelf;
  check('"Live tonight" shelf is first on the live home and loads from its own lazy shows.json', liveShelf.first && liveShelf.cards >= 8 && liveShelf.jsonRequests === 1 && liveShelf.jsonEncoded > 10000, `${liveShelf.cards} shows · shows.json ${(liveShelf.jsonEncoded / 1024).toFixed(1)} KB encoded / ${(liveShelf.jsonTransfer / 1024).toFixed(1)} KB transfer, started at ${liveShelf.jsonStartMs} ms`);
  await ctx.close();
}

/* --------------------------------------------- 2. unthrottled live playback */
console.log('Live playback and PWA on the published site …');
{
  const ctx = await browser.newContext(mobile);
  const page = await ctx.newPage();
  const errors = [];
  let cspBlockedBeacon = false;
  let offlinePhase = false;
  const deepUrl = LIVE + '/album/OpenGoldbergVariations';
  let deepFallback404 = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error' || /ERR_ABORTED/.test(m.text())) return;
    // While the network is switched off on purpose, failed image requests are expected.
    if (offlinePhase && /net::ERR_|Failed to load resource/i.test(m.text())) return;
    // GitHub Pages has no rewrite: deep links return 404.html with a 404 status, and the app boots from it.
    if (/status of 404/.test(m.text()) && (m.location().url === deepUrl || m.location().url === LIVE + '/community')) {
      deepFallback404++;
      return;
    }
    // LRCLIB/MyMemory status errors are expected and shown as honest UI states.
    if (/lrclib\.net|api\.mymemory\.translated\.net/i.test(`${m.location().url || ''} ${m.text()}`) && /Failed to load resource|status of (404|429|5\d\d)/i.test(m.text())) return;
    // The Freebuff Sites edge injects a Cloudflare insights beacon; Lumen's CSP blocks third-party scripts.
    if (/static\.cloudflareinsights\.com/.test(m.text()) && /Content Security Policy/.test(m.text())) {
      cspBlockedBeacon = true;
      return;
    }
    errors.push(m.text().slice(0, 160));
  });
  const media = [];
  page.on('response', (r) => { if (/archive\.org\//.test(r.url()) && (r.url().includes('archive.org/download/') || r.status() === 206)) media.push({ url: r.url(), status: r.status(), range: r.headers()['content-range'] || '', type: r.headers()['content-type'] || '' }); });

  const t0 = Date.now();
  const deepRes = await page.goto(deepUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
  const deepStatus = deepRes ? deepRes.status() : 0;
  await page.waitForSelector('.page-album .track', { timeout: 30000 });
  const deepLinkMs = Date.now() - t0;
  check('Deep link opens the album page directly on the live site (SPA fallback)', (await page.locator('.collection-title').textContent()) === 'Open Goldberg Variations' && (await page.locator('.page-album .track').count()) === 31, `${deepLinkMs} ms to interactive track list (HTTP ${deepStatus}${deepStatus === 404 ? ' served by 404.html fallback' : ''})`);

  await page.getByRole('button', { name: 'Play album' }).click();
  await page.waitForFunction(() => window.__lumen.player.isPlaying() && window.__lumen.player.getPosition() > 1.5, null, { timeout: 40000 });
  await sleep(1600);
  const play = await page.evaluate(() => {
    const p = window.__lumen.player;
    const s = window.__lumen.store.getState();
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    return { pos: +p.getPosition().toFixed(2), dur: +p.getDuration().toFixed(2), cur: s.queue.ids[s.queue.order[s.queue.index]], playing: p.isPlaying(), mdTitle: md?.title || '', mdArtist: md?.artist || '', mdAlbum: md?.album || '', mdState: navigator.mediaSession?.playbackState || '', csp: document.querySelector('meta[http-equiv]')?.content || '' };
  });
  await page.waitForFunction((p) => window.__lumen.player.getPosition() > p + 1.5, play.pos, { timeout: 20000 }).catch(() => {});
  const pos2 = await page.evaluate(() => +window.__lumen.player.getPosition().toFixed(2));
  play.positionAfter = pos2;
  report.playback = { ...play, positionAfter: pos2, mediaResponses: media.slice(0, 6) };
  check('A real track streams on the live site and currentTime advances', pos2 > play.pos + 0.5, `${play.mdTitle || play.cur} @ ${play.pos}s → ${pos2}s of ${play.dur}s`);
  check('Live audio responses are HTTP 206 audio/mpeg from archive.org', media.some((m) => m.status === 206 && /audio\/mpeg/.test(m.type)), media[0] ? `${media[0].status} ${media[0].type} ${media[0].range}` : 'none seen');
  const thirdBytes = report.throttled.firstLoad?.thirdPartyBytes ?? -1;
  check('CSP is active and no third-party trackers run', (cspBlockedBeacon || thirdBytes === 0) && /script-src 'self'/.test(play.csp), cspBlockedBeacon ? 'static.cloudflareinsights.com beacon refused by CSP' : `no third-party requests (${thirdBytes} B); CSP meta present`);
  check('Lock-screen metadata is populated on the live site', play.mdTitle === 'Aria' && play.mdState === 'playing', `${play.mdTitle} — ${play.mdArtist} · ${play.mdAlbum} (${play.mdState})`);

  await page.locator('.player-main').click();
  await page.waitForSelector('.np-title');
  await page.waitForSelector('.np-lyrics .ly-panel', { timeout: 10000 });
  await page.waitForFunction(() => {
    const p = document.querySelector('.np-lyrics');
    const t = p?.querySelector('.ly-state-title')?.textContent || '';
    return Boolean(p && (p.querySelectorAll('.ly-line').length > 0 || (t && !/Looking for lyrics|Suche/i.test(t))));
  }, null, { timeout: 25000 }).catch(() => {});
  await sleep(800);
  const lyr = await page.evaluate(() => ({
    panel: Boolean(document.querySelector('.np-lyrics .ly-panel')),
    toggle: document.querySelector('.np-lyrics-toggle')?.textContent?.trim() || '',
    state: document.querySelector('.np-lyrics .ly-state-title')?.textContent?.trim() || '',
    lines: document.querySelectorAll('.np-lyrics .ly-line').length,
    csp: document.querySelector('meta[http-equiv]')?.content || '',
  }));
  report.lyrics = { panel: lyr.panel, toggle: lyr.toggle, state: lyr.state, lines: lyr.lines };
  check('LyricsPanel is live inside Now Playing with the shell "Lyrics" label', lyr.panel && lyr.toggle === 'Lyrics', `panel=${lyr.panel} · toggle="${lyr.toggle}" · state="${lyr.state || 'lines'}"`);
  check('Live CSP allows LRCLIB, MyMemory, Supabase realtime and archive.org', /connect-src[^";]*lrclib\.net/.test(lyr.csp) && /connect-src[^";]*api\.mymemory\.translated\.net/.test(lyr.csp) && /connect-src[^";]*wss:\/\/\*\.supabase\.co/.test(lyr.csp) && /connect-src[^";]*archive\.org/.test(lyr.csp), 'connect-src has archive.org + lrclib.net + api.mymemory.translated.net + wss://*.supabase.co');
  await sharp(await page.screenshot({ animations: 'disabled' })).png(PNG_OPTS).toFile(path.join(SHOTS, 'live-now-playing.png'));
  report.screenshots.push('live-now-playing.png');
  await page.keyboard.press('Escape');
  await sleep(800);

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await navigator.serviceWorker.ready;
    const cacheNames = await caches.keys();
    let precached = 0;
    try {
      const shell = cacheNames.find((n) => n.startsWith('lumen-shell-'));
      precached = shell ? (await (await caches.open(shell)).keys()).length : 0;
    } catch {}
    return { supported: true, scope: reg.scope, controller: Boolean(navigator.serviceWorker.controller), active: Boolean(reg.active), cacheNames, precached };
  });
  check('Service worker is active on the live site and precaches the shell', sw.supported && sw.active && sw.precached >= 6, `${sw.precached} precached files · controller=${sw.controller} · caches=${(sw.cacheNames || []).join(', ')}`);

  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    const res = await fetch(link.href);
    const m = await res.json();
    return { status: res.status, name: m.name, display: m.display, icons: m.icons.length, standalone: matchMedia('(display-mode: standalone)').matches };
  });
  check('Web app manifest is served and linked for Add to Home Screen', manifest.status === 200 && manifest.display === 'standalone' && manifest.icons >= 3, `${manifest.name} · ${manifest.icons} icons · display=${manifest.display}`);

  // Offline shell on the live site: reload without network after the SW is in control.
  await page.evaluate(async () => { if (!navigator.serviceWorker.controller) await new Promise((r) => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 5000); }); });
  offlinePhase = true;
  await ctx.setOffline(true);
  let offlineOk = false;
  let offlineNote = 'offline reload failed';
  try {
    await page.reload({ waitUntil: 'domcontentloaded', timeout: 20000 });
    await page.waitForSelector('.page-album .track', { timeout: 15000 });
    offlineOk = (await page.locator('.collection-title').textContent()) === 'Open Goldberg Variations';
    if (!offlineOk) offlineNote = 'offline reload failed: album title mismatch';
  } catch (e) {
    const state = await page.evaluate(() => ({ url: location.href, title: document.title, body: (document.body && document.body.innerText.slice(0, 80)) || '', cls: (document.querySelector('.page') && document.querySelector('.page').className) || '' })).catch(() => ({}));
    offlineNote = `offline reload failed: ${String(e.message || e).split('\n')[0]} · ${JSON.stringify(state)}`;
  }
  await ctx.setOffline(false);
  offlinePhase = false;
  await sleep(400);
  check('Live site reloads offline from the service worker shell cache', offlineOk, offlineOk ? 'album page rendered with the network off' : offlineNote);

  // Lazy account/social runtime on the live site (guest mode, sync off, mapped tokens).
  await page.goto(LIVE + '/community', { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('.page-community .lm-area .lm-view', { timeout: 20000 });
  await sleep(900);
  const comm = await page.evaluate(() => {
    const area = document.querySelector('.lm-area');
    const cs = getComputedStyle(area);
    const root = getComputedStyle(document.documentElement);
    return {
      guest: /Guest mode is on/.test(area?.textContent || ''),
      syncNote: /Sync is off on this build/.test(document.querySelector('[data-sync-off]')?.textContent || ''),
      tokens: cs.getPropertyValue('--lm-accent').trim().toLowerCase() === root.getPropertyValue('--lu-accent').trim().toLowerCase() && cs.getPropertyValue('--lm-text').trim().toLowerCase() === root.getPropertyValue('--lu-text').trim().toLowerCase(),
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  report.community = comm;
  check('Live /community renders the account UI in guest mode with the sync-off note', comm.guest && comm.syncNote && comm.tokens && !comm.overflow, `guest=${comm.guest} · syncNote=${comm.syncNote} · tokens=${comm.tokens} · overflow=${comm.overflow}`);
  await sharp(await page.screenshot({ animations: 'disabled' })).png(PNG_OPTS).toFile(path.join(SHOTS, 'live-community.png'));
  report.screenshots.push('live-community.png');
  check('No console errors on the live run', errors.length === 0, errors.slice(0, 2).join(' | ') || `clean${deepFallback404 ? ' (deep-link document 404 was the SPA fallback)' : ''}`);
  await ctx.close();
}

/* ----------------------------------------------- 3. live concerts on the site */
console.log('Live concerts on the published site (shelf, artist, concert, stream, search, offline) …');
{
  const ctx = await browser.newContext(mobile);
  const page = await ctx.newPage();
  const errors = [];
  const liveMedia = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() !== 'error' || /ERR_ABORTED/.test(m.text())) return;
    /* GitHub Pages answers deep-link documents with 404.html (SPA fallback); real asset 404s are recorded by the response listener below. */
    if (/status of 404/.test(m.text())) return;
    errors.push(m.text().slice(0, 160));
  });
  page.on('response', (r) => {
    if (r.status() === 404 && r.request().resourceType() !== 'document') errors.push(`404 ${r.url().slice(0, 120)}`);
    if (/archive\.org\//.test(r.url()) && (r.url().includes('archive.org/download/') || r.status() === 206)) liveMedia.push({ url: r.url(), status: r.status(), type: r.headers()['content-type'] || '', range: r.headers()['content-range'] || '' });
  });

  await page.goto(LIVE + '/', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="live-tonight"] [data-show-card]', { timeout: 30000 });
  await page.goto(LIVE + '/artists', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-artist-card]', { timeout: 30000 });
  const artistsInfo = await page.evaluate(() => ({ cards: document.querySelectorAll('[data-artist-card]').length, names: [...document.querySelectorAll('.artist-card-name')].map((n) => n.textContent || '') }));
  check('Live /artists lists the famous bands with free shows', artistsInfo.cards >= 12 && artistsInfo.names.includes('Grateful Dead'), `${artistsInfo.cards} artists`);

  await page.goto(LIVE + '/artist/grateful-dead', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="artist-shows"] [data-show-card]', { timeout: 30000 });
  const artistInfo = await page.evaluate(() => {
    const href = document.querySelector('[data-testid="artist-shows"] [data-show-card] a')?.getAttribute('href') || '';
    return { name: document.querySelector('.page-artist .collection-title')?.textContent?.trim() || '', shows: document.querySelectorAll('[data-testid="artist-shows"] [data-show-card]').length, href };
  });
  const showPath = new URL(artistInfo.href, LIVE).pathname + new URL(artistInfo.href, LIVE).search;
  check('Live artist page holds the band\'s shows', artistInfo.name === 'Grateful Dead' && artistInfo.shows >= 2 && showPath.includes('/show/'), `${artistInfo.name}: ${artistInfo.shows} shows, first ${showPath}`);

  await page.goto(LIVE + showPath, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="show-setlist"] .track', { timeout: 30000 });
  const showInfo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="show-setlist"] .track')];
    const text = document.querySelector('.page-show')?.textContent || '';
    return {
      title: document.querySelector('.page-show .collection-title')?.textContent?.trim() || '',
      band: document.querySelector('.page-show .collection-artist')?.textContent?.trim() || '',
      rows: rows.length,
      firstDur: rows[0]?.querySelector('.track-time')?.textContent || '',
      licence: document.querySelector('[data-testid="show-licence"]')?.textContent?.trim() || '',
      cc: /Creative Commons|CC BY|CC0/i.test(text.replace(/not Creative Commons/gi, '')),
      lma: [...document.querySelectorAll('.page-show .lic')].filter((e) => (e.textContent || '').trim() === 'LMA').length,
      sourceLink: document.querySelector('[data-show-source-link]')?.getAttribute('href') || '',
      policyLink: document.querySelector('[data-show-policy-link]')?.getAttribute('href') || '',
    };
  });
  check('Live concert page shows the full setlist, real durations and the LMA permission licence with item + policy links (no CC claim)', showInfo.rows >= 8 && /^\d+:\d\d$/.test(showInfo.firstDur) && /Live Music Archive recording, shared with the band's permission/.test(showInfo.licence) && !showInfo.cc && showInfo.lma === showInfo.rows && /^https:\/\/archive\.org\/details\//.test(showInfo.sourceLink) && /^https:\/\/archive\.org\/details\//.test(showInfo.policyLink), `${showInfo.band} · ${showInfo.title} · ${showInfo.rows} tracks · ${showInfo.licence}`);

  const mediaBefore = liveMedia.length;
  await page.locator('[data-show-action="play"]').click();
  await page.waitForFunction(() => window.__lumen.player.isPlaying() && window.__lumen.player.getPosition() > 1.5, null, { timeout: 45000 });
  await sleep(1200);
  const play = await page.evaluate(() => {
    const p = window.__lumen.player;
    const s = window.__lumen.store.getState();
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    const cur = s.queue.ids[s.queue.order[s.queue.index]];
    return { pos: +p.getPosition().toFixed(2), dur: +p.getDuration().toFixed(2), len: s.queue.ids.length, allLive: s.queue.ids.every((id) => id.startsWith('live:')), cur, mdTitle: md?.title || '', mdArtist: md?.artist || '', mdAlbum: md?.album || '' };
  });
  const live206 = liveMedia.slice(mediaBefore).filter((m) => m.status === 206 && /audio\/mpeg/.test(m.type));
  if (!live206.length) console.log('  live media seen:', liveMedia.slice(mediaBefore).map((m) => `${m.status} ${m.type} ${m.url.slice(0, 80)}`).join(' | ') || 'none');
  report.liveConcert = { showPath, ...showInfo, play, media: live206.slice(0, 4) };
  check('Live concert streams from archive.org (HTTP 206 audio/mpeg) and the whole show is queued', play.pos > 1.5 && play.allLive && play.len === showInfo.rows && live206.length > 0, `${play.cur.split(':').pop()} @ ${play.pos}s of ${play.dur}s · queue ${play.len} live tracks · ${live206[0]?.status} ${live206[0]?.type} ${live206[0]?.range}`);
  check('Live concert sets lock-screen metadata with band, show name and track', play.mdArtist === 'Grateful Dead' && play.mdTitle.length > 0 && play.mdAlbum.length > 0, `${play.mdTitle} — ${play.mdArtist} · ${play.mdAlbum}`);

  await page.goto(LIVE + '/search?q=Grateful%20Dead', { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForSelector('[data-testid="live-search-panel"] [data-live-search-show]', { timeout: 30000 });
  const search = await page.evaluate(() => ({ shows: document.querySelectorAll('[data-testid="live-search-panel"] [data-live-search-show]').length, band: document.querySelector('[data-testid="live-search-panel"] [data-live-search-band="grateful-dead"]')?.textContent || '' }));
  check('Live search for "Grateful Dead" finds real concerts on the live site', search.shows >= 2 && /Grateful Dead/.test(search.band), `${search.shows} live shows`);

  const sw = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => { navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }); setTimeout(r, 5000); });
    const names = await caches.keys();
    const shell = names.find((n) => n.startsWith('lumen-shell-'));
    const keys = shell ? (await (await caches.open(shell)).keys()).map((r) => new URL(r.url).pathname) : [];
    return { supported: true, shell, precached: keys.length, hasShows: keys.some((p) => p.endsWith('/shows.json')), controlled: Boolean(navigator.serviceWorker.controller) };
  });
  check('Service worker precaches /shows.json with the app shell', sw.supported && sw.controlled && sw.hasShows && sw.precached >= 40, `${sw.precached} files in ${sw.shell}: shows.json=${sw.hasShows}`);

  let offlineOk = false;
  let offlineNote = 'offline concert page did not render';
  try {
    await ctx.setOffline(true);
    await page.goto(LIVE + showPath, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForSelector('[data-testid="show-setlist"] .track', { timeout: 20000 });
    offlineOk = (await page.locator('[data-testid="show-setlist"] .track').count()) === showInfo.rows;
    if (!offlineOk) offlineNote = `offline setlist rows ${await page.locator('[data-testid="show-setlist"] .track').count()} of ${showInfo.rows}`;
  } catch (e) {
    offlineNote = String(e.message || e).split('\n')[0];
  }
  await ctx.setOffline(false);
  check('Concert page reloads offline from the SW shell + cached shows.json', offlineOk, offlineOk ? `setlist (${showInfo.rows} tracks) rendered with the network off` : offlineNote);
  check('No console errors on the live concerts run', errors.length === 0, errors.slice(0, 2).join(' | ') || 'clean');
  await ctx.close();
}

await browser.close();
const failed = checks.filter((c) => !c.ok);
report.checks = checks;
report.passed = checks.length - failed.length;
report.failed = failed.length;
await writeFile(path.join(root, 'docs/live-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\n${failed.length ? 'FAIL' : 'PASS'}: ${report.passed}/${checks.length} live checks`);
for (const f of failed) console.log(`  ✗ ${f.name} — ${f.detail}`);
console.log(`LCP ${report.throttled.lcp} ms (${report.throttled.lcpEl}) · home ready ${report.throttled.homeReadyMs} ms · FCP ${report.throttled.fcp} ms · CLS ${report.throttled.cls} · INP ${report.throttled.inp} ms · TTFB ${report.throttled.ttfb} ms · first load ${(report.throttled.firstLoad.totalTransferBytes / 1024).toFixed(1)} KB (${report.throttled.firstLoad.requests} requests)`);
process.exit(failed.length ? 1 : 0);
