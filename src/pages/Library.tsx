import { useMemo, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { Sheet } from '../components/Sheet';
import { PlaylistCover } from '../components/PlaylistCover';
import { SmartEditor } from '../components/SmartEditor';
import { LibraryTools } from '../components/LibraryTools';
import { useT, translate } from '../lib/i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { fmtDuration } from '../lib/format';
import { navigate, useRoute } from '../lib/router';
import { showToast } from '../lib/ui';
import type { Track } from '../lib/types';

type Tab = 'playlists' | 'likes' | 'recent' | 'pinned';
const TABS: Tab[] = ['playlists', 'likes', 'recent', 'pinned'];
type ToolsSection = 'import' | 'folders' | 'bin' | 'duplicates';

export function Library() {
  const { t, lang } = useT();
  const route = useRoute();
  const version = library.useLibraryVersion();
  const ready = library.isLibraryReady();
  const bootError = library.getLibraryError();
  const tabParam = new URLSearchParams(route.search).get('tab') || '';
  const tab: Tab = (TABS as string[]).includes(tabParam) ? (tabParam as Tab) : 'playlists';
  const pinnedIds = store.useStore((s) => s.pinned);
  const trackCache = store.useStore((s) => s.trackCache);

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [createBusy, setCreateBusy] = useState(false);
  const [smartOpen, setSmartOpen] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [toolsSection, setToolsSection] = useState<ToolsSection>('import');
  const [folderFilter, setFolderFilter] = useState<string>('all');

  const setTab = (tb: Tab) => navigate(tb === 'playlists' ? '/library' : `/library?tab=${tb}`);

  const likedLib = useMemo(() => library.listLiked(), [version]);
  const likedTracks = useMemo(() => library.toShellTracks(likedLib), [likedLib, trackCache]);
  const likedIds = useMemo(() => likedTracks.map((tr) => tr.id), [likedTracks]);

  const recentTracks = useMemo(() => library.toShellTracks(library.getRecentlyPlayed(50)), [version, trackCache]);
  const recentIds = useMemo(() => recentTracks.map((tr) => tr.id), [recentTracks]);

  const pinnedTracks = useMemo(
    () => pinnedIds.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x)),
    [pinnedIds, trackCache],
  );

  const folders = library.listFolders();
  const playlists = library.listPlaylists({
    query: { folderId: folderFilter === 'all' ? 'all' : folderFilter === 'root' ? null : folderFilter },
  });
  const settings = library.getLibrarySettings();

  const create = async () => {
    const clean = name.trim();
    if (!clean || createBusy) return;
    setCreateBusy(true);
    try {
      const pl = await library.createPlaylist(clean);
      showToast(translate(lang, 'toastPlaylistCreated', { name: pl.name }));
      setCreating(false);
      setName('');
      navigate(`/playlist/${pl.id}`);
    } catch (error) {
      showToast(library.libraryErrorMessage(error));
    } finally {
      setCreateBusy(false);
    }
  };

  const playAll = (ids: string[], source: string, sourceId = '', shuffle = false) => {
    if (ids.length) player.playContext(ids, 0, source, sourceId, { shuffle });
  };

  const openTools = (section: ToolsSection) => {
    setToolsSection(section);
    setToolsOpen(true);
  };

  const togglePrivate = () => {
    void library.setPrivateSession(!settings.privateSession).catch((error) => showToast(library.libraryErrorMessage(error)));
  };
  const toggleExplicit = () => {
    void library.setExplicitFilter(!settings.explicitFilter).catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const togglePin = (playlistId: string, pinned: boolean) => {
    void library.setPlaylistPinned(playlistId, pinned).catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const counts: Record<Tab, string> = {
    playlists: String(playlists.length),
    likes: String(likedTracks.length),
    recent: String(recentTracks.length),
    pinned: String(pinnedTracks.length),
  };

  return (
    <div className="page page-library" data-testid="library-page">
      <header className="page-head library-head">
        <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('navLibrary')}</span>
        <h1 className="page-title">{t('libraryTitle')}</h1>
        <p className="page-sub">{t('librarySub')}</p>
        <div className="library-stats" aria-hidden="true">
          {TABS.map((tb) => (
            <span key={tb} className="library-stat glass glass-1"><strong>{counts[tb]}</strong><em>{t('tab' + tb.charAt(0).toUpperCase() + tb.slice(1))}</em></span>
          ))}
        </div>
      </header>

      {bootError && (
        <p className="note glass glass-1 form-error" role="alert">
          {t('libraryTitle')}: {bootError}
        </p>
      )}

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
          <div className="action-row lib-actions">
            <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => setCreating(true)}>
              <Icon name="plus" size={18} />
              <span>{t('libraryNewPlaylist')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!ready} onClick={() => setSmartOpen(true)}>
              <Icon name="sparkles" size={18} />
              <span>{library.lt('playlist.newSmart')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!ready} onClick={() => openTools('import')}>
              <Icon name="settings" size={18} />
              <span>{t('libraryTools')}</span>
            </button>
          </div>

          <div className="lib-toggles glass glass-2">
            <div className="switch-row">
              <span className="switch-label">{library.lt('aria.privateSession')}</span>
              <button
                type="button"
                role="switch"
                className={`switch ${settings.privateSession ? 'is-on' : ''}`}
                aria-checked={settings.privateSession}
                aria-label={library.lt('aria.privateSession')}
                disabled={!ready}
                onClick={togglePrivate}
              >
                <span className="switch-thumb" />
              </button>
            </div>
            <div className="switch-row">
              <span className="switch-label">{library.lt('aria.explicitFilter')}</span>
              <button
                type="button"
                role="switch"
                className={`switch ${settings.explicitFilter ? 'is-on' : ''}`}
                aria-checked={settings.explicitFilter}
                aria-label={library.lt('aria.explicitFilter')}
                disabled={!ready}
                onClick={toggleExplicit}
              >
                <span className="switch-thumb" />
              </button>
            </div>
          </div>

          {(folders.length > 0 || folderFilter !== 'all') && (
            <div className="chip-row lib-folders" role="group" aria-label={library.lt('nav.folders')}>
              <button type="button" className={`chip ${folderFilter === 'all' ? 'is-active' : ''}`} aria-pressed={folderFilter === 'all'} onClick={() => setFolderFilter('all')}>
                {library.lt('filter.folderAll')}
              </button>
              <button type="button" className={`chip ${folderFilter === 'root' ? 'is-active' : ''}`} aria-pressed={folderFilter === 'root'} onClick={() => setFolderFilter('root')}>
                {library.lt('filter.folderRoot')}
              </button>
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  className={`chip ${folderFilter === folder.id ? 'is-active' : ''}`}
                  aria-pressed={folderFilter === folder.id}
                  onClick={() => setFolderFilter(folder.id)}
                >
                  {folder.name}
                </button>
              ))}
              <button type="button" className="chip" onClick={() => openTools('folders')}>
                <Icon name="plus" size={14} />
                <span>{library.lt('playlist.newFolder')}</span>
              </button>
            </div>
          )}

          <div className="action-row lib-tool-links">
            <button type="button" className="chip" disabled={!ready} onClick={() => openTools('folders')}>
              {library.lt('nav.folders')}
            </button>
            <button type="button" className="chip" disabled={!ready} onClick={() => openTools('bin')}>
              {library.lt('nav.bin')}
            </button>
            <button type="button" className="chip" disabled={!ready} onClick={() => openTools('duplicates')}>
              {library.lt('nav.duplicates')}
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

          {playlists.length === 0 ? (
            <EmptyState
              icon="library"
              title={folderFilter === 'all' ? t('libraryPlaylistsEmpty') : library.lt('playlist.empty')}
              body={folderFilter === 'all' ? t('libraryPlaylistsEmptyBody') : library.lt('playlist.emptyHint')}
              action={
                folderFilter === 'all' ? (
                  <button type="button" className="btn btn-primary" disabled={!ready} onClick={() => setCreating(true)}>
                    <Icon name="plus" size={18} />
                    <span>{t('libraryNewPlaylist')}</span>
                  </button>
                ) : undefined
              }
            />
          ) : (
            <ul className="playlist-list">
              {playlists.map((pl) => {
                const tracksList = library.getPlaylistTracks(pl.id);
                const total = tracksList.reduce((a, x) => a + (x.durationSec || 0), 0);
                return (
                  <li key={pl.id}>
                    <div className="playlist-row glass glass-2">
                      <Link to={`/playlist/${pl.id}`} className="playlist-row-hit">
                        <PlaylistCover playlist={pl} size={68} radius={18} />
                        <span className="playlist-row-text">
                          <strong>{pl.name}</strong>
                          <span>
                            {t('libraryTrackCount', { n: pl.trackCount })}, {fmtDuration(total, lang)}
                          </span>
                          {pl.kind === 'smart' && <em className="badge-soft">{library.lt('playlist.smartBadge')}</em>}
                          {pl.pinnedAt !== null && <em className="badge-soft">{library.lt('playlist.pinnedBadge')}</em>}
                        </span>
                      </Link>
                      <button
                        type="button"
                        className={`icon-btn playlist-pin ${pl.pinnedAt !== null ? 'is-on' : ''}`}
                        aria-label={library.lt(pl.pinnedAt !== null ? 'aria.unpinPlaylist' : 'aria.pinPlaylist', { name: pl.name })}
                        aria-pressed={pl.pinnedAt !== null}
                        onClick={() => togglePin(pl.id, pl.pinnedAt === null)}
                      >
                        <Icon name="pin" size={18} />
                      </button>
                      <Icon name="chevronRight" size={20} />
                    </div>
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
                <button type="button" className="btn btn-primary" onClick={() => playAll(likedIds, 'likes')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
                <button type="button" className="btn btn-quiet" onClick={() => playAll(likedIds, 'likes', '', true)}>
                  <Icon name="shuffle" size={18} />
                  <span>{t('libraryShuffle')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {likedTracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={likedIds} source="likes" />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {tab === 'recent' && (
        <section className="section" role="tabpanel" aria-label={t('tabRecent')}>
          {recentTracks.length === 0 ? (
            <EmptyState icon="clock" title={t('libraryRecentEmpty')} body={t('libraryRecentEmptyBody')} />
          ) : (
            <>
              <div className="action-row">
                <button type="button" className="btn btn-primary" onClick={() => playAll(recentIds, 'recent')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {recentTracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={recentIds} source="recent" />
                ))}
              </ul>
            </>
          )}
        </section>
      )}

      {tab === 'pinned' && (
        <section className="section" role="tabpanel" aria-label={t('tabPinned')}>
          <div className="action-row" style={{ marginBottom: 12 }}>
            <Link to="/downloads" className="btn btn-quiet btn-sm">
              <Icon name="download" size={16} />
              <span>{t('settingsStorageManager')}</span>
            </Link>
          </div>
          {pinnedTracks.length === 0 ? (
            <EmptyState icon="download" title={t('libraryPinnedEmpty')} body={t('libraryPinnedEmptyBody')} />
          ) : (
            <>
              <div className="action-row">
                <button type="button" className="btn btn-primary" onClick={() => playAll(pinnedIds, 'pinned')}>
                  <Icon name="play" size={18} />
                  <span>{t('libraryPlayAll')}</span>
                </button>
              </div>
              <ul className="list-card glass glass-2">
                {pinnedTracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={pinnedIds} source="pinned" />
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
            void create();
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
            <button type="submit" className="btn btn-primary" disabled={!name.trim() || createBusy}>
              {t('playlistCreate')}
            </button>
          </div>
        </form>
      </Sheet>

      <SmartEditor open={smartOpen} onClose={() => setSmartOpen(false)} onSaved={(pl) => navigate(`/playlist/${pl.id}`)} />
      <LibraryTools open={toolsOpen} onClose={() => setToolsOpen(false)} initialSection={toolsSection} />
    </div>
  );
}
