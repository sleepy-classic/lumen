import { useMemo, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { Sheet } from '../components/Sheet';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { artPalette } from '../lib/catalog';
import { fmtDuration } from '../lib/format';
import { navigate, useRoute } from '../lib/router';
import { showToast } from '../lib/ui';
import { translate } from '../lib/i18n';
import type { Playlist, Track } from '../lib/types';

type Tab = 'playlists' | 'likes' | 'recent' | 'pinned';
const TABS: Tab[] = ['playlists', 'likes', 'recent', 'pinned'];

export function playlistMosaic(pl: Playlist, ids: string[], size = 72) {
  const firsts = ids.slice(0, 4);
  if (firsts.length <= 1) {
    return <Art seed={pl.id} palette={artPalette(pl.id)} size={size} radius={18} variant="rings" />;
  }
  return (
    <span className="mosaic" style={{ width: size, height: size, borderRadius: Math.round(size * 0.24) }} aria-hidden="true">
      {firsts.slice(0, 4).map((id) => (
        <Art key={id} seed={id} palette={artPalette(id)} variant="rings" />
      ))}
    </span>
  );
}

export function Library() {
  const { t, lang } = useT();
  const route = useRoute();
  const tabParam = new URLSearchParams(route.search).get('tab') || '';
  const tab: Tab = (TABS as string[]).includes(tabParam) ? (tabParam as Tab) : 'playlists';
  const appState = store.useStore((s) => s);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const setTab = (tb: Tab) => navigate(tb === 'playlists' ? '/library' : `/library?tab=${tb}`);

  const likedTracks = useMemo(() => appState.likes.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x)), [appState.likes, appState.trackCache]);
  const recent = useMemo(() => store.recentlyPlayed(50), [appState.history, appState.trackCache]);
  const pinnedTracks = useMemo(() => appState.pinned.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x)), [appState.pinned, appState.trackCache]);

  const create = () => {
    const clean = name.trim();
    if (!clean) return;
    const pl = store.createPlaylist(clean);
    showToast(translate(lang, 'toastPlaylistCreated', { name: pl.name }));
    setCreating(false);
    setName('');
    navigate(`/playlist/${pl.id}`);
  };

  const playAll = (ids: string[], source: string, sourceId = '', shuffle = false) => {
    if (ids.length) player.playContext(ids, 0, source, sourceId, { shuffle });
  };

  const counts: Record<Tab, string> = {
    playlists: String(appState.playlists.length),
    likes: String(likedTracks.length),
    recent: String(recent.length),
    pinned: String(pinnedTracks.length),
  };

  return (
    <div className="page page-library">
      <header className="page-head">
        <h1 className="page-title">{t('libraryTitle')}</h1>
        <p className="page-sub">{t('librarySub')}</p>
      </header>

      <div className="tabs glass glass-2" role="tablist" aria-label={t('libraryTitle')}>
        {TABS.map((tb) => (
          <button key={tb} type="button" role="tab" aria-selected={tab === tb} className={`tab ${tab === tb ? 'is-active' : ''}`} onClick={() => setTab(tb)}>
            <span>{t('tab' + tb.charAt(0).toUpperCase() + tb.slice(1))}</span>
            <span className="tab-count">{counts[tb]}</span>
          </button>
        ))}
      </div>

      {tab === 'playlists' && (
        <section className="section" role="tabpanel" aria-label={t('tabPlaylists')}>
          <div className="action-row">
            <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} />
              <span>{t('libraryNewPlaylist')}</span>
            </button>
          </div>

          <Link to="/recap" className="recap-card glass glass-2">
            <span className="recap-card-glyph" aria-hidden="true">
              <Icon name="recap" size={24} />
            </span>
            <span className="recap-card-text">
              <strong>{t('libraryRecapTitle')}</strong>
              <span>{t('libraryRecapSub')}</span>
            </span>
            <Icon name="chevronRight" size={20} />
          </Link>

          {appState.playlists.length === 0 ? (
            <EmptyState
              icon="library"
              title={t('libraryPlaylistsEmpty')}
              body={t('libraryPlaylistsEmptyBody')}
              action={
                <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
                  <Icon name="plus" size={18} />
                  <span>{t('libraryNewPlaylist')}</span>
                </button>
              }
            />
          ) : (
            <ul className="playlist-list">
              {appState.playlists.map((pl) => {
                const tracksList = pl.trackIds.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x));
                const total = tracksList.reduce((a, x) => a + x.duration, 0);
                return (
                  <li key={pl.id}>
                    <Link to={`/playlist/${pl.id}`} className="playlist-row glass glass-2">
                      {playlistMosaic(pl, tracksList.map((x) => x.albumId), 68)}
                      <span className="playlist-row-text">
                        <strong>{pl.name}</strong>
                        <span>
                          {t('libraryTrackCount', { n: tracksList.length })}, {fmtDuration(total, lang)}
                        </span>
                      </span>
                      <Icon name="chevronRight" size={20} />
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {tab === 'likes' && (
        <section className="section" role="tabpanel" aria-label={t('tabLikes')}>
          {likedTracks.length === 0 ? (
            <EmptyState
              icon="heart"
              title={t('libraryLikesEmpty')}
              body={t('libraryLikesEmptyBody')}
              action={
                <Link to="/search" className="btn btn-primary">
                  <Icon name="search" size={18} />
                  <span>{t('navSearch')}</span>
                </Link>
              }
            />
          ) : (
            <>
              <div className="action-row">
                <button type="button" className="btn btn-primary" onClick={() => playAll(appState.likes, 'likes')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => playAll(appState.likes, 'likes', '', true)}>
                  <Icon name="shuffle" size={18} />
                  <span>{t('libraryShuffle')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {likedTracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={appState.likes} source="likes" />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {tab === 'recent' && (
        <section className="section" role="tabpanel" aria-label={t('tabRecent')}>
          {recent.length === 0 ? (
            <EmptyState icon="clock" title={t('libraryRecentEmpty')} body={t('libraryRecentEmptyBody')} />
          ) : (
            <>
              <div className="action-row">
                <button type="button" className="btn btn-primary" onClick={() => playAll(recent.map((x) => x.id), 'recent')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {recent.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={recent.map((x) => x.id)} source="recent" />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {tab === 'pinned' && (
        <section className="section" role="tabpanel" aria-label={t('tabPinned')}>
          {pinnedTracks.length === 0 ? (
            <EmptyState icon="download" title={t('libraryPinnedEmpty')} body={t('libraryPinnedEmptyBody')} />
          ) : (
            <>
              <div className="action-row">
                <button type="button" className="btn btn-primary" onClick={() => playAll(appState.pinned, 'pinned')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {pinnedTracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={appState.pinned} source="pinned" />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      <Sheet open={creating} onClose={() => setCreating(false)} title={t('playlistNew')}>
        <form
          className="form-col"
          onSubmit={(e) => {
            e.preventDefault();
            create();
          }}
        >
          <label className="field">
            <span className="field-label">{t('playlistNew')}</span>
            <input className="input" data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder={t('playlistNamePlaceholder')} maxLength={60} autoComplete="off" />
          </label>
          <div className="sheet-actions">
            <button type="button" className="btn btn-quiet" onClick={() => setCreating(false)}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}>
              {t('playlistCreate')}
            </button>
          </div>
        </form>
      </Sheet>
    </div>
  );
}
