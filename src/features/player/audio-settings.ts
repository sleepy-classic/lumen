import type {
  AudioQuality,
  AudioSettings,
  DataPolicy,
  EqPresetId,
  EqSettings,
  QualitySetting,
  Track,
  Artwork,
} from './types';
import { clamp, isFiniteNumber, type KeyValueStore } from './util';

/** Ten band ISO centre frequencies in Hz. */
export const EQ_FREQS = [31, 62, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;
export const EQ_GAIN_MAX_DB = 12;
export const BASS_BOOST_MAX_DB = 12;
export const BASS_BOOST_FREQ_HZ = 90;
export const CROSSFADE_MAX_SECONDS = 12;
export const SPEED_MIN = 0.5;
export const SPEED_MAX = 2.5;
export const SPEED_PRESETS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
export const TARGET_LOUDNESS_MIN = -24;
export const TARGET_LOUDNESS_MAX = -9;
export const TARGET_LOUDNESS_DEFAULT = -14;
export const SLEEP_FADE_MAX_SECONDS = 15;

export const EQ_PRESETS: Record<Exclude<EqPresetId, 'custom'>, readonly number[]> = {
  flat: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bass: [7, 6, 5, 3, 1, 0, 0, 0, 1, 2],
  vocal: [-3, -2, -1, 1, 3, 4, 4, 2, 0, -1],
  rock: [4, 3, 2, 0, -1, -1, 0, 2, 3, 4],
  jazz: [-1, 1, 2, 2, 0, -1, 0, 1, 2, 3],
  electronic: [5, 4, 2, 0, -1, 1, 2, 3, 4, 5],
};

export const EQ_PRESET_IDS: readonly EqPresetId[] = ['flat', 'bass', 'vocal', 'rock', 'jazz', 'electronic', 'custom'];

export const QUALITY_SETTINGS: readonly QualitySetting[] = ['auto', 'low', 'normal', 'high', 'lossless'];
export const QUALITY_TIERS: readonly AudioQuality[] = ['low', 'normal', 'high', 'lossless'];

/** Approximate bitrate hint in kbit/s for each tier. Lossless is an estimate for FLAC. */
export const QUALITY_BITRATES: Record<AudioQuality, number> = {
  low: 96,
  normal: 160,
  high: 320,
  lossless: 1000,
};

export function flatGains(): number[] {
  return [...EQ_PRESETS.flat];
}

export function defaultEq(): EqSettings {
  return { enabled: false, preset: 'flat', gains: flatGains() };
}

export function defaultSettings(): AudioSettings {
  return {
    crossfadeSeconds: 0,
    gapless: true,
    speed: 1,
    repeat: 'off',
    shuffle: false,
    eq: defaultEq(),
    bassBoostDb: 0,
    normalizeLoudness: false,
    targetLoudness: TARGET_LOUDNESS_DEFAULT,
    quality: 'auto',
    dataSaver: false,
    carMode: false,
    coverBackground: true,
    visualizer: true,
    sleepFadeSeconds: 5,
  };
}

function clampBandGain(value: unknown): number {
  return isFiniteNumber(value) ? clamp(value, -EQ_GAIN_MAX_DB, EQ_GAIN_MAX_DB) : 0;
}

export function normalizeEq(input: unknown): EqSettings {
  const raw = (input ?? {}) as Partial<EqSettings>;
  const preset: EqPresetId = EQ_PRESET_IDS.includes(raw.preset as EqPresetId) ? (raw.preset as EqPresetId) : 'flat';
  const source = Array.isArray(raw.gains) ? raw.gains : [];
  let gains = flatGains().map((zero, index) => (index < source.length ? clampBandGain(source[index]) : zero));
  if (preset !== 'custom') {
    // A known preset always wins over stored band values.
    gains = [...EQ_PRESETS[preset]];
  }
  return { enabled: raw.enabled === true, preset, gains };
}

/** Validates unknown input (for example from localStorage) and fills missing fields. */
export function normalizeSettings(input: unknown): AudioSettings {
  const defaults = defaultSettings();
  const raw = (input ?? {}) as Partial<AudioSettings>;
  const repeat = raw.repeat === 'all' || raw.repeat === 'one' || raw.repeat === 'off' ? raw.repeat : defaults.repeat;
  const quality = QUALITY_SETTINGS.includes(raw.quality as QualitySetting)
    ? (raw.quality as QualitySetting)
    : defaults.quality;
  return {
    crossfadeSeconds: isFiniteNumber(raw.crossfadeSeconds)
      ? Math.round(clamp(raw.crossfadeSeconds, 0, CROSSFADE_MAX_SECONDS) * 10) / 10
      : defaults.crossfadeSeconds,
    gapless: typeof raw.gapless === 'boolean' ? raw.gapless : defaults.gapless,
    speed: isFiniteNumber(raw.speed) ? clamp(raw.speed, SPEED_MIN, SPEED_MAX) : defaults.speed,
    repeat,
    shuffle: typeof raw.shuffle === 'boolean' ? raw.shuffle : defaults.shuffle,
    eq: normalizeEq(raw.eq),
    bassBoostDb: isFiniteNumber(raw.bassBoostDb) ? clamp(raw.bassBoostDb, 0, BASS_BOOST_MAX_DB) : defaults.bassBoostDb,
    normalizeLoudness: typeof raw.normalizeLoudness === 'boolean' ? raw.normalizeLoudness : defaults.normalizeLoudness,
    targetLoudness: isFiniteNumber(raw.targetLoudness)
      ? clamp(raw.targetLoudness, TARGET_LOUDNESS_MIN, TARGET_LOUDNESS_MAX)
      : defaults.targetLoudness,
    quality,
    dataSaver: typeof raw.dataSaver === 'boolean' ? raw.dataSaver : defaults.dataSaver,
    carMode: typeof raw.carMode === 'boolean' ? raw.carMode : defaults.carMode,
    coverBackground: typeof raw.coverBackground === 'boolean' ? raw.coverBackground : defaults.coverBackground,
    visualizer: typeof raw.visualizer === 'boolean' ? raw.visualizer : defaults.visualizer,
    sleepFadeSeconds: isFiniteNumber(raw.sleepFadeSeconds)
      ? clamp(raw.sleepFadeSeconds, 0, SLEEP_FADE_MAX_SECONDS)
      : defaults.sleepFadeSeconds,
  };
}

/** Replaces the band gains with a preset. `custom` keeps the current gains. */
export function selectEqPreset(eq: EqSettings, preset: EqPresetId): EqSettings {
  if (preset === 'custom') return { ...eq, preset: 'custom', gains: [...eq.gains] };
  return { ...eq, preset, gains: [...EQ_PRESETS[preset]] };
}

/** Sets one band and marks the curve as custom. */
export function setEqBand(eq: EqSettings, bandIndex: number, gainDb: number): EqSettings {
  if (bandIndex < 0 || bandIndex >= EQ_FREQS.length) return { ...eq, gains: [...eq.gains] };
  const gains = [...eq.gains];
  gains[bandIndex] = clampBandGain(gainDb);
  return { ...eq, preset: 'custom', gains };
}

/** Step speed up or down through the presets. Values between presets snap to the next one. */
export function stepSpeed(current: number, direction: 1 | -1): number {
  const presets = SPEED_PRESETS;
  if (direction > 0) {
    for (const preset of presets) {
      if (preset > current + 0.001) return preset;
    }
    return presets[presets.length - 1];
  }
  for (let i = presets.length - 1; i >= 0; i -= 1) {
    if (presets[i] < current - 0.001) return presets[i];
  }
  return presets[0];
}

export interface NetworkHints {
  /** `navigator.connection.saveData`. */
  saveData?: boolean;
  /** `navigator.connection.effectiveType`, for example `4g` or `3g`. */
  effectiveType?: string;
}

const SLOW_NETWORKS = new Set(['slow-2g', '2g', '3g']);

/**
 * Derives every data-dependent choice from the settings and network hints.
 * Data saver (user setting or browser hint) always wins over the quality setting.
 */
export function resolveDataPolicy(
  settings: Pick<AudioSettings, 'dataSaver' | 'quality' | 'visualizer'>,
  env: NetworkHints = {},
): DataPolicy {
  const saver = settings.dataSaver === true || env.saveData === true;
  let effectiveQuality: AudioQuality;
  if (saver) {
    effectiveQuality = 'low';
  } else if (settings.quality === 'auto') {
    const type = (env.effectiveType ?? '').toLowerCase();
    effectiveQuality = SLOW_NETWORKS.has(type) ? 'normal' : 'high';
  } else {
    effectiveQuality = settings.quality;
  }
  return {
    saver,
    effectiveQuality,
    preload: saver ? 'none' : 'auto',
    preloadNext: !saver,
    decodePeaks: !saver,
    useCachedPeaks: true,
    cachePeaks: true,
    visualizerEnabled: settings.visualizer === true,
    visualizerMaxFps: saver ? 12 : 60,
    artworkVariant: saver ? 'small' : 'large',
  };
}

/** Picks the stream URL for a quality tier and falls back to lower tiers, then `track.url`. */
export function resolveStream(track: Track, quality: AudioQuality): string {
  const start = QUALITY_TIERS.indexOf(quality);
  for (let i = start; i >= 0; i -= 1) {
    const url = track.sources?.[QUALITY_TIERS[i]];
    if (url) return url;
  }
  for (let i = start + 1; i < QUALITY_TIERS.length; i += 1) {
    const url = track.sources?.[QUALITY_TIERS[i]];
    if (url) return url;
  }
  return track.url;
}

function artworkWidth(art: Artwork): number {
  const match = /^(\d+)x(\d+)$/.exec(art.sizes ?? '');
  return match ? Number(match[1]) : 100000;
}

/** Picks the smallest or largest artwork entry that has a URL. */
export function pickArtwork(track: Track, variant: 'small' | 'large'): Artwork | null {
  const list = (track.artwork ?? []).filter((art) => typeof art.src === 'string' && art.src.length > 0);
  if (list.length === 0) return null;
  const sorted = [...list].sort((a, b) => artworkWidth(a) - artworkWidth(b));
  return variant === 'small' ? sorted[0] : sorted[sorted.length - 1];
}

const SETTINGS_STORAGE_KEY = 'lm.player.settings.v1';

/** Loads settings from a key-value store. Corrupt or missing data returns defaults. */
export function loadSettings(store: KeyValueStore | null | undefined): AudioSettings {
  if (!store) return defaultSettings();
  try {
    const raw = store.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaultSettings();
    return normalizeSettings(JSON.parse(raw));
  } catch {
    return defaultSettings();
  }
}

/** Saves settings. Returns false when the store throws (private mode, quota). */
export function saveSettings(store: KeyValueStore | null | undefined, settings: AudioSettings): boolean {
  if (!store) return false;
  try {
    store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

export { SETTINGS_STORAGE_KEY };
