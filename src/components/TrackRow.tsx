import { memo } from 'react';
import type { Track } from '../lib/types';
import { useT } from '../lib/i18n';
import { artPalette } from '../lib/catalog';
import { fmtTime } from '../lib/format';
import { player, usePlayer } from '../lib/player';
import { openOverlay } from '../lib/ui';
import { Icon } from './Icon';
import { Art } from './Art';

export function Equalizer({ playing }: { playing: boolean }) {
  return (
    <span className={`eq ${playing ? 'is-on' : ''}`} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

interface TrackRowProps {
  track: Track;
  ids: string[];
  source: string;
  sourceId?: string;
  showArt?: boolean;
  showAlbum?: boolean;
  rank?: number;
  trailing?: string;
  onRemove?: () => void;
  removeLabel?: string;
}

export const TrackRow = memo(function TrackRow({ track, ids, source, sourceId, showArt = true, showAlbum, rank, trailing, onRemove, removeLabel }: TrackRowProps) {
  const { t } = useT();
  const isCurrent = usePlayer((s) => s.currentId === track.id);
  const playing = usePlayer((s) => s.playing);
  const active = isCurrent;

  const onPlay = () => {
    if (isCurrent) {
      player.toggle();
      return;
    }
    const list = ids.includes(track.id) ? ids : [track.id, ...ids];
    player.playContext(list, list.indexOf(track.id), source, sourceId || '');
  };

  return (
    <li className={`track ${active ? 'is-current' : ''}`} data-track-id={track.id}>
      {typeof rank === 'number' && <span className="track-rank">{rank}</span>}
      <button type="button" className="track-hit" onClick={onPlay} aria-label={t(active && playing ? 'rowPause' : 'rowPlay', { title: track.title, artist: track.artist })}>
        {showArt ? (
          <span className="track-art">
            <Art seed={track.albumId} palette={artPalette(track.albumId)} size={48} radius={14} />
            {active && (
              <span className="track-art-eq">
                <Equalizer playing={playing} />
              </span>
            )}
          </span>
        ) : (
          active && (
            <span className="track-eq-slot">
              <Equalizer playing={playing} />
            </span>
          )
        )}
        <span className="track-text">
          <span className="track-title">{track.title}</span>
          <span className="track-meta">
            <span className="track-artist">{showAlbum ? `${track.album}` : track.artist}</span>
            {track.explicit && (
              <span className="lic lic-explicit" title={t('liveExplicit')}>
                {t('liveExplicit')}
              </span>
            )}
            <span className="lic" title={track.license.name}>
              {track.license.code}
            </span>
            {track.subtitle && <span className="track-sub">{track.subtitle}</span>}
          </span>
        </span>
      </button>
      <span className="track-time">{trailing || fmtTime(track.duration)}</span>
      {onRemove ? (
        <button type="button" className="icon-btn track-more" onClick={onRemove} aria-label={removeLabel || t('rowRemove', { title: track.title })}>
          <Icon name="close" size={18} />
        </button>
      ) : (
        <button type="button" className="icon-btn track-more" onClick={() => openOverlay({ kind: 'trackMenu', track })} aria-label={t('rowOptions', { title: track.title })}>
          <Icon name="more" size={20} />
        </button>
      )}
    </li>
  );
});
