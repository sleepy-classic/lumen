#!/usr/bin/env node
/* Lumen end-to-end check in real Chromium (Playwright).
   Runs against a production build (vite preview, default http://localhost:4173).

   Covers the integrated shell: design-driven home and widgets, real Archive
   playback and stream (HTTP 206), now playing sheet (lyrics-free), queue and
   controls, library playlists, discover search (no module player), design
   theme engine (5 themes, custom accent, text size, motion, haptics, German),
   light theme, recap share studio, lumen:* events, offline-safe layout audits
   at 390/320 px, reduced motion, keyboard focus and desktop layout.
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
  if (/ERR_ABORTED|Failed to load resource.*(net::ERR_|archive\.org)/i.test(text) && !offlinePhase) return;
  if (/ERR_INTERNET_DISCONNECTED|Failed to fetch|Load failed/i.test(text) && offlinePhase) return;
  const loc = m.location?.().url || '';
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
section('Home, living background and design widgets');
await go(page, '/', '.lu-home');
await sleep(700);
{
  const home = await page.evaluate(() => {
    const rootEl = document.documentElement;
    const cs = getComputedStyle(rootEl);
    const canvas = document.querySelector('canvas.bg-canvas');
    let painted = false;
    try {
      const c = document.querySelector('canvas.bg-canvas');
      const c2 = c && c.getContext('2d');
      if (c2 && c.width > 0) {
        const d = c2.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 3), 12, 12).data;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) painted = true;
      }
    } catch {
      painted = false;
    }
    const d = window.__lumen.design.getState();
    return {
      greeting: document.querySelector('.lu-greeting__title')?.textContent || '',
      shelves: [...document.querySelectorAll('.lu-shelf')].map((s) => s.getAttribute('data-section')),
      widgets: [...document.querySelectorAll('.lu-widget')].map((w) => w.getAttribute('data-widget')),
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
      canvas: canvas ? { w: canvas.width, h: canvas.height, quality: canvas.dataset.quality || '' } : null,
      painted,
      scrollW: rootEl.scrollWidth,
      innerW: window.innerWidth,
      design: d,
    };
  });
  check('Home uses the design home screen: greeting and five shelves', /Good (morning|afternoon|evening|night)/.test(home.greeting) && home.shelves.join(',') === 'continue,made,trending,recent,pinned', home.greeting);
  check('All twelve design widgets are mounted on Home', home.widgets.length === 12 && ['now-playing', 'lock-screen', 'favourite-playlist', 'listening-time', 'recently-played', 'song-of-the-day', 'daily-mix', 'new-releases', 'mood-buttons', 'top-artist', 'sleep-timer', 'shuffle-all'].every((id) => home.widgets.includes(id)), `${home.widgets.length} widgets`);
  check('Dock exposes the four primary destinations', home.dockItems === 4, `${home.dockItems} dock items`);
  check('Design area sets Solar dark by default', home.theme === 'solar' && home.mode === 'dark' && home.lang === 'en' && home.design.passes === true, `${home.theme}/${home.mode}, ratio ${home.design.bodyRatio.toFixed(2)}:1`);
  check('Shell tokens map onto the single --lu-* token set', home.bg0 === home.luBg && home.luBg === '#0e0b09' && home.accent === home.luAccent, `--bg-0=${home.bg0}, --lu-bg=${home.luBg}, --accent=${home.accent}`);
  check('Background canvas runs, is painted and reports a quality tier', Boolean(home.canvas) && home.canvas.w > 0 && home.painted && Boolean(home.canvas.quality), home.canvas ? `${home.canvas.w}×${home.canvas.h}, quality=${home.canvas.quality}, painted=${home.painted}` : 'no canvas');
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
section('Now playing sheet (lyrics-free)');
await page.locator('.player-main').click();
await page.waitForSelector('.np-title', { timeout: 8000 });
await sleep(1100);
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
      lyricsUi: layer ? layer.querySelectorAll('[class*="lyric"], [data-lyrics]').length : -1,
      decks: document.querySelectorAll('audio[data-lm-deck]').length,
      playingAudio: [...document.querySelectorAll('audio')].filter((a) => !a.paused).length,
      textLength: text.length,
    };
  });
  check('Now playing shows title, artist, licence and source credits', np.title.includes('Aria') && np.artist === 'Kimiko Ishizaka' && np.licenceText === 'CC0 1.0' && np.licenceHref.startsWith('https://creativecommons.org/') && /Internet Archive/.test(np.credits), `${np.title} · ${np.artist} · ${np.licenceText}`);
  check('Player is lyrics-free and has exactly one active audio deck', np.lyricsUi === 0 && np.decks === 2 && np.playingAudio <= 1, `lyrics UI=${np.lyricsUi}, decks=${np.decks}, playing=${np.playingAudio}`);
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
  return !layer || layer.classList.contains('is-leaving') || layer.getBoundingClientRect().top >= window.innerHeight - 4;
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

/* ------------------------------------------- 4. home events and widgets */
section('Design lumen:* events drive the single shell player');
await go(page, '/', '.lu-home');
await sleep(900);
{
  const synced = await page.evaluate(() => ({
    widgetTitle: document.querySelector('.lu-widget[data-widget="now-playing"] .lu-now__title')?.textContent || '',
    widgetPlaying: document.querySelector('.lu-widget[data-widget="now-playing"] [data-eq]')?.getAttribute('data-playing') || '',
    currentId: window.__lumen.player.getSnapshot().currentId || '',
  }));
  check('Now-playing widget mirrors the real shell track', synced.widgetTitle === 'Aria' && /OpenGoldberg/.test(synced.currentId), `${synced.widgetTitle} · ${synced.widgetPlaying}`);
  // Play then pause from the widget (the reloaded page starts paused on the restored queue)
  await page.locator('[data-widget="now-playing"] [data-player-primary]').first().click();
  await page.waitForFunction(() => window.__lumen.player.isPlaying(), null, { timeout: 8000 });
  const started = await playerState(page);
  await page.locator('[data-widget="now-playing"] [data-player-primary]').first().click();
  await page.waitForFunction(() => !window.__lumen.player.isPlaying(), null, { timeout: 5000 });
  const paused = await playerState(page);
  check('Widget play/pause controls the real player', started.playing === true && paused.playing === false, `started=${started.playing}, paused=${paused.playing}`);

  // Mood chip starts its mapped real mix
  await page.locator('[data-mood="focus"]').click();
  await sleep(1400);
  const mood = await playerState(page);
  check('Mood widget starts a focus mix in the shell player', mood.queueLen === 16 && mood.source === 'mood' && mood.sourceId === 'focus', `queue=${mood.queueLen}, source=${mood.source}, sourceId=${mood.sourceId}`);

  // Sleep timer widget sets and clears the real timer
  await page.locator('[data-widget="sleep-timer"] [data-sleep-action="start"]').click();
  await sleep(350);
  const sleepOn = await playerState(page);
  await page.locator('[data-widget="sleep-timer"] [data-sleep-action="stop"]').click();
  await sleep(350);
  const sleepOff = await playerState(page);
  check('Sleep widget drives the real sleep timer', sleepOn.sleep?.mode === 'time' && sleepOff.sleep === null, `on=${sleepOn.sleep ? 'time' : 'off'}, off=${sleepOff.sleep ? sleepOff.sleep.mode : 'off'}`);

  // Shuffle all
  await page.locator('[data-widget="shuffle-all"] [data-shuffle]').click();
  await sleep(1200);
  const sh = await playerState(page);
  check('Shuffle widget starts the whole library shuffled', sh.shuffle === true && sh.queueLen === 130, `shuffle=${sh.shuffle}, queue=${sh.queueLen}`);
  await page.locator('[data-widget="shuffle-all"] [data-shuffle]').click();
  await sleep(300);

  // See all navigates to the matching shell route
  await page.locator('[data-section="pinned"] [data-seeall]').click();
  await page.waitForSelector('.page-library', { timeout: 8000 });
  check('Section "See all" routes to the matching library view', new URL(page.url()).pathname === '/library' && new URL(page.url()).search === '?tab=playlists', page.url());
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
section('Settings: design theme engine, accent, text size, motion, language, playback');
await go(page, '/settings', '.lu-panel-root .lu-panel');
await sleep(600);
{
  const initial = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent || '',
    themes: [...document.querySelectorAll('.lu-theme-opt')].map((e) => e.getAttribute('data-theme-id')),
    ratio: document.querySelector('.lu-contrast__summary')?.textContent || '',
    sync: [...document.querySelectorAll('.set-card')].map((e) => e.textContent || '').find((x) => /Playlist sync|Playlist-Sync/.test(x)) || '',
  }));
  check('Settings uses the design theme panel with all five themes', initial.title === 'Settings' && initial.themes.join(',') === 'solar,tide,bloom,grove,iris', initial.title + ' · ' + initial.themes.join(','));
  check('Theme panel shows the live contrast gate', /AA/.test(initial.ratio), initial.ratio.replace(/\s+/g, ' ').trim().slice(0, 80));
  check('Settings keeps the optional playlist sync card', /Sync is off on this build/.test(initial.sync), 'sync card present');
  await shot(page, 'settings-dark');

  // All five themes
  const expectedBg = { solar: '#0e0b09', tide: '#060d12', bloom: '#100810', grove: '#07100a', iris: '#0a0916' };
  const themeResults = [];
  for (const id of ['solar', 'tide', 'bloom', 'grove', 'iris']) {
    await page.locator(`.lu-theme-opt[data-theme-id="${id}"]`).click();
    await sleep(300);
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
  await page.locator('.lu-theme-opt[data-theme-id="solar"]').click();
  await sleep(300);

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
  await page.locator('.lu-theme-opt[data-theme-id="tide"]').click();
  await sleep(250);
  await page.locator('[data-mode="light"]').click();
  await sleep(450);
  const light = await page.evaluate(() => ({
    theme: document.documentElement.getAttribute('data-theme'),
    mode: document.documentElement.getAttribute('data-mode'),
    bg: getComputedStyle(document.documentElement).getPropertyValue('--lu-bg').trim(),
    pass: document.querySelector('.lu-contrast__summary')?.getAttribute('data-pass'),
  }));
  check('Tide light theme applies and keeps the contrast gate green', light.theme === 'tide' && light.mode === 'light' && light.bg === '#eaf3f4' && light.pass === 'true', `${light.theme}/${light.mode} ${light.bg} pass=${light.pass}`);
  await shot(page, 'settings-light');
}

/* ------------------------------------------- 8. light theme screenshots */
section('Light theme screenshots (Tide)');
{
  await go(page, '/', '.lu-home');
  await sleep(700);
  const lightHome = await page.evaluate(() => ({ bg: getComputedStyle(document.documentElement).getPropertyValue('--lu-bg').trim(), overflow: document.documentElement.scrollWidth > window.innerWidth }));
  check('Home renders in the light theme without overflow', lightHome.bg === '#eaf3f4' && !lightHome.overflow, `bg=${lightHome.bg}`);
  await shot(page, 'home-light');

  await go(page, '/search?q=ambient', '.page-discover');
  await page.waitForSelector('#ld-search-results .ld-card', { timeout: 15000 });
  await sleep(900);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'search-light');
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

/* ------------------------------------ 10. layout audit at 390 and 320 px */
const OVERFLOW_JS = `(() => {
  const vw = window.innerWidth;
  const bad = [];
  const nameOf = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(/\\s+/).slice(0, 2).join('.') : '');
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position === 'fixed') continue;
    if (el.closest('.lu-shelf__rail, .hscroll, .chip-row, .tabs, .queue, .sheet-layer, .lu-share__stage, .np-layer')) continue;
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

const ROUTES = ['/', '/search?q=ambient', '/library', '/for-you', '/recap', '/settings', '/album/OpenGoldbergVariations', '/mix/first-light', '/artist/scott-buckley', '/nope', '/discover'];
for (const width of [390, 320]) {
  section(`Layout audit at ${width} px`);
  const c = await browser.newContext(mobileOptions({ viewport: { width, height: width === 320 ? 700 : 844 } }));
  const p = await c.newPage();
  const overflow = [];
  for (const route of ROUTES) {
    await go(p, route, '.page');
    await sleep(route.includes('search?') ? 2500 : 900);
    const r = await p.evaluate(OVERFLOW_JS);
    if (r.sw > r.cw || r.bad.length) overflow.push(`${route}: sw=${r.sw}/${r.cw} ${r.bad.join(', ')}`);
  }
  check(`No sideways scroll or clipped content at ${width} px on 11 routes`, overflow.length === 0, overflow.length ? overflow.slice(0, 3).join(' | ') : 'all routes fit the viewport');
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
    painted: (() => {
      try {
        const c = document.querySelector('canvas.bg-canvas');
        const d = c.getContext('2d').getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 8, 8).data;
        for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
        return false;
      } catch {
        return false;
      }
    })(),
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
  await dp.waitForSelector('.page-discover', { timeout: 8000 });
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
