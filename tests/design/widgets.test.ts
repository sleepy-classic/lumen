import test from 'node:test';
import assert from 'node:assert/strict';
import { WIDGET_IDS, WIDGET_TITLES } from '../../src/features/design/widgets.ts';
import { DEMO_DATA, peakBucket } from '../../src/features/design/data.ts';
import { en, de } from '../../src/features/design/i18n.ts';
import { HOME_SECTIONS } from '../../src/features/design/home-order.ts';
import {
  HAPTIC_PATTERNS,
  haptic,
  hapticNamed,
  supportsHaptics,
} from '../../src/features/design/haptics.ts';
import {
  SLEEP_TIMER_OPTIONS,
  formatCountdown,
  idleSleepTimer,
  isSleepMinutes,
  isSleepTimerDone,
  sleepTimerRemaining,
  startSleepTimer,
  stopSleepTimer,
} from '../../src/features/design/sleep-timer.ts';
import { lerpPalette } from '../../src/features/design/live-background.ts';

test('there are twelve distinct widgets, each with an English and German title', () => {
  assert.equal(WIDGET_IDS.length, 12);
  assert.equal(new Set(WIDGET_IDS).size, 12);
  const expected = [
    'now-playing', 'recently-played', 'favourite-playlist', 'daily-mix', 'song-of-the-day',
    'listening-time', 'top-artist', 'new-releases', 'mood-buttons', 'sleep-timer',
    'shuffle-all', 'lock-screen',
  ];
  assert.deepEqual([...WIDGET_IDS].sort(), expected.sort());
  for (const id of WIDGET_IDS) {
    const key = WIDGET_TITLES[id];
    assert.ok(key in en, `missing en title for ${id}`);
    assert.ok(key in de, `missing de title for ${id}`);
    assert.ok(en[key].length > 0 && de[key].length > 0);
  }
});

test('demo catalogue is internally consistent', () => {
  const data = DEMO_DATA;
  // Tracks and covers
  for (const track of Object.values(data.tracks)) {
    assert.ok(track.title && track.artist && track.album && track.duration > 0);
    assert.equal(track.cover.colors.length, 3);
    for (const c of track.cover.colors) assert.match(c, /^#[0-9a-f]{6}$/);
  }
  assert.ok(data.tracks[data.songOfDayId].lyric && data.tracks[data.songOfDayId].lyric!.length >= 2);
  // References resolve
  assert.ok(data.tracks[data.nowPlaying.trackId]);
  for (const id of data.recentlyPlayedIds) assert.ok(data.tracks[id], id);
  for (const trending of data.trending) assert.ok(data.tracks[trending.trackId]);
  for (const id of data.newReleaseAlbumIds) assert.ok(data.albums.some((a) => a.id === id), id);
  for (const album of data.albums) assert.ok(data.tracks[album.trackId]);
  assert.ok(data.playlists.some((p) => p.id === data.favouritePlaylistId));
  assert.equal(data.playlists.filter((p) => p.pinned).length, 4);
  assert.equal(data.mixes.length, 4);
  // Every section has data to show
  assert.deepEqual([...HOME_SECTIONS], ['continue', 'made', 'trending', 'recent', 'pinned']);
  assert.ok(data.continueItems.length > 0);
  assert.ok(data.mixes.length > 0);
  assert.ok(data.trending.length > 0);
  assert.ok(data.albums.length > 0);
  assert.ok(data.playlists.filter((p) => p.pinned).length > 0);
  // Numbers add up
  assert.equal(data.listening.buckets.length, 12);
  assert.equal(data.listening.buckets.reduce((a, b) => a + b, 0), data.listening.totalMinutes);
  assert.equal(data.listening.totalMinutes, 42);
  assert.equal(data.recap.days.length, 7);
  assert.equal(data.recap.days.reduce((a, b) => a + b, 0), data.recap.totalMinutes);
  assert.equal(data.profile.libraryCount, 248);
  assert.equal(data.moods.length, 4);
});

test('peakBucket finds the busiest two-hour window', () => {
  assert.deepEqual(peakBucket(DEMO_DATA.listening.buckets), { index: 9, minutes: 9, hour: 18 });
  assert.deepEqual(peakBucket([0, 0, 0]), { index: 0, minutes: 0, hour: 0 });
  assert.deepEqual(peakBucket([2, 5, 5, 1]), { index: 1, minutes: 5, hour: 2 });
});

test('sleep timer counts down, finishes and stops cleanly', () => {
  assert.deepEqual([...SLEEP_TIMER_OPTIONS], [15, 30, 45, 60]);
  assert.equal(isSleepMinutes(30), true);
  assert.equal(isSleepMinutes(31), false);

  const idle = idleSleepTimer();
  assert.equal(idle.endsAt, null);
  assert.equal(idle.minutes, 30);
  assert.equal(sleepTimerRemaining(idle, 0), 30 * 60_000);
  assert.equal(isSleepTimerDone(idle, 999_999_999), false);

  const start = 1_000_000;
  const running = startSleepTimer(30, start);
  assert.equal(running.endsAt, start + 30 * 60_000);
  assert.equal(sleepTimerRemaining(running, start), 30 * 60_000);
  assert.equal(sleepTimerRemaining(running, start + 61_000), 29 * 60_000 - 1000);
  assert.equal(sleepTimerRemaining(running, start + 99 * 60_000), 0);
  assert.equal(isSleepTimerDone(running, start + 29 * 60_000), false);
  assert.equal(isSleepTimerDone(running, start + 30 * 60_000), true);

  // Unknown lengths fall back to 30 minutes.
  assert.equal(startSleepTimer(99, start).minutes, 30);

  const stopped = stopSleepTimer(running);
  assert.equal(stopped.endsAt, null);
  assert.equal(stopped.minutes, 30);
  assert.equal(isSleepTimerDone(stopped, start + 60 * 60_000), false);

  assert.equal(formatCountdown(30 * 60_000), '30:00');
  assert.equal(formatCountdown(29 * 60_000 - 1000), '28:59');
  assert.equal(formatCountdown(1), '0:01');
  assert.equal(formatCountdown(0), '0:00');
  assert.equal(formatCountdown(-5000), '0:00');
});

test('haptics use navigator.vibrate only when enabled and supported', () => {
  const calls: Array<number | number[]> = [];
  const nav = {
    vibrate(pattern: number | number[]) {
      calls.push(pattern);
      return true;
    },
  };
  assert.equal(supportsHaptics(nav), true);
  assert.equal(supportsHaptics({}), false);
  assert.equal(supportsHaptics(null), false);

  assert.equal(haptic(HAPTIC_PATTERNS.tap, true, nav), true);
  assert.equal(hapticNamed('snap', true, nav), true);
  assert.equal(hapticNamed('press', false, nav), false);
  assert.equal(hapticNamed('press', true, {}), false);
  assert.deepEqual(calls, [8, [8, 22, 12]]);

  // A blocked or throwing vibrate call is swallowed.
  const throwing = { vibrate() { throw new Error('blocked'); } };
  assert.equal(hapticNamed('tap', true, throwing), false);
  const refusing = { vibrate() { return false; } };
  assert.equal(hapticNamed('tap', true, refusing), false);
});

test('live palette lerp blends bg and four lights', () => {
  const a = { bg: '#000000', aura: ['#000000', '#000000', '#000000', '#000000'] as [string, string, string, string], mode: 'dark' as const };
  const b = { bg: '#ffffff', aura: ['#ffffff', '#ffffff', '#ff0000', '#ffffff'] as [string, string, string, string], mode: 'light' as const };
  const mid = lerpPalette(a, b, 0.5);
  assert.equal(mid.bg, '#808080');
  assert.equal(mid.aura[2], '#800000');
  assert.equal(mid.mode, 'light');
  assert.deepEqual(lerpPalette(a, b, 0), a);
  assert.deepEqual(lerpPalette(a, b, 1), b);
  assert.deepEqual(lerpPalette(a, b, 5), b);
});
