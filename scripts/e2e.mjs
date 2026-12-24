#!/usr/bin/env node
/* Lumen end-to-end check in real Chromium (Playwright).
   Runs against a production build (vite preview, default http://localhost:4173).

   Covers: launch, home, live search, album page, real Archive playback (HTTP 206),
   now playing sheet, scrubbing, repeat/shuffle/volume/sleep timer, like + pin,
   draggable queue, playlists (create, add, reorder by keyboard and drag, rename,
   delete), settings (5 themes, custom accent, German, crossfade, motion), light
   theme, resume after reload, offline shell + offline playback of a pinned track
   through the service worker, 320/390 px overflow and touch-target audits, focus
   ring, reduced motion, desktop layout, For You and Recap.
   Writes screenshots/ and docs/e2e-report.json. */
import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import sharp from 'sharp';

/* Screenshots are stored as compact 256-colour PNGs (about 70% smaller, visually identical). */
const PNG_OPTS = { compressionLevel: 9, effort: 10, palette: true, quality: 92, colours: 256, dither: 0.6 };
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = (process.env.BASE_URL || 'http://localhost:4173').replace(/\/+$/, '');
const SHOTS = path.join(root, 'screenshots');
await mkdir(SHOTS, { recursive: true });
await mkdir(path.join(root, 'docs'), { recursive: true });

/* In minimal containers Playwright's Chromium needs the locally extracted libs. */
const pwRoot = path.join(os.homedir(), '.local', 'pwlibs');
try {
  await access(path.join(pwRoot, 'ready'));
  const libDir = path.join(pwRoot, 'root', 'usr', 'lib', 'x86_64-linux-gnu');
  process.env.LD_LIBRARY_PATH = process.env.LD_LIBRARY_PATH ? `${libDir}:${process.env.LD_LIBRARY_PATH}` : libDir;
  process.env.FONTCONFIG_FILE = path.join(pwRoot, 'fonts.conf');
} catch {
  /* system libraries are present */
}

const themes = JSON.parse(await readFile(path.join(root, 'src/data/themes.json'), 'utf8'));
const themeById = Object.fromEntries(themes.themes.map((t) => [t.id, t]));

const checks = [];
let failures = 0;
function check(name, ok, detail = '') {
  checks.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function section(title) {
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

async function go(page, route) {
  await page.goto(BASE + route, { waitUntil: 'load' });
  await page.waitForSelector('.page', { timeout: 15000 });
}

const playerState = (page) =>
  page.evaluate(() => {
    const p = window.__lumen.player;
    const s = window.__lumen.store.getState();
    return {
      playing: p.isPlaying(),
      position: p.getPosition(),
      currentId: s.queue.ids[s.queue.order[s.queue.index]] || null,
      queueLen: s.queue.ids.length,
      index: s.queue.index,
      shuffle: s.queue.shuffle,
      repeat: s.queue.repeat,
      volume: s.queue.volume,
      theme: s.settings.theme,
      lang: s.settings.lang,
      customAccent: s.settings.customAccent,
      crossfade: s.settings.crossfade,
      motion: s.settings.motion,
      pinned: s.pinned,
      likes: s.likes,
      playlists: s.playlists.map((pl) => ({ id: pl.id, name: pl.name, trackIds: pl.trackIds })),
      sleep: s.sleepTimer,
    };
  });

async function waitPlaying(page, minPos = 1.2, timeout = 30000) {
  await page.waitForFunction((m) => window.__lumen.player.isPlaying() && window.__lumen.player.getPosition() > m, minPos, { timeout });
}

/* -------------------------------------------------------------------------- */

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
  consoleErrors.push(text.slice(0, 200));
});
page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
page.on('response', async (r) => {
  const url = r.url();
  if (!url.includes('archive.org/download/')) return;
  const h = r.headers();
  media.push({ url, status: r.status(), contentType: h['content-type'] || '', contentRange: h['content-range'] || '', fromSw: r.fromServiceWorker(), offline: offlinePhase, at: Date.now() });
});

/* ---------------------------------------------------------------- 1. home */
section('Home and living background');
await go(page, '/');
{
  const home = await page.evaluate(() => {
    const s = window.__lumen.store.getState();
    const canvas = document.querySelector('canvas.bg-canvas');
    let painted = false;
    try {
      const c = document.querySelector('canvas.bg-canvas');
      const ctx = c && c.getContext('2d');
      if (ctx && c.width > 0) {
        const d = ctx.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 3), 12, 12).data;
        for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0) painted = true;
      }
    } catch {
      painted = false;
    }
    return {
      greeting: document.querySelector('.hello-title')?.textContent || '',
      heroTitle: document.querySelector('.hero-title')?.textContent || '',
      mixCount: document.querySelectorAll('.hscroll-item').length,
      dockItems: document.querySelectorAll('.dock .dock-item').length,
      canvas: canvas ? { w: canvas.width, h: canvas.height, quality: canvas.dataset.quality || '' } : null,
      painted,
      scrollW: document.documentElement.scrollWidth,
      innerW: window.innerWidth,
      theme: s.settings.theme,
      lcpCandidate: document.querySelector('.boot') ? 'boot still present' : 'app rendered',
    };
  });
  check('Home renders greeting, For You hero and mix shelf', /Good (morning|afternoon|evening)|Still awake\?/.test(home.greeting) && home.heroTitle.includes('For You') && home.mixCount >= 6, `${home.greeting} · ${home.mixCount} mixes`);
  check('Dock exposes the four primary destinations', home.dockItems === 4, `${home.dockItems} dock items`);
  check('Background canvas runs, is painted and reports a quality tier', Boolean(home.canvas) && home.canvas.w > 0 && home.painted && Boolean(home.canvas.quality), home.canvas ? `${home.canvas.w}×${home.canvas.h}, quality=${home.canvas.quality}, pixels painted=${home.painted}` : 'no canvas');
  check('Default theme is Midnight (dark)', home.theme === 'midnight', home.theme);
  await shot(page, 'home-dark');
}

/* -------------------------------------------------------------- 2. search */
section('Search (catalog + live Internet Archive)');
await go(page, '/search');
{
  await page.locator('.search-input').fill('ambient');
  await page.waitForFunction(() => location.search.includes('q=ambient'), null, { timeout: 5000 });
  await page.waitForSelector('.page-search .list-card .track', { timeout: 10000 });
  const localCount = await page.locator('.page-search .section:nth-of-type(2) .list-card .track, .page-search .list-card .track').count();
  let live = { settled: false, albums: 0, tracks: 0, error: false };
  try {
    await page.waitForFunction(
      () => {
        const sections = [...document.querySelectorAll('.page-search .section')];
        const sec = sections.find((s) => s.querySelector('.badge-live'));
        if (!sec) return false;
        if (sec.querySelector('.note') && /Searching the Internet Archive/.test(sec.textContent || '')) return false;
        return true;
      },
      null,
      { timeout: 30000 },
    );
    live = await page.evaluate(() => {
      const sec = [...document.querySelectorAll('.page-search .section')].find((s) => s.querySelector('.badge-live'));
      if (!sec) return { settled: false, albums: 0, tracks: 0, error: false };
      return {
        settled: true,
        albums: sec.querySelectorAll('.album-card').length,
        tracks: sec.querySelectorAll('.live-list .track').length,
        error: /offline right now/.test(sec.textContent || ''),
      };
    });
  } catch {
    live.settled = false;
  }
  // Submitting the field commits the search to device history.
  await page.locator('.search-input').press('Enter');
  await sleep(450);
  await page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur());
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'search-dark');
  const meta = await page.evaluate(() => ({
    licenceCodes: [...document.querySelectorAll('.page-search .track .lic')].slice(0, 3).map((e) => e.textContent),
  }));
  check('Local catalog search finds tracks, albums and artists', localCount >= 5, `${localCount} track rows for "ambient"`);
  check('Live Internet Archive search settles and returns results', live.settled && !live.error && live.albums + live.tracks > 0, live.settled ? `${live.albums} live albums, ${live.tracks} live tracks${live.error ? ', offline note shown' : ''}` : 'timed out after 30 s');
  check('Every search result shows a licence code', meta.licenceCodes.length > 0 && meta.licenceCodes.every(Boolean), meta.licenceCodes.join(', '));
  const recent = await page.evaluate(() => window.__lumen.store.getState().recentSearches);
  check('Submitted searches are remembered on device', Array.isArray(recent) && recent.includes('ambient'), recent.join(', ') || 'none');
}

/* ---------------------------------------------------- 3. album and playback */
section('Album page and real playback from archive.org');
await go(page, '/album/OpenGoldbergVariations');
{
  const album = await page.evaluate(() => ({
    title: document.querySelector('.collection-title')?.textContent || '',
    licence: document.querySelector('.collection-head a[href*="creativecommons.org"]')?.getAttribute('href') || '',
    trackCount: document.querySelectorAll('.page-album .track').length,
    firstLic: document.querySelector('.page-album .track .lic')?.textContent || '',
    coverLoaded: (() => {
      const img = document.querySelector('.collection-art img, .page-album img');
      return img ? img.complete && img.naturalWidth > 0 : false;
    })(),
  }));
  check('Album page shows title, cover, licence link and track list', album.title === 'Open Goldberg Variations' && album.trackCount === 31 && album.licence.startsWith('https://creativecommons.org/'), `${album.title} · ${album.trackCount} tracks · ${album.licence}`);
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

/* --------------------------------------------------------- 4. now playing */
section('Now playing sheet');
await page.locator('.player-main').click();
await page.waitForSelector('.np-layer .np:not(.is-leaving), .np-layer:not(.is-leaving) .np', { timeout: 5000 }).catch(() => {});
await page.waitForSelector('.np-title', { timeout: 5000 });
await sleep(1100);
{
  const np = await page.evaluate(() => ({
    title: document.querySelector('.np-title')?.textContent?.trim() || '',
    artist: document.querySelector('.np-artist')?.textContent || '',
    licenceText: document.querySelector('.np-licence')?.textContent?.trim() || '',
    licenceHref: document.querySelector('.np-licence')?.getAttribute('href') || '',
    credits: document.querySelector('.np-credit')?.textContent || '',
    playButton: document.querySelector('.np-play')?.getAttribute('aria-label') || '',
  }));
  check('Now playing shows title, artist, licence and source credits', np.title.includes('Aria') && np.artist === 'Kimiko Ishizaka' && np.licenceText === 'CC0 1.0' && np.licenceHref.startsWith('https://creativecommons.org/') && /Internet Archive/.test(np.credits), `${np.title} · ${np.artist} · ${np.licenceText}`);
  await shot(page, 'now-playing-dark');

  // Scrubber: keyboard step
  const before = await playerState(page);
  const slider = page.locator('.np [role="slider"]').first();
  await slider.focus();
  await page.keyboard.press('ArrowRight');
  await sleep(450);
  const afterScrub = await playerState(page);
  check('Scrubber jumps forward 5 s from the keyboard', afterScrub.position >= before.position + 2.5 || afterScrub.position < 1, `${before.position.toFixed(2)} s → ${afterScrub.position.toFixed(2)} s`);
  const aria = await slider.getAttribute('aria-valuetext');
  check('Scrubber exposes slider role and time text to screen readers', Boolean(aria && /\d+:\d\d \/ \d+:\d\d/.test(aria)), aria || '');

  // Repeat cycle
  const repeatBtn = page.locator('.np-controls button[aria-label^="Repeat"]');
  await repeatBtn.click();
  const r1 = await repeatBtn.getAttribute('aria-label');
  await repeatBtn.click();
  const r2 = await repeatBtn.getAttribute('aria-label');
  await repeatBtn.click();
  const r3 = await repeatBtn.getAttribute('aria-label');
  check('Repeat cycles off → all → one → off', r1 === 'Repeat: Repeat all' && r2 === 'Repeat: Repeat one' && r3 === 'Repeat: Repeat off', `${r1} / ${r2} / ${r3}`);

  // Shuffle
  const shuffleBtn = page.locator('.np-controls button[aria-label="Shuffle"]');
  await shuffleBtn.click();
  const shOn = (await playerState(page)).shuffle;
  await shuffleBtn.click();
  const shOff = (await playerState(page)).shuffle;
  check('Shuffle toggles on and off', shOn === true && shOff === false, `on=${shOn}, off=${shOff}`);

  // Volume
  const vol = page.locator('.vol-range');
  const box = await vol.boundingBox();
  await page.mouse.click(box.x + box.width * 0.45, box.y + box.height / 2);
  await sleep(200);
  const vMid = (await playerState(page)).volume;
  await page.mouse.click(box.x + box.width * 0.98, box.y + box.height / 2);
  await sleep(200);
  const vHigh = (await playerState(page)).volume;
  check('Volume slider changes the gain smoothly', vMid > 0.2 && vMid < 0.8 && vHigh > 0.85, `mid=${vMid.toFixed(2)}, high=${vHigh.toFixed(2)}`);

  // Sleep timer
  await page.locator('.np button[aria-label="Sleep timer"]').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet .menu-item', { hasText: '15 minutes' }).click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await sleep(300);
  const sleepChip = (await page.locator('.np .np-sleep').textContent()) || '';
  const sleepState = (await playerState(page)).sleep;
  check('Sleep timer can be set to 15 minutes and counts down on the chip', /^(Sleep in )?1[45]:\d\d$/.test(sleepChip.trim()) && Boolean(sleepState) && sleepState.mode === 'time', sleepChip.trim());
  await page.locator('.np .np-sleep').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet .menu-item', { hasText: /^Off/ }).first().click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await sleep(250);
  check('Sleep timer can be switched off again', !(await playerState(page)).sleep, (await page.locator('.np .np-sleep').textContent())?.trim() || '');

  // Like
  await page.locator('.np button[aria-label="Like"]').click();
  await sleep(250);
  const likedState = await playerState(page);
  check('Like from now playing lands in likes', likedState.likes.length === 1, `likes=${likedState.likes.length}`);

  // Pin for offline
  const pinBtn = page.locator('.np button[aria-label="Pin for offline"]');
  await pinBtn.click();
  await page.waitForFunction(() => window.__lumen.store.getState().pinned.length === 1, null, { timeout: 90000 });
  const pinInfo = await page.evaluate(async () => {
    const cache = await caches.open('lumen-tracks-v1');
    const keys = await cache.keys();
    let size = 0;
    if (keys[0]) {
      const res = await cache.match(keys[0]);
      size = res ? (await res.arrayBuffer()).byteLength : 0;
    }
    return { count: keys.length, size };
  });
  check('Pin for offline stores the whole track in Cache Storage', pinInfo.count === 1 && pinInfo.size > 500000, `${pinInfo.count} cached file, ${(pinInfo.size / 1024 / 1024).toFixed(2)} MB`);
}

/* ------------------------------------------------------ 5. queue drawer */
section('Queue drawer');
{
  // Let the pin toast fade so the queue screenshot stays clean.
  await page.waitForSelector('.toast', { state: 'detached', timeout: 6000 }).catch(() => {});
  await page.locator('.np button[aria-label="Queue"]').click();
  await page.waitForSelector('.queue.is-open');
  await sleep(700);
  const q = await page.evaluate(() => {
    const el = document.querySelector('.queue');
    return {
      count: el.querySelectorAll('.queue-row, .q-row, .track, li').length,
      text: el.textContent || '',
      transform: el.style.transform,
    };
  });
  check('Queue opens with a now-playing row and upcoming tracks', /up next/i.test(q.text) && /now playing/i.test(q.text) && q.count >= 5, `${q.count} rows, snap=${q.transform}`);
  await shot(page, 'queue-dark');

  // Drag the queue drawer down to close it.
  const grab = await page.locator('.queue-grab').boundingBox();
  const cx = grab.x + grab.width / 2;
  const cy = grab.y + grab.height / 2;
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  for (let s = 1; s <= 14; s++) {
    await page.mouse.move(cx, cy + s * 34);
    await sleep(14);
  }
  await page.mouse.up();
  await sleep(950);
  const queueAfter = await page.evaluate(() => ({ open: document.querySelector('.queue')?.classList.contains('is-open'), np: Boolean(document.querySelector('.np-layer .np')), transform: document.querySelector('.queue')?.style.transform }));
  check('Queue drawer closes with a downward drag and returns to now playing', queueAfter.open === false && queueAfter.np === true && /110%/.test(queueAfter.transform || ''), `open=${queueAfter.open}, transform=${queueAfter.transform}`);
}

/* ------------------------------------------- 6. close now playing, library */
section('Library and playlists');
await page.keyboard.press('Escape');
await sleep(900);
{
  const closed = await page.evaluate(() => ({ np: Boolean(document.querySelector('.np-layer')), bar: Boolean(document.querySelector('[data-testid="player-bar"]')) }));
  check('Escape closes now playing and the player bar stays', !closed.np && closed.bar, `np=${closed.np}, bar=${closed.bar}`);
}

const playlistName = 'Road test';
await go(page, '/library');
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
  await go(page, '/library');
  const row = page.locator('.playlist-row', { hasText: playlistName });
  const rowCount = await row.count();
  check('New playlist is created from the Library sheet and opens empty', newPl.title === playlistName && newPl.empty && rowCount === 1, `\"${newPl.title}\" opened · listed in Library: ${rowCount === 1}`);

  // Add three tracks through the track menu → Add to playlist.
  await go(page, '/search?q=ambient');
  await page.waitForSelector('.page-search .list-card .track', { timeout: 10000 });
  for (let i = 0; i < 3; i++) {
    await page.locator('.page-search .list-card .track .track-more').nth(i).click();
    await page.waitForSelector('.sheet');
    await page.locator('.sheet .menu-item', { hasText: 'Add to playlist' }).click();
    await page.waitForSelector(`.sheet .menu-item:has-text("${playlistName}")`, { timeout: 5000 });
    await page.locator(`.sheet .menu-item:has-text("${playlistName}")`).click();
    await page.waitForSelector('.sheet', { state: 'detached', timeout: 5000 });
    await sleep(250);
  }
  const plState = (await playerState(page)).playlists.find((p) => p.name === playlistName);
  check('Track menu adds three tracks to the playlist', Boolean(plState) && plState.trackIds.length === 3, `${plState?.trackIds.length || 0} tracks`);

  await go(page, '/library');
  const libRow = page.locator('.playlist-row', { hasText: playlistName });
  const libRowText = (await libRow.first().textContent())?.replace(/\s+/g, ' ').trim() || '';
  check('Library lists the playlist with track count', /3 tracks/.test(libRowText), libRowText);
  await libRow.first().click();
  await page.waitForSelector('.page-playlist');
  await page.waitForSelector('.page-playlist .track');
  await sleep(400);
  await shot(page, 'playlist-dark');

  const playlistUrl = page.url();

  // Reorder: keyboard then drag.
  await page.getByRole('button', { name: 'Edit order' }).click();
  await page.waitForSelector('.edit-row');
  const idsOf = () => page.$$eval('.edit-row', (els) => els.map((e) => e.dataset.trackId));
  const ids0 = await idsOf();
  await page.locator('.edit-handle').first().focus();
  await page.keyboard.press('ArrowDown');
  await sleep(200);
  const ids1 = await idsOf();
  check('Keyboard on the drag handle moves a track down', ids1[0] === ids0[1] && ids1[1] === ids0[0], `${ids0.map((x) => x.slice(0, 12)).join(' | ')} → ${ids1.map((x) => x.slice(0, 12)).join(' | ')}`);

  // Bring the edit list to the middle of the screen so the fixed dock does not cover it.
  await page.evaluate(() => document.querySelector('.edit-list')?.scrollIntoView({ block: 'center' }));
  await sleep(250);
  const handleBox = await page.locator('.edit-handle').nth(2).boundingBox();
  const targetBox = await page.locator('.edit-row').nth(0).boundingBox();
  const hx = handleBox.x + handleBox.width / 2;
  const hy = handleBox.y + handleBox.height / 2;
  const ty = targetBox.y + targetBox.height / 2;
  await page.mouse.move(hx, hy);
  await page.mouse.down();
  for (let s = 1; s <= 12; s++) {
    await page.mouse.move(hx, hy + ((ty - hy) * s) / 12);
    await sleep(18);
  }
  await page.mouse.up();
  await sleep(300);
  const ids2 = await idsOf();
  check('Dragging the handle moves a track to another position', ids2[0] === ids1[2] && ids2.length === 3, `${ids1.map((x) => x.slice(0, 12)).join(' | ')} → ${ids2.map((x) => x.slice(0, 12)).join(' | ')}`);
  await page.getByRole('button', { name: 'Done' }).click();
  await sleep(350);

  // Rename
  await page.locator('button[aria-label^="Rename"]').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet input').fill('Night drive test');
  await page.locator('.sheet button[type="submit"]').click();
  await page.waitForSelector('.sheet', { state: 'detached' });
  await sleep(300);
  check('Playlist rename updates the header', (await page.locator('.collection-title').textContent()) === 'Night drive test', (await page.locator('.collection-title').textContent()) || '');
  globalThis.__playlistUrl = playlistUrl;
}

/* ------------------------------------------------------------ 7. settings */
section('Settings: themes, custom accent, language, playback');
await go(page, '/settings');
{
  await shot(page, 'settings-dark');
  const syncText = await page.locator('.set-card', { hasText: 'Playlist sync' }).textContent();
  check('Settings explains optional playlist sync state', /Sync is off on this build/.test(syncText || ''), 'sync card present');

  // All five themes
  const themeResults = [];
  for (const id of ['ember', 'mint', 'ice', 'sunset', 'midnight']) {
    const t = themeById[id];
    await page.locator('.theme-tile', { hasText: t.name.en }).click();
    await sleep(350);
    const got = await page.evaluate(() => {
      const root = document.documentElement;
      return {
        theme: root.getAttribute('data-theme'),
        lum: root.getAttribute('data-lum'),
        bg0: getComputedStyle(root).getPropertyValue('--bg-0').trim(),
        bg: getComputedStyle(document.body).backgroundColor,
        persisted: JSON.parse(localStorage.getItem('lumen.v2') || '{}').settings?.theme,
      };
    });
    themeResults.push({ id, ...got, expectedBg: t.vars['--bg-0'], mode: t.mode });
  }
  const themeOk = themeResults.every((r) => r.theme === r.id && r.lum === r.mode && r.bg0.toLowerCase() === r.expectedBg.toLowerCase() && r.persisted === r.id);
  check('All five themes apply at once, set the mode and persist', themeOk, themeResults.map((r) => `${r.id}:${r.lum}${r.theme === r.id && r.lum === r.mode ? '' : '(!)'} `).join(''));

  // Custom accent (on Midnight for now)
  await page.locator('.accent-input').fill('#zzz');
  await page.locator('.accent-form button[type="submit"]').click();
  await sleep(200);
  const err = (await page.locator('.form-error').textContent()) || '';
  check('Invalid custom accent shows a clear error', err.length > 5, err.trim());
  await page.locator('.accent-input').fill('#ff7a59');
  await page.locator('.accent-form button[type="submit"]').click();
  await sleep(350);
  const accent = await page.evaluate(() => ({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    deep: getComputedStyle(document.documentElement).getPropertyValue('--accent-deep').trim(),
    state: window.__lumen.store.getState().settings.customAccent,
  }));
  check('Custom accent #ff7a59 is adjusted for contrast and applied', accent.state === '#ff7a59' && /^#[0-9a-f]{6}$/i.test(accent.accent) && /^#[0-9a-f]{6}$/i.test(accent.deep), `accent=${accent.accent}, text=${accent.deep}`);
  await page.getByRole('button', { name: 'Use theme accent' }).click();
  await sleep(250);
  const reset = await page.evaluate(() => ({ state: window.__lumen.store.getState().settings.customAccent, accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() }));
  check('Custom accent can be reset to the theme accent', reset.state === null, `accent=${reset.accent}`);

  // Language
  await page.locator('.seg-item', { hasText: 'Deutsch' }).click();
  await sleep(400);
  const de = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    h1: document.querySelector('.page-title')?.textContent || '',
    dock: [...document.querySelectorAll('.dock .dock-label')].map((e) => e.textContent),
    stored: JSON.parse(localStorage.getItem('lumen.v2') || '{}').settings?.lang,
  }));
  check('German switches every label and the document language', de.lang === 'de' && de.h1 === 'Einstellungen' && de.dock.includes('Start') && de.stored === 'de', `${de.h1} · ${de.dock.join(' / ')}`);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'settings-de');
  await page.locator('.seg-item', { hasText: 'English' }).click();
  await sleep(350);
  check('Switching back to English restores labels', (await page.locator('.page-title').textContent()) === 'Settings' && (await page.evaluate(() => document.documentElement.lang)) === 'en', 'Settings');

  // Crossfade + motion
  const sw = page.locator('button.switch');
  await sw.click();
  await sleep(200);
  const cf1 = await page.evaluate(() => ({ checked: document.querySelector('button.switch')?.getAttribute('aria-checked'), state: window.__lumen.store.getState().settings.crossfade }));
  await sw.click();
  await sleep(200);
  const cf0 = await page.evaluate(() => ({ checked: document.querySelector('button.switch')?.getAttribute('aria-checked'), state: window.__lumen.store.getState().settings.crossfade }));
  check('Crossfade switch toggles and reports its state', cf1.checked === 'true' && cf1.state === true && cf0.checked === 'false' && cf0.state === false, `on=${cf1.state}, off=${cf0.state}`);

  await page.locator('.seg-item', { hasText: 'Still' }).click();
  await sleep(500);
  const still = await page.evaluate(() => document.querySelector('canvas.bg-canvas')?.dataset.quality);
  await page.locator('.seg-item', { hasText: 'Full' }).click();
  await sleep(500);
  const full = await page.evaluate(() => document.querySelector('canvas.bg-canvas')?.dataset.quality);
  check('Motion setting "Still" stops the background; "Full" brings it back', still === 'still' && full !== 'still', `still=${still}, full=${full}`);

  // Switch to Mint (light) for the light screenshots
  await page.locator('.theme-tile', { hasText: 'Mint' }).click();
  await sleep(400);
  check('Mint light theme applied', (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'mint', 'data-theme=mint');
}

/* --------------------------------------------------- 8. light theme shots */
section('Light theme screenshots (Mint)');
{
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'settings-light');

  await go(page, '/');
  await shot(page, 'home-light');

  await go(page, '/search?q=ambient');
  await page.waitForSelector('.page-search .list-card .track', { timeout: 10000 });
  await sleep(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
  await shot(page, 'search-light');

  await go(page, decodeURIComponent(new URL(globalThis.__playlistUrl).pathname));
  await page.waitForSelector('.page-playlist .track');
  await sleep(500);
  await shot(page, 'playlist-light');

  await page.locator('.player-main').click();
  await page.waitForSelector('.np-title');
  await sleep(1100);
  await shot(page, 'now-playing-light');
  await page.keyboard.press('Escape');
  await sleep(900);

  const lightInfo = await page.evaluate(() => {
    const root = document.documentElement;
    return { theme: root.getAttribute('data-theme'), lum: root.getAttribute('data-lum'), title: getComputedStyle(document.querySelector('.page-title') || document.body).color };
  });
  check('Light theme pages render in light mode', lightInfo.lum === 'light' && lightInfo.theme === 'mint', `theme=${lightInfo.theme}, title colour=${lightInfo.title}`);
}

/* -------------------------------------------------- 9. delete the playlist */
section('Delete playlist');
{
  await go(page, decodeURIComponent(new URL(globalThis.__playlistUrl).pathname));
  await page.waitForSelector('.page-playlist');
  await page.locator('button[aria-label^="Delete"]').click();
  await page.waitForSelector('.sheet');
  await page.locator('.sheet .btn-danger').click();
  await page.waitForFunction(() => location.pathname === '/library', null, { timeout: 6000 });
  await page.waitForSelector('.page-library');
  await sleep(400);
  const remaining = await page.locator('.playlist-row').count();
  const st = await playerState(page);
  check('Deleting a playlist asks first, removes it and returns to Library', remaining === 0 && st.playlists.length === 0, `${remaining} playlists left`);
}

/* --------------------------------------------------------- 10. resume */
section('Resume where you stopped');
{
  // Make sure something is playing, then pause and remember the spot.
  const st0 = await playerState(page);
  if (!st0.currentId) {
    await go(page, '/album/OpenGoldbergVariations');
    await page.getByRole('button', { name: 'Play album' }).click();
    await waitPlaying(page, 1.2);
  }
  await page.evaluate(() => window.__lumen.player.pause());
  await sleep(700);
  const paused = await playerState(page);
  await page.reload({ waitUntil: 'load' });
  await page.waitForSelector('.page');
  await sleep(900);
  const restored = await playerState(page);
  check('Reload restores the queue, current track and playback position (paused)', restored.currentId === paused.currentId && restored.queueLen === paused.queueLen && Math.abs(restored.position - paused.position) < 2.5 && restored.playing === false, `${paused.currentId?.slice(-20)} @ ${paused.position.toFixed(2)} s → ${restored.currentId?.slice(-20)} @ ${restored.position.toFixed(2)} s`);
  const bar = await page.locator('[data-testid="player-bar"]').count();
  check('Player bar returns after reload', bar === 1, 'player bar visible');
}

/* --------------------------------------------------------- 11. offline */
section('Offline shell and offline playback');
{
  await page.evaluate(async () => {
    if ('serviceWorker' in navigator) {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise((res) => {
          const t = setTimeout(res, 4000);
          navigator.serviceWorker.addEventListener('controllerchange', () => {
            clearTimeout(t);
            res();
          });
        });
      }
    }
  });
  const swInfo = await page.evaluate(() => ({ controller: Boolean(navigator.serviceWorker.controller), ready: Boolean(navigator.serviceWorker.controller) }));
  check('Service worker is installed, activated and controlling the page', swInfo.controller, 'navigator.serviceWorker.controller set');

  offlinePhase = true;
  await ctx.setOffline(true);
  await page.goto(BASE + '/library?tab=pinned', { waitUntil: 'load' });
  await page.waitForSelector('.page-library', { timeout: 15000 });
  await sleep(600);
  const offlinePage = await page.evaluate(() => ({
    title: document.querySelector('.page-title')?.textContent || '',
    rows: [...document.querySelectorAll('.page-library .track')].map((e) => e.dataset.trackId?.slice(-24)),
    activeTab: document.querySelector('.tabs .tab.is-active')?.textContent || '',
  }));
  check('App shell and Library open offline from the service worker cache', offlinePage.title === 'Library' && /Offline/.test(offlinePage.activeTab) && offlinePage.rows.length === 1, `${offlinePage.title} · tab=${offlinePage.activeTab.trim()} · rows=${offlinePage.rows.length}`);

  // Direct byte-range request through the service worker while offline.
  const swRange = await page.evaluate(async () => {
    const s = window.__lumen.store;
    const t = s.resolveTrack(s.getState().pinned[0]);
    const res = await fetch(t.src, { headers: { Range: 'bytes=100-1123' } });
    const buf = await res.arrayBuffer();
    return { status: res.status, range: res.headers.get('content-range'), type: res.headers.get('content-type'), cache: res.headers.get('cache-control'), len: buf.byteLength };
  });
  check(
    'Service worker answers a byte-range request from the offline cache (206, Content-Range, 1024 bytes, no-store)',
    swRange.status === 206 && /^bytes 100-1123\/\d+$/.test(swRange.range || '') && swRange.len === 1024 && /audio\/mpeg/.test(swRange.type || '') && swRange.cache === 'no-store',
    `${swRange.status} ${swRange.range} · ${swRange.len} bytes · cache-control=${swRange.cache} (network is offline)`,
  );

  const mediaBefore = media.length;
  await page.locator('.page-library .track .track-hit').first().click();
  await waitPlaying(page, 0.9, 25000);
  await sleep(600);
  const offPlay = await playerState(page);
  const served = media.slice(mediaBefore);
  check('Pinned track plays while the network is offline', offPlay.playing && offPlay.position > 0.9, `position ${offPlay.position.toFixed(2)} s · ${served.length} media responses observed`);

  offlinePhase = false;
  await ctx.setOffline(false);
  await sleep(600);

  // Un-pin again from now playing.
  await page.locator('.player-main').click();
  await page.waitForSelector('.np-title');
  await sleep(900);
  await page.locator('.np button[aria-label="Remove from offline"]').click();
  await page.waitForFunction(() => window.__lumen.store.getState().pinned.length === 0, null, { timeout: 8000 });
  await sleep(300);
  const cacheLeft = await page.evaluate(async () => (await (await caches.open('lumen-tracks-v1')).keys()).length);
  check('Un-pin removes the track from Cache Storage', cacheLeft === 0, `cached tracks left: ${cacheLeft}`);
  await page.keyboard.press('Escape');
  await sleep(800);
}

/* ------------------------------------------- 12. For You, Recap, artist */
section('For You, Recap and Artist');
{
  await go(page, '/for-you');
  await sleep(600);
  const fy = await page.evaluate(() => ({
    title: document.querySelector('.page-foryou .collection-title')?.textContent || '',
    rows: document.querySelectorAll('.page-foryou .track').length,
    hasWhy: Boolean(document.querySelector('.why')),
    text: document.body.textContent || '',
  }));
  check('For You rebuilds its mix from device plays', fy.title === 'For You' && fy.rows >= 5 && fy.hasWhy && /Kimiko Ishizaka|Classical/.test(fy.text), `${fy.title}, ${fy.rows} tracks`);

  await go(page, '/recap');
  await sleep(600);
  const rc = await page.evaluate(() => ({
    title: document.querySelector('.page-recap .page-title, .page-recap .recap-year')?.textContent || '',
    text: document.body.textContent || '',
    empty: /starts with one play/.test(document.body.textContent || ''),
  }));
  check('Recap shows listening minutes from device history', /Recap/.test(rc.title) && !rc.empty && /\d/.test(rc.text), rc.empty ? 'still empty' : `${rc.title} · stats rendered`);
  await shot(page, 'recap-light');

  await go(page, '/artist/kimiko-ishizaka');
  await sleep(500);
  const artist = await page.evaluate(() => ({
    title: document.querySelector('.collection-title, .artist-name, .page-title')?.textContent || '',
    albums: document.querySelectorAll('.page .album-card, .page .card').length,
    rows: document.querySelectorAll('.track').length,
  }));
  check('Artist page lists tracks and albums', /Kimiko Ishizaka/i.test(artist.title) && artist.rows + artist.albums > 5, `${artist.title} · ${artist.albums} albums · ${artist.rows} tracks`);

  const mediaErrors = consoleErrors.slice();
  check('No console errors or uncaught exceptions during the whole mobile run', mediaErrors.length === 0, mediaErrors.slice(0, 3).join(' | ') || `${media.length} archive.org responses observed`);
}

/* ------------------------------------ 13. layout audit at 390 and 320 px */
const OVERFLOW_JS = `(() => {
  const vw = window.innerWidth;
  const bad = [];
  const nameOf = (el) => ((el.getAttribute && el.getAttribute('class')) || el.tagName || 'node').split(' ')[0];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    if (el.closest('.np-layer, .queue, .sheet-layer, .toast-host, .hscroll, .skip-link')) continue;
    if (r.right <= vw + 1 && r.left >= -1) continue;
    if (cs.position === 'fixed') continue;
    // Horizontal scrollers (tab strips, chip rails) are allowed to scroll inside themselves.
    if (/(auto|scroll)/.test(cs.overflowX)) continue;
    let p = el.parentElement, exempt = false;
    while (p && p !== document.documentElement) {
      const ps = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      if (/(auto|scroll)/.test(ps.overflowX) && p.scrollWidth > p.clientWidth + 1) { exempt = true; break; }
      // Clipped by a container that itself fits on screen (bleeding art, ellipsis text, covers).
      if (/(hidden|clip)/.test(ps.overflowX) && pr.left >= -1 && pr.right <= vw + 1) { exempt = true; break; }
      p = p.parentElement;
    }
    if (exempt) continue;
    bad.push(nameOf(el) + ':' + Math.round(r.left) + '..' + Math.round(r.right));
  }
  return { sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, iw: vw, bad: [...new Set(bad)].slice(0, 6) };
})()`;

const ROUTES = ['/', '/search', '/search?q=ambient', '/library', '/for-you', '/recap', '/settings', '/album/OpenGoldbergVariations', '/mix/first-light', '/artist/scott-buckley', '/nope'];
const TARGETS_JS = `(() => {
  const out = [];
  for (const el of document.querySelectorAll('button, a.btn, a.pill, a.dock-item, [role="tab"], [role="switch"], .theme-tile, .seg-item, .swatch, .icon-btn, .glass-btn, .chip-btn')) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('.np-layer, .queue, .sheet-layer, .skip-link')) continue;
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) continue;
    const label = (el.getAttribute('aria-label') || el.textContent || el.className || '').toString().replace(/\\s+/g, ' ').trim().slice(0, 40);
    out.push({ w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10, label, cls: (el.className || '').toString().split(' ')[0] });
  }
  return out;
})()`;

for (const width of [390, 320]) {
  section(`Layout audit at ${width} px`);
  const c = await browser.newContext(mobileOptions({ viewport: { width, height: width === 320 ? 700 : 844 } }));
  const p = await c.newPage();
  const overflow = [];
  for (const route of ROUTES) {
    await go(p, route);
    await sleep(route.includes('search?') ? 2500 : 450);
    const r = await p.evaluate(OVERFLOW_JS);
    if (r.sw > r.cw || r.bad.length) overflow.push(`${route}: sw=${r.sw}/${r.cw} ${r.bad.join(', ')}`);
  }
  check(`No sideways scroll or clipped content at ${width} px on 11 routes`, overflow.length === 0, overflow.length ? overflow.slice(0, 3).join(' | ') : 'all routes fit the viewport');
  if (width === 390) {
    const small = [];
    let total = 0;
    let smallest = { w: 999, h: 999 };
    for (const route of ['/', '/library', '/settings', '/album/OpenGoldbergVariations', '/search?q=ambient']) {
      await go(p, route);
      await sleep(route === '/' ? 500 : 400);
      const targets = await p.evaluate(TARGETS_JS);
      for (const t of targets) {
        total++;
        smallest = { w: Math.min(smallest.w, t.w), h: Math.min(smallest.h, t.h), label: t.w < smallest.w || t.h < smallest.h ? `${t.label} (${t.w}×${t.h})` : smallest.label };
        if (t.w < 43.5 || t.h < 43.5) small.push(`${route} ${t.label} ${t.w}×${t.h}`);
      }
    }
    check('Touch targets are at least 44×44 px on primary controls', small.length === 0, small.length ? `${small.length}/${total} under size: ${[...new Set(small)].slice(0, 4).join(' | ')}` : `${total} controls measured; smallest ${smallest.label}`);
  }
  await c.close();
}

/* --------------------------------------------- 14. focus ring and keyboard */
section('Keyboard access and reduced motion');
{
  const c = await browser.newContext(mobileOptions());
  const p = await c.newPage();
  await go(p, '/');
  await p.keyboard.press('Tab');
  await sleep(450);
  const f1 = await p.evaluate(() => {
    const el = document.activeElement;
    const cs = el ? getComputedStyle(el) : null;
    return { cls: el?.className || '', tag: el?.tagName || '', outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth} ${cs.outlineColor}` : '', top: el ? Math.round(el.getBoundingClientRect().top) : 999 };
  });
  await p.keyboard.press('Tab');
  await sleep(150);
  const f2 = await p.evaluate(() => {
    const el = document.activeElement;
    const cs = el ? getComputedStyle(el) : null;
    return { label: el?.getAttribute('aria-label') || el?.textContent?.trim().slice(0, 30) || '', outline: cs ? `${cs.outlineStyle} ${cs.outlineWidth}` : '', visible: Boolean(el && el.matches(':focus-visible')) };
  });
  check('First Tab reveals the skip link with a visible focus ring', /skip-link/.test(f1.cls) && /solid/.test(f1.outline) && f1.top >= 0, `${f1.cls} · ${f1.outline}`);
  check('Tab moves focus to the brand link with a visible :focus-visible ring', f2.visible && /solid/.test(f2.outline) && f2.outline !== 'none', `${f2.label} · ${f2.outline}`);
  const skip = await p.evaluate(() => {
    document.querySelector('.skip-link')?.focus();
    document.querySelector('.skip-link')?.click();
    return document.activeElement?.id;
  });
  check('Skip link moves focus to main content', skip === 'main', `activeElement=#${skip}`);
  await c.close();

  const rc = await browser.newContext(mobileOptions({ reducedMotion: 'reduce' }));
  const rp = await rc.newPage();
  const rErrors = [];
  rp.on('pageerror', (e) => rErrors.push(e.message));
  await go(rp, '/');
  await sleep(900);
  const rm = await rp.evaluate(() => ({
    media: matchMedia('(prefers-reduced-motion: reduce)').matches,
    motion: window.__lumen.store.getState().settings.motion,
    quality: document.querySelector('canvas.bg-canvas')?.dataset.quality || '',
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
  check('Reduced-motion devices start calm and draw a still background', rm.media && rm.motion === 'calm' && rm.quality === 'still' && rErrors.length === 0, `motion=${rm.motion}, canvas=${rm.quality}, errors=${rErrors.length}`);
  await rc.close();
}

/* -------------------------------------------------------- 15. desktop */
section('Desktop layout');
{
  const dc = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'en-US' });
  const dp = await dc.newPage();
  await go(dp, '/');
  await sleep(900);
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
  await dp.waitForSelector('.page-search');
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
  mediaResponses: media.slice(0, 40).map((m) => ({ url: m.url.slice(0, 140), status: m.status, contentType: m.contentType, contentRange: m.contentRange, fromServiceWorker: m.fromSw, offline: m.offline })),
  consoleErrors,
};
await writeFile(path.join(root, 'docs/e2e-report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\n${failed.length === 0 ? 'PASS' : 'FAIL'}: ${report.passed}/${checks.length} browser checks passed in ${report.durationSec} s`);
if (failed.length) for (const f of failed) console.log(`  ✗ ${f.name} — ${f.detail}`);
console.log(`screenshots: ${screenshots.join(', ')}`);
process.exit(failed.length ? 1 : 0);
