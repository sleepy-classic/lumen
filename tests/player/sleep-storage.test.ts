import { describe, expect, it } from './_test-api';
import { SleepTimer, SLEEP_MINUTE_OPTIONS, type SleepTimerOptions } from '../../src/features/player/sleep-timer';
import { StorageReporter, formatBytes, type StorageCategory, type StorageEstimateLike } from '../../src/features/player/storage';
import type { SleepTimerState } from '../../src/features/player/types';
import { ManualScheduler } from './helpers';

function setupTimer(overrides: Partial<SleepTimerOptions> = {}) {
  const scheduler = new ManualScheduler();
  const changes: SleepTimerState[] = [];
  const fades: number[] = [];
  let expires = 0;
  const timer = new SleepTimer({
    scheduler,
    fadeSeconds: 5,
    onFadeStart: (seconds) => fades.push(seconds),
    onExpire: () => {
      expires += 1;
    },
    onChange: (state) => changes.push(state),
    ...overrides,
  });
  return { scheduler, timer, changes, fades, expires: () => expires };
}

describe('SleepTimer', () => {
  it('counts down minutes on the scheduler clock and expires', () => {
    const { scheduler, timer, changes, expires, fades } = setupTimer({ fadeSeconds: 0 });
    timer.startMinutes(1);
    expect(timer.state).toMatchObject({ mode: 'duration', endsAt: 60000, remainingMs: 60000, fading: false });
    scheduler.advance(1000);
    expect(timer.state.remainingMs).toBe(59000);
    scheduler.advance(58000);
    expect(timer.state.remainingMs).toBe(1000);
    expect(expires()).toBe(0);
    scheduler.advance(1000);
    expect(expires()).toBe(1);
    expect(fades).toEqual([]);
    expect(timer.state).toMatchObject({ mode: 'off', endsAt: null, remainingMs: 0, fading: false });
    // No timer keeps running after expiry.
    scheduler.advance(5000);
    expect(expires()).toBe(1);
    expect(scheduler.pending()).toBe(0);
    // Initial change plus one per countdown second (59..0) plus the final off state.
    expect(changes.length).toBeLessThanOrEqual(63);
    expect(changes[changes.length - 1].mode).toBe('off');
  });

  it('starts the fade-out when the remaining time reaches the fade length and fires once', () => {
    const { scheduler, timer, fades, expires } = setupTimer({ fadeSeconds: 5 });
    timer.startMinutes(0.5); // 30 s
    scheduler.advance(24999); // ticks every 250 ms -> last tick at 24750, 5250 ms left
    expect(fades).toEqual([]);
    expect(timer.state.fading).toBe(false);
    scheduler.advance(250); // tick at 25000, 5000 ms left
    expect(fades).toEqual([5]);
    expect(timer.state.fading).toBe(true);
    scheduler.advance(1000);
    expect(fades).toEqual([5]);
    expect(expires()).toBe(0);
    scheduler.advance(4000);
    expect(expires()).toBe(1);
    expect(timer.state.fading).toBe(false);
    expect(timer.state.mode).toBe('off');
  });

  it('starts the fade at once when the fade is longer than the countdown', () => {
    const { scheduler, timer, fades, expires } = setupTimer({ fadeSeconds: 10 });
    timer.startMinutes(0.05); // 3 s
    scheduler.advance(250);
    expect(fades).toEqual([10]);
    expect(timer.state.fading).toBe(true);
    scheduler.advance(2750);
    expect(expires()).toBe(1);
  });

  it('cancels a running countdown and a new choice replaces the old one', () => {
    const { scheduler, timer, expires, fades } = setupTimer();
    timer.startMinutes(10);
    scheduler.advance(2000);
    timer.cancel();
    expect(timer.state.mode).toBe('off');
    expect(scheduler.pending()).toBe(0);
    scheduler.advance(700000);
    expect(expires()).toBe(0);
    expect(fades).toEqual([]);

    timer.startMinutes(10);
    scheduler.advance(1000);
    timer.startMinutes(0.1); // 6 s from now
    expect(timer.state.remainingMs).toBe(6000);
    scheduler.advance(6000);
    expect(expires()).toBe(1);
  });

  it('treats zero, negative and invalid minutes as off', () => {
    const { timer, scheduler } = setupTimer();
    timer.startMinutes(5);
    timer.startMinutes(0);
    expect(timer.state.mode).toBe('off');
    timer.startMinutes(5);
    timer.startMinutes(Number.NaN);
    expect(timer.state.mode).toBe('off');
    timer.startMinutes(-4);
    expect(timer.state.mode).toBe('off');
    expect(scheduler.pending()).toBe(0);
  });

  it('supports end-of-track mode through notifyTrackEnded', () => {
    const { timer, expires, scheduler } = setupTimer();
    timer.startMinutes(5);
    timer.notifyTrackEnded();
    expect(expires()).toBe(0);

    timer.startEndOfTrack();
    expect(timer.state).toMatchObject({ mode: 'end-of-track', endsAt: null, remainingMs: 0, fading: false });
    timer.notifyTrackEnded();
    expect(expires()).toBe(1);
    expect(timer.state.mode).toBe('off');
    timer.notifyTrackEnded();
    expect(expires()).toBe(1);
    expect(scheduler.pending()).toBe(0);
  });

  it('uses updated fade seconds for the next countdown and clamps them', () => {
    const { scheduler, timer, fades } = setupTimer({ fadeSeconds: 5 });
    timer.setFadeSeconds(2);
    timer.startMinutes(0.1); // 6 s
    scheduler.advance(4000); // tick at 4000, 2000 ms left
    expect(fades).toEqual([2]);
    timer.cancel();
    timer.setFadeSeconds(999);
    timer.startMinutes(0.1);
    scheduler.advance(250);
    expect(fades).toEqual([2, 30]);
  });

  it('offers sensible minute choices', () => {
    expect([...SLEEP_MINUTE_OPTIONS]).toEqual([5, 10, 15, 30, 45, 60]);
  });
});

describe('formatBytes', () => {
  it('formats decimal units in English and German', () => {
    expect(formatBytes(0, 'en')).toBe('0 B');
    expect(formatBytes(512, 'en')).toBe('512 B');
    expect(formatBytes(999, 'en')).toBe('999 B');
    expect(formatBytes(1500, 'en')).toBe('1.5 kB');
    expect(formatBytes(1500, 'de')).toBe('1,5 kB');
    expect(formatBytes(123456, 'en')).toBe('123 kB');
    expect(formatBytes(2_500_000, 'en')).toBe('2.5 MB');
    expect(formatBytes(1_500_000_000, 'de')).toBe('1,5 GB');
    expect(formatBytes(Number.NaN, 'en')).toBe('0 B');
    expect(formatBytes(-10, 'en')).toBe('0 B');
  });
});

describe('StorageReporter', () => {
  function makeCategories(clearLog: string[] = []): StorageCategory[] {
    return [
      { id: 'peaks', labelKey: 'storagePeaks', bytes: async () => 1200, clear: async () => void clearLog.push('peaks') },
      { id: 'palette', labelKey: 'storagePalette', bytes: () => 300, clear: () => void clearLog.push('palette') },
      {
        id: 'settings',
        labelKey: 'storageSettings',
        bytes: () => {
          throw new Error('unreadable');
        },
        clear: async () => void clearLog.push('settings'),
      },
    ];
  }

  it('reports browser usage, quota, percent and per-category shares', async () => {
    const reporter = new StorageReporter({
      categories: makeCategories(),
      estimate: async () => ({ usage: 5_000_000, quota: 100_000_000 }),
      persisted: async () => true,
    });
    const report = await reporter.report();
    expect(report.supported).toBe(true);
    expect(report.persisted).toBe(true);
    expect(report.usage).toBe(5_000_000);
    expect(report.quota).toBe(100_000_000);
    expect(report.percentUsed).toBe(5);
    expect(report.categoryTotal).toBe(1500);
    expect(report.categories.map((c) => [c.id, c.bytes])).toEqual([
      ['peaks', 1200],
      ['palette', 300],
      ['settings', 0],
    ]);
    expect(report.categories[0].share).toBeCloseTo(0.8, 10);
    expect(report.categories[1].share).toBeCloseTo(0.2, 10);
    expect(report.categories[2].share).toBe(0);
  });

  it('falls back to category sums when the browser gives no estimate', async () => {
    const reporter = new StorageReporter({
      categories: makeCategories(),
      estimate: null,
      persisted: null,
    });
    const report = await reporter.report();
    expect(report.supported).toBe(false);
    expect(report.persisted).toBeNull();
    expect(report.usage).toBe(1500);
    expect(report.quota).toBe(0);
    expect(report.percentUsed).toBe(0);
  });

  it('survives failing estimate, persisted and empty estimate results', async () => {
    const failing = new StorageReporter({
      categories: makeCategories(),
      estimate: async () => {
        throw new Error('denied');
      },
      persisted: async () => {
        throw new Error('denied');
      },
    });
    const report = await failing.report();
    expect(report.supported).toBe(false);
    expect(report.usage).toBe(1500);
    expect(report.persisted).toBeNull();

    const empty = new StorageReporter({
      categories: [],
      estimate: async (): Promise<StorageEstimateLike> => ({}),
      persisted: async () => false,
    });
    const emptyReport = await empty.report();
    expect(emptyReport.supported).toBe(false);
    expect(emptyReport.usage).toBe(0);
    expect(emptyReport.categories).toEqual([]);
  });

  it('clears one category and reports clear failures', async () => {
    const cleared: string[] = [];
    const categories = makeCategories(cleared);
    categories.push({
      id: 'broken',
      labelKey: 'storageAudio',
      bytes: () => 0,
      clear: async () => {
        throw new Error('locked');
      },
    });
    const reporter = new StorageReporter({ categories, estimate: null, persisted: null });
    expect(await reporter.clearCategory('peaks')).toBe(true);
    expect(await reporter.clearCategory('broken')).toBe(false);
    expect(await reporter.clearCategory('missing')).toBe(false);
    expect(cleared).toEqual(['peaks']);
  });
});
