import { afterEach, describe, expect, it } from './_test-api';
import { PlayerApp, createPlayerApp, type PlayerAppOptions } from '../../src/features/player/app';
import { MemoryPeakStore } from '../../src/features/player/peaks';
import { CoverPaletteService, derivePalette, rgbToHex } from '../../src/features/player/palette';
import { EQ_PRESETS, SETTINGS_STORAGE_KEY } from '../../src/features/player/audio-settings';
import {
  FakeDeck,
  FakeMediaSession,
  ManualScheduler,
  MemoryKeyValueStore,
  createDom,
  makeBuffer,
  makeTracks,
  solidPixels,
  type TestDom,
} from './helpers';

const flush = async (times = 5): Promise<void> => {
  for (let i = 0; i < times; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('PlayerApp wiring', () => {
  const openDoms: TestDom[] = [];
  const openApps: PlayerApp[] = [];

  afterEach(() => {
    for (const app of openApps.splice(0)) app.destroy();
    for (const dom of openDoms.splice(0)) dom.cleanup();
  });

  function setupApp(overrides: Partial<PlayerAppOptions> = {}, tracks = makeTracks(3)) {
    const dom = createDom();
    openDoms.push(dom);
    const container = dom.document.createElement('div');
    dom.document.body.appendChild(container);
    const scheduler = new ManualScheduler();
    const decks: Record<'a' | 'b', FakeDeck> = { a: new FakeDeck('a'), b: new FakeDeck('b') };
    const media = new FakeMediaSession();
    const kv = new MemoryKeyValueStore();
    const peakStore = new MemoryPeakStore();
    const counters = { fetches: 0, decodes: 0, paletteLoads: 0 };
    const paletteService = new CoverPaletteService({
      storage: kv,
      loadPixels: async (url) => {
        counters.paletteLoads += 1;
        return solidPixels(9, url.includes('2-') ? [200, 60, 40, 255] : [30, 90, 200, 255]);
      },
    });
    const palettes: Array<ReturnType<typeof derivePalette> | null> = [];
    const trackChanges: Array<{ id: string; reason: string }> = [];
    const errors: Error[] = [];
    const app = createPlayerApp({
      container,
      tracks,
      locale: 'en',
      storage: kv,
      peakStore,
      scheduler,
      mediaSession: media,
      metadataFactory: (init) => ({ ...init }),
      peaks: {
        buckets: 16,
        fetch: async () => {
          counters.fetches += 1;
          return new ArrayBuffer(8);
        },
        decode: async () => {
          counters.decodes += 1;
          return makeBuffer({ frames: 800, channels: 1, sampleRate: 800, amplitude: 0.25 });
        },
      },
      paletteService,
      createDeck: (slot) => decks[slot],
      storageEstimate: async () => ({ usage: 2_000_000, quota: 4_000_000 }),
      storagePersisted: async () => true,
      onPalette: (palette) => palettes.push(palette),
      onTrackChange: (track, reason) => trackChanges.push({ id: track.id, reason }),
      onError: (error) => errors.push(error),
      ...overrides,
    });
    openApps.push(app);
    const q = <T extends Element>(selector: string): T => container.querySelector(selector) as T;
    const qa = <T extends Element>(selector: string): T[] => Array.from(container.querySelectorAll(selector)) as T[];
    const click = (selector: string): void => q<HTMLElement>(selector).click();
    return { dom, container, scheduler, decks, media, kv, peakStore, paletteService, app, counters, palettes, trackChanges, errors, q, qa, click };
  }

  it('mounts the panel, loads the first track and wires Media Session, peaks, palette and storage', async () => {
    const { app, media, counters, palettes, trackChanges, peakStore, kv, paletteService, q } = setupApp();
    await flush();

    expect(app.view).not.toBeNull();
    expect(q('.lm-player__title').textContent).toBe('Track 1');
    expect(q('.lm-player__artist').textContent).toBe('Artist 1 · Album');

    // Media Session: metadata, handlers, playback state, position state.
    expect(media.metadata).toMatchObject({ title: 'Track 1', artist: 'Artist 1', album: 'Album' });
    expect((media.metadata as { artwork: unknown[] }).artwork.length).toBe(2);
    expect(media.playbackState).toBe('paused');
    expect(media.positionCalls[0]).toEqual({ duration: 200, position: 0, playbackRate: 1 });
    for (const action of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekbackward', 'seekforward']) {
      expect(typeof media.handlers.get(action)).toBe('function');
    }

    // Peaks: decoded once and cached, then shown on the waveform.
    expect(trackChanges).toEqual([{ id: 't1', reason: 'load' }]);
    expect(counters.fetches).toBe(1);
    expect(counters.decodes).toBe(1);
    expect(peakStore.size).toBe(1);
    expect(app.view!.getState().peaks?.length).toBe(16);

    // Cover palette from the cover art, applied as CSS variables and reported to the shell.
    const expected = derivePalette({ r: 30, g: 90, b: 200 });
    expect(app.palette).toEqual(expected);
    expect(palettes[palettes.length - 1]).toEqual(expected);
    expect(q<HTMLElement>('.lm-player').style.getPropertyValue('--lm-player-bg')).toBe(rgbToHex(expected.background));
    expect(kv.getItem(paletteService.cacheKey('https://art.test/1-640.jpg'))).toBe('#1e5ac8');
    expect(counters.paletteLoads).toBe(1);
    expect(palettes.some((p) => p === null)).toBe(true); // neutral palette while the cover loads

    // Storage report: browser numbers plus per-category byte counts.
    const report = app.storageState.report!;
    expect(report.supported).toBe(true);
    expect(report.usage).toBe(2_000_000);
    expect(report.quota).toBe(4_000_000);
    expect(report.persisted).toBe(true);
    expect(report.percentUsed).toBe(50);
    expect(report.categories.map((c) => c.id)).toEqual(['peaks', 'palette', 'settings']);
    expect(report.categories[0].bytes).toBe(24 + 16);
    expect(report.categories[1].bytes).toBeGreaterThan(0);
    // Nothing is saved to the settings key until the user changes a setting.
    expect(report.categories[2].bytes).toBe(0);
  });

  it('serves peaks from the cache on the next play and skips decoding under data saver', async () => {
    const { app, counters, media, decks, q } = setupApp();
    await flush();

    // Same track again: cache hit, no fetch, no decode.
    app.updateTracks(makeTracks(3), { startIndex: 0 });
    await flush();
    expect(counters.fetches).toBe(1);
    expect(counters.decodes).toBe(1);
    expect(app.view!.getState().peaks?.length).toBe(16);

    // Data saver: low quality, no preload, small artwork, no decode or download for a new track.
    app.setDataSaver(true);
    expect(app.getPolicy().effectiveQuality).toBe('low');
    expect(app.getPolicy().preload).toBe('none');
    expect(app.getPolicy().decodePeaks).toBe(false);
    app.updateTracks(makeTracks(3), { startIndex: 2 });
    await flush();
    expect(counters.fetches).toBe(1);
    expect(counters.decodes).toBe(1);
    expect(app.view!.getState().peaks).toBeNull();
    expect(app.view!.getState().artworkUrl).toBe('https://art.test/3-96.jpg');
    expect((media.metadata as { artwork: Array<{ sizes: string }> }).artwork.map((a) => a.sizes)).toEqual(['96x96']);
    expect(decks.b.paused).toBe(true);
    expect(q<HTMLImageElement>('.lm-player__art img').getAttribute('src')).toBe('https://art.test/3-96.jpg');

    // A cached track still shows its waveform while saving data.
    app.updateTracks(makeTracks(3), { startIndex: 0 });
    await flush();
    expect(app.view!.getState().peaks?.length).toBe(16);
    expect(counters.fetches).toBe(1);
  });

  it('plays and pauses through the panel button and the Media Session handlers', async () => {
    const { app, decks, media, scheduler, click, q } = setupApp();
    await flush();

    click('[data-action="play"]');
    expect(app.core.isPlaying).toBe(true);
    expect(decks.a.paused).toBe(false);
    expect(media.playbackState).toBe('playing');
    expect(q('[data-action="play"]').getAttribute('aria-label')).toBe('Pause');
    expect(media.positionCalls[media.positionCalls.length - 1]).toEqual({ duration: 200, position: 0, playbackRate: 1 });

    // Position state is pushed at most once per second while playing.
    decks.a.currentTime = 12.5;
    scheduler.advance(40);
    expect(media.positionCalls[media.positionCalls.length - 1].position).toBe(0);
    const pushesBefore = media.positionCalls.length;
    scheduler.advance(960);
    const pushes = media.positionCalls.length - pushesBefore;
    expect(pushes).toBeGreaterThanOrEqual(1);
    expect(pushes).toBeLessThanOrEqual(2);
    expect(media.positionCalls[media.positionCalls.length - 1]).toEqual({ duration: 200, position: 12.5, playbackRate: 1 });

    media.trigger('pause');
    expect(app.core.isPlaying).toBe(false);
    expect(media.playbackState).toBe('paused');
    expect(q('[data-action="play"]').getAttribute('aria-label')).toBe('Play');
    expect(scheduler.pending()).toBe(0);

    media.trigger('play');
    expect(app.core.isPlaying).toBe(true);
    media.trigger('seekto', { seekTime: 77 });
    expect(decks.a.currentTime).toBe(77);
    expect(media.positionCalls[media.positionCalls.length - 1]).toEqual({ duration: 200, position: 77, playbackRate: 1 });
    media.trigger('seekforward', { seekOffset: 10 });
    expect(decks.a.currentTime).toBe(87);
    media.trigger('seekbackward', { seekOffset: 20 });
    expect(decks.a.currentTime).toBe(67);

    media.trigger('nexttrack');
    expect(app.core.currentTrack?.id).toBe('t2');
    expect(media.metadata).toMatchObject({ title: 'Track 2' });
    media.trigger('previoustrack');
    expect(app.core.currentTrack?.id).toBe('t1');
    expect(app.core.isPlaying).toBe(true);
  });

  it('advances gaplessly into the next track and refreshes title, metadata, palette and peaks', async () => {
    const { app, decks, media, scheduler, counters, trackChanges, palettes, q, click } = setupApp();
    await flush();
    click('[data-action="play"]');
    decks.a.currentTime = 199.95;
    scheduler.advance(40);

    expect(app.core.currentTrack?.id).toBe('t2');
    expect(app.core.activeSlot).toBe('b');
    expect(media.metadata).toMatchObject({ title: 'Track 2', artist: 'Artist 2' });
    expect(q('.lm-player__title').textContent).toBe('Track 2');
    expect(trackChanges[trackChanges.length - 1]).toEqual({ id: 't2', reason: 'auto' });

    await flush();
    expect(counters.fetches).toBe(2);
    expect(app.view!.getState().peaks?.length).toBe(16);
    const expected = derivePalette({ r: 200, g: 60, b: 40 });
    expect(app.palette).toEqual(expected);
    expect(palettes[palettes.length - 1]).toEqual(expected);
    expect(q<HTMLElement>('.lm-player').style.getPropertyValue('--lm-player-bg')).toBe(rgbToHex(expected.background));
    expect(app.view!.getState().artworkUrl).toBe('https://art.test/2-640.jpg');
  });

  it('keeps playing when the catalog changes and cleans up everything on destroy', async () => {
    const { app, decks, media, container, scheduler, click } = setupApp();
    await flush();
    click('[data-action="play"]');
    app.updateTracks(makeTracks(2), { startIndex: 1 });
    expect(app.core.currentTrack?.id).toBe('t2');
    expect(app.core.isPlaying).toBe(true);
    expect(decks.a.track?.id).toBe('t2');
    expect(decks.a.paused).toBe(false);
    expect(container.querySelectorAll('audio').length).toBe(2);
    expect(container.querySelector('.lm-player')).not.toBeNull();

    app.destroy();
    expect(container.querySelector('.lm-player')).toBeNull();
    expect(container.querySelectorAll('audio').length).toBe(0);
    expect(media.metadata).toBeNull();
    expect(media.playbackState).toBe('none');
    expect(media.handlers.get('play')).toBeNull();
    expect(media.handlers.get('seekto')).toBeNull();
    expect(decks.a.paused).toBe(true);
    expect(scheduler.pending()).toBe(0);
    expect(() => app.destroy()).not.toThrow();
  });

  it('gives A-B loop feedback in the panel and wraps playback at B', async () => {
    const { app, decks, scheduler, click, q } = setupApp();
    await flush();
    click('[data-action="options-toggle"]');
    expect(q<HTMLElement>('.lm-player__panel').hidden).toBe(false);
    click('[data-action="play"]');

    decks.a.currentTime = 20;
    click('[data-action="set-a"]');
    expect(q('.lm-group .lm-hint').textContent).toBe('A is at 0:20. Set B at the end of the section.');

    decks.a.currentTime = 20.5;
    click('[data-action="set-b"]');
    expect(q('.lm-group .lm-hint').textContent).toBe('B must be at least 1 s after A.');

    decks.a.currentTime = 30;
    click('[data-action="set-b"]');
    expect(q('.lm-group .lm-hint').textContent).toBe('Loop from 0:20 to 0:30.');
    expect(q('.lm-chip').hidden).toBe(false);

    decks.a.currentTime = 30.4;
    scheduler.advance(40);
    expect(decks.a.currentTime).toBe(20);
    expect(app.core.currentTrack?.id).toBe('t1');

    click('[data-action="clear-loop"]');
    expect(app.core.snapshot.loop.active).toBe(false);
    expect(q('.lm-group .lm-hint').textContent).toBe('Set A at the start of the section.');
    expect(q('.lm-chip').hidden).toBe(true);
  });

  it('runs the sleep timer: countdown fade-out and pause, then end-of-track stop', async () => {
    const { app, decks, scheduler, click, qa, q } = setupApp();
    await flush();
    click('[data-action="options-toggle"]');
    click('[data-action="play"]');
    click('[data-action="sleep-minutes"][data-minutes="5"]');
    expect(app.sleepTimer.state.mode).toBe('duration');
    expect(app.sleepTimer.state.remainingMs).toBe(300000);
    expect(qa<HTMLElement>('.lm-chip')[1].textContent).toBe('5:00 left');
    expect(q<HTMLElement>('.lm-player__status').hidden).toBe(true);

    scheduler.advance(295000); // the fade starts with 5 s left
    expect(app.sleepTimer.state.fading).toBe(true);
    expect(qa<HTMLElement>('.lm-chip')[1].textContent).toBe('Fading out');
    expect(decks.a.gainCalls[decks.a.gainCalls.length - 1]).toEqual({ value: 0, seconds: 5, shape: 'out' });

    scheduler.advance(5250);
    expect(app.sleepTimer.state.mode).toBe('off');
    expect(app.core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(decks.a.gain).toBe(1);
    expect(qa<HTMLElement>('.lm-chip')[1].hidden).toBe(true);
    expect(scheduler.pending()).toBe(0);

    // End of track: no crossfade and no auto advance; the player stops when the track ends.
    app.updateSettings({ crossfadeSeconds: 4 });
    click('[data-action="sleep-end"]');
    expect(app.sleepTimer.state.mode).toBe('end-of-track');
    expect(qa<HTMLElement>('.lm-chip')[1].textContent).toBe('End of track');
    click('[data-action="play"]');
    decks.a.currentTime = 199.95;
    scheduler.advance(40);
    expect(app.core.currentTrack?.id).toBe('t1');
    expect(app.core.snapshot.fading).toBe(false);
    decks.a.finish();
    expect(app.core.isPlaying).toBe(false);
    expect(app.core.currentTrack?.id).toBe('t1');
    expect(app.sleepTimer.state.mode).toBe('off');
    expect(scheduler.pending()).toBe(0);
  });

  it('applies settings to the core, the decks and the saved JSON', async () => {
    const { app, decks, kv, q } = setupApp();
    await flush();

    app.updateSettings({ crossfadeSeconds: 4, gapless: false });
    expect(app.core.snapshot.crossfadeSeconds).toBe(4);
    expect(app.core.snapshot.gapless).toBe(false);
    expect(JSON.parse(kv.getItem(SETTINGS_STORAGE_KEY)!).crossfadeSeconds).toBe(4);

    app.setSpeed(1.5);
    expect(decks.a.rate).toBe(1.5);
    expect(decks.b.rate).toBe(1.5);
    expect(app.core.snapshot.speed).toBe(1.5);
    expect(JSON.parse(kv.getItem(SETTINGS_STORAGE_KEY)!).speed).toBe(1.5);

    app.updateEq({ preset: 'rock' });
    expect(app.settings.eq.preset).toBe('rock');
    expect(app.settings.eq.gains).toEqual([...EQ_PRESETS.rock]);
    app.updateEq({ enabled: true });
    expect(app.settings.eq.enabled).toBe(true);
    expect(app.settings.eq.preset).toBe('rock');
    // A known preset stays in charge if only gains are sent.
    app.updateEq({ gains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(app.settings.eq.preset).toBe('rock');
    expect(app.settings.eq.gains[0]).toBe(EQ_PRESETS.rock[0]);
    app.updateEq({ preset: 'custom', gains: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] });
    expect(app.settings.eq.preset).toBe('custom');
    expect(app.settings.eq.gains[9]).toBe(10);

    app.setCarMode(true);
    expect(q<HTMLElement>('.lm-player').dataset.car).toBe('true');
    expect(JSON.parse(kv.getItem(SETTINGS_STORAGE_KEY)!).carMode).toBe(true);
    app.setCarMode(false);

    expect(app.getPolicy().effectiveQuality).toBe('high');
    app.setDataSaver(true);
    expect(app.getPolicy().effectiveQuality).toBe('low');
    app.setDataSaver(false);
    expect(app.getPolicy().effectiveQuality).toBe('high');

    app.updateSettings({ targetLoudness: -100, bassBoostDb: 99 });
    expect(app.settings.targetLoudness).toBe(-24);
    expect(app.settings.bassBoostDb).toBe(12);
  });

  it('removes the cover palette when cover colours are turned off and brings it back', async () => {
    const { app, q } = setupApp();
    await flush();
    expect(app.palette).not.toBeNull();
    app.updateSettings({ coverBackground: false });
    expect(app.palette).toBeNull();
    expect(q<HTMLElement>('.lm-player').style.getPropertyValue('--lm-player-bg')).toBe('');
    app.updateSettings({ coverBackground: true });
    await flush();
    expect(app.palette).toEqual(derivePalette({ r: 30, g: 90, b: 200 }));
    expect(q<HTMLElement>('.lm-player').style.getPropertyValue('--lm-player-bg')).not.toBe('');
  });

  it('shows storage numbers when the panel opens and clears a category', async () => {
    const { app, peakStore, kv, click, q, qa } = setupApp();
    await flush();
    click('[data-action="options-toggle"]');
    await flush();
    expect(q('.lm-group:last-child .lm-hint').textContent).toBe('2 MB of 4 MB used');
    const rows = qa<HTMLElement>('.lm-storage__item');
    expect(rows.length).toBe(3);
    expect(rows[0].querySelector('.lm-storage__name')!.textContent).toBe('Waveform cache');
    expect(rows[0].querySelector('.lm-storage__bytes')!.textContent).toBe('40 B');

    click('.lm-storage__item [data-category="peaks"]');
    await flush();
    expect(peakStore.size).toBe(0);
    const firstRow = qa<HTMLElement>('.lm-storage__item')[0];
    expect(firstRow.querySelector('.lm-storage__bytes')!.textContent).toBe('0 B');
    expect(firstRow.querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
    expect(app.storageState.report?.categories[0].bytes).toBe(0);

    // A saved setting shows up in the settings row and can be cleared.
    const kvBefore = kv.map.size;
    app.updateSettings({ gapless: false });
    app.refreshStorage();
    await flush();
    const settingsRow = qa<HTMLElement>('.lm-storage__item')[2];
    expect(settingsRow.querySelector('.lm-storage__bytes')!.textContent).not.toBe('0 B');
    expect(settingsRow.querySelector<HTMLButtonElement>('button')!.disabled).toBe(false);
    settingsRow.querySelector<HTMLElement>('button')!.click();
    await flush();
    expect(kv.getItem(SETTINGS_STORAGE_KEY)).toBeNull();
    // Only the cover colour entry stays in the store.
    expect(kv.map.size).toBe(kvBefore);
    expect(qa<HTMLElement>('.lm-storage__item')[2].querySelector<HTMLButtonElement>('button')!.disabled).toBe(true);
    // In-memory settings stay active after clearing the saved copy.
    expect(app.settings.gapless).toBe(false);
  });

  it('switches the locale live and shows track errors from the core', async () => {
    const { app, decks, errors, click, q } = setupApp();
    await flush();
    app.setLocale('de');
    expect(q('.lm-player').getAttribute('lang')).toBe('de');
    expect(q('[data-action="play"]').getAttribute('aria-label')).toBe('Abspielen');
    expect(q('.lm-player__eyebrow').textContent).toBe('Aktuell');

    decks.a.playError = new Error('decode failed');
    click('[data-action="play"]');
    await flush();
    expect(errors.length).toBe(1);
    expect(app.core.isPlaying).toBe(false);
    expect(q<HTMLElement>('.lm-player__status').hidden).toBe(false);
    expect(q('.lm-player__status').textContent).toBe('Dieser Titel kann nicht abgespielt werden.');

    decks.a.playError = null;
    click('[data-action="play"]');
    await flush();
    expect(app.core.isPlaying).toBe(true);
    expect(q<HTMLElement>('.lm-player__status').hidden).toBe(true);
  });

  it('works without the panel and supports the autoplay option', async () => {
    const headless = setupApp({ mountUi: false });
    await flush();
    expect(headless.app.view).toBeNull();
    expect(headless.q('.lm-player')).toBeNull();
    expect(headless.app.core.currentTrack?.id).toBe('t1');
    headless.app.play();
    expect(headless.app.core.isPlaying).toBe(true);
    headless.app.pause();
    expect(headless.app.core.isPlaying).toBe(false);
    expect(headless.app.next()).toBe(true);
    expect(headless.app.core.currentTrack?.id).toBe('t2');
    expect(headless.app.core.isPlaying).toBe(false);

    const auto = setupApp({ autoplay: true });
    await flush();
    expect(auto.app.core.isPlaying).toBe(true);
    expect(auto.decks.a.paused).toBe(false);
    expect(auto.media.playbackState).toBe('playing');
  });
});
