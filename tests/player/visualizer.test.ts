import { afterEach, describe, expect, it } from './_test-api';
import { Visualizer, computeSpectrumBars, smoothSpectrum } from '../../src/features/player/visualizer';
import { createDom, type FakeCanvasContext, type TestDom } from './helpers';

function makeAnalyser(values: number[]): { analyser: AnalyserNode; reads: () => number } {
  let reads = 0;
  const analyser = {
    frequencyBinCount: 64,
    fftSize: 128,
    getByteFrequencyData(array: Uint8Array) {
      reads += 1;
      for (let i = 0; i < array.length; i += 1) array[i] = values[i % values.length];
    },
  };
  return { analyser: analyser as unknown as AnalyserNode, reads: () => reads };
}

function makeRaf() {
  let nextId = 1;
  let timestamp = 0;
  const queue = new Map<number, FrameRequestCallback>();
  return {
    raf: (callback: FrameRequestCallback): number => {
      const id = nextId++;
      queue.set(id, callback);
      return id;
    },
    caf: (id: number): void => {
      queue.delete(id);
    },
    pending: (): number => queue.size,
    /** Runs all callbacks queued right now at a time `ms` later. */
    step(ms = 16.7): void {
      timestamp += ms;
      const callbacks = [...queue.values()];
      queue.clear();
      for (const callback of callbacks) callback(timestamp);
    },
  };
}

describe('spectrum helpers', () => {
  it('maps bins to log-spaced bar heights between 0 and 1', () => {
    expect(Array.from(computeSpectrumBars(new Array(128).fill(0), 16))).toEqual(new Array(16).fill(0));
    const full = computeSpectrumBars(new Array(128).fill(255), 24);
    expect(full.every((v) => v === 1)).toBe(true);
    expect(computeSpectrumBars([], 8).every((v) => v === 0)).toBe(true);

    // One loud bin in the middle of the first bar's range.
    const data = [0, 255, 0, 0, 0, 0, 0, 0];
    const bars = computeSpectrumBars(data, 2, { minBin: 1, maxBin: 8 });
    // Bar 0 covers bins 1..2: average 127.5, max 255 -> (127.5 * 0.6 + 255 * 0.4) / 255 = 0.7
    expect(bars[0]).toBeCloseTo(0.7, 5);
    expect(bars[1]).toBe(0);
    // Out-of-range options are clamped.
    expect(computeSpectrumBars(data, 4, { minBin: -5, maxBin: 999 }).length).toBe(4);
  });

  it('smooths with separate attack and release speeds', () => {
    const rising = smoothSpectrum([0], [1], 16.7, 40, 240);
    expect(rising[0]).toBeCloseTo(1 - Math.exp(-16.7 / 40), 6);
    const falling = smoothSpectrum([1], [0], 16.7, 40, 240);
    expect(falling[0]).toBeCloseTo(Math.exp(-16.7 / 240), 6);
    // A rising target reacts faster than a falling one.
    expect(rising[0]).toBeGreaterThan(1 - falling[0]);
    // A missing target value counts as zero and decays with the release speed.
    expect(smoothSpectrum([0.5, 0.2], [0.5], 16.7)[1]).toBeCloseTo(0.2 * Math.exp(-16.7 / 240), 6);
  });
});

describe('Visualizer', () => {
  let dom: TestDom | null = null;

  afterEach(() => {
    dom?.cleanup();
    dom = null;
  });

  function setup(options: { reducedMotion?: boolean | (() => boolean); maxFps?: number } = {}) {
    dom = createDom();
    const canvas = dom.document.createElement('canvas');
    dom.document.body.appendChild(canvas);
    dom.size(canvas, 300, 56);
    const ctx = canvas.getContext('2d') as unknown as FakeCanvasContext;
    const { analyser, reads } = makeAnalyser([0, 120, 255, 60]);
    const raf = makeRaf();
    let visible = true;
    const visualizer = new Visualizer({
      canvas,
      analyser,
      doc: dom.document,
      bars: 16,
      colors: ['#111111', '#222222'],
      raf: raf.raf,
      caf: raf.caf,
      visibility: () => visible,
      reducedMotion: options.reducedMotion ?? false,
      maxFps: options.maxFps ?? 60,
    });
    return {
      dom,
      canvas,
      ctx,
      reads,
      raf,
      visualizer,
      setVisible: (value: boolean) => {
        visible = value;
      },
    };
  }

  it('runs one requestAnimationFrame loop with one analyser and draws bars', () => {
    const { visualizer, raf, reads, ctx, canvas } = setup();
    expect(canvas.getAttribute('role')).toBe('img');
    expect(canvas.getAttribute('aria-label')).toBe('Visualizer');
    visualizer.start();
    expect(raf.pending()).toBe(1);
    expect(reads()).toBe(0);

    raf.step();
    expect(reads()).toBe(1);
    expect(raf.pending()).toBe(1);
    expect(ctx.cleared).toBe(1);
    expect(ctx.roundRects.length).toBeGreaterThan(0);
    expect(ctx.roundRects.every((r) => r.style === '#111111' || r.style === '#222222')).toBe(true);
    // Bars stay inside the canvas.
    expect(ctx.roundRects.every((r) => r.x >= 0 && r.x + r.width <= 300 && r.y >= 0 && r.y + r.height <= 56)).toBe(true);

    raf.step();
    raf.step();
    expect(reads()).toBe(3);
    // Never more than one pending frame: still a single loop.
    expect(raf.pending()).toBe(1);
    // Calling start twice does not add a second loop.
    visualizer.start();
    expect(raf.pending()).toBe(1);
  });

  it('pauses the loop while the page is hidden and resumes when it is visible again', () => {
    const { visualizer, raf, reads, setVisible } = setup();
    visualizer.start();
    raf.step();
    expect(reads()).toBe(1);

    setVisible(false);
    visualizer.onVisibilityChange();
    expect(raf.pending()).toBe(0);
    raf.step();
    raf.step();
    expect(reads()).toBe(1);

    setVisible(true);
    visualizer.onVisibilityChange();
    expect(raf.pending()).toBe(1);
    raf.step();
    expect(reads()).toBe(2);
  });

  it('stops scheduling when a frame starts while hidden', () => {
    const { visualizer, raf, reads, setVisible } = setup();
    visualizer.start();
    setVisible(false);
    raf.step();
    expect(reads()).toBe(0);
    expect(raf.pending()).toBe(0);
    setVisible(true);
    visualizer.onVisibilityChange();
    raf.step();
    expect(reads()).toBe(1);
  });

  it('draws a single static frame with reduced motion and never starts a loop', () => {
    const { visualizer, raf, reads, ctx, canvas } = setup({ reducedMotion: true });
    visualizer.start();
    expect(raf.pending()).toBe(0);
    expect(reads()).toBe(1);
    expect(ctx.cleared).toBe(1);
    raf.step();
    expect(reads()).toBe(1);

    // Redraws happen only on request: invalidate, new colours, visibility return.
    visualizer.invalidate();
    expect(reads()).toBe(2);
    visualizer.setColors(['#123456']);
    expect(reads()).toBe(3);
    expect(ctx.roundRects.some((r) => r.style === '#123456')).toBe(true);
    expect(raf.pending()).toBe(0);

    visualizer.stop();
    visualizer.start();
    expect(reads()).toBe(4);
    expect(raf.pending()).toBe(0);
    expect(canvas.getAttribute('aria-label')).toBe('Visualizer');
  });

  it('reads reduced motion through a function each time', () => {
    let reduce = false;
    const { visualizer, raf, reads } = setup({ reducedMotion: () => reduce });
    visualizer.start();
    raf.step();
    expect(reads()).toBe(1);
    expect(raf.pending()).toBe(1);
    reduce = true;
    raf.step();
    expect(raf.pending()).toBe(0);
    expect(reads()).toBe(2);
  });

  it('caps the drawing rate without adding a second loop', () => {
    const { visualizer, raf, reads } = setup({ maxFps: 12 });
    visualizer.start();
    raf.step(16.7); // first frame always draws
    expect(reads()).toBe(1);
    expect(raf.pending()).toBe(1);
    raf.step(16.7);
    raf.step(16.7);
    raf.step(16.7);
    raf.step(16.7); // 5 frames, 83.5 ms since start: still under one 12 fps interval since the first draw
    expect(reads()).toBe(1);
    expect(raf.pending()).toBe(1);
    raf.step(16.7); // 100.2 ms after the first draw -> one more frame
    expect(reads()).toBe(2);
    expect(raf.pending()).toBe(1);
  });

  it('stops on stop() and cancels on destroy()', () => {
    const { visualizer, raf, reads } = setup();
    visualizer.start();
    raf.step();
    visualizer.stop();
    expect(raf.pending()).toBe(0);
    raf.step();
    expect(reads()).toBe(1);
    visualizer.start();
    expect(raf.pending()).toBe(1);
    visualizer.destroy();
    expect(raf.pending()).toBe(0);
    expect(visualizer.isRunning).toBe(false);
    raf.step();
    expect(reads()).toBe(1);
  });
});
