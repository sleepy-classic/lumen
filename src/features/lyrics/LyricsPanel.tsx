import { useCallback, useEffect, useState } from 'react';
import { Glyph } from './Glyphs';
import { LyricList } from './LyricList';
import { CountInOverlay, KaraokeControls, LyricsCredit, LyricsProgress, LyricsStatus, TranslateControls, badgeKey } from './LyricsControls';
import { LYRICS_EVENTS } from './events';
import { FullscreenLyricsView } from './FullscreenLyrics';
import type { LyricsControllerArgs } from './useLyricsController';
import { useLyricsController } from './useLyricsController';

export interface LyricsPanelProps extends LyricsControllerArgs {
  className?: string;
}

/**
 * Inline lyrics panel: synced lines that follow the player, tap a line to seek,
 * karaoke controls, translation, and a button that opens the fullscreen view.
 * It also listens for the window event `lumen:lyrics-open` to open fullscreen.
 */
export function LyricsPanel(props: LyricsPanelProps) {
  const { className, ...args } = props;
  const ctrl = useLyricsController(args);
  const { t, track, doc, readable, load, karaoke, countIn, reducedMotion } = ctrl;
  const [fsOpen, setFsOpen] = useState(false);

  useEffect(() => {
    const onOpen = () => setFsOpen(true);
    window.addEventListener(LYRICS_EVENTS.open, onOpen);
    return () => window.removeEventListener(LYRICS_EVENTS.open, onOpen);
  }, []);

  const closeFs = useCallback(() => {
    setFsOpen(false);
    window.dispatchEvent(new CustomEvent(LYRICS_EVENTS.close));
  }, []);

  // Escape closes fullscreen from the panel side too (the view handles its own keydown).
  const badge = badgeKey(load);
  const title = track?.title || '';
  const artist = track?.artist || '';

  return (
    <section className={`ly-panel glass glass-2 ${className || ''}`.trim()} aria-label={track ? t('lyricsPanelAria', { title, artist }) : t('lyricsTitle')}>
      <header className="ly-head">
        <div className="ly-head-main">
          <h2 className="ly-title">{t('lyricsTitle')}</h2>
          {badge ? <span className={`ly-badge ${badge.cls}`}>{t(badge.key)}</span> : null}
          {countIn?.active ? <span className="ly-badge is-synced">{t('lyricsCountInLabel')}</span> : null}
        </div>
        <button type="button" className="ly-icon-btn" onClick={() => setFsOpen(true)} aria-label={t('lyricsOpenFullscreen')}>
          <Glyph name="expand" size={22} />
        </button>
      </header>

      <div className="ly-body">
        {readable && doc ? (
          <>
            {doc.kind === 'plain' ? <p className="ly-plain-note">{t('lyricsPlainNote')}</p> : null}
            <LyricList
              doc={doc}
              activeIndex={ctrl.activeIndex}
              trans={ctrl.trans}
              karaoke={karaoke}
              prefs={ctrl.prefs}
              variant="panel"
              reducedMotion={reducedMotion}
              follow
              t={t}
              onSelect={ctrl.seekToLine}
            />
            {doc.kind === 'synced' ? <p className="ly-hint">{t('lyricsTapToSeek')}</p> : null}
          </>
        ) : (
          <LyricsStatus load={load} ctrl={ctrl} />
        )}
        <CountInOverlay ctrl={ctrl} />
      </div>

      {readable ? (
        <div className="ly-controls">
          <KaraokeControls ctrl={ctrl} />
          <TranslateControls ctrl={ctrl} />
        </div>
      ) : null}

      <footer className="ly-foot">
        {track && readable ? <LyricsProgress ctrl={ctrl} duration={track.duration} /> : null}
        <LyricsCredit ctrl={ctrl} />
      </footer>

      {fsOpen ? <FullscreenLyricsView ctrl={ctrl} onClose={closeFs} playing={args.playing} /> : null}
    </section>
  );
}
