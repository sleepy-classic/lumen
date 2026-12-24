import { useMemo } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { AlbumCard, EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { artistBySlug, slugify } from '../lib/catalog';
import type { AlbumBundle } from '../lib/store';
import type { Track } from '../lib/types';
import { followArtist, isFollowing, unfollowArtist, useFollowingVersion } from '../lib/following';

export function ArtistPage({ slug }: { slug: string }) {
  const { t } = useT();
  const cache = store.useStore((s) => s.trackCache);
  useFollowingVersion();

  const data = useMemo(() => {
    const artist = artistBySlug.get(slug);
    const albumIds = new Set<string>(artist ? artist.albumIds : []);
    for (const tr of Object.values(cache)) {
      if (slugify(tr.artist) === slug || slugify(tr.albumArtist) === slug) albumIds.add(tr.albumId);
    }
    const bundles = [...albumIds].map((id) => store.getAlbumBundle(id)).filter((b): b is AlbumBundle => Boolean(b));
    const topTracks: Track[] = [];
    for (const b of bundles) {
      for (const tr of b.tracks) {
        if (slugify(tr.artist) === slug || slugify(b.album.artist) === slug) topTracks.push(tr);
      }
    }
    const name = artist?.name || bundles[0]?.album.artist || '';
    const genres = [...new Set(bundles.map((b) => b.album.genre))];
    return { artist, bundles, topTracks, name, genres };
  }, [slug, cache]);

  if (!data.name) {
    return (
      <div className="page">
        <EmptyState
          icon="user"
          title={t('artistNotFound')}
          body={t('artistNotFoundBody')}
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

  const ids = data.topTracks.slice(0, 40).map((x) => x.id);
  const displayTracks = data.topTracks.slice(0, 12);
  const followed = isFollowing(slug);

  return (
    <div className="page page-artist">
      <Link to="/search" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navSearch')}
      </Link>

      <header className="artist-head glass glass-3">
        <span className="artist-orb" aria-hidden="true">
          <Icon name="user" size={34} />
        </span>
        <div>
          <p className="collection-kicker">{t('sourceArtist')}</p>
          <h1 className="collection-title">{data.name}</h1>
          <p className="collection-meta">
            {t('artistTrackCount', { n: data.topTracks.length })}
            {data.genres.length ? `: ${data.genres.join(', ')}` : ''}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" onClick={() => player.playContext(ids, 0, 'artist', slug)}>
              <Icon name="play" size={18} />
              <span>{t('artistPlayAll')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => player.playContext(ids, 0, 'artist', slug, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('libraryShuffle')}</span>
            </button>
            <button
              type="button"
              className={`btn btn-quiet ${followed ? 'is-on' : ''}`}
              aria-pressed={followed}
              onClick={() => (followed ? unfollowArtist(slug) : followArtist(slug, data.name))}
              data-artist-follow
            >
              <Icon name={followed ? 'check' : 'plus'} size={18} />
              <span>{followed ? t('artistFollowing') : t('artistFollow')}</span>
            </button>
          </div>
          {followed && <p className="collection-meta" data-artist-follow-hint>{t('artistFollowSavedHint')}</p>}
        </div>
      </header>

      {data.bundles.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t('artistAlbums')}</h2>
          <div className="card-grid">
            {data.bundles.map((b) => (
              <AlbumCard key={b.album.id} album={b.album} />
            ))}
          </div>
        </section>
      )}

      <section className="section">
        <h2 className="section-title">{t('artistTracks')}</h2>
        <ul className="list-card glass glass-2">
          {displayTracks.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={ids} source="artist" sourceId={slug} showAlbum />
          ))}
        </ul>
      </section>
    </div>
  );
}
