#!/usr/bin/env node
/* Builds public/shows.json: curated Live Music Archive concerts from the
   Internet Archive "etree" collection only. Every show is ranked by real
   Archive downloads, prefers soundboard sources, has at least 8 VBR MP3
   tracks, clean metadata (band, date, venue, city, taper/uploader, source
   and item link) and is stream-verified (HTTP 206, audio/mpeg, CORS *).
   Any show with a failing track is dropped and the next candidate is used.
   Archive metadata is cached in /tmp so re-runs do not re-fetch everything.
   Writes docs/catalog-live-build.json. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CACHE_DIR = process.env.SHOWS_CACHE || '/tmp/lumen-shows-cache';
await mkdir(CACHE_DIR, { recursive: true });
await mkdir(path.join(root, 'docs'), { recursive: true });

/* Real bands with items in collection:etree. `search` lists the creator names
   the Archive index uses; `name` is what Lumen shows. Bands the owner named
   that have no items in etree (Phish, Dave Matthews Band, Gov't Mule, The
   Black Crowes) are deliberately absent: their Archive items sit outside
   etree and have no Creative Commons/public domain licence. */
export const BANDS = [
  { slug: 'grateful-dead', name: 'Grateful Dead', creators: ['Grateful Dead'], pick: 4, legendary: true },
  { slug: 'dead-and-company', name: 'Dead & Company', creators: ['Dead & Company'], pick: 3, legendary: true },
  { slug: 'phil-lesh-and-friends', name: 'Phil Lesh and Friends', creators: ['Phil Lesh and Friends'], pick: 3, legendary: true },
  { slug: 'phish', name: 'Phish', creators: [], pick: 0 },
  { slug: 'oar', name: 'O.A.R.', creators: ['Of A Revolution'], pick: 3, legendary: true },
  { slug: 'moe', name: 'moe.', creators: ['moe.'], pick: 3, legendary: true },
  { slug: 'string-cheese-incident', name: 'The String Cheese Incident', creators: ['String Cheese Incident'], pick: 3, legendary: true },
  { slug: 'disco-biscuits', name: 'The Disco Biscuits', creators: ['Disco Biscuits'], pick: 3, legendary: true },
  { slug: 'umphreys-mcgee', name: "Umphrey's McGee", creators: ['Umphreys McGee'], pick: 3, legendary: true },
  { slug: 'trail-of-dead', name: '...And You Will Know Us by the Trail of Dead', creators: ['...And You Will Know Us by the Trail of Dead'], pick: 3 },
  { slug: 'widespread-panic', name: 'Widespread Panic', creators: ['Widespread Panic'], pick: 3, legendary: true },
  { slug: 'blues-traveler', name: 'Blues Traveler', creators: ['Blues Traveler'], pick: 3, legendary: true },
  { slug: 'ween', name: 'Ween', creators: ['Ween'], pick: 3 },
  { slug: 'galactic', name: 'Galactic', creators: ['Galactic'], pick: 3 },
  { slug: 'leftover-salmon', name: 'Leftover Salmon', creators: ['Leftover Salmon'], pick: 3 },
  { slug: 'yonder-mountain-string-band', name: 'Yonder Mountain String Band', creators: ['Yonder Mountain String Band'], pick: 3 },
  { slug: 'jack-johnson', name: 'Jack Johnson', creators: ['Jack Johnson'], pick: 3 },
  { slug: 'john-mayer', name: 'John Mayer', creators: ['John Mayer'], pick: 3 },
  { slug: 'ryan-adams', name: 'Ryan Adams', creators: ['Ryan Adams'], pick: 3 },
  { slug: 'elliott-smith', name: 'Elliott Smith', creators: ['Elliott Smith'], pick: 3 },
  { slug: 'smashing-pumpkins', name: 'The Smashing Pumpkins', creators: ['Smashing Pumpkins'], pick: 3 },
  { slug: 'death-cab-for-cutie', name: 'Death Cab for Cutie', creators: ['Death Cab for Cutie'], pick: 3 },
  { slug: 'my-morning-jacket', name: 'My Morning Jacket', creators: ['My Morning Jacket'], pick: 3 },
].filter((b) => b.pick > 0 && b.creators.length > 0);

const LICENCE_NAME = "Live Music Archive recording, shared with the band's permission";
const GENERIC_COLLECTIONS = new Set(['etree', 'audio', 'audio_music', 'stream_only', 'opensource_audio', 'folksoundomy', 'taperssection', 'roiocollection', 'teamdirtysouth', 'community_audio', 'live_music_archive', 'mp3', 'flac']);
const PROFANITY = /\b(f+u+c+k+(ing|ed|er|ers|s)?|s+h+i+t+(ty|s|ting|ted)?|b+i+t+c+h+(es|ing)?|a+s+s+h+o+l+e+s?|c+u+n+t+s?|motherf+u+c+k+er?s?|bullshit|dickhead|dipshit|jackass|pussy|whore|faggot|nigg(er|a)s?)\b/i;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function first(v) {
  if (Array.isArray(v)) return v.length ? String(v[0] ?? '') : '';
  return v == null ? '' : String(v);
}
function clean(s) {
  return String(s ?? '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
function parseLength(v) {
  const s = String(v ?? '').trim();
  if (!s) return 0;
  if (s.includes(':')) {
    const p = s.split(':').map(Number);
    if (p.some((n) => !Number.isFinite(n))) return 0;
    return Math.round(p.reduce((a, n) => a * 60 + n, 0));
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n) : 0;
}
function norm(s) {
  return String(s ?? '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, ' ').trim();
}
function naturalCmp(a, b) {
  return a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
}

async function fetchJson(url, key, tries = 4) {
  const file = path.join(CACHE_DIR, `${key}.json`);
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch {
    /* not cached yet */
  }
  let lastErr;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'LumenCatalogBuilder/1.0 (+https://sleepy-classic.github.io/lumen/)' }, signal: AbortSignal.timeout(20000) });
      if (res.status === 429 || res.status >= 500) throw new Error(`HTTP ${res.status}`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      await writeFile(file, JSON.stringify(json));
      return json;
    } catch (e) {
      lastErr = e;
      await sleep(900 * (attempt + 1) ** 2);
    }
  }
  throw lastErr;
}

async function searchItems(query, rows) {
  const u = new URL('https://archive.org/advancedsearch.php');
  u.searchParams.set('q', query);
  for (const f of ['identifier', 'title', 'downloads', 'date', 'creator']) u.searchParams.append('fl[]', f);
  u.searchParams.append('sort[]', 'downloads desc');
  u.searchParams.set('rows', String(rows));
  u.searchParams.set('page', '1');
  u.searchParams.set('output', 'json');
  const key = 'search-' + Buffer.from(u.searchParams.get('q') + '|' + rows).toString('hex').slice(0, 80);
  const data = await fetchJson(u.toString(), key);
  return (data.response?.docs || []).map((d) => ({
    identifier: String(d.identifier),
    title: clean(first(d.title)),
    downloads: Math.max(0, Number(d.downloads) || 0),
    date: first(d.date).slice(0, 10),
    creator: first(d.creator),
  }));
}

function classifySource(id, sourceRaw) {
  const hay = `${id} ${sourceRaw}`.toLowerCase();
  if (/matrix|mtx|sbd\/aud|aud\/sbd/.test(hay)) return 'Matrix';
  if (/\bsbd\b|soundboard|dsbd|betty\s*board/.test(hay)) return 'SBD';
  if (/\bfm\b|radio|broadcast/.test(hay)) return 'FM';
  if (/\baud\b|audience|akg|schoeps|neumann|dp[as]|cmc|mk4|mk41|mg|km140|mbho|at831|at4051|h8k|phantom|jb3|mic(s)?\b|recorder|->/.test(hay)) return 'AUD';
  return 'Unknown';
}

function parseDate(v) {
  const m = String(v || '').match(/(19|20)\d{2}-\d{2}-\d{2}/);
  return m ? m[0] : '';
}

function showVenue(title, bandNames) {
  let venue = '';
  const m = title.match(/Live at (.+?)(?: on \d{4}-\d{2}-\d{2})?$/i);
  if (m) venue = m[1];
  if (!venue) {
    let t = title;
    for (const n of bandNames) {
      if (n && t.toLowerCase().startsWith(n.toLowerCase())) {
        t = t.slice(n.length).trim();
        break;
      }
    }
    t = t.replace(/\s+on\s+\d{4}-\d{2}-\d{2}$/i, '').replace(/^\d{4}-\d{2}-\d{2}\s*[-–:]?\s*/, '').replace(/^live\s+at\s+/i, '').replace(/^[-–:,\s]+/, '').trim();
    venue = t;
  }
  return clean(venue).replace(/\s+/g, ' ').slice(0, 90);
}

function buildTracks(meta, id) {
  const files = (meta.files || []).filter(
    (f) => f.format === 'VBR MP3' && /\.mp3$/i.test(f.name || '') && !/_64kb|_64\.mp3$/i.test(f.name || '') && !/sample/i.test(f.name || ''),
  );
  const seenFiles = new Set();
  const rows = [];
  for (const f of files) {
    if (seenFiles.has(f.name)) continue;
    seenFiles.add(f.name);
    const title = clean(f.title && f.title !== 'None' ? f.title : f.name.replace(/\.mp3$/i, '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' '));
    const duration = parseLength(f.length);
    const size = Number(f.size) || 0;
    if (!title || duration <= 0 || size <= 0) continue;
    rows.push({ file: f.name, title: title.slice(0, 160), dur: duration, size, no: Number(String(f.track || '').split('/')[0]) || 0 });
  }
  const numbers = rows.map((r) => r.no).filter((n) => n > 0);
  const uniqueNumbers = new Set(numbers).size === numbers.length && numbers.length === rows.length;
  rows.sort(uniqueNumbers || numbers.length === 0
    ? (a, b) => (a.no || 0) - (b.no || 0) || naturalCmp(a.file, b.file)
    : (a, b) => naturalCmp(a.file, b.file));
  rows.forEach((r, i) => {
    r.no = i + 1;
    r.explicit = PROFANITY.test(r.title) ? true : undefined;
  });
  if (rows.length > 40) rows.length = 40;
  return { id, rows };
}

async function evaluateCandidate(doc, band) {
  let meta;
  try {
    meta = await fetchJson('https://archive.org/metadata/' + encodeURIComponent(doc.identifier), 'meta-' + doc.identifier.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120));
  } catch {
    return { ok: false, reason: 'metadata' };
  }
  const md = meta.metadata || {};
  const collections = (Array.isArray(md.collection) ? md.collection : [md.collection]).filter(Boolean).map(String);
  if (!collections.includes('etree')) return { ok: false, reason: 'not-etree' };
  if (String(md['access-restricted-item'] || '').toLowerCase() === 'true') return { ok: false, reason: 'restricted' };
  const creator = clean(first(md.creator));
  const canon = (s) => norm(s).replace(/^the /, '').replace(/ and /g, ' ').replace(/ /g, '');
  const creatorOk = band.creators.some((c) => canon(c) === canon(creator));
  if (!creatorOk) return { ok: false, reason: 'creator' };
  const { rows } = buildTracks(meta, doc.identifier);
  if (rows.length < 8) return { ok: false, reason: `short:${rows.length}` };
  const date = parseDate(first(md.date) || doc.date);
  if (!date) return { ok: false, reason: 'date' };
  const title = clean(first(md.title)) || doc.title;
  const venue = clean(first(md.venue)) || showVenue(title, [band.name, ...band.creators]);
  const city = clean(first(md.coverage));
  if (!venue || venue.length < 3) return { ok: false, reason: 'venue' };
  if (!city) return { ok: false, reason: 'city' };
  const sourceRaw = clean(first(md.source));
  const source = classifySource(doc.identifier, sourceRaw);
  const taper = clean(first(md.taper)) || clean(first(md.transferer)) || clean(first(md.uploader)) || 'Unknown';
  const uploader = clean(first(md.uploader)) || 'Unknown';
  const want = norm(band.creators[0]).split(' ')[0];
  const artistCollection = collections
    .filter((c) => !GENERIC_COLLECTIONS.has(c.toLowerCase()))
    .sort((a, b) => Number(!norm(a).includes(norm(band.name).split(' ')[0])) - Number(!norm(b).includes(norm(band.name).split(' ')[0])) || Number(!norm(a).includes(want)) - Number(!norm(b).includes(want)))[0];
  const bandCollection = artistCollection || '';
  const showName = venue;
  let score = Math.log10(1 + doc.downloads);
  if (source === 'SBD') score += 0.85;
  else if (source === 'Matrix') score += 0.5;
  else if (source === 'FM') score += 0.25;
  else if (source === 'Unknown') score -= 1.2;
  if (city) score += 0.12;
  if (taper && taper !== 'Unknown') score += 0.1;
  if (sourceRaw) score += 0.08;
  if (uploader && uploader !== 'Unknown') score += 0.05;
  return {
    ok: true,
    score,
    show: {
      id: doc.identifier,
      band: band.name,
      bandSlug: band.slug,
      date,
      name: showName.slice(0, 90),
      venue: venue.slice(0, 90),
      city: city.slice(0, 70),
      source,
      sourceDetail: sourceRaw.slice(0, 70),
      taper: taper.slice(0, 70),
      uploader: uploader.slice(0, 70),
      downloads: doc.downloads,
      url: `https://archive.org/details/${encodeURIComponent(doc.identifier)}`,
      bandCollection,
      tracks: rows.map((r) => ({ no: r.no, title: r.title, file: r.file, dur: r.dur, size: r.size, ...(r.explicit ? { explicit: true } : {}) })),
    },
  };
}

async function checkStream(showId, file) {
  const url = `https://archive.org/download/${encodeURIComponent(showId)}/${file.split('/').map(encodeURIComponent).join('/')}`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { Range: 'bytes=0-2047', Origin: 'https://sleepy-classic.github.io' }, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      const buf = await res.arrayBuffer();
      const ct = res.headers.get('content-type') || '';
      const cors = res.headers.get('access-control-allow-origin') || '';
      const ok = res.status === 206 && /audio\/mpeg/.test(ct) && cors === '*' && buf.byteLength > 0;
      if (ok) return { ok: true, status: res.status, contentType: ct, cors };
      if (attempt === 2) return { ok: false, status: res.status, contentType: ct, cors, error: `bad stream` };
    } catch (e) {
      if (attempt === 2) return { ok: false, error: String(e?.message || e) };
    }
    await sleep(500 * (attempt + 1));
  }
  return { ok: false, error: 'stream failed' };
}

async function verifyShow(show) {
  /* Verified shows are cached by item + file list so a re-run never rechecks them. */
  const cacheKey = 'verify-' + show.id.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 100) + '-' + show.tracks.length + '-' + Buffer.from(show.tracks[0].file + '|' + show.tracks[show.tracks.length - 1].file).toString('hex').slice(0, 16) + '.json';
  try {
    const hit = JSON.parse(await readFile(path.join(CACHE_DIR, cacheKey), 'utf8'));
    if (hit && hit.ok === true) return { ok: true, checked: hit.checked, cached: true };
  } catch {
    /* not cached */
  }
  const results = new Array(show.tracks.length);
  let next = 0;
  let failed = null;
  async function worker() {
    while (next < show.tracks.length && !failed) {
      const i = next++;
      const r = await checkStream(show.id, show.tracks[i].file);
      results[i] = r;
      if (!r.ok) failed = { track: show.tracks[i].title, ...r };
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  const checked = results.filter(Boolean).length;
  if (!failed) await writeFile(path.join(CACHE_DIR, cacheKey), JSON.stringify({ ok: true, checked, at: new Date().toISOString() }));
  return { ok: !failed, failure: failed, checked };
}

/* ------------------------------------------------------------------ search */
console.log(`Searching collection:etree for ${BANDS.length} bands …`);
const perBand = [];
for (const band of BANDS) {
  const seen = new Set();
  const docs = [];
  for (const creator of band.creators) {
    try {
      const found = await searchItems(`collection:etree AND creator:"${creator.replace(/"/g, '')}" AND format:"VBR MP3"`, 30);
      for (const d of found) {
        if (!seen.has(d.identifier)) {
          seen.add(d.identifier);
          docs.push(d);
        }
      }
    } catch (e) {
      console.log(`  ! search failed for ${creator}: ${e.message}`);
    }
    await sleep(120);
  }
  docs.sort((a, b) => b.downloads - a.downloads);
  perBand.push({ band, docs: docs.slice(0, 22) });
  console.log(`  ${band.name}: ${docs.length} candidates`);
}

/* --------------------------------------------------------- pick and verify */
console.log('Reading item metadata …');
const evaluated = [];
{
  let next = 0;
  let done = 0;
  const total = perBand.reduce((a, b) => a + b.docs.length, 0);
  async function worker() {
    while (next < perBand.length * 22) {
      const i = next++;
      const bi = Math.floor(i / 22);
      const di = i % 22;
      const group = perBand[bi];
      if (!group || di >= group.docs.length) continue;
      const res = await evaluateCandidate(group.docs[di], group.band).catch(() => ({ ok: false, reason: 'error' }));
      if (res.ok) evaluated.push({ bi, show: res.show, score: res.score });
      done++;
      if (done % 25 === 0) console.log(`  metadata ${done}/${total}`);
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker));
}

const byBand = new Map();
for (const e of evaluated) {
  const list = byBand.get(e.bi) || [];
  list.push(e);
  byBand.set(e.bi, list);
}
for (const list of byBand.values()) list.sort((a, b) => b.score - a.score || b.show.downloads - a.show.downloads);

console.log('Verifying streams for the top candidates (206 + audio/mpeg + CORS *) …');
const dropped = [];
const selected = [];
let verifiedTracks = 0;
const bandEntries = [...byBand.entries()].sort((a, b) => a[0] - b[0]);
let bandNext = 0;
async function verifyBandWorker() {
  while (bandNext < bandEntries.length) {
    const [bi, list] = bandEntries[bandNext++];
    const band = perBand[bi].band;
    let picked = 0;
    for (const entry of list) {
      if (picked >= band.pick) break;
      const show = entry.show;
      const v = await verifyShow(show);
      if (!v.ok) {
        dropped.push({ id: show.id, band: band.name, reason: v.failure?.error || 'stream', track: v.failure?.track || '' });
        console.log(`  drop ${show.id} (${v.failure?.track || 'stream'})`);
        continue;
      }
      verifiedTracks += v.checked;
      selected.push(entry);
      picked++;
      console.log(`  ${band.name}: ${show.id} — ${show.source}, ${show.tracks.length} tracks, ${show.downloads} downloads${v.cached ? ' (cached)' : ''}`);
    }
    if (picked < band.pick) console.log(`  ! ${band.name}: only ${picked}/${band.pick} verified shows`);
  }
}
await Promise.all(Array.from({ length: 5 }, verifyBandWorker));

/* -------------------------------------------------------------- assemble */
selected.sort((a, b) => a[0] - b[0] || b.score - a.score);
const bandsOut = [];
for (let bi = 0; bi < perBand.length; bi++) {
  const band = perBand[bi].band;
  const mine = selected.filter((e) => e.bi === bi).map((e) => e.show);
  if (!mine.length) continue;
  const collCounts = new Map();
  for (const s of mine) if (s.bandCollection) collCounts.set(s.bandCollection, (collCounts.get(s.bandCollection) || 0) + 1);
  const topColl = [...collCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
  const policyUrl = topColl ? `https://archive.org/details/${encodeURIComponent(topColl)}` : 'https://archive.org/details/etree';
  for (const s of mine) {
    delete s.bandCollection;
    s.policyUrl = policyUrl;
  }
  bandsOut.push({
    slug: band.slug,
    name: band.name,
    legendary: band.legendary === true,
    policyUrl,
    showCount: mine.length,
    trackCount: mine.reduce((a, s) => a + s.tracks.length, 0),
    downloads: mine.reduce((a, s) => a + s.downloads, 0),
  });
}
bandsOut.sort((a, b) => b.downloads - a.downloads || a.name.localeCompare(b.name));
const shows = selected
  .map((e) => e.show)
  .sort((a, b) => b.date.localeCompare(a.date) || b.downloads - a.downloads);

const trackCount = shows.reduce((a, s) => a + s.tracks.length, 0);
const out = {
  builtAt: new Date().toISOString(),
  licence: { code: 'LMA', name: LICENCE_NAME, url: 'https://archive.org/details/etree' },
  source: 'Internet Archive Live Music Archive, collection etree',
  bands: bandsOut,
  shows,
};
const json = JSON.stringify(out);
await writeFile(path.join(root, 'public/shows.json'), json + '\n');

const report = {
  builtAt: out.builtAt,
  bands: bandsOut.length,
  shows: shows.length,
  tracks: trackCount,
  verifiedTracks,
  dropped,
  skippedBands: ['Phish', "Gov't Mule", 'Dave Matthews Band', 'The Black Crowes (not in collection:etree)'],
  sources: shows.reduce((a, s) => ((a[s.source] = (a[s.source] || 0) + 1), a), {}),
  sizeBytes: Buffer.byteLength(json),
  bandList: bandsOut.map((b) => ({ name: b.name, shows: b.showCount, tracks: b.trackCount, policyUrl: b.policyUrl, downloads: b.downloads })),
  showList: shows.map((s) => ({ id: s.id, band: s.band, date: s.date, venue: s.venue, city: s.city, source: s.source, taper: s.taper, uploader: s.uploader, downloads: s.downloads, tracks: s.tracks.length, policyUrl: s.policyUrl })),
};
await writeFile(path.join(root, 'docs/catalog-live-build.json'), JSON.stringify(report, null, 2) + '\n');
console.log(`\nWrote public/shows.json: ${shows.length} shows, ${bandsOut.length} bands, ${trackCount} tracks, ${(report.sizeBytes / 1024).toFixed(1)} KB`);
console.log('Sources:', JSON.stringify(report.sources));
