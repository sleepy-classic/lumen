import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link } from './Link';
import { Icon } from './Icon';
import { Art } from './Art';
import { useT, translate } from '../lib/i18n';
import { player, usePlayer, subscribePosition } from '../lib/player';
import * as store from '../lib/store';
import { albumMap, artistBySlug, artPalette, mixMap, slugify } from '../lib/catalog';
import { clamp, fmtTime, locale } from '../lib/format';
import { openOverlay } from '../lib/ui';
import { togglePin, toggleLikeWithToast } from '../lib/actions';
import { useDragHandle } from './Sheet';
import type { Lang, Track } from '../lib/types';

/* ---------- source label ---------- */

export function sourceParts(source: string, sourceId: string, lang: Lang): { kind?: string; name: string } {
  const T = (k: string) => translate(lang, k);
  switch (source) {
    case 'mix': {
      const m = mixMap.get(sourceId);
      return { kind: T('sourceMix'), name: m ? m.title[lang] : T('sourceMix') };
    }
    case 'album': {
      const a = albumMap.get(sourceId) || store.getAlbumBundle(sourceId)?.album;
      return { kind: T('sourceAlbum'), name: a ? a.title : T('sourceAlbum') };
    }
    case 'playlist': {
      const p = store.getState().playlists.find((x) => x.id === sourceId);
      return { kind: T('sourcePlaylist'), name: p ? p.name : T('sourcePlaylist') };
    }
    case 'artist': {
      const a = artistBySlug.get(sourceId);
      return { kind: T('sourceArtist'), name: a ? a.name : decodeURIComponent(sourceId) };
    }
    case 'likes':
      return { name: T('sourceLikes') };
    case 'foryou':
      return { name: T('sourceForYou') };
    case 'search':
      return { name: T('sourceSearch') };
    case 'recent':
      return { name: T('sourceRecent') };
    case 'pinned':
      return { name: T('sourcePinned') };
    case 'queue':
      return { name: T('sourceQueue') };
    case 'catalog':
      return { name: T('sourceCatalog') };
    case 'recap':
      return { name: T('sourceRecap') };
    default:
      return { name: T('sourceTrack') };
  }
}

/* ---------- scrubber ---------- */

function Scrubber({ trackId }: { trackId: string }) {
  const { t } = useT();
  const playing = usePlayer((s) => s.playing);
  const version = usePlayer((s) => s.trackVersion);
  const [pos, setPos] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const barRef = useRef<HTMLDivElement>(null);
  const duration = player.getDuration();

  useEffect(() => {
    setPos(player.getPosition());
    setDrag(null);
    return subscribePosition(() => setPos(player.getPosition()));
  }, [trackId, version]);

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = 0;
    const loop = (now: number) => {
      if (now - last > 70) {
        last = now;
        setTick((x) => (x + 1) % 1000);
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, version]);

  const live = playing && drag == null ? clamp(pos + Math.max(0, performance.now() - player.getPositionAt()) / 1000, 0, Math.max(0, duration)) : pos;
  const shown = clamp(drag != null ? drag : live, 0, Math.max(0, duration || 1));
  const frac = duration > 0 ? shown / duration : 0;

  const fracAt = (clientX: number) => {
    const r = barRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return clamp((clientX - r.left) / r.width, 0, 1);
  };

  const onKey = (e: React.KeyboardEvent) => {
    let next: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') next = shown + 5;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') next = shown - 5;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = duration - 1;
    else if (e.key === 'PageUp') next = shown + 15;
    else if (e.key === 'PageDown') next = shown - 15;
    if (next != null) {
      e.preventDefault();
      player.seek(clamp(next, 0, Math.max(0, duration - 0.1)));
    }
  };

  return (
    <div className="scrub-wrap">
      <span className="scrub-time" aria-hidden="true">
        {fmtTime(shown)}
      </span>
      <div
        className={`scrub ${drag != null ? 'is-drag' : ''}`}
        ref={barRef}
        role="slider"
        tabIndex={0}
        aria-label={t('playerScrub')}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={`${fmtTime(shown)} / ${fmtTime(duration)}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDrag(fracAt(e.clientX) * duration);
        }}
        onPointerMove={(e) => {
          if (drag == null) return;
          setDrag(fracAt(e.clientX) * duration);
        }}
        onPointerUp={(e) => {
          if (drag == null) return;
          const target = fracAt(e.clientX) * duration;
          setDrag(null);
          player.seek(target);
        }}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={onKey}
      >
        <span className="scrub-track">
          <span className="scrub-fill" style={{ transform: `scaleX(${frac})` }} />
          <span className="scrub-thumb" style={{ left: `${frac * 100}%` }} />
        </span>
      </div>
      <span className="scrub-time is-end" aria-hidden="true">
        {fmtTime(duration)}
      </span>
    </div>
  );
}

/* ---------- queue drawer ---------- */

function QueueDrawer({
  queueOpen,
  snap,
  setSnap,
  onClosed,
  npRef,
}: {
  queueOpen: boolean;
  snap: 'half' | 'full' | 'closed';
  setSnap: (s: 'half' | 'full' | 'closed') => void;
  onClosed: () => void;
  npRef: React.RefObject<HTMLDivElement | null>;
}) {
  const { t, lang } = useT();
  const drawerRef = useRef<HTMLDivElement>(null);
  const queueKey = usePlayer((s) => `${s.queueIndex}:${s.queueLen}:${s.trackVersion}:${s.repeat}`);
  const cache = store.useStore((s) => s.trackCache);
  const rows = useMemo(() => player.queueSnapshot(), [queueKey, cache]);
  const current = rows.find((r) => r.current);
  const upcoming = rows.filter((r) => r.pos > (current?.pos ?? -1));

  const snapFor = (s: 'half' | 'full' | 'closed'): string => (s === 'closed' ? 'translate3d(0, 110%, 0)' : s === 'half' ? 'translate3d(0, 46%, 0)' : 'translate3d(0, 7%, 0)');

  useEffect(() => {
    const el = drawerRef.current;
    if (!el) return;
    let dragging = false;
    let pid = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let vy = 0;
    let snapAtStart: 'half' | 'full' | 'closed' = snap;

    const down = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button, a')) return;
      const np = npRef.current;
      const dr = drawerRef.current;
      if (!np || !dr) return;
      dragging = true;
      pid = e.pointerId;
      startY = e.clientY;
      lastY = startY;
      lastT = performance.now();
      vy = 0;
      snapAtStart = snap;
      try {
        el.setPointerCapture(pid);
      } catch {
        /* ignore */
      }
      const npH = np.getBoundingClientRect().height || 700;
      const startOffset = snapAtStart === 'closed' ? npH * 1.1 : snapAtStart === 'half' ? npH * 0.46 : npH * 0.07;
      dr.style.transition = 'none';
      dr.style.transform = `translate3d(0, ${startOffset}px, 0)`;
      dr.dataset.dragBase = String(startOffset);
    };
    const move = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pid) return;
      const np = npRef.current;
      const dr = drawerRef.current;
      if (!np || !dr) return;
      const npH = np.getBoundingClientRect().height || 700;
      const base = Number(dr.dataset.dragBase || 0);
      let y = base + (e.clientY - startY);
      const minY = npH * 0.07;
      const maxY = npH;
      if (y < minY) y = minY - (minY - y) * 0.3;
      if (y > maxY) y = maxY + (y - maxY) * 0.25;
      const now = performance.now();
      const dt = Math.max(1, now - lastT);
      vy = 0.7 * vy + 0.3 * ((e.clientY - lastY) / dt);
      lastY = e.clientY;
      lastT = now;
      dr.style.transform = `translate3d(0, ${y}px, 0)`;
      e.preventDefault();
    };
    const finish = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const np = npRef.current;
      const dr = drawerRef.current;
      if (!np || !dr) return;
      const npH = np.getBoundingClientRect().height || 700;
      const base = Number(dr.dataset.dragBase || 0);
      const cur = clamp(base + (e.clientY - startY), -50, npH * 1.3);
      const projected = cur + vy * 200;
      const points: Array<{ s: 'full' | 'half' | 'closed'; y: number }> = [
        { s: 'full', y: npH * 0.07 },
        { s: 'half', y: npH * 0.46 },
        { s: 'closed', y: npH * 1.08 },
      ];
      let best = points[0];
      for (const p of points) if (Math.abs(p.y - projected) < Math.abs(best.y - projected)) best = p;
      dr.style.transition = 'transform .44s cubic-bezier(.2,.9,.25,1.06)';
      dr.style.transform = snapFor(best.s);
      if (best.s === 'closed') {
        setSnap('closed');
        onClosed();
      } else {
        setSnap(best.s);
      }
    };
    const cancel = () => {
      if (!dragging) return;
      dragging = false;
      const dr = drawerRef.current;
      if (dr) dr.style.transition = '';
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', finish);
    el.addEventListener('pointercancel', cancel);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', finish);
      el.removeEventListener('pointercancel', cancel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, queueOpen]);

  return (
    <div
      className={`queue glass-5 ${queueOpen ? 'is-open' : ''}`}
      ref={drawerRef}
      style={{ transform: snapFor(snap) }}
      role="dialog"
      aria-label={t('sheetQueueTitle')}
      aria-hidden={!queueOpen}
      inert={!queueOpen ? true : undefined}
    >
      <div className="queue-head" role="presentation">
        <span className="queue-grab" aria-hidden="true">
          <span />
        </span>
        <div className="queue-head-row">
          <h3 className="queue-title">{t('sheetQueueTitle')}</h3>
          <span className="queue-count">{t('libraryTrackCount', { n: upcoming.length })}</span>
          <button type="button" className="icon-btn" onClick={onClosed} aria-label={t('close')}>
            <Icon name="close" size={20} />
          </button>
        </div>
      </div>
      <div className="queue-scroll">
        {current && (
          <>
            <p className="queue-label">{t('playerNowPlaying')}</p>
            <QueueRow row={current} lang={lang} isCurrent />
          </>
        )}
        <p className="queue-label">{t('playerUpNext')}</p>
        {upcoming.length === 0 ? (
          <p className="queue-empty">{t('playerQueueEmpty')}</p>
        ) : (
          <ul className="queue-list">
            {upcoming.map((r) => (
              <QueueRow
                key={`${r.pos}-${r.track.id}`}
                row={r}
                lang={lang}
                onJump={() => {
                  player.jumpToQueue(r.pos);
                  onClosed();
                }}
                onRemove={() => player.removeFromQueue(r.pos)}
              />
            ))}
          </ul>
        )}
        <p className="queue-hint">{t('playerQueueHint')}</p>
      </div>
    </div>
  );
}

function QueueRow({
  row,
  lang,
  isCurrent,
  onJump,
  onRemove,
}: {
  row: { pos: number; current: boolean; track: Track };
  lang: Lang;
  isCurrent?: boolean;
  onJump?: () => void;
  onRemove?: () => void;
}) {
  const tr = row.track;
  return (
    <li className={`queue-item ${isCurrent ? 'is-current' : ''}`}>
      <button type="button" className="queue-hit" onClick={onJump} disabled={isCurrent} aria-label={`${translate(lang, 'play')} ${tr.title} — ${tr.artist}`}>
        <Art seed={tr.albumId} palette={artPalette(tr.albumId)} size={42} radius={12} />
        <span className="queue-text">
          <span className="queue-track-title">{tr.title}</span>
          <span className="queue-track-artist">{tr.artist}</span>
        </span>
        <span className="queue-dur">{fmtTime(tr.duration)}</span>
      </button>
      {onRemove && (
        <button type="button" className="icon-btn queue-remove" onClick={onRemove} aria-label={`${translate(lang, 'remove')} ${tr.title}`}>
          <Icon name="close" size={16} />
        </button>
      )}
    </li>
  );
}

/* ---------- Now Playing ---------- */

export function NowPlaying({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useT();
  const [rendered, setRendered] = useState(open);
  const [leaving, setLeaving] = useState(false);
  const currentId = usePlayer((s) => s.currentId);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const error = usePlayer((s) => s.error);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const source = usePlayer((s) => s.source);
  const sourceId = usePlayer((s) => s.sourceId);
  const version = usePlayer((s) => s.trackVersion);
  const volume = usePlayer((s) => s.volume);
  const muted = usePlayer((s) => s.muted);
  const sleep = usePlayer((s) => s.sleep);
  const cache = store.useStore((s) => s.trackCache);
  const liked = store.useStore((s) => (currentId ? s.likes.includes(currentId) : false));
  const pinned = store.useStore((s) => (currentId ? s.pinned.includes(currentId) : false));
  const playlistsLen = store.useStore((s) => s.playlists.length);
  const [pinBusy, setPinBusy] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const [queueSnap, setQueueSnap] = useState<'half' | 'full' | 'closed'>('closed');
  const [sleepLeft, setSleepLeft] = useState('');
  const npRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const track = useMemo(() => store.resolveTrack(currentId), [currentId, cache]);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (open) {
      setRendered(true);
      setLeaving(false);
    } else if (rendered) {
      setLeaving(true);
      const tm = setTimeout(() => {
        setRendered(false);
        setLeaving(false);
      }, 330);
      return () => clearTimeout(tm);
    }
  }, [open, rendered]);

  useEffect(() => {
    if (!open) {
      setQueueOpen(false);
      setQueueSnap('closed');
    }
  }, [open]);

  /* dialog behaviour: lock scroll, focus, escape, focus trap */
  useEffect(() => {
    if (!open || !rendered) return;
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const tm = setTimeout(() => closeBtnRef.current?.focus({ preventScroll: true }), 80);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (queueOpen) {
          setQueueOpen(false);
          setQueueSnap('closed');
        } else onCloseRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const root = npRef.current;
      if (!root) return;
      const items = [...root.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null && !el.closest('.queue:not(.is-open)'),
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      clearTimeout(tm);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    };
  }, [open, rendered, queueOpen]);

  /* sleep timer countdown text */
  useEffect(() => {
    if (!sleep || sleep.mode !== 'time') {
      setSleepLeft('');
      return;
    }
    const update = () => {
      const left = Math.max(0, Math.round((sleep.endsAt - Date.now()) / 1000));
      const m = Math.floor(left / 60);
      const s = left % 60;
      setSleepLeft(`${m}:${String(s).padStart(2, '0')}`);
    };
    update();
    const id = setInterval(update, 500);
    return () => clearInterval(id);
  }, [sleep]);

  const requestClose = useCallback(() => onCloseRef.current(), []);
  const bindHeaderDrag = useDragHandle(npRef, requestClose, open);

  const src = sourceParts(source, sourceId, lang);

  if (!rendered || !track) return null;

  const lic = track.license;
  const artistSlug = slugify(track.artist);
  const words = track.title.split(/\s+/).filter(Boolean).slice(0, 14);

  return (
    <div className={`np-layer ${leaving || !open ? 'is-leaving' : ''}`}>
      <div
        className="np"
        ref={npRef}
        role="dialog"
        aria-modal="true"
        aria-label={`${t('playerKinetic')}: ${track.title} — ${track.artist}`}
      >
        <div className="np-glow" aria-hidden="true" style={{ ['--g1' as string]: artPalette(track.albumId)[0], ['--g2' as string]: artPalette(track.albumId)[1] }} />
        <header className="np-head" ref={bindHeaderDrag}>
          <span className="np-grab" aria-hidden="true">
            <span />
          </span>
          <button type="button" className="icon-btn np-close" ref={closeBtnRef} onClick={requestClose} aria-label={t('close')}>
            <Icon name="chevronDown" size={26} />
          </button>
          <div className="np-source">
            <span>{t('playerPlayingFrom')}</span>
            <strong>{src.kind ? `${src.kind}: ${src.name}` : src.name}</strong>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              setQueueOpen(true);
              setQueueSnap('half');
            }}
            aria-label={t('playerQueue')}
          >
            <Icon name="queue" size={22} />
          </button>
        </header>

        <div className="np-body">
          <button type="button" className="np-art" onClick={() => player.toggle()} aria-label={playing ? t('pause') : t('play')} tabIndex={-1}>
            <span key={`art-${track.id}`} className="np-art-inner">
              <Art seed={track.albumId} palette={artPalette(track.albumId)} cover={track.cover} variant="orb" eager radius={30} />
            </span>
          </button>

          <div className="np-info" key={`info-${track.id}-${version}`}>
            <h1 className="np-title" aria-label={track.title}>
              {words.map((w, i) => (
                <span className="np-word" key={`${w}-${i}`} style={{ ['--i' as string]: i } as CSSProperties} aria-hidden="true">
                  {w}
                </span>
              ))}
            </h1>
            <div className="np-byline">
              <Link to={`/artist/${artistSlug}`} className="np-artist" onClick={requestClose}>
                {track.artist}
              </Link>
              <a className="np-licence" href={lic.url} target="_blank" rel="noopener noreferrer" title={lic.name}>
                {lic.code}
                <Icon name="external" size={13} />
              </a>
            </div>
          </div>

          {error && (
            <div className="np-error" role="alert">
              <span>{t('playerError')}</span>
              <button type="button" className="chip-btn" onClick={() => player.retry()}>
                {t('playerRetry')}
              </button>
            </div>
          )}

          <Scrubber trackId={track.id} />

          <div className="np-controls">
            <button type="button" className={`icon-btn np-ctl ${shuffle ? 'is-on' : ''}`} onClick={() => player.toggleShuffle()} aria-label={t('playerShuffle')} aria-pressed={shuffle}>
              <Icon name="shuffle" size={22} />
            </button>
            <button type="button" className="icon-btn np-ctl np-skip" onClick={() => player.prev()} aria-label={t('playerPrev')}>
              <Icon name="prev" size={30} />
            </button>
            <button type="button" className="np-play" onClick={() => player.toggle()} aria-label={playing ? t('pause') : t('play')}>
              {buffering ? (
                <span className="spinner" aria-hidden="true" />
              ) : (
                <Icon name={playing ? 'pause' : 'play'} size={34} />
              )}
            </button>
            <button type="button" className="icon-btn np-ctl np-skip" onClick={() => player.next()} aria-label={t('playerNext')}>
              <Icon name="next" size={30} />
            </button>
            <button
              type="button"
              className={`icon-btn np-ctl ${repeat !== 'off' ? 'is-on' : ''}`}
              onClick={() => player.cycleRepeat()}
              aria-label={`${t('playerRepeat')}: ${t(repeat === 'off' ? 'repeatOff' : repeat === 'all' ? 'repeatAll' : 'repeatOne')}`}
              aria-pressed={repeat !== 'off'}
            >
              <Icon name={repeat === 'one' ? 'repeatOne' : 'repeat'} size={22} />
            </button>
          </div>

          <div className="np-secondary">
            <button type="button" className={`icon-btn np-mini ${liked ? 'is-liked' : ''}`} onClick={() => toggleLikeWithToast(track)} aria-label={liked ? t('playerUnlike') : t('playerLike')} aria-pressed={liked}>
              <Icon name="heart" size={22} filled={liked} />
            </button>
            <button
              type="button"
              className={`icon-btn np-mini ${pinned ? 'is-on' : ''}`}
              disabled={pinBusy}
              onClick={async () => {
                setPinBusy(true);
                await togglePin(track);
                setPinBusy(false);
              }}
              aria-label={pinned ? t('playerUnpin') : t('playerPin')}
              aria-pressed={pinned}
            >
              {pinBusy ? <span className="spinner spinner-sm" aria-hidden="true" /> : <Icon name="download" size={22} />}
            </button>
            <button type="button" className={`np-sleep chip-btn ${sleep ? 'is-on' : ''}`} onClick={() => openOverlay({ kind: 'sleep' })} aria-label={t('playerSleep')}>
              <Icon name="moon" size={18} />
              <span>{sleep ? (sleep.mode === 'track' ? t('playerSleepEnd') : sleepLeft || '…') : t('playerSleep')}</span>
            </button>
            <div className="np-volume">
              <button type="button" className="icon-btn np-mini" onClick={() => player.toggleMute()} aria-label={muted ? t('playerUnmute') : t('playerMute')} aria-pressed={muted}>
                <Icon name={muted || volume === 0 ? 'volumeX' : 'volume'} size={21} />
              </button>
              <input
                type="range"
                className="vol-range"
                min={0}
                max={1}
                step={0.02}
                value={muted ? 0 : volume}
                onChange={(e) => player.setVolume(parseFloat(e.target.value))}
                aria-label={t('playerVolume')}
              />
            </div>
          </div>

          <p className="np-credit">
            <a href={track.sourceUrl} target="_blank" rel="noopener noreferrer">
              {track.album} · Internet Archive
            </a>
            <span aria-hidden="true"> · </span>
            <button type="button" className="link-btn" onClick={() => openOverlay({ kind: 'addToPlaylist', track })}>
              {t('menuAddPlaylist')}
            </button>
            {playlistsLen === 0 && <span className="sr-only">0 playlists</span>}
          </p>
        </div>

        <QueueDrawer
          queueOpen={queueOpen}
          snap={queueSnap}
          setSnap={setQueueSnap}
          onClosed={() => {
            setQueueSnap('closed');
            setQueueOpen(false);
          }}
          npRef={npRef}
        />
      </div>
    </div>
  );
}

export function formatLongDate(ts: number, lang: Lang): string {
  try {
    return new Intl.DateTimeFormat(locale(lang), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(ts));
  } catch {
    return new Date(ts).toDateString();
  }
}
