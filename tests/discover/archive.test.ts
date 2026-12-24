import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ARCHIVE_BASE,
  ArchiveClient,
  ArchiveError,
  CATALOG_BASE_QUERY,
  SEARCH_FIELDS,
  buildMetadataUrl,
  buildSearchUrl,
  clampRows,
  downloadUrl,
  errorKindOf,
  isValidIdentifier,
  normalizeSort,
} from '../../src/features/discover/archive.ts';
import type { FetchLike } from '../../src/features/discover/archive.ts';

function jsonResponse(body: unknown, status = 200): { ok: boolean; status: number; json(): Promise<unknown> } {
  return { ok: status >= 200 && status < 300, status, json: async () => body };
}

test('base query matches the measured free-catalog filter', () => {
  assert.equal(
    CATALOG_BASE_QUERY,
    'mediatype:audio AND licenseurl:(*creativecommons.org*) AND collection:(netlabels OR audio_music OR opensource_audio)',
  );
});

test('buildSearchUrl encodes query, fields, rows, page, sort and output', () => {
  const url = buildSearchUrl({ q: 'jazz AND subject:("fröhlich")', rows: 12, page: 2, sort: 'week desc' });
  assert.ok(url.startsWith(`${ARCHIVE_BASE}/advancedsearch.php?`));
  const params = new URL(url).searchParams;
  assert.equal(params.get('q'), 'jazz AND subject:("fröhlich")');
  assert.deepEqual(params.getAll('fl[]'), [...SEARCH_FIELDS]);
  assert.equal(params.get('rows'), '12');
  assert.equal(params.get('page'), '2');
  assert.equal(params.get('sort[]'), 'week desc');
  assert.equal(params.get('output'), 'json');
  assert.ok(!params.getAll('fl[]').includes('collection'), 'collection must not be requested (fav-* bloat)');
  for (const field of ['week', 'month', 'subject', 'description', 'publicdate', 'language']) {
    assert.ok(params.getAll('fl[]').includes(field), field);
  }
});

test('rows are clamped and page is at least 1', () => {
  assert.equal(clampRows(undefined), 25);
  assert.equal(clampRows(-5), 0);
  assert.equal(clampRows(9999), 200);
  const params = new URL(buildSearchUrl({ q: 'x', rows: 0, page: 0 })).searchParams;
  assert.equal(params.get('rows'), '0');
  assert.equal(params.get('page'), '1');
});

test('normalizeSort whitelists fields and direction', () => {
  assert.equal(normalizeSort('downloads  DESC'), 'downloads desc');
  assert.equal(normalizeSort('week desc'), 'week desc');
  assert.throws(() => normalizeSort('downloads desc; drop'), RangeError);
  assert.throws(() => normalizeSort('evil desc'), RangeError);
  assert.throws(() => normalizeSort('downloads sideways'), RangeError);
});

test('downloadUrl encodes identifier and file path parts', () => {
  assert.equal(
    downloadUrl('Macroform2011', 'Macroform-600LightYears.mp3'),
    'https://archive.org/download/Macroform2011/Macroform-600LightYears.mp3',
  );
  assert.equal(
    downloadUrl('item 1', 'disc 1/My Song + More.mp3'),
    'https://archive.org/download/item%201/disc%201/My%20Song%20%2B%20More.mp3',
  );
  assert.equal(buildMetadataUrl('Macroform2011'), 'https://archive.org/metadata/Macroform2011');
  assert.equal(buildMetadataUrl('a b'), 'https://archive.org/metadata/a%20b');
});

test('identifier validation rejects path tricks', () => {
  assert.equal(isValidIdentifier('Macroform2011'), true);
  assert.equal(isValidIdentifier('my.item_01-x'), true);
  assert.equal(isValidIdentifier('../etc/passwd'), false);
  assert.equal(isValidIdentifier('a/b'), false);
  assert.equal(isValidIdentifier(''), false);
  assert.equal(isValidIdentifier('-leading'), false);
  assert.equal(isValidIdentifier('x'.repeat(201)), false);
  assert.equal(isValidIdentifier(42), false);
});

test('search parses the response and filters non-object docs', async () => {
  const seen: string[] = [];
  const fetch: FetchLike = async (url) => {
    seen.push(url);
    return jsonResponse({
      response: { numFound: 732743, start: 0, docs: [{ identifier: 'a' }, 'junk', null, { identifier: 'b' }] },
    });
  };
  const client = new ArchiveClient({ fetch, retries: 0 });
  const res = await client.search({ q: 'x', rows: 2 });
  assert.equal(res.numFound, 732743);
  assert.equal(res.docs.length, 2);
  assert.equal(res.page, 1);
  assert.equal(seen.length, 1);
  assert.ok(seen[0].includes('rows=2'));
});

test('search accepts rows=0 for count-only queries', async () => {
  const fetch: FetchLike = async () => jsonResponse({ response: { numFound: 42, start: 0, docs: [] } });
  const client = new ArchiveClient({ fetch, retries: 0 });
  const res = await client.search({ q: 'x', rows: 0 });
  assert.equal(res.numFound, 42);
  assert.deepEqual(res.docs, []);
});

test('search throws ArchiveError for HTTP errors, bad JSON and bad shapes', async () => {
  const http = new ArchiveClient({ fetch: async () => jsonResponse({}, 404), retries: 0 });
  await assert.rejects(http.search({ q: 'x' }), (err: unknown) => {
    assert.ok(err instanceof ArchiveError);
    assert.equal(err.kind, 'http');
    assert.equal(err.status, 404);
    return true;
  });
  const badJson = new ArchiveClient({
    fetch: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('bad'); } }),
    retries: 0,
  });
  await assert.rejects(badJson.search({ q: 'x' }), (err: unknown) => err instanceof ArchiveError && err.kind === 'parse');
  const badShape = new ArchiveClient({ fetch: async () => jsonResponse({ error: 'nope' }), retries: 0 });
  await assert.rejects(badShape.search({ q: 'x' }), (err: unknown) => err instanceof ArchiveError && err.kind === 'parse');
});

test('network errors are retried once, then reported as network errors', async () => {
  let calls = 0;
  const flaky = new ArchiveClient({
    fetch: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError('Failed to fetch');
      return jsonResponse({ response: { numFound: 1, start: 0, docs: [{ identifier: 'ok' }] } });
    },
    retries: 1,
    retryDelayMs: 1,
  });
  const res = await flaky.search({ q: 'x' });
  assert.equal(res.numFound, 1);
  assert.equal(calls, 2);

  let calls2 = 0;
  const offline = new ArchiveClient({
    fetch: async () => {
      calls2 += 1;
      throw new TypeError('Failed to fetch');
    },
    retries: 1,
    retryDelayMs: 1,
  });
  await assert.rejects(offline.search({ q: 'x' }), (err: unknown) => err instanceof ArchiveError && err.kind === 'network');
  assert.equal(calls2, 2);
  assert.equal(errorKindOf(new ArchiveError('network', 'x')), 'network');
  assert.equal(errorKindOf(new Error('other')), 'unknown');
});

test('5xx and 429 are retried, 4xx are not', async () => {
  let calls = 0;
  const flaky = new ArchiveClient({
    fetch: async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({}, 503) : jsonResponse({ response: { numFound: 0, docs: [] } });
    },
    retries: 1,
    retryDelayMs: 1,
  });
  await flaky.search({ q: 'x' });
  assert.equal(calls, 2);

  let calls400 = 0;
  const bad = new ArchiveClient({
    fetch: async () => {
      calls400 += 1;
      return jsonResponse({}, 400);
    },
    retries: 2,
    retryDelayMs: 1,
  });
  await assert.rejects(bad.search({ q: 'x' }), (err: unknown) => err instanceof ArchiveError && err.status === 400);
  assert.equal(calls400, 1);

  let calls429 = 0;
  const limited = new ArchiveClient({
    fetch: async () => {
      calls429 += 1;
      return calls429 === 1 ? jsonResponse({}, 429) : jsonResponse({ response: { numFound: 3, docs: [] } });
    },
    retries: 1,
    retryDelayMs: 1,
  });
  const res = await limited.search({ q: 'x' });
  assert.equal(res.numFound, 3);
  assert.equal(calls429, 2);
});

test('timeouts abort the request and report kind aborted', async () => {
  const hanging: FetchLike = (_url, init) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    });
  const client = new ArchiveClient({ fetch: hanging, timeoutMs: 10, retries: 0 });
  await assert.rejects(client.search({ q: 'x' }), (err: unknown) => err instanceof ArchiveError && err.kind === 'aborted');
});

test('metadata parses files and treats empty answers as not found', async () => {
  const fetch: FetchLike = async (url) => {
    if (url.endsWith('/metadata/Macroform2011')) {
      return jsonResponse({
        metadata: { identifier: 'Macroform2011', title: 'Macroform 2011', licenseurl: 'http://creativecommons.org/licenses/by-nc-sa/3.0/' },
        files: [{ name: 'a.mp3', format: 'VBR MP3', length: '214.64' }, 'junk'],
      });
    }
    if (url.endsWith('/metadata/missing')) return jsonResponse({});
    return jsonResponse({}, 404);
  };
  const client = new ArchiveClient({ fetch, retries: 0 });
  const meta = await client.metadata('Macroform2011');
  assert.ok(meta);
  assert.equal(meta.metadata?.title, 'Macroform 2011');
  assert.equal(meta.files?.length, 1);
  assert.equal((await client.metadata('missing')), null);
  assert.equal((await client.metadata('gone404')), null);
  assert.equal((await client.metadata('../bad')), null, 'invalid identifiers never hit the network');
});

test('metadata network errors throw ArchiveError', async () => {
  const client = new ArchiveClient({ fetch: async () => { throw new TypeError('offline'); }, retries: 0 });
  await assert.rejects(client.metadata('Macroform2011'), (err: unknown) => err instanceof ArchiveError && err.kind === 'network');
});

test('constructor throws without fetch and custom baseUrl works', async () => {
  const original = (globalThis as { fetch?: unknown }).fetch;
  try {
    (globalThis as { fetch?: unknown }).fetch = undefined;
    assert.throws(() => new ArchiveClient(), /No fetch/);
  } finally {
    (globalThis as { fetch?: unknown }).fetch = original;
  }
  const urls: string[] = [];
  const client = new ArchiveClient({ baseUrl: 'https://mirror.example/', fetch: async (url) => { urls.push(url); return jsonResponse({ response: { numFound: 0, docs: [] } }); } });
  await client.search({ q: 'x' });
  assert.ok(urls[0].startsWith('https://mirror.example/advancedsearch.php?'));
});
