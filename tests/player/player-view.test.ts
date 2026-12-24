import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from './_test-api';
import {
  EQ_PRESET_LABEL_KEYS,
  PlayerView,
  loopFeedbackFromResult,
  loopStatusText,
  type PlayerViewHost,
} from '../../src/features/player/player-view';
import type { PlaybackSnapshot } from '../../src/features/player/playback';
import type { AudioSettings, Locale, SleepTimerState } from '../../src/features/player/types';
import { normalizeSettings, EQ_PRESETS, SPEED_PRESETS } from '../../src/features/player/audio-settings';
import { derivePalette, rgbToHex } from '../../src/features/player/palette';
import type { StorageReport } from '../../src/features/player/storage';
import { createDom, makeTracks, type TestDom } from './helpers';

const CSS = readFileSync(new URL('../../src/features/player/player.css', import.meta.url), 'utf8');

function cssBlock(selector: string): string {
  const start = CSS.indexOf(`${selector} {`);
  if (start < 0) return '';
  return CSS.slice(start, CSS.indexOf('}', start));
}

function makeHost() {
  const calls: string[] = [];
  const host: PlayerViewHost = {
    togglePlay: () => calls.push('togglePlay'),
    previous: () => calls.push('previous'),
    next: () => calls.push('next'),
    seek: (seconds) => calls.push(`seek:${seconds}`),
    seekPreview: (seconds) => calls.push(`preview:${seconds}`),
    setSpeed: (rate) => calls.push(`speed:${rate}`),
    setLoopA: () => calls.push('loopA'),
    setLoopB: () => calls.push('loopB'),
    clearLoop: () => calls.push('clearLoop'),
    setSleepOff: () => calls.push('sleepOff'),
    setSleepMinutes: (minutes) => calls.push(`sleep:${minutes}`),
    setSleepEndOfTrack: () => calls.push('sleepEnd'),
    updateSettings: (patch) => calls.push(`settings:${JSON.stringify(patch)}`),
    updateEq: (patch) => calls.push(`eq:${JSON.stringify(patch)}`),
    refreshStorage: () => calls.push('refreshStorage'),
    clearStorageCategory: (id) => calls.push(`clearStorage:${id}`),
    panelToggled: (open) => calls.push(`panel:${open}`),
  };
  return { host, calls };
}

function makeSnapshot(overrides: Partial<PlaybackSnapshot> = {}): PlaybackSnapshot {
  const track = makeTracks(1)[0];
  return {
    track,
    queueIndex: 0,
    queueLength: 3,
    playing: false,
    buffering: false,
    currentTime: 30,
    duration: 200,
    speed: 1,
    repeat: 'off',
    shuffle: false,
    crossfadeSeconds: 0,
    gapless: true,
    fading: false,
    ended: false,
    fadingOut: false,
    loop: { a: null, b: null, active: false },
    ...overrides,
  };
}

const OFF_SLEEP: SleepTimerState = { mode: 'off', endsAt: null, remainingMs: 0, fading: false };

function makeReport(overrides: Partial<StorageReport> = {}): StorageReport {
  return {
    supported: true,
    persisted: true,
    usage: 2_000_000,
    quota: 4_000_000,
    percentUsed: 50,
    categoryTotal: 1500,
    categories: [
      { id: 'peaks', labelKey: 'storagePeaks', bytes: 1200, share: 0.8 },
      { id: 'palette', labelKey: 'storagePalette', bytes: 300, share: 0.2 },
      { id: 'settings', labelKey: 'storageSettings', bytes: 0, share: 0 },
    ],
    ...overrides,
  };
}

describe('PlayerView', () => {
  let dom: TestDom | null = null;

  afterEach(() => {
    dom?.cleanup();
    dom = null;
  });

  function mount(options: { locale?: Locale; settings?: Partial<AudioSettings>; snapshot?: Partial<PlaybackSnapshot> } = {}) {
    dom = createDom();
    const container = dom.document.createElement('div');
    dom.document.body.appendChild(container);
    const { host, calls } = makeHost();
    const view = new PlayerView(host, container, {
      locale: options.locale ?? 'en',
      settings: normalizeSettings(options.settings ?? {}),
      snapshot: makeSnapshot(options.snapshot),
    });
    dom.size(view.waveform.element, 390, 56);
    view.waveform.resize();
    const q = <T extends Element>(selector: string): T => view.root.querySelector(selector) as T;
    const qa = <T extends Element>(selector: string): T[] => Array.from(view.root.querySelectorAll(selector)) as T[];
    const click = (selector: string): void => q<HTMLElement>(selector).click();
    const input = (el: HTMLInputElement | HTMLSelectElement): void => {
      el.dispatchEvent(new dom!.window.Event(el.tagName === 'SELECT' || (el as HTMLInputElement).type === 'checkbox' ? 'change' : 'input', { bubbles: true }));
    };
    const setSettings = (patch: Partial<AudioSettings>): void => {
      view.setState({ settings: normalizeSettings({ ...(view.getState().settings as AudioSettings), ...patch }) });
    };
    return { dom, container, view, calls, q, qa, click, input, setSettings };
  }

  it('renders a compact player panel with localized labels and SVG icons', () => {
    const { view, q, qa } = mount();
    expect(view.root.classList.contains('lm-player')).toBe(true);
    expect(view.root.getAttribute('aria-label')).toBe('Player');
    expect(view.root.getAttribute('lang')).toBe('en');
    expect(view.root.dataset.car).toBe('false');
    expect(q('.lm-player__title').textContent).toBe('Track 1');
    expect(q('.lm-player__artist').textContent).toBe('Artist 1 · Album');
    expect(q('.lm-player__eyebrow').textContent).toBe('Now playing');
    expect(q('.lm-player__time--current').textContent).toBe('0:30');
    expect(q('.lm-player__time--duration').textContent).toBe('3:20');

    const play = q<HTMLButtonElement>('[data-action="play"]');
    expect(play.getAttribute('aria-label')).toBe('Play');
    expect(play.textContent).toBe('');
    const svg = play.querySelector('svg')!;
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    expect(svg.querySelectorAll('path').length).toBe(1);
    expect(q('[data-action="previous"]').getAttribute('aria-label')).toBe('Previous track');
    expect(q('[data-action="next"]').getAttribute('aria-label')).toBe('Next track');
    expect(q('.lm-player__transport').getAttribute('aria-label')).toBe('Playback controls');

    const options = q<HTMLButtonElement>('[data-action="options-toggle"]');
    expect(options.textContent).toBe('Show player settings');
    expect(options.getAttribute('aria-expanded')).toBe('false');
    const panel = q<HTMLElement>('.lm-player__panel');
    expect(options.getAttribute('aria-controls')).toBe(panel.id);
    expect(panel.hidden).toBe(true);
    expect(q<HTMLElement>('.lm-player__viz').hidden).toBe(false);
    expect(q<HTMLElement>('.lm-player__art').hidden).toBe(true);

    // Buttons are real buttons; every visible button has an accessible name.
    for (const button of qa<HTMLButtonElement>('button')) {
      expect(button.getAttribute('type')).toBe('button');
      const name = button.getAttribute('aria-label') ?? button.textContent ?? '';
      expect(name.trim().length).toBeGreaterThan(0);
    }
    // No emoji in rendered text.
    expect(/\p{Extended_Pictographic}/u.test(view.root.textContent ?? '')).toBe(false);
  });

  it('opens and closes the settings panel and tells the host', () => {
    const { view, q, click, calls } = mount();
    click('[data-action="options-toggle"]');
    expect(q<HTMLElement>('.lm-player__panel').hidden).toBe(false);
    expect(q<HTMLButtonElement>('[data-action="options-toggle"]').getAttribute('aria-expanded')).toBe('true');
    expect(q('[data-action="options-toggle"]').textContent).toBe('Hide player settings');
    expect(view.panelOpen).toBe(true);
    expect(calls).toContain('panel:true');
    click('[data-action="options-toggle"]');
    expect(q<HTMLElement>('.lm-player__panel').hidden).toBe(true);
    expect(calls[calls.length - 1]).toBe('panel:false');
  });

  it('switches to car mode: large targets, few controls, settings panel closed', () => {
    const { view, q, qa, click, calls, setSettings } = mount();
    click('[data-action="options-toggle"]');
    click('[data-action="car-toggle"]');
    expect(calls[calls.length - 1]).toBe('settings:{"carMode":true}');
    setSettings({ carMode: true });
    expect(view.root.dataset.car).toBe('true');
    expect(view.panelOpen).toBe(false);
    expect(q<HTMLElement>('.lm-player__panel').hidden).toBe(true);
    const carBtn = q<HTMLButtonElement>('[data-action="car-toggle"]');
    expect(carBtn.textContent).toBe('Leave car mode');
    expect(carBtn.getAttribute('aria-pressed')).toBe('true');
    // Still one compact player: title, waveform and three transport buttons.
    expect(q('.lm-player__title').textContent).toBe('Track 1');
    expect(qa('.lm-player__transport button').length).toBe(3);
    expect(qa<HTMLButtonElement>('.lm-player__transport button').every((b) => b.getAttribute('aria-label'))).toBe(true);

    // CSS: the car mode transport targets stay at or above 64 px, also on narrow phones.
    const sizes = [...CSS.matchAll(/\.lm-player\[data-car="true"\] \.lm-transport__btn(?:--primary)? \{\s*width: (\d+)px;\s*height: (\d+)px;/g)];
    expect(sizes.length).toBe(4);
    for (const match of sizes) {
      expect(Number(match[1])).toBeGreaterThanOrEqual(64);
      expect(Number(match[2])).toBeGreaterThanOrEqual(64);
    }
    // Car mode hides the visualizer, chips and the settings button.
    const hiddenInCar = /\[data-car="true"\][^{]*\.lm-player__btn-options/.test(CSS);
    expect(hiddenInCar).toBe(true);
    expect(CSS).toContain('.lm-player[data-car="true"] .lm-player__viz');

    click('[data-action="car-toggle"]');
    expect(calls[calls.length - 1]).toBe('settings:{"carMode":false}');
    setSettings({ carMode: false });
    expect(view.root.dataset.car).toBe('false');
    expect(q<HTMLElement>('.lm-player__panel').hidden).toBe(true); // panel stays closed until opened again
    expect(calls).toContain('panel:true');
  });

  it('routes transport clicks to the host and reflects playing, buffering and errors', () => {
    const { view, q, click, calls, setSettings } = mount();
    click('[data-action="play"]');
    click('[data-action="previous"]');
    click('[data-action="next"]');
    expect(calls).toEqual(['togglePlay', 'previous', 'next']);

    view.setState({ snapshot: makeSnapshot({ playing: true }) });
    const play = q<HTMLButtonElement>('[data-action="play"]');
    expect(play.getAttribute('aria-label')).toBe('Pause');
    expect(play.querySelector('path')!.getAttribute('d')).toBe('M7 5h3.6v14H7z');
    // The second path element of the pause icon is present too.
    expect(play.querySelectorAll('path').length).toBe(2);

    const status = q<HTMLElement>('.lm-player__status');
    expect(status.hidden).toBe(true);
    view.setState({ snapshot: makeSnapshot({ buffering: true }) });
    expect(status.hidden).toBe(false);
    expect(status.textContent).toBe('Loading');
    view.setState({ error: 'This track cannot be played.' });
    expect(status.textContent).toBe('This track cannot be played.');
    view.setState({ error: null, snapshot: makeSnapshot({ playing: true }) });
    expect(status.hidden).toBe(true);

    view.setState({ snapshot: makeSnapshot({ track: null, queueLength: 0, playing: false, currentTime: 0, duration: 0 }) });
    expect(q('.lm-player__title').textContent).toBe('');
    expect(q<HTMLButtonElement>('[data-action="play"]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-action="previous"]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-action="next"]').disabled).toBe(true);
  });

  it('renders speed presets, A-B loop controls and loop feedback', () => {
    const { view, q, qa, click, calls, setSettings } = mount({ settings: { speed: 1.25 } });
    const speedButtons = qa<HTMLButtonElement>('[data-action="speed"]');
    expect(speedButtons.map((b) => b.textContent)).toEqual(SPEED_PRESETS.map((s) => String(s)));
    const pressed = speedButtons.filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.dataset.speed)).toEqual(['1.25']);
    expect(pressed[0].getAttribute('aria-label')).toBe('Speed 1.25 times');
    click('[data-action="speed"][data-speed="1.5"]');
    expect(calls).toContain('speed:1.5');

    expect(q('.lm-hint').textContent).toBe('Set A at the start of the section.');
    expect(q<HTMLButtonElement>('[data-action="set-b"]').disabled).toBe(true);
    expect(q<HTMLButtonElement>('[data-action="clear-loop"]').disabled).toBe(true);
    click('[data-action="set-a"]');
    click('[data-action="set-b"]');

    view.setState({ loopFeedback: { ok: false, reason: 'too-short' } });
    expect(q('.lm-group .lm-hint').textContent).toBe('B must be at least 1 s after A.');
    view.setState({ loopFeedback: { ok: false, reason: 'no-a' } });
    expect(q('.lm-group .lm-hint').textContent).toBe('Set A first.');

    view.setState({ loopFeedback: null, snapshot: makeSnapshot({ loop: { a: 10, b: null, active: false } }) });
    expect(q<HTMLButtonElement>('[data-action="set-b"]').disabled).toBe(false);
    expect(q('.lm-group .lm-hint').textContent).toBe('A is at 0:10. Set B at the end of the section.');
    const chip = q<HTMLElement>('.lm-chip');
    expect(chip.hidden).toBe(true);

    view.setState({ snapshot: makeSnapshot({ loop: { a: 10, b: 25.5, active: true } }) });
    const activeText = 'Loop from 0:10 to 0:25.';
    expect(q('.lm-group .lm-hint').textContent).toBe(activeText);
    expect(chip.hidden).toBe(false);
    expect(chip.textContent).toBe(activeText);
    click('[data-action="clear-loop"]');
    expect(calls).toContain('clearLoop');
    setSettings({});
  });

  it('renders sleep timer choices, countdown, fade and end-of-track', () => {
    const { view, q, qa, click, calls } = mount();
    click('[data-action="sleep-minutes"][data-minutes="10"]');
    click('[data-action="sleep-end"]');
    click('[data-action="sleep-off"]');
    expect(calls).toEqual(['sleep:10', 'sleepEnd', 'sleepOff']);
    expect(q<HTMLButtonElement>('[data-action="sleep-off"]').getAttribute('aria-pressed')).toBe('true');

    view.setState({ sleep: { mode: 'duration', endsAt: 65000, remainingMs: 65000, fading: false }, sleepMinutes: 10 });
    const pressed = qa<HTMLButtonElement>('[data-action="sleep-minutes"]').filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(pressed.map((b) => b.dataset.minutes)).toEqual(['10']);
    const chips = qa<HTMLElement>('.lm-chip');
    const sleepChip = chips[1];
    expect(sleepChip.hidden).toBe(false);
    expect(sleepChip.textContent).toBe('1:05 left');

    view.setState({ sleep: { mode: 'duration', endsAt: 65000, remainingMs: 4000, fading: true } });
    expect(sleepChip.textContent).toBe('Fading out');

    view.setState({ sleep: { mode: 'end-of-track', endsAt: null, remainingMs: 0, fading: false }, sleepMinutes: null });
    expect(sleepChip.textContent).toBe('End of track');
    expect(q<HTMLButtonElement>('[data-action="sleep-end"]').getAttribute('aria-pressed')).toBe('true');
    expect(qa<HTMLButtonElement>('[data-action="sleep-minutes"]').every((b) => b.getAttribute('aria-pressed') === 'false')).toBe(true);

    view.setState({ sleep: OFF_SLEEP });
    expect(sleepChip.hidden).toBe(true);
    expect(q<HTMLButtonElement>('[data-action="sleep-off"]').getAttribute('aria-pressed')).toBe('true');
  });

  it('sends every settings control to the host and shows the current values', () => {
    const { view, q, qa, click, input, calls, setSettings } = mount();
    const panel = q<HTMLElement>('.lm-player__panel');

    const crossfade = panel.querySelector<HTMLInputElement>('[data-control="crossfade"]')!;
    expect(crossfade.min).toBe('0');
    expect(crossfade.max).toBe('12');
    crossfade.value = '4';
    input(crossfade);
    expect(calls).toContain('settings:{"crossfadeSeconds":4}');
    setSettings({ crossfadeSeconds: 4 });
    expect(panel.querySelector('[data-control="crossfade"]')!.parentElement!.querySelector('output')!.textContent).toBe('4 s');
    setSettings({ crossfadeSeconds: 0 });
    expect(panel.querySelector('[data-control="crossfade"]')!.parentElement!.querySelector('output')!.textContent).toBe('Off');

    const gapless = panel.querySelector<HTMLInputElement>('[data-control="gapless"]')!;
    gapless.checked = false;
    input(gapless);
    expect(calls).toContain('settings:{"gapless":false}');
    setSettings({ gapless: false });
    expect(gapless.checked).toBe(false);

    const eqEnable = panel.querySelector<HTMLInputElement>('[data-control="eqEnabled"]')!;
    eqEnable.checked = true;
    input(eqEnable);
    expect(calls).toContain('eq:{"enabled":true}');

    const preset = panel.querySelector<HTMLSelectElement>('[data-control="eqPreset"]')!;
    expect(Array.from(preset.options).map((o) => o.value)).toEqual(Object.keys(EQ_PRESET_LABEL_KEYS));
    preset.value = 'rock';
    input(preset);
    const presetCall = calls[calls.length - 1];
    expect(presetCall.startsWith('eq:')).toBe(true);
    const presetPatch = JSON.parse(presetCall.slice(3));
    expect(presetPatch.preset).toBe('rock');
    expect(presetPatch.gains).toEqual([...EQ_PRESETS.rock]);

    // Band sliders: ten bands, aria labels with frequency and gain, custom edits.
    const bands = qa<HTMLInputElement>('[data-eq-band]');
    expect(bands.length).toBe(10);
    expect(bands[1].getAttribute('aria-label')).toBe('62 hertz: 0 decibel');
    expect(bands[1].min).toBe('-12');
    expect(bands[1].max).toBe('12');
    bands[2].value = '6';
    input(bands[2]);
    const bandCall = calls[calls.length - 1];
    expect(bandCall.startsWith('eq:')).toBe(true);
    const bandPatch = JSON.parse(bandCall.slice(3));
    expect(bandPatch.preset).toBe('custom');
    expect(bandPatch.gains[2]).toBe(6);

    setSettings({ eq: { enabled: true, preset: 'custom', gains: [0, 0, 6, 0, 0, 0, 0, 0, 0, 0] } });
    const bandBox = bands[2].closest('.lm-eq__band') as HTMLElement;
    expect((bandBox.querySelector('output') as HTMLElement).textContent).toBe('+6 dB');
    expect(bands[2].getAttribute('aria-label')).toBe('125 hertz: +6 decibel');
    expect(bandBox.dataset.off).toBe('false');
    setSettings({ eq: { enabled: false, preset: 'custom', gains: [0, 0, 6, 0, 0, 0, 0, 0, 0, 0] } });
    expect(bandBox.dataset.off).toBe('true');

    const bass = panel.querySelector<HTMLInputElement>('[data-control="bass"]')!;
    bass.value = '5';
    input(bass);
    expect(calls).toContain('settings:{"bassBoostDb":5}');
    setSettings({ bassBoostDb: 5 });
    expect(bass.parentElement!.querySelector('output')!.textContent).toBe('+5 dB');

    const normalize = panel.querySelector<HTMLInputElement>('[data-control="normalize"]')!;
    const target = panel.querySelector<HTMLInputElement>('[data-control="targetLoudness"]')!;
    expect(target.disabled).toBe(true);
    normalize.checked = true;
    input(normalize);
    expect(calls).toContain('settings:{"normalizeLoudness":true}');
    setSettings({ normalizeLoudness: true });
    expect(target.disabled).toBe(false);
    target.value = '-12';
    input(target);
    expect(calls).toContain('settings:{"targetLoudness":-12}');
    setSettings({ targetLoudness: -12 });
    expect(target.parentElement!.querySelector('output')!.textContent).toBe('-12 LUFS');

    const quality = panel.querySelector<HTMLSelectElement>('[data-control="quality"]')!;
    expect(Array.from(quality.options).map((o) => o.value)).toEqual(['auto', 'low', 'normal', 'high', 'lossless']);
    quality.value = 'lossless';
    input(quality);
    expect(calls).toContain('settings:{"quality":"lossless"}');

    const saver = panel.querySelector<HTMLInputElement>('[data-control="dataSaver"]')!;
    saver.checked = true;
    input(saver);
    expect(calls).toContain('settings:{"dataSaver":true}');

    const visualizer = panel.querySelector<HTMLInputElement>('[data-control="visualizer"]')!;
    visualizer.checked = false;
    input(visualizer);
    expect(calls).toContain('settings:{"visualizer":false}');
    view.setState({ settings: normalizeSettings({ visualizer: false }) });
    expect(q<HTMLElement>('.lm-player__viz').hidden).toBe(true);

    const cover = panel.querySelector<HTMLInputElement>('[data-control="coverBackground"]')!;
    cover.checked = false;
    input(cover);
    expect(calls).toContain('settings:{"coverBackground":false}');
    setSettings({ visualizer: true, coverBackground: true });
    view.setState({ settings: normalizeSettings({}) });
    expect(gapless.checked).toBe(true);
    click('[data-action="speed"][data-speed="1"]');
    expect(calls).toContain('speed:1');
  });

  it('renders storage numbers, handles busy and unsupported states, and clears categories', () => {
    const { view, q, qa, click, calls } = mount();
    click('[data-action="options-toggle"]');
    view.setState({ storageBusy: true, storage: null });
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('Calculating storage…');
    expect(qa<HTMLButtonElement>('.lm-player__panel button').find((b) => b.dataset.action === 'storage-refresh')!.disabled).toBe(true);

    view.setState({ storageBusy: false, storage: makeReport() });
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('2 MB of 4 MB used');
    const items = qa<HTMLElement>('.lm-storage__item');
    expect(items.length).toBe(3);
    expect(items[0].querySelector('.lm-storage__name')!.textContent).toBe('Waveform cache');
    expect(items[0].querySelector('.lm-storage__bytes')!.textContent).toBe('1.2 kB');
    expect(items[1].querySelector('.lm-storage__bytes')!.textContent).toBe('300 B');
    const clearButtons = qa<HTMLButtonElement>('[data-action="storage-clear"]');
    expect(clearButtons[0].getAttribute('aria-label')).toBe('Clear Waveform cache');
    expect(clearButtons[2].disabled).toBe(true);
    clearButtons[0].click();
    expect(calls).toContain('clearStorage:peaks');
    click('[data-action="storage-refresh"]');
    expect(calls).toContain('refreshStorage');

    view.setState({ storage: makeReport({ supported: false, usage: 1500, quota: 0, percentUsed: 0, categoryTotal: 1500 }), storageBusy: false });
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('1.5 kB used');
    view.setState({ storage: makeReport({ supported: false, usage: 0, quota: 0, percentUsed: 0, categoryTotal: 0, categories: [] }) });
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('This browser does not report storage numbers.');
    view.setState({ storage: null, storageBusy: false, storageError: 'No storage' });
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('No storage');
  });

  it('updates times, waveform peaks and scrubbing through the waveform', () => {
    const { dom: d, view, q, calls } = mount();
    const wave = q<HTMLElement>('.lm-wave');
    expect(wave.getAttribute('aria-label')).toBe('Seek in Track 1');
    expect(wave.getAttribute('aria-valuenow')).toBe('30');
    expect(view.waveform.getDuration()).toBe(200);

    view.setPosition(65, 200);
    expect(q('.lm-player__time--current').textContent).toBe('1:05');
    expect(wave.getAttribute('aria-valuenow')).toBe('65');
    expect(wave.getAttribute('aria-valuetext')).toBe('1:05 of 3:20');
    view.setPosition(10, 220);
    expect(q('.lm-player__time--duration').textContent).toBe('3:40');
    expect(wave.getAttribute('aria-valuemax')).toBe('220');

    view.setPeaks(new Float32Array(32).fill(0.6));
    expect(view.getState().peaks?.length).toBe(32);

    // Touch drag on the 390 px bar: live preview follows, release commits.
    view.setPosition(0, 200);
    wave.dispatchEvent(d.pointer('pointerdown', { clientX: 195, pointerType: 'touch', pointerId: 3 }));
    wave.dispatchEvent(d.pointer('pointerup', { clientX: 195, pointerType: 'touch', pointerId: 3 }));
    expect(calls).toContain('preview:100');
    expect(calls).toContain('seek:100');
  });

  it('applies the cover palette as CSS variables and waveform colours', () => {
    const { view, q } = mount();
    const palette = derivePalette({ r: 200, g: 60, b: 40 });
    view.setPalette(palette);
    expect(view.root.style.getPropertyValue('--lm-player-bg')).toBe(rgbToHex(palette.background));
    expect(view.root.style.getPropertyValue('--lm-player-accent')).toBe(rgbToHex(palette.accent));
    const fakeCtx = (q<HTMLCanvasElement>('.lm-wave__canvas').getContext('2d') as unknown) as {
      roundRects: Array<{ style: string }>;
    };
    expect(fakeCtx.roundRects.some((r) => r.style === rgbToHex(palette.wavePlayed))).toBe(true);
    expect(fakeCtx.roundRects.some((r) => r.style === rgbToHex(palette.waveUnplayed))).toBe(true);
    view.setPalette(null);
    expect(view.root.style.getPropertyValue('--lm-player-bg')).toBe('');
  });

  it('shows artwork and switches the whole panel to German', () => {
    const { view, q, qa } = mount();
    view.setState({ artworkUrl: 'https://art.test/1-640.jpg' });
    expect(q<HTMLElement>('.lm-player__art').hidden).toBe(false);
    expect(q<HTMLImageElement>('.lm-player__art img').getAttribute('src')).toBe('https://art.test/1-640.jpg');
    expect(q<HTMLImageElement>('.lm-player__art img').getAttribute('alt')).toBe('');

    view.setState({
      locale: 'de',
      snapshot: makeSnapshot({ playing: true, loop: { a: 10, b: 25, active: true } }),
    });
    expect(view.root.getAttribute('lang')).toBe('de');
    expect(view.root.getAttribute('aria-label')).toBe('Player');
    expect(q('.lm-player__eyebrow').textContent).toBe('Aktuell');
    expect(q('[data-action="play"]').getAttribute('aria-label')).toBe('Pause');
    expect(q('[data-action="previous"]').getAttribute('aria-label')).toBe('Vorheriger Titel');
    expect(q('[data-action="options-toggle"]').textContent).toBe('Player-Einstellungen einblenden');
    expect(q('[data-action="set-a"]').textContent).toBe('A setzen');
    expect(q('[data-action="set-b"]').textContent).toBe('B setzen');
    expect(q('[data-action="clear-loop"]').textContent).toBe('Schleife löschen');
    expect(q('.lm-group .lm-hint').textContent).toBe('Schleife von 0:10 bis 0:25.');
    expect(q('[data-action="sleep-minutes"][data-minutes="10"]').textContent).toBe('10 Min.');
    expect(q('.lm-player__transport').getAttribute('aria-label')).toBe('Wiedergabesteuerung');
    const wave = q('.lm-wave');
    expect(wave.getAttribute('aria-label')).toBe('In Track 1 spulen');
    expect(wave.getAttribute('aria-valuetext')).toBe('0:30 von 3:20');
    const quality = q<HTMLSelectElement>('[data-control="quality"]');
    expect(Array.from(quality.options).map((o) => o.textContent)).toEqual([
      'Automatisch',
      'Niedrig',
      'Normal',
      'Hoch',
      'Verlustfrei',
    ]);
    const preset = q<HTMLSelectElement>('[data-control="eqPreset"]');
    expect(preset.options[0].textContent).toBe('Neutral');
    expect(preset.options[6].textContent).toBe('Eigene');

    view.setState({ storage: makeReport(), storageBusy: false });
    const items = qa<HTMLElement>('.lm-storage__item');
    expect(items[0].querySelector('.lm-storage__name')!.textContent).toBe('Wellenform-Cache');
    expect(items[0].querySelector('.lm-storage__bytes')!.textContent).toBe('1,2 kB');
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('2 MB von 4 MB belegt');
  });

  it('removes the panel and its listeners on destroy', () => {
    const { view, click, calls } = mount();
    view.destroy();
    expect(view.root.parentNode).toBeNull();
    click('[data-action="play"]');
    expect(calls).toEqual([]);
  });

  it('describes A-B loop states in both languages', () => {
    expect(loopStatusText('en', { a: null, b: null, active: false }, null)).toBe('Set A at the start of the section.');
    expect(loopStatusText('de', { a: null, b: null, active: false }, null)).toBe('A am Anfang des Abschnitts setzen.');
    expect(loopStatusText('de', { a: 5, b: null, active: false }, null)).toBe('A liegt bei 0:05. B am Ende des Abschnitts setzen.');
    expect(loopStatusText('de', { a: 5, b: 9, active: true }, null)).toBe('Schleife von 0:05 bis 0:09.');
    expect(loopStatusText('de', { a: 5, b: 5.2, active: false }, loopFeedbackFromResult({ ok: false, reason: 'too-short', state: { a: 5, b: null, active: false } }))).toBe('B muss mindestens 1 s nach A liegen.');
    expect(loopStatusText('en', { a: null, b: null, active: false }, loopFeedbackFromResult({ ok: false, reason: 'no-a', state: { a: null, b: null, active: false } }))).toBe('Set A first.');
    expect(loopFeedbackFromResult({ ok: true, state: { a: 1, b: 3, active: true } })).toBeNull();
  });
});

describe('player.css layout rules', () => {
  it('keeps the player a compact card and the panel inside a bounded height', () => {
    const root = cssBlock('.lm-player');
    expect(root).toContain('max-width: 720px');
    expect(root).toContain('margin-inline: auto');
    expect(root).not.toMatch(/100vh|100vw/);
    const panel = cssBlock('.lm-player__panel');
    expect(panel).toContain('max-height');
    expect(panel).toContain('overflow-y: auto');
  });

  it('gives touch controls at least 44 px targets and disables native gestures on the waveform', () => {
    expect(cssBlock('.lm-btn')).toContain('min-height: 44px');
    expect(cssBlock('.lm-seg__btn')).toContain('min-height: 44px');
    expect(cssBlock('.lm-transport__btn')).toContain('min-height: 44px');
    expect(cssBlock('.lm-check')).toContain('min-height: 44px');
    expect(cssBlock('.lm-range')).toContain('min-height: 44px');
    expect(cssBlock('.lm-wave')).toContain('touch-action: none');
    expect(CSS).toContain('prefers-reduced-motion: reduce');
  });

  it('scopes every rule under the player prefix', () => {
    const clean = CSS.replace(/\/\*[\s\S]*?\*\//g, '');
    const selectors: string[] = [];
    let buffer = '';
    for (const ch of clean) {
      if (ch === '{') {
        const selector = buffer.trim();
        buffer = '';
        if (selector && !selector.startsWith('@')) selectors.push(selector);
      } else if (ch === '}') {
        buffer = '';
      } else {
        buffer += ch;
      }
    }
    expect(selectors.length).toBeGreaterThan(40);
    for (const selector of selectors) {
      for (const part of selector.split(',')) {
        const trimmed = part.trim();
        if (trimmed === '.lm-sr-only') continue;
        expect(trimmed.startsWith('.lm-')).toBe(true);
      }
    }
  });
});
