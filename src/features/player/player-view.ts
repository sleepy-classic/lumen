import type {
  AudioSettings,
  EqPresetId,
  EqSettings,
  Locale,
  LoopState,
  Palette,
  QualitySetting,
  SleepTimerState,
} from './types';
import type { PlaybackSnapshot } from './playback';
import type { SetLoopResult } from './ab-loop';
import { AB_MIN_LENGTH_SECONDS } from './ab-loop';
import {
  BASS_BOOST_MAX_DB,
  CROSSFADE_MAX_SECONDS,
  EQ_FREQS,
  EQ_GAIN_MAX_DB,
  EQ_PRESET_IDS,
  QUALITY_SETTINGS,
  SLEEP_FADE_MAX_SECONDS,
  SPEED_PRESETS,
  TARGET_LOUDNESS_MAX,
  TARGET_LOUDNESS_MIN,
  selectEqPreset,
  setEqBand,
} from './audio-settings';
import { SLEEP_MINUTE_OPTIONS } from './sleep-timer';
import { t, type StringKey, type StringParams } from './strings';
import { applyPalette, rgbToHex } from './palette';
import { formatBytes, type StorageReport } from './storage';
import { DEFAULT_WAVEFORM_COLORS, WaveformSeekBar } from './waveform';
import { formatSpeed, formatTime } from './util';
import { createIcon, setIcon } from './icons';

export type LoopFeedback = { ok: boolean; reason?: 'no-a' | 'too-short' } | null;

/** Status line for the A-B loop section. */
export function loopStatusText(locale: Locale, loop: LoopState, feedback: LoopFeedback): string {
  if (feedback && !feedback.ok) {
    if (feedback.reason === 'no-a') return t(locale, 'loopNoA');
    return t(locale, 'loopTooShort', { min: AB_MIN_LENGTH_SECONDS });
  }
  if (loop.a === null) return t(locale, 'loopIdle');
  if (loop.b === null) return t(locale, 'loopNeedsB', { a: formatTime(loop.a) });
  return t(locale, 'loopActive', { a: formatTime(loop.a), b: formatTime(loop.b) });
}

/** Converts an A-B loop result into UI feedback. */
export function loopFeedbackFromResult(result: SetLoopResult): LoopFeedback {
  return result.ok ? null : { ok: false, reason: result.reason };
}

export const EQ_PRESET_LABEL_KEYS: Record<EqPresetId, StringKey> = {
  flat: 'presetFlat',
  bass: 'presetBass',
  vocal: 'presetVocal',
  rock: 'presetRock',
  jazz: 'presetJazz',
  electronic: 'presetElectronic',
  custom: 'presetCustom',
};

export const QUALITY_LABEL_KEYS: Record<QualitySetting, StringKey> = {
  auto: 'qualityAuto',
  low: 'qualityLow',
  normal: 'qualityNormal',
  high: 'qualityHigh',
  lossless: 'qualityLossless',
};

/** Actions the view sends to the player app. */
export interface PlayerViewHost {
  togglePlay(): void;
  previous(): void;
  next(): void;
  seek(seconds: number): void;
  seekPreview(seconds: number): void;
  setSpeed(rate: number): void;
  setLoopA(): void;
  setLoopB(): void;
  clearLoop(): void;
  setSleepOff(): void;
  setSleepMinutes(minutes: number): void;
  setSleepEndOfTrack(): void;
  updateSettings(patch: Partial<AudioSettings>): void;
  updateEq(patch: Partial<EqSettings>): void;
  refreshStorage(): void;
  clearStorageCategory(id: string): void;
  /** Called when the settings panel opens or closes. The app refreshes storage numbers on open. */
  panelToggled?(open: boolean): void;
}

export interface PlayerViewInit {
  locale: Locale;
  settings: AudioSettings;
  snapshot: PlaybackSnapshot;
}

export interface PlayerViewState extends PlayerViewInit {
  peaks: ArrayLike<number> | null;
  palette: Palette | null;
  sleep: SleepTimerState;
  /** Chosen countdown in minutes while a duration timer runs. */
  sleepMinutes: number | null;
  loopFeedback: LoopFeedback;
  storage: StorageReport | null;
  storageBusy: boolean;
  storageError: string | null;
  error: string | null;
  artworkUrl: string | null;
}

let panelCounter = 0;

function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs: Record<string, string> = {},
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === '') node.setAttribute(name, '');
    else node.setAttribute(name, value);
  }
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatDb(value: number): string {
  const rounded = Math.round(value);
  if (rounded > 0) return `+${rounded} dB`;
  return `${rounded} dB`;
}

/**
 * Compact player panel (not full screen). The same DOM serves normal and car mode;
 * `data-car="true"` switches to large targets and hides the settings panel.
 */
export class PlayerView {
  readonly root: HTMLElement;
  readonly waveform: WaveformSeekBar;
  readonly visualizerCanvas: HTMLCanvasElement;

  private readonly doc: Document;
  private readonly panelId: string;
  private readonly state: PlayerViewState;
  private optionsOpen = false;
  private playIconState: boolean | null = null;
  private storageSignature = '';

  private artBox!: HTMLDivElement;
  private artImg!: HTMLImageElement;
  private eyebrow!: HTMLParagraphElement;
  private titleEl!: HTMLHeadingElement;
  private artistEl!: HTMLParagraphElement;
  private carBtn!: HTMLButtonElement;
  private optionsBtn!: HTMLButtonElement;
  private statusEl!: HTMLParagraphElement;
  private vizWrap!: HTMLDivElement;
  private timeCurrent!: HTMLSpanElement;
  private timeDuration!: HTMLSpanElement;
  private prevBtn!: HTMLButtonElement;
  private playBtn!: HTMLButtonElement;
  private nextBtn!: HTMLButtonElement;
  private loopChip!: HTMLSpanElement;
  private sleepChip!: HTMLSpanElement;
  private panel!: HTMLDivElement;
  private setBBtn!: HTMLButtonElement;
  private clearLoopBtn!: HTMLButtonElement;
  private loopStatus!: HTMLParagraphElement;
  private sleepOffBtn!: HTMLButtonElement;
  private sleepEndBtn!: HTMLButtonElement;
  private sleepStatus!: HTMLParagraphElement;
  private crossfadeRange!: HTMLInputElement;
  private crossfadeOut!: HTMLOutputElement;
  private gaplessCheck!: HTMLInputElement;
  private eqEnableCheck!: HTMLInputElement;
  private eqPresetSelect!: HTMLSelectElement;
  private eqInputs: HTMLInputElement[] = [];
  private eqOutputs: HTMLOutputElement[] = [];
  private bassRange!: HTMLInputElement;
  private bassOut!: HTMLOutputElement;
  private normalizeCheck!: HTMLInputElement;
  private targetRange!: HTMLInputElement;
  private targetOut!: HTMLOutputElement;
  private qualitySelect!: HTMLSelectElement;
  private dataSaverCheck!: HTMLInputElement;
  private visualizerCheck!: HTMLInputElement;
  private coverCheck!: HTMLInputElement;
  private storageSummary!: HTMLParagraphElement;
  private storageList!: HTMLUListElement;
  private storageRefresh!: HTMLButtonElement;

  constructor(
    private readonly host: PlayerViewHost,
    container: HTMLElement,
    init: PlayerViewInit,
  ) {
    this.doc = container.ownerDocument;
    this.panelId = `lm-player-panel-${++panelCounter}`;
    this.state = {
      locale: init.locale,
      settings: init.settings,
      snapshot: init.snapshot,
      peaks: null,
      palette: null,
      sleep: { mode: 'off', endsAt: null, remainingMs: 0, fading: false },
      sleepMinutes: null,
      loopFeedback: null,
      storage: null,
      storageBusy: false,
      storageError: null,
      error: null,
      artworkUrl: null,
    };

    this.root = el(this.doc, 'section', { class: 'lm-player', 'aria-label': t(init.locale, 'player') });
    this.root.dataset.car = init.settings.carMode ? 'true' : 'false';

    this.waveform = new WaveformSeekBar({
      doc: this.doc,
      locale: init.locale,
      height: 56,
      onChange: (seconds) => this.host.seek(seconds),
      onScrub: (seconds) => this.host.seekPreview(seconds),
    });
    this.visualizerCanvas = el(this.doc, 'canvas', { class: 'lm-player__canvas' });
    this.build();

    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    this.root.addEventListener('change', this.onChange);
    container.appendChild(this.root);
    this.sync();
  }

  get element(): HTMLElement {
    return this.root;
  }

  get panelOpen(): boolean {
    return this.optionsOpen && !this.state.settings.carMode;
  }

  getState(): Readonly<PlayerViewState> {
    return this.state;
  }

  /** Merges state and refreshes all labels and controls. */
  setState(patch: Partial<PlayerViewState>): void {
    Object.assign(this.state, patch);
    this.sync();
  }

  /** High-frequency position update. Does not touch settings controls. */
  setPosition(currentTime: number, duration: number): void {
    this.state.snapshot.currentTime = currentTime;
    this.state.snapshot.duration = duration;
    if (this.waveform.getDuration() !== duration) {
      this.waveform.setDuration(duration);
      this.timeDuration.textContent = formatTime(duration);
    }
    this.waveform.setPosition(currentTime);
    this.timeCurrent.textContent = formatTime(currentTime);
  }

  setPeaks(peaks: ArrayLike<number> | null): void {
    this.state.peaks = peaks;
    this.waveform.setPeaks(peaks);
  }

  setPalette(palette: Palette | null): void {
    this.state.palette = palette;
    this.applyPaletteColors();
  }

  toggleOptions(open?: boolean): void {
    this.optionsOpen = open === undefined ? !this.optionsOpen : open;
    this.sync();
  }

  destroy(): void {
    this.root.removeEventListener('click', this.onClick);
    this.root.removeEventListener('input', this.onInput);
    this.root.removeEventListener('change', this.onChange);
    this.waveform.destroy();
    this.root.remove();
  }

  // ---------------------------------------------------------------- DOM construction

  private group(legendKey: StringKey): HTMLFieldSetElement {
    const fs = el(this.doc, 'fieldset', { class: 'lm-group' });
    fs.appendChild(el(this.doc, 'legend', { class: 'lm-group__legend', 'data-i18n': legendKey }));
    return fs;
  }

  private field(labelKey: StringKey): { wrap: HTMLLabelElement; output: HTMLOutputElement } {
    const wrap = el(this.doc, 'label', { class: 'lm-field lm-field--range' });
    const top = el(this.doc, 'span', { class: 'lm-field__label' });
    top.appendChild(el(this.doc, 'span', { 'data-i18n': labelKey }));
    const output = el(this.doc, 'output', { class: 'lm-field__value' });
    top.appendChild(output);
    wrap.appendChild(top);
    return { wrap, output };
  }

  private build(): void {
    const doc = this.doc;

    // Header: artwork, titles, car mode and settings buttons.
    const head = el(doc, 'header', { class: 'lm-player__head' });
    this.artBox = el(doc, 'div', { class: 'lm-player__art', hidden: '' });
    this.artImg = el(doc, 'img', { alt: '', decoding: 'async' });
    this.artBox.appendChild(this.artImg);
    const titles = el(doc, 'div', { class: 'lm-player__titles' });
    this.eyebrow = el(doc, 'p', { class: 'lm-player__eyebrow', 'data-i18n': 'nowPlaying' });
    this.titleEl = el(doc, 'h2', { class: 'lm-player__title' });
    this.artistEl = el(doc, 'p', { class: 'lm-player__artist' });
    titles.append(this.eyebrow, this.titleEl, this.artistEl);
    const actions = el(doc, 'div', { class: 'lm-player__actions' });
    this.carBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-btn lm-btn--ghost',
      'data-action': 'car-toggle',
      'aria-pressed': 'false',
    });
    this.optionsBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-btn lm-btn--ghost lm-player__btn-options',
      'data-action': 'options-toggle',
      'aria-expanded': 'false',
      'aria-controls': this.panelId,
    });
    actions.append(this.carBtn, this.optionsBtn);
    head.append(this.artBox, titles, actions);

    this.statusEl = el(doc, 'p', {
      class: 'lm-player__status',
      role: 'status',
      'aria-live': 'polite',
      hidden: '',
    });

    this.vizWrap = el(doc, 'div', { class: 'lm-player__viz' });
    this.vizWrap.appendChild(this.visualizerCanvas);

    const waveHolder = el(doc, 'div', { class: 'lm-player__wave' });
    waveHolder.appendChild(this.waveform.element);

    const times = el(doc, 'div', { class: 'lm-player__times' });
    this.timeCurrent = el(doc, 'span', { class: 'lm-player__time lm-player__time--current' }, '0:00');
    this.timeDuration = el(doc, 'span', { class: 'lm-player__time lm-player__time--duration' }, '0:00');
    times.append(this.timeCurrent, this.timeDuration);

    const transport = el(doc, 'div', {
      class: 'lm-player__transport',
      role: 'group',
      'data-i18n-aria': 'transport',
    });
    this.prevBtn = el(doc, 'button', { type: 'button', class: 'lm-transport__btn', 'data-action': 'previous' });
    this.prevBtn.appendChild(createIcon(doc, 'previous'));
    this.playBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-transport__btn lm-transport__btn--primary',
      'data-action': 'play',
    });
    this.playBtn.appendChild(createIcon(doc, 'play'));
    this.nextBtn = el(doc, 'button', { type: 'button', class: 'lm-transport__btn', 'data-action': 'next' });
    this.nextBtn.appendChild(createIcon(doc, 'next'));
    transport.append(this.prevBtn, this.playBtn, this.nextBtn);

    const chips = el(doc, 'div', { class: 'lm-player__chips' });
    this.loopChip = el(doc, 'span', { class: 'lm-chip', hidden: '' });
    this.sleepChip = el(doc, 'span', { class: 'lm-chip', hidden: '' });
    chips.append(this.loopChip, this.sleepChip);

    this.panel = el(doc, 'div', { class: 'lm-player__panel', id: this.panelId, hidden: '' });

    // Playback speed.
    const speedGroup = this.group('speed');
    const speedSeg = el(doc, 'div', { class: 'lm-seg', role: 'group', 'data-i18n-aria': 'speed' });
    for (const preset of SPEED_PRESETS) {
      speedSeg.appendChild(
        el(
          doc,
          'button',
          {
            type: 'button',
            class: 'lm-seg__btn',
            'data-action': 'speed',
            'data-speed': String(preset),
            'aria-pressed': 'false',
          },
          formatSpeed(preset),
        ),
      );
    }
    speedGroup.appendChild(speedSeg);

    // A-B loop.
    const loopGroup = this.group('abLoop');
    const loopRow = el(doc, 'div', { class: 'lm-row' });
    const setABtn = el(doc, 'button', { type: 'button', class: 'lm-btn', 'data-action': 'set-a', 'data-i18n': 'setA' });
    this.setBBtn = el(doc, 'button', { type: 'button', class: 'lm-btn', 'data-action': 'set-b', 'data-i18n': 'setB' });
    this.clearLoopBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-btn',
      'data-action': 'clear-loop',
      'data-i18n': 'clearLoop',
    });
    loopRow.append(setABtn, this.setBBtn, this.clearLoopBtn);
    this.loopStatus = el(doc, 'p', { class: 'lm-hint', 'aria-live': 'polite' });
    loopGroup.append(loopRow, this.loopStatus);

    // Sleep timer.
    const sleepGroup = this.group('sleepTimer');
    const sleepSeg = el(doc, 'div', {
      class: 'lm-seg',
      role: 'group',
      'data-i18n-aria': 'sleepTimer',
    });
    this.sleepOffBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-seg__btn',
      'data-action': 'sleep-off',
      'data-i18n': 'sleepOff',
      'aria-pressed': 'true',
    });
    sleepSeg.appendChild(this.sleepOffBtn);
    for (const minutes of SLEEP_MINUTE_OPTIONS) {
      sleepSeg.appendChild(
        el(doc, 'button', {
          type: 'button',
          class: 'lm-seg__btn',
          'data-action': 'sleep-minutes',
          'data-minutes': String(minutes),
          'aria-pressed': 'false',
        }),
      );
    }
    this.sleepEndBtn = el(doc, 'button', {
      type: 'button',
      class: 'lm-seg__btn',
      'data-action': 'sleep-end',
      'data-i18n': 'sleepEndOfTrack',
      'aria-pressed': 'false',
    });
    sleepSeg.appendChild(this.sleepEndBtn);
    this.sleepStatus = el(doc, 'p', { class: 'lm-hint', 'aria-live': 'polite', hidden: '' });
    sleepGroup.append(sleepSeg, this.sleepStatus);

    // Crossfade and gapless.
    const transitions = this.group('transitions');
    const cf = this.field('crossfade');
    this.crossfadeRange = el(doc, 'input', {
      type: 'range',
      class: 'lm-range',
      min: '0',
      max: String(CROSSFADE_MAX_SECONDS),
      step: '1',
      value: '0',
      'data-control': 'crossfade',
    });
    cf.wrap.appendChild(this.crossfadeRange);
    this.crossfadeOut = cf.output;
    const gaplessLabel = el(doc, 'label', { class: 'lm-check' });
    this.gaplessCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'gapless' });
    gaplessLabel.append(this.gaplessCheck, el(doc, 'span', { 'data-i18n': 'gapless' }));
    transitions.append(cf.wrap, gaplessLabel);

    // Equalizer.
    const eqGroup = this.group('equalizer');
    const eqEnableLabel = el(doc, 'label', { class: 'lm-check' });
    this.eqEnableCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'eqEnabled' });
    eqEnableLabel.append(this.eqEnableCheck, el(doc, 'span', { 'data-i18n': 'eqEnable' }));
    const presetField = el(doc, 'label', { class: 'lm-field' });
    presetField.appendChild(el(doc, 'span', { class: 'lm-field__label', 'data-i18n': 'eqPreset' }));
    this.eqPresetSelect = el(doc, 'select', { class: 'lm-select', 'data-control': 'eqPreset' });
    for (const id of EQ_PRESET_IDS) {
      this.eqPresetSelect.appendChild(el(doc, 'option', { value: id }, t(this.state.locale, EQ_PRESET_LABEL_KEYS[id])));
    }
    presetField.appendChild(this.eqPresetSelect);
    const eqGrid = el(doc, 'div', { class: 'lm-eq' });
    this.eqInputs = [];
    this.eqOutputs = [];
    EQ_FREQS.forEach((freq, index) => {
      const band = el(doc, 'label', { class: 'lm-eq__band', 'data-off': 'true' });
      const top = el(doc, 'span', { class: 'lm-eq__top' });
      top.appendChild(el(doc, 'span', { class: 'lm-eq__freq' }, t(this.state.locale, 'bandLabel', { freq })));
      const output = el(doc, 'output', { class: 'lm-eq__value' }, '0 dB');
      top.appendChild(output);
      const input = el(doc, 'input', {
        type: 'range',
        class: 'lm-range',
        min: String(-EQ_GAIN_MAX_DB),
        max: String(EQ_GAIN_MAX_DB),
        step: '1',
        value: '0',
        'data-control': 'eqBand',
        'data-eq-band': String(index),
      });
      band.append(top, input);
      eqGrid.appendChild(band);
      this.eqInputs.push(input);
      this.eqOutputs.push(output);
    });
    eqGroup.append(eqEnableLabel, presetField, eqGrid);

    // Sound: bass boost, loudness normalisation, quality, data saver.
    const soundGroup = this.group('sound');
    const bass = this.field('bassBoost');
    this.bassRange = el(doc, 'input', {
      type: 'range',
      class: 'lm-range',
      min: '0',
      max: String(BASS_BOOST_MAX_DB),
      step: '1',
      value: '0',
      'data-control': 'bass',
    });
    bass.wrap.appendChild(this.bassRange);
    this.bassOut = bass.output;

    const normalizeLabel = el(doc, 'label', { class: 'lm-check' });
    this.normalizeCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'normalize' });
    normalizeLabel.append(this.normalizeCheck, el(doc, 'span', { 'data-i18n': 'normalize' }));
    normalizeLabel.appendChild(el(doc, 'span', { class: 'lm-sr-only', 'data-i18n': 'normalizeHint' }));

    const target = this.field('targetLoudness');
    this.targetRange = el(doc, 'input', {
      type: 'range',
      class: 'lm-range',
      min: String(TARGET_LOUDNESS_MIN),
      max: String(TARGET_LOUDNESS_MAX),
      step: '1',
      value: '-14',
      'data-control': 'targetLoudness',
    });
    target.wrap.appendChild(this.targetRange);
    this.targetOut = target.output;

    const qualityField = el(doc, 'label', { class: 'lm-field' });
    qualityField.appendChild(el(doc, 'span', { class: 'lm-field__label', 'data-i18n': 'quality' }));
    this.qualitySelect = el(doc, 'select', { class: 'lm-select', 'data-control': 'quality' });
    for (const quality of QUALITY_SETTINGS) {
      this.qualitySelect.appendChild(
        el(doc, 'option', { value: quality }, t(this.state.locale, QUALITY_LABEL_KEYS[quality])),
      );
    }
    qualityField.appendChild(this.qualitySelect);

    const saverLabel = el(doc, 'label', { class: 'lm-check' });
    this.dataSaverCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'dataSaver' });
    saverLabel.append(this.dataSaverCheck, el(doc, 'span', { 'data-i18n': 'dataSaver' }));
    const saverHint = el(doc, 'p', { class: 'lm-hint', 'data-i18n': 'dataSaverHint' });
    soundGroup.append(bass.wrap, normalizeLabel, target.wrap, qualityField, saverLabel, saverHint);

    // Appearance: visualizer and cover colour.
    const appearanceGroup = this.group('appearance');
    const vizLabel = el(doc, 'label', { class: 'lm-check' });
    this.visualizerCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'visualizer' });
    vizLabel.append(this.visualizerCheck, el(doc, 'span', { 'data-i18n': 'visualizer' }));
    const coverLabel = el(doc, 'label', { class: 'lm-check' });
    this.coverCheck = el(doc, 'input', { type: 'checkbox', 'data-control': 'coverBackground' });
    coverLabel.append(this.coverCheck, el(doc, 'span', { 'data-i18n': 'coverBackground' }));
    const coverHint = el(doc, 'p', { class: 'lm-hint', 'data-i18n': 'coverBackgroundHint' });
    appearanceGroup.append(vizLabel, coverLabel, coverHint);

    // Storage numbers.
    const storageGroup = this.group('storage');
    this.storageSummary = el(doc, 'p', { class: 'lm-hint', 'aria-live': 'polite' });
    this.storageList = el(doc, 'ul', { class: 'lm-storage' });
    this.storageRefresh = el(doc, 'button', {
      type: 'button',
      class: 'lm-btn lm-btn--small',
      'data-action': 'storage-refresh',
      'data-i18n': 'refresh',
    });
    storageGroup.append(this.storageSummary, this.storageList, this.storageRefresh);

    this.panel.append(
      speedGroup,
      loopGroup,
      sleepGroup,
      transitions,
      eqGroup,
      soundGroup,
      appearanceGroup,
      storageGroup,
    );

    this.root.append(head, this.statusEl, this.vizWrap, waveHolder, times, transport, chips, this.panel);
  }

  // ---------------------------------------------------------------- state to DOM

  private applyStatic(tr: (key: StringKey, params?: StringParams) => string): void {
    for (const node of Array.from(this.root.querySelectorAll<HTMLElement>('[data-i18n]'))) {
      const key = node.dataset.i18n as StringKey;
      node.textContent = tr(key);
    }
    for (const node of Array.from(this.root.querySelectorAll<HTMLElement>('[data-i18n-aria]'))) {
      node.setAttribute('aria-label', tr(node.dataset.i18nAria as StringKey));
    }
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-action="sleep-minutes"]'))) {
      btn.textContent = tr('sleepMinutes', { count: Number(btn.dataset.minutes) });
    }
  }

  private sleepStatusText(tr: (key: StringKey, params?: StringParams) => string): string {
    const sleep = this.state.sleep;
    if (sleep.mode === 'end-of-track') return tr('sleepEndOfTrack');
    if (sleep.mode === 'duration') {
      if (sleep.fading) return tr('sleepFading');
      return tr('sleepRemaining', { time: formatTime(Math.ceil(sleep.remainingMs / 1000)) });
    }
    return '';
  }

  private applyPaletteColors(): void {
    const palette = this.state.palette;
    if (!palette) {
      applyPalette(this.root, null);
      this.waveform.setColors(DEFAULT_WAVEFORM_COLORS);
      return;
    }
    applyPalette(this.root, palette);
    this.waveform.setColors({
      played: rgbToHex(palette.wavePlayed),
      unplayed: rgbToHex(palette.waveUnplayed),
      thumb: rgbToHex(palette.text),
      loopRegion: `rgba(${palette.accent.r}, ${palette.accent.g}, ${palette.accent.b}, 0.22)`,
      loopMarker: rgbToHex(palette.text),
    });
  }

  private sync(): void {
    const { locale, settings, snapshot } = this.state;
    const tr = (key: StringKey, params?: StringParams) => t(locale, key, params);

    this.root.lang = locale;
    this.root.dataset.car = settings.carMode ? 'true' : 'false';
    this.root.setAttribute('aria-label', tr('player'));
    this.applyStatic(tr);

    // Track info.
    const track = snapshot.track;
    this.titleEl.textContent = track ? track.title : '';
    this.artistEl.textContent = track ? [track.artist, track.album].filter(Boolean).join(' · ') : '';
    if (this.state.artworkUrl) {
      if (this.artImg.getAttribute('src') !== this.state.artworkUrl) this.artImg.src = this.state.artworkUrl;
      this.artBox.hidden = false;
    } else {
      this.artBox.hidden = true;
      this.artImg.removeAttribute('src');
    }

    // Header actions and panel visibility.
    this.carBtn.textContent = tr(settings.carMode ? 'carModeExit' : 'carMode');
    this.carBtn.setAttribute('aria-pressed', settings.carMode ? 'true' : 'false');
    if (settings.carMode) this.optionsOpen = false;
    this.optionsBtn.textContent = tr(this.optionsOpen ? 'optionsHide' : 'optionsShow');
    this.optionsBtn.setAttribute('aria-expanded', this.optionsOpen ? 'true' : 'false');
    this.panel.hidden = !this.optionsOpen || settings.carMode;

    // Status line (errors and buffering only).
    const statusText = this.state.error ?? (snapshot.buffering ? tr('buffering') : '');
    this.statusEl.textContent = statusText;
    this.statusEl.hidden = statusText.length === 0;

    this.vizWrap.hidden = !(settings.visualizer && !settings.carMode);

    // Transport.
    this.playBtn.setAttribute('aria-label', tr(snapshot.playing ? 'pause' : 'play'));
    if (this.playIconState !== snapshot.playing) {
      setIcon(this.playBtn, snapshot.playing ? 'pause' : 'play');
      this.playIconState = snapshot.playing;
    }
    this.prevBtn.setAttribute('aria-label', tr('previous'));
    this.nextBtn.setAttribute('aria-label', tr('next'));
    this.prevBtn.disabled = !track || snapshot.queueLength === 0;
    this.playBtn.disabled = !track;
    this.nextBtn.disabled = !track || snapshot.queueLength === 0;

    // Waveform and times.
    this.waveform.setLocale(locale);
    this.waveform.setTitle(track?.title ?? '');
    this.waveform.setPeaks(this.state.peaks);
    this.waveform.setDuration(snapshot.duration);
    this.waveform.setPosition(snapshot.currentTime);
    this.waveform.setLoop(snapshot.loop);
    this.timeCurrent.textContent = formatTime(snapshot.currentTime);
    this.timeDuration.textContent = formatTime(snapshot.duration);

    // Chips.
    this.loopChip.hidden = !snapshot.loop.active;
    if (snapshot.loop.active && snapshot.loop.a !== null && snapshot.loop.b !== null) {
      this.loopChip.textContent = tr('loopActive', {
        a: formatTime(snapshot.loop.a),
        b: formatTime(snapshot.loop.b),
      });
    }
    const sleepText = this.sleepStatusText(tr);
    this.sleepChip.hidden = sleepText.length === 0;
    this.sleepChip.textContent = sleepText;

    // Speed buttons.
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-action="speed"]'))) {
      const value = Number(btn.dataset.speed);
      const active = Math.abs(value - settings.speed) < 0.01;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.setAttribute('aria-label', tr('speedLabel', { value: formatSpeed(value) }));
    }

    // A-B loop.
    this.setBBtn.disabled = snapshot.loop.a === null;
    this.clearLoopBtn.disabled = snapshot.loop.a === null;
    this.loopStatus.textContent = loopStatusText(locale, snapshot.loop, this.state.loopFeedback);

    // Sleep timer.
    this.sleepOffBtn.setAttribute('aria-pressed', this.state.sleep.mode === 'off' ? 'true' : 'false');
    for (const btn of Array.from(this.root.querySelectorAll<HTMLButtonElement>('[data-action="sleep-minutes"]'))) {
      const minutes = Number(btn.dataset.minutes);
      const active = this.state.sleep.mode === 'duration' && this.state.sleepMinutes === minutes;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
    this.sleepEndBtn.setAttribute('aria-pressed', this.state.sleep.mode === 'end-of-track' ? 'true' : 'false');
    this.sleepStatus.textContent = sleepText;
    this.sleepStatus.hidden = sleepText.length === 0;

    // Crossfade and gapless.
    this.crossfadeRange.value = String(settings.crossfadeSeconds);
    this.crossfadeRange.setAttribute('aria-label', tr('crossfade'));
    this.crossfadeOut.textContent =
      settings.crossfadeSeconds > 0 ? tr('crossfadeValue', { count: settings.crossfadeSeconds }) : tr('crossfadeOff');
    this.gaplessCheck.checked = settings.gapless;

    // Equalizer.
    this.eqEnableCheck.checked = settings.eq.enabled;
    this.eqPresetSelect.value = settings.eq.preset;
    for (const option of Array.from(this.eqPresetSelect.options)) {
      option.textContent = tr(EQ_PRESET_LABEL_KEYS[option.value as EqPresetId] ?? 'presetCustom');
    }
    EQ_FREQS.forEach((freq, index) => {
      const gain = settings.eq.gains[index] ?? 0;
      const input = this.eqInputs[index];
      const output = this.eqOutputs[index];
      input.value = String(gain);
      // The aria label spells out the unit, so it passes a bare signed number.
      const gainSpoken = `${gain > 0 ? '+' : ''}${gain}`;
      input.setAttribute('aria-label', tr('bandSlider', { freq, gain: gainSpoken }));
      output.textContent = formatDb(gain);
      const band = input.closest('.lm-eq__band') as HTMLElement | null;
      if (band) band.dataset.off = settings.eq.enabled ? 'false' : 'true';
    });

    // Sound.
    this.bassRange.value = String(settings.bassBoostDb);
    this.bassRange.setAttribute('aria-label', tr('bassBoost'));
    this.bassOut.textContent = formatDb(settings.bassBoostDb);
    this.normalizeCheck.checked = settings.normalizeLoudness;
    this.targetRange.value = String(settings.targetLoudness);
    this.targetRange.setAttribute('aria-label', tr('targetLoudness'));
    this.targetOut.textContent = tr('targetLoudnessValue', { value: settings.targetLoudness });
    this.targetRange.disabled = !settings.normalizeLoudness;
    this.qualitySelect.value = settings.quality;
    for (const option of Array.from(this.qualitySelect.options)) {
      option.textContent = tr(QUALITY_LABEL_KEYS[option.value as QualitySetting] ?? 'qualityAuto');
    }
    this.dataSaverCheck.checked = settings.dataSaver;

    // Appearance.
    this.visualizerCheck.checked = settings.visualizer;
    this.coverCheck.checked = settings.coverBackground;

    this.syncStorage(tr);
    this.applyPaletteColors();
  }

  private syncStorage(tr: (key: StringKey, params?: StringParams) => string): void {
    const state = this.state;
    const report = state.storage;
    const signature = JSON.stringify([
      state.locale,
      state.storageBusy,
      state.storageError,
      report
        ? [
            report.supported,
            report.usage,
            report.quota,
            report.categoryTotal,
            report.categories.map((entry) => [entry.id, entry.bytes]),
          ]
        : null,
    ]);
    if (signature === this.storageSignature) return;
    this.storageSignature = signature;

    this.storageList.replaceChildren();
    this.storageRefresh.disabled = state.storageBusy;

    if (state.storageBusy && !report) {
      this.storageSummary.textContent = tr('storageCalculating');
      return;
    }
    if (!report) {
      this.storageSummary.textContent = state.storageError ?? '';
      return;
    }
    if (report.supported && report.quota > 0) {
      this.storageSummary.textContent = tr('storageUsed', {
        used: formatBytes(report.usage, state.locale),
        quota: formatBytes(report.quota, state.locale),
      });
    } else if (report.categoryTotal > 0) {
      this.storageSummary.textContent = tr('storageUsedNoQuota', {
        used: formatBytes(report.categoryTotal, state.locale),
      });
    } else if (report.supported) {
      this.storageSummary.textContent = tr('storageUsedNoQuota', {
        used: formatBytes(report.usage, state.locale),
      });
    } else {
      this.storageSummary.textContent = tr('storageUnavailable');
    }

    for (const entry of report.categories) {
      const name = tr(entry.labelKey);
      const item = el(this.doc, 'li', { class: 'lm-storage__item' });
      item.appendChild(el(this.doc, 'span', { class: 'lm-storage__name' }, name));
      item.appendChild(el(this.doc, 'span', { class: 'lm-storage__bytes' }, formatBytes(entry.bytes, state.locale)));
      const clearBtn = el(
        this.doc,
        'button',
        {
          type: 'button',
          class: 'lm-btn lm-btn--small',
          'data-action': 'storage-clear',
          'data-category': entry.id,
          'aria-label': tr('clearNamed', { name }),
        },
        tr('clear'),
      );
      clearBtn.disabled = entry.bytes <= 0;
      item.appendChild(clearBtn);
      this.storageList.appendChild(item);
    }
  }

  // ---------------------------------------------------------------- events

  private readonly onClick = (event: Event): void => {
    const target = (event.target as Element | null)?.closest?.('[data-action]') as HTMLButtonElement | null;
    if (!target || !this.root.contains(target) || target.disabled) return;
    const action = target.dataset.action;
    switch (action) {
      case 'play':
        this.host.togglePlay();
        break;
      case 'previous':
        this.host.previous();
        break;
      case 'next':
        this.host.next();
        break;
      case 'options-toggle':
        this.optionsOpen = !this.optionsOpen;
        this.sync();
        this.host.panelToggled?.(this.optionsOpen);
        break;
      case 'car-toggle':
        this.host.updateSettings({ carMode: !this.state.settings.carMode });
        break;
      case 'speed':
        this.host.setSpeed(Number(target.dataset.speed));
        break;
      case 'set-a':
        this.host.setLoopA();
        break;
      case 'set-b':
        this.host.setLoopB();
        break;
      case 'clear-loop':
        this.host.clearLoop();
        break;
      case 'sleep-off':
        this.host.setSleepOff();
        break;
      case 'sleep-minutes':
        this.host.setSleepMinutes(Number(target.dataset.minutes));
        break;
      case 'sleep-end':
        this.host.setSleepEndOfTrack();
        break;
      case 'storage-refresh':
        this.host.refreshStorage();
        break;
      case 'storage-clear':
        if (target.dataset.category) this.host.clearStorageCategory(target.dataset.category);
        break;
      default:
        break;
    }
  };

  private readonly onInput = (event: Event): void => {
    const target = event.target as HTMLInputElement | null;
    if (!target || target.tagName !== 'INPUT' || target.type !== 'range') return;
    this.applyControl(target);
  };

  private readonly onChange = (event: Event): void => {
    const target = event.target as HTMLInputElement | HTMLSelectElement | null;
    if (!target) return;
    if (target.tagName === 'SELECT') this.applyControl(target as HTMLSelectElement);
    else if (target.tagName === 'INPUT' && (target as HTMLInputElement).type === 'checkbox') {
      this.applyControl(target as HTMLInputElement);
    }
  };

  private applyControl(input: HTMLInputElement | HTMLSelectElement): void {
    const control = input.dataset.control;
    if (!control) return;
    if (input.dataset.eqBand !== undefined) {
      const index = Number(input.dataset.eqBand);
      this.host.updateEq(setEqBand(this.state.settings.eq, index, Number((input as HTMLInputElement).value)));
      return;
    }
    const isSelect = input.tagName === 'SELECT';
    const value = (input as HTMLInputElement).value;
    const checked = (input as HTMLInputElement).checked === true;
    switch (control) {
      case 'crossfade':
        this.host.updateSettings({ crossfadeSeconds: Number(value) });
        break;
      case 'bass':
        this.host.updateSettings({ bassBoostDb: Number(value) });
        break;
      case 'targetLoudness':
        this.host.updateSettings({ targetLoudness: Number(value) });
        break;
      case 'gapless':
        this.host.updateSettings({ gapless: checked });
        break;
      case 'eqEnabled':
        this.host.updateEq({ enabled: checked });
        break;
      case 'normalize':
        this.host.updateSettings({ normalizeLoudness: checked });
        break;
      case 'dataSaver':
        this.host.updateSettings({ dataSaver: checked });
        break;
      case 'visualizer':
        this.host.updateSettings({ visualizer: checked });
        break;
      case 'coverBackground':
        this.host.updateSettings({ coverBackground: checked });
        break;
      case 'eqPreset':
        if (isSelect) this.host.updateEq(selectEqPreset(this.state.settings.eq, value as EqPresetId));
        break;
      case 'quality':
        if (isSelect) this.host.updateSettings({ quality: value as QualitySetting });
        break;
      default:
        break;
    }
  }
}

export { SLEEP_FADE_MAX_SECONDS };
