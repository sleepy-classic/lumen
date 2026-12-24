import { useEffect, useMemo, useState } from 'react';
import { Art } from '../components/Art';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { useT } from '../lib/i18n';
import { ensureCommunity, type CommunityRuntime } from '../lib/community';
import { artPalette, slugify } from '../lib/catalog';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { navigate } from '../lib/router';
import * as store from '../lib/store';
import { showToast } from '../lib/ui';
import type { Track } from '../lib/types';

interface SharedPlaylist {
  title: string;
  description?: string;
  ownerName?: string;
  trackIds: string[];
  shareId?: string | null;
}

function PlaylistLinkPage({ hash }: { hash: string }) {
  const { t } = useT();
  const cache = store.useStore((s) => s.trackCache);
  const [runtime, setRuntime] = useState<CommunityRuntime | null>(null);
  const [opened, setOpened] = useState<{ playlist: SharedPlaylist; local: boolean } | null>(null);
  const [errorKey, setErrorKey] = useState('');
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState(false);

  useEffect(() => {
    let alive = true;
    setOpened(null);
    setErrorKey('');
    setImported(false);
    ensureCommunity()
      .then(async (rt) => {
        if (alive) setRuntime(rt);
        const result = await rt.social.playlists.openShare(hash);
        if (alive) setOpened(result);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        const code = (error as { code?: string } | null)?.code;
        setErrorKey(code === 'not-found' ? 'sharedPlaylistNotFound' : code === 'invalid-link' ? 'sharedPlaylistInvalid' : 'toastGenericError');
      });
    return () => {
      alive = false;
    };
  }, [hash]);

  const rows = useMemo(() => {
    if (!opened) return [];
    const seen = new Set<string>();
    const out: Array<{ id: string; track: Track | undefined }> = [];
    for (const id of opened.playlist.trackIds) {
      if (seen.has(id)) continue;
      seen.add(id);
      out.push({ id, track: store.resolveTrack(id) });
    }
    // isAllowed filters explicit tracks before they are rendered or played.
    return runtime ? out.filter((row) => !row.track || runtime.bridge.isAllowed(row.track)) : out;
  }, [opened, runtime, cache]);

  const playable = rows.map((row) => row.track).filter((track): track is Track => Boolean(track));

  const importToLibrary = async () => {
    if (!runtime || !opened || importing || imported) return;
    setImporting(true);
    try {
      await Promise.resolve(runtime.social.playlists.importToLibrary(opened.playlist)).catch(() => {});
      const created = await library.createPlaylist((opened.playlist.title || t('sharedPlaylistTitle')).slice(0, 80));
      for (const track of playable) await library.addToPlaylist(created.id, track);
      setImported(true);
      showToast(t('sharedPlaylistImported'));
    } catch {
      showToast(t('toastGenericError'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="page shared-page" data-shared-link="playlist">
      <button type="button" className="text-link back-link" onClick={() => navigate('/')}>
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('sharedBackHome')}
      </button>
      <section className="glass glass-2 shared-card" aria-busy={!opened && !errorKey}>
        <div className="shared-head">
          <p className="shared-kicker">{t('sharedPlaylistKicker')}</p>
          {opened ? (
            <>
              <h1 className="shared-title">{opened.playlist.title}</h1>
              <p className="shared-meta">
                {opened.playlist.ownerName ? `${opened.playlist.ownerName} · ` : ''}
                {t('libraryTrackCount', { n: rows.length })}
                {opened.local ? ` · ${t('sharedPlaylistLocalNote')}` : ''}
              </p>
              {opened.playlist.description ? <p className="shared-meta">{opened.playlist.description}</p> : null}
            </>
          ) : errorKey ? (
            <>
              <h1 className="shared-title">{t(errorKey)}</h1>
              <p className="shared-meta">{t('sharedPlaylistMissingBody')}</p>
            </>
          ) : (
            <>
              <h1 className="shared-title">{t('sharedPlaylistTitle')}</h1>
              <p className="shared-meta">{t('loading')}…</p>
            </>
          )}
        </div>

        {opened && (
          <>
            <div className="shared-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={playable.length === 0}
                onClick={() => player.playContext(playable.map((track) => track.id), 0, 'shared', opened.playlist.shareId || 'local')}
              >
                <Icon name="play" size={18} />
                <span>{t('sharedPlaylistPlay')}</span>
              </button>
              <button type="button" className="btn btn-quiet" disabled={importing || imported || playable.length === 0} onClick={() => void importToLibrary()}>
                <Icon name={imported ? 'check' : 'plus'} size={18} />
                <span>{imported ? t('sharedPlaylistImported') : t('sharedPlaylistImport')}</span>
              </button>
            </div>
            {rows.length === 0 ? (
              <p className="note glass glass-1">{t('sharedPlaylistEmpty')}</p>
            ) : (
              <ul className="shared-list">
                {rows.map((row, index) => (
                  <li key={`${row.id}-${index}`} className="shared-track">
                    <span className="shared-track-index" aria-hidden="true">
                      {index + 1}
                    </span>
                    {row.track ? (
                      <Art seed={row.track.albumId} palette={artPalette(row.track.albumId)} size={42} radius={12} cover={row.track.cover} />
                    ) : null}
                    <span className="shared-track-text">
                      <strong>{row.track ? row.track.title : row.id}</strong>
                      <span>{row.track ? `${row.track.artist} · ${row.track.license.code}` : t('sharedPlaylistUnavailable')}</span>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="shared-community-note">{t('sharedPlaylistPrivacyNote')}</p>
          </>
        )}

        {errorKey && (
          <div className="shared-actions">
            <Link to="/" className="btn btn-primary">
              {t('sharedBackHome')}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

function StoryLinkPage({ hash }: { hash: string }) {
  const { t } = useT();
  const cache = store.useStore((s) => s.trackCache);
  const [runtime, setRuntime] = useState<CommunityRuntime | null>(null);
  const [checked, setChecked] = useState(false);
  let trackId = '';
  try {
    trackId = decodeURIComponent(hash.replace(/^#\/story\/track\//, '').split(/[?&#]/)[0] || '');
  } catch {
    trackId = '';
  }
  const track = useMemo(() => store.resolveTrack(trackId), [trackId, cache]);

  useEffect(() => {
    let alive = true;
    setChecked(false);
    ensureCommunity()
      .then((rt) => {
        if (!alive) return;
        setRuntime(rt);
        setChecked(true);
      })
      .catch(() => {
        if (alive) setChecked(true);
      });
    return () => {
      alive = false;
    };
  }, [hash]);

  const allowed = Boolean(track) && (runtime ? runtime.bridge.isAllowed(track) : true);

  return (
    <div className="page shared-page" data-shared-link="story">
      <button type="button" className="text-link back-link" onClick={() => navigate('/')}>
        <Icon name="chevronRight" size={15} className="flip-x" />
        {t('sharedBackHome')}
      </button>
      <section className="glass glass-2 shared-card" aria-busy={!checked}>
        <div className="shared-head">
          <p className="shared-kicker">{t('sharedStoryKicker')}</p>
          {!trackId || (checked && !allowed) ? (
            <>
              <h1 className="shared-title">{t('sharedStoryMissing')}</h1>
              <p className="shared-meta">{t('sharedStoryMissingBody')}</p>
            </>
          ) : !track ? (
            <>
              <h1 className="shared-title">{t('sharedStoryTitle')}</h1>
              <p className="shared-meta">{t('loading')}…</p>
            </>
          ) : (
            <>
              <h1 className="shared-title">{track.title}</h1>
              <p className="shared-meta">
                {track.artist} · {track.album}
              </p>
            </>
          )}
        </div>

        {track && allowed && (
          <>
            <div className="shared-story-art">
              <Art seed={track.albumId} palette={artPalette(track.albumId)} size={190} radius={28} cover={track.cover} variant="orb" eager />
            </div>
            <p className="shared-meta">
              {t('sharedStoryFrom')} · {track.license.code}
            </p>
            <div className="shared-actions">
              <button type="button" className="btn btn-primary" onClick={() => player.playTrack(track)}>
                <Icon name="play" size={18} />
                <span>{t('sharedStoryPlay')}</span>
              </button>
              <Link to={`/album/${track.albumId}`} className="btn btn-quiet">
                <Icon name="music" size={18} />
                <span>{t('menuGoAlbum')}</span>
              </Link>
              <Link to={`/artist/${slugify(track.artist)}`} className="btn btn-quiet">
                <Icon name="user" size={18} />
                <span>{t('menuGoArtist')}</span>
              </Link>
            </div>
            <p className="shared-community-note">{t('sharedStoryPrivacyNote')}</p>
          </>
        )}

        {trackId && checked && !allowed && (
          <div className="shared-actions">
            <Link to="/" className="btn btn-primary">
              {t('sharedBackHome')}
            </Link>
          </div>
        )}
      </section>
    </div>
  );
}

export function SharedLinkPage({ hash }: { hash: string }) {
  if (hash.startsWith('#/story/track/')) return <StoryLinkPage hash={hash} />;
  return <PlaylistLinkPage hash={hash} />;
}
