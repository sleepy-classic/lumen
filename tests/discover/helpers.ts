/** Shared fixtures and a deterministic fake archive.org for the discover tests. */
import { toCatalogItem } from '../../src/features/discover/catalog.ts';
import type { FetchLike } from '../../src/features/discover/archive.ts';
import type { CatalogItem, IndexedTrack } from '../../src/features/discover/types.ts';

export interface DocInput {
  identifier: string;
  title?: string;
  creator?: string | string[];
  licenseurl?: string | null;
  downloads?: number;
  week?: number;
  month?: number;
  subject?: string | string[];
  description?: string;
  date?: string;
  publicdate?: string;
  addeddate?: string;
  language?: string | string[];
  collection?: string | string[];
}

export function makeDoc(input: DocInput): Record<string, unknown> {
  const doc: Record<string, unknown> = { identifier: input.identifier, title: input.title ?? `Title ${input.identifier}` };
  if (input.creator !== undefined) doc.creator = input.creator;
  if (input.licenseurl !== null) doc.licenseurl = input.licenseurl ?? 'https://creativecommons.org/licenses/by/4.0/';
  if (input.downloads !== undefined) doc.downloads = input.downloads;
  if (input.week !== undefined) doc.week = input.week;
  if (input.month !== undefined) doc.month = input.month;
  if (input.subject !== undefined) doc.subject = input.subject;
  if (input.description !== undefined) doc.description = input.description;
  if (input.date !== undefined) doc.date = input.date;
  if (input.publicdate !== undefined) doc.publicdate = input.publicdate;
  if (input.addeddate !== undefined) doc.addeddate = input.addeddate;
  if (input.language !== undefined) doc.language = input.language;
  if (input.collection !== undefined) doc.collection = input.collection;
  return doc;
}

/** Build a valid CatalogItem from compact input. Throws when the input is not an allowed item. */
export function makeItem(input: DocInput): CatalogItem {
  const item = toCatalogItem(makeDoc(input));
  if (!item) throw new Error(`Fixture is not a valid catalog item: ${input.identifier}`);
  return item;
}

export function makeTrack(fileName: string, title: string, artist = '', extra: Partial<IndexedTrack> = {}): IndexedTrack {
  return { fileName, title, artist, durationSec: 200, sizeBytes: 4_000_000, trackNumber: null, ...extra };
}

export interface MetaInput {
  identifier: string;
  title?: string;
  creator?: string | string[];
  licenseurl?: string | null;
  subject?: string | string[];
  description?: string;
  date?: string;
  publicdate?: string;
  language?: string | string[];
  collection?: string | string[];
  files?: Record<string, unknown>[];
}

/** Build an archive /metadata/<id> response body. */
export function makeMeta(input: MetaInput): Record<string, unknown> {
  const metadata: Record<string, unknown> = {
    identifier: input.identifier,
    mediatype: 'audio',
    title: input.title ?? `Release ${input.identifier}`,
    collection: input.collection ?? ['opensource_audio', 'community'],
  };
  if (input.creator !== undefined) metadata.creator = input.creator;
  if (input.licenseurl !== null) metadata.licenseurl = input.licenseurl ?? 'http://creativecommons.org/licenses/by/4.0/';
  if (input.subject !== undefined) metadata.subject = input.subject;
  if (input.description !== undefined) metadata.description = input.description;
  if (input.date !== undefined) metadata.date = input.date;
  if (input.publicdate !== undefined) metadata.publicdate = input.publicdate;
  if (input.language !== undefined) metadata.language = input.language;
  return { metadata, files: input.files ?? [] };
}

export interface SearchCall {
  url: string;
  q: string;
  rows: number;
  page: number;
  sort: string;
  fields: string[];
}

type SearchResultLike = { numFound: number; docs: Record<string, unknown>[] };

export type SearchResponder = (q: string, call: SearchCall) => SearchResultLike | Promise<SearchResultLike>;

/**
 * Fake archive.org HTTP layer. Routes /advancedsearch.php to `searchResponder`
 * and /metadata/<id> to the `meta` map.
 */
export class FakeArchive {
  calls: { url: string; path: string }[] = [];
  searchCalls: SearchCall[] = [];
  metaCalls: string[] = [];
  searchResponder: SearchResponder = () => ({ numFound: 0, docs: [] });
  meta = new Map<string, Record<string, unknown>>();
  offline = false;
  httpStatus: number | null = null;

  readonly fetch: FetchLike = async (url: string) => {
    const u = new URL(url);
    this.calls.push({ url, path: u.pathname });
    if (this.offline) throw new TypeError('Failed to fetch');
    if (this.httpStatus !== null) {
      const status = this.httpStatus;
      return { ok: false, status, json: async () => ({ error: `HTTP ${status}` }) };
    }
    if (u.pathname === '/advancedsearch.php') {
      const call: SearchCall = {
        url,
        q: u.searchParams.get('q') ?? '',
        rows: Number(u.searchParams.get('rows') ?? '25'),
        page: Number(u.searchParams.get('page') ?? '1'),
        sort: u.searchParams.get('sort[]') ?? '',
        fields: u.searchParams.getAll('fl[]'),
      };
      this.searchCalls.push(call);
      const result = await this.searchResponder(call.q, call);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          responseHeader: { status: 0 },
          response: { numFound: result.numFound, start: (call.page - 1) * call.rows, docs: result.docs },
        }),
      };
    }
    if (u.pathname.startsWith('/metadata/')) {
      const id = decodeURIComponent(u.pathname.slice('/metadata/'.length));
      this.metaCalls.push(id);
      const body = this.meta.get(id);
      return { ok: true, status: 200, json: async () => body ?? {} };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
}

/** A small fake clock. */
export function createClock(start = Date.UTC(2026, 11, 24, 12, 0, 0)): { now: () => number; advance: (ms: number) => void } {
  let t = start;
  return { now: () => t, advance: (ms: number) => { t += ms; } };
}
