/* Real requests to LRCLIB and MyMemory for Lumen catalog tracks.
   Writes tests/lyrics/live-report.json. No keys, no accounts.
   Usage: node tests/lyrics/live-probe.mjs */
import { readFile, writeFile } from 'node:fs/promises';

const catalog = JSON.parse(await readFile('src/data/catalog.json', 'utf8'));
const albums = Object.fromEntries(catalog.albums.map((a) => [a.id, a]));
const pick = (albumId, title) => {
  const t = catalog.tracks.find((x) => x.albumId === albumId && x.title === title);
  const a = albums[albumId];
  return { id: t.id, title: t.title, artist: a.artist, album: a.title, duration: Math.round(t.duration), license: a.license.code };
};

const tracks = [
  pick('DWK123', 'April Showers'),
  pick('DWK123', 'U Can Get It'),
  pick('DWK123', 'Downtown Irony'),
  pick('DWK149', 'Black Train'),
  pick('SCL133', 'Waking Stars'),
  pick('SCL133', 'Melancholy Aftersounds'),
  pick('Monplaisir-SpacePorn', 'Yellow Star'),
  pick('leerosevere_musicforpodcasts_6', 'Let That Sink In'),
  pick('Jazz_Sampler-9619', 'AcidJazz'),
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const report = { at: new Date().toISOString(), lrclib: [], mymemory: [] };

for (const t of tracks) {
  const entry = { track: `${t.artist} — ${t.title}`, album: t.album, duration: t.duration, license: t.license };
  const get = new URL('https://lrclib.net/api/get');
  get.searchParams.set('artist_name', t.artist);
  get.searchParams.set('track_name', t.title);
  get.searchParams.set('album_name', t.album);
  get.searchParams.set('duration', String(t.duration));
  let res = await fetch(get, { headers: { 'User-Agent': 'Lumen lyrics probe (freebuff)' } });
  entry.getStatus = res.status;
  if (res.status === 200) {
    const j = await res.json();
    entry.getResult = {
      id: j.id,
      synced: Boolean(j.syncedLyrics),
      plain: Boolean(j.plainLyrics),
      instrumental: Boolean(j.instrumental),
      duration: j.duration,
      lines: j.syncedLyrics ? j.syncedLyrics.split('\n').filter((l) => /^\[\d/.test(l) && l.replace(/^\[[^\]]+\]\s*/, '').trim()).length : 0,
    };
  }
  await sleep(800);
  const search = new URL('https://lrclib.net/api/search');
  search.searchParams.set('track_name', t.title);
  search.searchParams.set('artist_name', t.artist);
  res = await fetch(search, { headers: { 'User-Agent': 'Lumen lyrics probe (freebuff)' } });
  entry.searchStatus = res.status;
  if (res.status === 200) {
    const list = await res.json();
    entry.searchCount = list.length;
    entry.searchResults = list.slice(0, 3).map((j) => ({
      id: j.id,
      duration: j.duration,
      synced: Boolean(j.syncedLyrics),
      plain: Boolean(j.plainLyrics),
      instrumental: Boolean(j.instrumental),
    }));
  }
  report.lrclib.push(entry);
  await sleep(800);
}

const pairs = ['Autodetect|de', 'Autodetect|fr'];
for (const pair of pairs) {
  const u = `https://api.mymemory.translated.net/get?q=${encodeURIComponent('March winds and April showers\nMake way for sweet May flowers')}&langpair=${encodeURIComponent(pair)}`;
  const res = await fetch(u);
  const j = await res.json();
  report.mymemory.push({
    pair,
    status: res.status,
    cors: res.headers.get('access-control-allow-origin'),
    quotaFinished: Boolean(j.quotaFinished),
    responseStatus: j.responseStatus,
    translated: j.responseData?.translatedText,
  });
  await sleep(500);
}

await writeFile('tests/lyrics/live-report.json', JSON.stringify(report, null, 2));
for (const e of report.lrclib) {
  console.log(
    `${e.track} (${e.duration}s, ${e.license}) → get ${e.getStatus}${e.getResult ? ` [synced=${e.getResult.synced} plain=${e.getResult.plain} instr=${e.getResult.instrumental} lines=${e.getResult.lines}]` : ''} | search ${e.searchStatus} (${e.searchCount ?? '-'})`,
  );
}
for (const m of report.mymemory) console.log(`MyMemory ${m.pair} → ${m.status} cors=${m.cors} quota=${m.quotaFinished} "${m.translated}"`);
