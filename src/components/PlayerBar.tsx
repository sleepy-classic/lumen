import { useEffect, useMemo, useRef } from 'react';
import { Link } from './Link';
import { Icon } from './Icon';
import { Art } from './Art';
import { useT } from '../lib/i18n';
import { player, usePlayer, subscribePosition } from '../lib/player';
import * as store from '../lib/store';
import { isLiked, useLibraryVersion } from '../lib/library';
import { toggleLikeWithToast } from '../lib/actions';
import { artPalette } from '../lib/catalog';
import { clamp } from '../lib/format';
import { openOverlay } from '../lib/ui';

/** Floating glass player bar, above the dock on phones and the page bottom on desktop. */
export function PlayerBar({ onOpenNowPlaying }: { onOpenNowPlaying: () => void }) {
  const { t } = useT();
  const currentId = usePlayer((s) => s.currentId);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const error = usePlayer((s) => s.error);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const queueLen = usePlayer((s) => s.queueLen);
  const cache = store.useStore((s) => s.trackCache);
  useLibraryVersion();
  const liked = isLiked(currentId);
  const track = useMemo(() => store.resolveTrack(currentId), [currentId, cache]);
  const fillRef = useRef<HTMLSpanElement>(null);

  /* progress line: interpolated between timeupdate events at display rate */
  useEffect(() => {
    if (!currentId) return;
    let raf = 0;
    const paint = () => {
      const fill = fillRef.current;
      if (fill) {
        const d = player.getDuration();
        const base = player.getPosition();
        const est = playing ? base + Math.max(0, performance.now() - player.getPositionAt()) / 1000 : base;
        const frac = d > 0 ? clamp(est / d, 0, 1) : 0;
        fill.style.transform = `scaleX(${frac})`;
      }
    };
    paint();
    const unsub = subscribePosition(paint);
    if (playing) {
      const loop = () => {
        paint();
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
    }
    return () => {
      unsub();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [currentId, playing]);

  if (!currentId || !track) return null;

  return (
    <div className="player glass glass-4" role="region" aria-label={t('playerKinetic')} data-testid="player-bar">
      <button type="button" className="player-main" onClick={onOpenNowPlaying} aria-label={`${t('nowPlayingOpen')}: ${track.title} — ${track.artist}`}>
        <span className="player-art">
          <Art seed={track.albumId} palette={artPalette(track.albumId)} size={46} radius={14} />
          {buffering && <span className="spinner spinner-sm player-spin" aria-hidden="true" />}
        </span>
        <span className="player-text">
          <span className="player-title">{track.title}</span>
          <span className="player-artist">{error ? t('playerError') : track.artist}</span>
        </span>
      </button>
      <div className="player-actions">
        <button type="button" className={`icon-btn player-extra ${shuffle ? 'is-on' : ''}`} onClick={() => player.toggleShuffle()} aria-label={t('playerShuffle')} aria-pressed={shuffle}>
          <Icon name="shuffle" size={20} />
        </button>
        <button type="button" className="icon-btn player-extra" onClick={() => player.prev()} aria-label={t('playerPrev')}>
          <Icon name="prev" size={22} />
        </button>
        <button
          type="button"
          className="player-play"
          onClick={() => (error ? player.retry() : player.toggle())}
          aria-label={error ? t('playerRetry') : playing ? t('pause') : t('play')}
        >
          {buffering ? <span className="spinner spinner-sm" aria-hidden="true" /> : <Icon name={error ? 'play' : playing ? 'pause' : 'play'} size={22} />}
        </button>
        <button type="button" className="icon-btn player-next" onClick={() => player.next()} aria-label={t('playerNext')}>
          <Icon name="next" size={22} />
        </button>
        <button
          type="button"
          className={`icon-btn player-extra player-like ${liked ? 'is-liked' : ''}`}
          onClick={() => void toggleLikeWithToast(track)}
          aria-label={liked ? t('playerUnlike') : t('playerLike')}
          aria-pressed={liked}
        >
          <Icon name="heart" size={20} filled={liked} />
        </button>
        <button
          type="button"
          className={`icon-btn player-extra ${repeat !== 'off' ? 'is-on' : ''}`}
          onClick={() => player.cycleRepeat()}
          aria-label={`${t('playerRepeat')}: ${t(repeat === 'off' ? 'repeatOff' : repeat === 'all' ? 'repeatAll' : 'repeatOne')}`}
          aria-pressed={repeat !== 'off'}
        >
          <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={20} />
        </button>
        <button type="button" className="icon-btn player-extra" onClick={() => openOverlay({ kind: 'trackMenu', track })} aria-label={`Options for ${track.title}`}>
          <Icon name="more" size={20} />
        </button>
      </div>
      <span className="player-progress" aria-hidden="true">
        <span className="player-progress-fill" ref={fillRef} />
      </span>
      {queueLen > 1 && <span className="sr-only">{queueLen} tracks in queue</span>}
      <Link to={`/album/${encodeURIComponent(track.albumId)}`} className="sr-only" tabIndex={-1} aria-hidden="true">
        {track.album}
      </Link>
    </div>
  );
}
