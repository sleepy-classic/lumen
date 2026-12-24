import test from 'node:test';
import assert from 'node:assert/strict';

import {
  createMemoryBus,
  generateRoomCode,
  normalizeRoomCode,
} from '../../src/features/social/index.js';
import { createLiveSession, DRIFT_TOLERANCE_MS } from '../../src/features/social/core/live.js';
import { buildStorySvg, renderStoryPng, shareStory, storyLink, wrapText } from '../../src/features/social/core/stories.js';

function makeClock(start = 1_000_000) {
  let value = start;
  return { now: () => value, advance: (ms) => { value += ms; } };
}

function makeFakePlayer(clock) {
  let track = null;
  let base = 0;
  let playing = false;
  let startedAt = 0;
  const position = () => (playing ? base + (clock.now() - startedAt) : base);
  return {
    getState: () => ({ track, positionMs: position(), playing }),
    play(nextTrack, positionMs) {
      track = nextTrack;
      base = Math.max(0, positionMs);
      startedAt = clock.now();
      playing = true;
    },
    pause() {
      base = position();
      playing = false;
    },
    seek(positionMs) {
      base = Math.max(0, positionMs);
      startedAt = clock.now();
    },
    forcePosition(positionMs) {
      base = positionMs;
      startedAt = clock.now();
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const trackA = { id: 'tA', title: 'Song A', artist: 'AA', licence: 'CC BY' };
const trackB = { id: 'tB', title: 'Song B', artist: 'BB', licence: 'CC0' };

test('room codes are readable and normalise on input', () => {
  const code = generateRoomCode();
  assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal(normalizeRoomCode(' k7m2-qx4p '), 'K7M2QX4P');
  assert.equal(normalizeRoomCode(null), '');
});

test('live room: guest follows host play, pause, seek and track change', async () => {
  const bus = createMemoryBus();
  const clock = makeClock();
  const hostPlayer = makeFakePlayer(clock);
  const guestPlayer = makeFakePlayer(clock);
  const hostStates = [];
  const guestStates = [];

  const host = createLiveSession({
    roomId: 'ROOM1',
    role: 'host',
    transport: bus.transport('room:ROOM1'),
    player: hostPlayer,
    identity: { id: 'host', displayName: 'Host' },
    now: clock.now,
    heartbeatMs: 10_000_000,
    onState: (s) => hostStates.push(s),
  });
  const guest = createLiveSession({
    roomId: 'ROOM1',
    role: 'guest',
    transport: bus.transport('room:ROOM1'),
    player: guestPlayer,
    identity: { id: 'guest', displayName: 'Guest' },
    now: clock.now,
    guestTickMs: 10_000_000,
    onState: (s) => guestStates.push(s),
  });
  host.join();
  guest.join();
  await flush();
  assert.equal(host.getSnapshot().guests.length, 1);
  assert.equal(host.getSnapshot().guests[0].name, 'Guest');
  assert.equal(guestPlayer.getState().track, null);

  // Host starts a track at 0. Guest is playing the same track at ~0.
  host.hostPlay(trackA, 0);
  await flush();
  assert.equal(guestPlayer.getState().track.id, 'tA');
  assert.equal(guestPlayer.getState().playing, true);
  assert.ok(Math.abs(guestPlayer.getState().positionMs) < 10);

  // Five seconds later the host pauses. Guest pauses at the host position.
  clock.advance(5000);
  host.hostPause();
  await flush();
  assert.equal(guestPlayer.getState().playing, false);
  assert.ok(Math.abs(guestPlayer.getState().positionMs - 5000) < 10);

  // Guest drifts 30 seconds. The next host update pulls it back.
  guestPlayer.forcePosition(35_000);
  host.notify();
  await flush();
  assert.ok(Math.abs(guestPlayer.getState().positionMs - 5000) < 10);
  assert.equal(guest.getSnapshot().corrections >= 1, true);

  // Host resumes and later switches track.
  clock.advance(1000);
  host.hostResume();
  await flush();
  assert.equal(guestPlayer.getState().playing, true);
  // The paused second does not count: playback resumes at 5000.
  assert.ok(Math.abs(guestPlayer.getState().positionMs - 5000) < 10);

  host.hostSeek(1000);
  await flush();
  assert.ok(Math.abs(guestPlayer.getState().positionMs - 1000) < 10);

  host.hostPlay(trackB, 0);
  await flush();
  assert.equal(guestPlayer.getState().track.id, 'tB');
  assert.equal(guestPlayer.getState().playing, true);

  // A late guest joins and gets the current state.
  const latePlayer = makeFakePlayer(clock);
  const late = createLiveSession({
    roomId: 'ROOM1',
    role: 'guest',
    transport: bus.transport('room:ROOM1'),
    player: latePlayer,
    identity: { id: 'late', displayName: 'Late' },
    now: clock.now,
    guestTickMs: 10_000_000,
  });
  clock.advance(2000);
  late.join();
  await flush();
  assert.equal(latePlayer.getState().track.id, 'tB');
  assert.ok(Math.abs(latePlayer.getState().positionMs - 2000) < 10);
  assert.equal(host.getSnapshot().guests.length, 2);

  // Guest leaves: host sees one guest.
  late.leave();
  await flush();
  assert.equal(host.getSnapshot().guests.length, 1);

  // Host ends the room: guest is paused and told the room ended.
  host.leave();
  await flush();
  assert.equal(guest.getSnapshot().ended, true);
  assert.equal(guestPlayer.getState().playing, false);
  guest.leave();
  host.destroy();
  guest.destroy();
  late.destroy();
});

test('live room: guest tick corrects drift between host messages', async () => {
  const bus = createMemoryBus();
  const clock = makeClock();
  const hostPlayer = makeFakePlayer(clock);
  const guestPlayer = makeFakePlayer(clock);
  const host = createLiveSession({
    roomId: 'ROOM2',
    role: 'host',
    transport: bus.transport('room:ROOM2'),
    player: hostPlayer,
    identity: { id: 'host', displayName: 'Host' },
    now: clock.now,
    heartbeatMs: 10_000_000,
  });
  const guest = createLiveSession({
    roomId: 'ROOM2',
    role: 'guest',
    transport: bus.transport('room:ROOM2'),
    player: guestPlayer,
    identity: { id: 'guest', displayName: 'Guest' },
    now: clock.now,
    guestTickMs: 15,
  });
  host.join();
  guest.join();
  await flush();
  host.hostPlay(trackA, 0);
  await flush();
  assert.equal(guestPlayer.getState().playing, true);

  // Guest player jumps way ahead (simulated buffer jump).
  guestPlayer.forcePosition(120_000);
  await new Promise((resolve) => setTimeout(resolve, 70));
  const position = guestPlayer.getState().positionMs;
  assert.ok(position < 5000, `expected the guest to be pulled back, got ${position}`);
  assert.ok(guest.getSnapshot().corrections >= 1);
  assert.equal(DRIFT_TOLERANCE_MS, 1200);

  host.leave();
  guest.leave();
  host.destroy();
  guest.destroy();
});

test('stories: card shows title, artist and licence, escapes markup, has no external assets', () => {
  const svg = buildStorySvg({
    track: { title: 'A <Very> Long Song Title That Wraps Over Lines', artist: 'Artist & Co', licence: 'CC BY-SA 4.0' },
    displayName: 'Alice',
  });
  assert.match(svg, /width="1080" height="1920"/);
  assert.match(svg, /Licence: CC BY-SA 4\.0/);
  assert.match(svg, /Artist &amp; Co/);
  assert.ok(svg.includes('A &lt;Very&gt;'));
  assert.ok(svg.includes('Shared by Alice'));
  assert.equal(/<image|<foreignObject|@import|fonts\.googleapis/.test(svg), false);
  assert.match(storyLink('track 1'), /#\/story\/track\/track%201$/);
});

test('stories: wrapText limits lines and adds an ellipsis', () => {
  assert.deepEqual(wrapText('one two three four', 7, 2), ['one two', 'three…']);
  assert.deepEqual(wrapText('short', 10, 2), ['short']);
  assert.deepEqual(wrapText('', 10, 2), []);
});

test('stories: share chain tries files, then text share, then clipboard', async () => {
  const svg = buildStorySvg({ track: { title: 'T', artist: 'A', licence: 'CC0' } });
  const originalImage = globalThis.Image;
  const originalUrl = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  class FakeImage {
    set src(_value) {
      setTimeout(() => this.onload && this.onload(), 0);
    }
  }
  globalThis.Image = FakeImage;
  URL.createObjectURL = () => 'blob:fake';
  URL.revokeObjectURL = () => {};
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage() {} }),
    toBlob: (cb) => cb(new Blob(['png'], { type: 'image/png' })),
  };

  try {
    const png = await renderStoryPng(svg, { canvasFactory: () => fakeCanvas });
    assert.ok(png instanceof Blob);

    const shared = [];
    const filesNav = {
      canShare: (data) => Boolean(data.files),
      share: async (data) => {
        shared.push(data);
      },
      clipboard: { writeText: async () => {} },
    };
    const fileResult = await shareStory({ svg, title: 'T', text: 'Listen', url: 'https://lumen.test/#/story/track/t', nav: filesNav, canvasFactory: () => fakeCanvas });
    assert.equal(fileResult.method, 'files');
    assert.equal(shared[0].files[0].type, 'image/png');

    const textShared = [];
    const textNav = {
      share: async (data) => {
        textShared.push(data);
      },
    };
    const textResult = await shareStory({ svg, title: 'T', text: 'Listen', url: 'https://lumen.test/x', nav: textNav, canvasFactory: () => fakeCanvas });
    assert.equal(textResult.method, 'share');
    assert.equal(textShared[0].url, 'https://lumen.test/x');

    const cancelResult = await shareStory({
      svg,
      title: 'T',
      text: 'Listen',
      url: 'https://lumen.test/x',
      nav: { share: async () => { const e = new Error('cancel'); e.name = 'AbortError'; throw e; } },
      canvasFactory: () => fakeCanvas,
    });
    assert.equal(cancelResult.method, 'cancelled');

    const copied = [];
    const clipResult = await shareStory({
      title: 'T',
      text: 'Listen',
      url: 'https://lumen.test/x',
      nav: { clipboard: { writeText: async (text) => copied.push(text) } },
    });
    assert.equal(clipResult.method, 'copy');
    assert.equal(copied[0], 'Listen https://lumen.test/x');

    const noneResult = await shareStory({ title: 'T', text: 'Listen', url: 'https://lumen.test/x', nav: {} });
    assert.equal(noneResult.method, 'none');
  } finally {
    globalThis.Image = originalImage;
    URL.createObjectURL = originalUrl;
    URL.revokeObjectURL = originalRevoke;
  }
});
