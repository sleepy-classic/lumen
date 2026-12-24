import { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Glyph } from './Glyphs';
import { LyricList } from './LyricList';
import { CountInOverlay, KaraokeControls, LyricsProgress, LyricsStatus, TranslateControls } from './LyricsControls';
import { LYRICS_EVENTS } from './events';
import type { LyricsController, LyricsControllerArgs } from './useLyricsController';
import { useLyricsController } from './useLyricsController';

const DISMISS_PX = 96;
const DISMISS_VELOCITY = 0.55;

function rubberband(overshoot: number, dimension = 420): number {
  const c = 0.55;
  return (overshoot * dimension * c) / (dimension + c * Math.abs(overshoot));
}

/** Fullscreen lyrics over the live background. Rendered by LyricsPanel when open. */
export function FullscreenLyricsView({ ctrl, onClose, playing }: { ctrl: LyricsController; onClose: () => void; playing: boolean }) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const { t, track, doc, readable, reducedMotion } = ctrl;

  // Drag down with rubber band, velocity projection, spring back.
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel) return;
    let dragging = false;
    let pid = 0;
    let startY = 0;
    let lastY = 0;
    let lastT = 0;
    let vy = 0;

    const down = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (target.closest('.ly-lines, button, a, input, select, label, [role="slider"]')) return;
      dragging = true;
      pid = e.pointerId;
      startY = e.clientY;
      lastY = startY;
      lastT = performance.now();
      vy = 0;
      try {
        panel.setPointerCapture(pid);
      } catch {
        /* ignore */
      }
      panel.style.transition = 'none';
    };
    const move = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== pid) return;
      const now = performance.now();
      const raw = e.clientY - startY;
      const dy = raw < 0 ? -rubberband(-raw) * 0.45 : raw;
      const dt = Math.max(1, now - lastT);
      vy = 0.7 * vy + 0.3 * ((e.clientY - lastY) / dt);
      lastY = e.clientY;
      lastT = now;
      panel.style.transform = `translate3d(0, ${dy}px, 0)`;
      if (raw > 4) e.preventDefault();
    };
    const up = (e: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      const dy = Math.max(0, e.clientY - startY);
      if (dy + vy * 180 > DISMISS_PX || vy > DISMISS_VELOCITY) {
        panel.style.transition = '';
        panel.style.transform = '';
        closeRef.current();
      } else {
        panel.style.transition = 'transform .42s cubic-bezier(.2,.9,.25,1.06)';
        panel.style.transform = 'translate3d(0, 0, 0)';
        window.setTimeout(() => {
          panel.style.transition = '';
          panel.style.transform = '';
        }, 440);
      }
    };
    const cancel = () => {
      if (!dragging) return;
      dragging = false;
      panel.style.transition = 'transform .3s cubic-bezier(.2,.9,.25,1)';
      panel.style.transform = 'translate3d(0, 0, 0)';
    };
    panel.addEventListener('pointerdown', down);
    panel.addEventListener('pointermove', move);
    panel.addEventListener('pointerup', up);
    panel.addEventListener('pointercancel', cancel);
    return () => {
      panel.removeEventListener('pointerdown', down);
      panel.removeEventListener('pointermove', move);
      panel.removeEventListener('pointerup', up);
      panel.removeEventListener('pointercancel', cancel);
    };
  }, []);

  // Focus trap, Escape, scroll lock and focus restore.
  useEffect(() => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const panel = panelRef.current;
    const focusTimer = window.setTimeout(() => {
      const first = panel?.querySelector<HTMLElement>('[data-autofocus]');
      (first || panel)?.focus({ preventScroll: true });
    }, 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        closeRef.current();
        return;
      }
      if (e.key !== 'Tab' || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKey, true);
      document.body.style.overflow = prevOverflow;
      if (prevFocus && document.contains(prevFocus)) prevFocus.focus({ preventScroll: true });
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div className="ly-fs" role="dialog" aria-modal="true" aria-label={t('lyricsFullscreenTitle')}>
      <div className="ly-fs-scrim" aria-hidden="true" />
      <div className="ly-fs-panel" ref={panelRef} tabIndex={-1}>
        <header className="ly-fs-head">
          <span className="ly-fs-grab" aria-hidden="true" />
          <div className="ly-fs-top">
            <button type="button" className="ly-icon-btn" data-autofocus onClick={() => closeRef.current()} aria-label={t('lyricsClose')}>
              <Glyph name="collapse" size={22} />
            </button>
            <div className="ly-fs-meta">
              <strong>{track?.title || t('lyricsUntitled')}</strong>
              <span>{track?.artist || ''}</span>
            </div>
            <span className="ly-fs-head-space" aria-hidden="true" />
          </div>
        </header>
        <div className="ly-fs-body">
          {readable && doc ? (
            <>
              {doc.kind === 'plain' ? <p className="ly-plain-note">{t('lyricsPlainNote')}</p> : null}
              <LyricList
                doc={doc}
                activeIndex={ctrl.activeIndex}
                trans={ctrl.trans}
                karaoke={ctrl.karaoke}
                prefs={ctrl.prefs}
                variant="full"
                reducedMotion={reducedMotion}
                follow={playing || ctrl.karaoke}
                t={t}
                onSelect={ctrl.seekToLine}
              />
            </>
          ) : (
            <LyricsStatus load={ctrl.load} ctrl={ctrl} />
          )}
          <CountInOverlay ctrl={ctrl} />
        </div>
        <footer className="ly-fs-foot">
          {track ? <LyricsProgress ctrl={ctrl} duration={track.duration} /> : null}
          {readable ? <KaraokeControls ctrl={ctrl} /> : null}
          {readable ? <TranslateControls ctrl={ctrl} /> : null}
          <button type="button" className="ly-fs-back" onClick={() => closeRef.current()}>
            {t('lyricsBackToPlayer')}
          </button>
          <p className="ly-drag-hint">{t('lyricsDragHint')}</p>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

export interface FullscreenLyricsProps extends LyricsControllerArgs {
  open: boolean;
  onClose: () => void;
}

/** Standalone fullscreen lyrics. Mount it when the shell manages its own open state. */
export function FullscreenLyrics(props: FullscreenLyricsProps) {
  const ctrl = useLyricsController(props);
  const closeRef = useRef(props.onClose);
  closeRef.current = props.onClose;
  const wasOpen = useRef(false);
  useEffect(() => {
    if (props.open && !wasOpen.current) {
      wasOpen.current = true;
    } else if (!props.open && wasOpen.current) {
      wasOpen.current = false;
      window.dispatchEvent(new CustomEvent(LYRICS_EVENTS.close));
    }
  }, [props.open]);
  if (!props.open) return null;
  const close = () => {
    closeRef.current();
    window.dispatchEvent(new CustomEvent(LYRICS_EVENTS.close));
  };
  return <FullscreenLyricsView ctrl={ctrl} onClose={close} playing={props.playing} />;
}
