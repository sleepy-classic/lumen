import { useMemo } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { artPalette } from '../lib/catalog';
import { buildRecap } from '../lib/mixes';
import { fmtDate, fmtDuration, fmtMonth, fmtNumber } from '../lib/format';

const PERSONALITY: Record<string, string> = {
  quiet: 'recapPersQuiet',
  night: 'recapPersNight',
  groove: 'recapPersGroove',
  stage: 'recapPersStage',
  cloud: 'recapPersCloud',
  light: 'recapPersLight',
};

function topIds(recap: ReturnType<typeof buildRecap>): string[] {
  return recap.topTracks.map((x) => x.track.id);
}

export function RecapPage() {
  const { t, lang } = useT();
  const appState = store.useStore((s) => s);
  const recap = useMemo(() => buildRecap(appState), [appState.history, appState.trackCache]);

  if (!recap.hasData) {
    return (
      <div className="page page-recap">
        <header className="page-head">
          <h1 className="page-title">{t('recapTitle')}</h1>
          <p className="page-sub">{t('recapSub')}</p>
        </header>
        <EmptyState
          icon="recap"
          title={t('recapEmpty')}
          body={t('recapEmptyBody')}
          action={
            <Link to="/" className="btn btn-primary">
              <Icon name="play" size={18} />
              <span>{t('recapEmptyCta')}</span>
            </Link>
          }
        />
      </div>
    );
  }

  const minutes = Math.max(1, Math.round(recap.totalMs / 60000));
  const maxMonth = Math.max(1, ...recap.byMonth);
  const ids = topIds(recap);
  const topArtist = recap.topArtists[0];
  const maxArtist = topArtist?.ms || 1;
  const maxGenre = recap.topGenres[0]?.ms || 1;

  return (
    <div className="page page-recap">
      <header className="page-head">
        <p className="page-sub">{t('recapSub')}</p>
        <h1 className="recap-year">{t('recapYearLabel', { year: recap.year })}</h1>
      </header>

      <div className="recap-grid">
        <div className="recap-stat glass glass-2">
          <strong className="recap-num">{fmtNumber(minutes, lang)}</strong>
          <span className="recap-lab">{t('recapMinutes')}</span>
        </div>
        <div className="recap-stat glass glass-2">
          <strong className="recap-num">{fmtNumber(recap.plays, lang)}</strong>
          <span className="recap-lab">{t('recapPlays')}</span>
        </div>
      </div>

      <section className="section">
        <div className="recap-persona glass glass-2">
          <div>
            <p className="collection-kicker">{t('recapPersonality')}</p>
            <h2 className="recap-persona-title">{t(PERSONALITY[recap.personality])}</h2>
          </div>
          {recap.topGenres[0] && (
            <p className="recap-persona-sub">
              {recap.topGenres[0].genre}, {fmtDuration(recap.topGenres[0].ms / 1000, lang)}
            </p>
          )}
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">{t('recapByMonth', { year: recap.year })}</h2>
        <div className="recap-chart glass glass-2" role="img" aria-label={`${t('recapByMonth', { year: recap.year })}: ${recap.byMonth.map((v, i) => `${fmtMonth(i, lang)} ${Math.round(v / 60000)} ${t('recapMinutes')}`).join(', ')}`}>
          {recap.byMonth.map((v, i) => (
            <div className="recap-col" key={i} title={`${fmtMonth(i, lang, 'long')}: ${fmtDuration(v / 1000, lang)}`}>
              <span className="recap-bar-wrap">
                <span className={`recap-bar ${v === 0 ? 'is-zero' : ''}`} style={{ height: `${Math.max(v > 0 ? 6 : 2, Math.round((v / maxMonth) * 100))}%` }} />
              </span>
              <span className="recap-month">{fmtMonth(i, lang)}</span>
            </div>
          ))}
        </div>
      </section>

      {recap.topTracks.length > 0 && (
        <section className="section">
          <div className="section-head">
            <h2 className="section-title">{t('recapTopTracks')}</h2>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => player.playContext(ids, 0, 'recap', '')}>
              <Icon name="play" size={16} />
              <span>{t('recapPlayTop')}</span>
            </button>
          </div>
          <ul className="list-card glass glass-2">
            {recap.topTracks.map((x, i) => (
              <TrackRow key={x.track.id} track={x.track} ids={ids} source="recap" rank={i + 1} showAlbum trailing={fmtDuration(x.ms / 1000, lang)} />
            ))}
          </ul>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t('recapTopArtists')}</h2>
        <ul className="bars glass glass-2">
          {recap.topArtists.map((a) => (
            <li key={a.name} className="bar-row">
              <span className="bar-name">{a.name}</span>
              <span className="bar-track" aria-hidden="true">
                <span className="bar-fill" style={{ width: `${Math.max(4, Math.round((a.ms / maxArtist) * 100))}%` }} />
              </span>
              <span className="bar-val">{fmtDuration(a.ms / 1000, lang)}</span>
            </li>
          ))}
        </ul>
      </section>

      {recap.topGenres.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t('recapTopGenres')}</h2>
          <ul className="bars glass glass-2">
            {recap.topGenres.map((g) => (
              <li key={g.genre} className="bar-row">
                <span className="bar-name">{g.genre}</span>
                <span className="bar-track" aria-hidden="true">
                  <span className="bar-fill" style={{ width: `${Math.max(4, Math.round((g.ms / maxGenre) * 100))}%` }} />
                </span>
                <span className="bar-val">{fmtDuration(g.ms / 1000, lang)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {recap.firstTrack && (
        <section className="section">
          <h2 className="section-title">{t('recapFirst')}</h2>
          <div className="first-play glass glass-2">
            <Art seed={recap.firstTrack.albumId} palette={artPalette(recap.firstTrack.albumId)} size={64} radius={18} variant="rings" />
            <div className="first-play-text">
              <strong>{recap.firstTrack.title}</strong>
              <span>{recap.firstTrack.artist}</span>
              <span className="first-play-date">
                {fmtDate(recap.firstTrack ? (appState.history.find((e) => e.trackId === recap.firstTrack!.id)?.at ?? Date.now()) : Date.now(), lang, { day: 'numeric', month: 'long', year: 'numeric' })}
              </span>
            </div>
          </div>
        </section>
      )}

      <p className="section-foot center">{t('recapShareNote')}</p>
    </div>
  );
}

