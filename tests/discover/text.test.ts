import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanWhitespace,
  debounce,
  foldWithMap,
  formatCount,
  formatDuration,
  hashString,
  mapLimit,
  normalizeText,
  parseLengthToSeconds,
  sanitizePhrase,
  snippetAround,
  stripDiacritics,
  tokenize,
  tokenizeRaw,
  truncate,
} from '../../src/features/discover/text.ts';

test('stripDiacritics folds umlauts and special letters', () => {
  assert.equal(stripDiacritics('Fröhlich Straße'), 'frohlich strasse');
  assert.equal(stripDiacritics('ÄÖÜ ß ø æ œ ł'), 'aou ss o ae oe l');
  assert.equal(stripDiacritics('  MiXeD  '), '  mixed  ');
});

test('tokenize splits on punctuation, keep digits and letters', () => {
  assert.deepEqual(tokenize('Rock & Roll: 80er-Jahre!'), ['rock', 'roll', '80er', 'jahre']);
  assert.deepEqual(tokenize('  '), []);
  assert.deepEqual(tokenize('Café déjà-vu'), ['cafe', 'deja', 'vu']);
  assert.deepEqual(tokenizeRaw('Fröhlich Straße 80er'), ['fröhlich', 'straße', '80er']);
});

test('normalizeText joins folded tokens', () => {
  assert.equal(normalizeText('  Hip-Hop  '), 'hip hop');
  assert.equal(normalizeText('Blue Öyster'), 'blue oyster');
});

test('foldWithMap maps folded characters back to original positions', () => {
  const { folded, map } = foldWithMap('Fröhlich');
  assert.equal(folded, 'frohlich');
  assert.equal(map.length, folded.length);
  assert.equal('Fröhlich'[map[3]], 'h');
  assert.equal('Fröhlich'[map[0]], 'F');
});

test('parseLengthToSeconds handles seconds, mm:ss and hh:mm:ss', () => {
  assert.equal(parseLengthToSeconds('214.64'), 214.64);
  assert.equal(parseLengthToSeconds('259'), 259);
  assert.equal(parseLengthToSeconds(12), 12);
  assert.equal(parseLengthToSeconds('04:29'), 269);
  assert.equal(parseLengthToSeconds('1:02:03'), 3723);
  assert.equal(parseLengthToSeconds('0:00'), 0);
  assert.equal(parseLengthToSeconds('1:75'), null);
  assert.equal(parseLengthToSeconds('1:60:00'), null);
  assert.equal(parseLengthToSeconds('bad'), null);
  assert.equal(parseLengthToSeconds(''), null);
  assert.equal(parseLengthToSeconds(null), null);
  assert.equal(parseLengthToSeconds(-4), null);
});

test('formatDuration renders m:ss and h:mm:ss', () => {
  assert.equal(formatDuration(269), '4:29');
  assert.equal(formatDuration(59.9), '0:59');
  assert.equal(formatDuration(0), '0:00');
  assert.equal(formatDuration(3723), '1:02:03');
  assert.equal(formatDuration(3600), '1:00:00');
  assert.equal(formatDuration(null), '');
  assert.equal(formatDuration(-3), '');
});

test('formatCount uses locale grouping', () => {
  assert.equal(formatCount(732743, 'en'), '732,743');
  assert.equal(formatCount(732743, 'de'), '732.743');
  assert.equal(formatCount(null, 'en'), '');
});

test('truncate and cleanWhitespace', () => {
  assert.equal(cleanWhitespace('  a \n b\t c  '), 'a b c');
  assert.equal(truncate('hello world', 20), 'hello world');
  assert.equal(truncate('hello world', 8), 'hello w…');
  assert.equal(truncate('hello', 0), '');
  assert.equal(truncate('hello', 1), '…');
});

test('snippetAround finds folded terms and returns original text', () => {
  const text = 'Ein wunderbares Lied mit fröhlichen Klängen und vielen weiteren Wörtern über die Welt und das Leben.';
  const snippet = snippetAround(text, ['frohlich'], 15);
  assert.match(snippet, /fröhlichen/);
  assert.ok(snippet.startsWith('…'));
  assert.ok(snippet.endsWith('…'));
  assert.ok(snippet.length < text.length);
  const shortText = 'Kurzer Text.';
  assert.equal(snippetAround(shortText, ['kurz'], 70), 'Kurzer Text.');
  assert.equal(snippetAround(text, ['nichtvorhanden'], 20), truncate(text, 40));
  assert.equal(snippetAround('   ', ['x']), '');
});

test('sanitizePhrase removes query syntax characters', () => {
  assert.equal(sanitizePhrase('a "b" \\ c'), 'a b c');
  assert.equal(sanitizePhrase('  many   spaces  '), 'many spaces');
});

test('hashString is deterministic and differs for different input', () => {
  assert.equal(hashString('abc'), hashString('abc'));
  assert.notEqual(hashString('abc'), hashString('abd'));
  assert.match(hashString('abc'), /^[0-9a-z]+$/);
});

test('mapLimit keeps order and respects the concurrency limit', async () => {
  let active = 0;
  let peak = 0;
  const input = [30, 5, 20, 1, 10, 2, 15];
  const result = await mapLimit(input, 2, async (ms, index) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((resolve) => setTimeout(resolve, ms));
    active -= 1;
    return index * 10;
  });
  assert.deepEqual(result, [0, 10, 20, 30, 40, 50, 60]);
  assert.equal(peak, 2);
  await assert.rejects(
    mapLimit([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('boom');
      return n;
    }),
    /boom/,
  );
  assert.deepEqual(await mapLimit([], 3, async () => 1), []);
});

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

test('debounce calls once with the last arguments after the wait', async () => {
  const calls: string[] = [];
  const d = debounce((value: string) => calls.push(value), 15);
  d('a');
  d('b');
  d('c');
  assert.equal(d.pending(), true);
  assert.deepEqual(calls, []);
  await sleep(40);
  assert.deepEqual(calls, ['c']);
  assert.equal(d.pending(), false);
});

test('debounce cancel and flush', async () => {
  const calls: string[] = [];
  const d = debounce((value: string) => calls.push(value), 50);
  d('x');
  d.cancel();
  await sleep(70);
  assert.deepEqual(calls, []);
  d('y');
  d.flush();
  assert.deepEqual(calls, ['y']);
  d.flush();
  assert.deepEqual(calls, ['y']);
});
