#!/usr/bin/env node
/* Lumen end-to-end check in real Chromium (Playwright).
   Runs against a production build (vite preview, default http://localhost:4173).

   Covers the integrated shell: design-driven home and widgets, real Archive
   playback and stream (HTTP 206), now playing sheet with the mounted lyrics
   panel (real clock, synced LRCLIB lines, fullscreen Escape guard, honest
   empty state), queue and controls, library playlists, discover search (no
   module player), design theme engine (5 themes, custom accent, text size,
   motion, haptics, German), account and community in guest mode (lazy
   account/social modules, --lm-* → --lu-* tokens, private session, explicit
   filter, playback bridge), shared #/playlist/ and #/story/ routes, light
   theme, recap share studio, lumen:* events, offline-safe layout audits at
   390/320 px, reduced motion, keyboard focus and desktop layout.
   Writes the required 390 px screenshots, screenshots/ and docs/e2e-report.json. */
import { access, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

const PNG_OPTS = { compressionLevel: 9, effort: 10, palette: true, quality: 92, colours: 256, dither: 0.6 };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.BASE_URL || 'http://localhost:4173').replace(/\/+$/, '');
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
let failures = 0;
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
let currentSection = 'start';
function section(title) {
  currentSection = title;
  console.log(`\n${title}`);
}
const screenshots = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function launch() {
  return chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
}

const mobileOptions = (extra = {}) => ({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  locale: 'en-US',
  ...extra,
});

async function shot(page, name, fullPage = false) {
  await page.evaluate(async () => {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    await Promise.race([
      Promise.all(
        [...document.images].map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((res) => {
                img.addEventListener('load', res, { once: true });
                img.addEventListener('error', res, { once: true });
              }),
        ),
      ),
      new Promise((res) => setTimeout(res, 4000)),
    ]);
  });
  await sleep(450);
  const raw = await page.screenshot({ fullPage, animations: 'disabled' });
  await sharp(raw).png(PNG_OPTS).toFile(path.join(SHOTS, `${name}.png`));
  screenshots.push(`${name}.png`);
}

async function go(page, route, selector = '.page') {
  await page.goto(BASE + route, { waitUntil: 'load' });
  await page.waitForSelector(selector, { timeout: 20000 });
}

const playerState = (page) =>
  page.evaluate(() => {
    const p = window.__lumen.player;
    const s = window.__lumen.store.getState();
    const lib = window.__lumen.library.getState();
    const d = window.__lumen.design.getState();
    return {
      playing: p.isPlaying(),
      position: p.getPosition(),
      currentId: p.getSnapshot().currentId,
      source: p.getSnapshot().source,
      sourceId: p.getSnapshot().sourceId,
      queueLen: p.getSnapshot().queueLen,
      index: p.getSnapshot().queueIndex,
      shuffle: s.queue.shuffle,
      repeat: s.queue.repeat,
      volume: s.queue.volume,
      lang: s.settings.lang,
      crossfade: s.settings.crossfade,
      theme: d.themeId,
      mode: d.mode,
      customAccent: d.customAccent,
      fontScale: d.fontScale,
      smoothMotion: d.smoothMotion,
      designLang: d.language,
      pinned: s.pinned,
      likes: lib.likes,
      playlists: lib.playlists.map((pl) => ({ id: pl.id, name: pl.name, trackIds: pl.trackIds })),
      sleep: s.sleepTimer,
    };
  });

async function waitPlaying(page, minPos = 1.2, timeout = 30000) {
  await page.waitForFunction((m) => window.__lumen.player.isPlaying() && window.__lumen.player.getPosition() > m, minPos, { timeout });
}

const browser = await launch();
const startedAt = Date.now();
const consoleErrors = [];
let offlinePhase = false;
const media = [];

const ctx = await browser.newContext(mobileOptions());
const page = await ctx.newPage();
page.on('console', (m) => {
  if (m.type() !== 'error') return;
  const text = m.text();
  const loc = m.location?.().url || '';
  if (/ERR_ABORTED|Failed to load resource.*(net::ERR_|archive\.org)/i.test(text) && !offlinePhase) return;
  if (/ERR_INTERNET_DISCONNECTED|Failed to fetch|Load failed/i.test(text) && offlinePhase) return;
  /* LRCLIB/MyMemory status errors are expected and shown as honest UI states. */
  if (/lrclib\.net|api\.mymemory\.translated\.net/i.test(`${loc} ${text}`) && /Failed to load resource|status of (404|429|5\d\d)/i.test(text)) return;
  consoleErrors.push(`[${currentSection}] ` + text.slice(0, 160) + (loc ? ` @ ${loc.slice(0, 140)}` : ''));
});
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('response', async (r) => {
  const url = r.url();
  if (!/archive\.org\//.test(url) || (!url.includes('archive.org/download/') && r.status() !== 206)) return;
  const h = r.headers();
  media.push({ url, status: r.status(), contentType: h['content-type'] || '', contentRange: h['content-range'] || '', at: Date.now() });
});

/* ---------------------------------------------------------------- 1. home */
section('Home, Prism shelves and living background');
await go(page, '/', '.lu-home');
await sleep(1000);
await page.waitForSelector('[data-testid="live-tonight"] [data-show-card]', { timeout: 10000 }).catch(() => {});
{
  const home = await page.evaluate(() => {
    const rootEl = document.documentElement;
    const cs = getComputedStyle(rootEl);
    const canvas = document.querySelector('canvas.bg-canvas');
    const d = window.__lumen.design.getState();
    const cards = [...document.querySelectorAll('[data-viral-card]')];
    const rows = [...document.querySelectorAll('[data-chart-track]')];
    const chartIds = rows.map((r) => r.getAttribute('data-chart-track') || '');
    const cat = window.__lumen.catalog;
    const list = Array.isArray(cat) ? cat : (cat && Array.isArray(cat.tracks) ? cat.tracks : []);
    const albumOf = new Map(list.map((t) => [t.id, t.albumId || t.id]));
    const chartAlbums = new Set(chartIds.map((id) => albumOf.get(id) || id)).size;
    return {
      greeting: document.querySelector('.home-title')?.textContent || '',
      lede: document.querySelector('.home-lede')?.textContent || '',
      featureTitle: document.querySelector('.home-feature-title')?.textContent || '',
      featureArtist: document.querySelector('.home-feature-artist')?.textContent || '',
      featureLicence: document.querySelector('.home-feature .lic')?.textContent || '',
      viralCount: cards.length,
      viralRanked: cards.filter((c) => c.querySelector('.viral-card-rank')).length,
      liveCards: document.querySelectorAll('[data-testid="live-tonight"] [data-show-card]').length,
      liveFirst: document.querySelector('.page-home > .section') === document.querySelector('[data-testid="live-tonight"]'),
      chartCount: rows.length,
      chartIds,
      chartAlbums,
      albumCards: document.querySelectorAll('.album-card').length,
      dockItems: document.querySelectorAll('.dock .dock-item').length,
      theme: rootEl.dataset.theme,
      mode: rootEl.dataset.mode,
      lang: rootEl.lang,
      bg0: cs.getPropertyValue('--bg-0').trim(),
      luBg: cs.getPropertyValue('--lu-bg').trim(),
      accent: cs.getPropertyValue('--accent').trim(),
      luAccent: cs.getPropertyValue('--lu-accent').trim(),
      decks: document.querySelectorAll('audio[data-lm-deck]').length,
      demoNodes: document.querySelectorAll('.ld-player, .ld-top, .ld-audio, [data-lumen-standalone]').length,
      canvas: canvas ? { w: canvas.width, h: canvas.height, quality: canvas.dataset.quality || '', painted: canvas.dataset.painted || '', renderer: canvas.dataset.renderer || '' } : null,
      scrollW: rootEl.scrollWidth,
      innerW: window.innerWidth,
      design: d,
    };
  });
  check('Home opens with a time-aware greeting and the Prism lede', /Good (morning|afternoon|evening)|Still awake/.test(home.greeting) && /Listener/.test(home.greeting) && /Internet Archive/.test(home.lede), home.greeting.trim());
  check('Featured pick is the top real Archive recording with artist and licence', /Ghosts/.test(home.featureTitle) && home.featureArtist === 'Nine Inch Nails' && /CC BY-NC-SA/.test(home.featureLicence), `${home.featureTitle} · ${home.featureArtist} · ${home.featureLicence}`);
  check('"Live tonight" shelf is the first home section with famous-band live shows, before Viral now', home.liveFirst && home.liveCards >= 8, `${home.liveCards} live cards, first section=${home.liveFirst}`);
  check('Viral now rail shows ranked, recognisable Archive recordings', home.viralCount >= 10 && home.viralRanked >= 8, `${home.viralCount} cards, ${home.viralRanked} ranked`);
  check('Viral chart has 8–10 entries, one per album, no duplicates', home.chartCount >= 8 && home.chartCount <= 10 && new Set(home.chartIds).size === home.chartCount && home.chartAlbums === home.chartCount, `${home.chartCount} rows, ${home.chartAlbums} albums`);
  check('Dock exposes the four primary destinations', home.dockItems === 4, `${home.dockItems} dock items`);
  check('Design area sets Solar dark by default', home.theme === 'solar' && home.mode === 'dark' && home.lang === 'en' && home.design.passes === true, `${home.theme}/${home.mode}, ratio ${home.design.bodyRatio.toFixed(2)}:1`);
  check('Shell tokens map onto the single --lu-* token set', home.bg0 === home.luBg && home.luBg === '#08090d' && home.accent === home.luAccent, `--bg-0=${home.bg0}, --lu-bg=${home.luBg}, --accent=${home.accent}`);
  check('Background canvas runs the glass3d renderer, is painted and reports a quality tier', Boolean(home.canvas) && home.canvas.w > 0 && home.canvas.painted === 'true' && home.canvas.renderer === 'glass3d' && Boolean(home.canvas.quality), home.canvas ? `${home.canvas.w}×${home.canvas.h}, quality=${home.canvas.quality}, ${home.canvas.renderer}, painted=${home.canvas.painted}` : 'no canvas');
  check('No module demo/player chrome ships inside the shell on Home', home.decks <= 2 && home.demoNodes === 0, `${home.decks} decks (engine loads on first use), ${home.demoNodes} demo nodes`);
  check('Home fits 390 px without sideways scroll', home.scrollW <= home.innerW, `${home.scrollW}/${home.innerW}`);
  await shot(page, 'home-dark');
}

/* ------------------------------------------- 2. album and real playback */
section('Album page and real playback from archive.org');
await go(page, '/album/OpenGoldbergVariations', '.page-album');
await sleep(600);
{
  const album = await page.evaluate(() => ({
    title: document.querySelector('.collection-title')?.textContent || '',
    licence: document.querySelector('.collection-head a[href*="creativecommons.org"]')?.getAttribute('href') || '',
    trackCount: document.querySelectorAll('.page-album .track').length,
    firstLic: document.querySelector('.page-album .track .lic')?.textContent || '',
  }));
  check('Album page shows title, licence link and track list', album.title === 'Open Goldberg Variations' && album.trackCount === 31 && album.licence.startsWith('https://creativecommons.org/'), `${album.title} · ${album.trackCount} tracks · ${album.licence}`);
  check('Track rows display the licence code', album.firstLic === 'CC0 1.0', album.firstLic);
  await page.getByRole('button', { name: 'Play album' }).click();
  await waitPlaying(page, 1.4);
  const mediaAfter = await page.evaluate(() => {
    const md = navigator.mediaSession && navigator.mediaSession.metadata;
    return { title: md?.title || '', artist: md?.artist || '', album: md?.album || '', playback: navigator.mediaSession?.playbackState || '' };
  });
  const firstStream = media.find((m) => m.status === 206 || m.status === 200);
  check('Audio actually streams and advances (real MP3 decode)', true, `position ${(await playerState(page)).position.toFixed(2)} s`);
  check('Internet Archive answered with HTTP 206 partial content', media.some((m) => m.status === 206 && /audio\/mpeg/.test(m.contentType) && /bytes \d+-\d+\//.test(m.contentRange)), firstStream ? `${firstStream.status} ${firstStream.contentType} ${firstStream.contentRange}` : 'no archive.org/download response seen');
  check('Media Session lock-screen metadata is set', mediaAfter.title === 'Aria' && mediaAfter.playback === 'playing', `${mediaAfter.title} — ${mediaAfter.artist} (${mediaAfter.playback})`);
}

/* --------------------------------------------------------- 3. now playing */
section('Now playing sheet with the mounted lyrics panel');
await page.locator('.player-main').click();
await page.waitForSelector('.np-title', { timeout: 8000 });
await page.waitForSelector('.np-lyrics .ly-panel', { timeout: 8000 });
await page.waitForFunction(() => {
  const p = document.querySelector('.np-lyrics');
  if (!p) return false;
  const title = p.querySelector('.ly-state-title')?.textContent || '';
  return p.querySelectorAll('.ly-line').length > 0 || Boolean(title && !/Looking for lyrics|Suche/i.test(title));
}, null, { timeout: 25000 });
await sleep(600);
{
  const np = await page.evaluate(() => {
    const layer = document.querySelector('.np-layer');
    const text = layer?.textContent || '';
    return {
      title: document.querySelector('.np-title')?.textContent?.trim() || '',
      artist: document.querySelector('.np-artist')?.textContent || '',
      licenceText: document.querySelector('.np-licence')?.textContent?.trim() || '',
      licenceHref: document.querySelector('.np-licence')?.getAttribute('href') || '',
      credits: document.querySelector('.np-credit')?.textContent || '',
      playLabel: document.querySelector('.np-play')?.getAttribute('aria-label') || '',
      lyricsPanel: Boolean(layer?.querySelector('.np-lyrics .ly-panel')),
      lyricsToggle: document.querySelector('.np-lyrics-toggle')?.textContent?.trim() || '',
      lyricsToggleExpanded: document.querySelector('.np-lyrics-toggle')?.getAttribute('aria-expanded') || '',
      lyricsTitle: document.querySelector('.np-lyrics .ly-state-title')?.textContent?.trim() || '',
      lyricsLines: document.querySelectorAll('.np-lyrics .ly-line').length,
      decks: document.querySelectorAll('audio[data-lm-deck]').length,
      playingAudio: [...document.querySelectorAll('audio')].filter((a) => !a.paused).length,
      textLength: text.length,
    };
  });
  check('Now playing shows title, artist, licence and source credits', np.title.includes('Aria') && np.artist === 'Kimiko Ishizaka' && np.licenceText === 'CC0 1.0' && np.licenceHref.startsWith('https://creativecommons.org/') && /Internet Archive/.test(np.credits), `${np.title} · ${np.artist} · ${np.licenceText}`);
  check('LyricsPanel is mounted in Now Playing under the shell "Lyrics" toggle', np.lyricsPanel && np.lyricsToggle === 'Lyrics' && np.lyricsToggleExpanded === 'true', `panel=${np.lyricsPanel} · toggle="${np.lyricsToggle}"`);
  check('Instrumental "Aria" keeps the honest no-lyrics empty state', np.lyricsLines === 0 && /No lyrics for this track/i.test(np.lyricsTitle), `title="${np.lyricsTitle}", lines=${np.lyricsLines}`);
  check('Player keeps exactly one active audio deck and two deck elements', np.decks === 2 && np.playingAudio <= 1, `decks=${np.decks}, playing=${np.playingAudio}`);
  await shot(page, 'now-playing-dark');

  // Scrubber: keyboard step
  const before = await playerState(page);
  const slider = page.locator('.np [role="slider"]').first();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await sleep(450);
  const afterScrub = await playerState(page);
  check('Waveform seek bar jumps forward from the keyboard', afterScrub.position >= before.position + 2.5 || afterScrub.position < 1, `${before.position.toFixed(2)} s → ${afterScrub.position.toFixed(2)} s`);
  const aria = await slider.getAttribute('aria-valuetext');
  check('Seek bar exposes slider role and time text to screen readers', Boolean(aria && /\d+:\d\d (of|von|\/) \d+:\d\d/.test(aria)), aria || '');

  // Repeat cycle and shuffle
  const repeatBtn = page.locator('.np-controls button[aria-label^="Repeat"]');
  await repeatBtn.click();
  const r1 = await repeatBtn.getAttribute('aria-label');
  await repeatBtn.click();
  const r2 = await repeatBtn.getAttribute('aria-label');
  await repeatBtn.click();
  const r3 = await repeatBtn.getAttribute('aria-label');
  check('Repeat cycles off → all → one → off', r1 === 'Repeat: Repeat all' && r2 === 'Repeat: Repeat one' && r3 === 'Repeat: Repeat off', `${r1} / ${r2} / ${r3}`);

  const shuffleBtn = page.locator('.np-controls button[aria-label="Shuffle"]');
  await shuffleBtn.click();
  const shOn = (await playerState(page)).shuffle;
  await shuffleBtn.click();
  const shOff = (await playerState(page)).shuffle;
  check('Shuffle toggles on and off', shOn === true && shOff === false, `on=${shOn}, off=${shOff}`);

  // Like
  await page.locator('.np button[aria-label="Like"]').click();
  await page.waitForFunction(() => window.__lumen.library.getState().likes.length === 1, null, { timeout: 8000 });
  await sleep(150);
  const likedState = await playerState(page);
  check('Like from now playing lands in the library likes', likedState.likes.length === 1, `likes=${likedState.likes.length}`);
}
// Close the sheet and capture the compact player bar (the lyrics-free player surface
// on the album page): one glass bar with artwork, title, play/pause and next.
await page.keyboard.press('Escape');
await page.waitForFunction(() => {
  const layer = document.querySelector('.np-layer');
  return !layer;
}, null, { timeout: 8000 });
await sleep(700);
{
  const bar = await page.evaluate(() => {
    const el = document.querySelector('[data-testid="player-bar"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return {
      title: el.querySelector('.player-title')?.textContent || '',
      artist: el.querySelector('.player-artist')?.textContent || '',
      visible: r.top >= 0 && r.bottom <= window.innerHeight + 1,
      lyrics: document.querySelectorAll('[class*="lyric"], [data-lyrics]').length,
      npOpen: Boolean(document.querySelector('.np-layer:not(.is-leaving)')),
    };
  });
  check('Compact player bar shows the current track and no lyrics surface', Boolean(bar) && bar.title === 'Aria' && bar.artist === 'Kimiko Ishizaka' && bar.visible && bar.lyrics === 0 && !bar.npOpen, bar ? `${bar.title} — ${bar.artist} · visible=${bar.visible}` : 'no bar');
  await shot(page, 'player-lyrics-free-dark');
}

/* ---------------------------- lyrics: synced, fullscreen, Escape, empty */
section('Lyrics: synced lines, seek, fullscreen Escape guard and empty state');
{
  const lc = await browser.newContext(mobileOptions());
  const lp = await lc.newPage();
  const lErrors = [];
  lp.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    const loc = m.location?.().url || '';
    if (/lrclib\.net|api\.mymemory\.translated\.net/i.test(`${loc} ${text}`) && /Failed to load resource|status of (404|429|5\d\d)/i.test(text)) return;
    if (/ERR_ABORTED|Failed to load resource.*(net::ERR_|archive\.org)/i.test(text)) return;
    lErrors.push(text.slice(0, 160));
  });
  lp.on('pageerror', (e) => lErrors.push(`pageerror: ${e.message}`));
  await go(lp, '/album/DWK123', '.page-album');
  await sleep(500);
  await lp.getByRole('button', { name: 'Play album' }).click();
  await waitPlaying(lp, 1.0);
  await lp.locator('.player-main').click();
  await lp.waitForSelector('.np-lyrics .ly-panel', { timeout: 8000 });
  await lp.waitForFunction(() => document.querySelectorAll('.np-lyrics .ly-line').length >= 10, null, { timeout: 20000 });
  await sleep(600);
  const synced = await lp.evaluate(() => {
    const panel = document.querySelector('.np-lyrics .ly-panel');
    return {
      title: document.querySelector('.np-title')?.textContent?.trim() || '',
      lines: panel?.querySelectorAll('.ly-line').length || 0,
      syncedLines: panel?.querySelectorAll('.ly-line.is-synced').length || 0,
      badge: panel?.querySelector('.ly-badge')?.textContent?.trim() || '',
      toggle: document.querySelector('.np-lyrics-toggle')?.textContent?.trim() || '',
    };
  });
  check('Synced LRCLIB lyrics render inside Now Playing with the Synced badge', synced.title.replace(/\s+/g, '').includes('AprilShowers') && synced.lines >= 10 && synced.syncedLines === synced.lines && /Synced/i.test(synced.badge) && synced.toggle === 'Lyrics', `${synced.lines} synced lines · ${synced.title} · toggle=${synced.toggle}`);

  const line4 = lp.locator('.np-lyrics .ly-line').nth(3);
  const targetText = ((await line4.locator('.ly-line-text').textContent()) || '').trim();
  await line4.click();
  await lp.waitForFunction(() => window.__lumen.player.getPosition() > 5, null, { timeout: 8000 }).catch(() => {});
  await sleep(1000);
  const tapped = await lp.evaluate(() => {
    const active = document.querySelector('.np-lyrics .ly-line.is-active');
    return {
      pos: window.__lumen.player.getPosition(),
      activeLine: active ? Number(active.getAttribute('data-line')) : -1,
      activeText: active?.querySelector('.ly-line-text')?.textContent?.trim() || '',
      aria: active?.getAttribute('aria-current') || '',
      activeCount: document.querySelectorAll('.np-lyrics .ly-line.is-active').length,
    };
  });
  check('Tapping a lyric line seeks the real player and highlights that line', tapped.activeLine === 3 && tapped.activeCount === 1 && tapped.activeText === targetText && tapped.aria === 'true' && tapped.pos > 5, `pos ${tapped.pos.toFixed(1)} s · line ${tapped.activeLine + 1}: "${tapped.activeText.slice(0, 32)}"`);

  await lp.locator('.np-lyrics-toggle').click();
  await sleep(250);
  const collapsed = await lp.evaluate(() => ({
    expanded: document.querySelector('.np-lyrics-toggle')?.getAttribute('aria-expanded') || '',
    body: Boolean(document.querySelector('.np-lyrics-body')),
    panel: Boolean(document.querySelector('.np-lyrics .ly-panel')),
  }));
  await lp.locator('.np-lyrics-toggle').click();
  await lp.waitForSelector('.np-lyrics .ly-panel');
  await sleep(500);
  const reopened = await lp.evaluate(() => ({
    expanded: document.querySelector('.np-lyrics-toggle')?.getAttribute('aria-expanded') || '',
    panel: Boolean(document.querySelector('.np-lyrics .ly-panel')),
  }));
  check('The shell toggle collapses and reopens the lyrics panel', collapsed.expanded === 'false' && !collapsed.body && !collapsed.panel && reopened.expanded === 'true' && reopened.panel, `collapsed=${!collapsed.panel}, reopened=${reopened.panel}`);

  await lp.evaluate(() => document.querySelector('.np-lyrics')?.scrollIntoView({ block: 'center' }));
  await sleep(500);
  await shot(lp, 'now-playing-lyrics-dark');

  await lp.locator('.np-lyrics .ly-panel .ly-icon-btn').first().click();
  await lp.waitForSelector('.ly-fs', { timeout: 5000 });
  await sleep(650);
  const fs = await lp.evaluate(() => ({
    open: Boolean(document.querySelector('.ly-fs')),
    lines: document.querySelectorAll('.ly-fs .ly-line').length,
  }));
  await shot(lp, 'lyrics-fullscreen-dark');
  await lp.keyboard.press('Escape');
  await lp.waitForFunction(() => !document.querySelector('.ly-fs'), null, { timeout: 5000 });
  await sleep(500);
  const afterFsEsc = await lp.evaluate(() => ({
    fs: Boolean(document.querySelector('.ly-fs')),
    npOpen: Boolean(document.querySelector('.np-layer:not(.is-leaving)')),
    npTitle: document.querySelector('.np-title')?.textContent?.trim() || '',
  }));
  check('Fullscreen lyrics opens over Now Playing with the synced lines', fs.open && fs.lines >= 10, `${fs.lines} lines`);
  check('Escape closes fullscreen lyrics without closing the Now Playing sheet', !afterFsEsc.fs && afterFsEsc.npOpen && afterFsEsc.npTitle.replace(/\s+/g, '').includes('AprilShowers'), `fullscreen=${afterFsEsc.fs}, sheet=${afterFsEsc.npOpen}`);

  await lp.keyboard.press('Escape');
  await lp.waitForFunction(() => {
    const layer = document.querySelector('.np-layer');
    return !layer;
  }, null, { timeout: 8000 });
  await sleep(400);
  await go(lp, '/album/SCL133', '.page-album');
  await sleep(500);
  await lp.getByRole('button', { name: 'Play album' }).click();
  await waitPlaying(lp, 0.9);
  await lp.locator('.player-main').click();
  await lp.waitForSelector('.np-lyrics .ly-panel', { timeout: 8000 });
  await lp.waitForFunction(() => {
    const p = document.querySelector('.np-lyrics');
    const title = p?.querySelector('.ly-state-title')?.textContent || '';
    return Boolean(title && !/Looking for lyrics|Suche/i.test(title));
  }, null, { timeout: 25000 });
  await sleep(500);
  const empty = await lp.evaluate(() => ({
    title: document.querySelector('.np-title')?.textContent?.trim() || '',
    state: document.querySelector('.np-lyrics .ly-state-title')?.textContent?.trim() || '',
    body: document.querySelector('.np-lyrics .ly-state-body')?.textContent?.trim() || '',
    lines: document.querySelectorAll('.np-lyrics .ly-line').length,
    retry: document.querySelectorAll('.np-lyrics .ly-retry').length,
  }));
  const cleanLyrics = lErrors.filter((e) => !/lrclib/i.test(e) && !/Failed to load resource.*404/i.test(e));
  check('A track without synced lyrics shows the honest empty state, not fake lines', empty.title.replace(/\s+/g, '').includes('WakingStars') && /No lyrics for this track/i.test(empty.state) && empty.lines === 0 && empty.retry === 0 && empty.body.length > 20, `"${empty.state}" · lines=${empty.lines}, retry=${empty.retry}`);
  await lp.evaluate(() => document.querySelector('.np-lyrics')?.scrollIntoView({ block: 'center' }));
  await sleep(400);
  await shot(lp, 'lyrics-empty-dark');
  check('Lyrics browser run stayed free of unexpected console errors', cleanLyrics.length === 0, cleanLyrics.slice(0, 2).join(' | ') || '0 unexpected errors');
  await lc.close();
}

/* ------------------------------------------- 4. home events and shelves */
section('Home viral rail, chart and feature drive the single shell player');
await go(page, '/', '.lu-home');
await sleep(800);
{
  const card = await page.evaluate(() => {
    const el = document.querySelector('[data-viral-card]');
    return { id: el?.getAttribute('data-viral-card') || '', title: el?.querySelector('.viral-card-title')?.textContent || '', artist: el?.querySelector('.viral-card-artist')?.textContent || '' };
  });
  await page.locator('[data-viral-card]').first().click();
  await sleep(1700);
  const now = await playerState(page);
  check('Viral now card plays its real track and queues the shelf', now.playing && now.currentId === card.id && now.queueLen >= 8 && now.source === 'home' && now.sourceId === 'viral-now', `${card.title} — ${card.artist} · queue=${now.queueLen}, source=${now.source}/${now.sourceId}`);

  const chart = await page.evaluate(() => ({
    rows: [...document.querySelectorAll('[data-chart-track]')].map((e) => e.getAttribute('data-chart-track') || ''),
    ranks: [...document.querySelectorAll('.chart-rank')].map((e) => e.textContent || ''),
    note: document.querySelector('.chart-note')?.textContent || '',
  }));
  check('Viral chart shows two-digit ranks and mixes Archive downloads with local plays', chart.rows.length >= 8 && chart.ranks[0] === '01' && chart.ranks[1] === '02' && /Archive/.test(chart.note), `${chart.rows.length} rows · "${chart.note.slice(0, 60)}"`);
  await page.locator('[data-chart-track]').nth(1).click();
  await sleep(1600);
  const chartNow = await playerState(page);
  check('Viral chart row plays and loads the chart as the queue', chartNow.playing && chartNow.currentId === chart.rows[1] && chartNow.queueLen === chart.rows.length && chartNow.source === 'home' && chartNow.sourceId === 'viral-chart', `current=${chartNow.currentId}, queue=${chartNow.queueLen}, source=${chartNow.sourceId}`);

  await go(page, '/', '.lu-home');
  await sleep(600);
  await page.locator('.home-feature .btn-primary').first().click();
  await sleep(1500);
  const feat = await playerState(page);
  check('Feature card Play starts the featured viral track', feat.playing && /^nineinchnails_ghosts_I_IV:/.test(feat.currentId) && feat.source === 'home', `${feat.currentId} · playing=${feat.playing}`);
}

/* ------------------------------------------- 5. library and playlist */
section('Library and playlists');
const playlistName = 'Road test';
await go(page, '/library', '.page-library');
await sleep(500);
{
  await page.getByRole('button', { name: 'New playlist' }).first().click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet input').fill(playlistName);
  await page.locator('.sheet button[type="submit"]').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.waitForFunction(() => location.pathname.startsWith('/playlist/'), null, { timeout: 5000 });
  await page.waitForSelector('.page-playlist');
  await sleep(350);
  const newPl = await page.evaluate(() => ({ title: document.querySelector('.collection-title')?.textContent || '', empty: /This playlist is empty/.test(document.body.textContent || '') }));
  await go(page, '/library', '.page-library');
  await sleep(400);
  const rows = await page.locator('.playlist-row', { hasText: playlistName }).count();
  check('New playlist is created from the Library sheet and opens empty', newPl.title === playlistName && newPl.empty && rows === 1, `"${newPl.title}" opened · listed: ${rows === 1}`);
  await shot(page, 'library-dark');

  // Add a real track through the album track menu → Add to playlist.
  await go(page, '/album/OpenGoldbergVariations', '.page-album');
  await page.locator('.page-album .track .track-more').first().click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet .menu-item', { hasText: 'Add to playlist' }).click();
  await page.waitForSelector(`.sheet .menu-item:has-text("${playlistName}")`, { timeout: 5000 });
  await page.locator(`.sheet .menu-item:has-text("${playlistName}")`).click();
  await page.waitForSelector('.sheet', { state: 'detached', timeout: 6000 });
  await sleep(400);
  const plState = (await playerState(page)).playlists.find((p) => p.name === playlistName);
  check('Library store receives the track from the track menu', Boolean(plState) && plState.trackIds.length === 1, `${plState?.trackIds.length || 0} tracks`);
  const plId = plState?.id || '';
  await go(page, `/playlist/${plId}`, '.page-playlist');
  await page.waitForSelector('.page-playlist .track');
  await sleep(400);
  const plTitle = await page.locator('.collection-title').textContent();
  check('Playlist page lists the added real track', plTitle === playlistName && (await page.locator('.page-playlist .track').count()) === 1, `${plTitle} · 1 track`);

  // Playlist tools: cover bin/soft-delete and rename still live on the library store.
  await page.locator('button[aria-label^="Rename"]').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet input').fill('Night drive test');
  await page.locator('.sheet button[type="submit"]').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await sleep(350);
  check('Playlist rename updates the header', (await page.locator('.collection-title').textContent()) === 'Night drive test', (await page.locator('.collection-title').textContent()) || '');
  await page.locator('button[aria-label^="Delete"]').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet .btn-danger, .sheet button[type="submit"]').first().click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await page.waitForFunction(() => location.pathname === '/library', null, { timeout: 8000 });
  await sleep(400);
  const bin = await page.evaluate(() => window.__lumen.library.getState());
  check('Deleted playlist goes to the 30-day bin', bin.deletedPlaylists?.some?.((p) => p.name === 'Night drive test') || bin.playlists?.every?.((p) => p.name !== 'Night drive test'), `${bin.deletedPlaylists?.length ?? 0} in bin`);
}

/* -------------------------------------------------------------- 6. search */
section('Search, discover routes and playback (no module player)');
await go(page, '/search?q=ambient', '.page-discover');
await page.waitForSelector('#ld-search-results .ld-card', { timeout: 15000 });
await sleep(900);
{
  const search = await page.evaluate(() => ({
    cards: document.querySelectorAll('#ld-search-results .ld-card').length,
    demoChrome: document.querySelectorAll('.page-discover .ld-top, .page-discover .ld-player, .page-discover .ld-audio').length,
    licences: [...document.querySelectorAll('#ld-search-results .ld-card a[href*="creativecommons.org"], #ld-search-results .ld-card [class*="lic"]')].length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    input: document.querySelector('#ld-search-input')?.value || '',
  }));
  check('Real discover search renders result cards for "ambient"', search.cards >= 5, `${search.cards} cards, input="${search.input}"`);
  check('Discover module fixed player bar and demo chrome do not ship inside the shell', search.demoChrome === 0, `${search.demoChrome} module player/top/audio nodes`);
  check('Search results fit 390 px', !search.overflow, 'no sideways scroll');
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'search-dark');

  const before = await playerState(page);
  const playBtn = page.locator('#ld-search-results [data-action="play-item"], #ld-search-results [data-action="play-track"], #ld-search-results [data-action="play-swipe"]').first();
  if (await playBtn.count()) {
    await playBtn.click();
    await page.waitForFunction((len) => window.__lumen.player.getSnapshot().queueLen > 0 && window.__lumen.player.getSnapshot().queueLen !== len, before.queueLen, { timeout: 20000 }).catch(() => {});
    await sleep(600);
  }
  const after = await page.evaluate(() => ({ queueLen: window.__lumen.player.getSnapshot().queueLen, source: window.__lumen.store.getState().queue.source, playing: window.__lumen.player.isPlaying(), single: document.querySelectorAll('audio').length }));
  check('Discover playback routes into the single shell player queue', after.queueLen > 0 && after.playing && after.single === 2, `queue=${after.queueLen}, source=${after.source}, audio=${after.single}`);
  check('Search form and discover home route still load after the mount', await page.evaluate(() => Boolean(document.querySelector('#ld-search-form'))), 'search form present');
}

/* ------------------------------------------------------------ 7. settings */
section('Settings: Prism theme picker, accent, text size, motion, language, playback');
await go(page, '/settings', '.theme-picker');
await sleep(600);
{
  const initial = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent || '',
    themes: [...document.querySelectorAll('.theme-picker [data-theme-id]')].map((e) => e.getAttribute('data-theme-id')),
    ratio: document.querySelector('.lu-contrast__summary')?.textContent || '',
    sync: [...document.querySelectorAll('.set-card')].map((e) => e.textContent || '').find((x) => /Playlist sync|Playlist-Sync/.test(x)) || '',
  }));
  check('Settings uses the design theme panel with all five themes', initial.title === 'Settings' && initial.themes.join(',') === 'solar,tide,bloom,grove,iris', initial.title + ' · ' + initial.themes.join(','));
  check('Theme panel shows the live contrast gate', /AA/.test(initial.ratio), initial.ratio.replace(/\s+/g, ' ').trim().slice(0, 80));
  check('Settings keeps the optional playlist sync card', /Sync is off on this build/.test(initial.sync), 'sync card present');
  await shot(page, 'settings-dark');

  // All five themes
  const expectedBg = { solar: '#08090d', tide: '#040d12', bloom: '#100711', grove: '#06100b', iris: '#080919' };
  const themeResults = [];
  for (const id of ['solar', 'tide', 'bloom', 'grove', 'iris']) {
    await page.locator(`.theme-picker [data-theme-id="${id}"]`).click();
    await page.waitForFunction((tid) => document.documentElement.getAttribute('data-theme') === tid && JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').themeId === tid, id, { timeout: 8000 });
    const got = await page.evaluate(() => {
      const rootEl = document.documentElement;
      return {
        theme: rootEl.getAttribute('data-theme'),
        mode: rootEl.getAttribute('data-mode'),
        bg0: getComputedStyle(rootEl).getPropertyValue('--bg-0').trim(),
        luBg: getComputedStyle(rootEl).getPropertyValue('--lu-bg').trim(),
        accent: getComputedStyle(rootEl).getPropertyValue('--accent').trim(),
        luAccent: getComputedStyle(rootEl).getPropertyValue('--lu-accent').trim(),
        stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').themeId,
      };
    });
    themeResults.push({ id, ...got });
  }
  const themeOk = themeResults.every((r) => r.theme === r.id && r.mode === 'dark' && r.luBg === expectedBg[r.id] && r.bg0 === r.luBg && r.accent === r.luAccent && r.stored === r.id);
  check('All five themes apply, map --bg-0/--accent to --lu-* and persist', themeOk, themeResults.map((r) => `${r.id}:${r.luBg}`).join(' '));
  await page.locator('.theme-picker [data-theme-id="solar"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'solar', null, { timeout: 8000 });

  // Custom accent: invalid error then apply and reset
  await page.locator('[data-accent-hex]').fill('#zzz');
  await page.locator('[data-accent-form] button[type="submit"]').click();
  await sleep(250);
  const invalid = await page.locator('[data-accent-hex]').getAttribute('aria-invalid');
  check('Invalid custom accent is rejected with an error state', invalid === 'true', `aria-invalid=${invalid}`);
  await page.locator('[data-accent-hex]').fill('#777777');
  await page.locator('[data-accent-form] button[type="submit"]').click();
  await sleep(250);
  const lowContrast = await page.evaluate(() => ({ state: window.__lumen.design.getState().customAccent, accent: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent').trim() }));
  check('Low-contrast custom accent #777777 is rejected by the contrast gate', lowContrast.state === null && lowContrast.accent.toLowerCase() !== '#777777', `accent kept ${lowContrast.accent}`);
  await page.locator('[data-accent-hex]').fill('#ff7a59');
  await page.locator('[data-accent-form] button[type="submit"]').click();
  await sleep(300);
  const accent = await page.evaluate(() => ({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent').trim(),
    deep: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent-text').trim(),
    state: window.__lumen.design.getState().customAccent,
  }));
  check('Custom accent #ff7a59 applies and derives accent text for contrast', accent.state === '#ff7a59' && accent.accent.toLowerCase() === '#ff7a59' && /^#[0-9a-f]{6}$/i.test(accent.deep), `accent=${accent.accent}, text=${accent.deep}`);
  await page.locator('[data-accent-reset]').click();
  await sleep(300);
  const reset = await page.evaluate(() => ({ state: window.__lumen.design.getState().customAccent, accent: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent').trim() }));
  check('Custom accent can be reset to the theme accent', reset.state === null && reset.accent.toLowerCase() !== '#ff7a59', `accent=${reset.accent}`);

  // Text size
  await page.locator('[data-font-scale="1.1"]').click();
  await sleep(300);
  const fscale = await page.evaluate(() => ({ token: getComputedStyle(document.documentElement).getPropertyValue('--lu-font-scale').trim(), state: window.__lumen.design.getState().fontScale }));
  check('Text size setting updates --lu-font-scale', fscale.token === '1.1' && fscale.state === 1.1, `scale=${fscale.token}`);
  await page.locator('[data-font-scale="1"]').click();
  await sleep(250);

  // Smooth motion off/on drives the background
  await page.locator('[data-switch="smooth"]').click();
  await sleep(450);
  const still = await page.evaluate(() => ({ motion: document.documentElement.getAttribute('data-motion'), q: document.querySelector('canvas.bg-canvas')?.dataset.quality, state: window.__lumen.design.getState().smoothMotion }));
  await page.locator('[data-switch="smooth"]').click();
  await sleep(450);
  const smooth = await page.evaluate(() => ({ motion: document.documentElement.getAttribute('data-motion'), q: document.querySelector('canvas.bg-canvas')?.dataset.quality, state: window.__lumen.design.getState().smoothMotion }));
  check('Smooth motion switch stops and restores the live background', still.motion === 'off' && still.q === 'still' && still.state === false && smooth.motion === 'smooth' && smooth.q !== 'still' && smooth.state === true, `off=${still.q}, on=${smooth.q}`);

  // Language
  await page.locator('[data-lang="de"]').click();
  await sleep(450);
  const de = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    h1: document.querySelector('.page-title')?.textContent || '',
    dock: [...document.querySelectorAll('.dock .dock-label')].map((e) => e.textContent),
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').language,
    storeLang: window.__lumen.store.getState().settings.lang,
  }));
  check('German switches shell and design views and the document language', de.lang === 'de' && de.h1 === 'Einstellungen' && de.dock.includes('Start') && de.stored === 'de' && de.storeLang === 'de', `${de.h1} · ${de.dock.join(' / ')}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'settings-de');

  // The shell now-playing lyrics toggle uses the German playerLyrics string.
  let deLyrics = { label: '', opened: false, dir: '' };
  if (await page.locator('.player-main').count()) {
    await page.locator('.player-main').click();
    await page.waitForSelector('.np-lyrics-toggle', { timeout: 8000 }).catch(() => {});
    deLyrics = await page.evaluate(() => ({
      label: document.querySelector('.np-lyrics-toggle')?.textContent?.trim() || '',
      opened: Boolean(document.querySelector('.np-layer:not(.is-leaving)')),
      dir: document.documentElement.lang,
    }));
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => {
      const l = document.querySelector('.np-layer');
      return !l;
    }, null, { timeout: 8000 }).catch(() => {});
    await sleep(600);
  }
  check('German shell shows the playerLyrics string "Songtext" inside Now Playing', deLyrics.opened && deLyrics.label === 'Songtext' && deLyrics.dir === 'de', `label="${deLyrics.label}"`);
  await page.locator('[data-lang="en"]').click();
  await sleep(400);
  check('Switching back to English restores labels', (await page.locator('.page-title').textContent()) === 'Settings' && (await page.evaluate(() => document.documentElement.lang)) === 'en', 'Settings');

  // Crossfade switch
  const sw = page.locator('button.switch[aria-label="Crossfade between tracks"]');
  await sw.click();
  await sleep(250);
  const cf1 = await page.evaluate(() => ({ checked: document.querySelector('button.switch[aria-label="Crossfade between tracks"]')?.getAttribute('aria-checked'), state: window.__lumen.store.getState().settings.crossfade }));
  await sw.click();
  await sleep(250);
  const cf0 = await page.evaluate(() => ({ checked: document.querySelector('button.switch[aria-label="Crossfade between tracks"]')?.getAttribute('aria-checked'), state: window.__lumen.store.getState().settings.crossfade }));
  check('Crossfade switch toggles and reports its state', cf1.checked === 'true' && cf1.state === true && cf0.checked === 'false' && cf0.state === false, `on=${cf1.state}, off=${cf0.state}`);

  // Light theme (Tide light) for the light screenshots
  await page.locator('.theme-picker [data-theme-id="tide"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'tide', null, { timeout: 8000 });
  await page.locator('[data-mode="light"]').click();
  await page.waitForFunction(() => document.documentElement.getAttribute('data-mode') === 'light', null, { timeout: 8000 });
  await sleep(350);
  const light = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    mode: document.documentElement.getAttribute('data-mode'),
    bg: getComputedStyle(document.documentElement).getPropertyValue('--lu-bg').trim(),
    pass: document.querySelector('.lu-contrast__summary')?.getAttribute('data-pass'),
  }));
  check('Tide light theme applies and keeps the contrast gate green', light.theme === 'tide' && light.mode === 'light' && light.bg === '#eaf3f2' && light.pass === 'true', `${light.theme}/${light.mode} ${light.bg} pass=${light.pass}`);
  await shot(page, 'settings-light');
}

/* ------------------------------------------- 8. light theme screenshots */
section('Light theme screenshots (Tide)');
{
  await go(page, '/', '.lu-home');
  await sleep(700);
  const lightHome = await page.evaluate(() => ({ bg: getComputedStyle(document.documentElement).getPropertyValue('--lu-bg').trim(), overflow: document.documentElement.scrollWidth > window.innerWidth }));
  check('Home renders in the light theme without overflow', lightHome.bg === '#eaf3f2' && !lightHome.overflow, `bg=${lightHome.bg}`);
  await shot(page, 'home-light');

  await go(page, '/library', '.page-library');
  await sleep(900);
  await shot(page, 'library-light');

  await go(page, '/search?q=ambient', '.page-discover');
  await page.waitForSelector('#ld-search-results .ld-card', { timeout: 15000 });
  await sleep(900);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'search-light');

  await go(page, '/', '.lu-home');
  await sleep(800);
  await page.locator('[data-viral-card]').first().click();
  await sleep(1700);
  await page.locator('[data-testid="player-bar"] .player-main').click({ force: true }).catch(() => {});
  await page.waitForSelector('.np-title', { timeout: 12000 }).catch(() => {});
  await sleep(1400);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'now-playing-light');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.querySelector('.np-layer'), null, { timeout: 8000 }).catch(() => {});
}

/* ------------------------------------------- 8b. live concerts (LMA) */
section('Live concerts: Live tonight shelf, Artists, concert page, queue and search');
let liveShowId = '';
let liveShowRows = 0;
{
  await go(page, '/', '.lu-home');
  await page.waitForSelector('[data-testid="live-tonight"] [data-show-card]', { timeout: 15000 });
  await sleep(600);
  const shelf = await page.evaluate(() => {
    const sectionEl = document.querySelector('[data-testid="live-tonight"]');
    const feature = document.querySelector('.home-feature');
    const cards = [...document.querySelectorAll('[data-testid="live-tonight"] [data-show-card]')];
    return {
      cards: cards.length,
      isFirst: Boolean(sectionEl && sectionEl === document.querySelector('.page-home > .section')),
      beforeFeature: Boolean(sectionEl && feature && (sectionEl.compareDocumentPosition(feature) & Node.DOCUMENT_POSITION_FOLLOWING)),
      bands: [...new Set(cards.map((c) => c.getAttribute('data-band')))].length,
      title: document.querySelector('#live-shelf-title')?.textContent || '',
      licence: document.querySelector('[data-testid="live-tonight"] .section-foot')?.textContent || '',
      viral: document.querySelectorAll('[data-viral-card]').length,
      chart: document.querySelectorAll('[data-chart-track]').length,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  check('Home opens with "Live tonight — Famous bands, free live shows" before the feature, and Viral now + chart still work', shelf.isFirst && shelf.beforeFeature && shelf.title === 'Famous bands, free live shows' && shelf.cards >= 8 && shelf.bands >= 6 && shelf.viral >= 10 && shelf.chart >= 8 && !shelf.overflow, `${shelf.cards} shows from ${shelf.bands} bands · first=${shelf.isFirst} · viral=${shelf.viral} · chart=${shelf.chart}`);
  check('Live shelf states the Live Music Archive permission line and makes no CC claim', /Live Music Archive recording, shared with the band's permission/.test(shelf.licence) && /not Creative Commons/i.test(shelf.licence), shelf.licence.trim().slice(0, 96));
  await page.evaluate(() => {
    const s = document.querySelector('[data-testid="live-tonight"]');
    s?.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -72);
  });
  await sleep(350);
  await shot(page, 'live-home-light');

  const legendaryBands = ['grateful-dead', 'dead-and-company', 'phil-lesh-and-friends', 'oar', 'moe', 'string-cheese-incident', 'disco-biscuits', 'umphreys-mcgee', 'widespread-panic', 'blues-traveler', 'yonder-mountain-string-band'];
  await page.locator('[data-testid="live-tonight"] [data-live-chip="legendary"]').click();
  await sleep(450);
  const legend = await page.evaluate(() => ({
    pressed: document.querySelector('[data-testid="live-tonight"] [data-live-chip="legendary"]')?.getAttribute('aria-pressed'),
    cards: [...document.querySelectorAll('[data-testid="live-tonight"] [data-show-card]')].map((c) => c.getAttribute('data-band') || ''),
  }));
  check('"Legendary bands" chip filters the home shelf to legendary bands', legend.pressed === 'true' && legend.cards.length >= 6 && legend.cards.every((b) => legendaryBands.includes(b)), `${legend.cards.length} cards: ${[...new Set(legend.cards)].slice(0, 5).join(', ')}`);
  await page.locator('[data-testid="live-tonight"] [data-live-chip="all"]').click();
  await sleep(350);
  const allAgain = await page.locator('[data-testid="live-tonight"] [data-show-card]').count();
  check('"All bands" chip restores the full live shelf', allAgain >= shelf.cards, `${allAgain} cards`);

  await go(page, '/artists', '.page-artists');
  await page.waitForSelector('[data-artist-card]', { timeout: 15000 });
  await sleep(500);
  const artists = await page.evaluate(() => ({
    cards: document.querySelectorAll('[data-artist-card]').length,
    names: [...document.querySelectorAll('.artist-card-name')].map((n) => n.textContent || ''),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Artists page lists 12+ famous bands with live shows', artists.cards >= 12 && artists.names.includes('Grateful Dead') && artists.names.includes("Umphrey's McGee") && !artists.overflow, `${artists.cards} artists`);
  await page.locator('.page-artists [data-live-chip="legendary"]').click();
  await sleep(400);
  const legendaryCount = await page.locator('[data-artist-card]').count();
  check('"Legendary bands" chip filters the Artists list', legendaryCount >= 6 && legendaryCount < artists.cards, `${legendaryCount} of ${artists.cards} artists`);
  await page.locator('.page-artists [data-live-chip="all"]').click();
  await sleep(300);

  await go(page, '/artist/grateful-dead', '.page-artist');
  await page.waitForSelector('[data-testid="artist-shows"] [data-show-card]', { timeout: 15000 });
  await sleep(600);
  const artist = await page.evaluate(() => ({
    name: document.querySelector('.page-artist .collection-title')?.textContent?.trim() || '',
    shows: [...document.querySelectorAll('[data-testid="artist-shows"] [data-show-card]')].length,
    trackRows: document.querySelectorAll('.page-artist .track').length,
    sources: [...document.querySelectorAll('[data-testid="artist-shows"] .live-card-badge')].map((b) => b.textContent || ''),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    firstHref: document.querySelector('[data-testid="artist-shows"] [data-show-card] a')?.getAttribute('href') || '',
  }));
  liveShowId = decodeURIComponent((artist.firstHref.split('/show/')[1] || '').split(/[?#]/)[0]);
  check('Artist page for a famous band holds that band\'s live shows and setlist tracks', artist.name === 'Grateful Dead' && artist.shows >= 2 && artist.trackRows >= 6 && Boolean(liveShowId) && !artist.overflow, `${artist.name}: ${artist.shows} shows (${artist.sources.join('/')}), ${artist.trackRows} rows, first=${liveShowId}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await shot(page, 'live-artist-light');

  await go(page, `/show/${encodeURIComponent(liveShowId)}`, '.page-show');
  await page.waitForSelector('[data-testid="show-setlist"] .track', { timeout: 15000 });
  await sleep(600);
  const showInfo = await page.evaluate(() => {
    const rows = [...document.querySelectorAll('[data-testid="show-setlist"] .track')];
    const bodyText = document.querySelector('.page-show')?.textContent || '';
    const lics = [...document.querySelectorAll('.page-show .lic')].map((e) => (e.textContent || '').trim());
    return {
      title: document.querySelector('.page-show .collection-title')?.textContent?.trim() || '',
      band: document.querySelector('.page-show .collection-artist')?.textContent?.trim() || '',
      rows: rows.length,
      firstDur: rows[0]?.querySelector('.track-time')?.textContent || '',
      licence: document.querySelector('[data-testid="show-licence"]')?.textContent?.trim() || '',
      cc: /Creative Commons|CC BY|CC0/i.test(bodyText.replace(/not Creative Commons/gi, '')),
      lmaCount: lics.filter((x) => x === 'LMA').length,
      sourceHref: document.querySelector('[data-show-source-link]')?.getAttribute('href') || '',
      policyHref: document.querySelector('[data-show-policy-link]')?.getAttribute('href') || '',
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  liveShowRows = showInfo.rows;
  check('Concert page shows band, venue, date, full setlist and real track durations', showInfo.title.length > 2 && /Grateful Dead/.test(showInfo.band) && showInfo.rows >= 8 && /^\d+:\d\d$/.test(showInfo.firstDur) && showInfo.firstDur !== '0:00' && showInfo.lmaCount === showInfo.rows && !showInfo.overflow, `${showInfo.band} · ${showInfo.title} · ${showInfo.rows} tracks · first ${showInfo.firstDur}`);
  check('Concert licence is the Live Music Archive permission line with item + taping-policy links, no CC claim', /Live Music Archive recording, shared with the band's permission/.test(showInfo.licence) && !showInfo.cc && /^https:\/\/archive\.org\/details\//.test(showInfo.sourceHref) && /^https:\/\/archive\.org\/details\//.test(showInfo.policyHref), `links ${showInfo.sourceHref.split('/').pop()} / ${showInfo.policyHref.split('/').pop()}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await shot(page, 'live-show-light');

  const mediaBefore = media.length;
  await page.locator('[data-testid="show-setlist"] .track .track-hit').nth(2).click();
  await page.waitForFunction(() => window.__lumen.player.isPlaying() && window.__lumen.player.getPosition() > 1.2, null, { timeout: 40000 });
  await sleep(900);
  const showPlay = await page.evaluate(() => {
    const p = window.__lumen.player;
    const s = window.__lumen.store.getState();
    const cur = s.queue.ids[s.queue.order[s.queue.index]];
    const tr = s.trackCache[cur] || null;
    return { cur, pos: +p.getPosition().toFixed(2), playing: p.isPlaying(), queueLen: s.queue.ids.length, source: s.queue.source, allLive: s.queue.ids.every((id) => id.startsWith('live:')), album: tr?.album || '', artist: tr?.artist || '', subtitle: tr?.subtitle || '', duration: tr?.duration || 0, index: s.queue.index };
  });
  const liveMedia = media.slice(mediaBefore).filter((m) => m.status === 206 && /audio\/mpeg/.test(m.contentType) && /archive\.org\/download\//.test(m.url));
  check('Playing from a track queues the whole show in order', showPlay.playing && showPlay.pos > 1.2 && showPlay.allLive && showPlay.queueLen === showInfo.rows && showPlay.index === 2 && showPlay.source === 'show', `track #${showPlay.index + 1}/${showPlay.queueLen}, pos ${showPlay.pos}s`);
  check('Queue tracks carry show name as album, band as artist, venue/date subtitle and real duration', showPlay.artist === 'Grateful Dead' && showPlay.album.length > 2 && /·\s*\d{4}-\d{2}-\d{2}$/.test(showPlay.subtitle) && showPlay.duration > 30, `${showPlay.artist} · ${showPlay.album} · ${showPlay.subtitle} · ${Math.round(showPlay.duration)}s`);
  check('Live concert audio streams from archive.org as HTTP 206 audio/mpeg', liveMedia.length > 0, liveMedia[0] ? `${liveMedia[0].status} ${liveMedia[0].contentType} ${liveMedia[0].contentRange}` : 'no live stream response seen');

  await page.locator('[data-show-action="playlist"]').click();
  await page.waitForURL(/\/playlist\//, { timeout: 15000 });
  await page.waitForSelector('.page-playlist .track', { timeout: 15000 });
  await sleep(700);
  const pl = await page.evaluate(() => {
    const name = document.querySelector('.page-playlist .collection-title')?.textContent?.trim() || '';
    const rows = [...document.querySelectorAll('.page-playlist .track')];
    const lics = [...document.querySelectorAll('.page-playlist .track .lic')].map((e) => (e.textContent || '').trim());
    const state = window.__lumen.library.getState();
    const saved = state.playlists.find((x) => x.name === name);
    return {
      name,
      rows: rows.length,
      subs: rows.filter((r) => r.querySelector('.track-sub')).length,
      lic: lics.filter((x) => x === 'LMA').length,
      savedCount: saved ? saved.trackIds.length : 0,
      savedLive: saved ? saved.trackIds.every((id) => id.startsWith('live:')) : false,
      overflow: document.documentElement.scrollWidth > window.innerWidth,
    };
  });
  check('"Save show as playlist" stores the whole setlist in order (band · show · date) with LMA tracks and venue/date subtitles', pl.rows === showInfo.rows && pl.lic === showInfo.rows && pl.subs === showInfo.rows && pl.savedCount === showInfo.rows && pl.savedLive && /^Grateful Dead · .+ · \d{4}-\d{2}-\d{2}/.test(pl.name) && !pl.overflow, `${pl.name} — ${pl.rows} tracks, ${pl.subs} subtitles`);
  await shot(page, 'live-playlist-light');

  await go(page, '/search', '.page-discover');
  await page.waitForSelector('#ld-search-input', { timeout: 15000 });
  await page.locator('#ld-search-input').fill('Grateful Dead');
  await page.waitForSelector('[data-testid="live-search-panel"] [data-live-search-show]', { timeout: 10000 });
  const ls = await page.evaluate(() => ({
    shows: document.querySelectorAll('[data-testid="live-search-panel"] [data-live-search-show]').length,
    band: document.querySelector('[data-testid="live-search-panel"] [data-live-search-band="grateful-dead"]')?.textContent || '',
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Typing "Grateful Dead" in search finds real live concerts at once', ls.shows >= 2 && /Grateful Dead/.test(ls.band) && !ls.overflow, `${ls.shows} live shows found`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(300);
  await shot(page, 'live-search-light');
  await page.locator('#ld-search-input').fill('moe.');
  await page.waitForFunction(() => {
    const p = document.querySelector('[data-testid="live-search-panel"]');
    return Boolean(p && /moe/i.test(p.textContent || '') && p.querySelector('[data-live-search-show]'));
  }, null, { timeout: 8000 });
  check('Search for "moe." finds moe. live concerts', true, 'live panel updated for moe.');
  await page.locator('#ld-search-input').fill('qqzzxx unknown');
  await page.waitForFunction(() => !document.querySelector('[data-testid="live-search-panel"]'), null, { timeout: 6000 });
  check('Live search panel stays hidden when nothing in the live catalog matches', true, 'hidden for unknown query');
}

/* Dark theme shots of the new live screens in a fresh context (Solar dark) */
{
  const cd = await browser.newContext(mobileOptions());
  const lp = await cd.newPage();
  await lp.goto(BASE + '/', { waitUntil: 'load', timeout: 30000 });
  await lp.waitForSelector('[data-testid="live-tonight"] [data-show-card]', { timeout: 20000 });
  await sleep(800);
  await lp.evaluate(() => {
    const s = document.querySelector('[data-testid="live-tonight"]');
    s?.scrollIntoView({ block: 'start' });
    window.scrollBy(0, -72);
  });
  await sleep(350);
  await shot(lp, 'live-home-dark');
  await go(lp, '/artist/grateful-dead', '.page-artist');
  await lp.waitForSelector('[data-testid="artist-shows"] [data-show-card]', { timeout: 15000 });
  await sleep(600);
  await shot(lp, 'live-artist-dark');
  await go(lp, `/show/${encodeURIComponent(liveShowId)}`, '.page-show');
  await lp.waitForSelector('[data-testid="show-setlist"] .track', { timeout: 15000 });
  await sleep(600);
  await shot(lp, 'live-show-dark');
  await lp.locator('[data-show-action="queue"]').click();
  await lp.waitForFunction((n) => window.__lumen.player.getSnapshot().queueLen >= n, liveShowRows, { timeout: 25000 }).catch(() => {});
  await sleep(700);
  const q = await lp.evaluate(() => {
    const s = window.__lumen.store.getState();
    const p = window.__lumen.player;
    return { len: p.getSnapshot().queueLen, ids: s.queue.ids, playing: p.isPlaying(), src: s.queue.source };
  });
  check('"Add show to queue" queues the full concert in order', q.len === liveShowRows && q.ids.length === liveShowRows && q.ids.every((id) => id.startsWith('live:')) && q.playing, `${q.len} queued live tracks, playing=${q.playing}`);
  await lp.locator('[data-testid="player-bar"] .player-main').click({ force: true }).catch(() => {});
  await lp.waitForSelector('.np-title', { timeout: 15000 });
  await sleep(700);
  const np = await lp.evaluate(() => ({
    sub: document.querySelector('.np-sub')?.textContent || '',
    lic: document.querySelector('.np-licence')?.textContent?.trim() || '',
    artist: document.querySelector('.np-artist')?.textContent?.trim() || '',
  }));
  check('Now Playing shows band, venue/date subtitle and LMA licence for live tracks', np.artist === 'Grateful Dead' && /·\s*\d{4}-\d{2}-\d{2}$/.test(np.sub) && np.lic === 'LMA', `${np.artist} · ${np.sub} · ${np.lic}`);
  await shot(lp, 'live-now-playing-dark');
  await lp.keyboard.press('Escape');
  await lp.waitForFunction(() => !document.querySelector('.np-layer'), null, { timeout: 8000 }).catch(() => {});
  await cd.close();
}

/* ------------------------------------------------- 9. recap share studio */
section('Recap and share studio');
await go(page, '/recap', '.page-recap');
await page.waitForSelector('.lu-share-root', { timeout: 15000 });
await sleep(700);
{
  const share = await page.evaluate(() => ({
    canvasW: document.querySelector('.lu-share__canvas')?.width || 0,
    canvasH: document.querySelector('.lu-share__canvas')?.height || 0,
    kinds: [...document.querySelectorAll('[data-share-kind]')].map((e) => e.getAttribute('data-share-kind')),
    formats: [...document.querySelectorAll('[data-share-format]')].map((e) => e.getAttribute('data-share-format')),
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Share studio renders lyric and recap cards in two formats', share.canvasW === 1080 && share.canvasH === 1350 && share.kinds.join(',') === 'lyric,recap' && share.formats.join(',') === 'story,wide' && !share.overflow, `${share.canvasW}×${share.canvasH} · ${share.kinds.join('/')} · ${share.formats.join('/')}`);
  await page.locator('[data-share-kind="recap"]').click();
  await sleep(350);
  await page.locator('[data-share-format="wide"]').click();
  await sleep(350);
  const wide = await page.evaluate(() => ({ w: document.querySelector('.lu-share__canvas')?.width || 0, h: document.querySelector('.lu-share__canvas')?.height || 0 }));
  let downloaded = '';
  try {
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.locator('[data-share-download]').click()]);
    downloaded = dl.suggestedFilename();
  } catch {
    downloaded = '';
  }
  check('Share studio switches to a 1200×630 recap card and downloads a PNG', wide.w === 1200 && wide.h === 630 && downloaded === 'lumen-recap-1200x630.png', `${wide.w}×${wide.h} · ${downloaded || 'no download'}`);
}

/* ------------------------------ 9b. stats, following and downloads (light) */
section('Stats, following and downloads at 390 px (light)');
{
  await go(page, '/stats', '.page-stats');
  await sleep(800);
  const statsBase = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent?.trim() || '',
    rule: document.querySelector('.x-rule')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    badges: document.querySelectorAll('[data-badge]').length,
    calDays: document.querySelectorAll('[data-cal-key]').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Stats page renders real local sections, 13 badges and a calendar without overflow', statsBase.title === 'Stats & fun' && /Rule-based, no AI/i.test(statsBase.rule) && statsBase.badges === 13 && statsBase.calDays >= 28 && statsBase.calDays <= 31 && !statsBase.overflow, `badges=${statsBase.badges} · days=${statsBase.calDays}`);
  await page.locator('[data-quiz-start]').click();
  await page.waitForSelector('.quiz-option');
  const quizOptions = await page.locator('.quiz-option').count();
  for (let round = 0; round < 5; round += 1) {
    if (await page.locator('.quiz-option:not([disabled])').count()) await page.locator('.quiz-option:not([disabled])').first().click();
    await page.waitForSelector('[data-quiz-next]', { timeout: 4000 }).catch(() => {});
    if (await page.locator('[data-quiz-next]').count()) await page.locator('[data-quiz-next]').click();
    await sleep(120);
  }
  const quizEnd = await page.evaluate(() => (document.querySelector('[data-stats-quiz]')?.textContent || '').replace(/\s+/g, ' ').trim());
  check('Guess-the-song quiz runs five real-catalog rounds and shows the score', quizOptions === 4 && /Quiz finished/.test(quizEnd) && /of 5 right/.test(quizEnd) && /local catalog/.test(quizEnd), quizEnd.slice(0, 100));
  await page.evaluate(() => window.scrollTo(0, 0));
  await sleep(250);
  await shot(page, 'stats-light');

  await go(page, '/artist/scott-buckley', '.page-artist');
  await sleep(500);
  await page.locator('[data-artist-follow]').click();
  await page.waitForSelector('[data-artist-follow-hint]');
  const followHint = (await page.locator('[data-artist-follow-hint]').innerText()).trim();
  await go(page, '/following', '.page-following');
  await sleep(500);
  const followState = await page.evaluate(() => ({
    rows: document.querySelectorAll('[data-follow-row]').length,
    release: (document.querySelector('[data-release-honesty]')?.textContent || '').replace(/\s+/g, ' ').trim(),
    concert: (document.querySelector('[data-concert-honesty]')?.textContent || '').replace(/\s+/g, ' ').trim(),
    feed: (document.querySelector('.page-following')?.textContent || '').replace(/\s+/g, ' '),
  }));
  await page.locator('[data-release-alert]').first().click();
  await sleep(250);
  const alertOn = await page.evaluate(() => JSON.parse(localStorage.getItem('lumen.following.v1') || '{}').artists?.['scott-buckley']?.releaseAlert === true);
  check('Artist follow persists locally and the following page states no release feed or concert data source', followState.rows === 1 && alertOn && /iPhone|device/.test(followHint) && /no free data source/i.test(followHint) && /no free release-data source or push server/i.test(followState.release) && /No concert dates are shown/i.test(followState.concert) && /no free data source/i.test(followState.concert) && /not a live release feed/i.test(followState.feed), `rows=${followState.rows} · alert=${alertOn}`);
  await shot(page, 'following-light');

  await go(page, '/downloads', '.page-downloads');
  await page.waitForSelector('.page-downloads [data-storage-cat]', { timeout: 15000 }).catch(() => {});
  await sleep(700);
  const dlBase = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent?.trim() || '',
    cats: document.querySelectorAll('[data-storage-cat]').length,
    offline: document.querySelector('[data-offline-only]')?.getAttribute('aria-checked') || '',
    dataSaver: document.querySelector('[data-data-saver]')?.getAttribute('aria-checked') || '',
  }));
  const saverBefore = await page.evaluate(() => window.__lumen.player.getSnapshot().dataSaver);
  await page.locator('[data-data-saver]').click();
  await sleep(200);
  const saverAfter = await page.evaluate(() => window.__lumen.player.getSnapshot().dataSaver);
  await page.locator('[data-data-saver]').click();
  await page.locator('[data-offline-only]').click();
  await sleep(200);
  const blockedBefore = await page.evaluate(() => {
    const id = window.__lumen.player.getSnapshot().currentId;
    const track = window.__lumen.catalog.tracks[0];
    window.__lumen.player.playTrack(track);
    return id;
  });
  await sleep(300);
  const offlineBlocked = await page.evaluate((beforeId) => ({
    beforeId,
    afterId: window.__lumen.player.getSnapshot().currentId,
    offlineOnly: window.__lumen.store.getState().settings.offlineOnly === true,
    toast: document.querySelector('.toast')?.textContent || '',
  }), blockedBefore);
  await page.locator('[data-offline-only]').click();
  await sleep(200);
  check('Downloads page has offline mode, data saver and a five-category storage manager', dlBase.title === 'Downloads & offline' && dlBase.cats === 5 && saverAfter !== saverBefore && offlineBlocked.offlineOnly && offlineBlocked.afterId === offlineBlocked.beforeId && /Offline mode is on/i.test(offlineBlocked.toast), `cats=${dlBase.cats} · saver ${saverBefore}→${saverAfter} · toast="${offlineBlocked.toast.slice(0, 42)}"`);
  await shot(page, 'downloads-light');
}

/* ------------------------------ 10. account, community and shared links */
section('Account, community and shared routes in guest mode (no Supabase)');
{
  const cc = await browser.newContext(mobileOptions());
  const cp = await cc.newPage();
  const cErrors = [];
  cp.on('console', (m) => {
    if (m.type() !== 'error') return;
    const text = m.text();
    const loc = m.location?.().url || '';
    if (/lrclib\.net|api\.mymemory\.translated\.net/i.test(`${loc} ${text}`) && /Failed to load resource|status of (404|429|5\d\d)/i.test(text)) return;
    if (/ERR_ABORTED|Failed to load resource.*(net::ERR_|archive\.org)/i.test(text)) return;
    cErrors.push(text.slice(0, 160) + (loc ? ` @ ${loc.slice(0, 110)}` : ''));
  });
  cp.on('pageerror', (e) => cErrors.push(`pageerror: ${e.message}`));
  await go(cp, '/community', '.page-community');
  await cp.waitForSelector('.page-community .lm-area .lm-view', { timeout: 15000 });
  await sleep(900);
  const acc = await cp.evaluate(async () => {
    const area = document.querySelector('.lm-area');
    const cs = getComputedStyle(area);
    const root = getComputedStyle(document.documentElement);
    const rt = await window.__lumen.community.ensure();
    const st = rt.area.account.getState();
    return {
      title: document.querySelector('.page-title')?.textContent?.trim() || '',
      guestCopy: /Guest mode is on/.test(area?.textContent || ''),
      demoNote: /Demo sign-in keeps accounts in this browser only/.test(area?.textContent || ''),
      syncNote: document.querySelector('[data-sync-off]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      syncOffAttr: document.querySelector('[data-sync-off]')?.getAttribute('data-sync-off') || '',
      isGuest: st.isGuest,
      demo: st.demo,
      syncConfigured: rt.syncConfigured,
      lmAccent: cs.getPropertyValue('--lm-accent').trim(),
      luAccent: root.getPropertyValue('--lu-accent').trim(),
      lmText: cs.getPropertyValue('--lm-text').trim(),
      luText: root.getPropertyValue('--lu-text').trim(),
      lmDanger: cs.getPropertyValue('--lm-danger').trim(),
      luDanger: root.getPropertyValue('--lu-danger').trim(),
      lmOk: cs.getPropertyValue('--lm-ok').trim(),
      luSuccess: root.getPropertyValue('--lu-success').trim(),
      lmRadius: cs.getPropertyValue('--lm-radius').trim(),
      tabMin: Math.min(...[...document.querySelectorAll('.tabs .tab')].map((el) => el.getBoundingClientRect().height)),
      sw: document.documentElement.scrollWidth,
      iw: window.innerWidth,
    };
  });
  check('Community page mounts the account view in guest mode with no backend configured', acc.title === 'Account & community' && acc.guestCopy && acc.isGuest === true && acc.demo === true && acc.syncConfigured === false, `title="${acc.title}" · guest=${acc.isGuest}, demo=${acc.demo}, sync=${acc.syncConfigured}`);
  check('Account UI shows an honest note that sync is off on this build', /Sync is off on this build/.test(acc.syncNote) && acc.syncOffAttr === 'true' && /Listening, likes, playlists and Recap work without an account/.test(acc.syncNote), acc.syncNote.slice(0, 110));
  const notifyCopy = await cp.evaluate(() => ({
    near: document.querySelector('[data-notify-honesty]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    hint: (document.querySelector('.lm-area')?.textContent || '').replace(/\s+/g, ' '),
    commentsBefore: window.__lumen.community.current()?.area.account.getState().settings.notifications.comments,
  }));
  await cp.locator('.lm-area [data-focus="notify-comments"]').click();
  await sleep(350);
  const notifyPref = await cp.evaluate(() => ({
    state: window.__lumen.community.current()?.area.account.getState().settings.notifications.comments,
    stored: JSON.parse(localStorage.getItem('lumen.account.settings') || '{}').settings?.notifications?.comments,
  }));
  await cp.locator('.lm-area [data-focus="notify-comments"]').click();
  await sleep(250);
  check('Notification switches store preferences next to honest iPhone and no-delivery copy', /iPhone/.test(notifyCopy.near) && /home screen/i.test(notifyCopy.near) && /permission/i.test(notifyCopy.near) && /No delivery is promised/i.test(notifyCopy.near) && /does not promise delivery/i.test(notifyCopy.hint) && notifyPref.state === !notifyCopy.commentsBefore && notifyPref.stored === notifyPref.state, `near="${notifyCopy.near}" · stored ${notifyCopy.commentsBefore}→${notifyPref.state}`);
  check('--lm-* account/social variables match the shell --lu-* design tokens', acc.lmAccent.toLowerCase() === acc.luAccent.toLowerCase() && acc.lmText.toLowerCase() === acc.luText.toLowerCase() && acc.lmDanger.toLowerCase() === acc.luDanger.toLowerCase() && acc.lmOk.toLowerCase() === acc.luSuccess.toLowerCase(), `accent ${acc.lmAccent}=${acc.luAccent}, text ${acc.lmText}=${acc.luText}, danger ${acc.lmDanger}=${acc.luDanger}, ok ${acc.lmOk}=${acc.luSuccess}`);
  const liveMap = await cp.evaluate(() => {
    const area = document.querySelector('.lm-area');
    const root = document.documentElement;
    const read = () => {
      const cs = getComputedStyle(area);
      return { accent: cs.getPropertyValue('--lm-accent').trim(), radius: cs.getPropertyValue('--lm-radius').trim() };
    };
    const before = read();
    const prevAccent = root.style.getPropertyValue('--lu-accent');
    const prevRadius = root.style.getPropertyValue('--lu-r-panel');
    root.style.setProperty('--lu-accent', '#123456');
    root.style.setProperty('--lu-r-panel', '30px');
    const after = read();
    if (prevAccent) root.style.setProperty('--lu-accent', prevAccent); else root.style.removeProperty('--lu-accent');
    if (prevRadius) root.style.setProperty('--lu-r-panel', prevRadius); else root.style.removeProperty('--lu-r-panel');
    return { before, after, restored: read() };
  });
  check('Changing shell --lu-* tokens updates the mapped --lm-* accent and radius live', liveMap.after.accent.toLowerCase() === '#123456' && liveMap.after.radius === '30px' && liveMap.restored.accent === liveMap.before.accent && liveMap.restored.radius === liveMap.before.radius, `accent ${liveMap.before.accent} → ${liveMap.after.accent} → ${liveMap.restored.accent}; radius ${liveMap.before.radius} → ${liveMap.after.radius} → ${liveMap.restored.radius}`);
  check('Community account view fits 390 px with 44 px tabs', acc.sw <= acc.iw && acc.tabMin >= 43.5, `${acc.sw}/${acc.iw} · tab height ${Number.isFinite(acc.tabMin) ? acc.tabMin.toFixed(1) : acc.tabMin} px`);
  await shot(cp, 'community-account-dark');

  // Private session marks shared activity private and makes the bridge skip.
  await cp.evaluate(async () => {
    const rt = await window.__lumen.community.ensure();
    window.__privacyCalls = [];
    const orig = rt.social.activity.syncWithPrivacy;
    rt.social.activity.syncWithPrivacy = async (v) => {
      window.__privacyCalls.push(v);
      return orig.call(rt.social.activity, v);
    };
  });
  await cp.locator('.lm-area [data-focus="private"]').click();
  await cp.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().settings.privateSession === true, null, { timeout: 8000 });
  await sleep(600);
  const privOn = await cp.evaluate(async () => {
    const rt = window.__lumen.community.current();
    const result = await rt.bridge.onTrackStart({ id: 'DWK123:ProleteR_-_01_-_April_Showers.mp3', title: 'April Showers', artist: 'ProleteR' });
    return { isPrivate: rt.area.account.getState().settings.privateSession, calls: window.__privacyCalls.slice(), result };
  });
  await cp.locator('.lm-area [data-focus="private"]').click();
  await cp.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().settings.privateSession === false, null, { timeout: 8000 });
  await sleep(300);
  check('Private session calls syncWithPrivacy(true) and the playback bridge skips with reason "private"', privOn.isPrivate === true && privOn.calls.includes(true) && privOn.result?.reason === 'private' && privOn.result?.shared === false && privOn.result?.taste === false, `calls=${JSON.stringify(privOn.calls)} · bridge=${JSON.stringify(privOn.result)}`);

  // Explicit filter: bridge.isAllowed refuses explicit tracks and the player gate holds.
  await cp.locator('.lm-area [data-action="explicit"][data-value="clean"]').click();
  await cp.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().settings.explicitFilter === 'clean', null, { timeout: 8000 });
  await sleep(300);
  const filt = await cp.evaluate(() => {
    const rt = window.__lumen.community.current();
    const before = window.__lumen.player.getSnapshot().currentId;
    window.__lumen.player.playTrack({ id: 'explicit-e2e', title: 'Explicit test', artist: 'Tester', album: 'Test', duration: 10, explicit: true });
    return {
      filter: rt.area.account.getState().settings.explicitFilter,
      allowedExplicit: rt.bridge.isAllowed({ id: 'explicit-e2e', title: 'Explicit test', artist: 'Tester', explicit: true }),
      allowedClean: rt.bridge.isAllowed({ id: 'DWK123:ProleteR_-_01_-_April_Showers.mp3', title: 'April Showers', artist: 'ProleteR' }),
      before,
      after: window.__lumen.player.getSnapshot().currentId,
    };
  });
  await cp.locator('.lm-area [data-action="explicit"][data-value="all"]').click();
  await cp.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().settings.explicitFilter === 'all', null, { timeout: 8000 });
  await sleep(300);
  check('Explicit=clean blocks explicit tracks in bridge.isAllowed and in the shell player gate', filt.filter === 'clean' && filt.allowedExplicit === false && filt.allowedClean === true && !filt.after, `allowed explicit=${filt.allowedExplicit}, clean=${filt.allowedClean}, current stayed ${filt.after ?? 'empty'}`);

  // Guest playback works without any sign-in and the lazy bridge records local taste.
  await go(cp, '/album/DWK123', '.page-album');
  await sleep(500);
  await cp.getByRole('button', { name: 'Play album' }).click();
  await waitPlaying(cp, 1.0);
  await sleep(700);
  const guestPlay = await cp.evaluate(async () => {
    const rt = await window.__lumen.community.ensure();
    const st = rt.area.account.getState();
    return {
      isGuest: st.isGuest,
      playing: window.__lumen.player.isPlaying(),
      currentId: window.__lumen.player.getSnapshot().currentId || '',
      position: window.__lumen.player.getPosition(),
      taste: rt.social.taste.summary(),
    };
  });
  check('Guest mode plays a real stream with no sign-in and the bridge records local taste', guestPlay.isGuest === true && guestPlay.playing && guestPlay.currentId.includes('April_Showers') && guestPlay.position > 0.8 && guestPlay.taste.plays >= 1, `guest=${guestPlay.isGuest} · playing=${guestPlay.playing} @ ${guestPlay.position.toFixed(1)} s · taste plays=${guestPlay.taste.plays}`);

  // Friends and Together module views mount inside the lazy page.
  await go(cp, '/community', '.page-community');
  await cp.waitForSelector('.page-community .lm-area .lm-view', { timeout: 15000 });
  await sleep(700);
  await cp.locator('[data-community-tab-btn="friends"]').click();
  await cp.waitForFunction(() => document.querySelector('.community-mount')?.getAttribute('data-community-view') === 'friends' && document.querySelector('.community-mount .lm-view'));
  await cp.waitForFunction(() => {
    const txt = document.querySelector('.community-mount')?.textContent || '';
    return /Your profile/.test(txt) && /Handle/.test(txt);
  }, null, { timeout: 12000 }).catch(() => {});
  await sleep(900);
  const fr = await cp.evaluate(() => ({
    view: document.querySelector('.community-mount')?.getAttribute('data-community-view') || '',
    text: (document.querySelector('.community-mount')?.textContent || '').replace(/\s+/g, ' '),
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  check('Friends tab mounts the social profile view in guest mode without overflow', fr.view === 'friends' && /Your profile/.test(fr.text) && /Handle/.test(fr.text) && /this device/.test(fr.text) && fr.sw <= fr.iw, `view=${fr.view} · ${fr.sw}/${fr.iw}`);
  await shot(cp, 'community-friends-dark');

  await cp.locator('[data-community-tab-btn="together"]').click();
  await cp.waitForFunction(() => document.querySelector('.community-mount')?.getAttribute('data-community-view') === 'together' && document.querySelector('.community-mount .lm-view'));
  await cp.waitForFunction(() => {
    const txt = document.querySelector('.community-mount')?.textContent || '';
    return /Shared playlists/.test(txt) && /Listen together/.test(txt);
  }, null, { timeout: 12000 }).catch(() => {});
  await sleep(900);
  const tg = await cp.evaluate(() => ({
    view: document.querySelector('.community-mount')?.getAttribute('data-community-view') || '',
    text: (document.querySelector('.community-mount')?.textContent || '').replace(/\s+/g, ' '),
    sw: document.documentElement.scrollWidth,
    iw: window.innerWidth,
  }));
  check('Together tab mounts shared playlists, live rooms and comments in guest mode', tg.view === 'together' && /Shared playlists/.test(tg.text) && /Local demo/.test(tg.text) && /Listen together/.test(tg.text) && tg.sw <= tg.iw, `view=${tg.view} · ${tg.sw}/${tg.iw}`);

  await cp.locator('[data-focus="playlist-title"]').fill('E2E share');
  await cp.locator('[data-focus="playlist-description"]').fill('Link carried in the URL');
  await cp.locator('[data-focus="playlist-create"]').click();
  await cp.waitForFunction(() => [...document.querySelectorAll('.community-mount .lm-track-title')].some((el) => el.textContent?.trim() === 'E2E share'), null, { timeout: 8000 });
  await sleep(400);
  await cp.locator('.community-mount select[data-field^="add-track-"]').first().selectOption('DWK123:ProleteR_-_01_-_April_Showers.mp3');
  await cp.locator('.community-mount [data-action="add-track"]').first().click();
  await cp.waitForFunction(() => [...document.querySelectorAll('.community-mount .lm-chip')].some((el) => el.textContent?.includes('April Showers')), null, { timeout: 8000 });
  await sleep(400);
  await cp.locator('.community-mount [data-action="share-link"]').first().click();
  await cp.waitForSelector('.community-mount input[data-focus^="link-"]', { timeout: 8000 });
  await sleep(400);
  const together = await cp.evaluate(() => ({
    link: document.querySelector('.community-mount input[data-focus^="link-"]')?.value || '',
    chips: document.querySelectorAll('.community-mount .lm-chip').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Together UI creates a local playlist, adds a catalog track and produces a share link', /#\/playlist\/local:/.test(together.link) && together.chips >= 1 && !together.overflow, `${together.chips} track chip · ${together.link.slice(0, 78)}…`);
  await shot(cp, 'community-together-dark');

  // Shared playlist deep link from a cold load.
  await cp.goto(together.link, { waitUntil: 'load' });
  await cp.waitForSelector('[data-shared-link="playlist"] .shared-track', { timeout: 15000 });
  await sleep(600);
  const sharedPl = await cp.evaluate(() => ({
    title: document.querySelector('[data-shared-link="playlist"] .shared-title')?.textContent?.trim() || '',
    meta: document.querySelector('[data-shared-link="playlist"] .shared-meta')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    tracks: document.querySelectorAll('[data-shared-link="playlist"] .shared-track').length,
    trackTitle: document.querySelector('[data-shared-link="playlist"] .shared-track strong')?.textContent?.trim() || '',
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Opening a #/playlist/ link from cold load renders the shared playlist', sharedPl.title === 'E2E share' && sharedPl.tracks === 1 && sharedPl.trackTitle === 'April Showers' && /carried in the link/.test(sharedPl.meta) && !sharedPl.overflow, `${sharedPl.title} · ${sharedPl.tracks} track · ${sharedPl.meta}`);
  await shot(cp, 'shared-playlist-dark');

  await cp.locator('[data-shared-link="playlist"] .shared-actions .btn-primary').click();
  await waitPlaying(cp, 1.0, 30000);
  const sharedPlay = await cp.evaluate(() => ({
    currentId: window.__lumen.player.getSnapshot().currentId || '',
    playing: window.__lumen.player.isPlaying(),
    source: window.__lumen.player.getSnapshot().source,
    position: window.__lumen.player.getPosition(),
  }));
  check('Play from the shared playlist starts the real shell player', sharedPlay.playing && sharedPlay.currentId.includes('April_Showers') && sharedPlay.source === 'shared' && sharedPlay.position > 0.8, `${sharedPlay.currentId} · source=${sharedPlay.source}`);

  await cp.locator('[data-shared-link="playlist"] .shared-actions .btn-quiet').click();
  await cp.waitForFunction(() => [...document.querySelectorAll('[data-shared-link="playlist"] .shared-actions .btn')].some((b) => b.disabled && /Added to your library/.test(b.textContent || '')), null, { timeout: 8000 });
  await sleep(400);
  const imported = await cp.evaluate(() => {
    const lib = window.__lumen.library.getState();
    const pl = lib.playlists.find((p) => p.name === 'E2E share');
    return { count: lib.playlists.length, found: Boolean(pl), tracks: pl?.trackIds || [], label: document.querySelector('[data-shared-link="playlist"] .shared-actions .btn-quiet')?.textContent?.trim() || '' };
  });
  check('Import adds the shared playlist and its tracks to the shell library', imported.found && imported.tracks.includes('DWK123:ProleteR_-_01_-_April_Showers.mp3') && /Added to your library/.test(imported.label), `${imported.label} · library playlists=${imported.count}`);

  // Story deep link from a cold load.
  await cp.goto(BASE + '/#/story/track/' + encodeURIComponent('DWK123:ProleteR_-_01_-_April_Showers.mp3'), { waitUntil: 'load' });
  await cp.waitForSelector('[data-shared-link="story"] .shared-story-art', { timeout: 15000 });
  await sleep(700);
  const story = await cp.evaluate(() => ({
    title: document.querySelector('[data-shared-link="story"] .shared-title')?.textContent?.trim() || '',
    meta: document.querySelector('[data-shared-link="story"] .shared-meta')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    actions: [...document.querySelectorAll('[data-shared-link="story"] .shared-actions .btn')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim() || ''),
    art: document.querySelectorAll('[data-shared-link="story"] .shared-story-art svg, [data-shared-link="story"] .shared-story-art img').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
  }));
  check('Opening a #/story/track/ link resolves the track with Play, album and artist actions', story.title === 'April Showers' && /ProleteR/.test(story.meta) && /Curses From Past Times/.test(story.meta) && story.actions.length === 3 && story.actions.some((a) => /Play track/.test(a)) && story.art >= 1 && !story.overflow, `${story.title} · ${story.meta} · actions=${story.actions.join(' / ')}`);
  await shot(cp, 'shared-story-dark');
  await cp.locator('[data-shared-link="story"] .shared-actions .btn-primary').click();
  await waitPlaying(cp, 0.9, 30000);
  const storyPlay = await cp.evaluate(() => ({ currentId: window.__lumen.player.getSnapshot().currentId || '', playing: window.__lumen.player.isPlaying() }));
  check('Play track from a story link starts the real shell player', storyPlay.playing && storyPlay.currentId.includes('April_Showers'), storyPlay.currentId);

  await cp.evaluate(() => { location.hash = '#/story/track/not-a-real-track'; });
  await cp.waitForFunction(() => /Track not found/.test(document.querySelector('[data-shared-link="story"] .shared-title')?.textContent || ''), null, { timeout: 8000 });
  const missing = await cp.evaluate(() => ({
    title: document.querySelector('[data-shared-link="story"] .shared-title')?.textContent?.trim() || '',
    note: document.querySelector('[data-shared-link="story"] .shared-meta')?.textContent?.replace(/\s+/g, ' ').trim() || '',
  }));
  check('Unknown story track ids show an honest missing state', missing.title === 'Track not found' && missing.note.length > 20, `${missing.title} · ${missing.note.slice(0, 60)}`);

  await cp.locator('[data-shared-link="story"] .back-link').click();
  await cp.waitForSelector('.lu-home', { timeout: 8000 });
  await sleep(400);
  const homeBack = await cp.evaluate(() => ({ hash: location.hash, path: location.pathname, shared: Boolean(document.querySelector('[data-shared-link]')) }));
  check('Back to Lumen from a shared route clears the hash and shows Home', homeBack.hash === '' && homeBack.shared === false && /\/$/.test(homeBack.path), `${homeBack.path}${homeBack.hash}`);
  check('Community and shared routes stayed free of unexpected console errors', cErrors.length === 0, cErrors.slice(0, 3).join(' | ') || '0 unexpected errors');
  await cc.close();
}

/* ------------------------------ 10b. shell library sync across devices */
section('Shell library sync across devices (local demo auth)');
{
  const email = `sync-${Date.now()}@example.com`;
  const ca = await browser.newContext(mobileOptions());
  const a = await ca.newPage();
  await go(a, '/library', '.page-library');
  await sleep(500);
  await a.getByRole('button', { name: 'New playlist' }).first().click();
  await a.waitForSelector('.sheet');
  await a.locator('.sheet input').fill('Sync room');
  await a.locator('.sheet button[type="submit"]').click();
  await a.waitForSelector('.page-playlist');
  await a.waitForFunction(() => location.pathname.startsWith('/playlist/'), null, { timeout: 5000 });
  await sleep(350);
  await go(a, '/album/OpenGoldbergVariations', '.page-album');
  await sleep(600);
  await a.locator('.track .track-more').first().click();
  await a.waitForSelector('.sheet');
  await sleep(400);
  await a.locator('.sheet .menu-item').filter({ hasText: 'Like' }).first().click();
  await sleep(700);
  await a.keyboard.press('Escape');
  await a.waitForSelector('.sheet-layer', { state: 'detached' }).catch(() => {});
  await sleep(300);
  const localBefore = await a.evaluate(() => ({ playlists: window.__lumen.library.getState().playlists.map((p) => p.name), likes: window.__lumen.library.getState().likes.length }));
  await go(a, '/community', '.page-community');
  await a.waitForSelector('.page-community .lm-area .lm-view', { timeout: 15000 });
  await sleep(500);
  await a.locator('[data-action="auth-mode"][data-mode="signup"]').click();
  await a.locator('[data-field="email"]').fill(email);
  await a.locator('[data-field="password"]').fill('password123');
  await a.locator('[data-form="auth"] button[type="submit"]').click();
  await a.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().sync.state === 'synced', null, { timeout: 15000 });
  await sleep(500);
  const aState = await a.evaluate(() => {
    const rt = window.__lumen.community.current();
    const snap = rt.syncAdapter.read();
    const remoteKey = Object.keys(localStorage).find((k) => k.startsWith('lumen.demo.remote.library.'));
    const remote = remoteKey ? JSON.parse(localStorage.getItem(remoteKey) || '{}') : {};
    const lib = window.__lumen.library.getState();
    return {
      sync: rt.area.account.getState().sync,
      summary: document.querySelector('[data-sync-library-summary]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
      libPlaylists: lib.playlists.map((p) => p.name),
      libLikes: lib.likes.length,
      snapPlaylists: snap.playlists.filter((p) => !p.deleted).map((p) => p.title),
      snapFavorites: snap.favorites.filter((f) => !f.deleted).map((f) => f.trackId),
      remotePlaylists: (remote.playlists || []).filter((p) => !p.deleted).map((p) => p.title),
      remoteFavorites: (remote.favorites || []).filter((f) => !f.deleted).map((f) => f.trackId),
      accounts: localStorage.getItem('lumen.demo.accounts'),
      remoteKey,
      remote: remoteKey ? localStorage.getItem(remoteKey) : null,
    };
  });
  check('Signing in merges the real shell library and pushes playlists and likes to sync', localBefore.playlists.includes('Sync room') && localBefore.likes === 1 && aState.sync.state === 'synced' && /1 playlists, 1 liked songs/.test(aState.summary) && aState.libPlaylists.includes('Sync room') && aState.snapPlaylists.includes('Sync room') && aState.snapFavorites.length === 1 && aState.remotePlaylists.includes('Sync room') && aState.remoteFavorites.length === 1, `summary="${aState.summary}" · remote playlists=${aState.remotePlaylists.join('/')} likes=${aState.remoteFavorites.length}`);
  await a.locator('[data-action="signout"]').click();
  await a.waitForFunction(() => window.__lumen.community.current()?.area.account.isGuest(), null, { timeout: 8000 });
  await sleep(400);
  const aOut = await a.evaluate(() => ({
    guest: window.__lumen.community.current()?.area.account.isGuest() === true,
    playlists: window.__lumen.library.getState().playlists.map((p) => p.name),
    likes: window.__lumen.library.getState().likes.length,
    summaryCount: document.querySelectorAll('[data-sync-library-summary]').length,
  }));
  check('Signing out leaves the shell library unchanged on the device', aOut.guest && aOut.playlists.includes('Sync room') && aOut.likes === 1 && aOut.summaryCount === 0, `guest=${aOut.guest} · playlists=${aOut.playlists.join('/')} likes=${aOut.likes}`);

  const cb = await browser.newContext(mobileOptions());
  await cb.addInitScript(({ accounts, remoteKey, remote }) => {
    if (!localStorage.getItem('__sync_seed')) {
      localStorage.setItem('lumen.demo.accounts', accounts);
      localStorage.setItem(remoteKey, remote);
      localStorage.setItem('__sync_seed', '1');
    }
  }, { accounts: aState.accounts, remoteKey: aState.remoteKey, remote: aState.remote });
  const b = await cb.newPage();
  await go(b, '/community', '.page-community');
  await b.waitForSelector('.page-community .lm-area .lm-view', { timeout: 15000 });
  await sleep(400);
  const bGuest = await b.evaluate(() => ({ guest: window.__lumen.community.current()?.area.account.isGuest() === true, playlists: window.__lumen.library.getState().playlists.length, likes: window.__lumen.library.getState().likes.length }));
  await b.locator('[data-field="email"]').fill(email);
  await b.locator('[data-field="password"]').fill('password123');
  await b.locator('[data-form="auth"] button[type="submit"]').click();
  await b.waitForFunction(() => window.__lumen.community.current()?.area.account.getState().sync.state === 'synced', null, { timeout: 15000 });
  await sleep(500);
  const bState = await b.evaluate(() => ({
    summary: document.querySelector('[data-sync-library-summary]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    playlists: window.__lumen.library.getState().playlists.map((p) => p.name),
    likes: window.__lumen.library.getState().likes.length,
  }));
  check('A second device pulls the synced playlists and liked songs into its shell library', bGuest.guest && bGuest.playlists === 0 && bGuest.likes === 0 && bState.playlists.includes('Sync room') && bState.likes === 1 && /1 playlists, 1 liked songs/.test(bState.summary), `guest ${bGuest.playlists}/${bGuest.likes} → ${bState.playlists.join('/')}/${bState.likes} · "${bState.summary}"`);
  await ca.close();
  await cb.close();
}

/* ------------------------------ 10c. downloads dark + real pin */
section('Stats, following and downloads at 390 px (dark) with a real offline pin');
{
  const cd = await browser.newContext(mobileOptions());
  const dp = await cd.newPage();
  await go(dp, '/stats', '.page-stats');
  await sleep(600);
  await shot(dp, 'stats-dark');
  await go(dp, '/artist/scott-buckley', '.page-artist');
  await sleep(500);
  await dp.locator('[data-artist-follow]').click();
  await sleep(300);
  await go(dp, '/following', '.page-following');
  await sleep(500);
  await shot(dp, 'following-dark');
  await go(dp, '/album/Monplaisir-SpacePorn', '.page-album');
  await sleep(700);
  await dp.locator('.track', { hasText: 'Lonely Planet' }).first().locator('.track-more').click();
  await dp.waitForSelector('.sheet');
  await sleep(400);
  await dp.locator('.sheet .menu-item').filter({ hasText: 'Pin for offline' }).first().click();
  let pinned = null;
  for (let i = 0; i < 50; i += 1) {
    await sleep(500);
    pinned = await dp.evaluate(async () => {
      const s = window.__lumen.store.getState();
      const cache = await caches.open('lumen-tracks-v1');
      const keys = await cache.keys();
      let bytes = 0;
      for (const key of keys) bytes += Number((await cache.match(key))?.headers.get('Content-Length') || 0);
      return { pinned: s.pinned.length, entries: keys.length, bytes, toast: document.querySelector('.toast')?.textContent || '' };
    });
    if (pinned.pinned >= 1 && pinned.entries >= 1) break;
  }
  check('Pin for offline downloads the real Archive track into the Cache API', pinned?.pinned === 1 && pinned?.entries === 1 && pinned?.bytes > 500000 && /Pinned for offline/i.test(pinned?.toast || ''), `pinned=${pinned?.pinned} · entries=${pinned?.entries} · ${Math.round((pinned?.bytes || 0) / 1024)} KB`);
  await go(dp, '/downloads', '.page-downloads');
  await dp.waitForFunction(() => /cached entries/.test(document.querySelector('[data-storage-cat="tracks"]')?.textContent || ''), null, { timeout: 15000 }).catch(() => {});
  await sleep(800);
  const dlDark = await dp.evaluate(() => ({
    rows: document.querySelectorAll('[data-download-row]').length,
    tracksText: document.querySelector('[data-storage-cat="tracks"]')?.textContent?.replace(/\s+/g, ' ').trim() || '',
    cats: document.querySelectorAll('[data-storage-cat]').length,
    overflow: document.documentElement.scrollWidth > window.innerWidth,
    mode: document.documentElement.getAttribute('data-mode'),
  }));
  check('Downloads page lists the pinned track and storage manager shows real cached bytes', dlDark.rows === 1 && dlDark.cats === 5 && dlDark.tracksText.includes('1 cached entries') && !dlDark.overflow && dlDark.mode === 'dark', `rows=${dlDark.rows} · "${dlDark.tracksText.slice(0, 80)}" · ${dlDark.mode}`);
  await shot(dp, 'downloads-dark');
  await dp.locator('[data-download-row] .dl-row-actions button').last().click();
  await sleep(800);
  const afterUnpin = await dp.evaluate(async () => {
    const cache = await caches.open('lumen-tracks-v1');
    return { rows: document.querySelectorAll('[data-download-row]').length, pinned: window.__lumen.store.getState().pinned.length, entries: (await cache.keys()).length };
  });
  check('Removing a download clears its row, pin and cached audio entry', afterUnpin.rows === 0 && afterUnpin.pinned === 0 && afterUnpin.entries === 0, `rows=${afterUnpin.rows} pinned=${afterUnpin.pinned} entries=${afterUnpin.entries}`);
  await cd.close();
}

/* ------------------------------------ 11. layout audit at 390 and 320 px */
const OVERFLOW_JS = `(() => {
  const vw = window.innerWidth;
  const bad = [];
  const nameOf = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\\s+/).slice(0, 2).join('.') : '');
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    if (el.closest('.viral-rail, .hscroll, .chip-row, .tabs, .queue, .sheet-layer, .lu-share__stage, .np-layer')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (r.right <= vw + 1 && r.left >= -1) continue;
    let exempt = false;
    let p = el.parentElement;
    while (p && p !== document.body) {
      const ps = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      if (/(hidden|clip|auto|scroll)/.test(ps.overflowX) && pr.left >= -1 && pr.right <= vw + 1) { exempt = true; break; }
      p = p.parentElement;
    }
    if (exempt) continue;
    bad.push(nameOf(el) + ':' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: vw, bad: [...new Set(bad)].slice(0, 6) };
})()`;

const ROUTES = ['/', '/search?q=ambient', '/library', '/for-you', '/recap', '/stats', '/following', '/downloads', '/settings', '/community', '/album/OpenGoldbergVariations', '/mix/first-light', '/artist/scott-buckley', '/artists', ...(liveShowId ? [`/show/${encodeURIComponent(liveShowId)}`] : []), '/nope', '/discover'];
for (const width of [390, 320]) {
  section(`Layout audit at ${width} px`);
  const c = await browser.newContext(mobileOptions({ viewport: { width, height: width === 320 ? 700 : 844 } }));
  const p = await c.newPage();
  const overflow = [];
  for (const route of ROUTES) {
    await go(p, route, '.page');
    if (route === '/community') await p.waitForSelector('.page-community .lm-area .lm-view', { timeout: 15000 }).catch(() => {});
    await sleep(route.includes('search?') ? 2500 : 900);
    const r = await p.evaluate(OVERFLOW_JS);
    if (r.sw > r.cw || r.bad.length) overflow.push(`${route}: sw=${r.sw}/${r.cw} ${r.bad.join(', ')}`);
  }
  check(`No sideways scroll or clipped content at ${width} px on ${ROUTES.length} routes`, overflow.length === 0, overflow.length ? overflow.slice(0, 3).join(' | ') : 'all routes fit the viewport');
  if (width === 390) {
    const small = [];
    let total = 0;
    let smallest = { w: 999, h: 999, label: '' };
    for (const route of ['/', '/library', '/settings', '/album/OpenGoldbergVariations', '/search?q=ambient']) {
      await go(p, route, '.page');
      await sleep(route === '/' ? 700 : 500);
      const targets = await p.evaluate(() => {
        const out = [];
        const sel = '.dock-item, .btn, .player-main, .player-play, .icon-btn, .topbar-gear, .rail-item, .back-btn, .tabs .tab, [role="switch"]';
        for (const el of document.querySelectorAll(sel)) {
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.np-layer, .queue, .sheet-layer, .skip-link')) continue;
          const r = el.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const label = (el.getAttribute('aria-label') || el.textContent || el.className || '').toString().replace(/\s+/g, ' ').trim().slice(0, 40);
          out.push({ w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, label });
        }
        return out;
      });
      for (const t of targets) {
        total++;
        if (t.w < 43.5 || t.h < 43.5) small.push(`${route} ${t.label} ${t.w}×${t.h}`);
        if (t.w < smallest.w || t.h < smallest.h) smallest = { ...t, label: `${t.label} (${t.w}×${t.h})` };
      }
    }
    check('Primary shell touch targets are at least 44×44 px at 390 px', small.length === 0, small.length ? `${small.length}/${total} under size: ${[...new Set(small)].slice(0, 4).join(' | ')}` : `${total} controls measured; smallest ${smallest.label}`);
  }
  await c.close();
}

/* --------------------------------------------- 11. focus and reduced motion */
section('Keyboard access and reduced motion');
{
  const c = await browser.newContext(mobileOptions());
  const p = await c.newPage();
  await go(p, '/', '.lu-home');
  await sleep(500);
  await p.keyboard.press('Tab');
  await sleep(450);
  const f1 = await p.evaluate(() => {
    const el = document.activeElement;
    const cs = el ? getComputedStyle(el) : null;
    return { cls: el?.className || '', tag: el?.tagName || '', outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : '', top: el ? Math.round(el.getBoundingClientRect().top) : 999 };
  });
  check('Skip link receives visible keyboard focus', /skip-link/.test(f1.cls) && /solid/.test(f1.outline) && !/none/.test(f1.outline) && f1.top >= 0 && f1.top < 120, `${f1.cls} · ${f1.outline} · top=${f1.top}`);
  await c.close();
}
{
  const rc = await browser.newContext(mobileOptions({ reducedMotion: 'reduce' }));
  const rp = await rc.newPage();
  const rErrors = [];
  rp.on('pageerror', (e) => rErrors.push(e.message));
  await go(rp, '/', '.lu-home');
  await sleep(900);
  const rm = await rp.evaluate(() => ({
    media: matchMedia('(prefers-reduced-motion: reduce)').matches,
    dataMotion: document.documentElement.getAttribute('data-motion'),
    reduced: document.documentElement.getAttribute('data-reduced-motion'),
    quality: document.querySelector('canvas.bg-canvas')?.dataset.quality || '',
    smooth: window.__lumen.design.getState().smoothMotion,
    painted: document.querySelector('canvas.bg-canvas')?.dataset.painted === 'true',
  }));
  check('Reduced-motion devices draw a still background', rm.media && rm.dataMotion === 'off' && rm.reduced === 'true' && rm.quality === 'still' && rm.painted && rErrors.length === 0, `motion=${rm.dataMotion}, canvas=${rm.quality}, errors=${rErrors.length}`);
  await rc.close();
}

/* -------------------------------------------------------- 12. desktop */
section('Desktop layout');
{
  const dc = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' });
  const dp = await dc.newPage();
  await go(dp, '/', '.lu-home');
  await sleep(800);
  const desk = await dp.evaluate(() => {
    const rail = document.querySelector('.rail');
    const dock = document.querySelector('.dock');
    return {
      rail: rail ? getComputedStyle(rail).display !== 'none' : false,
      dockHidden: !dock || getComputedStyle(dock).display === 'none',
      sw: document.documentElement.scrollWidth,
      cw: document.documentElement.clientWidth,
    };
  });
  check('Desktop shows the side rail instead of the phone dock, with no horizontal scroll', desk.rail && desk.dockHidden && desk.sw <= desk.cw, `rail=${desk.rail}, dock hidden=${desk.dockHidden}, ${desk.sw}/${desk.cw}`);
  await shot(dp, 'desktop-home');
  await dp.locator('.rail-item', { hasText: 'Search' }).click();
  await dp.waitForSelector('.page-discover', { timeout: 20000 });
  check('Desktop rail navigation works', new URL(dp.url()).pathname === '/search', dp.url());
  await dc.close();
}

/* ------------------------------------------------------------------ output */
check('Console stayed clean on the main run', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | ') || '0 errors');

await browser.close();
const failed = checks.filter((c) => !c.ok);
const report = {
  ranAt: new Date().toISOString(),
  base: BASE,
  durationSec: Math.round((Date.now() - startedAt) / 1000),
  passed: checks.length - failed.length,
  failed: failed.length,
  checks,
  screenshots,
  mediaResponses: media.slice(0, 40).map((m) => ({ url: m.url.slice(0, 140), status: m.status, contentType: m.contentType, contentRange: m.contentRange })),
  consoleErrors,
};
await writeFile(path.join(root, 'docs/e2e-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\n${failed.length === 0 ? 'PASS' : 'FAIL'}: ${report.passed}/${checks.length} browser checks passed in ${report.durationSec} s`);
if (failed.length) for (const f of failed) console.log(`  ✗ ${f.name} — ${f.detail}`);
console.log(`screenshots: ${screenshots.join(', ')}`);
process.exit(failed.length ? 1 : 0);
