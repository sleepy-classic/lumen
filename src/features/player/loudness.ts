import { clamp, isFiniteNumber } from './util';

/** Converts a linear amplitude (0..1) to dBFS. Zero or negative gives -Infinity. */
export function dbFromAmplitude(amplitude: number): number {
  return amplitude > 0 ? 20 * Math.log10(amplitude) : -Infinity;
}

export interface NormalizationInput {
  /** Measured or estimated loudness of the track in dB. */
  loudnessDb: number | null | undefined;
  /** Peak level of the track in dBFS, when known. Protects against clipping after a boost. */
  peakDb?: number | null;
  /** Target loudness in LUFS. */
  targetLoudness: number;
  minGainDb?: number;
  maxGainDb?: number;
  /** Highest allowed peak after gain, in dBFS. Default -1. */
  peakCeilingDb?: number;
}

export const NORMALIZATION_MIN_GAIN_DB = -12;
export const NORMALIZATION_MAX_GAIN_DB = 12;
export const DEFAULT_PEAK_CEILING_DB = -1;

/**
 * Gain in dB that brings a track to the target loudness.
 * Unknown loudness returns 0. Boosts are limited so the peak stays below the ceiling.
 */
export function normalizationGainDb(input: NormalizationInput): number {
  const { loudnessDb, peakDb, targetLoudness } = input;
  if (!isFiniteNumber(loudnessDb) || !isFiniteNumber(targetLoudness)) return 0;
  const minGain = isFiniteNumber(input.minGainDb) ? input.minGainDb : NORMALIZATION_MIN_GAIN_DB;
  const maxGain = isFiniteNumber(input.maxGainDb) ? input.maxGainDb : NORMALIZATION_MAX_GAIN_DB;
  let gain = clamp(targetLoudness - loudnessDb, minGain, maxGain);
  if (isFiniteNumber(peakDb)) {
    const ceiling = isFiniteNumber(input.peakCeilingDb) ? input.peakCeilingDb : DEFAULT_PEAK_CEILING_DB;
    const headroom = ceiling - peakDb;
    if (gain > headroom) gain = headroom;
  }
  return Math.round(gain * 100) / 100;
}

/** Converts a gain in dB to a linear factor. */
export function normalizationLinearGain(gainDb: number): number {
  if (!isFiniteNumber(gainDb)) return 1;
  return 10 ** (gainDb / 20);
}
