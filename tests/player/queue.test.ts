import { describe, expect, it } from './_test-api';
import { PlayQueue } from '../../src/features/player/queue';
import { AbLoop, AB_MIN_LENGTH_SECONDS } from '../../src/features/player/ab-loop';
import { crossfadeDuration, fadeCurve, fadeShape, fadeValue } from '../../src/features/player/crossfade';
import { makeTracks } from './helpers';

function seededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

const ids = (tracks: Array<{ id: string }>) => tracks.map((t) => t.id);

describe('PlayQueue', () => {
  const tracks = makeTracks(4); // t1..t4

  it('walks the natural order and stops at the end when repeat is off', () => {
    const queue = new PlayQueue(tracks);
    expect(queue.current?.id).toBe('t1');
    expect(ids(queue.sequence)).toEqual(['t1', 't2', 't3', 't4']);
    expect(queue.peekNext(false)?.track.id).toBe('t2');
    expect(queue.peekNext(true)?.track.id).toBe('t2');
    expect(queue.advance(false)?.track.id).toBe('t2');
    expect(queue.currentIndex).toBe(1);
    queue.advance(false);
    queue.advance(false);
    expect(queue.current?.id).toBe('t4');
    expect(queue.peekNext(false)).toBeNull();
    expect(queue.peekNext(true)).toBeNull();
    expect(queue.advance(true)).toBeNull();
    expect(queue.current?.id).toBe('t4');
  });

  it('starts at a given index and supports rewindToStart', () => {
    const queue = new PlayQueue(tracks, { startIndex: 2 });
    expect(queue.current?.id).toBe('t3');
    queue.advance(false);
    expect(queue.current?.id).toBe('t4');
    const entry = queue.rewindToStart();
    expect(entry?.track.id).toBe('t1');
    expect(entry?.wrapped).toBe(true);
    expect(queue.current?.id).toBe('t1');
  });

  it('applies repeat all to auto and manual advance and to prev', () => {
    const queue = new PlayQueue(tracks, { repeat: 'all', startIndex: 3 });
    const wrapped = queue.advance(false);
    expect(wrapped?.track.id).toBe('t1');
    expect(wrapped?.wrapped).toBe(true);
    expect(queue.prev()?.track.id).toBe('t4');
    expect(queue.prev()?.track.id).toBe('t3');
    const auto = queue.advance(true);
    expect(auto?.track.id).toBe('t4');
  });

  it('restarts the same track for auto advance with repeat one but skips with manual next', () => {
    const queue = new PlayQueue(tracks, { repeat: 'one' });
    const auto = queue.peekNext(true);
    expect(auto?.same).toBe(true);
    expect(auto?.track.id).toBe('t1');
    expect(queue.advance(true)?.track.id).toBe('t1');
    expect(queue.currentIndex).toBe(0);
    const manual = queue.advance(false);
    expect(manual?.track.id).toBe('t2');
    expect(manual?.same).toBe(false);
  });

  it('wraps a single track onto itself with repeat all', () => {
    const queue = new PlayQueue(makeTracks(1), { repeat: 'all' });
    const entry = queue.advance(true);
    expect(entry?.track.id).toBe('t1');
    expect(entry?.same).toBe(true);
    expect(entry?.wrapped).toBe(true);
  });

  it('shuffles deterministically with an injected random source and keeps the current track first', () => {
    const a = new PlayQueue(tracks, { shuffle: true, rng: seededRng(7) });
    const b = new PlayQueue(tracks, { shuffle: true, rng: seededRng(7) });
    expect(ids(a.sequence)).toEqual(ids(b.sequence));
    expect(a.sequence[0].id).toBe('t1');
    expect([...ids(a.sequence)].sort()).toEqual(['t1', 't2', 't3', 't4']);
    expect(a.peekNext(true)?.track.id).toBe(a.sequence[1].id);
  });

  it('keeps the current track when shuffle is switched and restores natural order when switched off', () => {
    const queue = new PlayQueue(tracks, { rng: seededRng(3) });
    queue.advance(false);
    queue.advance(false);
    expect(queue.current?.id).toBe('t3');
    queue.setShuffle(true);
    expect(queue.current?.id).toBe('t3');
    expect(queue.sequence[0].id).toBe('t3');
    expect([...ids(queue.sequence)].sort()).toEqual(['t1', 't2', 't3', 't4']);
    queue.setShuffle(false);
    expect(queue.current?.id).toBe('t3');
    expect(ids(queue.sequence)).toEqual(['t1', 't2', 't3', 't4']);
    expect(queue.advance(false)?.track.id).toBe('t4');
  });

  it('handles an empty queue and track replacement', () => {
    const queue = new PlayQueue([]);
    expect(queue.current).toBeNull();
    expect(queue.currentIndex).toBe(-1);
    expect(queue.advance(false)).toBeNull();
    expect(queue.prev()).toBeNull();
    queue.setTracks(tracks, 99);
    expect(queue.current?.id).toBe('t4');
    queue.setTracks([]);
    expect(queue.current).toBeNull();
  });
});

describe('AbLoop', () => {
  it('needs A first, rejects short sections and accepts sections of at least the minimum length', () => {
    const loop = new AbLoop();
    expect(loop.state).toEqual({ a: null, b: null, active: false });
    expect(loop.setB(10)).toMatchObject({ ok: false, reason: 'no-a' });
    expect(loop.setA(10)).toMatchObject({ ok: true, state: { a: 10, b: null, active: false } });
    expect(loop.setB(10 + AB_MIN_LENGTH_SECONDS - 0.01)).toMatchObject({ ok: false, reason: 'too-short' });
    expect(loop.setB(Number.NaN)).toMatchObject({ ok: false, reason: 'too-short' });
    expect(loop.setB(10 + AB_MIN_LENGTH_SECONDS)).toMatchObject({ ok: true });
    expect(loop.state).toEqual({ a: 10, b: 11, active: true });
  });

  it('returns A once time reaches B', () => {
    const loop = new AbLoop();
    loop.setA(5);
    loop.setB(8);
    expect(loop.check(5)).toBeNull();
    expect(loop.check(7.99)).toBeNull();
    expect(loop.check(8)).toBe(5);
    expect(loop.check(20)).toBe(5);
  });

  it('drops B when a new A is too close, clamps negative A, and clears', () => {
    const loop = new AbLoop();
    loop.setA(5);
    loop.setB(8);
    expect(loop.setA(7.5)).toMatchObject({ ok: true, state: { a: 7.5, b: null, active: false } });
    loop.setB(9);
    expect(loop.setA(6)).toMatchObject({ ok: true, state: { a: 6, b: 9, active: true } });
    expect(loop.setA(8.5)).toMatchObject({ ok: true, state: { a: 8.5, b: null, active: false } });
    expect(loop.setA(-3)).toMatchObject({ ok: true, state: { a: 0, b: null } });
    expect(loop.clear()).toEqual({ a: null, b: null, active: false });
    expect(loop.check(100)).toBeNull();
  });
});

describe('fade curves', () => {
  it('uses equal-power curves for in and out', () => {
    expect(fadeShape('linear', 0.25)).toBe(0.25);
    expect(fadeShape('in', 0)).toBe(0);
    expect(fadeShape('in', 1)).toBeCloseTo(1, 10);
    expect(fadeShape('in', 0.5)).toBeCloseTo(Math.SQRT1_2, 10);
    expect(fadeShape('out', 0)).toBe(1);
    expect(fadeShape('out', 1)).toBeCloseTo(0, 10);
    expect(fadeValue(0, 1, 0.5, 'in')).toBeCloseTo(Math.SQRT1_2, 10);
    expect(fadeValue(1, 0, 0.5, 'out')).toBeCloseTo(Math.SQRT1_2, 10);
    for (let i = 0; i <= 10; i += 1) {
      const t = i / 10;
      const incoming = fadeValue(0, 1, t, 'in');
      const outgoing = fadeValue(1, 0, t, 'out');
      expect(incoming * incoming + outgoing * outgoing).toBeCloseTo(1, 10);
    }
  });

  it('builds rising and falling value curves', () => {
    const up = fadeCurve(0, 1, 'in', 5);
    expect(up.length).toBe(5);
    expect(up[0]).toBe(0);
    expect(up[4]).toBeCloseTo(1, 6);
    for (let i = 1; i < up.length; i += 1) expect(up[i]).toBeGreaterThan(up[i - 1]);
    const down = fadeCurve(1, 0, 'out', 5);
    expect(down[0]).toBe(1);
    expect(down[4]).toBeCloseTo(0, 6);
    for (let i = 1; i < down.length; i += 1) expect(down[i]).toBeLessThan(down[i - 1]);
    expect(fadeCurve(1, 0, 'linear', 1).length).toBe(2);
  });

  it('limits the crossfade to the remaining time and the setting', () => {
    expect(crossfadeDuration(2.9, 3)).toBe(2.9);
    expect(crossfadeDuration(10, 3)).toBe(3);
    expect(crossfadeDuration(0.2, 3)).toBe(0.2);
    expect(crossfadeDuration(0, 3)).toBe(0);
    expect(crossfadeDuration(-2, 3)).toBe(0);
    expect(crossfadeDuration(5, 0)).toBe(0);
    expect(crossfadeDuration(Number.NaN, 3)).toBe(0);
  });
});
