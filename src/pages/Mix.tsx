import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art, type ArtVariant } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import { player } from '../lib/player';
import * as store from '../lib/store';
import { mixMap } from '../lib/catalog';
import { fmtDuration } from '../lib/format';
import type { Track } from '../lib/types';

export function MixPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const cache = store.useStore((s) => s.trackCache);
  const mix = mixMap.get(id);

  if (!mix) {
    return (
      <div className="page">
        <EmptyState
          icon="sparkles"
          title={t('mixNotFound')}
          body={t('homeForYouSubFresh')}
          action={
            <Link to="/" className="btn btn-primary">
              {t('navHome')}
            </Link>
          }
        />
      </div>
    );
  }

  const list = mix.trackIds.map((tid) => store.resolveTrack(tid)).filter((x): x is Track => Boolean(x));
  const ids = list.map((x) => x.id);
  const total = list.reduce((a, x) => a + x.duration, 0);
  void cache;

  return (
    <div className="page page-mix">
      <Link to="/" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navHome')}
      </Link>

      <header className="collection-head glass glass-3">
        <div className="collection-art is-mix">
          <Art seed={mix.id} palette={mix.palette} variant={(mix.artwork as ArtVariant) || 'orb'} eager radius={26} />
        </div>
        <div className="collection-info">
          <p className="collection-kicker">{t('homeMixes')}</p>
          <h1 className="collection-title">{mix.title[lang]}</h1>
          <p className="collection-meta">
            {mix.subtitle[lang]} — {t('libraryTrackCount', { n: list.length })}, {fmtDuration(total, lang)}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" onClick={() => player.playContext(ids, 0, 'mix', mix.id)}>
              <Icon name="play" size={18} />
              <span>{t('mixPlayAll')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => player.playContext(ids, 0, 'mix', mix.id, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('mixShuffle')}</span>
            </button>
          </div>
        </div>
      </header>

      <section className="section">
        <ul className="list-card glass glass-2">
          {list.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={ids} source="mix" sourceId={mix.id} showAlbum />
          ))}
        </ul>
        <p className="section-foot">{t('homeCredit')}</p>
      </section>
    </div>
  );
}
