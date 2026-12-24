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
import { fmtDuration } from '../lib/format';

export function AlbumPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const cache = store.useStore((s) => s.trackCache);
  const bundle = useMemo(() => store.getAlbumBundle(id), [id, cache]);

  if (!bundle) {
    return (
      <div className="page">
        <EmptyState
          icon="disc"
          title={t('albumNotFound')}
          body={t('albumNotFoundBody')}
          action={
            <Link to="/search" className="btn btn-primary">
              <Icon name="search" size={18} />
              <span>{t('navSearch')}</span>
            </Link>
          }
        />
      </div>
    );
  }

  const { album, tracks } = bundle;
  const ids = tracks.map((x) => x.id);
  const lic = album.license;

  return (
    <div className="page page-album">
      <Link to="/search" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navSearch')}
      </Link>

      <header className="collection-head glass glass-3">
        <div className="collection-art is-cover">
          <Art seed={album.id} palette={artPalette(album.id)} cover={album.cover} variant="rings" eager radius={26} />
        </div>
        <div className="collection-info">
          <p className="collection-kicker">
            {t('sourceAlbum')}, {album.genre}
          </p>
          <h1 className="collection-title">{album.title}</h1>
          <p className="collection-artist">
            <Link to={`/artist/${album.artist.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60)}`} className="text-link">
              {album.artist}
            </Link>
            {album.year ? `, ${album.year}` : ''}
          </p>
          <p className="collection-meta">
            {t('libraryTrackCount', { n: tracks.length })}, {fmtDuration(album.duration, lang)}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" onClick={() => player.playContext(ids, 0, 'album', album.id)}>
              <Icon name="play" size={18} />
              <span>{t('albumPlayAll')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => player.playContext(ids, 0, 'album', album.id, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('albumShuffle')}</span>
            </button>
          </div>
          <p className="collection-credit">
            <a href={lic.url} target="_blank" rel="noopener noreferrer" className="lic licence-link" title={lic.name}>
              {lic.code}
              <Icon name="external" size={12} />
            </a>
            <a href={album.sourceUrl} target="_blank" rel="noopener noreferrer" className="text-link">
              {t('albumViewSource')}
              <Icon name="external" size={13} />
            </a>
          </p>
        </div>
      </header>

      {album.description && (
        <section className="section">
          <h2 className="section-title">{t('albumAbout')}</h2>
          <p className="prose glass glass-2">{album.description}</p>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t('albumTracks')}</h2>
        <ul className="list-card glass glass-2">
          {tracks.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={ids} source="album" sourceId={album.id} />
          ))}
        </ul>
        <p className="section-foot">{t('albumSource')}. {lic.name}.</p>
      </section>
    </div>
  );
}
