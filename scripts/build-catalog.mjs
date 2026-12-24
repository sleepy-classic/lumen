#!/usr/bin/env node
/* Builds src/data/catalog.json from real Internet Archive items.
   Only items with a Creative Commons or public domain licence are kept.
   Every track keeps its licence URL and a link back to the Archive item.
   Real Archive popularity fields (downloads, week, month) are fetched from
   advancedsearch.php, ranked into a score, and written to albums and tracks. */
import { writeFile, mkdir } from 'node:fs/promises';

const UA = 'LumenCatalog/1.0 (+https://github.com/sleepy-classic/lumen)';

const ALBUMS = [
  /* ---- widely known / popular / viral legal items ---- */
  {
    id: 'nineinchnails_ghosts_I_IV',
    title: 'Ghosts I–IV',
    artist: 'Nine Inch Nails',
    genre: 'Industrial',
    year: 2008,
    pick: [
      '01_Ghosts_I.mp3',
      '02_Ghosts_I.mp3',
      '08_Ghosts_I.mp3',
      '13_Ghosts_II.mp3',
      '20_Ghosts_III.mp3',
      '28_Ghosts_IV.mp3',
      '34_Ghosts_IV.mp3',
      '36_Ghosts_IV.mp3',
    ],
    titleMap: {
      '01_Ghosts_I.mp3': '1 Ghosts I',
      '02_Ghosts_I.mp3': '2 Ghosts I',
      '08_Ghosts_I.mp3': '8 Ghosts I',
      '13_Ghosts_II.mp3': '13 Ghosts II',
      '20_Ghosts_III.mp3': '20 Ghosts III',
      '28_Ghosts_IV.mp3': '28 Ghosts IV',
      '34_Ghosts_IV.mp3': '34 Ghosts IV',
      '36_Ghosts_IV.mp3': '36 Ghosts IV',
    },
  },
  {
    id: 'nine_inch_nails_the_slip',
    title: 'The Slip',
    artist: 'Nine Inch Nails',
    genre: 'Industrial Rock',
    year: 2008,
    pick: [
      '02_1000000.mp3',
      '03_letting_you.mp3',
      '04_discipline.mp3',
      '05_echoplex.mp3',
      '06_head_down.mp3',
      '07_lights_in_the_sky.mp3',
    ],
    titleMap: { '04_discipline.mp3': 'Discipline' },
  },
  {
    id: 'monkeys-spinning-monkeys',
    title: 'Monkeys Spinning Monkeys',
    artist: 'Kevin MacLeod',
    genre: 'Comedy',
    year: 2014,
  },
  {
    id: 'Classical_Sampler-9615',
    title: 'Classical Sampler',
    artist: 'Kevin MacLeod',
    genre: 'Classical',
    year: 2011,
    pick: [
      'Kevin_MacLeod_-_Also_Sprach_Zarathustra.mp3',
      'Kevin_MacLeod_-_Brandenburg_Concerto_No4-1_BWV1049.mp3',
      'Kevin_MacLeod_-_Canon_in_D_Major.mp3',
      'Kevin_MacLeod_-_Dance_of_the_Sugar_Plum_Fairy.mp3',
      'Kevin_MacLeod_-_Danse_Macabre.mp3',
      'Kevin_MacLeod_-_Gymnopedie_No_1.mp3',
      'Kevin_MacLeod_-_Prelude_in_C_-_BWV_846.mp3',
      'Kevin_MacLeod_-_Sinfonia_Number_5.mp3',
    ],
  },
  {
    id: 'FREE_background_music_dhalius',
    title: 'Top 30 Background Music for Your Videos 2025',
    artist: 'Dhalius Music',
    genre: 'Background',
    year: 2025,
    pick: [
      'BackgroundMusica2.mp3',
      'BloodCity.mp3',
      'Director.mp3',
      'FormulaFantasy.mp3',
      'Guilt.mp3',
      'Hangout.mp3',
      'HowLovely.mp3',
      'PandaKiller.mp3',
    ],
    titleMap: {
      'BackgroundMusica2.mp3': 'Background Music 2',
      'BloodCity.mp3': 'Blood City',
      'Director.mp3': 'Director',
      'FormulaFantasy.mp3': 'Formula Fantasy',
      'Guilt.mp3': 'Guilt',
      'Hangout.mp3': 'Hangout',
      'HowLovely.mp3': 'How Lovely',
      'PandaKiller.mp3': 'Panda Killer',
    },
  },
  {
    id: 'badpanda049',
    title: 'Eclectic Prawn',
    artist: 'Dumbo Gets Mad',
    genre: 'Psychedelic Pop',
    pick: ['DumboGetsMad-EclecticPrawn.mp3', '02.DumboGetsMad-PlumyTale.mp3'],
    stripTitlePrefix: /^Dumbo Gets Mad\s*[-–]\s*/i,
  },
  {
    id: 'badpanda018',
    title: 'Brick City Love Song',
    artist: 'Riding Alone for Thousands of Miles',
    genre: 'Indie Rock',
    limit: 6,
    stripTitlePrefix: /^Riding Alone For Thousands Of Miles\s*[-–]\s*/i,
  },
  {
    id: 'DWK301',
    title: 'Born To Be Beats',
    artist: 'Mounika',
    genre: 'Beats',
    year: 2015,
    limit: 4,
    titleMap: {
      'Mounika_-_01_-_oooOOOooo.mp3': 'oooOOOooo',
      'Mounika_-_02_-_SoInLoveWithYou.mp3': 'So in Love With You',
      'Mounika_-_03_-_What_You_Wanna_Do.mp3': 'What You Wanna Do',
      'Mounika_-_04_-_Soul_Blue_Tango.mp3': 'Soul Blue Tango',
    },
  },
  {
    id: 'Vkrsnl038MirandaShvangiradzeTalkToMeEp',
    title: 'Talk to Me EP',
    artist: 'Miranda Shvangiradze',
    genre: 'Jazz',
  },
  {
    id: 'DWK217',
    title: 'Nightwalker (Vol. 1)',
    artist: 'Boogie Belgique',
    genre: 'Downtempo',
    year: 2013,
    limit: 6,
  },
  {
    id: 'Grab_Bag-12446',
    title: 'Grab Bag',
    artist: 'Jahzzar',
    genre: 'Indie',
  },
  {
    id: 'jahzzar-boulevard-st-germain',
    title: 'Boulevard St Germain',
    artist: 'Jahzzar',
    genre: 'Indie',
    titleMap: { 'Jahzzar-BoulevardStGermain.mp3': 'Boulevard St Germain' },
  },
  {
    id: 'scott-buckley-sleep',
    title: 'Sleep',
    artist: 'Scott Buckley',
    genre: 'Ambient',
    titleMap: { 'ScottBuckley-Sleep.mp3': 'Sleep' },
  },
  {
    id: 'alexandernakaradathereturn',
    title: 'The Return',
    artist: 'Alexander Nakarada',
    genre: 'Cinematic',
    titleMap: { 'Alexander_Nakarada_-_The_Return.mp3': 'The Return' },
  },
  {
    id: 'keys-of-moon-the-epic-hero',
    title: 'The Epic Hero',
    artist: 'Keys of Moon',
    genre: 'Cinematic',
    titleMap: { 'KeysOfMoon-TheEpicHero.mp3': 'The Epic Hero' },
  },
  {
    id: 'nomyn-fragments',
    title: 'Fragments',
    artist: 'Nomyn',
    genre: 'Electronic',
    titleMap: { 'Nomyn-Fragments.mp3': 'Fragments' },
  },
  {
    id: 'Komiku-Poupis_incredible_adventures',
    title: "Poupi's Incredible Adventures",
    artist: 'Komiku',
    genre: 'Chiptune',
    limit: 5,
  },
  {
    id: 'TalesOfADeadFish',
    title: 'Tales of a Dead Fish',
    artist: 'The Freak Fandango Orchestra',
    genre: 'Gypsy Punk',
    year: 2011,
    limit: 5,
  },
  {
    id: 'TheJazzAge',
    title: 'The Jazz Age',
    artist: 'Various Artists',
    genre: 'Jazz',
    pick: [
      'Aa1AprilShowers.mp3',
      'Aa1CaliforniaHereICome.mp3',
      'AaByeByeBlackbird.mp3',
      'AdPickYourselfUp.mp3',
      'AdTheWayYouLookTonight.mp3',
      'G05Charleston.mp3',
    ],
  },
  {
    id: 'ArturBayramgalin-InterroIsland',
    title: 'Interro Island',
    artist: 'Artur Bayramgalin',
    genre: 'Smooth Jazz',
    year: 2009,
    limit: 5,
  },
  {
    id: 'dmitriy-samoylenko-elements-knowledge',
    title: 'The Elements of Knowledge',
    artist: 'Dmitriy Samoylenko',
    genre: 'Ambient',
    year: 2012,
    limit: 3,
  },
  {
    id: '45rpm0392010NamelessDancers-RainCafe',
    title: 'Rain Cafe',
    artist: 'Nameless Dancers',
    genre: 'Chillout',
    year: 2010,
    limit: 3,
  },

  /* ---- original catalogue (kept; all ids unchanged) ---- */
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
  [/licenses\/publicdomain\/?$/, () => ['Public Domain', 'Creative Commons Public Domain Dedication']],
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

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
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
const albumTracksById = new Map();

for (const cfg of ALBUMS) {
  const m = await getJson(`https://archive.org/metadata/${cfg.id}`);
  const md = m.metadata || {};
  const lic = parseLicense(md.licenseurl);
  if (!lic) {
    console.warn('SKIP (no licence):', cfg.id, md.licenseurl);
    continue;
  }
  const creator = first(md.creator) || cfg.artist;
  const yearMatch = String(md.date || md.publicdate || md.year || '').match(/(19|20)\d{2}/);
  const year = cfg.year || (yearMatch ? Number(yearMatch[0]) : undefined);

  let mp3s = (m.files || [])
    .filter((f) => /MP3$/i.test(String(f.format || '')) && !/64kb/i.test(String(f.format || '')) && /\.mp3$/i.test(f.name))
    .filter((f) => !/_64kb|_64\.mp3$|_vbr\.mp3$|_320kb\.mp3$/i.test(f.name));

  if (cfg.pick) {
    const byName = new Map(mp3s.map((f) => [f.name, f]));
    const picked = [];
    for (const name of cfg.pick) {
      if (byName.has(name)) picked.push(byName.get(name));
      else console.warn('MISSING PICK:', cfg.id, name);
    }
    mp3s = picked;
  }
  if (!mp3s.length) {
    console.warn('SKIP (no VBR MP3):', cfg.id);
    continue;
  }
  const kept = cfg.pick ? mp3s : cfg.limit ? mp3s.slice(0, cfg.limit) : mp3s;
  const albumTracks = [];
  kept.forEach((f, i) => {
    let rawTitle = f.title && f.title !== 'None' ? String(f.title) : cleanName(f.name);
    let title = (cfg.titleMap && cfg.titleMap[f.name]) || cleanName(rawTitle).replace(/^\d{2}\.\s*/, '');
    if (cfg.stripTitlePrefix) {
      title = title.replace(cfg.stripTitlePrefix, '').trim();
      if (title) title = title[0].toUpperCase() + title.slice(1);
    }
    if (!title) return;
    const size = Number(f.size) || 0;
    const duration = Math.round(parseLength(f.length) * 100) / 100;
    if (!duration) return;
    let artist = cfg.albumArtist || cfg.artist;
    if (f.artist && f.artist !== 'None' && cfg.id !== 'NS050') artist = String(f.artist);
    if (cfg.id === 'NS050') artist = f.artist && f.artist !== 'None' ? String(f.artist) : 'No-Source Netlabel';
    if (cfg.id === 'OpenGoldbergVariations') artist = 'Kimiko Ishizaka';
    if (cfg.id === 'Monplaisir-SpacePorn') artist = 'Monplaisir';
    if (cfg.albumArtist) artist = cfg.albumArtist;
    let id = `${cfg.id}:${f.name}`;
    if (usedIds.has(id)) id = id + ':' + i;
    usedIds.add(id);
    const trackNo = cfg.pick ? i + 1 : Number(String(f.track || '').split('/')[0]) || i + 1;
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
  albumTracksById.set(cfg.id, albumTracks);
  tracks.push(...albumTracks);
  console.log(`${cfg.id.padEnd(46)} ${String(albumTracks.length).padStart(2)} tracks  ${lic.code}`);
  await new Promise((r) => setTimeout(r, 100));
}

/* ---- Real Archive popularity: item-level downloads, week and month counts ---- */
const measuredAt = new Date().toISOString();
const stats = new Map();
for (let i = 0; i < albums.length; i += 15) {
  const chunk = albums.slice(i, i + 15);
  const q = 'identifier:(' + chunk.map((a) => `"${a.id}"`).join(' OR ') + ')';
  const params = new URLSearchParams({ q, rows: '100', output: 'json' });
  for (const f of ['identifier', 'downloads', 'week', 'month', 'avg_rating']) params.append('fl[]', f);
  const res = await getJson('https://archive.org/advancedsearch.php?' + params);
  for (const doc of res.response?.docs || []) stats.set(doc.identifier, doc);
  await new Promise((r) => setTimeout(r, 150));
}

const scoreOf = (s) => num(s.downloads) + num(s.week) * 52 + num(s.month) * 12;

for (const a of albums) {
  const s = stats.get(a.id) || {};
  a.popularity = {
    downloads: num(s.downloads),
    week: num(s.week),
    month: num(s.month),
    score: scoreOf(s),
    rank: 0,
    measuredAt,
  };
}
albums.sort((x, y) => y.popularity.score - x.popularity.score || y.popularity.downloads - x.popularity.downloads || x.title.localeCompare(y.title));
albums.forEach((a, i) => {
  a.popularity.rank = i + 1;
});

const rankByAlbum = new Map(albums.map((a, i) => [a.id, i]));
for (const t of tracks) {
  const a = albums[rankByAlbum.get(t.albumId)];
  t.popularity = {
    downloads: a.popularity.downloads,
    week: a.popularity.week,
    month: a.popularity.month,
    score: a.popularity.score,
    rank: a.popularity.rank,
  };
}
tracks.sort((x, y) => {
  const ax = rankByAlbum.get(x.albumId);
  const ay = rankByAlbum.get(y.albumId);
  return ax - ay || x.trackNo - y.trackNo || x.title.localeCompare(y.title);
});

/* Viral chart seed: top tracks ordered by real Archive item score, capped at two
   tracks per album so one huge item cannot fill the whole chart. */
const viralTrackIds = [];
const perAlbum = new Map();
for (const t of tracks) {
  const n = perAlbum.get(t.albumId) || 0;
  if (n >= 2) continue;
  perAlbum.set(t.albumId, n + 1);
  viralTrackIds.push(t.id);
  if (viralTrackIds.length >= 30) break;
}
const viralRankById = new Map(viralTrackIds.map((id, i) => [id, i + 1]));
for (const t of tracks) {
  const r = viralRankById.get(t.id);
  if (r) t.viralRank = r;
}

const out = {
  builtAt: new Date().toISOString(),
  source: 'Internet Archive audio collections (netlabels, audio_music, etree)',
  popularity: {
    source: 'Internet Archive advancedsearch.php item fields: downloads, week, month',
    formula: 'downloads + week * 52 + month * 12',
    measuredAt,
    note: 'Track popularity is inherited from its Archive item; Archive does not expose per-file play counts. viralTrackIds takes at most two tracks per album.',
  },
  albums,
  tracks,
  viralTrackIds,
};
await mkdir('src/data', { recursive: true });
await writeFile('src/data/catalog.json', JSON.stringify(out));
const bytes = JSON.stringify(out).length;
console.log(`\nWrote src/data/catalog.json: ${albums.length} albums, ${tracks.length} tracks, ${(bytes / 1024).toFixed(1)} KB raw`);
const licCount = {};
for (const a of albums) {
  const n = albumTracksById.get(a.id)?.length || 0;
  licCount[a.license.code] = (licCount[a.license.code] || 0) + n;
}
console.log('Licences by track:', licCount);
console.log('\nTop 12 by Archive popularity score:');
for (const a of albums.slice(0, 12)) {
  console.log(`  #${String(a.popularity.rank).padStart(2)} ${a.id.padEnd(46)} dl=${a.popularity.downloads} wk=${a.popularity.week} mo=${a.popularity.month} score=${a.popularity.score}`);
}
console.log('\nViral chart seed (top 10):');
const albumById = new Map(albums.map((a) => [a.id, a]));
for (const id of viralTrackIds.slice(0, 10)) {
  const t = tracks.find((x) => x.id === id);
  const a = albumById.get(t.albumId);
  console.log(`  ${t.viralRank}. ${t.artist || a.artist} — ${t.title} (${a.title}) [${t.popularity.score}]`);
}
