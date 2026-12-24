import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedLicense, isReuseFriendly, licenseKindLabel, parseLicenseUrl } from '../../src/features/discover/license.ts';

test('parses a standard CC licence', () => {
  const info = parseLicenseUrl('http://creativecommons.org/licenses/by/4.0/');
  assert.ok(info);
  assert.equal(info.kind, 'cc-by');
  assert.equal(info.name, 'CC BY 4.0');
  assert.equal(info.url, 'https://creativecommons.org/licenses/by/4.0/');
  assert.equal(info.id, 'cc-by-4.0');
  assert.equal(info.isPublicDomain, false);
  assert.equal(info.allowsCommercial, true);
  assert.equal(info.allowsDerivatives, true);
  assert.equal(info.requiresAttribution, true);
});

test('parses a jurisdiction port and keeps it in name, id and link', () => {
  const info = parseLicenseUrl('http://creativecommons.org/licenses/by-nc-nd/3.0/pl/');
  assert.ok(info);
  assert.equal(info.kind, 'cc-by-nc-nd');
  assert.equal(info.name, 'CC BY-NC-ND 3.0 PL');
  assert.equal(info.id, 'cc-by-nc-nd-3.0-pl');
  assert.equal(info.url, 'https://creativecommons.org/licenses/by-nc-nd/3.0/pl/');
  assert.equal(info.allowsCommercial, false);
  assert.equal(info.allowsDerivatives, false);
});

test('handles no-derivatives and non-commercial flags', () => {
  const byNd = parseLicenseUrl('https://creativecommons.org/licenses/by-nd/4.0/');
  assert.ok(byNd);
  assert.equal(byNd.allowsCommercial, true);
  assert.equal(byNd.allowsDerivatives, false);
  const byNc = parseLicenseUrl('https://creativecommons.org/licenses/by-nc/3.0/us/');
  assert.ok(byNc);
  assert.equal(byNc.allowsCommercial, false);
  assert.equal(byNc.allowsDerivatives, true);
  assert.equal(byNc.url, 'https://creativecommons.org/licenses/by-nc/3.0/us/');
  const byNcSa = parseLicenseUrl('https://creativecommons.org/licenses/by-nc-sa/3.0/de/');
  assert.ok(byNcSa);
  assert.equal(byNcSa.name, 'CC BY-NC-SA 3.0 DE');
  assert.equal(byNcSa.kind, 'cc-by-nc-sa');
});

test('normalises the legacy by-nd-nc code order', () => {
  const info = parseLicenseUrl('http://creativecommons.org/licenses/by-nd-nc/1.0/');
  assert.ok(info);
  assert.equal(info.kind, 'cc-by-nc-nd');
  assert.equal(info.name, 'CC BY-NC-ND 1.0');
});

test('parses CC0 and the Public Domain Mark', () => {
  const cc0 = parseLicenseUrl('http://creativecommons.org/publicdomain/zero/1.0/');
  assert.ok(cc0);
  assert.equal(cc0.kind, 'cc0');
  assert.equal(cc0.name, 'CC0 1.0');
  assert.equal(cc0.url, 'https://creativecommons.org/publicdomain/zero/1.0/');
  assert.equal(cc0.isPublicDomain, true);
  assert.equal(cc0.allowsCommercial, true);
  assert.equal(cc0.requiresAttribution, false);
  assert.equal(isReuseFriendly(cc0), true);

  const mark = parseLicenseUrl('http://creativecommons.org/publicdomain/mark/1.0/');
  assert.ok(mark);
  assert.equal(mark.kind, 'pd-mark');
  assert.equal(mark.name, 'Public Domain Mark 1.0');
  assert.equal(mark.isPublicDomain, true);
  assert.equal(mark.url, 'https://creativecommons.org/publicdomain/mark/1.0/');
});

test('parses the old /licenses/publicdomain/ path', () => {
  const info = parseLicenseUrl('http://creativecommons.org/licenses/publicdomain/');
  assert.ok(info);
  assert.equal(info.kind, 'pd');
  assert.equal(info.name, 'Public Domain');
  assert.equal(info.isPublicDomain, true);
});

test('keeps other Creative Commons licences such as Sampling+', () => {
  const info = parseLicenseUrl('http://creativecommons.org/licenses/sampling+/1.0/');
  assert.ok(info);
  assert.equal(info.kind, 'cc-other');
  assert.equal(info.name, 'CC SAMPLING+ 1.0');
  assert.equal(info.url, 'https://creativecommons.org/licenses/sampling+/1.0/');
});

test('rejects missing, malformed and non-CC licence URLs', () => {
  for (const bad of [
    undefined,
    null,
    '',
    'not a url',
    'https://example.com/licenses/by/4.0/',
    'https://flickr.com/photos/x/123',
    'ftp://creativecommons.org/licenses/by/4.0/',
    'https://creativecommons.org/',
    'https://creativecommons.org/licenses/',
    'https://creativecommons.org/publicdomain/unknown/1.0/',
    'https://creativecommons.org/about/',
    42,
  ]) {
    assert.equal(parseLicenseUrl(bad), null, `should reject ${String(bad)}`);
    assert.equal(isAllowedLicense(bad), false);
  }
});

test('does not accept lookalike hosts', () => {
  assert.equal(parseLicenseUrl('https://creativecommons.org.evil.example/licenses/by/4.0/'), null);
  assert.equal(parseLicenseUrl('https://notcreativecommons.org/licenses/by/4.0/'), null);
  assert.equal(isAllowedLicense('https://www.creativecommons.org/licenses/by/4.0/') , true);
});

test('accepts an array of licence URLs and uses the first allowed one', () => {
  const info = parseLicenseUrl(['https://example.com/nope', 'https://creativecommons.org/licenses/by-sa/4.0/']);
  assert.ok(info);
  assert.equal(info.kind, 'cc-by-sa');
  assert.equal(info.name, 'CC BY-SA 4.0');
  assert.equal(isAllowedLicense(['nonsense']), false);
});

test('isReuseFriendly is true for public domain, BY and BY-SA only', () => {
  const friendly = ['https://creativecommons.org/publicdomain/zero/1.0/', 'https://creativecommons.org/licenses/by/4.0/', 'https://creativecommons.org/licenses/by-sa/4.0/'];
  const restricted = ['https://creativecommons.org/licenses/by-nc/4.0/', 'https://creativecommons.org/licenses/by-nd/4.0/', 'https://creativecommons.org/licenses/by-nc-nd/4.0/', 'https://creativecommons.org/licenses/by-nc-sa/4.0/'];
  for (const url of friendly) {
    const info = parseLicenseUrl(url);
    assert.ok(info && isReuseFriendly(info), url);
  }
  for (const url of restricted) {
    const info = parseLicenseUrl(url);
    assert.ok(info && !isReuseFriendly(info), url);
  }
});

test('licenseKindLabel returns readable names', () => {
  assert.equal(licenseKindLabel('cc0'), 'CC0');
  assert.equal(licenseKindLabel('pd-mark'), 'Public Domain Mark');
  assert.equal(licenseKindLabel('cc-other'), 'Creative Commons');
});
