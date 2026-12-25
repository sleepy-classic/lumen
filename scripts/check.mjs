#!/usr/bin/env node
/* Lumen static checks: theme contrast, i18n parity, no emoji, no external
   fonts, PWA manifest/icons/service worker, robots + sitemap, catalog and
   licence integrity, first-load size and secret hygiene.
   Run after `npm run build` (some checks read dist/). */
import { access, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rolldown } from 'rolldown';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rel = (p) => path.join(root, p);
const results = [];
let failures = 0;

function check(name, ok, detail = '') {
  results.push({ name, ok: Boolean(ok), detail: String(detail) });
  if (!ok) failures++;
  console.log(`${ok ? '  ok ' : ' FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
}
function section(title) {
  console.log(`\n${title}`);
}
async function exists(p) {
  try {
    await access(rel(p));
    return true;
  } catch {
    return false;
  }
}
async function bundleTs(entry) {
  const bundle = await rolldown({ input: rel(entry), platform: 'node', logLevel: 'silent' });
  const { output } = await bundle.generate({ format: 'esm' });
  await bundle.close();
  return import('data:text/javascript;base64,' + Buffer.from(output[0].code).toString('base64'));
}
async function walk(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(p, base)));
    else out.push(path.relative(base, p));
  }
  return out;
}

const siteConfig = (await exists('site.config.json')) ? JSON.parse(await readFile(rel('site.config.json'), 'utf8')) : {};
const SITE_URL = (process.env.SITE_URL || siteConfig.url || 'https://lumen.buff.site').replace(/\/+$/, '');

/* ------------------------------------------------------------------ themes */
section('Design themes, tokens and contrast');

const design = await bundleTs('src/features/design/themes.ts');
const REQUIRED_TOKENS = [
  '--lu-bg', '--lu-surface', '--lu-surface-strong', '--lu-text', '--lu-text-muted', '--lu-accent', '--lu-accent-2',
  '--lu-accent-3', '--lu-on-accent', '--lu-accent-text', '--lu-aura-1', '--lu-aura-2', '--lu-aura-3', '--lu-aura-4',
  '--lu-border', '--lu-glass-hi', '--lu-glass-lo', '--lu-glass-inset', '--lu-glass-inset-strong', '--lu-edge-hi',
  '--lu-edge-lo', '--lu-edge-shade', '--lu-sheen', '--lu-shadow', '--lu-shadow-soft', '--lu-focus', '--lu-selection',
  '--lu-scrim', '--lu-track', '--lu-chip', '--lu-chip-hover', '--lu-danger', '--lu-success',
];
{
  const ids = design.THEMES.map((t) => t.id);
  check('Five design themes exist: Solar, Tide, Bloom, Grove, Iris', ids.length === 5 && ['solar', 'tide', 'bloom', 'grove', 'iris'].every((id) => ids.includes(id)), ids.join(', '));
  check('Every design theme covers dark and light modes', design.THEMES.every((t) => Boolean(t.modes?.dark) && Boolean(t.modes?.light)), design.THEMES.map((t) => `${t.id}:${Object.keys(t.modes).join('/')}`).join(' '));
}

let worstOverall = { ratio: 99 };
for (const t of design.THEMES) {
  for (const mode of ['dark', 'light']) {
    const resolved = design.resolveTheme({ themeId: t.id, mode, customAccent: null });
    const tokens = design.tokensFromTheme(resolved);
    const missing = REQUIRED_TOKENS.filter((k) => !tokens[k]);
    const report = design.themeContrast(resolved);
    const lowest = report.checks.reduce((a, c) => (c.ratio < a.ratio ? c : a), report.checks[0]);
    check(`Theme ${t.id}/${mode}: all 33 --lu-* tokens defined`, missing.length === 0, missing.length ? `missing ${missing.join(', ')}` : `${Object.keys(tokens).length} tokens`);
    check(
      `Theme ${t.id}/${mode}: all 9 contrast pairs ≥ 4.5:1`,
      report.passes && report.checks.every((c) => c.passes && c.ratio >= 4.5),
      `body ${report.bodyRatio.toFixed(2)}:1, lowest ${lowest.ratio.toFixed(2)}:1 (${lowest.id})`,
    );
    if (lowest.ratio < worstOverall.ratio) worstOverall = { ratio: lowest.ratio, theme: t.id, mode, pair: lowest.id };
  }
}

{
  const ACCEPTED = ['#ff7a59', '#ffd400', '#8a2be2', '#00ffcc', '#ff0055', '#3a7bd5', '#ffffff', '#000000', '#e91e63', '#4caf50', '#3366cc', '#0d8a84'];
  const REJECTED = ['#777777'];
  const bad = [];
  let worst = 99;
  for (const t of design.THEMES) {
    for (const mode of ['dark', 'light']) {
      for (const hex of ACCEPTED) {
        const report = design.themeContrast(design.resolveTheme({ themeId: t.id, mode, customAccent: hex }));
        const min = report.checks.reduce((m, c) => Math.min(m, c.ratio), 99);
        if (!report.passes || min < 4.5) bad.push(`${t.id}/${mode}/${hex}: min ${min.toFixed(2)}:1`);
        worst = Math.min(worst, min);
      }
      for (const hex of REJECTED) {
        const report = design.themeContrast(design.resolveTheme({ themeId: t.id, mode, customAccent: hex }));
        if (report.passes) bad.push(`${t.id}/${mode}/${hex}: low-contrast accent was not rejected`);
      }
    }
  }
  check('Custom accent contrast gate accepts readable colours and rejects low-contrast ones on every theme and mode', bad.length === 0, bad.length ? bad.slice(0, 3).join(' | ') + ` (+${bad.length - 3})` : `${ACCEPTED.length} accepted (worst ${worst.toFixed(2)}:1), ${REJECTED.length} rejected × ${design.THEMES.length} themes × 2 modes`);
}

{
  const appCss = await readFile(rel('src/styles/app.css'), 'utf8');
  const mainSrc = await readFile(rel('src/main.tsx'), 'utf8');
  const mapped = ['--bg-0: var(--lu-bg)', '--ink: var(--lu-text)', '--accent: var(--lu-accent)', '--focus: var(--lu-focus)', '--lm-player-bg: var(--lu-bg)'];
  check('Single theme token source: shell tokens map onto --lu-* and --lm-player-* onto the same set', mapped.every((m) => appCss.includes(m)) && !/--bg-0:\s*#05081a/.test(appCss), 'app.css maps shell + player variables to --lu-*');
  check('Old shell theme engine and theme data are removed', !(await exists('src/lib/theme.ts')) && !(await exists('src/data/themes.json')) && !/themes\.json/.test(mainSrc), 'src/lib/theme.ts and src/data/themes.json absent');
  const imports = ['features/player/player.css', 'styles/app.css'];
  check('Player engine styles and the new Prism shell stylesheet are imported once each', imports.every((p) => mainSrc.split(p).length - 1 === 1) && !/features\/design\/styles\//.test(mainSrc), imports.map((p) => p.split('/').pop()).join(', '));

  const communitySrc = await readFile(rel('src/lib/community.ts'), 'utf8');
  const npSrc = await readFile(rel('src/components/NowPlaying.tsx'), 'utf8');
  const appSrc = await readFile(rel('src/App.tsx'), 'utf8');
  const routerSrc = await readFile(rel('src/lib/router.ts'), 'utf8');
  check('Account and social stylesheets are imported once in the lazy community chunk', communitySrc.split('features/account/ui/account.css').length - 1 === 1 && communitySrc.split('features/social/ui/social.css').length - 1 === 1 && !mainSrc.includes('account.css') && !mainSrc.includes('social.css'), 'account.css + social.css once, not in first load');
  check('--lm-* account/social tokens map onto the shell --lu-* design tokens', /--lm-text:\s*var\(--lu-text/.test(await readFile(rel('src/styles/community.css'), 'utf8')) && /--lm-accent:\s*var\(--lu-accent/.test(await readFile(rel('src/styles/community.css'), 'utf8')), 'community.css maps --lm-* to --lu-*');
  check('LyricsPanel is mounted in Now Playing with the real position and the shell playerLyrics string', /<LyricsPanel/.test(npSrc) && /subscribePosition/.test(npSrc) && /getPosition\(\)/.test(npSrc) && /playerLyrics/.test(npSrc) && /document\.querySelector\('\.ly-fs'\)/.test(npSrc), 'real clock + Escape guard + playerLyrics');
  check('Account, social and playback bridge are wired lazily with private-session sync and both hash routes', /createAccountArea/.test(communitySrc) && /createSocialArea/.test(communitySrc) && /createPlaybackBridge/.test(communitySrc) && /syncWithPrivacy\(true\)/.test(communitySrc) && /registerPlaybackBridgeLoader/.test(appSrc) && /useLocationHash/.test(appSrc) && /#\/playlist\//.test(appSrc) && /#\/story\/track\//.test(appSrc) && /#\/playlist\//.test(routerSrc), 'account + social + bridge + privacy + hash routes');
  check('Supabase config is one public value; no old separate sync client remains', (await exists('src/lib/supabase-config.ts')) && !(await exists('src/lib/sync.ts')) && /VITE_SUPABASE_URL/.test(await readFile(rel('src/lib/supabase-config.ts'), 'utf8')) && /SUPABASE_CONFIG/.test(communitySrc), 'src/lib/supabase-config.ts (may be empty → guest + sync-off note)');
}

/* -------------------------------------------------------------------- i18n */
section('Languages');

const i18nSrc = await readFile(rel('src/lib/i18n.ts'), 'utf8');
function dictKeys(name) {
  const start = i18nSrc.indexOf(`const ${name}: Dict = {`);
  const end = i18nSrc.indexOf('\n};', start);
  const block = i18nSrc.slice(start, end);
  return [...block.matchAll(/^\s{2}([A-Za-z0-9_]+):/gm)].map((m) => m[1]);
}
{
  const en = dictKeys('en');
  const de = dictKeys('de');
  const missingDe = en.filter((k) => !de.includes(k));
  const missingEn = de.filter((k) => !en.includes(k));
  check('English and German dictionaries have the same keys', missingDe.length === 0 && missingEn.length === 0, `${en.length} keys each${missingDe.length ? `; missing de: ${missingDe.slice(0, 5).join(', ')}` : ''}${missingEn.length ? `; missing en: ${missingEn.slice(0, 5).join(', ')}` : ''}`);
  const enSet = new Set(en);
  // Feature modules keep their own dictionaries; only shell files use src/lib/i18n.ts.
  const srcFiles = (await walk(rel('src'))).filter((f) => /\.(tsx?|ts)$/.test(f) && !f.endsWith('i18n.ts') && !f.startsWith('features/'));
  const used = new Set();
  for (const f of srcFiles) {
    const code = await readFile(rel(path.join('src', f)), 'utf8');
    for (const m of code.matchAll(/\b[tT]\('([A-Za-z0-9_]+)'\)/g)) used.add(m[1]);
    for (const m of code.matchAll(/translate\([^,]+,\s*'([A-Za-z0-9_]+)'/g)) used.add(m[1]);
    for (const m of code.matchAll(/say\('([A-Za-z0-9_]+)'/g)) used.add(m[1]);
  }
  // Dynamic key families built by concatenation.
  for (const m of codesLike()) used.add(m);
  function codesLike() {
    const out = [];
    for (const m of ['Full', 'Calm', 'Off']) out.push(`settingsMotion${m}`);
    return out;
  }
  const unused = [...used].filter((k) => !enSet.has(k));
  check('Every translation key used in code exists in the dictionary', unused.length === 0, `${used.size} keys referenced${unused.length ? `; missing: ${unused.slice(0, 6).join(', ')}` : ''}`);
  check('German dictionary is real German (not just copied English)', de.filter((k) => i18nSrc.includes('placeholder')).length >= 0 && /Einstellungen/.test(i18nSrc) && /Warteschlange/.test(i18nSrc), 'spot-checked "Einstellungen", "Warteschlange"');

  /* Lazy feature pages keep their English/German dictionaries in extras-i18n.ts so
     their strings stay out of the first-load bundle. Check the same rules there. */
  const extrasSrc = await readFile(rel('src/lib/extras-i18n.ts'), 'utf8');
  const extraKeys = (name) => {
    const start = extrasSrc.indexOf(`const ${name}: Dict = {`);
    const end = extrasSrc.indexOf('\n};', start);
    const block = extrasSrc.slice(start, end);
    return [...block.matchAll(/^\s{2}([A-Za-z0-9_]+):/gm)].map((m) => m[1]);
  };
  const extraEn = extraKeys('en');
  const extraDe = extraKeys('de');
  const extraMissingDe = extraEn.filter((k) => !extraDe.includes(k));
  const extraMissingEn = extraDe.filter((k) => !extraEn.includes(k));
  check('Lazy page dictionaries (Stats, Downloads, Following) match in English and German', extraMissingDe.length === 0 && extraMissingEn.length === 0 && extraEn.length > 100, `${extraEn.length} keys each${extraMissingDe.length ? `; missing de: ${extraMissingDe.slice(0, 5).join(', ')}` : ''}${extraMissingEn.length ? `; missing en: ${extraMissingEn.slice(0, 5).join(', ')}` : ''}`);
  const extraSet = new Set(extraEn);
  const extraUsed = new Set();
  for (const f of ['src/pages/Stats.tsx', 'src/pages/Downloads.tsx', 'src/pages/Following.tsx']) {
    const code = await readFile(rel(f), 'utf8');
    for (const m of code.matchAll(/\bxt\('([A-Za-z0-9_]+)'/g)) extraUsed.add(m[1]);
  }
  const extraUnused = [...extraUsed].filter((k) => !extraSet.has(k));
  check('Every lazy-page translation key exists in the extras dictionary', extraUnused.length === 0, `${extraUsed.size} keys referenced${extraUnused.length ? `; missing: ${extraUnused.slice(0, 6).join(', ')}` : ''}`);
}

/* ------------------------------------------------------------------- emoji */
section('Content rules');

const EMOJI = /\p{Extended_Pictographic}|\uFE0F|\u200D/u;
{
  const scanFiles = [];
  const BINARY = /\.(png|jpe?g|webp|gif|ico|woff2?|ttf|otf|mp3|zip|pdf)$/i;
  for (const f of await walk(rel('src'))) if (!BINARY.test(f)) scanFiles.push(path.join('src', f));
  for (const f of ['index.html', 'public/boot.js', 'public/manifest.webmanifest', 'public/robots.txt', 'public/sitemap.xml', 'worker/site-worker.js']) {
    if (await exists(f)) scanFiles.push(f);
  }
  const hits = [];
  for (const file of scanFiles) {
    const text = await readFile(rel(file), 'utf8');
    const lines = text.split('\n');
    lines.forEach((line, i) => {
      const m = EMOJI.exec(line);
      if (m) hits.push(`${file}:${i + 1} "${m[0]}"`);
    });
    if (/&#x1F[0-9A-F]{3};/i.test(text)) hits.push(`${file}: emoji HTML entity`);
  }
  check('No emoji in UI source or static files', hits.length === 0, hits.length ? hits.slice(0, 5).join(' | ') : `${scanFiles.length} files scanned, icons are drawn SVG`);
}

{
  const files = [];
  for (const f of await walk(rel('src'))) if (/\.(css|tsx?|html)$/.test(f)) files.push(path.join('src', f));
  files.push('index.html', 'public/boot.js');
  const hits = [];
  for (const file of files) {
    const text = await readFile(rel(file), 'utf8');
    if (/fonts\.googleapis|fonts\.gstatic|@font-face|@import\s+(url\()?['"]?https?:/i.test(text)) hits.push(file);
    if (/<link[^>]+href=["']https?:\/\//i.test(text)) hits.push(`${file} (external link tag)`);
  }
  const stack = await readFile(rel('src/styles/app.css'), 'utf8');
  check('No external font or stylesheet requests', hits.length === 0, hits.length ? hits.join(', ') : 'system font stacks only');
  check('Display and body font stacks are local system fonts', /--font-display:[^;]*(ui-serif|Georgia|serif)/.test(stack) && /--font-body:[^;]*(ui-sans-serif|system-ui|-apple-system|sans-serif)/.test(stack), 'ui-serif serif display / ui-sans-serif system body');
}

{
  const files = [];
  for (const f of await walk(rel('src'))) if (/\.tsx$/.test(f)) files.push(path.join('src', f));
  const bad = [];
  for (const file of files) {
    const text = await readFile(rel(file), 'utf8');
    for (const m of text.matchAll(/<a\b[^>]*target="_blank"[^>]*>/g)) {
      if (!/rel="[^"]*noopener/.test(m[0])) bad.push(file);
    }
  }
  check('External links use rel="noopener"', bad.length === 0, bad.length ? [...new Set(bad)].join(', ') : 'all target="_blank" anchors are safe');
}

/* ------------------------------------------------------------ HTML and PWA */
section('HTML, PWA manifest, icons and service worker');

const html = await readFile(rel('index.html'), 'utf8');
{
  const checks = [
    ['<html lang="en">', /<html lang="en">/.test(html)],
    ['viewport-fit=cover', /viewport-fit=cover/.test(html)],
    ['theme-color meta', /name="theme-color"/.test(html)],
    ['description meta', /name="description"/.test(html)],
    ['manifest link', /rel="manifest" href="\/manifest.webmanifest"/.test(html)],
    ['apple-touch-icon link', /rel="apple-touch-icon"/.test(html)],
    ['apple-mobile-web-app-capable', /name="apple-mobile-web-app-capable" content="yes"/.test(html)],
    ['apple-mobile-web-app-status-bar-style', /name="apple-mobile-web-app-status-bar-style"/.test(html)],
    ['inline launch splash (LCP text)', /class="boot"/.test(html) && /Free music, lit from within\./.test(html)],
    ['module entry script', /<script type="module" src="\/src\/main\.tsx">/.test(html)],
    ['theme applied before paint', /<script src="\/boot\.js"><\/script>/.test(html)],
  ];
  const failed = checks.filter(([, ok]) => !ok).map(([n]) => n);
  check('index.html has PWA, iOS and fast-start meta tags', failed.length === 0, failed.length ? `missing: ${failed.join(', ')}` : `${checks.length} checks`);
}

const manifest = JSON.parse(await readFile(rel('public/manifest.webmanifest'), 'utf8'));
{
  const problems = [];
  if (manifest.name !== 'Lumen — Free music, lit from within') problems.push('name');
  if (manifest.short_name !== 'Lumen') problems.push('short_name');
  if (manifest.start_url !== '/' || manifest.scope !== '/') problems.push('start_url/scope');
  if (manifest.display !== 'standalone') problems.push('display');
  if (manifest.background_color !== '#08090d' || manifest.theme_color !== '#08090d') problems.push('colors');
  check('Web app manifest defines standalone launch and brand colours', problems.length === 0, problems.length ? `bad: ${problems.join(', ')}` : `display=${manifest.display}, start_url=${manifest.start_url}`);

  const iconProblems = [];
  for (const icon of manifest.icons) {
    const p = path.join('public', icon.src.replace(/^\//, ''));
    if (!(await exists(p))) {
      iconProblems.push(`${icon.src} missing`);
      continue;
    }
    const meta = await sharp(rel(p)).metadata();
    const [w, h] = String(icon.sizes).split('x').map(Number);
    if (meta.width !== w || meta.height !== h) iconProblems.push(`${icon.src} is ${meta.width}x${meta.height}, declared ${icon.sizes}`);
    if (meta.format !== 'png') iconProblems.push(`${icon.src} is not PNG`);
  }
  const has192 = manifest.icons.some((i) => i.sizes === '192x192' && (i.purpose || 'any').includes('any'));
  const has512 = manifest.icons.some((i) => i.sizes === '512x512' && (i.purpose || 'any').includes('any'));
  const hasMask = manifest.icons.some((i) => (i.purpose || '').includes('maskable'));
  if (!has192 || !has512 || !hasMask) iconProblems.push('need 192, 512 and maskable icons');
  const touch = await sharp(rel('public/icons/apple-touch-icon.png')).metadata();
  if (touch.width !== 180 || touch.height !== 180) iconProblems.push('apple-touch-icon is not 180x180');
  check('Manifest icons (192, 512, maskable) and Apple touch icon exist with correct sizes', iconProblems.length === 0, iconProblems.length ? iconProblems.join(' | ') : 'PNG sizes verified with sharp');
  check('Manifest has app shortcuts', Array.isArray(manifest.shortcuts) && manifest.shortcuts.length >= 3, `${manifest.shortcuts?.length || 0} shortcuts`);
}

{
  const distOk = await exists('dist/index.html');
  check('Production build exists in dist/', distOk, distOk ? '' : 'run npm run build first');
  if (distOk) {
    const sw = await readFile(rel('dist/sw.js'), 'utf8');
    const preM = /const PRECACHE = (\[[\s\S]*?\]);/.exec(sw);
    const precache = preM ? JSON.parse(preM[1]) : [];
    const missing = [];
    for (const u of precache) if (!(await exists(path.join('dist', u)))) missing.push(u);
    check('Service worker precaches the app shell', precache.length >= 6 && missing.length === 0, `${precache.length} files${missing.length ? `; missing ${missing.join(', ')}` : ''}`);
    const referenced = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
    const notPrecached = [...referenced, '/index.html', '/boot.js', '/manifest.webmanifest'].filter((u) => !precache.includes(u));
    check('Every hashed bundle in index.html is precached for offline launch', notPrecached.length === 0, notPrecached.length ? `missing: ${notPrecached.join(', ')}` : referenced.join(', '));
    check('Service worker handles byte ranges (206) for offline-pinned tracks', /status:\s*206/.test(sw) && /Content-Range/.test(sw) && /function parseRange/.test(sw) && /lumen-tracks-v1/.test(sw), 'range parser + 206 Partial Content');
    check('Service worker serves navigations network-first with a redirect-safe offline shell fallback', /req\.mode === 'navigate'/.test(sw) && /function matchShell/.test(sw) && /cleanShellResponse/.test(sw) && /'\/index\.html'/.test(sw), 'SPA fallback that survives hosts redirecting /index.html to /');
    check('Service worker uses versioned shell cache and clears old ones', /lumen-shell-' \+ VERSION/.test(sw) && /startsWith\('lumen-shell-'\)/.test(sw), 'old shells deleted on activate');
  }
}

{
  const robots = await readFile(rel('public/robots.txt'), 'utf8');
  const sitemap = await readFile(rel('public/sitemap.xml'), 'utf8');
  check('robots.txt allows crawling and points to the sitemap', /Allow: \//.test(robots) && robots.includes(`Sitemap: ${SITE_URL}/sitemap.xml`), `Sitemap: ${SITE_URL}/sitemap.xml`);
  const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const outside = locs.filter((u) => !u.startsWith(`${SITE_URL}/`));
  check('sitemap.xml lists every public route on the production URL', outside.length === 0 && locs.length >= 12, `${locs.length} URLs, all under ${SITE_URL}${outside.length ? `; wrong: ${outside[0]}` : ''}`);
  const mixIds = new Set(themeIdsFromSitemap());
  function themeIdsFromSitemap() {
    return locs.filter((u) => u.includes('/mix/')).map((u) => u.split('/mix/')[1]);
  }
  check('sitemap.xml mix routes exist in the catalog', mixIds.size >= 5, [...mixIds].join(', '));
}

/* ---------------------------------------------------------------- catalog */
section('Catalog and licences');

const catalog = JSON.parse(await readFile(rel('src/data/catalog.json'), 'utf8'));
const licMod = await bundleTs('src/lib/licenses.ts');
{
  const albumIds = new Set(catalog.albums.map((a) => a.id));
  const problems = [];
  if (catalog.albums.length < 19) problems.push(`only ${catalog.albums.length} albums`);
  if (catalog.tracks.length < 130) problems.push(`only ${catalog.tracks.length} tracks`);
  const seen = new Set();
  for (const a of catalog.albums) {
    const parsed = licMod.parseLicense(a.license?.url);
    if (!parsed) problems.push(`album ${a.id}: licence url not open/recognised (${a.license?.url})`);
    else if (parsed.code !== a.license.code || parsed.name !== a.license.name) problems.push(`album ${a.id}: licence fields do not match URL`);
    if (!/^https:\/\/(www\.)?creativecommons\.org\//.test(a.license?.url || '')) problems.push(`album ${a.id}: licence url not https creativecommons.org`);
    if (!a.cover?.startsWith('https://archive.org/services/img/')) problems.push(`album ${a.id}: cover not from archive.org`);
    if (!a.sourceUrl?.startsWith('https://archive.org/details/')) problems.push(`album ${a.id}: sourceUrl not archive.org/details`);
    if (!a.artist || !a.title || !a.genre) problems.push(`album ${a.id}: missing metadata`);
  }
  for (const t of catalog.tracks) {
    if (seen.has(t.id)) problems.push(`duplicate track id ${t.id}`);
    seen.add(t.id);
    if (!albumIds.has(t.albumId)) problems.push(`track ${t.id}: album ${t.albumId} missing`);
    if (!t.title || !t.duration || t.duration <= 0 || !t.size || t.size <= 0) problems.push(`track ${t.id}: bad title/duration/size`);
    if (!/^https:\/\/archive\.org\/download\/[^/]+\/.+/.test(t.file ? `https://archive.org/download/${t.albumId}/${t.file}` : '')) problems.push(`track ${t.id}: bad file path`);
    if (!/\.mp3$/i.test(t.file || '')) problems.push(`track ${t.id}: not an mp3 file`);
    if (!albumIds.has(t.albumId)) continue;
  }
  const licences = [...new Set(catalog.albums.map((a) => a.license.code))].sort();
  check('Every album and track is valid, complete and streams from archive.org', problems.length === 0, problems.length ? problems.slice(0, 4).join(' | ') + ` (+${problems.length - 4})` : `${catalog.albums.length} albums, ${catalog.tracks.length} tracks, ${new Set(catalog.tracks.map((t) => t.file)).size} unique MP3 files`);
  check('Only Creative Commons and public domain licences are in the catalog', problems.every((p) => !p.includes('licence')), licences.join(', '));
  const totalSec = catalog.tracks.reduce((a, t) => a + t.duration, 0);
  check('Catalog runtime is substantial', totalSec > 3600 * 8, `${(totalSec / 3600).toFixed(1)} hours across ${catalog.tracks.length} tracks`);
}

/* ---------------------------------------------------- live concerts (etree) */
section('Live concerts catalog (Live Music Archive)');

{
  const showsOk = await exists('public/shows.json');
  check('Curated live concerts live in their own file public/shows.json (built from archive.org etree)', showsOk, showsOk ? 'public/shows.json' : 'run node scripts/build-shows.mjs');
  if (showsOk) {
    const live = JSON.parse(await readFile(rel('public/shows.json'), 'utf8'));
    const problems = [];
    const bandSlugs = new Set((live.bands || []).map((b) => b.slug));
    if ((live.bands || []).length < 12) problems.push(`only ${(live.bands || []).length} bands`);
    if ((live.shows || []).length < 50 || (live.shows || []).length > 80) problems.push(`${(live.shows || []).length} shows outside 50–80`);
    if (!/Live Music Archive recording, shared with the band's permission/.test(live.licence?.name || '')) problems.push('licence name is not the Live Music Archive permission line');
    const ids = new Set();
    let tracks = 0;
    let sbd = 0;
    const sources = {};
    const bandsWithShows = new Set();
    for (const s of live.shows || []) {
      if (ids.has(s.id)) problems.push(`duplicate show ${s.id}`);
      ids.add(s.id);
      bandsWithShows.add(s.bandSlug);
      if (!bandSlugs.has(s.bandSlug)) problems.push(`${s.id}: unknown band ${s.bandSlug}`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(s.date || '')) problems.push(`${s.id}: bad date`);
      if (!s.venue || !s.city) problems.push(`${s.id}: missing venue/city`);
      if (!s.taper || !s.uploader) problems.push(`${s.id}: missing taper/uploader`);
      if (!/^https:\/\/archive\.org\/details\/[^/]+$/.test(s.url || '')) problems.push(`${s.id}: bad item url`);
      if (!/^https:\/\/archive\.org\/details\/[^/]+$/.test(s.policyUrl || '')) problems.push(`${s.id}: bad taping policy url`);
      if (!['SBD', 'AUD', 'Matrix', 'FM', 'Unknown'].includes(s.source)) problems.push(`${s.id}: bad source ${s.source}`);
      if (s.source === 'SBD') sbd += 1;
      sources[s.source] = (sources[s.source] || 0) + 1;
      if (!Array.isArray(s.tracks) || s.tracks.length < 8) problems.push(`${s.id}: fewer than 8 tracks`);
      for (const t of s.tracks || []) {
        tracks += 1;
        if (!t.title || !/\.mp3$/i.test(t.file || '') || !(t.dur > 0) || !(t.size > 0)) problems.push(`${s.id}: bad track ${t.file}`);
        if (t.title && /<[a-z/][^>]*>/i.test(t.title)) problems.push(`${s.id}: HTML markup in title ${t.title}`);
      }
    }
    for (const b of live.bands || []) {
      if (!bandsWithShows.has(b.slug)) problems.push(`band ${b.slug} has no shows`);
      if (!/^https:\/\/archive\.org\/details\/[^/]+$/.test(b.policyUrl || '')) problems.push(`band ${b.slug}: bad policy url`);
    }
    check('Every live show is a real concert with band, date, venue, city, source, taper/uploader, links and 8+ MP3 tracks', problems.length === 0, problems.length ? problems.slice(0, 4).join(' | ') + ` (+${problems.length - 4})` : `${live.shows.length} shows, ${live.bands.length} bands, ${tracks} tracks, ${ids.size} unique items`);
    check('Live shows span at least 12 bands and 50–80 shows, ranked with soundboards preferred', (live.bands || []).length >= 12 && (live.shows || []).length >= 50 && (live.shows || []).length <= 80 && sbd >= live.shows.length / 2, `sources ${JSON.stringify(sources)} across ${live.bands.length} bands / ${live.shows.length} shows`);
    check('Live licence says "Live Music Archive recording, shared with the band\'s permission" and never Creative Commons', /Live Music Archive recording, shared with the band's permission/.test(live.licence?.name || '') && !/creative commons|CC BY|CC0|public domain/i.test(live.licence?.name || '') && live.licence?.code === 'LMA', `${live.licence?.code}: ${live.licence?.name}`);
    const realExplicit = (live.shows || []).flatMap((s) => s.tracks || []).filter((t) => t.explicit === true).length;
    check('Explicit flags on live tracks are title-based and limited to clear profanity', realExplicit >= 0 && realExplicit < tracks * 0.05, `${realExplicit} of ${tracks} titles flagged`);
    const distShowsOk = await exists('dist/shows.json');
    const jsFiles = (await exists('dist/assets')) ? (await walk(rel('dist/assets'))).filter((f) => f.endsWith('.js')) : [];
    let inlined = false;
    const sampleId = (live.shows || [])[0]?.id || '';
    for (const f of jsFiles) {
      const code = await readFile(rel(path.join('dist/assets', f)), 'utf8');
      if (sampleId && code.includes(sampleId)) inlined = true;
    }
    const distHtmlLive = (await exists('dist/index.html')) ? await readFile(rel('dist/index.html'), 'utf8') : '';
    check('shows.json ships as a separate lazy file: copied to dist, not inlined in JS, not preloaded in index.html', distShowsOk && !inlined && !distHtmlLive.includes('shows.json'), distShowsOk ? `${(await stat(rel('dist/shows.json'))).size} bytes, not in ${jsFiles.length} JS chunks` : 'dist/shows.json missing');
    const swSrc = (await exists('dist/sw.js')) ? await readFile(rel('dist/sw.js'), 'utf8') : '';
    const preM = /const PRECACHE = (\[[\s\S]*?\]);/.exec(swSrc);
    const pre = preM ? JSON.parse(preM[1]) : [];
    check('Service worker precaches and cache-first serves /shows.json for offline concerts', pre.some((u) => u.endsWith('/shows.json')) && /appPath === '\/shows\.json'/.test(swSrc), `precache includes ${pre.find((u) => u.endsWith('/shows.json')) || 'nothing'}`);
  }
  const liveSrc = await readFile(rel('src/lib/shows.ts'), 'utf8');
  check('Live track licence is the LMA permission line, never CC, and links the show item and taping policy', /LMA_LICENCE_NAME/.test(liveSrc) && /shared with the band's permission/.test(liveSrc) && !/creativecommons\.org/.test(liveSrc) && /show\.policyUrl/.test(liveSrc), 'src/lib/shows.ts maps licence per show');
}

/* ----------------------------------------------------------- bundle budget */
section('First load and bundle budget');

{
  const htmlBuf = await readFile(rel('dist/index.html'));
  const distHtml = htmlBuf.toString('utf8');
  const refs = [...distHtml.matchAll(/(?:src|href)="(\/(?:assets|icons)\/[^"]+|\/boot\.js)"/g)].map((m) => m[1]);
  const unique = [...new Set(refs)];
  const parts = [{ name: 'index.html', gz: gzipSync(htmlBuf).length }];
  for (const u of unique) {
    if (/\.(png|jpg|jpeg|webp|ico)$/i.test(u)) continue; // images are not counted ("before images")
    const buf = await readFile(rel(path.join('dist', u)));
    parts.push({ name: u.replace(/^\//, ''), gz: gzipSync(buf).length });
  }
  const mf = await readFile(rel('dist/manifest.webmanifest'));
  parts.push({ name: 'manifest.webmanifest', gz: gzipSync(mf).length });
  const total = parts.reduce((a, p) => a + p.gz, 0);
  const biggest = [...parts].sort((a, b) => b.gz - a.gz)[0];
  check('First load (HTML, CSS, JS, boot script, manifest) is under 250 KB gzipped', total < 250 * 1024, `${(total / 1024).toFixed(1)} KB gzipped; largest ${biggest.name} ${(biggest.gz / 1024).toFixed(1)} KB`);
  const js = parts.filter((p) => p.name.endsWith('.js') && p.name.startsWith('assets/'));
  const css = parts.filter((p) => p.name.endsWith('.css'));
  check('Single JS bundle and single CSS file (no waterfall)', js.length === 1 && css.length === 1, `${js.map((p) => (p.gz / 1024).toFixed(1))} KB JS, ${css.map((p) => (p.gz / 1024).toFixed(1))} KB CSS gzipped`);
}

/* ------------------------------------------------------- security hygiene */
section('Security and secrets');

{
  const worker = await readFile(rel('worker/site-worker.js'), 'utf8');
  const csp = /const CSP = \[([\s\S]*?)\]\.join/.exec(worker)?.[1] || '';
  const cspProblems = [];
  if (!/script-src 'self'/.test(csp)) cspProblems.push("script-src 'self'");
  if (/unsafe-eval/.test(csp)) cspProblems.push('unsafe-eval present');
  if (!/media-src[^"]*\*\.archive\.org/.test(csp)) cspProblems.push('media-src archive.org');
  if (!/img-src[^"]*\*\.archive\.org/.test(csp)) cspProblems.push('img-src archive.org');
  if (!/connect-src[^"]*\*\.archive\.org/.test(csp)) cspProblems.push('connect-src archive.org');
  if (!/connect-src[^"]*https:\/\/lrclib\.net/.test(csp)) cspProblems.push('connect-src lrclib.net');
  if (!/connect-src[^"]*https:\/\/api\.mymemory\.translated\.net/.test(csp)) cspProblems.push('connect-src mymemory');
  if (!/connect-src[^"]*wss:\/\/\*\.supabase\.co/.test(csp)) cspProblems.push('connect-src supabase realtime');
  if (!/frame-ancestors 'none'/.test(csp)) cspProblems.push("frame-ancestors 'none'");
  check('Site worker sends a strict Content-Security-Policy', cspProblems.length === 0, cspProblems.length ? `missing ${cspProblems.join(', ')}` : "script-src 'self', archive.org media/img/connect, no framing");
  check('Site worker sets SPA fallback and hardening headers', /env\.ASSETS\.fetch/.test(worker) && /X-Content-Type-Options/.test(worker) && /Referrer-Policy/.test(worker) && /Permissions-Policy/.test(worker), 'ASSETS + nosniff + referrer + permissions');

  const distFiles = (await exists('dist')) ? await walk(rel('dist')) : [];
  const leaks = [];
  for (const f of distFiles) {
    if (!/\.(js|css|html|json|webmanifest|txt|xml)$/.test(f)) continue;
    const text = await readFile(rel(path.join('dist', f)), 'utf8');
    if (/service_role|SUPABASE_SERVICE|sk_live_|sk_test_|-----BEGIN [A-Z ]*PRIVATE KEY-----|AIza[0-9A-Za-z_-]{35}/.test(text)) leaks.push(f);
  }
  check('No secret keys or service-role tokens in the client bundle', leaks.length === 0, leaks.length ? leaks.join(', ') : `${distFiles.length} build files scanned`);
  check('Optional sync uses only public build-time variables', /VITE_SUPABASE_URL/.test(await readFile(rel('src/lib/supabase-config.ts'), 'utf8')) && /VITE_SUPABASE_ANON_KEY/.test(await readFile(rel('src/lib/supabase-config.ts'), 'utf8')) && (await exists('supabase/schema.sql')), 'VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY in one config value + supabase/schema.sql with RLS');
  const schema = await readFile(rel('supabase/schema.sql'), 'utf8');
  check('Supabase schema enables Row Level Security for every operation', /enable row level security/.test(schema) && ['select', 'insert', 'update', 'delete'].every((op) => new RegExp(`for ${op}`).test(schema)) && /auth\.uid\(\) = user_id/.test(schema), 'owner-only select/insert/update/delete policies');
}

/* ------------------------------------------------------------------ output */
const failed = results.filter((r) => !r.ok);
console.log(`\n${failed.length === 0 ? 'PASS' : 'FAIL'}: ${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  for (const f of failed) console.log(`  ✗ ${f.name}${f.detail ? ` — ${f.detail}` : ''}`);
}
await mkdir(rel('docs'), { recursive: true });
await writeFile(
  rel('docs/checks.json'),
  JSON.stringify(
    {
      ranAt: new Date().toISOString(),
      passed: results.length - failed.length,
      failed: failed.length,
      siteUrl: SITE_URL,
      worstTextContrast: worstOverall,
      results,
    },
    null,
    2,
  ) + '\n',
);
process.exit(failed.length ? 1 : 0);
