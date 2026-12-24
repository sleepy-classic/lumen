/**
 * Optional end-to-end check for the standalone design page.
 *
 * Needs Playwright + Chromium installed OUTSIDE the repo:
 *   mkdir -p /tmp/lumen-tools && npm i --prefix /tmp/lumen-tools playwright
 *   node /tmp/lumen-tools/node_modules/playwright/cli.js install chromium
 *   python3 -m http.server 4173 --bind 127.0.0.1 --directory src/features/design &
 *   LUMEN_TOOLS=/tmp/lumen-tools node tests/design/browser-check.mjs
 *
 * This mirrors the browser session used to verify the area (screenshots in
 * tests/design/screenshots, exported cards in tests/design/exports). The
 * headline viewport is 1280×1400 so all five home shelves fit without auto-scroll
 * while dragging. Widths 1024/768/640/600/390/320 check the container queries.
 */
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolsDir = process.env.LUMEN_TOOLS || '/tmp/lumen-tools';
let chromium;
try {
  chromium = createRequire(join(toolsDir, 'noop.js'))('playwright').chromium;
} catch {
  console.log('SKIP: playwright is not installed in', toolsDir);
  process.exit(0);
}

const BASE = process.env.LUMEN_URL || 'http://127.0.0.1:4173/standalone.html';
const ORIGIN = new URL(BASE).origin;
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const shotDir = resolve(root, process.env.LUMEN_SHOTS || 'tests/design/screenshots');
const exportDir = resolve(root, 'tests/design/exports');
mkdirSync(shotDir, { recursive: true });
mkdirSync(exportDir, { recursive: true });

const results = [];
const fails = [];
function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) fails.push(`${name}${detail ? ` — ${detail}` : ''}`);
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
const EMOJI = /\p{Extended_Pictographic}/u;

const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const context = await browser.newContext({
  viewport: { width: 1280, height: 1400 },
  deviceScaleFactor: 1,
  locale: 'en-US',
  colorScheme: 'dark',
  acceptDownloads: true,
});
await context.addInitScript(() => {
  window.__vibes = [];
  window.__events = [];
  try {
    Object.defineProperty(navigator, 'vibrate', {
      configurable: true,
      writable: true,
      value: (pattern) => {
        window.__vibes.push(pattern);
        return true;
      },
    });
  } catch {
    /* ignore */
  }
  for (const name of [
    'lumen:play', 'lumen:player', 'lumen:mood', 'lumen:sleep', 'lumen:shuffle',
    'lumen:navigate', 'lumen:orderchange', 'lumen:share',
  ]) {
    window.addEventListener(name, (event) => window.__events.push({ type: name, detail: event.detail }));
  }
});
const page = await context.newPage();
page.setDefaultTimeout(10000);
const consoleErrors = [];
const pageErrors = [];
const externalRequests = [];
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});
page.on('pageerror', (err) => pageErrors.push(String(err)));
page.on('requestfailed', (req) => pageErrors.push(`requestfailed ${req.url()} ${req.failure()?.errorText}`));
page.on('request', (req) => {
  const url = req.url();
  if (!url.startsWith(ORIGIN) && !url.startsWith('data:') && !url.startsWith('blob:')) externalRequests.push(url);
});

const shot = async (name, fullPage = true) => {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(180);
  await page.screenshot({ path: join(shotDir, name), fullPage, animations: 'disabled' });
};
const tab = async (name) => {
  await page.click(`#tab-${name}`);
  await page.waitForTimeout(250);
};
const events = (type) => page.evaluate((t) => window.__events.filter((e) => e.type === t), type);
const liveText = () => page.evaluate(() => document.querySelector('[data-lumen-live]')?.textContent ?? '');
const freshLoad = async (query, hash) => {
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.lu-home .lu-shelf');
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE}?r=${query}#${hash}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.lu-view:not([hidden]) .lu-viewhead, .lu-home .lu-shelf');
  await page.waitForTimeout(500);
};

/** Horizontal overflow audit: page width plus any visible element outside the viewport. */
async function layoutAudit() {
  return page.evaluate(() => {
    const vw = window.innerWidth;
    const doc = document.documentElement;
    const offenders = [];
    for (const el of document.querySelectorAll('body *')) {
      if (!(el instanceof HTMLElement || el instanceof SVGElement)) continue;
      if (
        el.closest('.lu-shelf__rail') || el.closest('.lu-rel-rail') || el.closest('.lu-sr') ||
        el.closest('[hidden]') || el.closest('noscript') ||
        el.classList.contains('lu-live-bg') || el.classList.contains('lu-skip')
      ) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right > vw + 1 || r.left < -1) {
        const cls = typeof el.className === 'string' && el.className ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
        offenders.push(`${el.tagName.toLowerCase()}${cls}[${Math.round(r.left)}..${Math.round(r.right)}]`);
        if (offenders.length >= 8) break;
      }
    }
    return { vw, scrollW: doc.scrollWidth, bodyScrollW: document.body.scrollWidth, offenders };
  });
}

/** Widget grid audit: column count, gap-free full rows, overlaps, bounds. */
async function boardAudit() {
  return page.evaluate(() => {
    const board = document.querySelector('.lu-board');
    const widgets = [...document.querySelectorAll('.lu-widget')];
    if (!board) return null;
    const bb = board.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(board).gap) || 18;
    const rects = widgets.map((w) => {
      const r = w.getBoundingClientRect();
      return { id: w.dataset.widget, x: r.left - bb.left, y: r.top - bb.top, w: r.width, h: r.height };
    });
    let overlaps = 0;
    for (let i = 0; i < rects.length; i += 1) {
      for (let j = i + 1; j < rects.length; j += 1) {
        const p = rects[i];
        const q = rects[j];
        const ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
        const oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
        if (ox > 2 && oy > 2) overlaps += 1;
      }
    }
    const tops = [...new Set(rects.map((r) => Math.round(r.y)))].sort((a, c) => a - c);
    const rows = tops.map((y) => {
      const items = rects.filter((r) => Math.abs(r.y - y) < 2).sort((p, q) => p.x - q.x);
      let cursor = 0;
      let gaps = 0;
      for (const it of items) {
        if (it.x - cursor > gap + 3) gaps += 1;
        cursor = Math.max(cursor, it.x + it.w);
      }
      if (bb.width - cursor > gap + 3) gaps += 1;
      return { y, count: items.length, startX: Math.round(items[0].x), gaps, span: Math.round(cursor) };
    });
    // Rows that begin at the left edge must tile the whole board width. Rows that
    // start further right belong to the tall cards from the band above.
    const fullRows = rows.filter((r) => r.startX <= 2);
    return {
      cols: getComputedStyle(board).gridTemplateColumns.split(' ').length,
      boardW: Math.round(bb.width), count: widgets.length, gap,
      minW: Math.round(Math.min(...rects.map((r) => r.w))),
      minH: Math.round(Math.min(...rects.map((r) => r.h))),
      overlaps, outside: rects.filter((r) => r.x < -1 || r.x + r.w > bb.width + 1).length,
      rows, fullRows: fullRows.length, badRows: fullRows.filter((r) => r.gaps > 0),
    };
  });
}

/** Live share canvas: pixel sample, distinct colours, layout rect. */
async function canvasInfo() {
  return page.evaluate(() => {
    const c = document.querySelector('[data-share-canvas]');
    if (!c) return null;
    const ctx = c.getContext('2d');
    const w = c.width;
    const h = c.height;
    const d = ctx.getImageData(0, 0, w, h).data;
    const colors = new Set();
    let bright = 0;
    for (let i = 0; i < d.length; i += 4 * 397) {
      colors.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3));
      if (d[i] + d[i + 1] + d[i + 2] > 60) bright += 1;
    }
    const px = (x, y) => [...ctx.getImageData(x, y, 1, 1).data];
    const r = c.getBoundingClientRect();
    const share = document.querySelector('[data-share]');
    return {
      w, h, distinct: colors.size, bright, center: px(w >> 1, h >> 1),
      cssW: Math.round(r.width), left: Math.round(r.left), right: Math.round(r.right),
      kind: share?.dataset.kind, format: share?.dataset.format,
      pressedKinds: [...document.querySelectorAll('[data-share-kind][aria-pressed="true"]')].map((b) => b.dataset.shareKind),
      pressedFormats: [...document.querySelectorAll('[data-share-format][aria-pressed="true"]')].map((b) => b.dataset.shareFormat),
      aria: c.getAttribute('aria-label') ?? '',
    };
  });
}

try {
  // ------------------------------------------------------------------ HOME
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.lu-home .lu-shelf');
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.lu-home .lu-shelf');
  await page.waitForTimeout(600);
  const home = await page.evaluate(() => {
    const q = (s) => document.querySelector(s);
    return {
      greeting: q('.lu-greeting__title')?.textContent?.trim(),
      sub: q('.lu-greeting__sub')?.textContent?.replace(/\s+/g, ' ').trim(),
      date: q('.lu-greeting__date')?.textContent?.trim(),
      order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
      shelves: [...document.querySelectorAll('.lu-shelf')].map((s) => ({
        id: s.dataset.section,
        cards: s.querySelectorAll('.lu-card, .lu-trend__row, .lu-pin').length,
        handle: !!s.querySelector('[data-handle]'),
        seeAll: !!s.querySelector('[data-seeall]'),
      })),
      hint: q('#lu-reorder-hint')?.textContent?.trim(),
      resetHidden: q('[data-reset-order]')?.hidden,
      text: document.body.innerText,
      resources: performance.getEntriesByType('resource').map((r) => r.name),
    };
  });
  const hour = new Date().getHours();
  const expectGreeting = hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : hour >= 17 && hour < 22 ? 'Good evening' : 'Good night';
  check('home: greeting matches the time of day', home.greeting === `${expectGreeting}, Mara.`, home.greeting);
  check('home: date and listening subtitle render', Boolean(home.date && /min listened today/.test(home.sub || '')), `${home.date} | ${home.sub}`);
  check('home: five shelves in default order', home.order.join(',') === 'continue,made,trending,recent,pinned', home.order.join(','));
  check('home: every shelf has handle, See all and cards', home.shelves.length === 5 && home.shelves.every((s) => s.handle && s.seeAll && s.cards > 0), home.shelves.map((s) => `${s.id}:${s.cards}`).join(' '));
  check('home: reorder hint explains drag and device storage', /Drag the handle to reorder/.test(home.hint || ''), home.hint);
  check('home: reset button hidden by default', home.resetHidden === true);
  check('home: no emoji in rendered text', !EMOJI.test(home.text));
  const auditHome = await layoutAudit();
  check('home 1280: no sideways scroll', auditHome.scrollW <= auditHome.vw && auditHome.offenders.length === 0, `${auditHome.scrollW}/${auditHome.vw} ${auditHome.offenders.join('; ')}`);
  const liveLit = await page.evaluate(() => {
    const c = document.getElementById('lu-live-bg');
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4 * 251) if (d[i] + d[i + 1] + d[i + 2] > 24 && d[i + 3] > 0) lit += 1;
    return { lit, w: c.width, h: c.height };
  });
  check('live background canvas is drawn', liveLit.lit > 50 && liveLit.w > 100, JSON.stringify(liveLit));
  await shot('1280-home.png');

  // Play from "Continue listening" drives the player through the demo shell.
  const playedTitle = await page.locator('[data-section="continue"] .lu-card__title').first().innerText();
  const playBtn = page.locator('[data-section="continue"] [data-play]').first();
  await playBtn.scrollIntoViewIfNeeded();
  await playBtn.click();
  await page.waitForTimeout(300);
  const playEv = await events('lumen:play');
  check('home: play button emits lumen:play', playEv.length === 1 && Boolean(playEv[0].detail.trackId), JSON.stringify(playEv[0]?.detail));
  check('demo shell: play is announced in the live region', /Playing/.test(await liveText()), (await liveText()).slice(0, 90));

  // Pointer drag: move "trending" above "made".
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(150);
  const tb = await page.locator('[data-handle="trending"]').boundingBox();
  const mb = await page.locator('[data-section="made"]').boundingBox();
  const sx = tb.x + tb.width / 2;
  const sy = tb.y + tb.height / 2;
  const lift = Math.round(sy - mb.y + mb.height * 0.55);
  await page.mouse.move(sx, sy);
  await page.mouse.down();
  await page.mouse.move(sx, sy - 8, { steps: 4 });
  await page.mouse.move(sx, sy - lift, { steps: 24 });
  await page.waitForTimeout(200);
  const mid = await page.evaluate(() => ({
    dragging: document.querySelector('.lu-home')?.classList.contains('lu-home--dragging'),
    shelf: !!document.querySelector('.lu-shelf--dragging'),
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
  }));
  await page.mouse.up();
  await page.waitForTimeout(450);
  const after = await page.evaluate(() => ({
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
    stored: localStorage.getItem('lumen.design.home-order.v1'),
    resetHidden: document.querySelector('[data-reset-order]')?.hidden,
    focus: document.activeElement?.getAttribute('data-handle'),
    draggingLeft: document.querySelectorAll('.lu-shelf--dragging').length,
  }));
  check('drag: live class and live reorder while pointer is down', mid.dragging && mid.shelf && mid.order[1] === 'trending', `${mid.order.join(',')} drag=${mid.dragging}/${mid.shelf}`);
  check('drag: shelf moves above its neighbour (swap survives pointer capture loss)', after.order.join(',') === 'continue,trending,made,recent,pinned', after.order.join(','));
  check('drag: order saved on the device and event fired', after.stored === JSON.stringify(after.order) && (await events('lumen:orderchange')).length >= 1, String(after.stored));
  check('drag: reset appears, focus returns to the handle, drag classes cleared', after.resetHidden === false && after.focus === 'trending' && after.draggingLeft === 0, `focus=${after.focus}`);

  // Escape cancels a drag and restores the saved order.
  const mh = await page.locator('[data-handle="made"]').boundingBox();
  const pb = await page.locator('[data-section="pinned"]').boundingBox();
  await page.mouse.move(mh.x + mh.width / 2, mh.y + mh.height / 2);
  await page.mouse.down();
  await page.mouse.move(mh.x + mh.width / 2, mh.y + mh.height / 2 + 14, { steps: 4 });
  await page.mouse.move(mh.x + mh.width / 2, pb.y + pb.height - 30, { steps: 24 });
  await page.waitForTimeout(180);
  const midEsc = await page.evaluate(() => [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section));
  await page.keyboard.press('Escape');
  await page.waitForTimeout(350);
  await page.mouse.up();
  await page.waitForTimeout(200);
  const esc = await page.evaluate(() => ({
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
    dragging: document.querySelector('.lu-home')?.classList.contains('lu-home--dragging'),
    focus: document.activeElement?.getAttribute('data-handle'),
  }));
  check('drag: Escape cancels and restores the saved order', midEsc.join(',') !== 'continue,trending,made,recent,pinned' && esc.order.join(',') === 'continue,trending,made,recent,pinned' && !esc.dragging && esc.focus === 'made', `mid=${midEsc.join(',')} end=${esc.order.join(',')} focus=${esc.focus}`);

  // Reload keeps the order.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.lu-home .lu-shelf');
  await page.waitForTimeout(450);
  const reloadOrder = await page.evaluate(() => [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section));
  check('reload: saved section order persists', reloadOrder.join(',') === 'continue,trending,made,recent,pinned', reloadOrder.join(','));

  // Keyboard reorder.
  await page.focus('[data-handle="pinned"]');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(250);
  const kb1 = await page.evaluate(() => ({
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
    focus: document.activeElement?.getAttribute('data-handle'),
  }));
  check('keyboard: ArrowUp moves the shelf, focus stays on its handle', kb1.order.join(',') === 'continue,trending,made,pinned,recent' && kb1.focus === 'pinned', `${kb1.order.join(',')} focus=${kb1.focus}`);
  check('keyboard: move is announced in words', /Pinned playlists moved to position 4 of 5/.test(await liveText()), (await liveText()).slice(0, 100));
  await page.keyboard.press('Home');
  await page.waitForTimeout(250);
  const kb2 = await page.evaluate(() => [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section));
  check('keyboard: Home moves the shelf to the top', kb2[0] === 'pinned' && kb2.join(',') === 'pinned,continue,trending,made,recent', kb2.join(','));
  await page.keyboard.press('End');
  await page.waitForTimeout(250);
  const kb3 = await page.evaluate(() => ({
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
    focus: document.activeElement?.getAttribute('data-handle'),
  }));
  check('keyboard: End moves the shelf to the bottom', kb3.order[4] === 'pinned' && kb3.focus === 'pinned', kb3.order.join(','));
  await page.keyboard.press('Tab');
  await page.waitForTimeout(120);
  const kbTab = await page.evaluate(() => String(document.activeElement?.className ?? ''));
  check('keyboard: Tab leaves the handle for the next control (See all)', !/lu-handle/.test(kbTab) && /lu-textbtn/.test(kbTab), kbTab.slice(0, 50));

  // Reset order.
  await page.click('[data-reset-order]');
  await page.waitForTimeout(300);
  const reset = await page.evaluate(() => ({
    order: [...document.querySelectorAll('.lu-shelf')].map((s) => s.dataset.section),
    hidden: document.querySelector('[data-reset-order]')?.hidden,
    stored: localStorage.getItem('lumen.design.home-order.v1'),
  }));
  check('reset: restores the default order and hides the reset button', reset.order.join(',') === 'continue,made,trending,recent,pinned' && reset.hidden === true, `${reset.order.join(',')} stored=${reset.stored}`);

  // --------------------------------------------------------------- WIDGETS
  await tab('widgets');
  await page.waitForSelector('.lu-board .lu-widget');
  await page.waitForTimeout(350);
  const b1280 = await boardAudit();
  check('widgets: twelve cards render in 12 columns', b1280.count === 12 && b1280.cols === 12, `count=${b1280.count} cols=${b1280.cols}`);
  check('widgets 1280: five full row bands tile the board with no gaps', b1280.fullRows === 5 && b1280.badRows.length === 0, JSON.stringify(b1280.rows.map((r) => `${r.count}@${r.startX}:${r.span}/${r.gaps}`)));
  check('widgets 1280: no overlaps, nothing outside the board, usable card size', b1280.overlaps === 0 && b1280.outside === 0 && b1280.minW > 250 && b1280.minH > 180, `overlaps=${b1280.overlaps} outside=${b1280.outside} minW=${b1280.minW} minH=${b1280.minH}`);
  const wText = await page.evaluate(() => document.getElementById('lu-widgets-mount')?.innerText ?? '');
  check('widgets: no emoji, placeholders or undefined/NaN in widget text', !EMOJI.test(wText) && !/\{[a-z]+\}|\bundefined\b|\bNaN\b/.test(wText), (wText.match(/\{[a-z]+\}|\bundefined\b|\bNaN\b/) || [''])[0]);
  const nowText = await page.locator('[data-widget="now-playing"]').innerText();
  const lockText = await page.locator('[data-widget="lock-screen"]').innerText();
  check('demo shell: played track is now playing and mirrored on the lock screen', nowText.includes(playedTitle) && lockText.includes(playedTitle), `played="${playedTitle}"`);
  await shot('1280-widgets.png');

  const beforeLbl = await page.locator('[data-widget="now-playing"] [data-player-primary]').getAttribute('aria-label');
  await page.click('[data-widget="now-playing"] [data-player-primary]');
  await page.waitForTimeout(200);
  const afterLbl = await page.locator('[data-widget="now-playing"] [data-player-primary]').getAttribute('aria-label');
  check('player: toggle changes the label and emits lumen:player', beforeLbl !== afterLbl && (await events('lumen:player')).length >= 1, `${beforeLbl} -> ${afterLbl}`);

  await page.click('[data-sleep-min="15"]');
  await page.waitForTimeout(150);
  await page.click('[data-sleep-action="start"]');
  await page.waitForTimeout(1300);
  const sleepRun = await page.evaluate(() => {
    const w = document.querySelector('[data-sleep-widget]');
    return { state: w?.dataset.state, text: (w?.innerText || '').replace(/\s+/g, ' '), stop: !!document.querySelector('[data-sleep-action="stop"]') };
  });
  check('sleep timer: starts with 15 min, counts down, emits lumen:sleep', sleepRun.state === 'running' && sleepRun.stop && /14:5\d/.test(sleepRun.text) && (await events('lumen:sleep')).length >= 1, `${sleepRun.state} | ${sleepRun.text.slice(0, 90)}`);
  await page.click('[data-sleep-action="stop"]');
  await page.waitForTimeout(200);
  const sleepStop = await page.evaluate(() => document.querySelector('[data-sleep-widget]')?.dataset.state);
  check('sleep timer: stop returns to idle and emits again', sleepStop !== 'running' && (await events('lumen:sleep')).length >= 2, String(sleepStop));

  const moodBtn = page.locator('[data-mood]').nth(1);
  await moodBtn.click();
  await page.waitForTimeout(200);
  const mood = await page.evaluate(() => [...document.querySelectorAll('[data-mood]')].map((b) => b.getAttribute('aria-pressed')));
  check('mood buttons: one pressed, emits lumen:mood', mood.filter((p) => p === 'true').length === 1 && (await events('lumen:mood')).length === 1, mood.join(','));
  await page.click('[data-shuffle]');
  await page.waitForTimeout(200);
  const shufflePressed = await page.locator('[data-shuffle]').getAttribute('aria-pressed');
  check('shuffle all: toggles on and emits lumen:shuffle', shufflePressed === 'true' && (await events('lumen:shuffle')).length === 1, String(shufflePressed));
  const aw = await layoutAudit();
  check('widgets 1280: no sideways scroll', aw.scrollW <= aw.vw && aw.offenders.length === 0, `${aw.scrollW}/${aw.vw} ${aw.offenders.join('; ')}`);

  // ---------------------------------------------------------------- THEME
  await freshLoad('theme', 'theme');
  await page.waitForSelector('#panel-theme .lu-panel .lu-theme-opt');
  await page.waitForTimeout(400);
  await shot('1280-theme-dark.png');
  const readTheme = () => page.evaluate(() => {
    const rootEl = document.documentElement;
    const cs = getComputedStyle(rootEl);
    const q = (s) => document.querySelector(s);
    return {
      theme: rootEl.dataset.theme, mode: rootEl.dataset.mode, scheme: rootEl.style.colorScheme,
      accent: cs.getPropertyValue('--lu-accent').trim(), bg: cs.getPropertyValue('--lu-bg').trim(),
      pass: q('.lu-contrast__summary')?.dataset.pass,
      failRows: document.querySelectorAll('.lu-contrast__row[data-pass="false"]').length,
      passRows: document.querySelectorAll('.lu-contrast__row[data-pass="true"]').length,
      selected: q('.lu-theme-opt[aria-pressed="true"]')?.dataset.themeId,
      ratios: [...document.querySelectorAll('.lu-contrast__row .lu-contrast__ratio')].map((n) => parseFloat((n.textContent || '').replace(',', '.'))),
      meta: q('meta[name="theme-color"]')?.getAttribute('content'),
      stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}'),
    };
  });
  for (const id of ['solar', 'tide', 'bloom', 'grove', 'iris']) {
    for (const mode of ['dark', 'light']) {
      await page.click(`[data-theme-id="${id}"]`);
      await page.click(`[data-mode="${mode}"]`);
      await page.waitForTimeout(120);
      const s = await readTheme();
      check(
        `theme ${id}/${mode}: applies, stores and passes the 4.5:1 gate`,
        s.theme === id && s.mode === mode && s.scheme === mode && s.pass === 'true' && s.failRows === 0 && s.passRows === 9 &&
          s.selected === id && s.accent.length > 0 && s.meta === s.bg && s.stored.themeId === id && s.stored.mode === mode && s.ratios.every((r) => r >= 4.5),
        `accent=${s.accent} bg=${s.bg} rows=${s.passRows}/${s.failRows} min=${Math.min(...s.ratios)}`,
      );
    }
  }
  await page.click('[data-theme-id="bloom"]');
  await page.click('[data-mode="light"]');
  await page.waitForTimeout(300);
  await shot('1280-theme-light.png');

  await page.fill('[data-accent-hex]', '#e0457a');
  await page.click('.lu-accent button[type="submit"]');
  await page.waitForTimeout(250);
  const acc1 = await readTheme();
  check('custom accent #e0457a applies, saves and passes', acc1.accent === '#e0457a' && acc1.stored.customAccent === '#e0457a' && acc1.pass === 'true' && acc1.failRows === 0, `accent=${acc1.accent} min=${Math.min(...acc1.ratios)}`);
  await page.fill('[data-accent-hex]', '#ffe066');
  await page.click('.lu-accent button[type="submit"]');
  await page.waitForTimeout(250);
  const accPale = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      accent: cs.getPropertyValue('--lu-accent').trim(), accentText: cs.getPropertyValue('--lu-accent-text').trim(),
      onAccent: cs.getPropertyValue('--lu-on-accent').trim(), pass: document.querySelector('.lu-contrast__summary')?.dataset.pass,
      failRows: document.querySelectorAll('.lu-contrast__row[data-pass="false"]').length,
    };
  });
  check('custom accent #ffe066 in light mode keeps readable accent text and button ink', accPale.accent === '#ffe066' && accPale.accentText !== '#ffe066' && accPale.onAccent !== '#ffffff' && accPale.pass === 'true' && accPale.failRows === 0, JSON.stringify(accPale));
  await page.fill('[data-accent-hex]', '#12');
  await page.click('.lu-accent button[type="submit"]');
  await page.waitForTimeout(200);
  const inv = await page.evaluate(() => ({
    error: document.querySelector('#lu-accent-error')?.textContent?.trim(), role: document.querySelector('#lu-accent-error')?.getAttribute('role'),
    invalid: document.querySelector('[data-accent-hex]')?.getAttribute('aria-invalid'),
    accent: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent').trim(),
  }));
  check('custom accent: invalid hex shows an alert and keeps the applied accent', Boolean(inv.error) && inv.role === 'alert' && inv.invalid === 'true' && inv.accent === '#ffe066', JSON.stringify(inv));
  await page.click('[data-accent-reset]');
  await page.waitForTimeout(250);
  const accR = await page.evaluate(() => ({
    accent: getComputedStyle(document.documentElement).getPropertyValue('--lu-accent').trim(),
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').customAccent,
    disabled: document.querySelector('[data-accent-reset]')?.disabled,
  }));
  check('custom accent: reset returns to the theme accent', accR.accent === '#c42a6e' && accR.stored === null && accR.disabled === true, JSON.stringify(accR));

  // Text size
  await page.click('[data-mode="dark"]');
  await page.click('[data-theme-id="solar"]');
  await page.waitForTimeout(200);
  const titleSel = '#panel-theme .lu-viewhead__title';
  const sizeBefore = await page.evaluate((s) => parseFloat(getComputedStyle(document.querySelector(s)).fontSize), titleSel);
  await page.click('[data-font-scale="1.25"]');
  await page.waitForTimeout(300);
  const sizeAfter = await page.evaluate((s) => ({
    scale: document.documentElement.style.getPropertyValue('--lu-font-scale').trim(),
    title: parseFloat(getComputedStyle(document.querySelector(s)).fontSize),
    overflow: document.documentElement.scrollWidth - innerWidth,
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').fontScale,
  }), titleSel);
  check('text size: 125% scales the type tokens and keeps the layout intact', sizeAfter.scale === '1.25' && sizeAfter.title > sizeBefore * 1.15 && sizeAfter.overflow <= 0 && sizeAfter.stored === 1.25, `title ${sizeBefore}px -> ${sizeAfter.title}px`);
  await shot('1280-theme-125.png');
  await page.click('[data-font-scale="1"]');
  await page.waitForTimeout(200);

  // Motion and haptics
  await page.click('[data-switch="smooth"]');
  await page.waitForTimeout(200);
  const motionOff = await page.evaluate(() => ({
    attr: document.documentElement.dataset.motion, checked: document.querySelector('[data-switch="smooth"]')?.getAttribute('aria-checked'),
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').smoothMotion,
  }));
  check('smooth motion: switch off sets data-motion="off"', motionOff.attr === 'off' && motionOff.checked === 'false' && motionOff.stored === false, JSON.stringify(motionOff));
  await page.click('[data-switch="smooth"]');
  await page.waitForTimeout(200);
  const hapDisabled = await page.evaluate(() => document.querySelector('[data-switch="haptics"]')?.disabled);
  const v0 = await page.evaluate(() => window.__vibes.length);
  await page.click('[data-theme-id="tide"]');
  await page.waitForTimeout(200);
  const v1 = await page.evaluate(() => window.__vibes.length);
  await page.click('[data-switch="haptics"]');
  await page.waitForTimeout(200);
  await page.click('[data-theme-id="solar"]');
  await page.waitForTimeout(200);
  const v2 = await page.evaluate(() => window.__vibes.length);
  check('haptics: vibrate fires on changes when on, stays silent when off', hapDisabled === false && v1 > v0 && v2 === v1, `vibes ${v0} -> ${v1} -> ${v2}`);
  await page.click('[data-switch="haptics"]');
  await page.waitForTimeout(200);

  // Language: top bar and panel
  await page.click('[data-topbar-lang="de"]');
  await page.waitForTimeout(350);
  const de = await page.evaluate(() => ({
    lang: document.documentElement.lang,
    tabs: [...document.querySelectorAll('.lu-tab')].map((t) => t.innerText.trim()),
    heading: document.querySelector('#panel-theme .lu-viewhead__title')?.textContent?.trim(),
    sub: document.querySelector('#panel-theme .lu-viewhead__sub')?.textContent?.trim(),
    footer: document.getElementById('lu-footer-note')?.textContent?.trim(),
    themeNames: [...document.querySelectorAll('.lu-theme-opt__name')].map((n) => n.textContent.trim()),
    skip: document.querySelector('.lu-skip')?.textContent?.trim(),
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').language,
    body: document.body.innerText,
  }));
  check('DE: chrome, theme panel and footer switch to German', de.lang === 'de' && de.tabs.join('|') === 'Start|Widgets|Design|Teilen' && de.heading === 'Design' && de.sub === 'Farben, Textgröße, Bewegung und Feedback für dieses Gerät.' && de.footer === 'Demo-Katalog. Nichts verlässt dieses Gerät.' && de.themeNames.join('|') === 'Solar|Tide|Blüte|Hain|Iris' && de.skip === 'Zum Inhalt springen' && de.stored === 'de', JSON.stringify({ tabs: de.tabs, heading: de.heading, themeNames: de.themeNames }));
  const leftovers = ['Custom accent', 'Smooth animation', 'Text size', 'Contrast check', 'Appearance', 'Motion and feedback', 'Passes WCAG'].filter((s) => de.body.includes(s));
  check('DE: no English labels, emoji or raw placeholders', leftovers.length === 0 && !EMOJI.test(de.body) && !/\{[a-z]+\}/.test(de.body), leftovers.join(', '));
  await shot('1280-theme-de.png');
  await tab('home');
  const deHome = await page.evaluate(() => ({
    greeting: document.querySelector('.lu-greeting__title')?.textContent?.trim(),
    sub: document.querySelector('.lu-greeting__sub')?.textContent?.replace(/\s+/g, ' ').trim(),
    shelves: [...document.querySelectorAll('.lu-shelf__title')].map((n) => n.textContent.trim()),
    hint: document.querySelector('#lu-reorder-hint')?.textContent?.trim(),
    body: document.body.innerText,
  }));
  check('DE home: greeting, subtitle, shelf titles and hint are German', /^(Guten (Morgen|Tag|Abend)|Gute Nacht), Mara\.$/.test(deHome.greeting || '') && deHome.sub === 'Heute 42 Min. gehört 4 Mixe warten auf dich' && deHome.shelves.join('|') === 'Weiterhören|Für dich gemacht|Im Trend|Zuletzt hinzugefügt|Angepinnte Playlists' && deHome.hint === 'Ziehe am Griff, um Bereiche zu sortieren. Deine Reihenfolge bleibt auf diesem Gerät.' && !/\{[a-z]+\}/.test(deHome.body), `${deHome.greeting} | ${deHome.sub} | ${deHome.shelves.join(' / ')}`);
  await shot('1280-home-de.png');
  await page.click('[data-topbar-lang="en"]');
  await page.waitForTimeout(300);
  const enBack = await page.evaluate(() => ({
    lang: document.documentElement.lang, tabs: [...document.querySelectorAll('.lu-tab')].map((t) => t.innerText.trim()),
    stored: JSON.parse(localStorage.getItem('lumen.design.settings.v1') || '{}').language,
  }));
  check('EN: switching back restores English', enBack.lang === 'en' && enBack.tabs.join('|') === 'Home|Widgets|Theme|Share' && enBack.stored === 'en', JSON.stringify(enBack));

  // Persistence on reload: the hash opens the theme tab, so wait for its panel.
  await tab('theme');
  await page.waitForSelector('#panel-theme .lu-theme-opt');
  await page.click('[data-theme-id="iris"]');
  await page.click('[data-mode="light"]');
  await page.fill('[data-accent-hex]', '#0f766e');
  await page.click('.lu-accent button[type="submit"]');
  await page.waitForTimeout(300);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#panel-theme .lu-panel .lu-theme-opt');
  await page.waitForTimeout(500);
  const persisted = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    return {
      theme: document.documentElement.dataset.theme, mode: document.documentElement.dataset.mode,
      accent: cs.getPropertyValue('--lu-accent').trim(), bg: cs.getPropertyValue('--lu-bg').trim(), hash: location.hash,
      activeTab: document.querySelector('.lu-tab[aria-selected="true"]')?.dataset.tab,
      selected: document.querySelector('.lu-theme-opt[aria-pressed="true"]')?.dataset.themeId,
      pass: document.querySelector('.lu-contrast__summary')?.dataset.pass,
    };
  });
  check('reload: iris + light + custom accent persist and the panel reflects them', persisted.theme === 'iris' && persisted.mode === 'light' && persisted.accent === '#0f766e' && persisted.bg === '#f0effa' && persisted.selected === 'iris' && persisted.pass === 'true', JSON.stringify(persisted));
  check('reload: active tab restored from the hash (#theme)', persisted.hash === '#theme' && persisted.activeTab === 'theme', `${persisted.hash} ${persisted.activeTab}`);

  // ---------------------------------------------------------------- SHARE
  await freshLoad('share', 'share');
  await page.waitForSelector('[data-share-canvas]');
  await page.waitForTimeout(500);
  for (const kind of ['lyric', 'recap']) {
    for (const format of ['story', 'wide']) {
      await page.click(`[data-share-kind="${kind}"]`);
      await page.click(`[data-share-format="${format}"]`);
      await page.waitForTimeout(260);
      const info = await canvasInfo();
      const [ew, eh] = format === 'story' ? [1080, 1350] : [1200, 630];
      check(
        `share ${kind}/${format}: canvas is ${ew}×${eh}, painted, labels follow kind and size`,
        info.w === ew && info.h === eh && info.distinct > 45 && info.bright > 100 && info.center[3] === 255 && info.kind === kind && info.format === format &&
          info.pressedKinds.join(',') === kind && info.pressedFormats.join(',') === format && /Story|Wide/.test(info.aria),
        `distinct=${info.distinct} aria="${info.aria}"`,
      );
      check(`share ${kind}/${format}: preview stays inside the viewport`, info.left >= 0 && info.right <= 1280 && info.cssW <= 700, `css [${info.left}..${info.right}]`);
      if (kind === 'recap' && format === 'wide') {
        await shot('1280-share-recap-wide.png');
        const [download] = await Promise.all([page.waitForEvent('download', { timeout: 20000 }), page.click('[data-share-download]')]);
        const name = download.suggestedFilename();
        const saved = join(exportDir, name);
        await download.saveAs(saved);
        const bytes = readFileSync(saved);
        await page.waitForTimeout(500);
        const st = await page.evaluate(() => ({
          text: document.querySelector('[data-share-status]')?.textContent?.trim(),
          tone: document.querySelector('[data-share-status]')?.dataset.tone,
          disabled: document.querySelector('[data-share-download]')?.disabled,
        }));
        check('share download: file name carries kind and size', name === 'lumen-recap-1200x630.png', name);
        check('share download: written PNG has real bytes (magic + size)', bytes.length > 15000 && bytes[0] === 0x89 && bytes.slice(1, 4).toString() === 'PNG', `${bytes.length} bytes`);
        check('share download: status confirms the file, button re-enabled', /lumen-recap-1200x630\.png/.test(st.text || '') && st.tone === 'ok' && st.disabled === false, JSON.stringify(st));
        check('share download: emits lumen:share', (await events('lumen:share')).length === 1, String((await events('lumen:share')).length));
      }
    }
  }
  await page.click('[data-share-kind="lyric"]');
  await page.click('[data-share-format="story"]');
  await page.waitForTimeout(300);
  await shot('1280-share-lyric.png');
  const shareAudit = await layoutAudit();
  check('share 1280: no sideways scroll', shareAudit.scrollW <= shareAudit.vw && shareAudit.offenders.length === 0, `${shareAudit.scrollW}/${shareAudit.vw} ${shareAudit.offenders.join('; ')}`);

  // ---------------------------------------------------------- WIDTH SWEEP
  // Breakpoints query the widgetboard container, not the viewport: a 600px
  // viewport leaves a 561px (35.1rem) container, just under the 36rem line.
  for (const [width, expectCols] of [[1024, 6], [768, 6], [640, 2], [600, 1]]) {
    await page.setViewportSize({ width, height: 1300 });
    await page.goto(`${BASE}?r=w${width}#widgets`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lu-board .lu-widget');
    await page.waitForTimeout(400);
    const b = await boardAudit();
    check(`widgets ${width}: container grid has ${expectCols} column(s), gap-free full rows, no overlaps`, b.cols === expectCols && b.count === 12 && b.overlaps === 0 && b.outside === 0 && b.badRows.length === 0, `cols=${b.cols} boardW=${b.boardW} rows=${JSON.stringify(b.rows.map((r) => `${r.count}@${r.startX}:${r.gaps}`))}`);
    const a = await layoutAudit();
    check(`widgets ${width}: no sideways scroll`, a.scrollW <= a.vw && a.offenders.length === 0, `${a.scrollW}/${a.vw} ${a.offenders.join('; ')}`);
  }

  for (const [width, height] of [[390, 844], [320, 720]]) {
    await page.setViewportSize({ width, height });
    await page.goto(`${BASE}?r=m${width}#home`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.lu-home .lu-shelf');
    await page.waitForTimeout(500);
    for (const name of ['home', 'widgets', 'theme', 'share']) {
      await tab(name);
      if (name === 'widgets') await page.waitForSelector('.lu-board .lu-widget');
      if (name === 'theme') await page.waitForSelector('#panel-theme .lu-theme-opt');
      if (name === 'share') await page.waitForSelector('[data-share-canvas]');
      await page.waitForTimeout(400);
      const a = await layoutAudit();
      check(`${name} ${width}: no sideways scroll and no element past the viewport`, a.scrollW <= a.vw && a.bodyScrollW <= a.vw && a.offenders.length === 0, `${a.scrollW}/${a.vw} ${a.offenders.join('; ')}`);
      if (name === 'home') {
        const h = await page.evaluate(() => {
          const tabs = [...document.querySelectorAll('.lu-tab')].map((t) => { const r = t.getBoundingClientRect(); return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; });
          const rail = document.querySelector('.lu-shelf__rail');
          const rr = rail.getBoundingClientRect();
          return { tabs, rail: { l: Math.round(rr.left), r: Math.round(rr.right), scrollable: rail.scrollWidth > rail.clientWidth + 4 }, handleW: Math.round(document.querySelector('[data-handle]').getBoundingClientRect().width) };
        });
        check(`home ${width}: four tabs fit on screen (icon above label)`, h.tabs.length === 4 && h.tabs.every((t) => t.l >= -1 && t.r <= width + 1 && t.w >= 56 && t.h >= 40), JSON.stringify(h.tabs));
        check(`home ${width}: shelf rail scrolls inside its own box, handle is 36px`, h.rail.l >= -1 && h.rail.r <= width + 1 && h.rail.scrollable && h.handleW >= 36, JSON.stringify(h.rail));
      }
      if (name === 'widgets') {
        const b = await boardAudit();
        check(`widgets ${width}: single column, 12 cards, no overlaps`, b.cols === 1 && b.count === 12 && b.overlaps === 0 && b.outside === 0 && b.rows.length === 12, `cols=${b.cols} rows=${b.rows.length} minW=${b.minW}`);
      }
      if (name === 'theme') {
        const t = await page.evaluate(() => {
          const rects = [...document.querySelectorAll('.lu-theme-opt')].map((b) => b.getBoundingClientRect());
          const sizes = [...document.querySelectorAll('.lu-size')].map((b) => b.getBoundingClientRect());
          return { themes: rects.length, themeW: Math.round(Math.min(...rects.map((r) => r.width))), themeR: Math.round(Math.max(...rects.map((r) => r.right))), sizes: sizes.length, sizeW: Math.round(Math.min(...sizes.map((r) => r.width))), sizeH: Math.round(Math.min(...sizes.map((r) => r.height))) };
        });
        check(`theme ${width}: five readable swatch cards and four size buttons`, t.themes === 5 && t.themeW >= 150 && t.themeR <= width && t.sizes === 4 && t.sizeW >= 44 && t.sizeH >= 44, JSON.stringify(t));
      }
      if (name === 'share') {
        const c = await canvasInfo();
        check(`share ${width}: preview fits the frame and stays painted`, c.left >= 0 && c.right <= width && c.cssW >= 240 && c.distinct > 45, `css ${c.cssW}px [${c.left}..${c.right}] distinct=${c.distinct}`);
      }
      await shot(`${width}-${name}.png`);
    }
  }

  // ------------------------------------------------------- NETWORK/ERRORS
  check('network: zero external requests', externalRequests.length === 0, externalRequests.slice(0, 5).join(', '));
  check('console: no errors', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
  check('runtime: no uncaught page errors or failed requests', pageErrors.length === 0, pageErrors.slice(0, 5).join(' | '));
  writeFileSync(join(toolsDir, 'browser-report.json'), JSON.stringify({ results }, null, 2));
} catch (error) {
  check('browser check completed without throwing', false, String(error && error.stack ? error.stack.split('\n').slice(0, 4).join(' | ') : error));
} finally {
  await browser.close();
}

const passed = results.filter((r) => r.ok).length;
console.log(`\nSUMMARY: ${passed}/${results.length} checks passed, ${fails.length} failed`);
if (fails.length > 0) {
  console.log('FAILED CHECKS:');
  for (const f of fails) console.log(' - ' + f);
  process.exitCode = 1;
}
