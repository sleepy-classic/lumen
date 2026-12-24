import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { Sheet } from '../components/Sheet';
import { PlaylistCover } from '../components/PlaylistCover';
import { SmartEditor } from '../components/SmartEditor';
import { useT, translate } from '../lib/i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { artPalette } from '../lib/catalog';
import { fmtDuration } from '../lib/format';
import { navigate } from '../lib/router';
import { showToast } from '../lib/ui';
import { COVER_PALETTE_KEYS, type CoverPalette } from '../lib/library';
import type { Track } from '../lib/types';

export function PlaylistPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const version = library.useLibraryVersion();
  const ready = library.isLibraryReady();
  const trackCache = store.useStore((s) => s.trackCache);
  const pl = library.getPlaylist(id);
  const activePl = pl && pl.deletedAt === null ? pl : undefined;

  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const [smartOpen, setSmartOpen] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dragFrom = useRef<number | null>(null);
  const moveQueue = useRef<Promise<void>>(Promise.resolve());

  const rawTracks = useMemo(() => (activePl ? library.getPlaylistTracks(activePl.id) : []), [activePl?.id, activePl?.updatedAt, activePl?.smartRules, version]);
  const rows = useMemo(() => rawTracks.map((libTrack) => ({ libTrack, shell: library.toShellTrack(libTrack) })), [rawTracks, trackCache]);
  const shellTracks = useMemo(() => rows.map((row) => row.shell).filter((x): x is Track => Boolean(x)), [rows]);
  const ids = useMemo(() => shellTracks.map((tr) => tr.id), [shellTracks]);

  useEffect(() => {
    setEditing(false);
    setRenaming(false);
    setConfirmDelete(false);
    setCoverOpen(false);
    setSmartOpen(false);
  }, [id]);

  if (!activePl) {
    if (!ready && !library.getLibraryError()) {
      return (
        <div className="page page-playlist">
          <div className="note glass glass-1" role="status">
            {t('navLibrary')}…
          </div>
        </div>
      );
    }
    return (
      <div className="page">
        <EmptyState
          icon="library"
          title={t('playlistNotFound')}
          body={t('playlistEmptyBody')}
          action={
            <Link to="/library" className="btn btn-primary">
              {t('navLibrary')}
            </Link>
          }
        />
      </div>
    );
  }

  const total = rawTracks.reduce((a, x) => a + (x.durationSec || 0), 0);
  const folders = library.listFolders();

  const move = (from: number, to: number) => {
    if (from === to || to < 0 || to >= rawTracks.length) return;
    moveQueue.current = moveQueue.current
      .then(() => library.reorderPlaylist(activePl.id, from, to))
      .catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const onHandleMove = (e: React.PointerEvent) => {
    if (dragFrom.current == null) return;
    const rowEls = listRef.current ? [...listRef.current.querySelectorAll<HTMLElement>('.edit-row')] : [];
    if (!rowEls.length) return;
    const y = e.clientY;
    let target = dragFrom.current;
    for (let i = 0; i < rowEls.length; i++) {
      const r = rowEls[i].getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) {
        target = i;
        break;
      }
      if (i === 0 && y < r.top) target = 0;
      if (i === rowEls.length - 1 && y > r.bottom) target = rowEls.length - 1;
    }
    if (target !== dragFrom.current) {
      const from = dragFrom.current;
      dragFrom.current = target;
      setDragIndex(target);
      move(from, target);
    }
  };

  const startRename = () => {
    setNameDraft(activePl.name);
    setRenaming(true);
  };

  const saveRename = async () => {
    const clean = nameDraft.trim();
    if (!clean) return;
    try {
      await library.renamePlaylist(activePl.id, clean);
      setRenaming(false);
      showToast(translate(lang, 'toastPlaylistCreated', { name: clean }));
    } catch (error) {
      showToast(library.libraryErrorMessage(error));
    }
  };

  const confirmSoftDelete = async () => {
    try {
      await library.deletePlaylist(activePl.id);
      showToast(library.lt('bin.movedToBin', { name: activePl.name }));
      setConfirmDelete(false);
      navigate('/library');
    } catch (error) {
      showToast(library.libraryErrorMessage(error));
    }
  };

  const changeFolder = (folderId: string) => {
    void library.movePlaylistToFolder(activePl.id, folderId === '' ? null : folderId).catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const choosePalette = (palette: CoverPalette) => {
    void library.setGeneratedCover(activePl.id, palette).catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const uploadCover = () => {
    void library
      .uploadPlaylistCover(activePl.id)
      .then((ok) => {
        if (ok) showToast(library.lt('playlist.coverSaved'));
      })
      .catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  const removeCover = () => {
    void library.setPlaylistCoverNone(activePl.id).catch((error) => showToast(library.libraryErrorMessage(error)));
  };

  return (
    <div className="page page-playlist">
      <Link to="/library" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navLibrary')}
      </Link>

      <header className="collection-head glass glass-3">
        <div className="collection-art">
          <PlaylistCover playlist={activePl} size={148} radius={26} />
        </div>
        <div className="collection-info">
          <p className="collection-kicker">{activePl.kind === 'smart' ? library.lt('playlist.smartBadge') : t('sourcePlaylist')}</p>
          <h1 className="collection-title">{activePl.name}</h1>
          {activePl.description && <p className="collection-desc">{activePl.description}</p>}
          <p className="collection-meta">
            {t('libraryTrackCount', { n: rawTracks.length })}, {fmtDuration(total, lang)}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'playlist', activePl.id)}>
              <Icon name="play" size={18} />
              <span>{t('playlistPlay')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'playlist', activePl.id, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('playlistShuffle')}</span>
            </button>
            {activePl.kind === 'manual' && rawTracks.length > 1 && (
              <button type="button" className={`btn btn-quiet ${editing ? 'is-on' : ''}`} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
                <Icon name="grip" size={18} />
                <span>{editing ? t('playlistFinish') : t('playlistEditOrder')}</span>
              </button>
            )}
            {activePl.kind === 'smart' && (
              <button type="button" className="btn btn-quiet" onClick={() => setSmartOpen(true)}>
                <Icon name="edit" size={18} />
                <span>{library.lt('action.edit')}</span>
              </button>
            )}
            <button type="button" className="icon-btn glass-btn" onClick={() => setCoverOpen(true)} aria-label={`${library.lt('playlist.cover')} ${activePl.name}`}>
              <Icon name="palette" size={19} />
            </button>
            <button type="button" className="icon-btn glass-btn" onClick={startRename} aria-label={`${t('rename')} ${activePl.name}`}>
              <Icon name="edit" size={19} />
            </button>
            <button type="button" className="icon-btn glass-btn danger" onClick={() => setConfirmDelete(true)} aria-label={`${t('delete')} ${activePl.name}`}>
              <Icon name="trash" size={19} />
            </button>
          </div>
          <div className="playlist-folder-row">
            <label className="playlist-folder-label" htmlFor="playlist-folder-select">
              {library.lt('playlist.folder')}
            </label>
            <select
              id="playlist-folder-select"
              className="input playlist-folder-select"
              value={activePl.folderId ?? ''}
              onChange={(e) => changeFolder(e.target.value)}
            >
              <option value="">{library.lt('playlist.noFolder')}</option>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>
                  {folder.name}
                </option>
              ))}
            </select>
          </div>
        </div>
      </header>

      {rawTracks.length === 0 ? (
        <EmptyState
          icon="note"
          title={activePl.kind === 'smart' ? library.lt('playlist.smartEmpty') : t('playlistEmpty')}
          body={activePl.kind === 'smart' ? library.lt('action.edit') : t('playlistEmptyBody')}
          action={
            activePl.kind === 'smart' ? (
              <button type="button" className="btn btn-primary" onClick={() => setSmartOpen(true)}>
                <Icon name="edit" size={18} />
                <span>{library.lt('action.edit')}</span>
              </button>
            ) : (
              <Link to="/search" className="btn btn-primary">
                <Icon name="search" size={18} />
                <span>{t('navSearch')}</span>
              </Link>
            )
          }
        />
      ) : editing ? (
        <section className="section">
          <p className="note glass glass-1">{t('playlistReorderHint')}</p>
          <ul className="edit-list glass glass-2" ref={listRef}>
            {rows.map((row, i) => {
              const tr = row.shell;
              const libTrack = row.libTrack;
              const title = tr?.title || libTrack.title;
              const artSeed = tr ? tr.albumId : libTrack.id;
              return (
                <li key={libTrack.id} className={`edit-row ${dragIndex === i ? 'is-dragging' : ''}`} data-track-id={tr?.id || libTrack.id}>
                  <button
                    type="button"
                    className="icon-btn edit-handle"
                    aria-label={`${t('playlistReorderHint')}: ${title}`}
                    onPointerDown={(e) => {
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        /* ignore */
                      }
                      dragFrom.current = i;
                      setDragIndex(i);
                    }}
                    onPointerMove={onHandleMove}
                    onPointerUp={() => {
                      dragFrom.current = null;
                      setDragIndex(null);
                    }}
                    onPointerCancel={() => {
                      dragFrom.current = null;
                      setDragIndex(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowUp' && i > 0) {
                        e.preventDefault();
                        move(i, i - 1);
                      } else if (e.key === 'ArrowDown' && i < rows.length - 1) {
                        e.preventDefault();
                        move(i, i + 1);
                      }
                    }}
                  >
                    <Icon name="grip" size={20} />
                  </button>
                  <span className="edit-index">{i + 1}</span>
                  <Art seed={artSeed} palette={artPalette(artSeed)} size={42} radius={12} />
                  <span className="edit-text">
                    <strong>{title}</strong>
                    <span>{tr?.artist || libTrack.artist}</span>
                  </span>
                  <button type="button" className="icon-btn edit-nudge" disabled={i === 0} onClick={() => move(i, i - 1)} aria-label={t('playlistMoveUp', { title })}>
                    <Icon name="arrowUp" size={18} />
                  </button>
                  <button type="button" className="icon-btn edit-nudge" disabled={i === rows.length - 1} onClick={() => move(i, i + 1)} aria-label={t('playlistMoveDown', { title })}>
                    <Icon name="arrowDown" size={18} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger"
                    onClick={() => {
                      void library
                        .removeFromPlaylist(activePl.id, libTrack.id)
                        .then(() => showToast(translate(lang, 'toastRemoved')))
                        .catch((error) => showToast(library.libraryErrorMessage(error)));
                    }}
                    aria-label={t('playlistRemoveTrack', { title })}
                  >
                    <Icon name="trash" size={18} />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <section className="section">
          <ul className="list-card glass glass-2">
            {rows.map((row) =>
              row.shell ? (
                <TrackRow key={row.shell.id} track={row.shell} ids={ids} source="playlist" sourceId={activePl.id} />
              ) : (
                <li key={row.libTrack.id} className="track track-unavailable">
                  <Art seed={row.libTrack.id} palette={artPalette(row.libTrack.id)} size={46} radius={12} />
                  <span className="track-text">
                    <strong>{row.libTrack.title}</strong>
                    <span>{row.libTrack.artist}</span>
                  </span>
                  <span className="track-meta">{library.lt('import.placeholderNote')}</span>
                </li>
              ),
            )}
          </ul>
        </section>
      )}

      <Sheet open={renaming} onClose={() => setRenaming(false)} title={t('rename')}>
        <form
          className="form-col"
          onSubmit={(e) => {
            e.preventDefault();
            void saveRename();
          }}
        >
          <label className="field">
            <span className="field-label">{t('playlistNamePlaceholder')}</span>
            <input className="input" data-autofocus value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={60} autoComplete="off" />
          </label>
          <div className="sheet-actions">
            <button type="button" className="btn btn-quiet" onClick={() => setRenaming(false)}>
              {t('cancel')}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!nameDraft.trim()}>
              {t('save')}
            </button>
          </div>
        </form>
      </Sheet>

      <Sheet open={confirmDelete} onClose={() => setConfirmDelete(false)} title={t('playlistDeleteConfirm')}>
        <p className="sheet-text">{t('playlistDeleteBody', { name: activePl.name })}</p>
        <p className="sheet-text set-hint">{library.lt('bin.hint')}</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" onClick={() => setConfirmDelete(false)}>
            {t('cancel')}
          </button>
          <button type="button" className="btn btn-danger" data-autofocus onClick={() => void confirmSoftDelete()}>
            {t('playlistDeleteYes')}
          </button>
        </div>
      </Sheet>

      <Sheet open={coverOpen} onClose={() => setCoverOpen(false)} title={library.lt('playlist.cover')}>
        <div className="form-col cover-editor">
          <div className="cover-preview">
            <PlaylistCover playlist={activePl} size={128} radius={24} />
          </div>
          <div className="action-row">
            <button type="button" className="btn btn-primary" onClick={uploadCover}>
              <Icon name="plus" size={18} />
              <span>{library.lt('playlist.coverUpload')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={removeCover}>
              {library.lt('playlist.coverRemove')}
            </button>
          </div>
          <p className="field-label">{library.lt('playlist.coverGenerate')}</p>
          <div className="palette-grid" role="group" aria-label={library.lt('playlist.coverGenerate')}>
            {COVER_PALETTE_KEYS.map((palette) => (
              <button
                key={palette}
                type="button"
                className={`palette-swatch palette-${palette} ${activePl.cover.kind === 'generated' && activePl.cover.palette === palette ? 'is-active' : ''}`}
                aria-label={`${library.lt('playlist.coverGenerate')}: ${palette}`}
                aria-pressed={activePl.cover.kind === 'generated' && activePl.cover.palette === palette}
                onClick={() => choosePalette(palette)}
              >
                <span>{palette}</span>
              </button>
            ))}
          </div>
          <p className="set-hint">{library.lt('playlist.coverGeneratedNote')}</p>
        </div>
      </Sheet>

      <SmartEditor
        open={smartOpen}
        onClose={() => setSmartOpen(false)}
        playlist={activePl.kind === 'smart' ? activePl : null}
        onSaved={() => showToast(library.lt('action.save'))}
      />
    </div>
  );
}
