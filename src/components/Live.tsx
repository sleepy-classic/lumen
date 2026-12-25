import { Link } from './Link';
import { Icon } from './Icon';
import { Art } from './Art';
import { artPalette } from '../lib/catalog';
import { useT } from '../lib/i18n';
import { player } from '../lib/player';
import * as store from '../lib/store';
import { fmtNumber } from '../lib/format';
import {
  formatShowDate,
  liveTrackList,
  searchLive,
  showDuration,
  sourceLabel,
  type RawShow,
} from '../lib/shows';
import type { Track } from '../lib/types';

export function showSeed(show: RawShow): string {
  return `live-${show.bandSlug}-${show.date}-${show.id}`;
}

/** Plays a whole concert from the first track, or from a chosen track. */
export function playShow(show: RawShow, startTrackId?: string, source = 'show'): void {
  const tracks = liveTrackList(show);
  if (!tracks.length) return;
  store.cacheTracks(tracks);
  const ids = tracks.map((t) => t.id);
  const start = startTrackId ? Math.max(0, ids.indexOf(startTrackId)) : 0;
  player.playContext(ids, start, source, show.id);
}

export function LiveShowCard({ show, variant = 0 }: { show: RawShow; variant?: number }) {
  const { t, lang } = useT();
  const seed = showSeed(show);
  const palette = artPalette(seed);
  const artVariant = variant % 3 === 0 ? 'prism' : variant % 3 === 1 ? 'orb' : 'rings';
  return (
    <article className="live-card glass glass-2" data-show-card={show.id} data-band={show.bandSlug}>
      <Link to={`/show/${encodeURIComponent(show.id)}`} className="live-card-link">
        <span className="live-card-art">
          <Art seed={seed} palette={palette} variant={artVariant} radius={20} />
          <span className="live-card-badge">{sourceLabel(show.source)}</span>
        </span>
        <span className="live-card-body">
          <span className="live-card-band">{show.band}</span>
          <span className="live-card-title">{show.name}</span>
          <span className="live-card-meta">
            {show.city ? `${show.city} · ` : ''}
            {formatShowDate(show.date, lang)}
          </span>
          <span className="live-card-foot">
            {t('libraryTrackCount', { n: show.tracks.length })} · {fmtNumber(show.downloads, lang)} {lang === 'de' ? 'Downloads' : 'downloads'}
          </span>
        </span>
      </Link>
      <button
        type="button"
        className="live-card-play"
        onClick={() => playShow(show, undefined, 'home-live')}
        aria-label={`${t('livePlayShow')}: ${show.band} — ${show.name}, ${show.date}`}
      >
        <Icon name="play" size={16} />
      </button>
    </article>
  );
}

/** Live concert matches shown above the regular search results. */
export function LiveSearchPanel({ query }: { query: string }) {
  const { t, lang } = useT();
  const res = searchLive(query);
  if (!res.bands.length && !res.shows.length && !res.tracks.length) return null;
  const firstTracks = (show: RawShow) => liveTrackList(show);
  return (
    <section className="live-search glass glass-3" data-testid="live-search-panel" aria-labelledby="live-search-title">
      <div className="section-head">
        <div>
          <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('liveKicker')}</span>
          <h2 className="section-title" id="live-search-title">{t('searchLiveShows')}</h2>
        </div>
        <Link to="/artists" className="text-btn">{t('liveSeeArtists')}<Icon name="chevronRight" size={15} /></Link>
      </div>
      {res.bands.length > 0 && (
        <div className="live-chip-row" role="group" aria-label={t('searchLiveArtists')}>
          {res.bands.map((b) => (
            <Link key={b.slug} to={`/artist/${b.slug}`} className="live-chip live-chip-link" data-live-search-band={b.slug}>
              {b.name}
              <span className="live-chip-count">{b.showCount}</span>
            </Link>
          ))}
        </div>
      )}
      {res.shows.length > 0 && (
        <ul className="live-search-list">
          {res.shows.slice(0, 6).map((show, i) => {
            const seed = showSeed(show);
            const tracks = firstTracks(show);
            return (
              <li key={show.id} className="live-search-row" data-live-search-show={show.id}>
                <Link to={`/show/${encodeURIComponent(show.id)}`} className="live-search-hit">
                  <span className="live-search-art"><Art seed={seed} palette={artPalette(seed)} variant={i % 2 ? 'orb' : 'prism'} radius={12} /></span>
                  <span className="live-search-text">
                    <span className="live-search-title">{show.name}</span>
                    <span className="live-search-meta">
                      {show.band} · {show.city ? `${show.city} · ` : ''}
                      {formatShowDate(show.date, lang)} · {sourceLabel(show.source)} · {t('libraryTrackCount', { n: show.tracks.length })}
                    </span>
                  </span>
                </Link>
                <button
                  type="button"
                  className="icon-btn live-row-play"
                  onClick={() => playShow(show, undefined, 'search')}
                  aria-label={`${t('livePlayShow')}: ${show.band} — ${show.name}`}
                  disabled={!tracks.length}
                >
                  <Icon name="play" size={17} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {res.tracks.length > 0 && (
        <div className="live-search-tracks">
          <h3 className="live-search-sub">{t('searchLiveTracks')}</h3>
          <ul className="live-search-list">
            {res.tracks.map(({ show, track }) => (
              <li key={`${show.id}:${track.file}`} className="live-search-row live-search-song">
                <button
                  type="button"
                  className="live-search-hit"
                  onClick={() => {
                    const tr = liveTrackList(show).find((x: Track) => x.id === `live:${show.id}:${track.file}`);
                    playShow(show, tr?.id, 'search');
                  }}
                  aria-label={`${t('play')} ${track.title} — ${show.band}`}
                >
                  <span className="live-search-play" aria-hidden="true"><Icon name="play" size={14} /></span>
                  <span className="live-search-text">
                    <span className="live-search-title">{track.title}</span>
                    <span className="live-search-meta">{show.band} · {show.name} · {formatShowDate(show.date, lang)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="section-foot">{t('liveSearchNote')}</p>
    </section>
  );
}

/** Total playing time of a show, formatted for the concert page. */
export function showLength(show: RawShow): number {
  return showDuration(show);
}
