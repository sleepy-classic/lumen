import type { Track } from './types';
import { clamp01, isFiniteNumber } from './util';
import { dbFromAmplitude } from './loudness';

/** Default number of waveform columns stored per track. */
export const DEFAULT_PEAK_BUCKETS = 800;
export const PEAK_RECORD_MAGIC = 0x4c4d504b; // "LMPK"
export const PEAK_RECORD_VERSION = 1;
const HEADER_BYTES = 24;

/** The parts of `AudioBuffer` that peak analysis needs. */
export interface AudioBufferLike {
  readonly numberOfChannels: number;
  readonly length: number;
  readonly sampleRate: number;
  readonly duration: number;
  getChannelData(channel: number): Float32Array;
}

export interface PeakRecord {
  /** Peak amplitude (0..1) per bucket. */
  peaks: Float32Array;
  buckets: number;
  /** RMS level of the whole track in dBFS. Not K-weighted, so a close estimate of LUFS. */
  loudnessDb: number;
  /** Sample peak in dBFS. */
  peakDb: number;
  duration: number;
  sampleRate: number;
}

export interface TrackPeaks extends PeakRecord {
  /** True when the record came from the cache and no audio was decoded. */
  fromCache: boolean;
}

/**
 * Peak amplitude per bucket: the largest absolute sample across all channels in each bucket.
 * Empty buckets (more buckets than frames) stay at zero.
 */
export function computePeaks(channels: ArrayLike<Float32Array>, buckets: number): Float32Array {
  const count = Math.max(0, Math.floor(buckets));
  const out = new Float32Array(count);
  if (count === 0 || channels.length === 0) return out;
  const frames = channels[0]?.length ?? 0;
  if (frames === 0) return out;
  for (let b = 0; b < count; b += 1) {
    const start = Math.floor((b * frames) / count);
    const end = Math.min(frames, Math.max(start + 1, Math.floor(((b + 1) * frames) / count)));
    if (start >= frames) break;
    let max = 0;
    for (let c = 0; c < channels.length; c += 1) {
      const data = channels[c];
      if (!data) continue;
      const limit = Math.min(end, data.length);
      for (let i = start; i < limit; i += 1) {
        const value = data[i] < 0 ? -data[i] : data[i];
        if (value > max) max = value;
      }
    }
    out[b] = max > 1 ? 1 : max;
  }
  return out;
}

export interface ChannelAnalysis extends PeakRecord {}

/** Builds peaks, RMS loudness and peak level from raw channel data. */
export function analyzeChannels(
  channels: ArrayLike<Float32Array>,
  sampleRate: number,
  buckets: number,
  durationOverride?: number,
): ChannelAnalysis {
  const peaks = computePeaks(channels, buckets);
  const frames = channels[0]?.length ?? 0;
  let sumSquares = 0;
  let samples = 0;
  let maxAbs = 0;
  for (let c = 0; c < channels.length; c += 1) {
    const data = channels[c];
    if (!data) continue;
    samples += data.length;
    for (let i = 0; i < data.length; i += 1) {
      const value = data[i];
      sumSquares += value * value;
      const abs = value < 0 ? -value : value;
      if (abs > maxAbs) maxAbs = abs;
    }
  }
  const meanSquare = samples > 0 ? sumSquares / samples : 0;
  const rate = isFiniteNumber(sampleRate) && sampleRate > 0 ? sampleRate : 44100;
  const duration = isFiniteNumber(durationOverride) ? durationOverride : frames / rate;
  return {
    peaks,
    buckets: peaks.length,
    loudnessDb: meanSquare > 0 ? 10 * Math.log10(meanSquare) : -Infinity,
    peakDb: dbFromAmplitude(maxAbs),
    duration,
    sampleRate: rate,
  };
}

/** Analyzes a decoded `AudioBuffer` (or anything with the same shape). */
export function analyzeAudioBuffer(buffer: AudioBufferLike, buckets: number): ChannelAnalysis {
  const channels: Float32Array[] = [];
  for (let c = 0; c < buffer.numberOfChannels; c += 1) channels.push(buffer.getChannelData(c));
  const duration = isFiniteNumber(buffer.duration) && buffer.duration > 0 ? buffer.duration : undefined;
  return analyzeChannels(channels, buffer.sampleRate, buckets, duration);
}

/** Compact binary record for the cache: 24 byte header plus one byte per peak. */
export function encodePeakRecord(record: PeakRecord): Uint8Array {
  const buckets = record.peaks.length;
  const bytes = new Uint8Array(HEADER_BYTES + buckets);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, PEAK_RECORD_MAGIC, true);
  view.setUint8(4, PEAK_RECORD_VERSION);
  view.setUint8(5, 0);
  view.setUint16(6, buckets, true);
  view.setFloat32(8, record.loudnessDb, true);
  view.setFloat32(12, record.peakDb, true);
  view.setFloat32(16, record.duration, true);
  view.setFloat32(20, record.sampleRate, true);
  for (let i = 0; i < buckets; i += 1) {
    bytes[HEADER_BYTES + i] = Math.round(clamp01(record.peaks[i]) * 255);
  }
  return bytes;
}

/** Reads a record back. Returns null for foreign, corrupt or truncated data. */
export function decodePeakRecord(bytes: Uint8Array | ArrayBuffer | null | undefined): PeakRecord | null {
  if (!bytes) return null;
  const view = new DataView(bytes instanceof ArrayBuffer ? bytes : bytes.buffer, bytes instanceof ArrayBuffer ? 0 : bytes.byteOffset, bytes instanceof ArrayBuffer ? bytes.byteLength : bytes.byteLength);
  if (view.byteLength < HEADER_BYTES) return null;
  if (view.getUint32(0, true) !== PEAK_RECORD_MAGIC) return null;
  if (view.getUint8(4) !== PEAK_RECORD_VERSION) return null;
  const buckets = view.getUint16(6, true);
  if (buckets === 0 || view.byteLength !== HEADER_BYTES + buckets) return null;
  const peaks = new Float32Array(buckets);
  const source = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  for (let i = 0; i < buckets; i += 1) peaks[i] = source[HEADER_BYTES + i] / 255;
  const duration = view.getFloat32(16, true);
  const sampleRate = view.getFloat32(20, true);
  return {
    peaks,
    buckets,
    loudnessDb: view.getFloat32(8, true),
    peakDb: view.getFloat32(12, true),
    duration: isFiniteNumber(duration) ? duration : 0,
    sampleRate: isFiniteNumber(sampleRate) ? sampleRate : 44100,
  };
}

/** Persistent byte store for encoded peak records. */
export interface PeakStore {
  get(key: string): Promise<Uint8Array | null>;
  set(key: string, value: Uint8Array): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
  /** Total bytes held by the store. Used by the storage manager. */
  bytes(): Promise<number>;
}

export class MemoryPeakStore implements PeakStore {
  private readonly map = new Map<string, Uint8Array>();

  async get(key: string): Promise<Uint8Array | null> {
    return this.map.get(key) ?? null;
  }

  async set(key: string, value: Uint8Array): Promise<void> {
    this.map.set(key, value);
  }

  async delete(key: string): Promise<void> {
    this.map.delete(key);
  }

  async clear(): Promise<void> {
    this.map.clear();
  }

  async bytes(): Promise<number> {
    let total = 0;
    for (const value of this.map.values()) total += value.byteLength;
    return total;
  }

  get size(): number {
    return this.map.size;
  }
}

/** IndexedDB-backed peak store. Every method rejects when IndexedDB is missing. */
export class IndexedDbPeakStore implements PeakStore {
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(
    private readonly dbName: string = 'lm-player',
    private readonly storeName: string = 'peaks',
    private readonly factory: IDBFactory | undefined = typeof indexedDB !== 'undefined' ? indexedDB : undefined,
  ) {}

  get supported(): boolean {
    return this.factory !== undefined;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.factory) return Promise.reject(new Error('IndexedDB is not available'));
    if (!this.dbPromise) {
      const factory = this.factory;
      this.dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
        const request = factory.open(this.dbName, 1);
        request.onupgradeneeded = () => {
          const db = request.result;
          if (!db.objectStoreNames.contains(this.storeName)) db.createObjectStore(this.storeName);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error('IndexedDB open failed'));
        request.onblocked = () => reject(new Error('IndexedDB open blocked'));
      });
      this.dbPromise.catch(() => {
        this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  private async run<T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await this.open();
    return new Promise<T>((resolve, reject) => {
      let request: IDBRequest<T>;
      try {
        const tx = db.transaction(this.storeName, mode);
        request = work(tx.objectStore(this.storeName));
      } catch (error) {
        reject(error);
        return;
      }
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
    });
  }

  async get(key: string): Promise<Uint8Array | null> {
    const value = await this.run<Uint8Array | undefined>('readonly', (store) => store.get(key));
    return value ?? null;
  }

  async set(key: string, value: Uint8Array): Promise<void> {
    await this.run('readwrite', (store) => store.put(value, key));
  }

  async delete(key: string): Promise<void> {
    await this.run('readwrite', (store) => store.delete(key));
  }

  async clear(): Promise<void> {
    await this.run('readwrite', (store) => store.clear());
  }

  async bytes(): Promise<number> {
    const all = await this.run<Uint8Array[]>('readonly', (store) => store.getAll());
    let total = 0;
    for (const value of all) total += value?.byteLength ?? 0;
    return total;
  }
}

export type PeaksFetcher = (url: string) => Promise<ArrayBuffer>;
export type PeaksDecoder = (data: ArrayBuffer) => Promise<AudioBufferLike>;

export interface PeakServiceOptions {
  store?: PeakStore | null;
  buckets?: number;
  fetch?: PeaksFetcher;
  decode?: PeaksDecoder;
}

export interface PeakRequestOptions {
  /** Look in the cache first. Default true. */
  useCache?: boolean;
  /** Allow fetching and decoding when the cache has no record. Default true. */
  decode?: boolean;
  /** Allow a network fetch for the audio file. Default true. */
  network?: boolean;
}

async function defaultFetch(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Peak fetch failed with status ${response.status}`);
  return response.arrayBuffer();
}

async function defaultDecode(data: ArrayBuffer): Promise<AudioBufferLike> {
  const Ctor: typeof OfflineAudioContext | undefined =
    typeof OfflineAudioContext !== 'undefined'
      ? OfflineAudioContext
      : (globalThis as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  if (!Ctor) throw new Error('OfflineAudioContext is not available');
  const context = new Ctor(1, 1, 44100);
  return (await context.decodeAudioData(data)) as AudioBufferLike;
}

/**
 * Cache-first waveform peaks service.
 * A cache hit never fetches or decodes audio. Concurrent requests for the same track share one decode.
 */
export class PeakService {
  private readonly store: PeakStore | null;
  private readonly buckets: number;
  private readonly fetcher: PeaksFetcher;
  private readonly decoder: PeaksDecoder;
  private readonly inflight = new Map<string, Promise<TrackPeaks>>();

  constructor(options: PeakServiceOptions = {}) {
    this.store = options.store ?? null;
    const buckets = Math.round(options.buckets ?? DEFAULT_PEAK_BUCKETS);
    this.buckets = Math.min(4096, Math.max(16, Number.isFinite(buckets) ? buckets : DEFAULT_PEAK_BUCKETS));
    this.fetcher = options.fetch ?? defaultFetch;
    this.decoder = options.decode ?? defaultDecode;
  }

  keyFor(track: Pick<Track, 'id'>): string {
    return `${track.id}:v${PEAK_RECORD_VERSION}:b${this.buckets}`;
  }

  async get(track: Track, options: PeakRequestOptions = {}): Promise<TrackPeaks | null> {
    const key = this.keyFor(track);
    if (options.useCache !== false && this.store) {
      try {
        const raw = await this.store.get(key);
        const record = decodePeakRecord(raw);
        if (record) return this.applyCatalogLoudness(track, { ...record, fromCache: true });
      } catch {
        // A broken cache must never block playback. Fall through to decode.
      }
    }
    if (options.decode === false || options.network === false) return null;
    const pending = this.inflight.get(key);
    if (pending) return pending;
    const task = this.fetchAnalyzeStore(track, key).finally(() => {
      this.inflight.delete(key);
    });
    this.inflight.set(key, task);
    return task;
  }

  private applyCatalogLoudness(track: Track, record: TrackPeaks): TrackPeaks {
    return isFiniteNumber(track.loudnessDb) ? { ...record, loudnessDb: track.loudnessDb } : record;
  }

  private async fetchAnalyzeStore(track: Track, key: string): Promise<TrackPeaks> {
    const data = await this.fetcher(track.url);
    const buffer = await this.decoder(data);
    const analysis = analyzeAudioBuffer(buffer, this.buckets);
    const record: TrackPeaks = this.applyCatalogLoudness(track, { ...analysis, fromCache: false });
    if (this.store) {
      try {
        await this.store.set(key, encodePeakRecord(record));
      } catch {
        // Cache writes are best effort.
      }
    }
    return record;
  }
}
