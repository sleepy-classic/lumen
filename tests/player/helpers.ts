/**
 * Test doubles for the player suite: manual clock, fake decks, fake Web Audio, fake Media Session
 * and a happy-dom document with a recording 2D canvas context.
 */
import { Window } from 'happy-dom';
import type { Artwork, Track } from '../../src/features/player/types';
import type { Deck, DeckEvent, DeckEventHandler } from '../../src/features/player/decks';
import type { FadeShape } from '../../src/features/player/crossfade';
import type { MediaSessionActionDetails, MediaSessionLike, MediaSessionPositionState } from '../../src/features/player/media-session';
import type { KeyValueStore, Scheduler } from '../../src/features/player/util';
import type { AudioBufferLike } from '../../src/features/player/peaks';

// ---------------------------------------------------------------- manual clock

interface TimerEntry {
  at: number;
  fn: () => void;
  interval: number | null;
}

export class ManualScheduler implements Scheduler {
  private time = 0;
  private nextId = 1;
  private readonly timers = new Map<number, TimerEntry>();

  now(): number {
    return this.time;
  }

  setTimeout(fn: () => void, ms: number): number {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + Math.max(0, ms), fn, interval: null });
    return id;
  }

  clearTimeout(id: number): void {
    this.timers.delete(id);
  }

  setInterval(fn: () => void, ms: number): number {
    const id = this.nextId++;
    const every = Math.max(1, ms);
    this.timers.set(id, { at: this.time + every, fn, interval: every });
    return id;
  }

  clearInterval(id: number): void {
    this.timers.delete(id);
  }

  /** Moves the clock forward and runs every timer that becomes due, including new ones. */
  advance(ms: number): void {
    const target = this.time + ms;
    let guard = 0;
    while (guard < 100000) {
      guard += 1;
      let nextId: number | null = null;
      let next: TimerEntry | null = null;
      for (const [id, timer] of this.timers) {
        if (timer.at > target) continue;
        if (!next || timer.at < next.at || (timer.at === next.at && id < nextId!)) {
          next = timer;
          nextId = id;
        }
      }
      if (!next || nextId === null) break;
      this.time = Math.max(this.time, next.at);
      if (next.interval === null) this.timers.delete(nextId);
      else next.at = this.time + next.interval;
      next.fn();
    }
    this.time = target;
  }

  pending(): number {
    return this.timers.size;
  }
}

// ---------------------------------------------------------------- fake deck

export class FakeDeck implements Deck {
  track: Track | null = null;
  url = '';
  preload = 'metadata';
  duration = 0;
  currentTime = 0;
  paused = true;
  rate = 1;
  gain = 1;
  readonly loads: Array<{ track: Track; url: string; preload: string }> = [];
  readonly gainCalls: Array<{ value: number; seconds: number; shape: string }> = [];
  readonly seekCalls: number[] = [];
  readonly rateCalls: number[] = [];
  readonly events: DeckEvent[] = [];
  playCalls = 0;
  pauseCalls = 0;
  playError: Error | null = null;
  private readonly handlers = new Map<DeckEvent, Set<DeckEventHandler>>();

  constructor(readonly slot: string) {}

  load(track: Track, url: string, options: { preload: 'none' | 'metadata' | 'auto'; autoplay?: boolean }): void {
    this.track = track;
    this.url = url;
    this.preload = options.preload;
    this.currentTime = 0;
    this.paused = true;
    this.gain = 1;
    this.duration = track.duration ?? 180;
    this.loads.push({ track, url, preload: options.preload });
    if (options.autoplay) void this.play().catch(() => undefined);
  }

  play(): Promise<void> {
    this.playCalls += 1;
    if (this.playError) return Promise.reject(this.playError);
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.pauseCalls += 1;
    this.paused = true;
  }

  seek(seconds: number): void {
    this.currentTime = seconds;
    this.seekCalls.push(seconds);
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.rateCalls.push(rate);
  }

  setGain(value: number, seconds = 0, shape: FadeShape = 'linear'): void {
    this.gain = value;
    this.gainCalls.push({ value, seconds, shape });
  }

  on(event: DeckEvent, handler: DeckEventHandler): () => void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(handler);
    return () => this.handlers.get(event)?.delete(handler);
  }

  emit(event: DeckEvent): void {
    this.events.push(event);
    for (const handler of [...(this.handlers.get(event) ?? [])]) handler();
  }

  /** Simulates the end of the track. */
  finish(): void {
    if (this.duration > 0) this.currentTime = this.duration;
    this.paused = true;
    this.emit('ended');
  }

  dispose(): void {
    this.handlers.clear();
  }
}

// ---------------------------------------------------------------- tracks and audio buffers

export function makeArtwork(color: string): Artwork[] {
  return [
    { src: `https://art.test/${color}-96.jpg`, sizes: '96x96', type: 'image/jpeg' },
    { src: `https://art.test/${color}-640.jpg`, sizes: '640x640', type: 'image/jpeg' },
  ];
}

export function makeTracks(count = 4): Track[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `t${index + 1}`,
    title: `Track ${index + 1}`,
    artist: `Artist ${index + 1}`,
    album: 'Album',
    url: `https://audio.test/${index + 1}.mp3`,
    duration: 200,
    artwork: makeArtwork(String(index + 1)),
  }));
}

/** Builds a fake decoded buffer. `amplitude` is a 0..1 peak level for every sample. */
export function makeBuffer(options: {
  frames?: number;
  channels?: number;
  sampleRate?: number;
  amplitude?: number;
  fill?: (channel: number, frame: number) => number;
} = {}): AudioBufferLike {
  const frames = options.frames ?? 4000;
  const channels = options.channels ?? 2;
  const sampleRate = options.sampleRate ?? 1000;
  const data: Float32Array[] = [];
  const amplitude = options.amplitude ?? 0.5;
  for (let c = 0; c < channels; c += 1) {
    const samples = new Float32Array(frames);
    for (let i = 0; i < frames; i += 1) {
      samples[i] = options.fill ? options.fill(c, i) : (i % 2 === 0 ? 1 : -1) * amplitude;
    }
    data.push(samples);
  }
  return {
    numberOfChannels: channels,
    length: frames,
    sampleRate,
    duration: frames / sampleRate,
    getChannelData: (channel: number) => data[channel],
  };
}

// ---------------------------------------------------------------- fake Web Audio

export class FakeAudioParam {
  value: number;
  readonly calls: Array<{ type: string; args: unknown[] }> = [];
  curve: Float32Array | null = null;

  constructor(value = 0) {
    this.value = value;
  }

  cancelScheduledValues(time: number): void {
    this.calls.push({ type: 'cancelScheduledValues', args: [time] });
  }

  cancelAndHoldAtTime(time: number): void {
    this.calls.push({ type: 'cancelAndHoldAtTime', args: [time] });
  }

  setTargetAtTime(target: number, start: number, constant: number): void {
    this.calls.push({ type: 'setTargetAtTime', args: [target, start, constant] });
    this.value = target;
  }

  setValueAtTime(value: number, time: number): void {
    this.calls.push({ type: 'setValueAtTime', args: [value, time] });
    this.value = value;
  }

  linearRampToValueAtTime(value: number, time: number): void {
    this.calls.push({ type: 'linearRampToValueAtTime', args: [value, time] });
    this.value = value;
  }

  setValueCurveAtTime(curve: Float32Array, time: number, duration: number): void {
    this.calls.push({ type: 'setValueCurveAtTime', args: [Array.from(curve), time, duration] });
    this.curve = curve;
    this.value = curve[curve.length - 1];
  }
}

export class FakeAudioNode {
  readonly outputs: FakeAudioNode[] = [];
  disconnected = false;

  connect<T extends FakeAudioNode>(target: T): T {
    this.outputs.push(target);
    return target;
  }

  disconnect(): void {
    this.disconnected = true;
    this.outputs.length = 0;
  }
}

export class FakeGainNode extends FakeAudioNode {
  readonly gain: FakeAudioParam;

  constructor(initial = 1) {
    super();
    this.gain = new FakeAudioParam(initial);
  }
}

export class FakeBiquadNode extends FakeAudioNode {
  type = 'lowpass';
  readonly frequency = new FakeAudioParam(350);
  readonly Q = new FakeAudioParam(1);
  readonly gain = new FakeAudioParam(0);
}

export class FakeAnalyserNode extends FakeAudioNode {
  fftSize = 2048;
  smoothingTimeConstant = 0.8;
  minDecibels = -100;
  maxDecibels = -30;
  frequencyBinCount = 1024;
  pattern: number[] | null = null;

  getByteFrequencyData(array: Uint8Array): void {
    for (let i = 0; i < array.length; i += 1) {
      array[i] = this.pattern ? this.pattern[i % this.pattern.length] : 0;
    }
  }
}

export class FakeAudioContext {
  readonly destination = new FakeAudioNode();
  readonly gains: FakeGainNode[] = [];
  readonly biquads: FakeBiquadNode[] = [];
  readonly analysers: FakeAnalyserNode[] = [];
  readonly sources: Array<{ element: HTMLAudioElement; outputs: FakeAudioNode[] }> = [];
  currentTime = 0;
  state: 'suspended' | 'running' = 'suspended';
  resumeCalls = 0;

  createGain(): FakeGainNode {
    const node = new FakeGainNode(1);
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): FakeBiquadNode {
    const node = new FakeBiquadNode();
    this.biquads.push(node);
    return node;
  }

  createAnalyser(): FakeAnalyserNode {
    const node = new FakeAnalyserNode();
    this.analysers.push(node);
    return node;
  }

  createMediaElementSource(element: HTMLAudioElement): FakeAudioNode & { element: HTMLAudioElement } {
    const node = Object.assign(new FakeAudioNode(), { element });
    this.sources.push({ element, outputs: node.outputs });
    return node;
  }

  resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
    return Promise.resolve();
  }
}

// ---------------------------------------------------------------- fake Media Session

export class FakeMediaSession implements MediaSessionLike {
  metadata: unknown = null;
  playbackState: 'none' | 'paused' | 'playing' = 'none';
  readonly handlers = new Map<string, ((details?: MediaSessionActionDetails) => void) | null>();
  readonly positionCalls: Array<MediaSessionPositionState | undefined> = [];
  readonly unsupported = new Set<string>();
  throwOnPosition = false;

  setActionHandler(action: string, handler: ((details: MediaSessionActionDetails) => void) | null): void {
    if (this.unsupported.has(action)) throw new TypeError(`Unsupported action ${action}`);
    this.handlers.set(action, handler);
  }

  setPositionState(state?: MediaSessionPositionState): void {
    if (this.throwOnPosition) throw new TypeError('Invalid position state');
    this.positionCalls.push(state);
  }

  trigger(action: string, details?: MediaSessionActionDetails): void {
    this.handlers.get(action)?.(details);
  }
}

// ---------------------------------------------------------------- fake key-value store

export class MemoryKeyValueStore implements KeyValueStore {
  readonly map = new Map<string, string>();
  failWrites = false;

  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  // Storage-like helpers so prefix clearing and byte counts work like localStorage.
  get length(): number {
    return this.map.size;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
}

// ---------------------------------------------------------------- DOM and canvas

export interface RecordedRect {
  x: number;
  y: number;
  width: number;
  height: number;
  style: string;
}

export interface FakeCanvasContext {
  fillStyle: string;
  strokeStyle: string;
  rects: RecordedRect[];
  roundRects: RecordedRect[];
  cleared: number;
  saved: number;
  restored: number;
  transforms: number[][];
  save(): void;
  restore(): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  roundRect(x: number, y: number, w: number, h: number, r: number): void;
  beginPath(): void;
  fill(): void;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  scale(x: number, y: number): void;
  drawImage(...args: unknown[]): void;
  getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray; width: number; height: number };
}

export function createFakeCanvasContext(pixels?: Uint8ClampedArray): FakeCanvasContext {
  let pending: { x: number; y: number; width: number; height: number } | null = null;
  const ctx: FakeCanvasContext = {
    fillStyle: '',
    strokeStyle: '',
    rects: [],
    roundRects: [],
    cleared: 0,
    saved: 0,
    restored: 0,
    transforms: [],
    save() {
      this.saved += 1;
    },
    restore() {
      this.restored += 1;
    },
    clearRect() {
      this.cleared += 1;
    },
    fillRect(x, y, w, h) {
      this.rects.push({ x, y, width: w, height: h, style: this.fillStyle });
    },
    roundRect(x, y, w, h) {
      pending = { x, y, width: w, height: h };
    },
    beginPath() {
      pending = null;
    },
    fill() {
      if (pending) this.roundRects.push({ ...pending, style: this.fillStyle });
    },
    setTransform(a, b, c, d, e, f) {
      this.transforms.push([a, b, c, d, e, f]);
    },
    scale(x, y) {
      this.transforms.push([x, 0, 0, y, 0, 0]);
    },
    drawImage() {
      // no-op
    },
    getImageData(x, y, w, h) {
      const data = pixels ?? new Uint8ClampedArray(w * h * 4);
      return { data, width: w, height: h };
    },
  };
  return ctx;
}

export interface TestDom {
  window: Window;
  document: Document;
  /** Sets the element size used by getBoundingClientRect and clientWidth/clientHeight. */
  size(element: Element, width: number, height: number): void;
  pointer(type: string, init: { clientX: number; clientY?: number; pointerId?: number; pointerType?: string; button?: number }): Event;
  cleanup(): void;
}

export function createDom(): TestDom {
  const window = new Window({ url: 'http://localhost/' });
  const document = window.document as unknown as Document;
  const CanvasCtor = (window as unknown as { HTMLCanvasElement: typeof HTMLCanvasElement }).HTMLCanvasElement;
  const contexts = new WeakMap<HTMLCanvasElement, FakeCanvasContext>();
  const originalGetContext = CanvasCtor.prototype.getContext;
  // Return a recording 2D context for every canvas. Pixels can be injected via canvas.dataset later.
  (CanvasCtor.prototype as unknown as { getContext: (this: HTMLCanvasElement, type: string) => unknown }).getContext =
    function getContext(this: HTMLCanvasElement, type: string): unknown {
      if (type !== '2d') return null;
      let ctx = contexts.get(this);
      if (!ctx) {
        const injected = (this as unknown as { __pixels?: Uint8ClampedArray }).__pixels;
        ctx = createFakeCanvasContext(injected);
        contexts.set(this, ctx);
      }
      return ctx;
    };

  const size = (element: Element, width: number, height: number): void => {
    const rect = {
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: width,
      bottom: height,
      width,
      height,
      toJSON() {
        return { width, height };
      },
    };
    Object.defineProperty(element, 'getBoundingClientRect', { configurable: true, value: () => rect });
    Object.defineProperty(element, 'clientWidth', { configurable: true, value: width });
    Object.defineProperty(element, 'clientHeight', { configurable: true, value: height });
  };

  const pointer = (
    type: string,
    init: { clientX: number; clientY?: number; pointerId?: number; pointerType?: string; button?: number },
  ): Event => {
    const PointerCtor = (window as unknown as { PointerEvent?: typeof MouseEvent }).PointerEvent ?? window.MouseEvent;
    const event = new PointerCtor(type, {
      bubbles: true,
      cancelable: true,
      clientX: init.clientX,
      clientY: init.clientY ?? 10,
      button: init.button ?? 0,
    });
    Object.defineProperty(event, 'pointerId', { value: init.pointerId ?? 1 });
    Object.defineProperty(event, 'pointerType', { value: init.pointerType ?? 'touch' });
    return event as unknown as Event;
  };

  return {
    window,
    document,
    size,
    pointer,
    cleanup() {
      (CanvasCtor.prototype as unknown as { getContext: unknown }).getContext = originalGetContext;
      try {
        void window.happyDOM.close();
      } catch {
        // ignore
      }
    },
  };
}

/** A 1x1..N pixel RGBA helper for palette tests: fills `count` pixels with one color. */
export function solidPixels(count: number, rgba: [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i += 1) data.set(rgba, i * 4);
  return data;
}
