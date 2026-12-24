import { useEffect, useState } from 'react';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { useT, translate } from '../lib/i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player, usePlayer } from '../lib/player';
import { closeOverlay, useOverlay, showToast, useToast } from '../lib/ui';
import { togglePin } from '../lib/actions';
import { navigate } from '../lib/router';
import { slugify } from '../lib/catalog';
import type { Track } from '../lib/types';

function MenuItem({ icon, label, onClick, meta, on, disabled, filled }: { icon: Parameters<typeof Icon>[0]['name']; label: string; onClick: () => void; meta?: string; on?: boolean; disabled?: boolean; filled?: boolean }) {
  return (
    <button type="button" className={`menu-item ${on ? 'is-on' : ''}`} onClick={onClick} disabled={disabled}>
      <Icon name={icon} size={20} filled={filled} />
      <span className="menu-grow">{label}</span>
      {meta && <span className="menu-meta">{meta}</span>}
      {on && <Icon name="check" size={18} />}
    </button>
  );
}

export function OverlaySheets() {
  const overlay = useOverlay();
  const { lang } = useT();
  const T = (k: string, vars?: Record<string, string | number>) => translate(lang, k, vars);
  const sleep = usePlayer((s) => s.sleep);

  const menuTrack: Track | null = overlay?.kind === 'trackMenu' ? overlay.track : null;
  const addTrack: Track | null = overlay?.kind === 'addToPlaylist' ? overlay.track : null;
  const queuePos = overlay?.kind === 'trackMenu' ? overlay.queuePos : undefined;

  library.useLibraryVersion();
  const pinned = store.useStore((s) => s.pinned);
  const playlists = library.listManualPlaylists();
  const [newName, setNewName] = useState('');
  const [pinBusy, setPinBusy] = useState(false);

  useEffect(() => {
    if (overlay?.kind === 'addToPlaylist') setNewName('');
  }, [overlay]);

  const liked = menuTrack ? library.isLiked(menuTrack.id) : false;
  const isPinned = menuTrack ? pinned.includes(menuTrack.id) : false;

  const createAndAdd = async () => {
    if (!addTrack || !newName.trim()) return;
    try {
      const pl = await library.createPlaylist(newName, [addTrack.id]);
      showToast(T('toastAdded', { name: pl.name }));
      closeOverlay();
    } catch (error) {
      showToast(library.libraryErrorMessage(error));
    }
  };

  const sleepActive = (value: number | 'track' | null): boolean => {
    if (value === null) return !sleep;
    if (!sleep) return false;
    if (value === 'track') return sleep.mode === 'track';
    return sleep.mode === 'time' && Math.abs(sleep.endsAt - Date.now() - value * 60000) < 30000;
  };

  return (
    <>
      <Sheet open={overlay?.kind === 'trackMenu'} onClose={closeOverlay} title={menuTrack ? menuTrack.title : ''}>
        {menuTrack && (
          <>
            <p className="sheet-sub">
              {menuTrack.artist}, {menuTrack.license.code}
            </p>
            <div className="menu-list">
              <MenuItem
                icon="next"
                label={T('menuPlayNext')}
                onClick={() => {
                  player.addToQueue(menuTrack, true);
                  showToast(T('toastPlayNext'));
                  closeOverlay();
                }}
              />
              <MenuItem
                icon="queue"
                label={T('menuAddQueue')}
                onClick={() => {
                  player.addToQueue(menuTrack, false);
                  showToast(T('toastAddedQueue'));
                  closeOverlay();
                }}
              />
              <MenuItem
                icon="heart"
                label={liked ? T('playerUnlike') : T('playerLike')}
                filled={liked}
                on={liked}
                onClick={() => {
                  void library
                    .toggleLike(menuTrack)
                    .then((nowLiked) => showToast(nowLiked ? T('toastLiked') : T('toastUnliked')))
                    .catch(() => showToast(T('toastGenericError')));
                }}
              />
              <MenuItem
                icon="download"
                label={isPinned ? T('menuUnpin') : T('menuPin')}
                on={isPinned}
                disabled={pinBusy}
                onClick={async () => {
                  setPinBusy(true);
                  const nowPinned = await togglePin(menuTrack);
                  setPinBusy(false);
                  if (nowPinned) closeOverlay();
                }}
              />
              <MenuItem
                icon="plus"
                label={T('menuAddPlaylist')}
                onClick={() => {
                  const track = menuTrack;
                  closeOverlay();
                  window.setTimeout(() => {
                    // open the second sheet once the first one starts closing
                    import('../lib/ui').then((m) => m.openOverlay({ kind: 'addToPlaylist', track }));
                  }, 170);
                }}
              />
              <MenuItem
                icon="disc"
                label={T('menuGoAlbum')}
                onClick={() => {
                  closeOverlay();
                  navigate(`/album/${encodeURIComponent(menuTrack.albumId)}`);
                }}
              />
              <MenuItem
                icon="user"
                label={T('menuGoArtist')}
                onClick={() => {
                  closeOverlay();
                  navigate(`/artist/${slugify(menuTrack.artist)}`);
                }}
              />
              {typeof queuePos === 'number' && (
                <MenuItem
                  icon="close"
                  label={T('menuRemoveQueue')}
                  onClick={() => {
                    player.removeFromQueue(queuePos);
                    showToast(T('toastRemoved'));
                    closeOverlay();
                  }}
                />
              )}
              <a className="menu-item" href={menuTrack.license.url} target="_blank" rel="noopener noreferrer" onClick={closeOverlay}>
                <Icon name="external" size={20} />
                <span className="menu-grow">
                  {T('creditViewLicence')}: {menuTrack.license.code}
                </span>
              </a>
            </div>
          </>
        )}
      </Sheet>

      <Sheet open={overlay?.kind === 'addToPlaylist'} onClose={closeOverlay} title={T('sheetAddTitle')}>
        {addTrack && (
          <>
            <p className="sheet-sub">
              {addTrack.title}, {addTrack.artist}
            </p>
            {playlists.length === 0 ? (
              <p className="sheet-text">{T('sheetNoPlaylists')}</p>
            ) : (
              <ul className="menu-list">
                {playlists.map((p) => {
                  const has = p.trackIds.includes(addTrack.id);
                  return (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="menu-item"
                        onClick={() => {
                          void library
                            .addToPlaylist(p.id, addTrack)
                            .then((res) => {
                              showToast(res === 'added' ? T('toastAdded', { name: p.name }) : res === 'exists' ? T('toastExists', { name: p.name }) : T('toastGenericError'));
                              closeOverlay();
                            })
                            .catch(() => showToast(T('toastGenericError')));
                        }}
                      >
                        <Icon name={has ? 'check' : 'plus'} size={20} />
                        <span className="menu-grow">{p.name}</span>
                        <span className="menu-meta">{has ? T('sheetAddedHere') : T('libraryTrackCount', { n: p.trackCount })}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="inline-form"
              onSubmit={(e) => {
                e.preventDefault();
                void createAndAdd();
              }}
            >
              <input className="input" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder={T('sheetNewName')} aria-label={T('sheetNewName')} maxLength={60} autoComplete="off" />
              <button type="submit" className="btn btn-primary" disabled={!newName.trim()}>
                {T('sheetCreateAdd')}
              </button>
            </form>
          </>
        )}
      </Sheet>

      <Sheet open={overlay?.kind === 'sleep'} onClose={closeOverlay} title={T('sheetSleepTitle')}>
        <div className="menu-list">
          {[
            { key: 'off', label: T('playerSleepOff'), value: null as number | 'track' | null, icon: 'close' as const },
            { key: 'track', label: T('playerSleepEnd'), value: 'track' as const, icon: 'music' as const },
            ...[5, 15, 30, 45, 60].map((n) => ({ key: String(n), label: T('playerSleepMinutes', { n }), value: n as number | 'track' | null, icon: 'moon' as const })),
          ].map((opt) => (
            <MenuItem
              key={opt.key}
              icon={opt.icon}
              label={opt.label}
              on={sleepActive(opt.value)}
              onClick={() => {
                player.setSleepTimer(opt.value);
                closeOverlay();
              }}
            />
          ))}
        </div>
      </Sheet>
    </>
  );
}

export function ToastHost() {
  const toast = useToast();
  return (
    <div className="toast-host" role="status" aria-live="polite">
      {toast && (
        <div className="toast glass glass-4" key={toast.id}>
          <Icon name="check" size={17} />
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
