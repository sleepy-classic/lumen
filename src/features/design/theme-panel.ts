/**
 * Theme panel: dark/light mode, five themes with preview swatches, a custom
 * accent colour, text size, smooth-motion switch, haptics switch, language
 * and the live contrast gate (every theme must reach 4.5:1 for body text).
 */

import { floorRatio, formatRatio, normalizeHex } from './contrast.ts';
import type { DesignArea } from './controller.ts';
import { activeFocusKey, escapeHtml as esc, qs, restoreFocus } from './dom.ts';
import { icon } from './icons.ts';
import { FONT_SCALES, MODES, THEMES, getTheme, resolveTheme, themeContrast } from './themes.ts';
import type { MessageKey } from './i18n.ts';
import type { Mode, ResolvedTheme } from './types.ts';

export interface ThemePanelView {
  destroy(): void;
}

function themeAccent(themeId: string, mode: Mode): string {
  return resolveTheme({ themeId, mode, customAccent: null }).accent;
}

function swatchHtml(candidate: ResolvedTheme, label: string): string {
  const style = [
    `--sw-bg:${candidate.bg}`,
    `--sw-a1:${candidate.aura[0]}`,
    `--sw-a2:${candidate.aura[1]}`,
    `--sw-a3:${candidate.aura[2]}`,
    `--sw-text:${candidate.text}`,
    `--sw-muted:${candidate.textMuted}`,
    `--sw-accent:${candidate.accent}`,
    `--sw-surface:${candidate.surface}`,
    `--sw-strong:${candidate.surfaceStrong}`,
  ].join(';');
  return `<span class="lu-swatch" role="img" aria-label="${esc(label)}" style="${style}">
    <span class="lu-swatch__glass" aria-hidden="true">
      <span class="lu-swatch__line lu-swatch__line--strong"></span>
      <span class="lu-swatch__line"></span>
      <span class="lu-swatch__controls"><span class="lu-swatch__pill"></span><span class="lu-swatch__dot"></span><span class="lu-swatch__dot lu-swatch__dot--soft"></span></span>
    </span>
  </span>`;
}

export function mountThemePanel(el: HTMLElement, area: DesignArea): ThemePanelView {
  el.classList.add('lu-app', 'lu-panel-root');
  let hexDraft = area.settings.customAccent ?? themeAccent(area.settings.themeId, area.settings.mode);
  let hexError = false;
  let pendingThemeSelect: string | null = null;

  function render(): void {
    const key = activeFocusKey(el);
    const t = area.t;
    const s = area.settings;
    const r = area.resolved;
    const lang = area.language;
    const report = area.report;

    const modeName = (mode: Mode) => t(mode === 'dark' ? 'panel.mode.dark' : 'panel.mode.light');

    const modeButtons = MODES.map(
      (mode) => `<button type="button" class="lu-seg__btn${s.mode === mode ? ' is-on' : ''}" data-mode="${mode}" data-focus-key="mode-${mode}" aria-pressed="${s.mode === mode}">${icon(mode === 'dark' ? 'moon' : 'sun')}<span>${esc(modeName(mode))}</span></button>`,
    ).join('');

    const themeOptions = THEMES.map((def) => {
      const name = t(def.nameKey);
      const candidate = resolveTheme({ themeId: def.id, mode: s.mode, customAccent: s.customAccent });
      const status = themeContrast(candidate);
      const selected = s.themeId === def.id;
      const ratio = formatRatio(floorRatio(status.bodyRatio, 1), lang, 1);
      const badge = status.passes ? t('panel.passBadge', { ratio }) : t('panel.failBadge', { ratio });
      const badgeLabel = status.passes ? t('panel.passLabel', { ratio }) : t('panel.failLabel', { ratio });
      return `<button type="button" class="lu-theme-opt${selected ? ' is-selected' : ''}${status.passes ? '' : ' is-fail'}" data-theme-id="${esc(def.id)}" data-focus-key="theme-${esc(def.id)}" aria-pressed="${selected}" ${status.passes ? '' : 'disabled'}>
        ${swatchHtml(candidate, t('panel.swatchLabel', { theme: name, mode: modeName(s.mode) }))}
        <span class="lu-theme-opt__row">
          <span class="lu-theme-opt__name">${esc(name)}</span>
          ${selected ? `<span class="lu-theme-opt__check" aria-hidden="true">${icon('check')}</span>` : ''}
          <span class="lu-theme-opt__badge" data-pass="${status.passes}" aria-label="${esc(badgeLabel)}">${esc(badge)}</span>
        </span>
      </button>`;
    }).join('');

    const colorValue = normalizeHex(hexDraft) ?? r.accent;
    const accentNote = s.customAccent
      ? t('panel.accentUsing', { hex: s.customAccent })
      : t('panel.accentUsingTheme', { theme: t(getTheme(s.themeId)?.nameKey ?? 'theme.solar') });

    const sizeButtons = FONT_SCALES.map((scale) => {
      const pct = Math.round(scale * 100);
      const on = Math.abs(scale - s.fontScale) < 0.001;
      return `<button type="button" class="lu-size${on ? ' is-on' : ''}" data-font-scale="${scale}" data-focus-key="size-${pct}" aria-pressed="${on}" aria-label="${esc(t('panel.textSizeOption', { percent: pct }))}"><span class="lu-size__sample" aria-hidden="true">Aa</span><span class="lu-size__pct" aria-hidden="true">${pct}%</span></button>`;
    }).join('');

    const hapticsSupported = area.supportsHaptics();
    const reduced = area.prefersReducedMotion();
    const summary = report.passes
      ? t('panel.contrastPass', { ratio: formatRatio(report.bodyRatio, lang, 2) })
      : t('panel.contrastFail', { ratio: formatRatio(report.bodyRatio, lang, 2) });
    const checkRows = report.checks
      .map(
        (c) => `<li class="lu-contrast__row" data-pass="${c.passes}">
          <span class="lu-contrast__label">${esc(t(`contrast.${c.id}` as MessageKey))}</span>
          <span class="lu-contrast__ratio">${esc(formatRatio(c.ratio, lang, 2))}</span>
          <span class="lu-contrast__mark" aria-hidden="true">${icon(c.passes ? 'check' : 'cross')}</span>
          <span class="lu-sr">${esc(t(c.passes ? 'panel.pass' : 'panel.fail'))}</span>
        </li>`,
      )
      .join('');

    el.innerHTML = `
      <header class="lu-viewhead">
        <h2 class="lu-viewhead__title">${esc(t('panel.title'))}</h2>
        <p class="lu-viewhead__sub">${esc(t('panel.sub'))}</p>
      </header>
      <div class="lu-panel lu-glass">
        <section class="lu-panel__section" aria-labelledby="lu-panel-appearance">
          <h3 class="lu-panel__heading" id="lu-panel-appearance">${esc(t('panel.appearance'))}</h3>
          <div class="lu-seg lu-seg--wide" role="group" aria-label="${esc(t('panel.modeGroup'))}">${modeButtons}</div>
        </section>

        <section class="lu-panel__section" aria-labelledby="lu-panel-theme">
          <h3 class="lu-panel__heading" id="lu-panel-theme">${esc(t('panel.themeGroup'))}</h3>
          <div class="lu-themes">${themeOptions}</div>
        </section>

        <section class="lu-panel__section" aria-labelledby="lu-panel-accent">
          <h3 class="lu-panel__heading" id="lu-panel-accent">${esc(t('panel.customAccent'))}</h3>
          <form class="lu-accent" data-accent-form novalidate>
            <div class="lu-accent__row">
              <label class="lu-color">
                <span class="lu-sr">${esc(t('panel.accentPick'))}</span>
                <input type="color" class="lu-color__input" name="lumen-accent-color" data-accent-color data-focus-key="accent-color" value="${esc(colorValue)}" aria-label="${esc(t('panel.accentPick'))}" />
              </label>
              <input type="text" class="lu-input" name="lumen-accent-hex" data-accent-hex data-focus-key="accent-hex" value="${esc(hexDraft)}" maxlength="7" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="${esc(t('panel.accentHex'))}" aria-describedby="lu-accent-hint${hexError ? ' lu-accent-error' : ''}" aria-invalid="${hexError}" placeholder="#E0457A" />
              <button type="submit" class="lu-btn lu-btn--soft lu-btn--sm" data-focus-key="accent-apply">${esc(t('panel.accentApply'))}</button>
              <button type="button" class="lu-btn lu-btn--ghost lu-btn--sm" data-accent-reset data-focus-key="accent-reset" ${s.customAccent ? '' : 'disabled'}>${esc(t('panel.accentReset'))}</button>
            </div>
            <p class="lu-field__hint" id="lu-accent-hint">${esc(t('panel.accentHint'))}</p>
            ${hexError ? `<p class="lu-field__error" id="lu-accent-error" role="alert">${esc(t('panel.accentInvalid'))}</p>` : ''}
            <p class="lu-panel__note" data-accent-note>${icon('palette')}<span>${esc(accentNote)}</span></p>
          </form>
        </section>

        <section class="lu-panel__section" aria-labelledby="lu-panel-size">
          <h3 class="lu-panel__heading" id="lu-panel-size">${esc(t('panel.textSize'))}</h3>
          <div class="lu-sizes" role="group" aria-label="${esc(t('panel.textSize'))}">${sizeButtons}</div>
        </section>

        <section class="lu-panel__section" aria-labelledby="lu-panel-motion">
          <h3 class="lu-panel__heading" id="lu-panel-motion">${esc(t('panel.motionGroup'))}</h3>
          <div class="lu-switches">
            <button type="button" class="lu-switch" role="switch" data-switch="smooth" data-focus-key="switch-smooth" aria-checked="${s.smoothMotion}" aria-describedby="lu-smooth-desc">
              <span class="lu-switch__text"><span class="lu-switch__label">${esc(t('panel.smooth'))}</span><span class="lu-switch__desc" id="lu-smooth-desc">${esc(t('panel.smoothDesc'))}</span></span>
              <span class="lu-switch__track" aria-hidden="true"><span class="lu-switch__thumb"></span></span>
            </button>
            <button type="button" class="lu-switch" role="switch" data-switch="haptics" data-focus-key="switch-haptics" aria-checked="${s.haptics && hapticsSupported}" aria-describedby="lu-haptics-desc" ${hapticsSupported ? '' : 'disabled'}>
              <span class="lu-switch__text"><span class="lu-switch__label">${esc(t('panel.haptics'))}</span><span class="lu-switch__desc" id="lu-haptics-desc">${esc(hapticsSupported ? t('panel.hapticsDesc') : t('panel.hapticsUnsupported'))}</span></span>
              <span class="lu-switch__track" aria-hidden="true"><span class="lu-switch__thumb"></span></span>
            </button>
          </div>
          ${reduced ? `<p class="lu-note" role="note">${icon('moon')}<span>${esc(t('panel.reducedMotionNote'))}</span></p>` : ''}
        </section>

        <section class="lu-panel__section" aria-labelledby="lu-panel-language">
          <h3 class="lu-panel__heading" id="lu-panel-language">${esc(t('panel.language'))}</h3>
          <div class="lu-seg" role="group" aria-label="${esc(t('panel.language'))}">
            <button type="button" class="lu-seg__btn${s.language === 'en' ? ' is-on' : ''}" data-lang="en" data-focus-key="lang-en" aria-pressed="${s.language === 'en'}"><span lang="en" translate="no">English</span></button>
            <button type="button" class="lu-seg__btn${s.language === 'de' ? ' is-on' : ''}" data-lang="de" data-focus-key="lang-de" aria-pressed="${s.language === 'de'}"><span lang="de" translate="no">Deutsch</span></button>
          </div>
        </section>

        <section class="lu-contrast" aria-labelledby="lu-panel-contrast" data-pass="${report.passes}">
          <div class="lu-contrast__head">
            <h3 class="lu-panel__heading" id="lu-panel-contrast">${esc(t('panel.contrast'))}</h3>
            <span class="lu-contrast__need" translate="no">4.5:1</span>
          </div>
          <p class="lu-contrast__summary" role="status" data-pass="${report.passes}"><span class="lu-contrast__mark" aria-hidden="true">${icon(report.passes ? 'check' : 'cross')}</span><span>${esc(summary)}</span></p>
          <ul class="lu-contrast__list">${checkRows}</ul>
        </section>

        <p class="lu-panel__saved">${icon('check')}<span>${esc(t('panel.saved'))}</span></p>
      </div>`;
    restoreFocus(el, key);
  }

  const clearErrorDom = (): void => {
    const input = qs<HTMLInputElement>(el, '[data-accent-hex]');
    if (input) {
      input.setAttribute('aria-invalid', 'false');
      input.setAttribute('aria-describedby', 'lu-accent-hint');
    }
    qs(el, '#lu-accent-error')?.remove();
  };

  /* Selecting a theme with no custom accent leaves swatches and badges intact.
     Patch the selected state, accent note and contrast rows in place so the
     whole panel is not rebuilt (and focus is not lost) on every tap. */
  const applyThemeSelectionDom = (id: string): void => {
    const doc = el.ownerDocument;
    for (const btn of Array.from(el.querySelectorAll<HTMLElement>('.lu-theme-opt'))) {
      const on = btn.dataset.themeId === id;
      btn.classList.toggle('is-selected', on);
      btn.setAttribute('aria-pressed', String(on));
      const row = btn.querySelector('.lu-theme-opt__row');
      let check = btn.querySelector('.lu-theme-opt__check');
      if (on && !check && row) {
        check = doc.createElement('span');
        check.className = 'lu-theme-opt__check';
        check.setAttribute('aria-hidden', 'true');
        check.innerHTML = icon('check');
        row.querySelector('.lu-theme-opt__name')?.after(check);
      } else if (!on && check) {
        check.remove();
      }
    }
    const t = area.t;
    const lang = area.language;
    const s = area.settings;
    const r = area.resolved;
    const report = area.report;
    const accentHex = qs<HTMLInputElement>(el, '[data-accent-hex]');
    if (accentHex) accentHex.value = hexDraft;
    const accentColor = qs<HTMLInputElement>(el, '[data-accent-color]');
    if (accentColor) accentColor.value = normalizeHex(hexDraft) ?? r.accent;
    const accentNote = qs<HTMLElement>(el, '[data-accent-note] span');
    if (accentNote) {
      accentNote.textContent = s.customAccent
        ? t('panel.accentUsing', { hex: s.customAccent })
        : t('panel.accentUsingTheme', { theme: t(getTheme(s.themeId)?.nameKey ?? 'theme.solar') });
    }
    const contrast = qs<HTMLElement>(el, '.lu-contrast');
    if (!contrast) return;
    contrast.dataset.pass = String(report.passes);
    const summary = contrast.querySelector<HTMLElement>('.lu-contrast__summary');
    if (summary) {
      summary.dataset.pass = String(report.passes);
      const mark = summary.querySelector('.lu-contrast__mark');
      if (mark) mark.innerHTML = icon(report.passes ? 'check' : 'cross');
      const text = summary.querySelector('span:last-child');
      if (text) {
        text.textContent = report.passes
          ? t('panel.contrastPass', { ratio: formatRatio(report.bodyRatio, lang, 2) })
          : t('panel.contrastFail', { ratio: formatRatio(report.bodyRatio, lang, 2) });
      }
    }
    const rows = Array.from(contrast.querySelectorAll<HTMLElement>('.lu-contrast__row'));
    report.checks.forEach((c, i) => {
      const row = rows[i];
      if (!row) return;
      row.dataset.pass = String(c.passes);
      const ratio = row.querySelector('.lu-contrast__ratio');
      if (ratio) ratio.textContent = formatRatio(c.ratio, lang, 2);
      const mark = row.querySelector('.lu-contrast__mark');
      if (mark) mark.innerHTML = icon(c.passes ? 'check' : 'cross');
      const sr = row.querySelector('.lu-sr');
      if (sr) sr.textContent = t(c.passes ? 'panel.pass' : 'panel.fail');
    });
  };

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;

    const themeBtn = target.closest<HTMLElement>('[data-theme-id]');
    if (themeBtn && el.contains(themeBtn)) {
      if (themeBtn.hasAttribute('disabled')) return;
      const id = themeBtn.dataset.themeId ?? '';
      hexDraft = themeAccent(id, area.settings.mode);
      hexError = false;
      const canPatch = area.settings.customAccent === null && area.settings.themeId !== id;
      if (canPatch) pendingThemeSelect = id;
      const result = area.update({ themeId: id });
      pendingThemeSelect = null;
      if (!result.applied) {
        area.announce(area.t('panel.refused', { theme: area.t(getTheme(id)?.nameKey ?? 'theme.solar') }));
        return;
      }
      if (canPatch) applyThemeSelectionDom(id);
      area.pulse('press');
      area.announce(
        area.t('panel.themeChanged', {
          theme: area.t(getTheme(id)?.nameKey ?? 'theme.solar'),
          mode: area.t(area.settings.mode === 'dark' ? 'panel.mode.dark' : 'panel.mode.light'),
        }),
      );
      return;
    }

    const modeBtn = target.closest<HTMLElement>('[data-mode]');
    if (modeBtn && el.contains(modeBtn)) {
      const mode = modeBtn.dataset.mode as Mode;
      hexError = false;
      if (area.settings.customAccent === null) {
        hexDraft = themeAccent(area.settings.themeId, mode);
      }
      area.update({ mode });
      area.pulse('press');
      area.announce(area.t('panel.modeChanged', { mode: area.t(mode === 'dark' ? 'panel.mode.dark' : 'panel.mode.light') }));
      return;
    }

    const sizeBtn = target.closest<HTMLElement>('[data-font-scale]');
    if (sizeBtn && el.contains(sizeBtn)) {
      const scale = Number(sizeBtn.dataset.fontScale);
      if (Number.isFinite(scale)) {
        area.update({ fontScale: scale });
        area.pulse('tap');
      }
      return;
    }

    const switchBtn = target.closest<HTMLElement>('[data-switch]');
    if (switchBtn && el.contains(switchBtn)) {
      if (switchBtn.hasAttribute('disabled')) return;
      const kind = switchBtn.dataset.switch;
      if (kind === 'smooth') {
        const next = !area.settings.smoothMotion;
        area.update({ smoothMotion: next });
        area.pulse('tap');
        area.announce(area.t(next ? 'panel.on' : 'panel.off'));
      } else if (kind === 'haptics') {
        const next = !area.settings.haptics;
        area.update({ haptics: next });
        if (next) area.pulse('tap');
      }
      return;
    }

    const langBtn = target.closest<HTMLElement>('[data-lang]');
    if (langBtn && el.contains(langBtn)) {
      const lang = langBtn.dataset.lang;
      if (lang === 'en' || lang === 'de') {
        area.update({ language: lang });
        area.pulse('tap');
        area.announce(area.t('panel.langChanged'));
      }
      return;
    }

    const resetBtn = target.closest<HTMLElement>('[data-accent-reset]');
    if (resetBtn && el.contains(resetBtn)) {
      if (resetBtn.hasAttribute('disabled')) return;
      hexDraft = themeAccent(area.settings.themeId, area.settings.mode);
      hexError = false;
      area.update({ customAccent: null });
      area.pulse('tap');
      area.announce(area.t('panel.accentResetDone'));
    }
  };

  const onInput = (event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (!target) return;
    if (target.matches('[data-accent-hex]')) {
      hexDraft = target.value;
      if (hexError && normalizeHex(hexDraft)) {
        hexError = false;
        clearErrorDom();
      }
    } else if (target.matches('[data-accent-color]')) {
      hexDraft = target.value;
      const hexInput = qs<HTMLInputElement>(el, '[data-accent-hex]');
      if (hexInput) hexInput.value = target.value;
      if (hexError && normalizeHex(hexDraft)) {
        hexError = false;
        clearErrorDom();
      }
    }
  };

  const onChange = (event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (!target || !target.matches('[data-accent-color]')) return;
    const hex = normalizeHex(target.value);
    if (!hex) return;
    hexDraft = hex;
    hexError = false;
    const result = area.update({ customAccent: hex });
    if (result.applied) {
      area.pulse('press');
      area.announce(area.t('panel.accentChanged', { hex }));
    }
  };

  const onSubmit = (event: Event): void => {
    const form = (event.target as HTMLElement | null)?.closest?.('[data-accent-form]');
    if (!form) return;
    event.preventDefault();
    const input = qs<HTMLInputElement>(el, '[data-accent-hex]');
    const value = input ? input.value : hexDraft;
    hexDraft = value;
    const hex = normalizeHex(value);
    if (!hex) {
      hexError = true;
      render();
      const next = qs<HTMLInputElement>(el, '[data-accent-hex]');
      try {
        next?.focus({ preventScroll: true });
      } catch {
        next?.focus();
      }
      return;
    }
    hexError = false;
    const result = area.update({ customAccent: hex });
    if (!result.applied) {
      render();
      return;
    }
    area.pulse('press');
    area.announce(area.t('panel.accentChanged', { hex }));
  };

  render();
  el.addEventListener('click', onClick);
  el.addEventListener('input', onInput);
  el.addEventListener('change', onChange);
  el.addEventListener('submit', onSubmit);

  const unsubscribe = area.subscribe((change) => {
    if (change.reason === 'none') return;
    if (pendingThemeSelect) return;
    render();
  });

  return {
    destroy(): void {
      unsubscribe();
      el.removeEventListener('click', onClick);
      el.removeEventListener('input', onInput);
      el.removeEventListener('change', onChange);
      el.removeEventListener('submit', onSubmit);
    },
  };
}
