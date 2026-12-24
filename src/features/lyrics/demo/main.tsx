import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../styles/app.css';
import '../lyrics.css';
import './demo.css';
import { Glyph } from '../Glyphs';
import { LyricsPanel } from '../LyricsPanel';
import { formatTime } from '../sync';
import type { LyricsLang, LyricsTrack } from '../types';

/* Demo clock: no audio plays on this page. The clock stands in for the shell's
   player: it reports `position` and `playing`, and receives `onSeek`, `onPlay`
   and `onSetVolume`. The lyrics, instrumental flags and translations come from
   live LRCLIB and MyMemory requests. */

interface DemoTrack extends LyricsTrack {
  note: string;
}

const TRACKS: DemoTrack[] = [
  {
    id: 'DWK123:ProleteR - April Showers.mp3',
    title: 'April Showers',
    artist: 'ProleteR',
    album: 'Curses From Past Times',
    duration: 269,
    note: 'Synced lyrics on LRCLIB',
  },
  {
    id: 'DWK123:ProleteR - U Can Get It.mp3',
    title: 'U Can Get It',
    artist: 'ProleteR',
    album: 'Curses From Past Times',
    duration: 259,
    note: 'Synced lyrics on LRCLIB',
  },
  {
    id: 'DWK149:Boogie Belgique - Black Train.mp3',
    title: 'Black Train',
    artist: 'Boogie Belgique',
    album: 'Blueberry Hill',
    duration: 310,
    note: 'LRCLIB marks it instrumental',
  },
  {
    id: 'SCL133:Kai Engel - Waking Stars.mp3',
    title: 'Waking Stars',
    artist: 'Kai Engel',
    album: 'Evening Colors',
    duration: 319,
    note: 'No matching lyrics on LRCLIB',
  },
];

declare global {
  interface Window {
    __lyricsDemo?: {
      tracks: string[];
      seek: (seconds: number) => void;
      play: () => void;
      pause: () => void;
      setTrack: (index: number) => void;
      setLang: (lang: LyricsLang) => void;
      getState: () => { track: number; position: number; playing: boolean; volume: number; lang: LyricsLang };
    };
  }
}

function readParams(): { track: number; lang: LyricsLang; pos: number; playing: boolean } {
  const p = new URLSearchParams(window.location.search);
  const track = Math.max(0, Math.min(TRACKS.length - 1, Number(p.get('track') ?? 0) || 0));
  const lang: LyricsLang = p.get('lang') === 'de' ? 'de' : 'en';
  const pos = Math.max(0, Number(p.get('pos') ?? 0) || 0);
  const playing = p.get('playing') === '1';
  return { track, lang, pos, playing };
}

function Demo() {
  const initial = useMemo(readParams, []);
  const [trackIndex, setTrackIndex] = useState(initial.track);
  const [lang, setLang] = useState<LyricsLang>(initial.lang);
  const [position, setPosition] = useState(initial.pos);
  const [playing, setPlaying] = useState(initial.playing);
  const [volume, setVolume] = useState(1);
  const track = TRACKS[trackIndex];
  const volumeRef = useRef(volume);
  volumeRef.current = volume;

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setPosition((p) => {
        const next = p + 0.1;
        if (next >= track.duration) {
          setPlaying(false);
          return track.duration;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(id);
  }, [playing, track.duration]);

  const seek = useCallback(
    (t: number) => {
      setPosition(Math.max(0, Math.min(track.duration, t)));
    },
    [track.duration],
  );
  const play = useCallback(() => setPlaying(true), []);
  const pause = useCallback(() => setPlaying(false), []);

  const selectTrack = useCallback(
    (i: number) => {
      const idx = Math.max(0, Math.min(TRACKS.length - 1, i));
      setTrackIndex(idx);
      setPosition(0);
      setPlaying(false);
      setVolume(1);
    },
    [],
  );

  useEffect(() => {
    window.__lyricsDemo = {
      tracks: TRACKS.map((t) => `${t.artist} — ${t.title}`),
      seek: (s: number) => seek(s),
      play,
      pause,
      setTrack: selectTrack,
      setLang,
      getState: () => ({ track: trackIndex, position, playing, volume, lang }),
    };
    return () => {
      delete window.__lyricsDemo;
    };
  }, [seek, play, pause, selectTrack, trackIndex, position, playing, volume, lang]);

  const getVolume = useCallback(() => volumeRef.current, []);

  return (
    <div className="demo">
      <div className="demo-light" aria-hidden="true" />
      <header className="demo-top">
        <div className="demo-brand">
          <strong>Lumen · Lyrics</strong>
          <span>Demo clock · no audio on this page</span>
        </div>
        <div className="demo-langs" role="group" aria-label="Language">
          <button type="button" className={`demo-lang ${lang === 'en' ? 'is-on' : ''}`} aria-pressed={lang === 'en'} onClick={() => setLang('en')}>
            EN
          </button>
          <button type="button" className={`demo-lang ${lang === 'de' ? 'is-on' : ''}`} aria-pressed={lang === 'de'} onClick={() => setLang('de')}>
            DE
          </button>
        </div>
      </header>

      <main className="demo-main">
        <div className="demo-player glass glass-2">
          <div className="demo-player-row">
            <button type="button" className="demo-play" onClick={() => (playing ? pause() : play())} aria-label={playing ? 'Pause' : 'Play'}>
              <Glyph name={playing ? 'pause' : 'play'} size={20} />
            </button>
            <select
              className="demo-track"
              aria-label="Demo track"
              value={trackIndex}
              onChange={(e) => selectTrack(Number(e.target.value))}
            >
              {TRACKS.map((t, i) => (
                <option key={t.id} value={i}>
                  {t.artist} — {t.title}
                </option>
              ))}
            </select>
          </div>
          <div className="demo-scrub">
            <span>{formatTime(position)}</span>
            <input
              type="range"
              min={0}
              max={track.duration}
              step={0.5}
              value={Math.min(position, track.duration)}
              aria-label="Demo position"
              onChange={(e) => seek(Number(e.target.value))}
            />
            <span>{formatTime(track.duration)}</span>
          </div>
          <div className="demo-meta">
            <span>{track.note}</span>
            <span>
              Player volume {Math.round(volume * 100)}%
            </span>
          </div>
        </div>

        <div className="demo-panel-wrap">
          <LyricsPanel
            track={track}
            position={position}
            playing={playing}
            lang={lang}
            onSeek={seek}
            onPlay={play}
            onSetVolume={setVolume}
            getVolume={getVolume}
          />
        </div>
      </main>
    </div>
  );
}

createRoot(document.getElementById('root') as HTMLElement).render(<Demo />);
