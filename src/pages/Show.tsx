import { useEffect, useMemo, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { EmptyState } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { playShow, showSeed } from '../components/Live';
import { useT, translate } from '../lib/i18n';
import * as store from '../lib/store';
import * as library from '../lib/library';
import { player } from '../lib/player';
import { artPalette } from '../lib/catalog';
import { fmtDuration, fmtNumber } from '../lib/format';
import { navigate } from '../lib/router';
import { showToast } from '../lib/ui';
import {
  LMA_LICENCE_NAME,
  formatShowDate,
  liveTrackList,
  loadShows,
  showDuration,
  showMap,
  sourceLabel,
  sourceLong,
  useShows,
} from '../lib/shows';

/* Concert page: one real Live Music Archive show with its full setlist.
   Play the whole show, start from any track, add it to the queue or keep it
   as a playlist. Licence and credits are shown without any CC claim. */
export function ShowPage({ id }: { id: string }) {
  const { t, lang } = useT();
  const snapshot = useShows();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadShows();
  }, []);

  const show = showMap.get(id);
  const tracks = useMemo(() => (show ? liveTrackList(show) : []), [show, snapshot.version]);
  const ids = useMemo(() => tracks.map((tr) => tr.id), [tracks]);

  if (!show) {
    if (!snapshot.data && !snapshot.error) {
      return (
        <div className="page page-show">
          <p className="note glass glass-1" role="status">{t('liveLoading')}</p>
        </div>
      );
    }
    return (
      <div className="page">
        <EmptyState
          icon="disc"
          title={t('liveShowNotFound')}
          body={t('liveShowNotFoundBody')}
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

  const seed = showSeed(show);
  const total = showDuration(show);
  const explicitCount = tracks.filter((tr) => tr.explicit).length;

  const addShowToQueue = () => {
    store.cacheTracks(tracks);
    for (const tr of tracks) player.addToQueue(tr);
    showToast(translate(lang, 'liveShowQueued'));
  };

  const saveShowAsPlaylist = async () => {
    if (busy) return;
    setBusy(true);
    try {
      store.cacheTracks(tracks);
      const name = `${show.band} · ${show.name} · ${show.date}`.slice(0, 80);
      const playlist = await library.createPlaylistFromTracks(name, tracks);
      showToast(translate(lang, 'liveShowSaved'));
      navigate(`/playlist/${playlist.id}`);
    } catch (error) {
      showToast(library.libraryErrorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page page-show" data-testid="show-page" data-show-id={show.id}>
      <Link to={`/artist/${show.bandSlug}`} className="text-link back-link">
        <Icon name="chevronRight" size={15} className="flip-x" />
        {show.band}
      </Link>

      <header className="collection-head show-head glass glass-3">
        <div className="collection-art show-art">
          <Art seed={seed} palette={artPalette(seed)} variant="prism" eager radius={26} />
        </div>
        <div className="collection-info">
          <p className="collection-kicker">
            {t('liveKicker')}, {sourceLong(show.source, lang)}
          </p>
          <h1 className="collection-title">{show.name}</h1>
          <p className="collection-artist">
            <Link to={`/artist/${show.bandSlug}`} className="text-link">
              {show.band}
            </Link>
            {show.city ? `, ${show.city}` : ''}
          </p>
          <p className="collection-meta" data-show-date={show.date}>
            {formatShowDate(show.date, lang)} · {t('libraryTrackCount', { n: tracks.length })} · {fmtDuration(total, lang)}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-primary" onClick={() => playShow(show, undefined, 'show')} data-show-action="play">
              <Icon name="play" size={18} />
              <span>{t('livePlayShow')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => { store.cacheTracks(tracks); player.playContext(ids, 0, 'show', show.id, { shuffle: true }); }}>
              <Icon name="shuffle" size={18} />
              <span>{t('liveShuffleShow')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={addShowToQueue} data-show-action="queue">
              <Icon name="queue" size={18} />
              <span>{t('liveAddQueue')}</span>
            </button>
            <button type="button" className="btn btn-quiet" onClick={() => void saveShowAsPlaylist()} disabled={busy} data-show-action="playlist">
              <Icon name="plus" size={18} />
              <span>{t('liveSavePlaylist')}</span>
            </button>
          </div>
          <p className="collection-credit show-credit">
            <span className="lic lma-lic" title={LMA_LICENCE_NAME}>{t('liveLicenceShort')}</span>
            <a href={show.url} target="_blank" rel="noopener noreferrer" className="text-link" data-show-source-link>
              {t('liveViewItem')}
              <Icon name="external" size={13} />
            </a>
            <a href={show.policyUrl} target="_blank" rel="noopener noreferrer" className="text-link" data-show-policy-link>
              {t('liveTapingPolicy')}
              <Icon name="external" size={13} />
            </a>
          </p>
        </div>
      </header>

      <section className="section">
        <h2 className="section-title">{t('liveAboutShow')}</h2>
        <div className="show-facts glass glass-2">
          <p className="show-licence" data-testid="show-licence">
            <Icon name="info" size={16} />
            <span>{t('liveLicence')}</span>
          </p>
          <dl className="fact-grid">
            <div>
              <dt>{t('liveSource')}</dt>
              <dd>{sourceLong(show.source, lang)}{show.sourceDetail && show.sourceDetail.toLowerCase() !== show.source.toLowerCase() ? ` — ${show.sourceDetail}` : ''}</dd>
            </div>
            <div>
              <dt>{t('liveVenue')}</dt>
              <dd>{show.venue}{show.city ? `, ${show.city}` : ''}</dd>
            </div>
            <div>
              <dt>{t('liveDate')}</dt>
              <dd>{formatShowDate(show.date, lang)}</dd>
            </div>
            <div>
              <dt>{t('liveTaper')}</dt>
              <dd>{show.taper}</dd>
            </div>
            <div>
              <dt>{t('liveUploader')}</dt>
              <dd>{show.uploader}</dd>
            </div>
            <div>
              <dt>{t('liveDownloads')}</dt>
              <dd>{fmtNumber(show.downloads, lang)}</dd>
            </div>
          </dl>
          {explicitCount > 0 && (
            <p className="show-explicit-note">{t('liveExplicitNote', { n: explicitCount })}</p>
          )}
        </div>
      </section>

      <section className="section">
        <div className="section-head">
          <h2 className="section-title">{t('liveSetlist')}</h2>
          <span className="section-sub">{sourceLabel(show.source)} · {show.tracks.length}</span>
        </div>
        <ul className="list-card glass glass-2" data-testid="show-setlist">
          {tracks.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={ids} source="show" sourceId={show.id} />
          ))}
        </ul>
        <p className="section-foot">
          {t('liveShelfNote')}
        </p>
      </section>
    </div>
  );
}
