import type { AudioSettings, DataPolicy, EqSettings, Locale, Palette, SleepTimerState, Track } from './types';
import {
  SETTINGS_STORAGE_KEY,
  loadSettings,
  normalizeEq,
  normalizeSettings,
  pickArtwork,
  resolveDataPolicy,
  saveSettings,
  type NetworkHints,
} from './audio-settings';
import { AudioGraph } from './audio-graph';
import { HtmlDeck, type Deck } from './decks';
import { PlaybackCore, type PlaybackSnapshot, type TrackChangeReason } from './playback';
import {
  IndexedDbPeakStore,
  MemoryPeakStore,
  PeakService,
  type PeakStore,
  type PeaksDecoder,
  type PeaksFetcher,
} from './peaks';
import {
  COVER_CACHE_PREFIX,
  CoverPaletteService,
  FALLBACK_PALETTE,
  rgbToHex,
  type CoverPaletteOptions,
} from './palette';
import {
  MediaSessionController,
  resolveMediaArtwork,
  type MediaMetadataFactory,
  type MediaSessionLike,
} from './media-session';
import { Visualizer } from './visualizer';
import { PlayerView, loopFeedbackFromResult, type LoopFeedback, type PlayerViewHost } from './player-view';
import { SleepTimer } from './sleep-timer';
import { StorageReporter, type StorageCategory, type StorageEstimateLike } from './storage';
import { normalizationGainDb } from './loudness';
import { isFiniteNumber, realScheduler, type KeyValueStore, type Scheduler } from './util';
import { t } from './strings';

export interface PlayerAppOptions {
  /** Element that receives the compact player panel and the two hidden audio elements. */
  container: HTMLElement;
  tracks: Track[];
  startIndex?: number;
  locale?: Locale;
  /** Overrides stored settings. */
  settings?: Partial<AudioSettings>;
  /** Key-value store for settings and cover colours. Default: localStorage. Pass null to disable persistence. */
  storage?: KeyValueStore | null;
  /** Peak cache. Default: IndexedDB when available, else memory. Pass null to decode without a cache. */
  peakStore?: PeakStore | null;
  peaks?: { buckets?: number; fetch?: PeaksFetcher; decode?: PeaksDecoder };
  paletteService?: CoverPaletteService;
  paletteOptions?: CoverPaletteOptions;
  /** Factory for the Web Audio context. Default: AudioContext or webkitAudioContext. */
  createAudioContext?: () => AudioContext | null;
  /** Deck factory. Default: HtmlDeck over a hidden <audio> element. Tests pass fake decks. */
  createDeck?: (slot: 'a' | 'b', audio: HTMLAudioElement, doc: Document) => Deck;
  scheduler?: Scheduler;
  /** Media Session target. Default: navigator.mediaSession. Pass null to disable. */
  mediaSession?: MediaSessionLike | null;
  metadataFactory?: MediaMetadataFactory;
  /** Network hints for the data policy. Default: navigator.connection. */
  network?: () => NetworkHints;
  reducedMotion?: () => boolean;
  raf?: (callback: FrameRequestCallback) => number;
  caf?: (id: number) => void;
  storageEstimate?: (() => Promise<StorageEstimateLike>) | null;
  storagePersisted?: (() => Promise<boolean>) | null;
  /** Extra storage categories, for example downloaded audio owned by the catalog. */
  storageCategories?: StorageCategory[];
  /** Called when the cover palette changes. Use it to tint the page background in the shell. */
  onPalette?: (palette: Palette | null) => void;
  onTrackChange?: (track: Track, reason: TrackChangeReason) => void;
  onError?: (error: Error) => void;
  /** Start playback without a user gesture. Web Audio processing starts at the first gesture. */
  autoplay?: boolean;
  /** Set false to run without the DOM panel (controller tests, headless use). */
  mountUi?: boolean;
}

function defaultKeyValueStore(): KeyValueStore | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const probe = 'lm.player.probe';
    localStorage.setItem(probe, '1');
    localStorage.removeItem(probe);
    return localStorage;
  } catch {
    return null;
  }
}

function defaultAudioContextFactory(): AudioContext | null {
  const scope = globalThis as unknown as {
    AudioContext?: new () => AudioContext;
    webkitAudioContext?: new () => AudioContext;
  };
  const Ctor = scope.AudioContext ?? scope.webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

function readNavigatorNetwork(): NetworkHints {
  try {
    const connection = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } })
      .connection;
    if (!connection) return {};
    return { saveData: connection.saveData === true, effectiveType: connection.effectiveType };
  } catch {
    return {};
  }
}

function clearStoragePrefix(store: KeyValueStore | null, prefix: string): void {
  if (!store) return;
  const storage = store as unknown as Partial<Storage>;
  try {
    if (typeof storage.key === 'function' && typeof storage.length === 'number') {
      const keys: string[] = [];
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key && key.startsWith(prefix)) keys.push(key);
      }
      for (const key of keys) store.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function storageEntryBytes(store: KeyValueStore | null, key: string): number {
  if (!store) return 0;
  try {
    const value = store.getItem(key);
    return value ? (key.length + value.length) * 2 : 0;
  } catch {
    return 0;
  }
}

function sameEq(a: EqSettings, b: EqSettings): boolean {
  if (a === b) return true;
  if (a.enabled !== b.enabled || a.preset !== b.preset || a.gains.length !== b.gains.length) return false;
  for (let i = 0; i < a.gains.length; i += 1) if (a.gains[i] !== b.gains[i]) return false;
  return true;
}

/**
 * Top-level player façade: Web Audio graph, two decks, waveform, visualizer, Media Session,
 * sleep timer, cover palette, storage numbers and the DOM panel, driven by one settings object.
 */
export class PlayerApp implements PlayerViewHost {
  readonly core: PlaybackCore;
  readonly mediaSession: MediaSessionController;
  readonly sleepTimer: SleepTimer;
  readonly peaks: PeakService;
  readonly palettes: CoverPaletteService;
  readonly storageReporter: StorageReporter;

  private readonly options: PlayerAppOptions;
  private readonly doc: Document;
  private readonly scheduler: Scheduler;
  private readonly store: KeyValueStore | null;
  private readonly peakStore: PeakStore | null;
  private readonly deckList: Deck[] = [];
  private readonly audioElements: HTMLAudioElement[] = [];
  private readonly unsubscribe: Array<() => void> = [];

  private _settings: AudioSettings;
  private _locale: Locale;
  private _view: PlayerView | null = null;
  private _graph: AudioGraph | null = null;
  private _visualizer: Visualizer | null = null;
  private _palette: Palette | null = null;

  private analysis: { loudnessDb: number; peakDb: number | null } | null = null;
  private currentPeaks: Float32Array | null = null;
  private peaksToken = 0;
  private paletteToken = 0;
  private loopFeedback: LoopFeedback = null;
  private sleepMinutes: number | null = null;
  private errorText: string | null = null;
  private storageBusy = false;
  private storageReport: Awaited<ReturnType<StorageReporter['report']>> | null = null;
  private lastPlaying: boolean | null = null;
  private lastPositionPush = -Infinity;
  private destroyed = false;

  constructor(options: PlayerAppOptions) {
    this.options = options;
    this.doc = options.container.ownerDocument;
    this.scheduler = options.scheduler ?? realScheduler;
    this._locale = options.locale ?? 'en';
    this.store = options.storage === undefined ? defaultKeyValueStore() : options.storage;

    const stored = this.store ? loadSettings(this.store) : normalizeSettings({});
    this._settings = normalizeSettings({ ...stored, ...(options.settings ?? {}) });

    this.peakStore =
      options.peakStore !== undefined
        ? options.peakStore
        : (() => {
            const idb = new IndexedDbPeakStore();
            return idb.supported ? idb : new MemoryPeakStore();
          })();
    this.peaks = new PeakService({
      store: this.peakStore,
      buckets: options.peaks?.buckets,
      fetch: options.peaks?.fetch,
      decode: options.peaks?.decode,
    });
    this.palettes =
      options.paletteService ?? new CoverPaletteService({ storage: this.store, ...(options.paletteOptions ?? {}) });

    // Two hidden audio elements and their decks.
    for (const slot of ['a', 'b'] as const) {
      const audio = this.doc.createElement('audio');
      audio.hidden = true;
      audio.preload = 'metadata';
      audio.setAttribute('playsinline', '');
      audio.setAttribute('data-lm-deck', slot);
      options.container.appendChild(audio);
      this.audioElements.push(audio);
      this.deckList.push(options.createDeck ? options.createDeck(slot, audio, this.doc) : new HtmlDeck(slot, audio));
    }

    this.core = new PlaybackCore({
      tracks: options.tracks ?? [],
      startIndex: options.startIndex ?? 0,
      createDeck: (slot) => (slot === 'a' ? this.deckList[0] : this.deckList[1]),
      scheduler: this.scheduler,
      settings: this._settings,
      policy: () => this.getPolicy(),
      shouldAutoAdvance: () => this.sleepTimer.state.mode !== 'end-of-track',
    });

    this.mediaSession = new MediaSessionController({
      session: options.mediaSession,
      metadataFactory: options.metadataFactory,
    });

    this.sleepTimer = new SleepTimer({
      scheduler: this.scheduler,
      fadeSeconds: this._settings.sleepFadeSeconds,
      onFadeStart: (seconds) => this.core.fadeOutAndPause(seconds),
      onExpire: () => this.core.pause(),
      onChange: (state) => this.handleSleepChange(state),
    });

    this.storageReporter = new StorageReporter({
      categories: this.storageCategories(),
      estimate: options.storageEstimate,
      persisted: options.storagePersisted,
    });

    this.subscribeCore();
    this.bindMediaSession();

    if (options.mountUi !== false) {
      this._view = new PlayerView(this, options.container, {
        locale: this._locale,
        settings: this._settings,
        snapshot: this.core.snapshot,
      });
      const track = this.core.currentTrack;
      if (track) this.handleTrackChange(track, 'load');
    }

    const initialTrack = this.core.currentTrack;
    if (initialTrack) {
      this.mediaSession.setPlaybackState('paused');
      this.pushPositionState(this.core.snapshot);
    }

    void this.refreshStorage();

    if (options.autoplay === true && this.core.currentTrack) {
      // Plays through the media element directly. The Web Audio graph joins at the first gesture.
      this.core.play();
    }
  }

  // ---------------------------------------------------------------- getters

  get settings(): Readonly<AudioSettings> {
    return this._settings;
  }

  get locale(): Locale {
    return this._locale;
  }

  get view(): PlayerView | null {
    return this._view;
  }

  get graph(): AudioGraph | null {
    return this._graph;
  }

  get visualizer(): Visualizer | null {
    return this._visualizer;
  }

  /** Current cover palette, or null when cover colours are off or no colour was found. */
  get palette(): Palette | null {
    return this._palette;
  }

  get storageState(): { report: Awaited<ReturnType<StorageReporter['report']>> | null; busy: boolean } {
    return { report: this.storageReport, busy: this.storageBusy };
  }

  get audio(): readonly HTMLAudioElement[] {
    return this.audioElements;
  }

  get decks(): readonly Deck[] {
    return this.deckList;
  }

  /** Current data policy (quality, preload, peaks, visualizer frame cap). */
  getPolicy(): DataPolicy {
    return resolveDataPolicy(this._settings, this.getNetworkHints());
  }

  private getNetworkHints(): NetworkHints {
    return this.options.network ? this.options.network() : readNavigatorNetwork();
  }

  // ---------------------------------------------------------------- transport (PlayerViewHost)

  play(): void {
    if (this.destroyed) return;
    this.ensureAudioGraph();
    this.core.play();
  }

  pause(): void {
    this.core.pause();
  }

  togglePlay(): void {
    if (this.core.isPlaying) this.pause();
    else this.play();
  }

  previous(): void {
    this.core.prev();
  }

  next(): boolean {
    return this.core.next();
  }

  seek(seconds: number): void {
    this.core.seek(seconds);
  }

  seekPreview(seconds: number): void {
    this.core.seek(seconds);
  }

  setSpeed(rate: number): void {
    this.updateSettings({ speed: rate });
  }

  // ---------------------------------------------------------------- A-B loop

  setLoopA(): void {
    this.loopFeedback = loopFeedbackFromResult(this.core.setLoopA());
    this.pushViewState();
  }

  setLoopB(): void {
    this.loopFeedback = loopFeedbackFromResult(this.core.setLoopB());
    this.pushViewState();
  }

  clearLoop(): void {
    this.loopFeedback = null;
    this.core.clearLoop();
    this.pushViewState();
  }

  // ---------------------------------------------------------------- sleep timer

  setSleepOff(): void {
    this.sleepTimer.cancel();
  }

  setSleepMinutes(minutes: number): void {
    if (!isFiniteNumber(minutes) || minutes <= 0) {
      this.setSleepOff();
      return;
    }
    this.sleepMinutes = minutes;
    this.sleepTimer.startMinutes(minutes);
  }

  setSleepEndOfTrack(): void {
    this.sleepMinutes = null;
    this.sleepTimer.startEndOfTrack();
  }

  // ---------------------------------------------------------------- settings

  updateSettings(patch: Partial<AudioSettings>): void {
    if (this.destroyed) return;
    this.applySettings(normalizeSettings({ ...this._settings, ...patch }));
  }

  updateEq(patch: Partial<EqSettings>): void {
    if (this.destroyed) return;
    const eq = normalizeEq({
      enabled: patch.enabled ?? this._settings.eq.enabled,
      preset: patch.preset ?? this._settings.eq.preset,
      gains: patch.gains ?? this._settings.eq.gains,
    });
    this.applySettings(normalizeSettings({ ...this._settings, eq }));
  }

  setCarMode(on: boolean): void {
    this.updateSettings({ carMode: on === true });
  }

  setDataSaver(on: boolean): void {
    this.updateSettings({ dataSaver: on === true });
  }

  setLocale(locale: Locale): void {
    if (locale === this._locale) return;
    this._locale = locale;
    this.pushViewState({ locale });
  }

  /** Replaces the catalog tracks. Keeps the current playing state unless `autoplay` says otherwise. */
  updateTracks(tracks: Track[], options: { startIndex?: number; autoplay?: boolean } = {}): void {
    if (this.destroyed) return;
    const autoplay = options.autoplay ?? this.core.isPlaying;
    this.core.load(tracks, options.startIndex ?? 0, { autoplay: false });
    if (autoplay) this.play();
  }

  /** Re-evaluates the data policy from network hints (for example after a connection change). */
  refreshPolicy(): void {
    const track = this.core.currentTrack;
    this.core.refreshPolicy();
    if (track) this.updateMediaSessionTrack(track);
    if (this._visualizer) {
      this._visualizer.setMaxFps(this.getPolicy().visualizerMaxFps);
    }
  }

  private applySettings(next: AudioSettings): void {
    const prev = this._settings;
    this._settings = next;

    if (prev.crossfadeSeconds !== next.crossfadeSeconds) this.core.setCrossfade(next.crossfadeSeconds);
    if (prev.gapless !== next.gapless) this.core.setGapless(next.gapless);
    if (prev.speed !== next.speed) this.core.setSpeed(next.speed);
    if (prev.repeat !== next.repeat) this.core.setRepeat(next.repeat);
    if (prev.shuffle !== next.shuffle) this.core.setShuffle(next.shuffle);
    if (prev.sleepFadeSeconds !== next.sleepFadeSeconds) this.sleepTimer.setFadeSeconds(next.sleepFadeSeconds);
    if (prev.bassBoostDb !== next.bassBoostDb || !sameEq(prev.eq, next.eq)) this._graph?.applySound(next);
    if (prev.normalizeLoudness !== next.normalizeLoudness || prev.targetLoudness !== next.targetLoudness) {
      this.applyNormalisation();
    }

    if (prev.coverBackground !== next.coverBackground) {
      const track = this.core.currentTrack;
      if (!next.coverBackground) {
        this.paletteToken += 1;
        this.applyPaletteState(null);
      } else if (track) {
        const art = pickArtwork(track, this.getPolicy().artworkVariant);
        this.updatePaletteFor(art?.src ?? null);
      }
    }

    const policyChanged = prev.dataSaver !== next.dataSaver || prev.quality !== next.quality;
    if (policyChanged) {
      this.core.refreshPolicy();
      const track = this.core.currentTrack;
      if (track) {
        this.updateMediaSessionTrack(track);
        if (prev.dataSaver && !next.dataSaver && !this.currentPeaks) void this.loadPeaksFor(track);
      }
    }

    saveSettings(this.store, next);
    this.pushViewState();
    this.refreshVisualizer();
  }

  // ---------------------------------------------------------------- storage

  refreshStorage(): void {
    if (this.destroyed) return;
    this.storageBusy = true;
    this._view?.setState({ storageBusy: true });
    this.storageReporter
      .report()
      .then((report) => {
        if (this.destroyed) return;
        this.storageBusy = false;
        this.storageReport = report;
        this._view?.setState({ storage: report, storageBusy: false, storageError: null });
      })
      .catch(() => {
        if (this.destroyed) return;
        this.storageBusy = false;
        this._view?.setState({ storageBusy: false, storageError: t(this._locale, 'storageUnavailable') });
      });
  }

  clearStorageCategory(id: string): void {
    void this.storageReporter.clearCategory(id).then(() => this.refreshStorage());
  }

  panelToggled(open: boolean): void {
    if (open) this.refreshStorage();
  }

  private storageCategories(): StorageCategory[] {
    const categories: StorageCategory[] = [];
    const peakStore = this.peakStore;
    if (peakStore) {
      categories.push({
        id: 'peaks',
        labelKey: 'storagePeaks',
        bytes: () => peakStore.bytes(),
        clear: () => peakStore.clear(),
      });
    }
    categories.push({
      id: 'palette',
      labelKey: 'storagePalette',
      bytes: () => this.palettes.storageBytes(),
      clear: () => clearStoragePrefix(this.store, COVER_CACHE_PREFIX),
    });
    categories.push({
      id: 'settings',
      labelKey: 'storageSettings',
      bytes: () => storageEntryBytes(this.store, SETTINGS_STORAGE_KEY),
      clear: () => {
        try {
          this.store?.removeItem(SETTINGS_STORAGE_KEY);
        } catch {
          // ignore
        }
      },
    });
    for (const extra of this.options.storageCategories ?? []) categories.push(extra);
    return categories;
  }

  // ---------------------------------------------------------------- Web Audio

  private ensureAudioGraph(): void {
    if (this._graph) {
      void this._graph.resume().catch(() => undefined);
      return;
    }
    if (!this.deckList.every((deck) => deck instanceof HtmlDeck)) return;
    let ctx: AudioContext | null = null;
    try {
      ctx = this.options.createAudioContext ? this.options.createAudioContext() : defaultAudioContextFactory();
    } catch {
      ctx = null;
    }
    if (!ctx) return;
    try {
      const graph = new AudioGraph(ctx);
      for (const deck of this.deckList) {
        const htmlDeck = deck as HtmlDeck;
        htmlDeck.setChannel(graph.attach(htmlDeck.element));
      }
      graph.applySound(this._settings);
      this._graph = graph;
      this.applyNormalisation();
      void graph.resume().catch(() => undefined);
      this.refreshVisualizer();
    } catch {
      this._graph = null;
    }
  }

  private applyNormalisation(): void {
    if (!this._graph) return;
    const analysis = this.analysis;
    const gain =
      this._settings.normalizeLoudness && analysis
        ? normalizationGainDb({
            loudnessDb: analysis.loudnessDb,
            peakDb: analysis.peakDb,
            targetLoudness: this._settings.targetLoudness,
          })
        : 0;
    this._graph.setNormalisationGain(gain);
  }

  // ---------------------------------------------------------------- visualizer & palette

  private prefersReducedMotion(): boolean {
    if (this.options.reducedMotion) {
      try {
        return this.options.reducedMotion() === true;
      } catch {
        return false;
      }
    }
    try {
      return this.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    } catch {
      return false;
    }
  }

  private visualizerColors(): string[] {
    return (this._palette ?? FALLBACK_PALETTE).visualizer.map(rgbToHex);
  }

  /** Starts the single rAF loop only while playing, visible in the panel and allowed by settings. */
  private refreshVisualizer(): void {
    const view = this._view;
    const graph = this._graph;
    const want =
      this._settings.visualizer && !this._settings.carMode && this.core.isPlaying && graph !== null && view !== null;
    if (!want) {
      this._visualizer?.stop();
      return;
    }
    if (!this._visualizer && view && graph) {
      this._visualizer = new Visualizer({
        canvas: view.visualizerCanvas,
        analyser: graph.analyser,
        doc: this.doc,
        locale: this._locale,
        colors: this.visualizerColors(),
        maxFps: this.getPolicy().visualizerMaxFps,
        reducedMotion: () => this.prefersReducedMotion(),
        visibility: () => this.doc.visibilityState !== 'hidden',
        raf: this.options.raf,
        caf: this.options.caf,
      });
    }
    if (this._visualizer) {
      this._visualizer.setColors(this.visualizerColors());
      this._visualizer.setMaxFps(this.getPolicy().visualizerMaxFps);
      this._visualizer.start();
    }
  }

  private applyPaletteState(palette: Palette | null): void {
    this._palette = palette;
    this._view?.setPalette(palette);
    this._visualizer?.setColors(this.visualizerColors());
    this.options.onPalette?.(palette);
  }

  private updatePaletteFor(artUrl: string | null): void {
    const token = ++this.paletteToken;
    if (!this._settings.coverBackground || !artUrl) {
      this.applyPaletteState(null);
      return;
    }
    const remembered = this.palettes.peekSync(artUrl);
    if (remembered) {
      this.applyPaletteState(remembered);
      return;
    }
    this.applyPaletteState(null);
    this.palettes
      .get(artUrl, { allowNetwork: true, useStorage: true })
      .then((palette) => {
        if (this.destroyed || token !== this.paletteToken) return;
        this.applyPaletteState(palette);
        void this.refreshStorage();
      })
      .catch(() => undefined);
  }

  // ---------------------------------------------------------------- track changes and peaks

  private async loadPeaksFor(track: Track): Promise<void> {
    const token = ++this.peaksToken;
    const policy = this.getPolicy();
    try {
      const record = policy.decodePeaks
        ? await this.peaks.get(track, { useCache: true, decode: true, network: true })
        : await this.peaks.get(track, { useCache: policy.useCachedPeaks, decode: false, network: false });
      if (this.destroyed || token !== this.peaksToken || !record) return;
      this.currentPeaks = record.peaks;
      this.analysis = { loudnessDb: record.loudnessDb, peakDb: record.peakDb };
      this._view?.setPeaks(record.peaks);
      this.applyNormalisation();
      void this.refreshStorage();
    } catch {
      // The waveform stays on its placeholder. Playback is not affected.
    }
  }

  private updateMediaSessionTrack(track: Track): void {
    const policy = this.getPolicy();
    this.mediaSession.setTrack(track, resolveMediaArtwork(track, policy.artworkVariant));
  }

  private handleTrackChange(track: Track, reason: TrackChangeReason): void {
    this.errorText = null;
    this.loopFeedback = null;
    this.analysis = isFiniteNumber(track.loudnessDb) ? { loudnessDb: track.loudnessDb, peakDb: null } : null;
    this.applyNormalisation();
    this.currentPeaks = null;
    this._view?.setPeaks(null);

    const policy = this.getPolicy();
    const art = pickArtwork(track, policy.artworkVariant);
    this.updateMediaSessionTrack(track);
    this.updatePaletteFor(art?.src ?? null);
    this.pushViewState({ artworkUrl: art?.src ?? null });
    void this.loadPeaksFor(track);
    this.options.onTrackChange?.(track, reason);
  }

  // ---------------------------------------------------------------- core and sleep events

  private subscribeCore(): void {
    const events = this.core.events;
    this.lastPlaying = this.core.isPlaying;
    this.unsubscribe.push(
      events.on('state', (snapshot) => this.handleCoreState(snapshot)),
      events.on('time', (time, duration) => this.handleCoreTime(time, duration)),
      events.on('track', (track, reason) => this.handleTrackChange(track, reason)),
      events.on('trackend', (info) => {
        if (!info.advanced) this.sleepTimer.notifyTrackEnded();
      }),
      events.on('error', (error) => {
        this.errorText = t(this._locale, 'trackError');
        this.pushViewState();
        this.options.onError?.(error);
      }),
    );
  }

  private handleCoreState(snapshot: PlaybackSnapshot): void {
    const playingChanged = snapshot.playing !== this.lastPlaying;
    this.lastPlaying = snapshot.playing;
    if (snapshot.playing && this.errorText) this.errorText = null;
    this.pushViewState({ snapshot });
    this.mediaSession.setPlaybackState(snapshot.playing ? 'playing' : snapshot.track ? 'paused' : 'none');
    this.pushPositionState(snapshot);
    if (playingChanged) this.refreshVisualizer();
  }

  private handleCoreTime(time: number, duration: number): void {
    this._view?.setPosition(time, duration);
    const now = this.scheduler.now();
    if (now - this.lastPositionPush >= 1000) {
      this.lastPositionPush = now;
      this.mediaSession.setPosition(duration, time, this._settings.speed);
    }
  }

  private pushPositionState(snapshot: PlaybackSnapshot): void {
    this.lastPositionPush = this.scheduler.now();
    this.mediaSession.setPosition(snapshot.duration, snapshot.currentTime, snapshot.speed);
  }

  private handleSleepChange(state: SleepTimerState): void {
    if (state.mode === 'off') this.sleepMinutes = null;
    this._view?.setState({
      sleep: state,
      sleepMinutes: this.sleepMinutes,
      snapshot: this.core.snapshot,
      settings: this._settings,
    });
  }

  private pushViewState(extra: { snapshot?: PlaybackSnapshot; artworkUrl?: string | null; locale?: Locale } = {}): void {
    if (!this._view) return;
    this._view.setState({
      locale: extra.locale ?? this._locale,
      settings: this._settings,
      snapshot: extra.snapshot ?? this.core.snapshot,
      sleep: this.sleepTimer.state,
      sleepMinutes: this.sleepMinutes,
      loopFeedback: this.loopFeedback,
      error: this.errorText,
      storage: this.storageReport,
      storageBusy: this.storageBusy,
      ...(extra.artworkUrl !== undefined ? { artworkUrl: extra.artworkUrl } : {}),
    });
  }

  // ---------------------------------------------------------------- Media Session handlers

  private bindMediaSession(): void {
    this.mediaSession.bind({
      play: () => this.play(),
      pause: () => this.core.pause(),
      nexttrack: () => {
        this.core.next();
      },
      previoustrack: () => this.core.prev(),
      seekto: (time) => this.core.seek(time),
      seekbackward: (offset) => this.core.seekBy(-offset),
      seekforward: (offset) => this.core.seekBy(offset),
    });
  }

  // ---------------------------------------------------------------- teardown

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this._visualizer?.destroy();
    this._visualizer = null;
    this.mediaSession.dispose();
    this.sleepTimer.destroy();
    this.core.destroy();
    for (const off of this.unsubscribe.splice(0)) off();
    this._view?.destroy();
    this._view = null;
    for (const audio of this.audioElements.splice(0)) {
      try {
        audio.remove();
      } catch {
        // ignore
      }
    }
    this._graph?.dispose();
    this._graph = null;
  }
}

/** Creates a complete player: panel, audio graph, waveform, visualizer, Media Session and timers. */
export function createPlayerApp(options: PlayerAppOptions): PlayerApp {
  return new PlayerApp(options);
}
