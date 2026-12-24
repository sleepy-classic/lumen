#!/usr/bin/env node
/* Builds src/data/catalog.json from real Internet Archive items.
   Only items with a Creative Commons or public domain licence are kept.
   Every track keeps its licence URL and a link back to the Archive item. */
import { writeFile, mkdir } from 'node:fs/promises';

const UA = 'LumenCatalog/1.0 (+https://github.com/sleepy-classic/lumen)';

const ALBUMS = [
  { id: 'OpenGoldbergVariations', title: 'Open Goldberg Variations', artist: 'Kimiko Ishizaka', composer: 'J. S. Bach', genre: 'Classical', year: 2012 },
  { id: 'SCL155', title: 'Rain Catcher', artist: 'Kai Engel', genre: 'Piano', year: 2019 },
  { id: 'SCL133', title: 'Evening Colors', artist: 'Kai Engel', genre: 'Neoclassical', year: 2018 },
  { id: 'KaiEngelTheRun', title: 'The Run', artist: 'Kai Engel', genre: 'Electronic', year: 2017 },
  { id: 'sb_reverie', title: 'Reverie', artist: 'Scott Buckley', genre: 'Neoclassical', year: 2023 },
  { id: 'Scott_Buckley-moonlight', title: 'Moonlight', artist: 'Scott Buckley', genre: 'Ambient', year: 2023 },
  { id: 'sb_insearchofsolitude', title: 'In Search of Solitude', artist: 'Scott Buckley', genre: 'Neoclassical', year: 2023 },
  { id: 'adrift-among-infinite-stars', title: 'Adrift Among Infinite Stars', artist: 'Scott Buckley', genre: 'Neoclassical', year: 2023 },
  { id: 'Scott_Buckley-into-the-unknown', title: 'Into the Unknown', artist: 'Scott Buckley', genre: 'Cinematic', year: 2023 },
  { id: 'Scott_Buckley-permafrost', title: 'Permafrost', artist: 'Scott Buckley', genre: 'Cinematic', year: 2023 },
  { id: 'leerosevere_musicforpodcasts_6', title: 'Music for Podcasts 6', artist: 'Lee Rosevere', genre: 'Ambient', year: 2019, limit: 8 },
  { id: 'Monplaisir-SpacePorn', title: 'Space Porn', artist: 'Monplaisir', genre: 'Ambient', year: 2016 },
  { id: 'Jazz_Sampler-9619', title: 'Jazz Sampler', artist: 'Kevin MacLeod', genre: 'Jazz', year: 2012, limit: 8 },
  { id: 'DWK149', title: 'Blueberry Hill', artist: 'Boogie Belgique', genre: 'Downtempo', year: 2014, limit: 8 },
  { id: 'DWK123', title: 'Curses From Past Times', artist: 'ProleteR', genre: 'Beats', year: 2013, limit: 8 },
  { id: 'DWK031', title: 'Deltitnu EP', artist: 'Aydio', genre: 'Trip-Hop', year: 2012 },
  { id: 'Vkrsnl037CandlegravityAMomentForMyself', title: 'A Moment for Myself', artist: 'Candlegravity', genre: 'Downtempo', year: 2014 },
  { id: 'NS050', title: 'Another Day, Another Way', artist: 'No-Source Netlabel', albumArtist: 'Various Artists', genre: 'Eclectic', year: 2019, limit: 10 },
  { id: 'Musopen-Libre', title: 'Musopen: Libre Classics', artist: 'Musopen', albumArtist: 'Musopen', genre: 'Classical', year: 2012, limit: 6 },
  { id: 'kglw2024-08-16.mysteryjackofficial', title: 'Live at Forest Hills Stadium', artist: 'King Gizzard & The Lizard Wizard', genre: 'Live', year: 2024, limit: 8 },
];

const LICENSES = [
  [/licenses\/by-nc-nd\/(\d\.\d)/, (v) => [`CC BY-NC-ND ${v}`, `Creative Commons Attribution-NonCommercial-NoDerivatives ${v}`]],
  [/licenses\/by-nc-sa\/(\d\.\d)/, (v) => [`CC BY-NC-SA ${v}`, `Creative Commons Attribution-NonCommercial-ShareAlike ${v}`]],
  [/licenses\/by-nc\/(\d\.\d)/, (v) => [`CC BY-NC ${v}`, `Creative Commons Attribution-NonCommercial ${v}`]],
  [/licenses\/by-nd\/(\d\.\d)/, (v) => [`CC BY-ND ${v}`, `Creative Commons Attribution-NoDerivatives ${v}`]],
  [/licenses\/by-sa\/(\d\.\d)/, (v) => [`CC BY-SA ${v}`, `Creative Commons Attribution-ShareAlike ${v}`]],
  [/licenses\/by\/(\d\.\d)/, (v) => [`CC BY ${v}`, `Creative Commons Attribution ${v}`]],
  [/publicdomain\/zero\/1\.0/, () => ['CC0 1.0', 'Creative Commons Zero 1.0 (public domain dedication)']],
  [/publicdomain\/mark\/1\.0/, () => ['Public Domain Mark 1.0', 'Public Domain Mark 1.0']],
];

function parseLicense(url) {
  if (!url) return null;
  const clean = String(url).trim().replace(/^http:\/\//, 'https://');
  for (const [re, make] of LICENSES) {
    const m = clean.match(re);
    if (m) {
      const [code, name] = make(m[1]);
      const canon = clean.includes('creativecommons.org') ? clean : clean;
      return { code, name, url: canon.endsWith('/') ? canon : canon + '/' };
    }
  }
  return null;
}

function parseLength(v) {
  if (v == null) return 0;
  const s = String(v).trim();
  if (s.includes(':')) {
    const parts = s.split(':').map(Number);
    if (parts.some((n) => Number.isNaN(n))) return 0;
    return parts.reduce((a, n) => a * 60 + n, 0);
  }
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : 0;
}

function cleanName(name) {
  let s = String(name).replace(/\.(mp3|ogg|flac|m4a)$/i, '').replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^.+?\s[-–]\s\d{1,2}\s[-–]\s/, (m) => '');
  s = s.replace(/^\d{1,2}[.\s_-]+(?=[A-Za-z(])/, '');
  return s.trim();
}

function slug(s) {
  return String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

function first(v) {
  return Array.isArray(v) ? v[0] : v;
}

async function getJson(url) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      if (attempt === 2) throw e;
      await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
    }
  }
}

const tracks = [];
const albums = [];
const usedIds = new Set();

for (const cfg of ALBUMS) {
  const m = await getJson(`https://archive.org/metadata/${cfg.id}`);
  const md = m.metadata || {};
  const lic = parseLicense(md.licenseurl);
  if (!lic) {
    console.warn('SKIP (no licence):', cfg.id, md.licenseurl);
    continue;
  }
  const dir = m.dir || `/0/items/${cfg.id}`;
  const creator = first(md.creator) || cfg.artist;
  const yearMatch = String(md.date || md.publicdate || md.year || '').match(/(19|20)\d{2}/);
  const year = cfg.year || (yearMatch ? Number(yearMatch[0]) : undefined);

  const mp3s = (m.files || [])
    .filter((f) => (f.format === 'VBR MP3' || (f.format === 'MP3' && !/64kb/i.test(f.name))) && /\.mp3$/i.test(f.name))
    .filter((f) => !/_64kb|_64\.mp3$/i.test(f.name));
  if (!mp3s.length) {
    console.warn('SKIP (no VBR MP3):', cfg.id);
    continue;
  }
  const kept = cfg.limit ? mp3s.slice(0, cfg.limit) : mp3s;
  const albumSlug = slug(cfg.title) + '-' + slug(cfg.artist);
  const albumTracks = [];
  kept.forEach((f, i) => {
    const titleRaw = f.title && f.title !== 'None' ? String(f.title) : cleanName(f.name);
    const title = cleanName(titleRaw).replace(/^\d{2}\.\s*/, '');
    if (!title) return;
    const size = Number(f.size) || 0;
    const duration = Math.round(parseLength(f.length) * 100) / 100;
    if (!duration) return;
    let artist = cfg.albumArtist || cfg.artist;
    if (f.artist && f.artist !== 'None' && cfg.id !== 'NS050') artist = String(f.artist);
    if (cfg.id === 'NS050') artist = f.artist && f.artist !== 'None' ? String(f.artist) : 'No-Source Netlabel';
    if (cfg.id === 'OpenGoldbergVariations') artist = 'Kimiko Ishizaka';
    if (cfg.id === 'Monplaisir-SpacePorn') artist = 'Monplaisir';
    let id = `${cfg.id}:${f.name}`;
    if (usedIds.has(id)) id = id + ':' + i;
    usedIds.add(id);
    const trackNo = Number(String(f.track || '').split('/')[0]) || i + 1;
    const src = `https://archive.org/download/${encodeURIComponent(cfg.id)}/${f.name.split('/').map(encodeURIComponent).join('/')}`;
    albumTracks.push({
      id,
      albumId: cfg.id,
      title,
      ...(artist !== (cfg.albumArtist || cfg.artist) ? { artist } : {}),
      trackNo,
      duration,
      size,
      file: f.name,
    });
  });
  if (!albumTracks.length) continue;
  albums.push({
    id: cfg.id,
    title: cfg.title,
    artist: cfg.albumArtist || cfg.artist,
    genre: cfg.genre,
    year,
    license: lic,
    cover: `https://archive.org/services/img/${cfg.id}`,
    sourceUrl: `https://archive.org/details/${cfg.id}`,
    description: first(md.description) ? String(first(md.description)).replace(/<[^>]+>/g, ' ').replace(/\p{Extended_Pictographic}|\uFE0F|\u200D/gu, '').replace(/\s+/g, ' ').trim().slice(0, 240) : '',
  });
  tracks.push(...albumTracks);
  console.log(`${cfg.id.padEnd(46)} ${String(albumTracks.length).padStart(2)} tracks  ${lic.code}`);
  await new Promise((r) => setTimeout(r, 150));
}

const out = {
  builtAt: new Date().toISOString(),
  source: 'Internet Archive audio collections (netlabels, audio_music, etree)',
  albums,
  tracks,
};
await mkdir('src/data', { recursive: true });
await writeFile('src/data/catalog.json', JSON.stringify(out));
const bytes = JSON.stringify(out).length;
console.log(`\nWrote src/data/catalog.json: ${albums.length} albums, ${tracks.length} tracks, ${(bytes / 1024).toFixed(1)} KB raw`);
const licCount = {};
for (const a of albums) licCount[a.license.code] = (licCount[a.license.code] || 0) + albums.length;
console.log('Licences:', licCount);
