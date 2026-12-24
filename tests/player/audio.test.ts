import { describe, expect, it } from './_test-api';
import {
  BASS_BOOST_FREQ_HZ,
  CROSSFADE_MAX_SECONDS,
  EQ_FREQS,
  EQ_PRESETS,
  EQ_PRESET_IDS,
  SETTINGS_STORAGE_KEY,
  SPEED_PRESETS,
  TARGET_LOUDNESS_DEFAULT,
  defaultSettings,
  loadSettings,
  normalizeSettings,
  pickArtwork,
  resolveDataPolicy,
  resolveStream,
  saveSettings,
  selectEqPreset,
  setEqBand,
  stepSpeed,
} from '../../src/features/player/audio-settings';
import { AudioGraph, scheduleDeckGain } from '../../src/features/player/audio-graph';
import { HtmlDeck } from '../../src/features/player/decks';
import type { Track } from '../../src/features/player/types';
import {
  FakeAudioContext,
  FakeGainNode,
  MemoryKeyValueStore,
  createDom,
  makeTracks,
} from './helpers';

describe('audio settings model', () => {
  it('starts with safe defaults', () => {
    const s = defaultSettings();
    expect(s.eq.gains.length).toBe(EQ_FREQS.length);
    expect(EQ_FREQS).toEqual([31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000]);
    expect(s.eq.enabled).toBe(false);
    expect(s.eq.preset).toBe('flat');
    expect(s.eq.gains.every((g) => g === 0)).toBe(true);
    expect(s.gapless).toBe(true);
    expect(s.crossfadeSeconds).toBe(0);
    expect(s.speed).toBe(1);
    expect(s.bassBoostDb).toBe(0);
    expect(s.normalizeLoudness).toBe(false);
    expect(s.targetLoudness).toBe(TARGET_LOUDNESS_DEFAULT);
    expect(s.quality).toBe('auto');
    expect(s.dataSaver).toBe(false);
    expect(s.carMode).toBe(false);
    expect(s.coverBackground).toBe(true);
    expect(s.visualizer).toBe(true);
  });

  it('normalizes unknown, out-of-range and partial input', () => {
    expect(normalizeSettings(null)).toEqual(defaultSettings());
    expect(normalizeSettings('garbage')).toEqual(defaultSettings());
    const s = normalizeSettings({
      crossfadeSeconds: 99,
      speed: 9,
      bassBoostDb: 40,
      targetLoudness: -100,
      sleepFadeSeconds: 99,
      repeat: 'sometimes',
      quality: 'ultra',
      gapless: 'yes',
      shuffle: 1,
      eq: { enabled: 'true', preset: 'nope', gains: [99, -99, 3] },
      dataSaver: 0,
    });
    expect(s.crossfadeSeconds).toBe(CROSSFADE_MAX_SECONDS);
    expect(s.speed).toBe(2.5);
    expect(s.bassBoostDb).toBe(12);
    expect(s.targetLoudness).toBe(-24);
    expect(s.sleepFadeSeconds).toBe(15);
    expect(s.repeat).toBe('off');
    expect(s.quality).toBe('auto');
    expect(s.gapless).toBe(true);
    expect(s.shuffle).toBe(false);
    expect(s.eq).toEqual({ enabled: false, preset: 'flat', gains: new Array(10).fill(0) });
    expect(s.dataSaver).toBe(false);

    const low = normalizeSettings({ crossfadeSeconds: -3, speed: 0, bassBoostDb: -4, targetLoudness: 5, sleepFadeSeconds: -1 });
    expect(low.crossfadeSeconds).toBe(0);
    expect(low.speed).toBe(0.5);
    expect(low.bassBoostDb).toBe(0);
    expect(low.targetLoudness).toBe(-9);
    expect(low.sleepFadeSeconds).toBe(0);
    expect(normalizeSettings({ crossfadeSeconds: 2.34 }).crossfadeSeconds).toBe(2.3);
  });

  it('keeps a known EQ preset in charge of its gains and clamps custom gains', () => {
    const rock = normalizeSettings({ eq: { enabled: true, preset: 'rock', gains: [] } });
    expect(rock.eq.enabled).toBe(true);
    expect(rock.eq.gains).toEqual([...EQ_PRESETS.rock]);
    const custom = normalizeSettings({ eq: { enabled: true, preset: 'custom', gains: [20, -20, 2.4] } });
    expect(custom.eq.preset).toBe('custom');
    expect(custom.eq.gains.slice(0, 5)).toEqual([12, -12, 2.4, 0, 0]);
    expect(custom.eq.gains.length).toBe(10);
  });

  it('selects presets and edits single bands without mutating the input', () => {
    const flat = defaultSettings().eq;
    const bass = selectEqPreset(flat, 'bass');
    expect(bass.preset).toBe('bass');
    expect(bass.gains).toEqual([...EQ_PRESETS.bass]);
    expect(flat.preset).toBe('flat');
    expect(bass.gains).not.toBe(EQ_PRESETS.bass);
    expect(selectEqPreset(bass, 'custom')).toEqual({ ...bass, preset: 'custom' });
    expect(selectEqPreset(bass, 'custom').gains).not.toBe(bass.gains);

    const edited = setEqBand(bass, 3, 5);
    expect(edited.preset).toBe('custom');
    expect(edited.gains[3]).toBe(5);
    expect(edited.gains[0]).toBe(EQ_PRESETS.bass[0]);
    expect(bass.gains[3]).toBe(EQ_PRESETS.bass[3]);
    expect(setEqBand(flat, 0, 99).gains[0]).toBe(12);
    expect(setEqBand(flat, 99, 5).gains).toEqual(flat.gains);
    expect(selectEqPreset(flat, 'electronic').gains).toEqual([...EQ_PRESETS.electronic]);
    expect(EQ_PRESET_IDS).toContain('custom');
  });

  it('steps speed through the presets and stops at the ends', () => {
    expect(SPEED_PRESETS).toContain(1.25);
    expect(stepSpeed(1, 1)).toBe(1.25);
    expect(stepSpeed(1, -1)).toBe(0.75);
    expect(stepSpeed(1.1, 1)).toBe(1.25);
    expect(stepSpeed(1.1, -1)).toBe(1);
    expect(stepSpeed(2, 1)).toBe(2);
    expect(stepSpeed(0.75, -1)).toBe(0.75);
    expect(stepSpeed(0.6, -1)).toBe(0.75);
  });

  it('derives the data policy from quality, data saver and network hints', () => {
    const settings = normalizeSettings({});
    expect(resolveDataPolicy(settings, {})).toEqual({
      saver: false,
      effectiveQuality: 'high',
      preload: 'auto',
      preloadNext: true,
      decodePeaks: true,
      useCachedPeaks: true,
      cachePeaks: true,
      visualizerEnabled: true,
      visualizerMaxFps: 60,
      artworkVariant: 'large',
    });
    expect(resolveDataPolicy(settings, { effectiveType: '3g' }).effectiveQuality).toBe('normal');
    expect(resolveDataPolicy(settings, { effectiveType: '2g' }).effectiveQuality).toBe('normal');
    expect(resolveDataPolicy(settings, { effectiveType: '4g' }).effectiveQuality).toBe('high');
    expect(resolveDataPolicy(normalizeSettings({ quality: 'lossless' }), {}).effectiveQuality).toBe('lossless');
    expect(resolveDataPolicy(normalizeSettings({ quality: 'low' }), {}).effectiveQuality).toBe('low');

    const saver = resolveDataPolicy(normalizeSettings({ dataSaver: true, quality: 'lossless' }), {});
    expect(saver.saver).toBe(true);
    expect(saver.effectiveQuality).toBe('low');
    expect(saver.preload).toBe('none');
    expect(saver.preloadNext).toBe(false);
    expect(saver.decodePeaks).toBe(false);
    expect(saver.useCachedPeaks).toBe(true);
    expect(saver.visualizerMaxFps).toBe(12);
    expect(saver.artworkVariant).toBe('small');
    expect(saver.visualizerEnabled).toBe(true);

    // A browser level Save-Data hint has the same effect as the user setting.
    expect(resolveDataPolicy(normalizeSettings({ quality: 'lossless' }), { saveData: true })).toEqual(saver);
    expect(resolveDataPolicy(normalizeSettings({ visualizer: false }), {}).visualizerEnabled).toBe(false);
  });

  it('resolves stream URLs with downward fallback and falls back to track.url', () => {
    const [base] = makeTracks(1);
    const track: Track = { ...base, sources: { low: 'low.mp3', high: 'high.mp3' } };
    expect(resolveStream(track, 'lossless')).toBe('high.mp3');
    expect(resolveStream(track, 'high')).toBe('high.mp3');
    expect(resolveStream(track, 'normal')).toBe('low.mp3');
    expect(resolveStream(track, 'low')).toBe('low.mp3');
    expect(resolveStream({ ...base, sources: undefined }, 'high')).toBe(base.url);
    expect(resolveStream({ ...base, sources: { lossless: 'flac' } }, 'low')).toBe('flac');
  });

  it('picks the smallest or largest artwork entry with a URL', () => {
    const [base] = makeTracks(1);
    expect(pickArtwork(base, 'small')?.sizes).toBe('96x96');
    expect(pickArtwork(base, 'large')?.sizes).toBe('640x640');
    const mixed: Track = {
      ...base,
      artwork: [
        { src: 'a.jpg', sizes: '512x512' },
        { src: '', sizes: '32x32' },
        { src: 'b.jpg', sizes: '128x128' },
        { src: 'c.jpg' },
      ],
    };
    expect(pickArtwork(mixed, 'small')?.src).toBe('b.jpg');
    expect(pickArtwork(mixed, 'large')?.src).toBe('c.jpg');
    expect(pickArtwork({ ...base, artwork: [] }, 'small')).toBeNull();
    expect(pickArtwork({ ...base, artwork: [{ src: '' }] }, 'large')).toBeNull();
    expect(pickArtwork({ ...base, artwork: undefined }, 'small')).toBeNull();
  });

  it('persists settings and survives broken stores', () => {
    const store = new MemoryKeyValueStore();
    const settings = normalizeSettings({ speed: 1.5, crossfadeSeconds: 4, eq: { enabled: true, preset: 'jazz', gains: [] } });
    expect(loadSettings(store)).toEqual(defaultSettings());
    expect(saveSettings(store, settings)).toBe(true);
    expect(store.getItem(SETTINGS_STORAGE_KEY)).toContain('"speed":1.5');
    expect(loadSettings(store)).toEqual(settings);

    store.setItem(SETTINGS_STORAGE_KEY, '{broken');
    expect(loadSettings(store)).toEqual(defaultSettings());
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ speed: 99 }));
    expect(loadSettings(store).speed).toBe(2.5);

    store.failWrites = true;
    expect(saveSettings(store, settings)).toBe(false);
    expect(saveSettings(null, settings)).toBe(false);
    expect(loadSettings(null)).toEqual(defaultSettings());
  });
});

describe('AudioGraph', () => {
  function makeGraph() {
    const ctx = new FakeAudioContext();
    const graph = new AudioGraph(ctx as unknown as BaseAudioContext);
    return { ctx, graph };
  }

  it('builds one chain: input -> bass boost -> 10 EQ bands -> normalisation -> master -> one analyser -> output', () => {
    const { ctx, graph } = makeGraph();
    expect(ctx.analysers.length).toBe(1);
    expect(graph.analyser).toBe(ctx.analysers[0]);
    expect(graph.eqBands.length).toBe(EQ_FREQS.length);
    expect(graph.bassBoost.type).toBe('lowshelf');
    expect(graph.bassBoost.frequency.value).toBe(BASS_BOOST_FREQ_HZ);
    expect(graph.bassBoost.gain.value).toBe(0);
    graph.eqBands.forEach((band, index) => {
      expect(band.type).toBe('peaking');
      expect(band.frequency.value).toBe(EQ_FREQS[index]);
      expect(band.Q.value).toBeCloseTo(1.1, 5);
      expect(band.gain.value).toBe(0);
    });
    expect(graph.analyser.fftSize).toBe(256);
    expect(graph.analyser.smoothingTimeConstant).toBe(0.8);

    expect(graph.input.outputs).toEqual([graph.bassBoost]);
    expect(graph.bassBoost.outputs).toEqual([graph.eqBands[0]]);
    for (let i = 0; i < graph.eqBands.length - 1; i += 1) {
      expect(graph.eqBands[i].outputs).toEqual([graph.eqBands[i + 1]]);
    }
    expect(graph.eqBands[graph.eqBands.length - 1].outputs).toEqual([graph.normalisation]);
    expect(graph.normalisation.outputs).toEqual([graph.master]);
    expect(graph.master.outputs).toEqual([graph.analyser]);
    expect(graph.analyser.outputs).toEqual([ctx.destination]);
  });

  it('applies equalizer and bass boost and flattens them when disabled', () => {
    const { graph } = makeGraph();
    const settings = normalizeSettings({ bassBoostDb: 4, eq: { enabled: true, preset: 'bass', gains: [] } });
    graph.applySound(settings);
    expect(graph.bassBoost.gain.value).toBe(4);
    expect(graph.eqBands.map((band) => band.gain.value)).toEqual([...EQ_PRESETS.bass]);

    graph.applySound({ ...settings, eq: { ...settings.eq, enabled: false } });
    expect(graph.eqBands.every((band) => band.gain.value === 0)).toBe(true);
    expect(graph.bassBoost.gain.value).toBe(4);

    graph.applySound({ ...settings, bassBoostDb: 99 });
    expect(graph.bassBoost.gain.value).toBe(12);
    graph.applySound({ ...settings, bassBoostDb: -5 });
    expect(graph.bassBoost.gain.value).toBe(0);
  });

  it('sets the normalisation gain in dB with a smooth ramp and guards bad values', () => {
    const { ctx, graph } = makeGraph();
    ctx.currentTime = 12.5;
    graph.setNormalisationGain(6);
    const param = graph.normalisation.gain;
    expect(param.value).toBeCloseTo(1.9953, 3);
    const ramp = param.calls.find((c) => c.type === 'setTargetAtTime');
    expect(ramp).toBeDefined();
    expect(ramp!.args[0]).toBeCloseTo(1.9953, 3);
    expect(ramp!.args[1]).toBe(12.5);
    graph.setNormalisationGain(Number.NaN);
    expect(param.value).toBeCloseTo(1, 5);
    graph.setNormalisationGain(100);
    expect(param.value).toBeCloseTo(10 ** (12 / 20), 5);
  });

  it('attaches media elements through their own gain nodes', () => {
    const { ctx, graph } = makeGraph();
    const element = {} as HTMLAudioElement;
    const channel = graph.attach(element);
    expect(ctx.sources.length).toBe(1);
    expect(ctx.sources[0].element).toBe(element);
    expect(channel.gain.gain.value).toBe(1);
    expect(channel.gain.outputs).toEqual([graph.input]);
    ctx.currentTime = 3;
    expect(channel.now()).toBe(3);
    channel.disconnect();
    expect(channel.gain.disconnected).toBe(true);
  });

  it('resumes a suspended context once and disposes all nodes', async () => {
    const { ctx, graph } = makeGraph();
    expect(ctx.state).toBe('suspended');
    await graph.resume();
    expect(ctx.state).toBe('running');
    expect(ctx.resumeCalls).toBe(1);
    await graph.resume();
    expect(ctx.resumeCalls).toBe(1);

    graph.setMasterGain(0.5);
    expect(graph.master.gain.value).toBe(0.5);
    graph.setMasterGain(99);
    expect(graph.master.gain.value).toBe(4);

    graph.dispose();
    expect(graph.input.disconnected).toBe(true);
    expect(graph.analyser.disconnected).toBe(true);
    expect(graph.master.disconnected).toBe(true);
  });
});

describe('scheduleDeckGain', () => {
  it('sets the value at once for zero or tiny durations', () => {
    const node = new FakeGainNode(1);
    scheduleDeckGain(node as unknown as GainNode, 1, 0.4, 0, 'out');
    expect(node.gain.value).toBe(0.4);
    scheduleDeckGain(node as unknown as GainNode, 0.4, 0, 0.5);
    expect(node.gain.value).toBe(0);
    const curvesBefore = node.gain.calls.filter((c) => c.type === 'setValueCurveAtTime').length;
    scheduleDeckGain(node as unknown as GainNode, 0.5, 0.5, 3, 'in');
    expect(node.gain.calls.filter((c) => c.type === 'setValueCurveAtTime').length).toBe(curvesBefore);
    scheduleDeckGain(null, 0, 1, 2);
  });

  it('uses equal-power curves on the audio clock', () => {
    const node = new FakeGainNode(1);
    scheduleDeckGain(node as unknown as GainNode, 1, 0, 2, 'out', 5);
    const curveCall = node.gain.calls.find((c) => c.type === 'setValueCurveAtTime');
    expect(curveCall).toBeDefined();
    const [curve, start, duration] = curveCall!.args as [number[], number, number];
    expect(curve.length).toBe(32);
    expect(curve[0]).toBeCloseTo(1, 5);
    expect(curve[curve.length - 1]).toBeCloseTo(0, 5);
    expect(start).toBe(5);
    expect(duration).toBe(2);
    expect(node.gain.value).toBeCloseTo(0, 5);

    const fadeIn = new FakeGainNode(0);
    scheduleDeckGain(fadeIn as unknown as GainNode, 0, 1, 3, 'in');
    const inCurve = fadeIn.gain.curve!;
    expect(inCurve[0]).toBe(0);
    expect(inCurve[inCurve.length - 1]).toBeCloseTo(1, 5);
    // 32 points over 0..1: point 16 sits at t = 16 / 31.
    expect(inCurve[16]).toBeCloseTo(Math.sin((Math.PI / 2) * (16 / 31)), 5);
  });

  it('falls back to a linear ramp and then to a direct value', () => {
    const linearParam = {
      value: 1,
      calls: [] as string[],
      cancelScheduledValues() {
        this.calls.push('cancel');
      },
      setValueAtTime(value: number) {
        this.calls.push('set');
        this.value = value;
      },
      linearRampToValueAtTime(value: number) {
        this.calls.push('ramp');
        this.value = value;
      },
    };
    scheduleDeckGain({ gain: linearParam } as unknown as GainNode, 1, 0, 2, 'out');
    expect(linearParam.calls).toEqual(['cancel', 'set', 'ramp']);
    expect(linearParam.value).toBe(0);

    const bareParam = { value: 1 };
    scheduleDeckGain({ gain: bareParam } as unknown as GainNode, 1, 0.25, 2, 'out');
    expect(bareParam.value).toBe(0.25);
  });
});

describe('HtmlDeck', () => {
  it('loads sources, changes volume without a graph, and forwards rate and seek', async () => {
    const dom = createDom();
    try {
      const audio = dom.document.createElement('audio');
      audio.play = () => {
        played += 1;
        return Promise.resolve();
      };
      audio.pause = () => {
        paused += 1;
      };
      let played = 0;
      let paused = 0;
      dom.document.body.appendChild(audio);
      const deck = new HtmlDeck('a', audio);
      const [track] = makeTracks(1);

      deck.load(track, 'https://audio.test/1.mp3', { preload: 'auto' });
      expect(deck.track).toBe(track);
      expect(audio.getAttribute('src')).toBe('https://audio.test/1.mp3');
      expect(audio.preload).toBe('auto');
      expect(deck.duration).toBe(200); // duration hint from the track while metadata is missing
      expect(deck.currentTime).toBe(0);
      await deck.play();
      expect(played).toBe(1);
      deck.pause();
      expect(paused).toBe(1);

      deck.seek(42.5);
      expect(deck.currentTime).toBe(42.5);
      deck.seek(-5);
      expect(deck.currentTime).toBe(0);

      deck.setRate(1.5);
      expect(audio.playbackRate).toBe(1.5);

      deck.setGain(0.4);
      expect(audio.volume).toBeCloseTo(0.4, 5);
      deck.setGain(3);
      expect(audio.volume).toBe(1);
      expect(deck.connected).toBe(false);

      const events: string[] = [];
      const off = deck.on('ended', () => events.push('ended'));
      audio.dispatchEvent(new dom.window.Event('ended'));
      expect(events).toEqual(['ended']);
      off();
      audio.dispatchEvent(new dom.window.Event('ended'));
      expect(events).toEqual(['ended']);

      deck.dispose();
      expect(deck.connected).toBe(false);
      expect(deck.track).toBeNull();
    } finally {
      dom.cleanup();
    }
  });

  it('routes gain changes through a DeckChannel with curves on the audio clock', () => {
    const dom = createDom();
    try {
      const audio = dom.document.createElement('audio');
      const node = new FakeGainNode(1);
      let now = 0;
      const channel = {
        source: {} as MediaElementAudioSourceNode,
        gain: node as unknown as GainNode,
        now: () => now,
        disconnect: () => undefined,
      };
      const deck = new HtmlDeck('b', audio, channel);
      expect(deck.connected).toBe(true);
      expect(node.gain.value).toBe(1);

      now = 10;
      deck.setGain(0, 2, 'out');
      const call = node.gain.calls.find((c) => c.type === 'setValueCurveAtTime');
      expect(call).toBeDefined();
      expect((call!.args as [number[], number, number])[1]).toBe(10);
      expect((call!.args as [number[], number, number])[2]).toBe(2);

      // Loading a new track resets the deck gain to full.
      deck.load(makeTracks(1)[0], 'https://audio.test/x.mp3', { preload: 'metadata' });
      expect(node.gain.value).toBe(1);

      deck.setChannel(null);
      expect(deck.connected).toBe(false);
      deck.setGain(0.3);
      expect(audio.volume).toBeCloseTo(0.3, 5);
    } finally {
      dom.cleanup();
    }
  });
});
