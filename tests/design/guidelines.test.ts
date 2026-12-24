import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..', '..');
const designDir = join(root, 'src', 'features', 'design');
// The standalone bundle is a local build artifact and is not committed; scan it when it exists.
const bundlePath = join(designDir, 'dist', 'standalone.js');
const hasBundle = existsSync(bundlePath);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const files = walk(designDir);
const sourceFiles = files.filter((f) => /\.(ts|css|html)$/.test(f) && !f.includes(`${join('design', 'dist')}`));
const cssFiles = files.filter((f) => f.endsWith('.css'));
const tsFiles = files.filter((f) => f.endsWith('.ts') && !f.includes(`${join('design', 'dist')}`));
const css = cssFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const allSource = sourceFiles.map((f) => readFileSync(f, 'utf8')).join('\n');
const EMOJI = /\p{Extended_Pictographic}/u;
const NS = 'http://www.w3.org/2000/svg';

test('design area owns only its allowed folders', () => {
  const rel = files.map((f) => relative(root, f).split('\\').join('/'));
  for (const path of rel) {
    assert.ok(path.startsWith('src/features/design/'), path);
  }
  assert.ok(rel.includes('src/features/design/standalone.html'));
});

test('no external requests: no URLs apart from the SVG namespace, no network APIs', () => {
  const urls = allSource.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [];
  for (const url of urls) {
    assert.equal(url, NS, `unexpected external URL: ${url}`);
  }
  if (hasBundle) {
    const bundle = readFileSync(bundlePath, 'utf8');
    const bundleUrls = bundle.match(/https?:\/\/[^\s"'`)<>]+/g) ?? [];
    for (const url of bundleUrls) assert.equal(url, NS, `bundle has an external URL: ${url}`);
  }
  for (const api of ['fetch(', 'XMLHttpRequest', 'sendBeacon', 'WebSocket', 'EventSource', 'importScripts']) {
    assert.equal(allSource.includes(api), false, `source uses ${api}`);
  }
  assert.equal(css.includes('url('), false, 'CSS must not load url() assets');
  assert.equal(css.includes('@import'), false, 'CSS must not import other sheets');
  assert.equal(/@font-face/i.test(css), false, 'CSS must not define external fonts');
});

test('no emoji anywhere in the design area', () => {
  const emojiFiles = hasBundle ? [...sourceFiles, bundlePath] : sourceFiles;
  for (const file of emojiFiles) {
    const text = readFileSync(file, 'utf8');
    assert.equal(EMOJI.test(text), false, `${relative(root, file)} contains an emoji or pictograph`);
  }
});

test('CSS honours focus, reduced motion, container queries and avoids banned patterns', () => {
  assert.ok(css.includes('@container'), 'container queries are required');
  assert.ok(css.includes('container-type: inline-size'), 'container-type is required');
  assert.ok(css.includes(':focus-visible'), 'focus-visible ring is required');
  assert.ok(css.includes('prefers-reduced-motion: reduce'), 'reduced motion fallback is required');
  assert.ok(css.includes('prefers-reduced-transparency: reduce'), 'reduced transparency fallback is required');
  assert.ok(css.includes('prefers-contrast: more'), 'high contrast fallback is required');
  assert.ok(css.includes('[data-motion=\'off\']'), 'the smooth-motion switch must disable motion in CSS');

  const transitionAll = css.match(/transition\s*:[^;]*\ball\b/g) ?? [];
  assert.equal(transitionAll.length, 0, `transition: all found ${transitionAll.length} times`);

  // The only outline reset is the focus-visible companion rule.
  const outlineNone = css.match(/outline\s*:\s*none/g) ?? [];
  assert.equal(outlineNone.length, 1, 'outline: none is only allowed next to :focus-visible');
  assert.ok(css.includes(':focus:not(:focus-visible)'));

  // No fixed pixel page widths that could cause sideways scrolling (media breakpoints are fine).
  assert.equal(/(?<![-\w])width\s*:\s*\d{3,}px/.test(css), false, 'avoid fixed wide px widths');
  assert.equal(/100vw/.test(css), false, 'avoid 100vw');
});

test('HTML page is self-contained, zoomable and free of inline scripts', () => {
  const html = readFileSync(join(designDir, 'standalone.html'), 'utf8');
  assert.ok(html.includes('name="viewport"') && html.includes('width=device-width, initial-scale=1'));
  assert.equal(/user-scalable\s*=\s*no|maximum-scale\s*=\s*1/.test(html), false, 'zoom must stay enabled');
  assert.ok(html.includes("connect-src 'none'"), 'CSP should block network connections');
  assert.ok(html.includes('script-src \'self\''), 'CSP should allow only the local bundle');
  assert.ok(html.includes('<script src="./dist/standalone.js" defer></script>'));
  assert.equal(/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), false, 'no inline scripts');
  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'no inline event handlers');
  assert.ok(html.includes('class="lu-skip"'), 'skip link expected');
  assert.ok(html.includes('lang="en"'));
});

test('icons are drawn inline as SVG and never as emoji glyphs', () => {
  const icons = readFileSync(join(designDir, 'icons.ts'), 'utf8');
  assert.ok(icons.includes('viewBox="0 0 24 24"'));
  assert.ok(icons.includes('aria-hidden="true"'));
  assert.ok(icons.includes('lumenMark'));
  // No font-awesome style icon fonts or image sprites.
  assert.equal(/font-awesome|material-icons|glyphicon/i.test(allSource), false);
  assert.equal(/<img\b/i.test(allSource), false);
});

test('every static lu-* class used in markup has a stylesheet rule', () => {
  const cssClasses = new Set([...css.matchAll(/\.(lu-[a-z0-9_-]+)/g)].map((m) => m[1]));
  const used = new Map<string, string>();
  for (const file of tsFiles) {
    const text = readFileSync(file, 'utf8');
    for (const match of text.matchAll(/class="([^"$]*)"/g)) {
      for (const token of match[1].split(/\s+/)) {
        if (/^lu-[a-z0-9-]+$/.test(token) && !used.has(token)) {
          used.set(token, relative(root, file));
        }
      }
    }
  }
  assert.ok(used.size > 60, `expected many class names, found ${used.size}`);
  const missing = [...used.keys()].filter((name) => !cssClasses.has(name));
  assert.deepEqual(missing, [], `classes without CSS: ${missing.join(', ')}`);
});

test('interactive text strings pass through the translator', () => {
  // Spot-check that views do not hard-code visible English words in their templates.
  const viewFiles = ['widgets.ts', 'home.ts', 'theme-panel.ts', 'share-studio.ts', 'demo.ts'];
  for (const name of viewFiles) {
    const text = readFileSync(join(designDir, name), 'utf8');
    const literalTexts = [...text.matchAll(/>([A-Z][a-z]+(?:\s+[a-z]+){2,})</g)].map((m) => m[1]);
    // "Lumen" brand marks and technical markup like "Skip" are allowed; sentences are not.
    const offenders = literalTexts.filter((t) => !t.startsWith('Lumen'));
    assert.deepEqual(offenders, [], `${name} has untranslated UI copy: ${offenders.join(' / ')}`);
  }
});
