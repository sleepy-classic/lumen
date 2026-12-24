import { Glyph } from './Glyphs';
import { TARGET_LANGS, translateNote } from './translate';
import type { LyricsController } from './useLyricsController';
import { formatTime, COUNT_IN_BEATS } from './sync';
import type { LyricsLoadState } from './types';

/** Loading, empty, instrumental and error states. Never shows invented lyrics. */
export function LyricsStatus({ load, ctrl, onRetry }: { load: LyricsLoadState; ctrl: LyricsController; onRetry?: () => void }) {
  const { t } = ctrl;
  if (load.status === 'idle' || load.status === 'loading') {
    return (
      <div className="ly-state" role="status" aria-live="polite">
        <span className="ly-state-icon is-spin">
          <Glyph name="note" size={26} />
        </span>
        <p className="ly-state-title">{t('lyricsLoading')}</p>
        <p className="ly-state-body">{t('lyricsLoadingBody')}</p>
      </div>
    );
  }
  if (load.status === 'error') {
    return (
      <div className="ly-state" role="alert">
        <span className="ly-state-icon">
          <Glyph name="off" size={26} />
        </span>
        <p className="ly-state-title">{t('lyricsErrorTitle')}</p>
        <p className="ly-state-body">{load.kind === 'rate-limited' ? t('lyricsRateLimitedBody') : t('lyricsErrorBody')}</p>
        <button type="button" className="ly-retry" onClick={onRetry || ctrl.retry}>
          <Glyph name="retry" size={18} />
          <span>{t('lyricsRetry')}</span>
        </button>
      </div>
    );
  }
  const doc = load.doc;
  if (doc.kind === 'instrumental') {
    return (
      <div className="ly-state">
        <span className="ly-state-icon">
          <Glyph name="note" size={26} />
        </span>
        <p className="ly-state-title">{t('lyricsInstrumentalTitle')}</p>
        <p className="ly-state-body">{t('lyricsInstrumentalBody')}</p>
      </div>
    );
  }
  if (doc.kind === 'none') {
    return (
      <div className="ly-state">
        <span className="ly-state-icon">
          <Glyph name="note" size={26} />
        </span>
        <p className="ly-state-title">{t('lyricsEmptyTitle')}</p>
        <p className="ly-state-body">{t('lyricsEmptyBody')}</p>
      </div>
    );
  }
  return null;
}

/** Karaoke controls: hide next line, count-in, honest backing-volume note. */
export function KaraokeControls({ ctrl }: { ctrl: LyricsController }) {
  const { t, doc, karaoke, prefs } = ctrl;
  if (!doc) return null;
  const canKaraoke = doc.synced;
  return (
    <div className="ly-karaoke">
      <div className="ly-chip-row">
        <button
          type="button"
          className={`ly-chip ${karaoke ? 'is-on' : ''}`}
          aria-pressed={karaoke}
          disabled={!canKaraoke}
          onClick={ctrl.toggleKaraoke}
        >
          <Glyph name="mic" size={18} />
          <span>{karaoke ? t('lyricsKaraokeOn') : t('lyricsKaraoke')}</span>
        </button>
        {canKaraoke ? (
          <button type="button" className="ly-chip" onClick={ctrl.startCountIn} disabled={!karaoke}>
            <Glyph name={ctrl.countIn?.active ? 'pause' : 'play'} size={16} />
            <span>{t('lyricsStartCountIn')}</span>
          </button>
        ) : null}
      </div>
      {!canKaraoke ? <p className="ly-note">{t('lyricsKaraokeNeedsSync')}</p> : null}
      {karaoke && canKaraoke ? (
        <>
          <label className="ly-toggle">
            <input type="checkbox" checked={prefs.hideNext} onChange={(e) => ctrl.setHideNext(e.target.checked)} />
            <span>{t('lyricsHideNext')}</span>
          </label>
          <div className="ly-range-row">
            <label className="ly-range-label" htmlFor="ly-backing-range">
              {t('lyricsBacking')} <span>{t('lyricsBackingValue', { n: Math.round(prefs.backing * 100) })}</span>
            </label>
            <input
              id="ly-backing-range"
              className="ly-range"
              type="range"
              min={0}
              max={100}
              step={5}
              value={Math.round(prefs.backing * 100)}
              onChange={(e) => ctrl.setBacking(Number(e.target.value) / 100)}
            />
          </div>
          <p className="ly-note ly-note-honest">{t('lyricsKaraokeNote')}</p>
        </>
      ) : null}
    </div>
  );
}

/** Translation picker with an honest machine-translation note. */
export function TranslateControls({ ctrl }: { ctrl: LyricsController }) {
  const { t, doc, trans, target, lang } = ctrl;
  if (!doc || !(doc.kind === 'synced' || doc.kind === 'plain')) return null;
  const active = Boolean(target);
  return (
    <div className="ly-translate">
      <div className="ly-translate-row">
        <label className="ly-select-label" htmlFor="ly-target-select">
          {t('lyricsTranslateLabel')}
        </label>
        <select
          id="ly-target-select"
          className="ly-select"
          value={target || ''}
          onChange={(e) => ctrl.setTarget(e.target.value || null)}
        >
          <option value="">{t('lyricsTranslateOff')}</option>
          {TARGET_LANGS.map((l) => (
            <option key={l.code} value={l.code}>
              {l.label}
            </option>
          ))}
        </select>
      </div>
      {active ? (
        <p className="ly-note" role="status" aria-live="polite">
          {trans.status === 'loading' ? t('lyricsTranslating') : null}
          {trans.status === 'ready' || trans.status === 'partial' || trans.status === 'error' || trans.status === 'quota'
            ? translateNote(lang)
            : null}
          {trans.status === 'error' ? ` ${t('lyricsTranslateError')}` : ''}
          {trans.status === 'quota' ? ` ${t('lyricsTranslateQuota')}` : ''}
          {trans.status === 'partial' ? ` ${t('lyricsTranslatePartial', { n: 80 })}` : ''}
        </p>
      ) : null}
    </div>
  );
}

/** Count-in overlay: four beats at 90 BPM before playback starts. */
export function CountInOverlay({ ctrl }: { ctrl: LyricsController }) {
  const { countIn, t } = ctrl;
  if (!countIn?.active) return null;
  return (
    <div className="ly-countin" role="status" aria-live="assertive">
      <p className="ly-countin-k">{t('lyricsCountInReady', { beat: countIn.beat, total: countIn.total })}</p>
      <p className="ly-countin-num" key={countIn.beat} aria-hidden="true">
        {countIn.beat}
      </p>
      <div className="ly-countin-dots" aria-hidden="true">
        {Array.from({ length: COUNT_IN_BEATS }, (_, i) => (
          <i key={i} className={i + 1 === countIn.beat ? 'is-on' : i + 1 < countIn.beat ? 'is-done' : ''} />
        ))}
      </div>
    </div>
  );
}

/** Source credit under the lines. */
export function LyricsCredit({ ctrl }: { ctrl: LyricsController }) {
  const { t, doc } = ctrl;
  if (!doc || doc.kind === 'none') return null;
  return (
    <p className="ly-credit">
      <span>{t('lyricsFromLrclib')}</span>
      {doc.providerUrl ? (
        <a href={doc.providerUrl} target="_blank" rel="noopener noreferrer">
          {t('lyricsViewOnLrclib')}
        </a>
      ) : null}
    </p>
  );
}

/** Small progress readout shared by the panel footer and fullscreen footer. */
export function LyricsProgress({ ctrl, duration }: { ctrl: LyricsController; duration: number }) {
  const pos = Math.min(ctrl.position, duration > 0 ? duration : ctrl.position);
  const pct = duration > 0 ? Math.min(100, Math.max(0, (pos / duration) * 100)) : 0;
  return (
    <div className="ly-progress" aria-hidden="true">
      <span className="ly-progress-time">{formatTime(pos)}</span>
      <span className="ly-progress-track">
        <i style={{ width: `${pct}%` }} />
      </span>
      <span className="ly-progress-time">{formatTime(duration)}</span>
    </div>
  );
}

/** Badge text for the panel header. */
export function badgeKey(load: LyricsLoadState): { key: string; cls: string } | null {
  if (load.status !== 'ready') return null;
  if (load.doc.kind === 'synced') return { key: 'lyricsSyncedBadge', cls: 'is-synced' };
  if (load.doc.kind === 'plain') return { key: 'lyricsPlainBadge', cls: 'is-plain' };
  if (load.doc.kind === 'instrumental') return { key: 'lyricsInstrumentalBadge', cls: 'is-none' };
  return { key: 'lyricsNoLyricsBadge', cls: 'is-none' };
}
