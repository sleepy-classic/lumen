/**
 * Shared types for the Lumen player module.
 * No runtime dependencies. Safe to import from the shell, tests and workers.
 */

export type Locale = 'en' | 'de';

export interface Artwork {
  /** Image URL. */
  src: string;
  /** Optional `WxH` hint, for example `256x256`. */
  sizes?: string;
  /** Optional MIME type, for example `image/jpeg`. */
  type?: string;
}

/** Concrete stream quality tiers. */
export type AudioQuality = 'low' | 'normal' | 'high' | 'lossless';

/** User-facing quality setting. `auto` resolves from the network and data saver. */
export type QualitySetting = 'auto' | AudioQuality;

export type EqPresetId = 'flat' | 'bass' | 'vocal' | 'rock' | 'jazz' | 'electronic' | 'custom';

export type RepeatMode = 'off' | 'all' | 'one';

export interface Track {
  id: string;
  title: string;
  artist: string;
  album?: string;
  /** Default stream URL. Always required. */
  url: string;
  /** Optional per-quality stream URLs. Missing tiers fall back downwards. */
  sources?: Partial<Record<AudioQuality, string>>;
  /** Duration in seconds when the catalog knows it. */
  duration?: number;
  artwork?: Artwork[];
  /** Optional measured integrated loudness in LUFS. Overrides the decoded estimate. */
  loudnessDb?: number;
}

export interface EqSettings {
  enabled: boolean;
  preset: EqPresetId;
  /** Gain in dB per band. Length equals `EQ_FREQS.length`. */
  gains: number[];
}

export interface AudioSettings {
  /** Duration of the crossfade into the next track. 0 switches crossfade off. */
  crossfadeSeconds: number;
  gapless: boolean;
  speed: number;
  repeat: RepeatMode;
  shuffle: boolean;
  eq: EqSettings;
  /** Low-shelf boost in dB at about 90 Hz. 0 switches it off. */
  bassBoostDb: number;
  normalizeLoudness: boolean;
  /** Target loudness in LUFS. */
  targetLoudness: number;
  quality: QualitySetting;
  dataSaver: boolean;
  carMode: boolean;
  coverBackground: boolean;
  visualizer: boolean;
  /** Fade-out time when the sleep timer expires. */
  sleepFadeSeconds: number;
}

/** What the player needs from the current network and settings. */
export interface DataPolicy {
  /** True when the user or the browser asks to save data. */
  saver: boolean;
  effectiveQuality: AudioQuality;
  preload: 'none' | 'metadata' | 'auto';
  /** Preload the next track on the standby deck. */
  preloadNext: boolean;
  /** Fetch and decode a track the first time to get peaks and loudness. */
  decodePeaks: boolean;
  /** Use peaks that are already in the cache, even when saving data. */
  useCachedPeaks: boolean;
  cachePeaks: boolean;
  visualizerEnabled: boolean;
  visualizerMaxFps: number;
  artworkVariant: 'small' | 'large';
}

export interface LoopState {
  a: number | null;
  b: number | null;
  active: boolean;
}

export interface SleepTimerState {
  mode: 'off' | 'duration' | 'end-of-track';
  /** Timestamp in ms on the scheduler clock, or null. */
  endsAt: number | null;
  remainingMs: number;
  fading: boolean;
}

export interface Rgb {
  r: number;
  g: number;
  b: number;
}

export interface Palette {
  base: Rgb;
  background: Rgb;
  surface: Rgb;
  text: Rgb;
  textMuted: Rgb;
  accent: Rgb;
  onAccent: Rgb;
  wavePlayed: Rgb;
  waveUnplayed: Rgb;
  border: Rgb;
  visualizer: Rgb[];
  contrast: {
    textOnBackground: number;
    textOnSurface: number;
    mutedOnBackground: number;
    mutedOnSurface: number;
    accentOnBackground: number;
    onAccent: number;
  };
}
