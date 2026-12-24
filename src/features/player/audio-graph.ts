import { BASS_BOOST_FREQ_HZ, EQ_FREQS } from './audio-settings';
import type { AudioSettings } from './types';
import { fadeCurve, type FadeShape } from './crossfade';
import { clamp, isFiniteNumber } from './util';

/** One media element's connection into the shared graph. */
export interface DeckChannel {
  source: MediaElementAudioSourceNode;
  gain: GainNode;
  /** Current time of the audio clock in seconds, for gain automation. */
  now(): number;
  disconnect(): void;
}

function setParam(param: AudioParam, value: number): void {
  try {
    param.cancelScheduledValues(0);
  } catch {
    // Some test doubles and older engines have no automation methods.
  }
  param.value = value;
}

/**
 * Shared Web Audio chain for every deck:
 * deck gain -> input -> bass boost (lowshelf) -> 10 EQ bands -> normalisation gain -> master -> analyser -> output.
 * Exactly one AnalyserNode exists per graph.
 */
export class AudioGraph {
  readonly context: BaseAudioContext;
  readonly input: GainNode;
  readonly bassBoost: BiquadFilterNode;
  readonly eqBands: BiquadFilterNode[];
  readonly normalisation: GainNode;
  readonly master: GainNode;
  readonly analyser: AnalyserNode;
  private disposed = false;

  constructor(context: BaseAudioContext) {
    this.context = context;
    this.input = context.createGain();
    this.bassBoost = context.createBiquadFilter();
    this.bassBoost.type = 'lowshelf';
    this.bassBoost.frequency.value = BASS_BOOST_FREQ_HZ;
    this.bassBoost.gain.value = 0;

    this.eqBands = EQ_FREQS.map((frequency) => {
      const filter = context.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = frequency;
      filter.Q.value = 1.1;
      filter.gain.value = 0;
      return filter;
    });

    this.normalisation = context.createGain();
    this.normalisation.gain.value = 1;
    this.master = context.createGain();
    this.master.gain.value = 1;

    this.analyser = context.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.smoothingTimeConstant = 0.8;
    this.analyser.minDecibels = -90;
    this.analyser.maxDecibels = -10;

    let node: AudioNode = this.input;
    node.connect(this.bassBoost);
    node = this.bassBoost;
    for (const band of this.eqBands) {
      node.connect(band);
      node = band;
    }
    node.connect(this.normalisation);
    this.normalisation.connect(this.master);
    this.master.connect(this.analyser);
    this.analyser.connect(context.destination);
  }

  /** Routes a media element through the graph. Call once per element. */
  attach(element: HTMLMediaElement): DeckChannel {
    const source = (this.context as AudioContext).createMediaElementSource(element);
    const gain = this.context.createGain();
    gain.gain.value = 1;
    source.connect(gain);
    gain.connect(this.input);
    return {
      source,
      gain,
      now: () => (isFiniteNumber(this.context.currentTime) ? this.context.currentTime : 0),
      disconnect: () => {
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // Already disconnected.
        }
      },
    };
  }

  /** Applies equalizer and bass boost. Disabled EQ or zero boost sets flat gains. */
  applySound(settings: Pick<AudioSettings, 'eq' | 'bassBoostDb'>): void {
    const bass = isFiniteNumber(settings.bassBoostDb) ? clamp(settings.bassBoostDb, 0, 12) : 0;
    setParam(this.bassBoost.gain, bass);
    for (let i = 0; i < this.eqBands.length; i += 1) {
      const value = settings.eq.enabled ? clamp(settings.eq.gains[i] ?? 0, -12, 12) : 0;
      setParam(this.eqBands[i].gain, value);
    }
  }

  /** Sets the loudness normalisation gain in dB. */
  setNormalisationGain(db: number): void {
    const linear = 10 ** (clamp(isFiniteNumber(db) ? db : 0, -24, 12) / 20);
    const param = this.normalisation.gain;
    try {
      if (typeof param.setTargetAtTime === 'function' && typeof this.context.currentTime === 'number') {
        param.cancelScheduledValues(this.context.currentTime);
        param.setTargetAtTime(linear, this.context.currentTime, 0.04);
        return;
      }
    } catch {
      // Fall through to a direct value.
    }
    setParam(param, linear);
  }

  setMasterGain(value: number): void {
    setParam(this.master.gain, clamp(isFiniteNumber(value) ? value : 1, 0, 4));
  }

  /** Resumes a suspended context. Call from a user gesture. */
  async resume(): Promise<void> {
    const ctx = this.context as AudioContext;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      await ctx.resume();
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    try {
      this.analyser.disconnect();
      this.master.disconnect();
      this.normalisation.disconnect();
      for (const band of this.eqBands) band.disconnect();
      this.bassBoost.disconnect();
      this.input.disconnect();
    } catch {
      // ignore
    }
  }
}

/**
 * Ramps a deck gain node from `from` to `target` over `seconds`.
 * Equal-power curves for `in` and `out`; falls back to a linear ramp or an instant set.
 */
export function scheduleDeckGain(
  gainNode: GainNode | null | undefined,
  from: number,
  target: number,
  seconds: number,
  shape: FadeShape = 'linear',
  now = 0,
): void {
  if (!gainNode) return;
  const param = gainNode.gain;
  const start = isFiniteNumber(from) ? from : 1;
  const value = isFiniteNumber(target) ? target : 1;
  if (!isFiniteNumber(seconds) || seconds <= 0.001 || Math.abs(value - start) < 1e-4) {
    setParam(param, value);
    return;
  }
  try {
    const hold = (param as AudioParam & { cancelAndHoldAtTime?: (time: number) => void }).cancelAndHoldAtTime;
    if (typeof hold === 'function') hold.call(param, now);
    else if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
    if (typeof param.setValueCurveAtTime === 'function') {
      param.setValueCurveAtTime(fadeCurve(start, value, shape, 32), now, seconds);
      return;
    }
    if (typeof param.setValueAtTime === 'function' && typeof param.linearRampToValueAtTime === 'function') {
      param.setValueAtTime(start, now);
      param.linearRampToValueAtTime(value, now + seconds);
      return;
    }
  } catch {
    // Fall through to an instant set.
  }
  param.value = value;
}
