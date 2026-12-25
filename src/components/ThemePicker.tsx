import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { Icon } from './Icon';
import { translate } from '../lib/i18n';
import { getDesignArea, useDesignVersion } from '../lib/design';
import { floorRatio, formatRatio, normalizeHex } from '../features/design/contrast.ts';
import { FONT_SCALES, MODES, THEMES, getTheme, resolveTheme, themeContrast } from '../features/design/themes.ts';
import type { Mode, ResolvedTheme } from '../features/design/types.ts';
import type { MessageKey } from '../features/design/i18n.ts';

/* Prism appearance editor. React-driven, subscribes to the design area, and
   keeps every live control on the same design-area contract as before:
   data-theme-id, data-mode, data-font-scale, data-switch, data-lang,
   data-accent-form, data-accent-hex, data-accent-reset and data-pass. */

const themeAccent = (themeId: string, mode: Mode): string => resolveTheme({ themeId, mode, customAccent: null }).accent;

function Swatch({ c, label }: { c: ResolvedTheme; label: string }) {
  const style = {
    '--sw-bg': c.bg,
    '--sw-surface': c.surface,
    '--sw-strong': c.surfaceStrong,
    '--sw-text': c.text,
    '--sw-muted': c.textMuted,
    '--sw-accent': c.accent,
    '--sw-a1': c.aura[0],
    '--sw-a2': c.aura[1],
    '--sw-a3': c.aura[2],
  } as CSSProperties;
  return (
    <span className="picker-swatch" role="img" aria-label={label} style={style}>
      <span className="picker-swatch-blob is-a" aria-hidden="true" />
      <span className="picker-swatch-blob is-b" aria-hidden="true" />
      <span className="picker-swatch-blob is-c" aria-hidden="true" />
      <span className="picker-swatch-glass" aria-hidden="true">
        <span className="picker-swatch-line is-strong" />
        <span className="picker-swatch-line" />
        <span className="picker-swatch-controls">
          <span className="picker-swatch-pill" />
          <span className="picker-swatch-dot" />
          <span className="picker-swatch-dot is-soft" />
        </span>
      </span>
    </span>
  );
}

export function ThemePicker() {
  const area = getDesignArea();
  useDesignVersion();
  const t = area.t;
  const s = area.settings;
  const lang = area.language;
  const report = area.report;
  const [hexDraft, setHexDraft] = useState(s.customAccent ?? themeAccent(s.themeId, s.mode));
  const [hexError, setHexError] = useState(false);
  const [pendingTheme, setPendingTheme] = useState<string | null>(null);
  const themeRaf = useRef(0);

  const cancelPendingTheme = () => {
    cancelAnimationFrame(themeRaf.current);
    themeRaf.current = 0;
  };
  useEffect(() => cancelPendingTheme, []);

  useEffect(() => {
    setHexDraft(s.customAccent ?? themeAccent(s.themeId, s.mode));
    setHexError(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.customAccent, s.themeId, s.mode]);

  const modeName = (mode: Mode) => t(mode === 'dark' ? 'panel.mode.dark' : 'panel.mode.light');
  const colorValue = normalizeHex(hexDraft) ?? area.resolved.accent;
  const accentNote = s.customAccent
    ? t('panel.accentUsing', { hex: s.customAccent })
    : t('panel.accentUsingTheme', { theme: t(getTheme(s.themeId)?.nameKey ?? 'theme.solar') });
  const summary = report.passes
    ? t('panel.contrastPass', { ratio: formatRatio(report.bodyRatio, lang, 2) })
    : t('panel.contrastFail', { ratio: formatRatio(report.bodyRatio, lang, 2) });
  const hapticsSupported = area.supportsHaptics();
  const reduced = area.prefersReducedMotion();

  const selectTheme = (id: string) => {
    /* Move the selection ring on the first paint, then swap the 33 theme tokens
       on the next frame. On slow CPUs a full token repaint then never blocks the
       tap's own paint, and the choice still lands two frames later. */
    cancelPendingTheme();
    setPendingTheme(id);
    const apply = () => {
      themeRaf.current = 0;
      const res = area.update({ themeId: id });
      setPendingTheme(null);
      if (!res.applied) {
        area.announce(t('panel.refused', { theme: t(getTheme(id)?.nameKey ?? 'theme.solar') }));
        return;
      }
      area.pulse('press');
      area.announce(t('panel.themeChanged', { theme: t(getTheme(id)?.nameKey ?? 'theme.solar'), mode: modeName(area.settings.mode) }));
    };
    themeRaf.current = requestAnimationFrame(() => {
      themeRaf.current = requestAnimationFrame(apply);
    });
  };

  const selectMode = (mode: Mode) => {
    area.update({ mode });
    area.pulse('press');
    area.announce(t('panel.modeChanged', { mode: modeName(mode) }));
  };

  const submitAccent = (e: React.FormEvent) => {
    e.preventDefault();
    const hex = normalizeHex(hexDraft);
    if (!hex) {
      setHexError(true);
      requestAnimationFrame(() => document.querySelector<HTMLInputElement>('[data-accent-hex]')?.focus());
      return;
    }
    setHexError(false);
    const res = area.update({ customAccent: hex });
    if (res.applied) {
      area.pulse('press');
      area.announce(t('panel.accentChanged', { hex }));
    }
  };

  return (
    <section className="theme-picker glass glass-3" id="theme-picker" data-testid="theme-picker" aria-labelledby="theme-picker-title">
      <header className="picker-head">
        <span className="eyebrow">{t('panel.appearance')}</span>
        <h2 className="picker-title" id="theme-picker-title">{translate(lang, 'settingsThemePicker')}</h2>
        <p className="picker-sub">{t('panel.sub')}</p>
      </header>

      <div className="picker-block">
        <span className="picker-label" id="picker-mode-label">{t('panel.modeGroup')}</span>
        <div className="seg seg-glass" role="group" aria-labelledby="picker-mode-label">
          {MODES.map((mode) => {
            const on = s.mode === mode;
            return (
              <button key={mode} type="button" className={`seg-btn ${on ? 'is-on' : ''}`} data-mode={mode} aria-pressed={on} onClick={() => selectMode(mode)}>
                <Icon name={mode === 'dark' ? 'moon' : 'sparkles'} size={17} />
                <span>{modeName(mode)}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="picker-block">
        <span className="picker-label">{t('panel.themeGroup')}</span>
        <div className="picker-themes" role="group" aria-label={t('panel.themeGroup')}>
          {THEMES.map((def, idx) => {
            const name = t(def.nameKey);
            const candidate = resolveTheme({ themeId: def.id, mode: s.mode, customAccent: s.customAccent });
            const status = themeContrast(candidate);
            const selected = (pendingTheme ?? s.themeId) === def.id;
            const ratio = formatRatio(floorRatio(status.bodyRatio, 1), lang, 1);
            const badge = status.passes ? t('panel.passBadge', { ratio }) : t('panel.failBadge', { ratio });
            const badgeLabel = status.passes ? t('panel.passLabel', { ratio }) : t('panel.failLabel', { ratio });
            return (
              <button
                key={def.id}
                type="button"
                className={`picker-theme ${selected ? 'is-selected' : ''} ${status.passes ? '' : 'is-fail'}`}
                data-theme-id={def.id}
                aria-pressed={selected}
                disabled={!status.passes}
                onClick={() => selectTheme(def.id)}
                style={{ ['--i' as string]: idx }}
              >
                <Swatch c={candidate} label={t('panel.swatchLabel', { theme: name, mode: modeName(s.mode) })} />
                <span className="picker-theme-row">
                  <span className="picker-theme-name">{name}</span>
                  {selected && (
                    <span className="picker-theme-check" aria-hidden="true">
                      <Icon name="check" size={13} strokeWidth={2.4} />
                    </span>
                  )}
                  <span className="picker-theme-badge" data-pass={status.passes} aria-label={badgeLabel}>
                    {badge}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="picker-block">
        <span className="picker-label">{t('panel.customAccent')}</span>
        <form className="picker-accent" data-accent-form noValidate onSubmit={submitAccent}>
          <div className="picker-accent-row">
            <label className="picker-color" style={{ ['--pick' as string]: colorValue }}>
              <span className="sr-only">{t('panel.accentPick')}</span>
              <input
                type="color"
                name="lumen-accent-color"
                data-accent-color
                value={colorValue}
                aria-label={t('panel.accentPick')}
                onChange={(e) => {
                  const hex = normalizeHex(e.target.value);
                  if (!hex) return;
                  setHexDraft(hex);
                  setHexError(false);
                  const res = area.update({ customAccent: hex });
                  if (res.applied) {
                    area.pulse('press');
                    area.announce(t('panel.accentChanged', { hex }));
                  }
                }}
              />
            </label>
            <input
              type="text"
              className="input picker-hex"
              name="lumen-accent-hex"
              data-accent-hex
              value={hexDraft}
              maxLength={7}
              spellCheck={false}
              autoComplete="off"
              autoCapitalize="off"
              aria-label={t('panel.accentHex')}
              aria-describedby={`picker-accent-hint${hexError ? ' picker-accent-error' : ''}`}
              aria-invalid={hexError}
              placeholder="#FF6B3D"
              onChange={(e) => {
                setHexDraft(e.target.value);
                if (hexError && normalizeHex(e.target.value)) setHexError(false);
              }}
            />
            <button type="submit" className="btn btn-primary btn-sm">{t('panel.accentApply')}</button>
            <button
              type="button"
              className="btn btn-quiet btn-sm"
              data-accent-reset
              disabled={!s.customAccent}
              onClick={() => {
                setHexDraft(themeAccent(s.themeId, s.mode));
                setHexError(false);
                area.update({ customAccent: null });
                area.pulse('tap');
                area.announce(t('panel.accentResetDone'));
              }}
            >
              {t('panel.accentReset')}
            </button>
          </div>
          <p className="picker-hint" id="picker-accent-hint">{t('panel.accentHint')}</p>
          {hexError && <p className="picker-error" id="picker-accent-error" role="alert">{translate(lang, 'settingsAccentInvalid')}</p>}
          <p className="picker-note" data-accent-note>
            <Icon name="palette" size={15} />
            <span>{accentNote}</span>
          </p>
        </form>
      </div>

      <div className="picker-two">
        <div className="picker-block">
          <span className="picker-label">{translate(lang, 'settingsTextSize')}</span>
          <div className="picker-sizes" role="group" aria-label={t('panel.textSize')}>
            {FONT_SCALES.map((scale) => {
              const pct = Math.round(scale * 100);
              const on = Math.abs(scale - s.fontScale) < 0.001;
              return (
                <button
                  key={scale}
                  type="button"
                  className={`picker-size ${on ? 'is-on' : ''}`}
                  data-font-scale={scale}
                  aria-pressed={on}
                  aria-label={t('panel.textSizeOption', { percent: pct })}
                  onClick={() => {
                    area.update({ fontScale: scale });
                    area.pulse('tap');
                  }}
                >
                  <span className="picker-size-sample" aria-hidden="true">Aa</span>
                  <span className="picker-size-pct" aria-hidden="true">{pct}%</span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="picker-block">
          <span className="picker-label">{t('panel.language')}</span>
          <div className="seg seg-glass" role="group" aria-label={t('panel.language')}>
            {(['en', 'de'] as const).map((l) => {
              const on = s.language === l;
              return (
                <button
                  key={l}
                  type="button"
                  className={`seg-btn ${on ? 'is-on' : ''}`}
                  data-lang={l}
                  aria-pressed={on}
                  onClick={() => {
                    area.update({ language: l });
                    area.pulse('tap');
                    area.announce(t('panel.langChanged'));
                  }}
                >
                  <span lang={l} translate="no">{l === 'en' ? 'English' : 'Deutsch'}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="picker-switches">
        <button
          type="button"
          className="picker-switch"
          role="switch"
          data-switch="smooth"
          aria-checked={s.smoothMotion}
          onClick={() => {
            const next = !s.smoothMotion;
            area.update({ smoothMotion: next });
            area.pulse('tap');
            area.announce(t(next ? 'panel.on' : 'panel.off'));
          }}
        >
          <span className="picker-switch-text">
            <span className="picker-switch-label">{t('panel.smooth')}</span>
            <span className="picker-switch-desc">{t('panel.smoothDesc')}</span>
          </span>
          <span className="switch" aria-hidden="true"><span /></span>
        </button>
        <button
          type="button"
          className="picker-switch"
          role="switch"
          data-switch="haptics"
          aria-checked={s.haptics && hapticsSupported}
          disabled={!hapticsSupported}
          onClick={() => {
            const next = !s.haptics;
            area.update({ haptics: next });
            if (next) area.pulse('tap');
          }}
        >
          <span className="picker-switch-text">
            <span className="picker-switch-label">{t('panel.haptics')}</span>
            <span className="picker-switch-desc">{hapticsSupported ? t('panel.hapticsDesc') : t('panel.hapticsUnsupported')}</span>
          </span>
          <span className="switch" aria-hidden="true"><span /></span>
        </button>
      </div>

      {reduced && (
        <p className="picker-note" role="note">
          <Icon name="moon" size={15} />
          <span>{t('panel.reducedMotionNote')}</span>
        </p>
      )}

      <div className="picker-contrast" data-pass={report.passes}>
        <div className="picker-contrast-head">
          <span className="picker-label">{t('panel.contrast')}</span>
          <span className="picker-contrast-need" translate="no">WCAG AA · 4.5:1</span>
        </div>
        <p className="lu-contrast__summary picker-contrast-summary" role="status" data-pass={report.passes}>
          <span className="picker-contrast-mark" aria-hidden="true">
            <Icon name={report.passes ? 'check' : 'close'} size={14} strokeWidth={2.4} />
          </span>
          <span>{summary}</span>
        </p>
        <ul className="picker-contrast-list">
          {report.checks.map((c) => (
            <li key={c.id} className="lu-contrast__row picker-contrast-row" data-pass={c.passes}>
              <span className="picker-contrast-label">{t(`contrast.${c.id}` as MessageKey)}</span>
              <span className="picker-contrast-ratio">{formatRatio(c.ratio, lang, 2)}</span>
              <span className="picker-contrast-mark" aria-hidden="true">
                <Icon name={c.passes ? 'check' : 'close'} size={12} strokeWidth={2.4} />
              </span>
              <span className="sr-only">{t(c.passes ? 'panel.pass' : 'panel.fail')}</span>
            </li>
          ))}
        </ul>
        <p className="picker-saved"><Icon name="check" size={14} /><span>{t('panel.saved')}</span></p>
      </div>
    </section>
  );
}
