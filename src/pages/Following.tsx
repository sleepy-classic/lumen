import { useMemo } from 'react';
import '../styles/extras.css';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { useExtrasT } from '../lib/extras-i18n';
import {
  followArtist,
  getFollowedArtists,
  setReleaseAlert,
  unfollowArtist,
  useFollowingVersion,
} from '../lib/following';
import { albums, artistAlbums, artistBySlug, artists, artPalette } from '../lib/catalog';
import type { Album, Artist } from '../lib/types';

function albumsForArtist(slug: string, name: string): Album[] {
  const artist = artistBySlug.get(slug);
  if (artist) return artistAlbums(artist);
  const lower = name.toLowerCase();
  return albums.filter((album) => album.artist.toLowerCase() === lower);
}

export function FollowingPage() {
  const { xt, lang } = useExtrasT();
  useFollowingVersion();
  const followed = getFollowedArtists();

  const followedAlbums = useMemo(() => {
    const seen = new Set<string>();
    const list: Album[] = [];
    for (const item of followed) {
      for (const album of albumsForArtist(item.slug, item.name)) {
        if (seen.has(album.id)) continue;
        seen.add(album.id);
        list.push(album);
      }
    }
    return list.sort((a, b) => (b.year ?? 0) - (a.year ?? 0) || a.title.localeCompare(b.title)).slice(0, 12);
  }, [followed.map((f) => f.slug).join('|')]);

  const similar = useMemo(() => {
    const followedSlugs = new Set(followed.map((f) => f.slug));
    const genreCount = new Map<string, number>();
    for (const item of followed) {
      const artist = artistBySlug.get(item.slug);
      const matched = artist
        ? artist.genres
        : [...new Set(albumsForArtist(item.slug, item.name).map((album) => album.genre))];
      for (const genre of matched) genreCount.set(genre, (genreCount.get(genre) ?? 0) + 1);
    }
    if (!genreCount.size) return [];
    const scored: Array<{ artist: Artist; score: number; shared: string[] }> = [];
    for (const artist of artists) {
      if (followedSlugs.has(artist.slug)) continue;
      const shared = artist.genres.filter((genre) => genreCount.has(genre));
      if (!shared.length) continue;
      scored.push({ artist, score: shared.length, shared });
    }
    return scored.sort((a, b) => b.score - a.score || a.artist.name.localeCompare(b.artist.name)).slice(0, 6);
  }, [followed.map((f) => f.slug).join('|')]);

  const alertsOn = followed.filter((item) => item.releaseAlert).length;

  return (
    <div className="page page-following">
      <header className="page-head">
        <h1 className="page-title">{xt('followingTitle')}</h1>
        <p className="page-sub">{xt('followingSub')}</p>
        <div className="stats-head-actions">
          <span className="x-rule"><Icon name="info" size={13} />{xt('followingRule')}</span>
        </div>
      </header>

      <section className="section" aria-labelledby="following-list-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="following-list-title">{xt('followingListTitle')}</h2>
            <p className="section-sub">{xt('followingCount', { n: followed.length })}</p>
          </div>
        </div>
        {followed.length === 0 ? (
          <div className="x-card glass glass-2">
            <EmptyState
              icon="user"
              title={xt('followingEmpty')}
              body={xt('followingEmptyBody')}
              action={
                <Link to="/search" className="btn btn-primary">
                  <Icon name="search" size={18} />
                  <span>{xt('followingFindArtists')}</span>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="x-card glass glass-2">
            {followed.map((item) => {
              const albumCount = albumsForArtist(item.slug, item.name).length;
              return (
                <div key={item.slug} className="follow-artist-row" data-follow-row={item.slug}>
                  <span className="follow-orb" aria-hidden="true"><Icon name="user" size={18} /></span>
                  <div className="follow-artist-main">
                    <strong>{item.name}</strong>
                    <span>
                      {xt('followingSince', { date: new Date(item.followedAt).toLocaleDateString(lang, { day: 'numeric', month: 'short', year: 'numeric' }) })}
                      {albumCount > 0 ? ` · ${xt('followingAlbumsCount', { n: albumCount })}` : ''}
                    </span>
                  </div>
                  <div className="follow-controls">
                    <button
                      type="button"
                      role="switch"
                      aria-checked={item.releaseAlert}
                      aria-label={`${xt('followingAlertAria', { name: item.name })}: ${item.releaseAlert ? xt('followingAlertOn') : xt('followingAlertOff')}`}
                      className={`switch ${item.releaseAlert ? 'is-on' : ''}`}
                      onClick={() => setReleaseAlert(item.slug, !item.releaseAlert)}
                      data-release-alert={item.slug}
                    >
                      <span />
                    </button>
                    <span className="badge-meta">{item.releaseAlert ? xt('followingAlertOn') : xt('followingAlertOff')}</span>
                  </div>
                  <Link to={`/artist/${item.slug}`} className="icon-btn follow-open" aria-label={`${xt('followingOpenArtist')}: ${item.name}`}>
                    <Icon name="chevronRight" size={18} />
                  </Link>
                  <button
                    type="button"
                    className="icon-btn follow-remove"
                    aria-label={`${xt('followingUnfollow')}: ${item.name}`}
                    onClick={() => unfollowArtist(item.slug)}
                  >
                    <Icon name="close" size={18} />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="following-alerts-title">
        <h2 className="section-title" id="following-alerts-title">{xt('followingAlertsTitle')}</h2>
        <div className="x-card glass glass-2" data-release-honesty>
          <div className="x-row">
            <div className="x-row-main">
              <strong>{xt('followingAlertsSaved', { n: alertsOn })}</strong>
              <span>{xt('followingAlertsHint')}</span>
            </div>
            <span className="x-rule">{xt('followingNoFeedTag')}</span>
          </div>
          <div className="x-note glass glass-1">
            <Icon name="info" size={16} />
            <span>{xt('followingNoFeedBody')}</span>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="following-concert-title">
        <h2 className="section-title" id="following-concert-title">{xt('followingConcertTitle')}</h2>
        <div className="x-card glass glass-2" data-concert-honesty>
          <div className="x-row">
            <div className="x-row-main">
              <strong>{xt('followingConcertEmpty')}</strong>
              <span>{xt('followingConcertBody')}</span>
            </div>
            <span className="x-rule">{xt('followingNoSourceTag')}</span>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="following-catalog-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="following-catalog-title">{xt('followingCatalogTitle')}</h2>
            <p className="section-sub">{xt('followingCatalogNote')}</p>
          </div>
        </div>
        {followedAlbums.length === 0 ? (
          <div className="x-card glass glass-2"><p>{xt('followingCatalogEmpty')}</p></div>
        ) : (
          <div className="x-card glass glass-2">
            <div className="follow-feed">
              {followedAlbums.map((album) => (
                <Link key={album.id} to={`/album/${album.id}`} className="follow-feed-item">
                  <span className="follow-feed-art">
                    <Art seed={album.id} palette={artPalette(album.id)} size={48} radius={14} />
                  </span>
                  <span>
                    <strong>{album.title}</strong>
                    <span>{album.artist} · {album.genre}{album.year ? ` · ${album.year}` : ''}</span>
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="following-similar-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="following-similar-title">{xt('followingSimilarTitle')}</h2>
            <p className="section-sub">{xt('followingSimilarNote')}</p>
          </div>
        </div>
        {similar.length === 0 ? (
          <div className="x-card glass glass-2"><p>{xt('followingSimilarNone')}</p></div>
        ) : (
          <div className="x-card glass glass-2">
            {similar.map(({ artist, shared }) => {
              const isFollowed = followed.some((item) => item.slug === artist.slug);
              return (
                <div key={artist.slug} className="follow-artist-row">
                  <span className="follow-orb" aria-hidden="true"><Icon name="user" size={18} /></span>
                  <div className="follow-artist-main">
                    <strong>{artist.name}</strong>
                    <span>{shared.join(', ')}</span>
                  </div>
                  {isFollowed ? (
                    <span className="badge-soft">{xt('artistFollowing')}</span>
                  ) : (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => followArtist(artist.slug, artist.name)}>
                      {xt('followingFollow')}
                    </button>
                  )}
                  <Link to={`/artist/${artist.slug}`} className="icon-btn" aria-label={`${xt('followingOpenArtist')}: ${artist.name}`}>
                    <Icon name="chevronRight" size={18} />
                  </Link>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
