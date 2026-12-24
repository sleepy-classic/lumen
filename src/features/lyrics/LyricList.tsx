import { useEffect, useRef } from 'react';
import { isNextLineHidden, formatTime } from './sync';
import type { LyricsT } from './strings';
import type { KaraokePrefs, LyricDoc, TranslateState } from './types';

interface LyricListProps {
  doc: LyricDoc;
  activeIndex: number;
  trans: TranslateState;
  karaoke: boolean;
  prefs: KaraokePrefs;
  variant: 'panel' | 'full';
  reducedMotion: boolean;
  follow: boolean;
  t: LyricsT;
  onSelect: (index: number) => void;
}

/** The scrollable line list shared by the panel and the fullscreen view. */
export function LyricList({ doc, activeIndex, trans, karaoke, prefs, variant, reducedMotion, follow, t, onSelect }: LyricListProps) {
  const listRef = useRef<HTMLOListElement>(null);
  const holdUntilRef = useRef(0);
  const synced = doc.synced;
  const transLines = trans.target ? trans.lines : [];

  useEffect(() => {
    if (!follow || !synced) return;
    if (typeof performance !== 'undefined' && performance.now() < holdUntilRef.current) return;
    const el = listRef.current;
    if (!el) return;
    const target = el.querySelector<HTMLElement>(`[data-line="${activeIndex}"]`);
    if (!target) return;
    const top = target.offsetTop - el.clientHeight / 2 + target.offsetHeight / 2;
    el.scrollTo({ top: Math.max(0, top), behavior: reducedMotion ? 'auto' : 'smooth' });
  }, [activeIndex, follow, reducedMotion, synced, doc]);

  const hold = () => {
    holdUntilRef.current = (typeof performance !== 'undefined' ? performance.now() : 0) + 4000;
  };

  return (
    <ol
      ref={listRef}
      className={`ly-lines ly-lines-${variant}`}
      onPointerDown={hold}
      onWheel={hold}
      onTouchMove={hold}
    >
      {doc.lines.map((line, i) => {
        const active = synced && i === activeIndex;
        const past = synced && activeIndex >= 0 && i < activeIndex;
        const hidden = isNextLineHidden(i, activeIndex, prefs, karaoke && synced);
        const tr = !hidden ? transLines[i] : null;
        const cls = [
          'ly-line',
          active ? 'is-active' : '',
          past ? 'is-past' : '',
          hidden ? 'is-hidden' : '',
          synced ? 'is-synced' : 'is-static',
        ]
          .filter(Boolean)
          .join(' ');
        const inner = (
          <>
            {hidden ? (
              <>
                <span className="ly-mask" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
                <span className="ly-sr">{t('lyricsNextHidden')}</span>
              </>
            ) : (
              <>
                <span className="ly-line-text">{line.text}</span>
                {tr ? (
                  <span className="ly-line-trans" lang={trans.target || undefined}>
                    {tr}
                  </span>
                ) : null}
              </>
            )}
          </>
        );
        return (
          <li key={i}>
            {synced ? (
              <button
                type="button"
                className={cls}
                data-line={i}
                data-active={active ? 'true' : undefined}
                aria-current={active ? 'true' : undefined}
                aria-label={t('lyricsLineSeek', { time: formatTime(line.time ?? 0), text: line.text })}
                disabled={hidden}
                tabIndex={hidden ? -1 : undefined}
                onClick={() => onSelect(i)}
              >
                {inner}
              </button>
            ) : (
              <div className={cls} data-line={i}>
                {inner}
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
