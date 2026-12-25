import { useEffect, useMemo, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { AlbumCard, MixCard } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { LiveShowCard } from '../components/Live';
import { loadShows, scheduleShowsLoad, useShows, type LiveBand, type RawShow } from '../lib/shows';
import { useT } from '../lib/i18n';
import * as library from '../lib/library';
import { player } from '../lib/player';
import * as store from '../lib/store';
import { albums, archiveDownloads, artPalette, mixes, trackMap, tracks, viralTracks } from '../lib/catalog';
import { fmtDate, fmtNumber, greetingKey, locale } from '../lib/format';
import type { Track } from '../lib/types';

/* Home is the Prism front page: one featured viral pick, the Viral now shelf
   (real Archive downloads, editorially ordered for recognisability), the live
   Viral chart (Archive popularity lifted by local plays on this device), the
   hand-built mixes and six albums. Nothing on this page invents numbers. */

const EDITORIAL_IDS = [
  'nineinchnails_ghosts_I_IV:01_Ghosts_I.mp3',
  'monkeys-spinning-monkeys:Monkeys Spinning Monkeys.mp3',
  'DWK123:ProleteR_-_01_-_April_Showers.mp3',
  'DWK149:Boogie_Belgique_-_01_-_Dance_With_The_Democrat.mp3',
  'FREE_background_music_dhalius:BackgroundMusica2.mp3',
  'ArturBayramgalin-InterroIsland:01 - Interro Island.mp3',
];

const EDITORIAL_ARTISTS = ['Nine Inch Nails', 'Boogie Belgique', 'ProleteR', 'Kimiko Ishizaka', 'Kevin MacLeod', 'Scott Buckley', 'Kai Engel', 'Dumbo Gets Mad'];

function editorialShelf(): Track[] {
  const out: Track[] = [];
  const push = (t: Track | undefined) => {
    if (t && !out.some((x) => x.id === t.id) && out.length < 10) out.push(t);
  };
  for (const id of EDITORIAL_IDS) push(trackMap.get(id));
  for (const t of viralTracks) push(t);
  for (const t of tracks) {
    if (out.length >= 10) break;
    if (t.popularity && !out.some((x) => x.albumId === t.albumId)) push(t);
  }
  return out;
}

function playTrack(track: Track, ids: string[], source: string, sourceId = '') {
  const list = ids.includes(track.id) ? ids : [track.id, ...ids];
  player.playContext(list, list.indexOf(track.id), source, sourceId);
}

/* Live shelf order: real Archive downloads, a lift for soundboards and for
   the legendary bands, never an invented number. */
function liveScore(show: RawShow, legendary: Map<string, boolean>): number {
  let score = Math.log10(1 + show.downloads);
  if (show.source === 'SBD') score += 0.55;
  else if (show.source === 'Matrix') score += 0.3;
  if (legendary.get(show.bandSlug)) score += 0.75;
  if (show.tracks.length >= 12) score += 0.1;
  return score;
}

export function Home() {
  const { t, lang } = useT();
  const libVersion = library.useLibraryVersion();
  const cache = store.useStore((s) => s.trackCache);
  const showsSnap = useShows();
  const [legendaryOnly, setLegendaryOnly] = useState(false);

  useEffect(() => {
    scheduleShowsLoad();
  }, []);

  const liveBands = showsSnap.data?.bands || [];
  const liveShelf = useMemo(() => {
    const data = showsSnap.data;
    if (!data) return [];
    const legendary = new Map<string, boolean>(data.bands.map((b: LiveBand) => [b.slug, b.legendary]));
    const rows = data.shows.filter((s) => !legendaryOnly || legendary.get(s.bandSlug) === true);
    /* At most two shows per band, so the shelf reads as many famous bands. */
    const picked: RawShow[] = [];
    const perBand = new Map<string, number>();
    for (const show of [...rows].sort((a, b) => liveScore(b, legendary) - liveScore(a, legendary) || b.downloads - a.downloads)) {
      const n = perBand.get(show.bandSlug) || 0;
      if (n >= 2) continue;
      perBand.set(show.bandSlug, n + 1);
      picked.push(show);
      if (picked.length >= 10) break;
    }
    return picked;
  }, [showsSnap.version, legendaryOnly]);

  const now = new Date();
  const gKey = greetingKey(now.getHours());
  const greeting = t(gKey === 'morning' ? 'greetingMorning' : gKey === 'day' ? 'greetingDay' : gKey === 'evening' ? 'greetingEvening' : 'greetingNight');
  const dateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale(lang), { weekday: 'long', day: 'numeric', month: 'long' }).format(now);
    } catch {
      return fmtDate(now.getTime(), lang, { weekday: 'long', day: 'numeric', month: 'long' });
    }
  }, [lang]);

  const shelf = useMemo(() => editorialShelf(), []);
  const shelfIds = useMemo(() => shelf.map((x) => x.id), [shelf]);
  const feature = shelf[0] || trackMap.get(EDITORIAL_IDS[0]) || tracks[0];

  const chart = useMemo(() => {
    const counts = new Map<string, number>();
    for (const ev of library.getPlayEvents()) counts.set(ev.trackId, (counts.get(ev.trackId) || 0) + 1);
    const ranked = tracks
      .map((tr) => {
        const plays = counts.get(tr.id) || 0;
        const downloads = archiveDownloads(tr);
        const score = Math.log10(1 + downloads) + (tr.viralRank ? 0.42 : 0) + Math.min(4, plays * 0.85);
        return { track: tr, plays, downloads, score };
      })
      .filter((row) => row.downloads > 0)
      .sort((a, b) => b.score - a.score || b.downloads - a.downloads);
    /* one entry per album keeps the chart varied; the first track of an album
       is that album's highest-ranked track, so real Archive order is preserved */
    const seenAlbums = new Set<string>();
    const out: typeof ranked = [];
    for (const row of ranked) {
      const albumKey = row.track.albumId || row.track.id;
      if (seenAlbums.has(albumKey)) continue;
      seenAlbums.add(albumKey);
      out.push(row);
      if (out.length >= 10) break;
    }
    return out;
  }, [libVersion]);
  const chartTracks = useMemo(() => chart.map((row) => row.track), [chart]);
  const chartIds = useMemo(() => chartTracks.map((x) => x.id), [chartTracks]);

  const freshAlbums = useMemo(() => {
    const picked: typeof albums = [];
    for (const artist of EDITORIAL_ARTISTS) {
      const a = albums.find((x) => x.artist === artist && !picked.some((p) => p.id === x.id));
      if (a) picked.push(a);
      if (picked.length >= 6) break;
    }
    for (const a of albums) {
      if (picked.length >= 6) break;
      if (!picked.some((p) => p.id === a.id)) picked.push(a);
    }
    return picked;
  }, []);

  const recent = useMemo(() => library.toShellTracks(library.getRecentlyPlayed(4)).slice(0, 4), [libVersion, cache]);
  const recentIds = recent.map((x) => x.id);
  const homeMixes = mixes.slice(0, 4);
  const featureDownloads = archiveDownloads(feature);
  const featurePalette = artPalette(feature.albumId);

  return (
    <div className="page page-home home-prism lu-home" data-testid="home-page">
      <header className="home-head">
        <p className="home-date">{dateLabel}</p>
        <h1 className="home-title lu-greeting__title">
          {greeting}, <span>{t('homeListener')}</span>.
        </h1>
        <p className="home-lede">{t('homeLede')}</p>
      </header>

      <section className="section live-shelf" data-testid="live-tonight" data-section="live" aria-labelledby="live-shelf-title">
        <div className="section-head">
          <div>
            <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('liveKicker')}</span>
            <h2 className="section-title" id="live-shelf-title">{t('liveShelfTitle')}</h2>
            <p className="section-sub">{t('liveShelfSub')}</p>
          </div>
          <Link to="/artists" className="text-btn" data-live-all-artists>
            {t('liveSeeArtists')}
            <Icon name="chevronRight" size={16} />
          </Link>
        </div>
        <div className="live-chip-row" role="group" aria-label={t('liveLegendary')}>
          <button
            type="button"
            className={`live-chip ${!legendaryOnly ? 'is-on' : ''}`}
            aria-pressed={!legendaryOnly}
            onClick={() => setLegendaryOnly(false)}
            data-live-chip="all"
          >
            {t('liveAllBands')}
            {showsSnap.data ? <span className="live-chip-count">{liveBands.length}</span> : null}
          </button>
          <button
            type="button"
            className={`live-chip ${legendaryOnly ? 'is-on' : ''}`}
            aria-pressed={legendaryOnly}
            onClick={() => setLegendaryOnly(true)}
            data-live-chip="legendary"
          >
            <Icon name="sparkles" size={14} />
            {t('liveLegendary')}
          </button>
        </div>
        {showsSnap.error && !showsSnap.data ? (
          <p className="note glass glass-1" role="status">
            {t('liveArtistsError')}.{' '}
            <button type="button" className="text-btn" onClick={() => void loadShows()}>{t('retry')}</button>
          </p>
        ) : !showsSnap.data ? (
          <div className="hscroll live-rail" aria-busy="true" data-live-loading>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="live-card live-card-skeleton glass glass-2" aria-hidden="true" />
            ))}
          </div>
        ) : (
          <div className="hscroll live-rail" role="list" data-testid="live-shelf-rail">
            {liveShelf.map((show, i) => (
              <div className="live-rail-item" role="listitem" key={show.id}>
                <LiveShowCard show={show} variant={i} />
              </div>
            ))}
          </div>
        )}
        <p className="section-foot">{t('liveShelfNote')}</p>
      </section>

      <section className="home-feature glass glass-3" aria-labelledby="home-feature-title" style={{ ['--fa1' as string]: featurePalette[0], ['--fa2' as string]: featurePalette[1], ['--fa3' as string]: featurePalette[2] }}>
        <div className="home-feature-halo" aria-hidden="true" />
        <div className="home-feature-copy">
          <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('homeKickerNow')}</span>
          <h2 className="home-feature-title" id="home-feature-title">{feature.title}</h2>
          <p className="home-feature-artist">{feature.artist}</p>
          <p className="home-feature-meta">
            <span>{feature.genre}</span>
            <span>{t('homeArchiveDownloads', { n: fmtNumber(featureDownloads, lang) })}</span>
          </p>
          <div className="home-feature-actions">
            <button type="button" className="btn btn-primary" onClick={() => playTrack(feature, shelfIds, 'home', 'viral-now')} aria-label={`${t('play')} ${feature.title} — ${feature.artist}`}>
              <Icon name="play" size={18} />
              <span>{t('play')}</span>
            </button>
            <Link to={`/album/${encodeURIComponent(feature.albumId)}`} className="btn btn-quiet">
              <span>{t('homeOpenAlbum')}</span>
              <Icon name="chevronRight" size={17} />
            </Link>
          </div>
        </div>
        <button
          type="button"
          className="home-feature-art"
          onClick={() => playTrack(feature, shelfIds, 'home', 'viral-now')}
          aria-label={`${t('play')} ${feature.title} — ${feature.artist}`}
          tabIndex={-1}
        >
          <Art seed={feature.albumId} palette={featurePalette} variant="prism" radius={30} />
          <span className="home-feature-play" aria-hidden="true"><Icon name="play" size={22} /></span>
        </button>
        <div className="home-feature-foot">
          <span className="lic" title={feature.license.name}>{feature.license.code}</span>
          <a className="home-licence-link" href={feature.license.url} target="_blank" rel="noopener noreferrer"><span>{feature.license.name}</span><Icon name="external" size={12} /></a>
        </div>
      </section>

      <section className="section viral-shelf" data-testid="viral-now" data-section="viral">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('homeViralNow')}</h2>
            <p className="section-sub">{t('homeViralNowSub')}</p>
          </div>
          <button type="button" className="text-btn" onClick={() => playTrack(shelf[0], shelfIds, 'home', 'viral-now')}>
            {t('libraryPlayAll')}
          </button>
        </div>
        <div className="hscroll viral-rail" role="list">
          {shelf.map((tr, i) => (
            <button
              key={tr.id}
              type="button"
              role="listitem"
              className="viral-card"
              onClick={() => playTrack(tr, shelfIds, 'home', 'viral-now')}
              aria-label={`${t('play')} ${tr.title} — ${tr.artist}`}
              data-viral-card={tr.id}
            >
              <span className="viral-card-art">
                <Art seed={tr.albumId} palette={artPalette(tr.albumId)} variant={i % 3 === 0 ? 'prism' : i % 3 === 1 ? 'orb' : 'rings'} radius={22} />
                <span className="viral-card-play" aria-hidden="true"><Icon name="play" size={17} /></span>
                {tr.viralRank && <span className="viral-card-rank">{`#${tr.viralRank}`}</span>}
              </span>
              <span className="viral-card-title">{tr.title}</span>
              <span className="viral-card-artist">{tr.artist}</span>
              <span className="viral-card-meta">{tr.genre} · {t('homeArchiveDownloads', { n: fmtNumber(archiveDownloads(tr), lang) })}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="section viral-chart" data-testid="viral-chart">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('homeViralChart')}</h2>
            <p className="section-sub">{t('homeViralChartSub')}</p>
          </div>
        </div>
        <ol className="chart-list glass glass-2">
          {chart.map((row, i) => {
            const tr = row.track;
            return (
              <li key={tr.id} className="chart-item">
                <button
                  type="button"
                  className="chart-row"
                  onClick={() => playTrack(tr, chartIds, 'home', 'viral-chart')}
                  aria-label={`${t('homeChartRank', { n: i + 1 })}: ${tr.title} — ${tr.artist}`}
                  data-chart-track={tr.id}
                >
                  <span className="chart-rank">{String(i + 1).padStart(2, '0')}</span>
                  <span className="chart-art">
                    <Art seed={tr.albumId} palette={artPalette(tr.albumId)} cover={tr.cover} variant="rings" radius={14} />
                  </span>
                  <span className="chart-text">
                    <span className="chart-title">{tr.title}</span>
                    <span className="chart-artist">{tr.artist}</span>
                    <span className="chart-stats">
                      {t('homeArchiveDownloads', { n: fmtNumber(row.downloads, lang) })}
                      {row.plays > 0 && <em>{t('homePlaysHere', { n: row.plays })}</em>}
                    </span>
                  </span>
                  <span className="chart-go" aria-hidden="true"><Icon name="play" size={15} /></span>
                </button>
              </li>
            );
          })}
        </ol>
        <p className="section-foot chart-note">{t('homeChartNote')}</p>
      </section>

      <section className="section">
        <div className="section-head">
          <div>
            <h2 className="section-title">{t('homeMixes')}</h2>
            <p className="section-sub">{t('homeMixesSub')}</p>
          </div>
          <Link to="/for-you" className="text-btn">{t('navForYou')}<Icon name="chevronRight" size={16} /></Link>
        </div>
        <div className="hscroll mix-rail">
          {homeMixes.map((mix) => (
            <div className="hscroll-item" key={mix.id}>
              <MixCard mix={mix} />
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">{t('homeFresh')}</h2>
        </div>
        <div className="card-grid album-grid">
          {freshAlbums.map((album) => (
            <AlbumCard key={album.id} album={album} />
          ))}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">{t('homeRecent')}</h2>
            <Link to="/library" className="text-btn">{t('homeJumpBack')}<Icon name="chevronRight" size={16} /></Link>
          </div>
          <ul className="list-card glass glass-2">
            {recent.map((tr) => (
              <TrackRow key={tr.id} track={tr} ids={recentIds} source="recent" />
            ))}
          </ul>
        </section>
      )}

      <footer className="home-credit glass glass-1">
        <Icon name="info" size={17} />
        <p>{t('homeCredit')}</p>
      </footer>
    </div>
  );
}

