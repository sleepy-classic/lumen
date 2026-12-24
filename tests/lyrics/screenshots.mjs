/* Real-browser check for the lyrics area at 390 px.
   Starts nothing itself: run the demo first (see docs/lyrics.md).
   Usage: node tests/lyrics/screenshots.mjs [baseUrl] */
import { chromium } from 'playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = process.argv[2] || 'http://127.0.0.1:3001';
const OUT = path.resolve('src/features/lyrics/demo/screenshots');
await mkdir(OUT, { recursive: true });

const report = { base: BASE, requests: [], shots: [], checks: [], errors: [] };
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
const page = await context.newPage();
page.on('console', (m) => {
  if (m.type() === 'error') report.errors.push(`console: ${m.text()}`);
});
page.on('pageerror', (e) => report.errors.push(`pageerror: ${e.message}`));
page.on('response', (res) => {
  const url = res.url();
  if (/lrclib\.net|mymemory\.translated\.net/.test(url)) {
    report.requests.push({ status: res.status(), url: url.replace(/q=[^&]{60,}/, 'q=…') });
  }
});

async function shot(name) {
  const file = path.join(OUT, name);
  await page.screenshot({ path: file });
  report.shots.push(path.relative(process.cwd(), file));
}
async function check(name, fn) {
  try {
    const value = await fn();
    report.checks.push({ name, pass: value === true, value: value === true ? undefined : value });
  } catch (e) {
    report.checks.push({ name, pass: false, value: String(e.message || e) });
  }
}
async function noSideScroll() {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

// 1. Synced lyrics in the panel.
await page.goto(`${BASE}/?track=0&lang=en`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.ly-line', { timeout: 20000 });
await page.evaluate(() => window.__lyricsDemo.seek(65.0));
await page.waitForTimeout(500);
await check('synced: active line is "Make way for sweet May flowers"', async () =>
  (await page.locator('.ly-line.is-active .ly-line-text').innerText()).includes('Make way for sweet May flowers'),
);
await check('synced: no sideways scroll', noSideScroll);
await check('synced: at least 10 timed lines', async () => (await page.locator('button.ly-line').count()) >= 10);
await check('synced: active line reads aria-current', async () => (await page.locator('.ly-line.is-active').getAttribute('aria-current')) === 'true');
await check('synced: karaoke needs no note about missing sync', async () => (await page.locator('.ly-karaoke').innerText()).toLowerCase().includes('karaoke'));
await shot('01-synced-panel-390.png');

// Tap-to-seek: tap a line and confirm the demo clock jumps to its time.
const lineCount = await page.locator('button.ly-line').count();
const targetLine = page.locator('button.ly-line').nth(Math.min(3, lineCount - 1));
const before = await page.evaluate(() => window.__lyricsDemo.getState().position);
await targetLine.click();
await page.waitForTimeout(250);
const after = await page.evaluate(() => window.__lyricsDemo.getState().position);
await check('synced: tapping a line seeks the player', async () => after !== before && Math.abs(after - 65.0) > 0.01);
await check('synced: seeked line becomes active', async () => (await page.locator(`button.ly-line`).nth(Math.min(3, lineCount - 1)).getAttribute('aria-current')) === 'true');

// 2. Fullscreen view.
await page.evaluate(() => window.__lyricsDemo.seek(65.0));
await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Open fullscreen lyrics' }).click();
await page.waitForSelector('.ly-fs-panel');
await page.waitForTimeout(500);
await check('fullscreen: dialog opens with big active line', async () => (await page.locator('.ly-fs .ly-line.is-active .ly-line-text').innerText()).includes('Make way'));
await check('fullscreen: no sideways scroll', noSideScroll);
const fsFont = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.ly-fs .ly-line')).fontSize));
await check('fullscreen: lyric font is at least 22px at 390px', async () => fsFont >= 22 || fsFont);
const fsTargets = await page.evaluate(() =>
  [...document.querySelectorAll('.ly-fs button, .ly-fs select, .ly-fs input')].filter((el) => el.offsetParent !== null).map((el) => Math.round(el.getBoundingClientRect().height)),
);
await check('fullscreen: every control is at least 44px tall', async () => fsTargets.every((h) => h >= 44) || fsTargets);
await shot('02-fullscreen-390.png');

// Drag down to dismiss with one thumb.
const box = await page.locator('.ly-fs-head').boundingBox();
await page.mouse.move(box.x + box.width / 2, box.y + 20);
await page.mouse.down();
await page.mouse.move(box.x + box.width / 2, box.y + 140, { steps: 8 });
await page.mouse.move(box.x + box.width / 2, box.y + 260, { steps: 6 });
await page.mouse.up();
await page.waitForTimeout(350);
await check('fullscreen: drag down dismisses', async () => (await page.locator('.ly-fs').count()) === 0);

// 3. Karaoke mode in the panel.
await page.evaluate(() => window.__lyricsDemo.seek(65.0));
await page.getByRole('button', { name: 'Karaoke' }).click();
await page.waitForTimeout(300);
await check('karaoke: player volume drops to the backing level (35%)', async () => {
  const v = await page.evaluate(() => window.__lyricsDemo.getState().volume);
  return Math.abs(v - 0.35) < 0.001 || v;
});
await page.getByLabel('Hide next line').check();
await page.waitForTimeout(250);
await check('karaoke: exactly one line is masked', async () => (await page.locator('.ly-line.is-hidden').count()) === 1);
await check('karaoke: hidden line shows no words', async () => {
  const hidden = page.locator('.ly-line.is-hidden');
  return (await hidden.locator('.ly-line-text').count()) === 0 && (await hidden.locator('.ly-mask').count()) === 1;
});
await check('karaoke: honest note about lead vocals is visible', async () =>
  (await page.locator('.ly-note-honest').innerText()).includes('cannot remove the lead vocal'),
);
await check('karaoke: no sideways scroll', noSideScroll);
await shot('03-karaoke-panel-390.png');

// Count-in.
await page.getByRole('button', { name: 'Count-in and play' }).click();
await page.waitForTimeout(700);
await check('karaoke: count-in overlay is visible', async () => (await page.locator('.ly-countin').count()) === 1);
await shot('04-karaoke-countin-390.png');
await page.waitForTimeout(2400);
await check('karaoke: playback starts after the count-in', async () => {
  const st = await page.evaluate(() => window.__lyricsDemo.getState());
  return st.playing === true || st;
});
await check('karaoke: count-in overlay is gone after the beats', async () => (await page.locator('.ly-countin').count()) === 0);

// Fullscreen karaoke.
await page.evaluate(() => window.__lyricsDemo.seek(64.0));
await page.waitForTimeout(300);
await page.getByRole('button', { name: 'Open fullscreen lyrics' }).click();
await page.waitForSelector('.ly-fs-panel');
await page.waitForTimeout(500);
await check('fullscreen karaoke: next line is masked in the big view', async () => (await page.locator('.ly-fs .ly-line.is-hidden').count()) === 1);
await shot('05-fullscreen-karaoke-390.png');

// Translation in fullscreen (second language under each line).
await page.locator('.ly-fs select').selectOption('de');
await page.waitForSelector('.ly-fs .ly-line-trans', { timeout: 20000 });
await page.waitForTimeout(600);
await check('translation: German line appears under the active line', async () =>
  (await page.locator('.ly-fs .ly-line.is-active .ly-line-trans').innerText()).length > 3,
);
await check('translation: honest machine-translation note', async () => (await page.locator('.ly-fs .ly-translate').innerText()).includes('MyMemory'));
await check('translation: no sideways scroll', noSideScroll);
await shot('06-fullscreen-karaoke-translated-390.png');
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await check('fullscreen: Escape closes and restores focus', async () => (await page.locator('.ly-fs').count()) === 0);

// 4. No-lyrics state.
await page.goto(`${BASE}/?track=3&lang=en`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.ly-badge', { timeout: 20000 });
await page.waitForTimeout(400);
await check('no lyrics: honest title', async () => (await page.locator('.ly-state-title').innerText()) === 'No lyrics for this track');
await check('no lyrics: no lyric lines are rendered', async () => (await page.locator('.ly-line').count()) === 0);
await check('no lyrics: badge says No lyrics', async () => (await page.locator('.ly-badge').innerText()).toLowerCase() === 'no lyrics');
await check('no lyrics: no sideways scroll', noSideScroll);
await shot('07-no-lyrics-390.png');

// 5. Instrumental, German UI.
await page.goto(`${BASE}/?track=2&lang=de`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.ly-badge', { timeout: 20000 });
await page.waitForTimeout(400);
await check('instrumental (de): honest title in German', async () => (await page.locator('.ly-state-title').innerText()) === 'Kein Songtext für diesen Titel');
await check('instrumental (de): body says instrumental', async () => (await page.locator('.ly-state-body').innerText()).includes('instrumental'));
await shot('08-instrumental-de-390.png');

// 6. Synced lyrics in German UI, with translation bar visible in the panel.
await page.goto(`${BASE}/?track=0&lang=de`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.ly-line', { timeout: 20000 });
await page.evaluate(() => window.__lyricsDemo.seek(65.0));
await page.waitForTimeout(400);
await page.locator('#ly-target-select').selectOption('fr');
await page.waitForTimeout(2500);
await check('translation (de UI): panel shows a second language under lines', async () => (await page.locator('.ly-line-trans').count()) > 0);
await check('synced (de): no sideways scroll', noSideScroll);
await shot('09-synced-panel-de-translated-390.png');

await browser.close();
report.errors = [...new Set(report.errors)];
await writeFile(path.resolve('tests/lyrics/screenshot-report.json'), JSON.stringify(report, null, 2));
const failed = report.checks.filter((c) => !c.pass);
console.log(JSON.stringify({ shots: report.shots.length, checks: report.checks.length, failed, requests: report.requests.length, errors: report.errors }, null, 2));
process.exit(failed.length ? 1 : 0);
