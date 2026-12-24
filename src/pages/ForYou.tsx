import { useMemo } from 'react';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { buildForYou } from '../lib/mixes';
import { fmtDuration, fmtNumber } from '../lib/format';
import type { Track } from '../lib/types';

const PALETTE: [string, string, string] = ['#ffd27d', '#ff8a66', '#7c8cff'];

export function ForYouPage() {
  const { t, lang } = useT();
  const version = library.useLibraryVersion();
  const cache = store.useStore((s) => s.trackCache);
  const events = useMemo(() => library.getPlayEvents(), [version]);
  const forYou = useMemo(() => buildForYou(events, library.listLiked().map((tr) => tr.id), cache), [events, cache]);
  const list = forYou.trackIds.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x));
  const ids = list.map((x) => x.id);
  const totalMs = events.reduce((a, e) => a + e.msPlayed, 0);
  const total = list.reduce((a, x) => a + x.duration, 0);

  const sub =
    forYou.reason === 'fresh'
      ? t('forYouFresh')
      : forYou.topArtist && forYou.topGenre
        ? t('forYouBoth', { genre: forYou.topGenre, artist: forYou.topArtist })
        : forYou.topGenre
          ? t('forYouGenre', { genre: forYou.topGenre })
          : t('forYouArtist', { artist: forYou.topArtist || '' });

  return (
    <div className="page page-foryou">
      <header className="collection-head glass glass-3">
        <div className="collection-art is-mix">
          <Art seed="for-you" palette={PALETTE} variant="orb" eager radius={26} />
        </div>
        <div className="collection-info">
          <p className="collection-kicker">{t('homeYourMix')}</p>
          <h1 className="collection-title">{t('forYouTitle')}</h1>
          <p className="collection-meta">{sub}</p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={!list.length} onClick={() => player.playContext(ids, 0, 'foryou', '')}>
              <Icon name="play" size={18} />
              <span>{t('forYouPlay')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!list.length} onClick={() => player.playContext(ids, 0, 'foryou', '', { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('forYouShuffle')}</span>
            </button>
          </div>
        </div>
      </header>

      <div className="stat-row">
        {forYou.topGenre && (
          <div className="stat-card glass glass-2">
            <span className="stat-label">{t('forYouTopGenre')}</span>
            <strong className="stat-value">{forYou.topGenre}</strong>
          </div>
        )}
        {forYou.topArtist && (
          <div className="stat-card glass glass-2">
            <span className="stat-label">{t('forYouTopArtist')}</span>
            <strong className="stat-value">{forYou.topArtist}</strong>
          </div>
        )}
        <div className="stat-card glass glass-2">
          <span className="stat-label">{t('tabRecent')}</span>
          <strong className="stat-value">{fmtDuration(totalMs / 1000, lang)}</strong>
          <span className="stat-foot">
            {fmtNumber(events.length, lang)} {t('recapPlays')}
          </span>
        </div>
      </div>

      <section className="section">
        <h2 className="section-title">
          {t('homeMixes')}, {t('libraryTrackCount', { n: list.length })}, {fmtDuration(total, lang)}
        </h2>
        <ul className="list-card glass glass-2">
          {list.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={ids} source="foryou" showAlbum />
          ))}
        </ul>
      </section>

      <section className="section">
        <div className="why glass glass-2">
          <span className="why-glyph" aria-hidden="true">
            <Icon name="sparkles" size={24} />
          </span>
          <div>
            <h2 className="section-title">{t('forYouWhyTitle')}</h2>
            <p className="prose-plain">{t('forYouWhyBody')}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
