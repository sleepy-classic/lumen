import { useEffect, useMemo, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { useT } from '../lib/i18n';
import { artPalette } from '../lib/catalog';
import { fmtNumber } from '../lib/format';
import { loadShows, useShows, type LiveBand } from '../lib/shows';

/* Artists: the famous bands with free, band-approved live shows from the
   Internet Archive Live Music Archive. Each card opens the artist page with
   that band's concerts. */
export function ArtistsPage() {
  const { t, lang } = useT();
  const snapshot = useShows();
  const [legendaryOnly, setLegendaryOnly] = useState(false);

  useEffect(() => {
    void loadShows();
  }, []);

  const bands = useMemo<LiveBand[]>(() => {
    const all = snapshot.data?.bands || [];
    const list = legendaryOnly ? all.filter((b) => b.legendary) : all;
    return [...list].sort((a, b) => Number(b.legendary) - Number(a.legendary) || b.downloads - a.downloads || a.name.localeCompare(b.name));
  }, [snapshot.version, legendaryOnly]);

  return (
    <div className="page page-artists" data-testid="artists-page">
      <Link to="/" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navHome')}
      </Link>

      <header className="artists-head glass glass-3">
        <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('liveKicker')}</span>
        <h1 className="collection-title">{t('liveArtistsTitle')}</h1>
        <p className="collection-desc">{t('liveArtistsSub')}</p>
        <div className="live-chip-row" role="group" aria-label={t('liveLegendary')}>
          <button
            type="button"
            className={`live-chip ${!legendaryOnly ? 'is-on' : ''}`}
            aria-pressed={!legendaryOnly}
            onClick={() => setLegendaryOnly(false)}
            data-live-chip="all"
          >
            {t('liveAllBands')}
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
      </header>

      {snapshot.error && !snapshot.data ? (
        <EmptyState icon="disc" title={t('liveArtistsError')} body={t('liveArtistsErrorBody')} />
      ) : !snapshot.data ? (
        <p className="note glass glass-1" role="status" data-testid="artists-loading">{t('liveLoading')}</p>
      ) : (
        <div className="artist-grid" data-testid="artists-grid">
          {bands.map((band) => {
            const seed = `band-${band.slug}`;
            return (
              <Link key={band.slug} to={`/artist/${band.slug}`} className="artist-card glass glass-2" data-artist-card={band.slug}>
                <span className="artist-card-art">
                  <Art seed={seed} palette={artPalette(seed)} variant="orb" radius={18} />
                </span>
                <span className="artist-card-text">
                  <span className="artist-card-name">{band.name}</span>
                  <span className="artist-card-meta">
                    {t('liveShowCount', { n: band.showCount })} · {t('libraryTrackCount', { n: band.trackCount })}
                  </span>
                  <span className="artist-card-foot">
                    {band.legendary && <span className="live-tag"><Icon name="sparkles" size={11} />{t('liveLegendaryTag')}</span>}
                    <span className="artist-card-dl">{fmtNumber(band.downloads, lang)} {lang === 'de' ? 'Downloads' : 'downloads'}</span>
                  </span>
                </span>
                <Icon name="chevronRight" size={17} />
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
