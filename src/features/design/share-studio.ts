/**
 * Share studio: live preview of the lyric and recap cards, format switch
 * (1080 × 1350 and 1200 × 630) and a PNG download drawn on the device.
 */

import type { DesignArea } from './controller.ts';
import { activeFocusKey, escapeHtml as esc, qs, restoreFocus } from './dom.ts';
import { emitLumenEvent, LUMEN_EVENTS } from './events.ts';
import { icon } from './icons.ts';
import {
  buildShareCardContent,
  exportSharePng,
  renderShareToCanvas,
  SHARE_FORMATS,
  shareFileName,
  type ShareFormatId,
  type ShareKind,
} from './share.ts';
import type { DemoData } from './data.ts';
import type { MessageKey } from './i18n.ts';

export interface ShareStudioView {
  destroy(): void;
}

interface Status {
  key: MessageKey;
  vars?: Record<string, string | number>;
  tone: 'ok' | 'error';
}

export function triggerDownload(blob: Blob, filename: string, doc: Document | null): void {
  if (!doc) return;
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  link.style.display = 'none';
  doc.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function mountShareStudio(el: HTMLElement, area: DesignArea, data?: DemoData): ShareStudioView {
  el.classList.add('lu-app', 'lu-share-root');
  let kind: ShareKind = 'lyric';
  let format: ShareFormatId = 'story';
  let status: Status | null = null;

  function draw(): void {
    const canvas = qs<HTMLCanvasElement>(el, '[data-share-canvas]');
    if (!canvas) return;
    try {
      renderShareToCanvas(canvas, {
        format,
        theme: area.resolved,
        content: buildShareCardContent(kind, area.language, data),
      });
    } catch {
      /* A missing 2D context leaves the empty frame; the download reports the error. */
    }
  }

  function render(): void {
    const key = activeFocusKey(el);
    const t = area.t;
    const kindLabel = t(kind === 'lyric' ? 'share.kind.lyric' : 'share.kind.recap');
    const formatLabel = t(format === 'story' ? 'share.format.story' : 'share.format.wide');
    const themeName = t(area.resolved.nameKey);
    const frameLabel = t('share.previewLabel', { kind: kindLabel, format: formatLabel, theme: themeName });
    const statusText = status ? t(status.key, status.vars) : '';

    const kindButtons = (['lyric', 'recap'] as ShareKind[])
      .map(
        (k) => `<button type="button" class="lu-choice${kind === k ? ' is-on' : ''}" data-share-kind="${k}" data-focus-key="share-kind-${k}" aria-pressed="${kind === k}">${icon(k === 'lyric' ? 'unwind' : 'spark')}<span>${esc(t(k === 'lyric' ? 'share.kind.lyric' : 'share.kind.recap'))}</span></button>`,
      )
      .join('');
    const formatButtons = (['story', 'wide'] as ShareFormatId[])
      .map((f) => {
        const dims = SHARE_FORMATS[f];
        return `<button type="button" class="lu-choice${format === f ? ' is-on' : ''}" data-share-format="${f}" data-focus-key="share-format-${f}" aria-pressed="${format === f}"><span class="lu-choice__title">${esc(t(f === 'story' ? 'share.format.story' : 'share.format.wide'))}</span><span class="lu-choice__sub" translate="no" aria-hidden="true">${dims.width} × ${dims.height}</span></button>`;
      })
      .join('');

    el.innerHTML = `
      <header class="lu-viewhead">
        <h2 class="lu-viewhead__title">${esc(t('share.title'))}</h2>
        <p class="lu-viewhead__sub">${esc(t('share.sub'))}</p>
      </header>
      <div class="lu-share" data-share data-format="${format}" data-kind="${kind}">
        <div class="lu-share__stage">
          <div class="lu-share__frame">
            <canvas class="lu-share__canvas" data-share-canvas role="img" aria-label="${esc(frameLabel)}"></canvas>
          </div>
        </div>
        <div class="lu-share__controls">
          <div class="lu-share__group" role="group" aria-label="${esc(t('share.kindGroup'))}">${kindButtons}</div>
          <div class="lu-share__group" role="group" aria-label="${esc(t('share.formatGroup'))}">${formatButtons}</div>
          <button type="button" class="lu-btn lu-btn--accent lu-btn--lg lu-share__download" data-share-download data-focus-key="share-download">${icon('download')}<span>${esc(t('share.download'))}</span></button>
          <p class="lu-share__status" data-share-status data-tone="${status?.tone ?? 'idle'}" role="status" aria-live="polite">${esc(statusText)}</p>
          <p class="lu-share__hint">${icon('lock')}<span>${esc(t('share.hint'))}</span></p>
        </div>
      </div>`;
    restoreFocus(el, key);
    draw();
  }

  async function handleDownload(button: HTMLButtonElement): Promise<void> {
    const canvas = qs<HTMLCanvasElement>(el, '[data-share-canvas]');
    if (!canvas || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const file = shareFileName(kind, format);
    try {
      const blob = await exportSharePng(canvas);
      if (!blob) throw new Error('PNG export failed');
      triggerDownload(blob, file, el.ownerDocument);
      status = { key: 'share.saved', vars: { file }, tone: 'ok' };
      area.pulse('press');
      area.announce(area.t('share.saved', { file }));
      emitLumenEvent(el, LUMEN_EVENTS.share, { kind, format, file });
    } catch {
      status = { key: 'share.saveFailed', tone: 'error' };
      area.announce(area.t('share.saveFailed'));
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      const statusEl = qs<HTMLElement>(el, '[data-share-status]');
      if (statusEl && status) {
        statusEl.textContent = area.t(status.key, status.vars);
        statusEl.setAttribute('data-tone', status.tone);
      }
    }
  }

  const onClick = (event: MouseEvent): void => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.closest !== 'function') return;
    const kindBtn = target.closest<HTMLElement>('[data-share-kind]');
    if (kindBtn && el.contains(kindBtn)) {
      const next = kindBtn.dataset.shareKind;
      if (next === 'lyric' || next === 'recap') {
        kind = next;
        status = null;
        area.pulse('tap');
        render();
      }
      return;
    }
    const formatBtn = target.closest<HTMLElement>('[data-share-format]');
    if (formatBtn && el.contains(formatBtn)) {
      const next = formatBtn.dataset.shareFormat;
      if (next === 'story' || next === 'wide') {
        format = next;
        status = null;
        area.pulse('tap');
        render();
      }
      return;
    }
    const downloadBtn = target.closest<HTMLButtonElement>('[data-share-download]');
    if (downloadBtn && el.contains(downloadBtn)) {
      void handleDownload(downloadBtn);
    }
  };

  render();
  el.addEventListener('click', onClick);

  const unsubscribe = area.subscribe(() => {
    render();
  });

  return {
    destroy(): void {
      unsubscribe();
      el.removeEventListener('click', onClick);
    },
  };
}
