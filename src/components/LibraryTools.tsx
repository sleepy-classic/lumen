import { useEffect, useState } from 'react';
import { Sheet } from './Sheet';
import { Icon } from './Icon';
import { useT } from '../lib/i18n';
import {
  MAX_AUDIO_FILE_BYTES,
  createFolder,
  deleteFolder,
  deletePlaylistPermanently,
  emptyBin,
  exportLibraryToFile,
  importAudioFromPicker,
  importPlaylistFromPicker,
  libraryErrorMessage,
  listBin,
  listDuplicates,
  listFolders,
  lt,
  lp,
  renameFolder,
  removeDuplicate,
  restorePlaylist,
  useLibraryVersion,
  type AudioImportResult,
  type AudioRejectReason,
  type BinEntry,
  type DuplicateGroup,
  type FolderView,
  type PlaylistImportResult,
} from '../lib/library';
import { isLibraryError } from '../features/library';
import { showToast } from '../lib/ui';

type ToolSection = 'import' | 'folders' | 'bin' | 'duplicates';

const REJECT_KEY: Record<AudioRejectReason, string> = {
  'too-large': 'import.reject.tooLarge',
  'unsupported-type': 'import.reject.unsupportedType',
  'library-limit': 'import.reject.libraryLimit',
  'empty-file': 'import.reject.emptyFile',
  'read-failed': 'import.reject.readFailed',
};

export function LibraryTools({
  open,
  onClose,
  initialSection = 'import',
}: {
  open: boolean;
  onClose: () => void;
  initialSection?: ToolSection;
}) {
  const { t } = useT();
  const version = useLibraryVersion();
  const [section, setSection] = useState<ToolSection>(initialSection);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string[]>([]);
  const [error, setError] = useState('');

  const [folders, setFolders] = useState<FolderView[]>([]);
  const [folderName, setFolderName] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const [bin, setBin] = useState<BinEntry[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmEmpty, setConfirmEmpty] = useState(false);

  const [groups, setGroups] = useState<DuplicateGroup[]>([]);

  useEffect(() => {
    if (!open) return;
    setSection(initialSection);
    setStatus([]);
    setError('');
    setConfirmDeleteId(null);
    setConfirmEmpty(false);
  }, [open, initialSection]);

  useEffect(() => {
    if (!open) return;
    setFolders(listFolders());
  }, [open, version]);

  useEffect(() => {
    if (!open || section !== 'bin') return;
    let alive = true;
    listBin()
      .then((entries) => {
        if (alive) setBin(entries);
      })
      .catch(() => {
        if (alive) setBin([]);
      });
    return () => {
      alive = false;
    };
  }, [open, section, version]);

  useEffect(() => {
    if (!open || section !== 'duplicates') return;
    let alive = true;
    setGroups([]);
    listDuplicates()
      .then((found) => {
        if (alive) setGroups(found);
      })
      .catch(() => {
        if (alive) setGroups([]);
      });
    return () => {
      alive = false;
    };
  }, [open, section, version]);

  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (err) {
      setError(libraryErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const describeAudioImport = (result: AudioImportResult) => {
    const lines: string[] = [lt('import.resultTitle'), lp('count.tracks', result.imported.length, { count: result.imported.length })];
    if (result.rejected.length > 0) {
      lines.push(lt('import.resultRejected', { count: result.rejected.length }));
      for (const item of result.rejected.slice(0, 3)) {
        lines.push(`${item.fileName}: ${lt(REJECT_KEY[item.reason], { limit: 150 })}`);
      }
    }
    return lines;
  };

  const describePlaylistImport = (result: PlaylistImportResult) => [
    lt('import.resultTitle'),
    lt('import.resultPlaylists', { count: result.playlists.length }),
    lt('import.resultMatched', { count: result.matchedCount }),
    lt('import.resultCreated', { count: result.tracksCreated.length }),
  ];

  const importAudio = () =>
    run(async () => {
      const result = await importAudioFromPicker();
      if (!result) return;
      setStatus(describeAudioImport(result));
    });

  const importPlaylist = () =>
    run(async () => {
      try {
        const result = await importPlaylistFromPicker();
        if (!result) return;
        setStatus(describePlaylistImport(result));
      } catch (err) {
        if (isLibraryError(err) && err.code === 'UNSUPPORTED_FILE') {
          setError(lt('import.fileUnsupported'));
          return;
        }
        if (isLibraryError(err) && err.code === 'INVALID_FILE') {
          setError(lt('import.fileInvalid'));
          return;
        }
        throw err;
      }
    });

  const exportLibrary = () =>
    run(async () => {
      await exportLibraryToFile();
      setStatus([lt('export.done')]);
      showToast(lt('export.done'));
    });

  const addFolder = () =>
    run(async () => {
      if (!folderName.trim()) return;
      await createFolder(folderName.trim());
      setFolderName('');
    });

  const saveFolderRename = (folderId: string) =>
    run(async () => {
      if (!renameDraft.trim()) return;
      await renameFolder(folderId, renameDraft.trim());
      setRenamingId(null);
      setRenameDraft('');
    });

  const removeFolder = (folderId: string) => run(() => deleteFolder(folderId));

  const restoreEntry = (entry: BinEntry) =>
    run(async () => {
      await restorePlaylist(entry.id);
      setConfirmDeleteId(null);
      setStatus([lt('bin.restored', { name: entry.name })]);
    });

  const removeEntryForever = (entry: BinEntry) =>
    run(async () => {
      await deletePlaylistPermanently(entry.id);
      setConfirmDeleteId(null);
      setStatus([lt('bin.movedToBin', { name: entry.name })]);
    });

  const clearBin = () =>
    run(async () => {
      await emptyBin();
      setConfirmEmpty(false);
    });

  const removeDuplicateEntry = (duplicateId: string, keepId: string) =>
    run(async () => {
      await removeDuplicate(duplicateId, keepId);
      setStatus([lt('duplicates.removed')]);
    });

  const SECTIONS: Array<{ id: ToolSection; label: string }> = [
    { id: 'import', label: lt('import.title') },
    { id: 'folders', label: lt('nav.folders') },
    { id: 'bin', label: lt('bin.title') },
    { id: 'duplicates', label: lt('duplicates.title') },
  ];

  return (
    <Sheet open={open} onClose={onClose} title={t('libraryTools')}>
      <div className="tools-sheet">
        <div className="seg tool-sections" role="group" aria-label={t('libraryTools')}>
          {SECTIONS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`seg-item ${section === item.id ? 'is-active' : ''}`}
              aria-pressed={section === item.id}
              onClick={() => {
                setSection(item.id);
                setStatus([]);
                setError('');
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {status.length > 0 && (
          <div className="tool-status glass glass-1" role="status">
            {status.map((line, i) => (
              <p key={i}>{line}</p>
            ))}
          </div>
        )}

        {section === 'import' && (
          <div className="tool-panel">
            <section className="tool-block">
              <h3 className="set-h">{lt('section.importAudio')}</h3>
              <p className="set-hint">{lt('import.audioHint', { limit: Math.round(MAX_AUDIO_FILE_BYTES / (1024 * 1024)) })}</p>
              <p className="set-hint">{lt('import.audioTypeHint')}</p>
              <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void importAudio()}>
                <Icon name="plus" size={18} />
                <span>{lt('import.chooseAudio')}</span>
              </button>
            </section>

            <section className="tool-block">
              <h3 className="set-h">{lt('section.importPlaylist')}</h3>
              <p className="set-hint">{lt('import.playlistHint')}</p>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void importPlaylist()}>
                <Icon name="note" size={18} />
                <span>{lt('import.choosePlaylist')}</span>
              </button>
            </section>

            <section className="tool-block">
              <h3 className="set-h">{lt('export.title')}</h3>
              <p className="set-hint">{lt('export.hint')}</p>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void exportLibrary()}>
                <Icon name="download" size={18} />
                <span>{lt('export.button')}</span>
              </button>
            </section>
          </div>
        )}

        {section === 'folders' && (
          <div className="tool-panel">
            <form
              className="folder-new"
              onSubmit={(e) => {
                e.preventDefault();
                void addFolder();
              }}
            >
              <input
                className="input"
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder={lt('playlist.folderNamePlaceholder')}
                aria-label={lt('playlist.folderNamePlaceholder')}
                maxLength={60}
                autoComplete="off"
              />
              <button type="submit" className="btn btn-primary" disabled={!folderName.trim() || busy}>
                <Icon name="plus" size={18} />
                <span>{lt('action.create')}</span>
              </button>
            </form>
            {folders.length === 0 ? (
              <p className="set-hint">{lt('playlist.newFolder')}</p>
            ) : (
              <ul className="folder-list">
                {folders.map((folder) => (
                  <li key={folder.id} className="folder-row glass glass-1">
                    {renamingId === folder.id ? (
                      <form
                        className="folder-rename"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void saveFolderRename(folder.id);
                        }}
                      >
                        <input
                          className="input"
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          aria-label={lt('action.rename')}
                          maxLength={60}
                          autoComplete="off"
                        />
                        <button type="submit" className="btn btn-primary" disabled={!renameDraft.trim() || busy}>
                          {lt('action.save')}
                        </button>
                        <button
                          type="button"
                          className="btn btn-quiet"
                          onClick={() => {
                            setRenamingId(null);
                            setRenameDraft('');
                          }}
                        >
                          {lt('action.cancel')}
                        </button>
                      </form>
                    ) : (
                      <>
                        <span className="folder-text">
                          <strong>{folder.name}</strong>
                          <span>{lp('count.playlists', folder.playlistCount, { count: folder.playlistCount })}</span>
                        </span>
                        <button
                          type="button"
                          className="icon-btn"
                          aria-label={`${lt('action.rename')} ${folder.name}`}
                          onClick={() => {
                            setRenamingId(folder.id);
                            setRenameDraft(folder.name);
                          }}
                        >
                          <Icon name="edit" size={18} />
                        </button>
                        <button type="button" className="icon-btn danger" aria-label={`${lt('action.delete')} ${folder.name}`} onClick={() => void removeFolder(folder.id)}>
                          <Icon name="trash" size={18} />
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <p className="set-hint">{lt('playlist.deleteFolderHint')}</p>
          </div>
        )}

        {section === 'bin' && (
          <div className="tool-panel">
            <p className="set-hint">{lt('bin.hint')}</p>
            {bin.length === 0 ? (
              <p className="set-lead">{lt('bin.empty')}</p>
            ) : (
              <>
                <ul className="bin-list">
                  {bin.map((entry) => (
                    <li key={entry.id} className="bin-row glass glass-1">
                      <span className="folder-text">
                        <strong>{entry.name}</strong>
                        <span>
                          {lp('count.tracks', entry.trackCount, { count: entry.trackCount })} · {lp('bin.daysLeft', entry.daysLeft, { count: entry.daysLeft })}
                        </span>
                      </span>
                      <div className="bin-actions">
                        <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => void restoreEntry(entry)}>
                          {lt('bin.restore')}
                        </button>
                        {confirmDeleteId === entry.id ? (
                          <>
                            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void removeEntryForever(entry)}>
                              {lt('bin.deleteForever')}
                            </button>
                            <button type="button" className="btn btn-quiet" onClick={() => setConfirmDeleteId(null)}>
                              {lt('action.cancel')}
                            </button>
                          </>
                        ) : (
                          <button type="button" className="icon-btn danger" aria-label={`${lt('bin.deleteForever')}: ${entry.name}`} onClick={() => setConfirmDeleteId(entry.id)}>
                            <Icon name="trash" size={18} />
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
                {confirmEmpty ? (
                  <div className="action-row">
                    <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void clearBin()}>
                      {lt('bin.emptyBin')}
                    </button>
                    <button type="button" className="btn btn-quiet" onClick={() => setConfirmEmpty(false)}>
                      {lt('action.cancel')}
                    </button>
                  </div>
                ) : (
                  <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setConfirmEmpty(true)}>
                    {lt('bin.emptyBin')}
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {section === 'duplicates' && (
          <div className="tool-panel">
            <p className="set-hint">{lt('duplicates.hint')}</p>
            {groups.length === 0 ? (
              <p className="set-lead">{lt('duplicates.none')}</p>
            ) : (
              <ul className="dup-list">
                {groups.map((group) => (
                  <li key={group.key} className="dup-group glass glass-1">
                    <p className="dup-head">
                      <strong>{group.title}</strong> · {group.artist} · {lp('duplicates.copies', group.tracks.length, { count: group.tracks.length })}
                    </p>
                    <ul className="dup-tracks">
                      {group.tracks.map((track) => {
                        const keep = track.id === group.suggestedKeepId;
                        return (
                          <li key={track.id} className="dup-track">
                            <span className="dup-track-text">
                              <strong>{track.title}</strong>
                              <span>
                                {track.album} · {track.durationSec ? `${Math.round(track.durationSec)}s` : ''}
                              </span>
                              {keep && <em className="badge-soft">{lt('duplicates.suggestedKeep')}</em>}
                            </span>
                            {!keep && (
                              <button
                                type="button"
                                className="btn btn-quiet"
                                disabled={busy}
                                onClick={() => void removeDuplicateEntry(track.id, group.suggestedKeepId)}
                              >
                                {lt('duplicates.remove')}
                              </button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </Sheet>
  );
}
