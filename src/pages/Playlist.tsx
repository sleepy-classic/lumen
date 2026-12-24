import { useMemo, useRef, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { Sheet } from '../components/Sheet';
import { useT, translate } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { artPalette } from '../lib/catalog';
import { fmtDuration } from '../lib/format';
import { navigate } from '../lib/router';
import { showToast } from '../lib/ui';
import type { Track } from '../lib/types';
import { playlistMosaic } from './Library';

export function PlaylistPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const appState = store.useStore((s) => s);
  const pl = appState.playlists.find((p) => p.id === id);
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [nameDraft, setNameDraft] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dragFrom = useRef<number | null>(null);

  const tracksList = useMemo<Track[]>(() => (pl ? pl.trackIds.map((tid) => store.resolveTrack(tid)).filter((x): x is Track => Boolean(x)) : []), [pl, appState.trackCache]);

  if (!pl) {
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

  const ids = pl.trackIds.filter((tid) => tracksList.some((tr) => tr.id === tid));
  const total = tracksList.reduce((a, x) => a + x.duration, 0);

  const onHandleMove = (e: React.PointerEvent) => {
    if (dragFrom.current == null) return;
    const rows = listRef.current ? [...listRef.current.querySelectorAll<HTMLElement>('.edit-row')] : [];
    if (!rows.length) return;
    const y = e.clientY;
    let target = dragFrom.current;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i].getBoundingClientRect();
      if (y >= r.top && y <= r.bottom) {
        target = i;
        break;
      }
      if (i === 0 && y < r.top) target = 0;
      if (i === rows.length - 1 && y > r.bottom) target = rows.length - 1;
    }
    if (target !== dragFrom.current) {
      store.reorderPlaylist(pl.id, dragFrom.current, target);
      dragFrom.current = target;
      setDragIndex(target);
    }
  };

  const startRename = () => {
    setNameDraft(pl.name);
    setRenaming(true);
  };

  return (
    <div className="page page-playlist">
      <Link to="/library" className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('navLibrary')}
      </Link>

      <header className="collection-head glass glass-3">
        <div className="collection-art">{playlistMosaic(pl, tracksList.map((x) => x.albumId), 148)}</div>
        <div className="collection-info">
          <p className="collection-kicker">{t('sourcePlaylist')}</p>
          <h1 className="collection-title">{pl.name}</h1>
          <p className="collection-meta">
            {t('libraryTrackCount', { n: tracksList.length })}, {fmtDuration(total, lang)}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'playlist', pl.id)}>
              <Icon name="play" size={18} />
              <span>{t('playlistPlay')}</span>
            </button>
            <button type="button" className="btn btn-quiet" disabled={!ids.length} onClick={() => player.playContext(ids, 0, 'playlist', pl.id, { shuffle: true })}>
              <Icon name="shuffle" size={18} />
              <span>{t('playlistShuffle')}</span>
            </button>
            {tracksList.length > 1 && (
              <button type="button" className={`btn btn-quiet ${editing ? 'is-on' : ''}`} onClick={() => setEditing((v) => !v)} aria-pressed={editing}>
                <Icon name="grip" size={18} />
                <span>{editing ? t('playlistFinish') : t('playlistEditOrder')}</span>
              </button>
            )}
            <button type="button" className="icon-btn glass-btn" onClick={startRename} aria-label={`${t('rename')} ${pl.name}`}>
              <Icon name="edit" size={19} />
            </button>
            <button type="button" className="icon-btn glass-btn danger" onClick={() => setConfirmDelete(true)} aria-label={`${t('delete')} ${pl.name}`}>
              <Icon name="trash" size={19} />
            </button>
          </div>
        </div>
      </header>

      {tracksList.length === 0 ? (
        <EmptyState
          icon="note"
          title={t('playlistEmpty')}
          body={t('playlistEmptyBody')}
          action={
            <Link to="/search" className="btn btn-primary">
              <Icon name="search" size={18} />
              <span>{t('navSearch')}</span>
            </Link>
          }
        />
      ) : editing ? (
        <section className="section">
          <p className="note glass glass-1">{t('playlistReorderHint')}</p>
          <ul className="edit-list glass glass-2" ref={listRef}>
            {tracksList.map((tr, i) => (
              <li key={tr.id} className={`edit-row ${dragIndex === i ? 'is-dragging' : ''}`} data-track-id={tr.id}>
                <button
                  type="button"
                  className="icon-btn edit-handle"
                  aria-label={`${t('playlistReorderHint')}: ${tr.title}`}
                  onPointerDown={(e) => {
                    e.currentTarget.setPointerCapture(e.pointerId);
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
                      store.reorderPlaylist(pl.id, i, i - 1);
                    } else if (e.key === 'ArrowDown' && i < tracksList.length - 1) {
                      e.preventDefault();
                      store.reorderPlaylist(pl.id, i, i + 1);
                    }
                  }}
                >
                  <Icon name="grip" size={20} />
                </button>
                <span className="edit-index">{i + 1}</span>
                <Art seed={tr.albumId} palette={artPalette(tr.albumId)} size={42} radius={12} />
                <span className="edit-text">
                  <strong>{tr.title}</strong>
                  <span>{tr.artist}</span>
                </span>
                <button type="button" className="icon-btn edit-nudge" disabled={i === 0} onClick={() => store.reorderPlaylist(pl.id, i, i - 1)} aria-label={t('playlistMoveUp', { title: tr.title })}>
                  <Icon name="arrowUp" size={18} />
                </button>
                <button type="button" className="icon-btn edit-nudge" disabled={i === tracksList.length - 1} onClick={() => store.reorderPlaylist(pl.id, i, i + 1)} aria-label={t('playlistMoveDown', { title: tr.title })}>
                  <Icon name="arrowDown" size={18} />
                </button>
                <button
                  type="button"
                  className="icon-btn danger"
                  onClick={() => {
                    store.removeFromPlaylist(pl.id, tr.id);
                    showToast(translate(lang, 'toastRemoved'));
                  }}
                  aria-label={t('playlistRemoveTrack', { title: tr.title })}
                >
                  <Icon name="trash" size={18} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="section">
          <ul className="list-card glass glass-2">
            {tracksList.map((tr) => (
              <TrackRow key={tr.id} track={tr} ids={ids} source="playlist" sourceId={pl.id} />
            ))}
          </ul>
        </section>
      )}

      <Sheet open={renaming} onClose={() => setRenaming(false)} title={t('rename')}>
        <form
          className="form-col"
          onSubmit={(e) => {
            e.preventDefault();
            if (!nameDraft.trim()) return;
            store.renamePlaylist(pl.id, nameDraft);
            setRenaming(false);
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
        <p className="sheet-text">{t('playlistDeleteBody', { name: pl.name })}</p>
        <div className="sheet-actions">
          <button type="button" className="btn btn-quiet" onClick={() => setConfirmDelete(false)}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="btn btn-danger"
            data-autofocus
            onClick={() => {
              store.deletePlaylist(pl.id);
              showToast(translate(lang, 'toastPlaylistDeleted'));
              setConfirmDelete(false);
              navigate('/library');
            }}
          >
            {t('playlistDeleteYes')}
          </button>
        </div>
      </Sheet>
    </div>
  );
}
