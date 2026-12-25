import { useEffect, useMemo } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { AlbumCard, EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { LiveShowCard } from '../components/Live';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { artistBySlug, slugify } from '../lib/catalog';
import { bandMap, liveTrackList, loadShows, showsForBand, useShows } from '../lib/shows';
import type { AlbumBundle } from '../lib/store';
import type { Track } from '../lib/types';
import { followArtist, isFollowing, unfollowArtist, useFollowingVersion } from '../lib/following';

export function ArtistPage({ slug }: { slug: string }) {
  const { t } = useT();
  const cache = store.useStore((s) => s.trackCache);
  useFollowingVersion();
  const showsSnap = useShows();

  useEffect(() => {
    void loadShows();
  }, []);

  const liveBand = showsSnap.version >= 0 ? bandMap.get(slug) : undefined;
  const liveShows = useMemo(() => showsForBand(slug), [slug, showsSnap.version]);
  const liveTracks = useMemo(() => liveShows.flatMap((s) => liveTrackList(s)), [liveShows, showsSnap.version]);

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
  }, [slug, cache, showsSnap.version]);

  const name = data.name || liveBand?.name || '';
  const loading = !name && showsSnap.loading;

  if (!name) {
    if (loading || (!showsSnap.data && !showsSnap.error)) {
      return (
        <div className="page page-artist">
          <p className="note glass glass-1" role="status">{t('liveLoading')}</p>
        </div>
      );
    }
    return (
      <div className="page">
        <EmptyState
          icon="user"
          title={t('artistNotFound')}
          body={t('artistNotFoundBody')}
          action={
            <Link to="/artists" className="btn btn-primary">
              <Icon name="user" size={18} />
              <span>{t('navArtists')}</span>
            </Link>
          }
        />
      </div>
    );
  }

  const hasCatalog = data.topTracks.length > 0;
  const playSource = hasCatalog ? data.topTracks : liveTracks;
  const ids = playSource.slice(0, 40).map((x) => x.id);
  const displayTracks = playSource.slice(0, 12);
  const followed = isFollowing(slug);
  const genres = [...data.genres];
  if (liveShows.length && !genres.includes('Live')) genres.push('Live');
  const metaParts: string[] = [];
  if (hasCatalog) metaParts.push(t('artistTrackCount', { n: data.topTracks.length }));
  if (liveShows.length) metaParts.push(`${t('liveShowCount', { n: liveShows.length })} · ${t('libraryTrackCount', { n: liveTracks.length })}`);
  if (genres.length) metaParts.push(genres.join(', '));

  return (
    <div className="page page-artist" data-testid="artist-page" data-artist-slug={slug}>
      <Link to={liveBand && !data.artist ? '/artists' : '/search'} className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {liveBand && !data.artist ? t('navArtists') : t('navSearch')}
      </Link>

      <header className="artist-head glass glass-3">
        <span className="artist-orb" aria-hidden="true">
          <Icon name={liveBand && !data.artist ? 'disc' : 'user'} size={34} />
        </span>
        <div>
          <p className="collection-kicker">
            {liveBand ? `${t('liveKicker')}${liveBand.legendary ? ` · ${t('liveLegendaryTag')}` : ''}` : t('sourceArtist')}
          </p>
          <h1 className="collection-title">{name}</h1>
          <p className="collection-meta">{metaParts.join(' · ')}</p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'artist', slug)}>
              <Icon name="play" size={18} />
              <span>{hasCatalog ? t('artistPlayAll') : t('livePlayShow')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'artist', slug, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('libraryShuffle')}</span>
            </button>
            <button
              type="button"
              className={`btn btn-quiet ${followed ? 'is-on' : ''}`}
              aria-pressed={followed}
              onClick={() => (followed ? unfollowArtist(slug) : followArtist(slug, name))}
              data-artist-follow
            >
              <Icon name={followed ? 'check' : 'plus'} size={18} />
              <span>{followed ? t('artistFollowing') : t('artistFollow')}</span>
            </button>
          </div>
          {followed && <p className="collection-meta" data-artist-follow-hint>{t('artistFollowSavedHint')}</p>}
        </div>
      </header>

      {liveShows.length > 0 && (
        <section className="section" data-testid="artist-shows">
          <div className="section-head">
            <div>
              <h2 className="section-title">{t('liveShows')}</h2>
              <p className="section-sub">{t('liveShelfNote')}</p>
            </div>
          </div>
          <div className="show-grid">
            {liveShows.map((show, i) => (
              <LiveShowCard key={show.id} show={show} variant={i} />
            ))}
          </div>
        </section>
      )}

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

      {displayTracks.length > 0 && (
        <section className="section">
          <h2 className="section-title">{t('artistTracks')}</h2>
          <ul className="list-card glass glass-2">
            {displayTracks.map((tr) => (
              <TrackRow key={tr.id} track={tr} ids={ids} source="artist" sourceId={slug} showAlbum={hasCatalog} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
