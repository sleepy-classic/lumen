import { useCallback, useEffect, useMemo, useState } from 'react';
import '../styles/extras.css';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { useExtrasT } from '../lib/extras-i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player, usePlayer } from '../lib/player';
import { t as playerT } from '../features/player/strings.ts';
import { clearOffline, togglePin } from '../lib/actions';
import { showToast } from '../lib/ui';
import { fmtBytes } from '../lib/format';
import { artPalette } from '../lib/catalog';
import { TRACK_CACHE, offlineSupported, storageInfo, type StorageInfo } from '../lib/offline';
import {
  IMAGE_CACHE,
  META_CACHE,
  clearCache,
  inspectCache,
  inspectShellCache,
  isStoragePersisted,
  requestPersistentStorage,
  type CacheInfo,
} from '../lib/storage-inspect';

interface Breakdown {
  storage: StorageInfo;
  tracks: CacheInfo;
  images: CacheInfo;
  meta: CacheInfo;
  shell: CacheInfo;
  persisted: boolean | null;
}

export function DownloadsPage() {
  const { xt, lang } = useExtrasT();
  const version = library.useLibraryVersion();
  const pinnedIds = store.useStore((s) => s.pinned);
  const cache = store.useStore((s) => s.trackCache);
  const offlineOnly = store.useStore((s) => s.settings.offlineOnly === true);
  const audio = usePlayer((s) => s);
  const [data, setData] = useState<Breakdown | null>(null);
  const [busy, setBusy] = useState(false);

  const pinnedTracks = useMemo(
    () => pinnedIds.map((id) => store.resolveTrack(id)).filter((track): track is NonNullable<typeof track> => Boolean(track)),
    [pinnedIds, cache],
  );
  const localAudio = useMemo(() => {
    const all = library.listTracks({ query: { explicit: 'include' } });
    const files = all.filter((track) => track.audio);
    return { count: files.length, bytes: files.reduce((sum, track) => sum + (track.audio?.size ?? 0), 0) };
  }, [version]);

  const refresh = useCallback(async () => {
    const [storage, tracks, images, meta, shell, persisted] = await Promise.all([
      storageInfo(),
      inspectCache(TRACK_CACHE),
      inspectCache(IMAGE_CACHE),
      inspectCache(META_CACHE),
      inspectShellCache(),
      isStoragePersisted(),
    ]);
    setData({ storage, tracks, images, meta, shell, persisted });
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh, pinnedIds.length, version]);

  const downloadedBytes = useMemo(() => {
    if (!data) return pinnedTracks.reduce((sum, track) => sum + (track.size || 0), 0);
    const byUrl = new Map(data.tracks.entries.map((entry) => [entry.url, entry.bytes]));
    return pinnedTracks.reduce((sum, track) => {
      const cached = byUrl.get(track.src);
      if (cached && cached > 0) return sum + cached;
      return sum + (track.size || 0);
    }, 0);
  }, [data, pinnedTracks]);

  const clearCategory = async (name: 'tracks' | 'images' | 'meta') => {
    setBusy(true);
    if (name === 'tracks') await clearOffline();
    else await clearCache(name === 'images' ? IMAGE_CACHE : META_CACHE);
    if (name !== 'tracks') showToast(xt('storageCleared'));
    await refresh();
    setBusy(false);
  };

  const clearAll = async () => {
    setBusy(true);
    await clearOffline();
    await refresh();
    setBusy(false);
  };

  const quotaPct = data && data.storage.quota > 0 ? Math.min(100, Math.round((data.storage.usage / data.storage.quota) * 100)) : 0;

  return (
    <div className="page page-downloads">
      <header className="page-head">
        <h1 className="page-title">{xt('downloadsTitle')}</h1>
        <p className="page-sub">{xt('downloadsSub')}</p>
      </header>

      <section className="section" aria-labelledby="dl-offline-title">
        <div className="dl-switch-card glass glass-2">
          <div className="x-row">
            <div className="x-row-main">
              <h2 id="dl-offline-title">{xt('downloadsOfflineMode')}</h2>
              <span>{xt('downloadsOfflineModeHint')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={offlineOnly}
              aria-label={xt('downloadsOfflineMode')}
              className={`switch ${offlineOnly ? 'is-on' : ''}`}
              onClick={() => store.setSettings({ offlineOnly: !offlineOnly })}
              data-offline-only
            >
              <span />
            </button>
          </div>
          <div className="x-row">
            <div className="x-row-main">
              <h2>{playerT(lang, 'dataSaver')}</h2>
              <span>{playerT(lang, 'dataSaverHint')}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={audio.dataSaver}
              aria-label={playerT(lang, 'dataSaver')}
              className={`switch ${audio.dataSaver ? 'is-on' : ''}`}
              onClick={() => player.setDataSaver(!audio.dataSaver)}
              data-data-saver
            >
              <span />
            </button>
          </div>
          <div className="x-note glass glass-1">
            <Icon name="info" size={16} />
            <span>{xt('downloadsNote')}</span>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="dl-list-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="dl-list-title">{xt('downloadsListTitle')}</h2>
            <p className="section-sub">{xt('downloadsCount', { n: pinnedTracks.length, size: fmtBytes(downloadedBytes, lang) })}</p>
          </div>
          {pinnedTracks.length > 0 && (
            <button type="button" className="btn btn-quiet btn-sm" disabled={busy} onClick={() => void clearAll()}>
              <Icon name="trash" size={16} />
              <span>{xt('downloadsClearAll')}</span>
            </button>
          )}
        </div>
        {!offlineSupported() ? (
          <div className="x-card glass glass-2"><p>{xt('downloadsUnsupported')}</p></div>
        ) : pinnedTracks.length === 0 ? (
          <div className="x-card glass glass-2">
            <EmptyState
              icon="download"
              title={xt('downloadsEmpty')}
              body={xt('downloadsEmptyBody')}
              action={
                <Link to="/library" className="btn btn-primary">
                  <Icon name="library" size={18} />
                  <span>{xt('downloadsOpenLibrary')}</span>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="x-card glass glass-2">
            {pinnedTracks.map((track) => {
              const bytes = data?.tracks.entries.find((entry) => entry.url === track.src)?.bytes || track.size || 0;
              return (
                <div key={track.id} className="dl-row" data-download-row={track.id}>
                  <span className="dl-art">
                    <Art seed={track.albumId} palette={artPalette(track.albumId)} size={44} radius={13} />
                  </span>
                  <span className="dl-row-main">
                    <strong>{track.title}</strong>
                    <span>{track.artist} · {fmtBytes(bytes, lang)}</span>
                  </span>
                  <span className="dl-row-actions">
                    <button type="button" className="icon-btn" aria-label={`${xt('downloadsPlay')}: ${track.title}`} onClick={() => player.playTrack(track)}>
                      <Icon name="play" size={18} />
                    </button>
                    <button type="button" className="icon-btn" aria-label={`${xt('downloadsRemove')}: ${track.title}`} onClick={() => void togglePin(track).then(refresh)}>
                      <Icon name="trash" size={18} />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="section" aria-labelledby="storage-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="storage-title">{xt('storageTitle')}</h2>
            <p className="section-sub">{xt('storageSub')}</p>
          </div>
          <button type="button" className="btn btn-quiet btn-sm" onClick={() => void refresh()}>
            <Icon name="refresh" size={16} />
            <span>{xt('storageRefresh')}</span>
          </button>
        </div>
        <div className="x-card glass glass-2" data-storage-manager>
          {!data ? (
            <p>{xt('loading')}…</p>
          ) : (
            <>
              <div className="storage-total">
                <strong>
                  {data.storage.supported && data.storage.quota > 0
                    ? xt('storageUsedOf', { used: fmtBytes(data.storage.usage, lang), quota: fmtBytes(data.storage.quota, lang) })
                    : data.storage.supported
                      ? xt('storageUsedNoQuota', { used: fmtBytes(data.storage.usage, lang) })
                      : xt('storageUnavailable')}
                </strong>
                {data.storage.supported && data.storage.quota > 0 && (
                  <>
                    <div className="storage-bar" aria-hidden="true"><span style={{ width: `${Math.max(2, quotaPct)}%` }} /></div>
                    <span className="storage-row-val">{xt('storagePercent', { pct: quotaPct })}</span>
                  </>
                )}
              </div>

              <div>
                <div className="storage-row" data-storage-cat="tracks">
                  <div className="storage-row-main">
                    <strong>{xt('storageCatTracks')}</strong>
                    <span>{xt('storageEntries', { n: data.tracks.entries.length })} · {xt('storagePrecise')}</span>
                  </div>
                  <div className="x-btn-row">
                    <span className="storage-row-val">{fmtBytes(data.tracks.bytes, lang)}</span>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={busy || data.tracks.entries.length === 0} onClick={() => void clearCategory('tracks')}>
                      {xt('storageClear')}
                    </button>
                  </div>
                </div>
                <div className="storage-row" data-storage-cat="images">
                  <div className="storage-row-main">
                    <strong>{xt('storageCatImages')}</strong>
                    <span>{xt('storageEntries', { n: data.images.entries.length })} · {xt('storageEstimated')}</span>
                  </div>
                  <div className="x-btn-row">
                    <span className="storage-row-val">{fmtBytes(data.images.bytes, lang)}</span>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={busy || data.images.entries.length === 0} onClick={() => void clearCategory('images')}>
                      {xt('storageClear')}
                    </button>
                  </div>
                </div>
                <div className="storage-row" data-storage-cat="meta">
                  <div className="storage-row-main">
                    <strong>{xt('storageCatMeta')}</strong>
                    <span>{xt('storageEntries', { n: data.meta.entries.length })} · {xt('storageEstimated')}</span>
                  </div>
                  <div className="x-btn-row">
                    <span className="storage-row-val">{fmtBytes(data.meta.bytes, lang)}</span>
                    <button type="button" className="btn btn-quiet btn-sm" disabled={busy || data.meta.entries.length === 0} onClick={() => void clearCategory('meta')}>
                      {xt('storageClear')}
                    </button>
                  </div>
                </div>
                <div className="storage-row" data-storage-cat="library">
                  <div className="storage-row-main">
                    <strong>{xt('storageCatLibrary')}</strong>
                    <span>{xt('storageCatLibraryHint', { n: localAudio.count })}</span>
                  </div>
                  <span className="storage-row-val">{fmtBytes(localAudio.bytes, lang)}</span>
                </div>
                <div className="storage-row" data-storage-cat="shell">
                  <div className="storage-row-main">
                    <strong>{xt('storageCatShell')}</strong>
                    <span>{xt('storageCatShellHint', { n: data.shell.entries.length })}</span>
                  </div>
                  <span className="storage-row-val">{fmtBytes(data.shell.bytes, lang)}</span>
                </div>
              </div>

              <div className="x-row">
                <div className="x-row-main">
                  <strong>{xt('storagePersistLabel')}</strong>
                  <span>
                    {data.persisted === true
                      ? xt('storagePersisted')
                      : data.persisted === false
                        ? xt('storagePersistOff')
                        : xt('storagePersistUnknown')}
                  </span>
                </div>
                {data.persisted !== true && (
                  <button
                    type="button"
                    className="btn btn-quiet btn-sm"
                    onClick={async () => {
                      const ok = await requestPersistentStorage();
                      await refresh();
                      showToast(ok ? xt('storagePersistGranted') : xt('storagePersistDenied'));
                    }}
                  >
                    {xt('storagePersistRequest')}
                  </button>
                )}
              </div>
              <p>{xt('storageNote')}</p>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
