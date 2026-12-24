import { describe, expect, it } from './_test-api';
import {
  DEFAULT_PEAK_BUCKETS,
  PEAK_RECORD_VERSION,
  PeakService,
  analyzeAudioBuffer,
  analyzeChannels,
  computePeaks,
  decodePeakRecord,
  encodePeakRecord,
  MemoryPeakStore,
  type PeakRecord,
  type PeakStore,
} from '../../src/features/player/peaks';
import { dbFromAmplitude, normalizationGainDb, normalizationLinearGain } from '../../src/features/player/loudness';
import { makeBuffer, makeTracks } from './helpers';

describe('computePeaks', () => {
  it('takes the largest absolute sample across channels per bucket', () => {
    const left = new Float32Array([0.1, -0.9, 0.2, 0.3]);
    const right = new Float32Array([-0.5, 0.2, 0.1, 0.8]);
    expect(Array.from(computePeaks([left, right], 2)).map((v) => Math.round(v * 100) / 100)).toEqual([0.9, 0.8]);
  });

  it('returns zeros for empty input and clamps sums above one', () => {
    expect(Array.from(computePeaks([], 4))).toEqual([0, 0, 0, 0]);
    expect(Array.from(computePeaks([new Float32Array([0, 0, 0, 0])], 3))).toEqual([0, 0, 0]);
    expect(Array.from(computePeaks([new Float32Array([1.7, 0.2])], 2)).map((v) => Math.round(v * 100) / 100)).toEqual([1, 0.2]);
    expect(computePeaks([new Float32Array([0.5, 0.5])], 0).length).toBe(0);
  });
});

describe('analyzeChannels and analyzeAudioBuffer', () => {
  it('measures peaks, RMS loudness, peak level and duration', () => {
    const buffer = makeBuffer({ frames: 4000, channels: 2, sampleRate: 1000, amplitude: 0.5 });
    const result = analyzeAudioBuffer(buffer, 4);
    expect(result.buckets).toBe(4);
    expect(Array.from(result.peaks).map((v) => Math.round(v * 10) / 10)).toEqual([0.5, 0.5, 0.5, 0.5]);
    // A square wave of +-0.5 has RMS 0.5, so -6.02 dBFS for both RMS and peak.
    expect(result.loudnessDb).toBeCloseTo(-6.0206, 3);
    expect(result.peakDb).toBeCloseTo(-6.0206, 3);
    expect(result.duration).toBe(4);
    expect(result.sampleRate).toBe(1000);
  });

  it('reports silence as -Infinity loudness', () => {
    const result = analyzeChannels([new Float32Array(100)], 1000, 3);
    expect(result.loudnessDb).toBe(-Infinity);
    expect(result.peakDb).toBe(-Infinity);
    expect(result.duration).toBeCloseTo(0.1, 6);
  });
});

describe('peak record encoding', () => {
  const record: PeakRecord = {
    peaks: new Float32Array([0, 0.25, 0.5, 0.75, 1]),
    buckets: 5,
    loudnessDb: -14.5,
    peakDb: -1.25,
    duration: 123.45,
    sampleRate: 44100,
  };

  it('round-trips peaks and metadata through a compact byte record', () => {
    const bytes = encodePeakRecord(record);
    expect(bytes.byteLength).toBe(24 + 5);
    const decoded = decodePeakRecord(bytes);
    expect(decoded).not.toBeNull();
    expect(decoded!.buckets).toBe(5);
    for (let i = 0; i < 5; i += 1) expect(decoded!.peaks[i]).toBeCloseTo(record.peaks[i], 2);
    expect(decoded!.loudnessDb).toBeCloseTo(-14.5, 3);
    expect(decoded!.peakDb).toBeCloseTo(-1.25, 3);
    expect(decoded!.duration).toBeCloseTo(123.45, 1);
    expect(decoded!.sampleRate).toBe(44100);
  });

  it('rejects foreign, truncated and wrong-version data', () => {
    const bytes = encodePeakRecord(record);
    expect(decodePeakRecord(null)).toBeNull();
    expect(decodePeakRecord(new Uint8Array(10))).toBeNull();
    const wrongMagic = bytes.slice();
    wrongMagic[0] = 0;
    expect(decodePeakRecord(wrongMagic)).toBeNull();
    const wrongVersion = bytes.slice();
    wrongVersion[4] = PEAK_RECORD_VERSION + 1;
    expect(decodePeakRecord(wrongVersion)).toBeNull();
    expect(decodePeakRecord(bytes.slice(0, bytes.byteLength - 1))).toBeNull();
  });

  it('decodes from an ArrayBuffer as well as a Uint8Array', () => {
    const bytes = encodePeakRecord(record);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const decoded = decodePeakRecord(copy.buffer);
    expect(decoded?.buckets).toBe(5);
  });
});

describe('PeakService cache', () => {
  function makeService(store: PeakStore | null, counter: { fetch: number; decode: number }, failFetch = false) {
    return new PeakService({
      store,
      buckets: 16,
      fetch: async () => {
        counter.fetch += 1;
        if (failFetch) throw new Error('network down');
        return new ArrayBuffer(16);
      },
      decode: async () => {
        counter.decode += 1;
        return makeBuffer({ frames: 800, channels: 1, sampleRate: 800, amplitude: 0.4 });
      },
    });
  }

  it('decodes once, stores the record, and serves later plays from the cache without decoding', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(store, counter);
    const [track] = makeTracks(1);

    const first = await service.get(track);
    expect(first).not.toBeNull();
    expect(first!.fromCache).toBe(false);
    expect(first!.peaks.length).toBe(16);
    expect(counter).toEqual({ fetch: 1, decode: 1 });
    expect(store.size).toBe(1);
    expect(await store.bytes()).toBe(24 + 16);

    const second = await service.get(track);
    expect(second).not.toBeNull();
    expect(second!.fromCache).toBe(true);
    expect(counter).toEqual({ fetch: 1, decode: 1 });
    expect(Array.from(second!.peaks)).toEqual(Array.from(first!.peaks));
    expect(second!.loudnessDb).toBeCloseTo(first!.loudnessDb, 3);
  });

  it('shares one decode between concurrent requests for the same track', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(store, counter);
    const [track] = makeTracks(1);

    const [a, b] = await Promise.all([service.get(track), service.get(track)]);
    expect(a).toBe(b);
    expect(counter).toEqual({ fetch: 1, decode: 1 });
  });

  it('serves cached peaks without fetching or decoding, even when decoding is disabled', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(store, counter);
    const [track] = makeTracks(1);
    await service.get(track);

    const cached = await service.get(track, { decode: false, network: false });
    expect(cached?.fromCache).toBe(true);
    expect(counter).toEqual({ fetch: 1, decode: 1 });
  });

  it('returns null without network or decode when nothing is cached (data saver)', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(store, counter);
    const [track] = makeTracks(1);

    const result = await service.get(track, { decode: false, network: false });
    expect(result).toBeNull();
    expect(counter).toEqual({ fetch: 0, decode: 0 });
  });

  it('propagates fetch errors and retries on the next call', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const failing = makeService(store, { fetch: 0, decode: 0 }, true);
    const [track] = makeTracks(1);
    await expect(failing.get(track)).rejects.toThrow('network down');

    const working = makeService(store, counter);
    const result = await working.get(track);
    expect(result?.fromCache).toBe(false);
    expect(counter.fetch).toBe(1);
  });

  it('uses a catalog loudness value when the track provides one', async () => {
    const store = new MemoryPeakStore();
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(store, counter);
    const [base] = makeTracks(1);
    const track = { ...base, loudnessDb: -9.5 };
    const result = await service.get(track);
    expect(result?.loudnessDb).toBe(-9.5);
    const cached = await service.get(track);
    expect(cached?.loudnessDb).toBe(-9.5);
  });

  it('still returns peaks when the cache write fails', async () => {
    const broken: PeakStore = {
      get: async () => null,
      set: async () => {
        throw new Error('quota');
      },
      delete: async () => undefined,
      clear: async () => undefined,
      bytes: async () => 0,
    };
    const counter = { fetch: 0, decode: 0 };
    const service = makeService(broken, counter);
    const [track] = makeTracks(1);
    const result = await service.get(track);
    expect(result?.peaks.length).toBe(16);
    expect(result?.fromCache).toBe(false);
  });

  it('keys records by track id, record version and bucket count', () => {
    const service = new PeakService({ store: null, buckets: 64 });
    expect(service.keyFor({ id: 'abc' })).toBe(`abc:v${PEAK_RECORD_VERSION}:b64`);
    expect(DEFAULT_PEAK_BUCKETS).toBe(800);
  });

  it('orders loudness gain below the peak ceiling and inside the gain limits', () => {
    expect(normalizationGainDb({ loudnessDb: -20, peakDb: -6, targetLoudness: -14 })).toBe(5);
    expect(normalizationGainDb({ loudnessDb: -20, peakDb: -3, targetLoudness: -14 })).toBe(2);
    expect(normalizationGainDb({ loudnessDb: -8, targetLoudness: -14 })).toBe(-6);
    expect(normalizationGainDb({ loudnessDb: -30, targetLoudness: -14 })).toBe(12);
    expect(normalizationGainDb({ loudnessDb: 0, targetLoudness: -14 })).toBe(-12);
    expect(normalizationGainDb({ loudnessDb: -Infinity, peakDb: -3, targetLoudness: -14 })).toBe(0);
    expect(normalizationGainDb({ loudnessDb: NaN, targetLoudness: -14 })).toBe(0);
    expect(normalizationGainDb({ loudnessDb: -20, peakDb: -0.2, targetLoudness: -14 })).toBe(-0.8);
    expect(normalizationLinearGain(6)).toBeCloseTo(1.9953, 3);
    expect(normalizationLinearGain(-6)).toBeCloseTo(0.5012, 3);
    expect(dbFromAmplitude(0.5)).toBeCloseTo(-6.0206, 3);
    expect(dbFromAmplitude(0)).toBe(-Infinity);
  });
});
