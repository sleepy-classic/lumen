import { useEffect, useMemo, useRef } from 'react';
import { mountHomeScreen, type HomeView } from '../features/design/home.ts';
import { mountWidgetBoard, type WidgetBoard } from '../features/design/widgets.ts';
import { getDesignArea, setActiveBoard, useDesignVersion } from '../lib/design';
import { buildDesignData } from '../lib/design-data';
import { syncDesignBoard } from '../lib/design-events';
import { useT } from '../lib/i18n';
import * as library from '../lib/library';
import { player, usePlayer } from '../lib/player';
import * as store from '../lib/store';

/* Home is the design area's home screen: five reorderable shelves built from
   the real catalog and library, plus the twelve glass widgets. Playback,
   sleeps, shuffle and navigation are driven by the lumen:* events wired in
   design-events.ts; the shell's player remains the only player. */

export function Home() {
  const { t } = useT();
  const version = library.useLibraryVersion();
  const cache = store.useStore((s) => s.trackCache);
  const designVersion = useDesignVersion();
  const snap = usePlayer((s) => s);
  const homeRef = useRef<HTMLDivElement>(null);
  const widgetsRef = useRef<HTMLDivElement>(null);

  const data = useMemo(() => buildDesignData(), [version, cache, designVersion]);

  /* Home shelves: remount when the adapted data changes (library or language). */
  useEffect(() => {
    const el = homeRef.current;
    if (!el) return;
    const view: HomeView = mountHomeScreen(el, getDesignArea(), data);
    return () => view.destroy();
  }, [data]);

  /* Widget board: keep one live board registered for lumen:* events. */
  useEffect(() => {
    const el = widgetsRef.current;
    if (!el) return;
    const current = player.getSnapshot();
    const bootTrack = current.currentId && data.tracks[current.currentId] ? current.currentId : data.songOfDayId;
    const dur = player.getDuration() || data.tracks[bootTrack]?.duration || 1;
    const board: WidgetBoard = mountWidgetBoard(el, getDesignArea(), {
      data,
      player: {
        trackId: bootTrack,
        playing: current.playing,
        progress: current.currentId && data.tracks[current.currentId] ? Math.max(0, Math.min(1, player.getPosition() / dur)) : 0,
        liked: library.isLiked(current.currentId ?? bootTrack),
      },
    });
    setActiveBoard(board);
    syncDesignBoard();
    return () => {
      setActiveBoard(null);
      board.destroy();
    };
  }, [data]);

  /* Feed the authoritative player state into the widgets when tracks or play state change. */
  useEffect(() => {
    syncDesignBoard();
  }, [snap, data, version]);

  /* Smooth progress ticks for the now-playing and lock-screen widgets. */
  useEffect(() => {
    const timer = window.setInterval(syncDesignBoard, 1000);
    return () => window.clearInterval(timer);
  }, [data, version]);

  return (
    <div className="page page-home design-home">
      <div ref={homeRef} />
      <section className="section home-widgets" aria-labelledby="home-widgets-title">
        <div className="section-head">
          <div>
            <h2 className="section-title" id="home-widgets-title">
              {t('designWidgetsTitle')}
            </h2>
            <p className="section-sub">{t('designWidgetsSub')}</p>
          </div>
        </div>
        <div ref={widgetsRef} />
      </section>
    </div>
  );
}
