import { afterEach, describe, expect, it } from './_test-api';
import {
  DEFAULT_WAVEFORM_COLORS,
  WaveformSeekBar,
  barCountForWidth,
  displayGain,
  progressFromClientX,
  resamplePeaks,
  type WaveformSeekBarOptions,
} from '../../src/features/player/waveform';
import { createDom, type FakeCanvasContext, type TestDom } from './helpers';

describe('waveform helpers', () => {
  it('maps pointer x to clamped progress', () => {
    expect(progressFromClientX(195, 0, 390)).toBe(0.5);
    expect(progressFromClientX(-20, 0, 390)).toBe(0);
    expect(progressFromClientX(500, 0, 390)).toBe(1);
    expect(progressFromClientX(10, 20, 0)).toBe(0);
  });

  it('resamples peaks by taking the maximum of each covered range', () => {
    const peaks = [0.1, 0.5, 0.2, 0.9];
    const round = (values: Float32Array) => Array.from(values).map((v) => Math.round(v * 100) / 100);
    expect(round(resamplePeaks(peaks, 2))).toEqual([0.5, 0.9]);
    expect(round(resamplePeaks(peaks, 4))).toEqual([0.1, 0.5, 0.2, 0.9]);
    expect(round(resamplePeaks([], 3))).toEqual([0, 0, 0]);
    // More bars than peaks: every bar still gets a value.
    expect(round(resamplePeaks([0.4, 0.8], 4))).toEqual([0.4, 0.4, 0.8, 0.8]);
  });

  it('auto-scales quiet tracks with a capped display gain', () => {
    expect(displayGain([0.5, 0.25])).toBeCloseTo(1.84, 6);
    expect(displayGain([0.1, 0.05])).toBe(4);
    expect(displayGain([0.01, 0.005])).toBe(1);
    expect(displayGain(null)).toBe(1);
  });

  it('picks a bar count for a width and clamps it', () => {
    expect(barCountForWidth(390)).toBe(65);
    expect(barCountForWidth(100)).toBe(24);
    expect(barCountForWidth(3000)).toBe(180);
    expect(barCountForWidth(0)).toBe(24);
  });
});

describe('WaveformSeekBar in the DOM', () => {
  let dom: TestDom | null = null;

  afterEach(() => {
    dom?.cleanup();
    dom = null;
  });

  function mount(options: Partial<WaveformSeekBarOptions> = {}, width = 390, height = 56) {
    dom = createDom();
    const bar = new WaveformSeekBar({
      doc: dom.document,
      title: 'Song',
      duration: 200,
      height,
      ...options,
    });
    dom.document.body.appendChild(bar.element);
    dom.size(bar.element, width, height);
    bar.resize();
    const canvas = bar.element.querySelector('canvas') as HTMLCanvasElement;
    const ctx = canvas.getContext('2d') as unknown as FakeCanvasContext;
    return { dom, bar, canvas, ctx };
  }

  it('exposes slider semantics with localized aria text', () => {
    const { bar } = mount({ peaks: new Float32Array(64).fill(0.5), position: 65 });
    const el = bar.element;
    expect(el.getAttribute('role')).toBe('slider');
    expect(el.getAttribute('tabindex')).toBe('0');
    expect(el.getAttribute('aria-orientation')).toBe('horizontal');
    expect(el.getAttribute('aria-label')).toBe('Seek in Song');
    expect(el.getAttribute('aria-valuemin')).toBe('0');
    expect(el.getAttribute('aria-valuemax')).toBe('200');
    expect(el.getAttribute('aria-valuenow')).toBe('65');
    expect(el.getAttribute('aria-valuetext')).toBe('1:05 of 3:20');
    bar.setLocale('de');
    expect(el.getAttribute('aria-label')).toBe('In Song spulen');
    expect(el.getAttribute('aria-valuetext')).toBe('1:05 von 3:20');
  });

  it('keeps a touch height of at least 44 px and shows a placeholder before peaks arrive', () => {
    const { bar, ctx } = mount({ height: 20, position: 50 });
    expect(bar.element.style.height).toBe('44px');
    dom!.size(bar.element, 390, 44);
    bar.resize();
    ctx.roundRects.length = 0;
    bar.setPosition(50);
    // draw only happens when the position changes; force one through setDuration.
    bar.setDuration(200);
    bar.setPeaks(null);
    expect(ctx.roundRects[0]).toMatchObject({ x: 0, width: 390, style: DEFAULT_WAVEFORM_COLORS.unplayed });
    expect(ctx.roundRects[1]).toMatchObject({ x: 0, width: 97.5, style: DEFAULT_WAVEFORM_COLORS.played });
    // Placeholder bars are not drawn when the stub draws nothing else.
    const thumb = ctx.roundRects[ctx.roundRects.length - 1];
    expect(thumb.style).toBe(DEFAULT_WAVEFORM_COLORS.thumb);
  });

  it('draws played and unplayed bars and a thumb that follows scrubbing at 390 px', () => {
    const peaks = new Float32Array(200).fill(0.8);
    const { dom: d, bar, ctx } = mount({
      peaks,
      position: 100,
      onScrub: () => undefined,
    });
    ctx.roundRects.length = 0;
    bar.setColors({});
    // 65 bars at 390 px; progress 0.5 covers bars with centre <= 0.5 -> 33 played, 32 unplayed.
    const barsPlayed = ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.played);
    const barsUnplayed = ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.unplayed);
    expect(barsPlayed.length).toBe(33);
    expect(barsUnplayed.length).toBe(32);
    const thumbBefore = ctx.roundRects.find((r) => r.style === DEFAULT_WAVEFORM_COLORS.thumb)!;
    expect(thumbBefore.x).toBeCloseTo(195 - 1.5, 5);
    expect(thumbBefore.width).toBe(3);

    // Touch drag from the centre to 75 percent of 390 px, as on a 390 px phone.
    ctx.roundRects.length = 0;
    const down = d.pointer('pointerdown', { clientX: 195, pointerType: 'touch', pointerId: 7 });
    bar.element.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(bar.isScrubbing).toBe(true);
    expect(bar.getDisplaySeconds()).toBe(100);
    let thumb = ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.thumb).pop()!;
    expect(thumb.x).toBeCloseTo(195 - 1.5, 5);

    ctx.roundRects.length = 0;
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 292.5, pointerType: 'touch', pointerId: 7 }));
    expect(bar.getDisplaySeconds()).toBe(150);
    expect(bar.element.getAttribute('aria-valuenow')).toBe('150');
    expect(bar.element.getAttribute('aria-valuetext')).toBe('2:30 of 3:20');
    thumb = ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.thumb).pop()!;
    expect(thumb.x).toBeCloseTo(292.5 - 1.5, 5);
    // Played bars grow while the thumb moves: 49 of 65 bars are now played.
    expect(ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.played).length).toBe(49);

    // A pointer that leaves the bar is clamped to the ends.
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 900, pointerType: 'touch', pointerId: 7 }));
    expect(bar.getDisplaySeconds()).toBe(200);
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: -30, pointerType: 'touch', pointerId: 7 }));
    expect(bar.getDisplaySeconds()).toBe(0);

    // A move from another pointer id is ignored.
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 195, pointerType: 'touch', pointerId: 99 }));
    expect(bar.getDisplaySeconds()).toBe(0);
  });

  it('commits the drag on pointerup and follows playback again afterwards', () => {
    const commits: number[] = [];
    const { dom: d, bar } = mount({
      peaks: new Float32Array(64).fill(0.5),
      position: 50,
      livePreviewMs: 0,
      onChange: (seconds) => commits.push(seconds),
    });
    bar.element.dispatchEvent(d.pointer('pointerdown', { clientX: 97.5 }));
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 146.25 })); // 37.5 % -> 75 s
    // Playback updates during the drag do not move the thumb away from the pointer.
    bar.setPosition(52);
    expect(bar.getDisplaySeconds()).toBe(75);
    expect(commits.length).toBe(0);
    bar.element.dispatchEvent(d.pointer('pointerup', { clientX: 146.25 }));
    expect(bar.isScrubbing).toBe(false);
    expect(commits).toEqual([75]);
    expect(bar.getDisplaySeconds()).toBe(75);
    bar.setPosition(52);
    expect(bar.getDisplaySeconds()).toBe(52);
  });

  it('cancels a drag without committing and restores the playback position', () => {
    const commits: number[] = [];
    const { dom: d, bar } = mount({
      position: 40,
      onChange: (seconds) => commits.push(seconds),
    });
    bar.element.dispatchEvent(d.pointer('pointerdown', { clientX: 300 }));
    expect(bar.getDisplaySeconds()).toBeCloseTo(200 * (300 / 390), 5);
    bar.element.dispatchEvent(d.pointer('pointercancel', { clientX: 300 }));
    expect(bar.isScrubbing).toBe(false);
    expect(commits).toEqual([]);
    expect(bar.getDisplaySeconds()).toBe(40);
    expect(bar.element.getAttribute('aria-valuenow')).toBe('40');
  });

  it('throttles live preview seeks but keeps the thumb under the pointer', () => {
    const previews: number[] = [];
    const { dom: d, bar } = mount({
      duration: 200,
      livePreviewMs: 10000,
      onScrub: (seconds) => previews.push(seconds),
    });
    bar.element.dispatchEvent(d.pointer('pointerdown', { clientX: 39 })); // 20 s, always previews
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 78 })); // 40 s, throttled
    bar.element.dispatchEvent(d.pointer('pointermove', { clientX: 117 })); // 60 s, throttled
    expect(bar.getDisplaySeconds()).toBeCloseTo(60, 5);
    expect(previews.length).toBe(1);
    expect(previews[0]).toBeCloseTo(20, 5);
    bar.element.dispatchEvent(d.pointer('pointerup', { clientX: 117 }));
  });

  it('ignores non-primary mouse buttons and missing duration', () => {
    const { dom: d, bar } = mount({ duration: 0, onChange: () => undefined });
    bar.element.dispatchEvent(d.pointer('pointerdown', { clientX: 100, pointerType: 'touch' }));
    expect(bar.isScrubbing).toBe(false);
    dom!.cleanup();
    dom = null;
    const second = mount({ onChange: () => undefined });
    second.bar.element.dispatchEvent(second.dom.pointer('pointerdown', { clientX: 100, pointerType: 'mouse', button: 2 }));
    expect(second.bar.isScrubbing).toBe(false);
  });

  it('scrubs with the keyboard', () => {
    const commits: number[] = [];
    const { dom: d, bar } = mount({ position: 50, onChange: (s) => commits.push(s) });
    const press = (key: string, shiftKey = false) => {
      const event = new d.window.KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true });
      bar.element.dispatchEvent(event);
      return event;
    };
    expect(press('ArrowRight').defaultPrevented).toBe(true);
    expect(commits.pop()).toBe(55);
    expect(press('ArrowRight', true)).toBeTruthy();
    expect(commits.pop()).toBe(70);
    expect(press('PageDown')).toBeTruthy();
    expect(commits.pop()).toBe(55);
    expect(press('End')).toBeTruthy();
    expect(commits.pop()).toBe(200);
    expect(press('Home')).toBeTruthy();
    expect(commits.pop()).toBe(0);
    expect(press('ArrowLeft')).toBeTruthy();
    expect(commits.pop()).toBe(0);
    expect(press('ArrowUp')).toBeTruthy();
    expect(commits.pop()).toBe(5);
    expect(press('a').defaultPrevented).toBe(false);
  });

  it('draws the A-B loop region and its markers on request', () => {
    const { bar, ctx } = mount({ duration: 200, position: 0 });
    ctx.rects.length = 0;
    ctx.roundRects.length = 0;
    bar.setLoop({ a: 20, b: 100, active: true });
    const region = ctx.rects.find((r) => r.style === DEFAULT_WAVEFORM_COLORS.loopRegion);
    expect(region).toBeDefined();
    expect(region!.x).toBeCloseTo(39, 5);
    expect(region!.width).toBeCloseTo(156, 5);
    const markers = ctx.roundRects.filter((r) => r.style === DEFAULT_WAVEFORM_COLORS.loopMarker);
    expect(markers.length).toBe(2);
    // Only A set: one marker, no region.
    ctx.rects.length = 0;
    bar.setLoop({ a: 20, b: null, active: false });
    expect(ctx.rects.some((r) => r.style === DEFAULT_WAVEFORM_COLORS.loopRegion)).toBe(false);
    bar.setLoop(null);
  });

  it('resizes the canvas for the device pixel ratio and redraws with new colors', () => {
    const { dom: d, bar, canvas, ctx } = mount({ peaks: new Float32Array(100).fill(0.5), position: 100 });
    expect(canvas.width).toBe(390);
    Object.defineProperty(d.window, 'devicePixelRatio', { configurable: true, value: 2 });
    d.size(bar.element, 390, 56);
    bar.resize();
    expect(canvas.width).toBe(780);
    expect(canvas.height).toBe(112);
    ctx.roundRects.length = 0;
    bar.setColors({ played: '#ff0000' });
    expect(ctx.roundRects.some((r) => r.style === '#ff0000')).toBe(true);
  });

  it('removes listeners and the element on destroy', () => {
    const commits: number[] = [];
    const { dom: d, bar } = mount({ onChange: (s) => commits.push(s) });
    bar.destroy();
    expect(bar.element.parentNode).toBeNull();
    bar.element.dispatchEvent(d.pointer('pointerdown', { clientX: 100 }));
    bar.setPosition(20);
    expect(commits).toEqual([]);
    expect(bar.isScrubbing).toBe(false);
  });
});
