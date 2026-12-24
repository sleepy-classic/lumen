import { describe, expect, it } from './_test-api';
import { PlaybackCore, type PlaybackCoreOptions, type PlaybackSnapshot } from '../../src/features/player/playback';
import type { AudioSettings, DataPolicy } from '../../src/features/player/types';
import { normalizeSettings, resolveDataPolicy } from '../../src/features/player/audio-settings';
import { FakeDeck, ManualScheduler, makeTracks } from './helpers';

interface SetupOptions {
  tracks?: ReturnType<typeof makeTracks>;
  settings?: Partial<AudioSettings>;
  policy?: () => DataPolicy;
  gaplessLeadSeconds?: number;
  shouldAutoAdvance?: () => boolean;
}

function setup(options: SetupOptions = {}) {
  const scheduler = new ManualScheduler();
  const decks: Record<'a' | 'b', FakeDeck> = { a: new FakeDeck('a'), b: new FakeDeck('b') };
  const coreOptions: PlaybackCoreOptions = {
    tracks: options.tracks ?? makeTracks(3),
    createDeck: (slot) => decks[slot],
    scheduler,
    settings: options.settings,
    policy: options.policy,
    gaplessLeadSeconds: options.gaplessLeadSeconds,
    shouldAutoAdvance: options.shouldAutoAdvance,
  };
  const core = new PlaybackCore(coreOptions);
  const states: PlaybackSnapshot[] = [];
  const tracksChanged: Array<{ id: string; reason: string }> = [];
  const trackEnds: Array<{ advanced: boolean }> = [];
  const times: Array<[number, number]> = [];
  const errors: Error[] = [];
  let endedCount = 0;
  core.events.on('state', (s) => states.push(s));
  core.events.on('track', (t, reason) => tracksChanged.push({ id: t.id, reason }));
  core.events.on('trackend', (info) => trackEnds.push(info));
  core.events.on('time', (t, d) => times.push([t, d]));
  core.events.on('error', (e) => errors.push(e));
  core.events.on('ended', () => {
    endedCount += 1;
  });
  return { scheduler, decks, core, states, tracksChanged, trackEnds, times, errors, endedCount: () => endedCount };
}

describe('PlaybackCore loading and transport', () => {
  it('loads the first track on deck a and preloads the next track on deck b', () => {
    const { core, decks } = setup();
    expect(core.currentTrack?.id).toBe('t1');
    expect(core.snapshot.playing).toBe(false);
    expect(core.snapshot.queueIndex).toBe(0);
    expect(core.snapshot.queueLength).toBe(3);
    expect(core.snapshot.duration).toBe(200);
    expect(decks.a.track?.id).toBe('t1');
    expect(decks.a.url).toBe('https://audio.test/1.mp3');
    expect(decks.a.preload).toBe('auto');
    expect(decks.a.paused).toBe(true);
    // Deck b holds the next track, silent and paused, ready for a gapless handoff.
    expect(decks.b.track?.id).toBe('t2');
    expect(decks.b.paused).toBe(true);
    expect(decks.b.gain).toBe(0);
  });

  it('plays, pauses and toggles on the active deck', () => {
    const { core, decks, scheduler, states } = setup();
    core.play();
    expect(core.isPlaying).toBe(true);
    expect(decks.a.paused).toBe(false);
    expect(decks.a.playCalls).toBe(1);
    expect(states[states.length - 1].playing).toBe(true);
    expect(scheduler.pending()).toBe(1);

    // A second play while playing does not restart the deck.
    core.play();
    expect(decks.a.playCalls).toBe(1);

    core.pause();
    expect(core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(scheduler.pending()).toBe(0);

    core.toggle();
    expect(core.isPlaying).toBe(true);
    core.toggle();
    expect(core.isPlaying).toBe(false);
  });

  it('emits time events from the tick while playing', () => {
    const { core, decks, scheduler, times } = setup();
    core.play();
    decks.a.currentTime = 10;
    scheduler.advance(40);
    expect(times).toContainEqual([10, 200]);
    core.pause();
    const before = times.length;
    scheduler.advance(400);
    expect(times.length).toBe(before);
  });

  it('seeks with clamping and seekBy is relative', () => {
    const { core, decks } = setup();
    core.play();
    core.seek(50);
    expect(decks.a.currentTime).toBe(50);
    expect(core.snapshot.currentTime).toBe(50);
    core.seekBy(-20);
    expect(decks.a.currentTime).toBe(30);
    core.seekBy(500);
    expect(decks.a.currentTime).toBe(200);
    core.seek(-10);
    expect(decks.a.currentTime).toBe(0);
    core.seek(Number.NaN);
    expect(decks.a.currentTime).toBe(0);
  });

  it('moves to the next track manually, preloads the following one and stops advancing at the queue end', () => {
    const { core, decks, tracksChanged } = setup();
    core.play();
    expect(core.next()).toBe(true);
    expect(core.currentTrack?.id).toBe('t2');
    expect(decks.a.track?.id).toBe('t2');
    expect(decks.a.paused).toBe(false);
    expect(decks.b.track?.id).toBe('t3');
    expect(core.snapshot.queueIndex).toBe(1);

    expect(core.next()).toBe(true);
    expect(core.currentTrack?.id).toBe('t3');
    // Manual next at the end with repeat off does nothing and keeps playing the last track.
    expect(core.next()).toBe(false);
    expect(core.currentTrack?.id).toBe('t3');
    expect(core.isPlaying).toBe(true);
    expect(tracksChanged).toEqual([
      { id: 't2', reason: 'manual' },
      { id: 't3', reason: 'manual' },
    ]);
  });

  it('keeps the paused state when skipping while paused', () => {
    const { core, decks } = setup();
    core.next();
    expect(core.currentTrack?.id).toBe('t2');
    expect(core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(decks.a.track?.id).toBe('t2');
  });

  it('prev restarts the current track after 3 seconds and otherwise moves back or to zero', () => {
    const { core, decks } = setup();
    core.play();
    core.next();
    decks.a.currentTime = 2;
    core.prev();
    expect(core.currentTrack?.id).toBe('t1');
    // Restart in place after more than 3 seconds.
    decks.a.currentTime = 12;
    core.prev();
    expect(core.currentTrack?.id).toBe('t1');
    expect(decks.a.currentTime).toBe(0);
    // At the first track with less than 3 seconds played, prev restarts too.
    decks.a.currentTime = 1;
    core.prev();
    expect(core.currentTrack?.id).toBe('t1');
    expect(decks.a.currentTime).toBe(0);
  });

  it('applies repeat all to manual and automatic advance and wrap-around on prev', () => {
    const { core, decks } = setup({ settings: { repeat: 'all' } });
    core.play();
    core.next();
    core.next();
    expect(core.currentTrack?.id).toBe('t3');
    core.next();
    expect(core.currentTrack?.id).toBe('t1');
    core.prev();
    expect(core.currentTrack?.id).toBe('t3');
    expect(decks.a.paused).toBe(false);
  });

  it('adopts repeat, shuffle and crossfade changes at once', () => {
    const { core, decks } = setup();
    core.setCrossfade(2);
    core.setRepeat('one');
    expect(core.snapshot.repeat).toBe('one');
    // Repeat one does not keep the standby deck armed for a handoff.
    expect(decks.b.paused).toBe(true);
    core.setRepeat('off');
    expect(decks.b.track?.id).toBe('t2');
    expect(decks.b.paused).toBe(true);
    core.setShuffle(true);
    expect(core.snapshot.shuffle).toBe(true);
    expect(core.currentTrack?.id).toBe('t1');
    core.setShuffle(false);
    expect(core.currentTrack?.id).toBe('t1');
    core.setCrossfade(99);
    expect(core.snapshot.crossfadeSeconds).toBe(12);
    core.setGapless(false);
    expect(core.snapshot.gapless).toBe(false);
    expect(core.snapshot.fading).toBe(false);
  });
});

describe('PlaybackCore automatic advance', () => {
  it('advances on ended with gapless off and loads the next track on the active deck', () => {
    const { core, decks, scheduler, tracksChanged, trackEnds } = setup({ settings: { gapless: false } });
    expect(decks.b.track).toBeNull();
    core.play();
    decks.a.finish();
    expect(trackEnds).toEqual([{ advanced: true }]);
    expect(tracksChanged).toEqual([{ id: 't2', reason: 'auto' }]);
    expect(core.currentTrack?.id).toBe('t2');
    expect(decks.a.track?.id).toBe('t2');
    expect(decks.a.paused).toBe(false);
    expect(core.isPlaying).toBe(true);
    expect(decks.a.playCalls).toBe(2);
    scheduler.advance(40); // keep the ticker from leaking into later assertions
    core.pause();
    expect(scheduler.pending()).toBe(0);
  });

  it('finishes the queue on ended with repeat off and restarts from the top on play', () => {
    const tracks = makeTracks(1);
    const { core, decks, endedCount, states } = setup({ tracks });
    core.play();
    decks.a.finish();
    expect(endedCount()).toBe(1);
    expect(core.isPlaying).toBe(false);
    expect(core.snapshot.ended).toBe(true);
    expect(states[states.length - 1].ended).toBe(true);

    core.play();
    expect(core.snapshot.ended).toBe(false);
    expect(core.isPlaying).toBe(true);
    expect(decks.a.track?.id).toBe('t1');
    expect(decks.a.loads.length).toBe(2);
    expect(decks.a.paused).toBe(false);
  });

  it('restarts the same track on ended with repeat one', () => {
    const { core, decks, trackEnds, tracksChanged } = setup({ settings: { repeat: 'one' } });
    core.play();
    decks.a.currentTime = 120;
    decks.a.finish();
    expect(core.currentTrack?.id).toBe('t1');
    expect(decks.a.currentTime).toBe(0);
    expect(decks.a.playCalls).toBe(2);
    expect(core.isPlaying).toBe(true);
    expect(trackEnds).toEqual([{ advanced: false }]);
    expect(tracksChanged).toEqual([]);
    core.pause();
  });

  it('hands over gaplessly shortly before the end and frees the old deck for preload', () => {
    const { core, decks, scheduler, tracksChanged, trackEnds } = setup();
    core.play();
    decks.a.currentTime = 199.8; // 0.2 s left, more than the 0.12 s lead
    scheduler.advance(40);
    expect(core.currentTrack?.id).toBe('t1');
    expect(core.snapshot.fading).toBe(false);
    expect(decks.b.paused).toBe(true);

    decks.a.currentTime = 199.95; // 0.05 s left
    scheduler.advance(40);
    expect(core.currentTrack?.id).toBe('t2');
    expect(core.activeSlot).toBe('b');
    expect(decks.b.paused).toBe(false);
    expect(decks.b.playCalls).toBe(1);
    expect(decks.b.gain).toBe(1);
    expect(decks.a.gainCalls[decks.a.gainCalls.length - 1]).toEqual({ value: 0, seconds: 0.05, shape: 'out' });
    expect(trackEnds).toEqual([{ advanced: true }]);
    expect(tracksChanged).toEqual([{ id: 't2', reason: 'auto' }]);
    expect(core.snapshot.fading).toBe(true);

    // Finish the short handoff fade: the outgoing deck pauses and preloads track 3.
    scheduler.advance(55);
    expect(decks.a.paused).toBe(true);
    expect(decks.a.gain).toBe(0);
    expect(core.snapshot.fading).toBe(false);
    expect(decks.a.track?.id).toBe('t3');
    expect(decks.a.gain).toBe(0);
    expect(decks.a.paused).toBe(true);
    expect(decks.b.paused).toBe(false);
    core.pause();
  });

  it('does not hand over early when data saver blocks preloading, and advances on ended instead', () => {
    const policy = () => resolveDataPolicy(normalizeSettings({ dataSaver: true }));
    const { core, decks, scheduler, tracksChanged } = setup({ policy });
    expect(decks.b.track).toBeNull();
    expect(policy().preload).toBe('none');
    core.play();
    decks.a.currentTime = 199.95;
    scheduler.advance(40);
    expect(core.currentTrack?.id).toBe('t1');
    expect(decks.b.playCalls).toBe(0);

    decks.a.finish();
    expect(core.currentTrack?.id).toBe('t2');
    expect(decks.a.track?.id).toBe('t2');
    expect(decks.a.preload).toBe('none');
    expect(decks.a.paused).toBe(false);
    expect(tracksChanged).toEqual([{ id: 't2', reason: 'auto' }]);
    core.pause();
  });

  it('crossfades into the next track over the remaining time and pauses the outgoing deck after the fade', () => {
    const { core, decks, scheduler, tracksChanged } = setup({ settings: { crossfadeSeconds: 3 } });
    core.play();

    decks.a.currentTime = 196.5; // 3.5 s left
    scheduler.advance(40);
    expect(core.snapshot.fading).toBe(false);
    expect(core.currentTrack?.id).toBe('t1');

    decks.a.currentTime = 197.1; // 2.9 s left
    scheduler.advance(40);
    expect(core.currentTrack?.id).toBe('t2');
    expect(core.activeSlot).toBe('b');
    expect(core.snapshot.fading).toBe(true);
    expect(decks.b.playCalls).toBe(1);
    expect(decks.b.gainCalls).toContainEqual({ value: 1, seconds: 2.9, shape: 'in' });
    expect(decks.a.gainCalls).toContainEqual({ value: 0, seconds: 2.9, shape: 'out' });
    expect(tracksChanged).toEqual([{ id: 't2', reason: 'auto' }]);
    // Time events now come from the incoming track.
    decks.b.currentTime = 0.5;
    scheduler.advance(40);
    expect(core.snapshot.currentTime).toBe(0.5);

    // The outgoing track reaching its own end during the fade is ignored.
    decks.a.finish();
    expect(core.currentTrack?.id).toBe('t2');
    expect(core.snapshot.queueIndex).toBe(1);

    scheduler.advance(2905);
    expect(core.snapshot.fading).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(decks.b.paused).toBe(false);
    expect(decks.a.track?.id).toBe('t3'); // preloaded on the freed deck
    expect(decks.a.gain).toBe(0);
    core.pause();
  });

  it('does not start a crossfade in the first half second of a short track', () => {
    const base = makeTracks(2);
    const tracks = base.map((t) => ({ ...t, duration: 3 }));
    const { core, decks, scheduler } = setup({ tracks, settings: { crossfadeSeconds: 5 } });
    core.play();
    decks.a.currentTime = 0.2;
    scheduler.advance(40);
    expect(core.snapshot.fading).toBe(false);
    decks.a.currentTime = 0.6; // 2.4 s left
    scheduler.advance(40);
    expect(core.snapshot.fading).toBe(true);
    expect(core.currentTrack?.id).toBe('t2');
    expect(decks.a.gainCalls).toContainEqual({ value: 0, seconds: 2.4, shape: 'out' });
    core.pause();
  });

  it('completes a crossfade at once when the user pauses during it', () => {
    const { core, decks, scheduler } = setup({ settings: { crossfadeSeconds: 3 } });
    core.play();
    decks.a.currentTime = 197.5;
    scheduler.advance(40);
    expect(core.snapshot.fading).toBe(true);
    core.pause();
    expect(core.snapshot.fading).toBe(false);
    expect(core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(decks.b.paused).toBe(true);
    expect(decks.b.gain).toBe(1);
    expect(scheduler.pending()).toBe(0);
  });
});

describe('PlaybackCore speed, A-B loop and sleep fade', () => {
  it('applies playback speed to both decks and to tracks loaded later', () => {
    const { core, decks } = setup();
    core.setSpeed(1.5);
    expect(decks.a.rate).toBe(1.5);
    expect(decks.b.rate).toBe(1.5);
    expect(core.snapshot.speed).toBe(1.5);
    core.next();
    expect(decks.a.rateCalls).toContain(1.5);
    expect(decks.b.rateCalls).toContain(1.5);
    core.setSpeed(99);
    expect(core.snapshot.speed).toBe(2.5);
    core.setSpeed(0.01);
    expect(core.snapshot.speed).toBe(0.5);
    core.setSpeed(1.25);
    expect(core.snapshot.speed).toBe(1.25);
  });

  it('loops an A-B section on the shared audio element and clears it on track change', () => {
    const { core, decks, scheduler } = setup();
    core.play();
    decks.a.currentTime = 10;
    expect(core.setLoopA()).toMatchObject({ ok: true, state: { a: 10, b: null, active: false } });
    decks.a.currentTime = 10.5;
    expect(core.setLoopB()).toMatchObject({ ok: false, reason: 'too-short' });
    decks.a.currentTime = 12;
    expect(core.setLoopB()).toMatchObject({ ok: true, state: { a: 10, b: 12, active: true } });
    expect(core.snapshot.loop).toEqual({ a: 10, b: 12, active: true });

    // Before B nothing happens.
    decks.a.currentTime = 11.5;
    scheduler.advance(40);
    expect(decks.a.currentTime).toBe(11.5);

    // At B the deck jumps back to A.
    decks.a.currentTime = 12.1;
    scheduler.advance(40);
    expect(decks.a.currentTime).toBe(10);
    expect(decks.a.seekCalls[decks.a.seekCalls.length - 1]).toBe(10);
    expect(core.currentTrack?.id).toBe('t1');

    // Setting A too close to the existing B drops B.
    decks.a.currentTime = 11.5;
    expect(core.setLoopA()).toMatchObject({ ok: true, state: { a: 11.5, b: null, active: false } });
    decks.a.currentTime = 12;
    core.setLoopB();

    // A manual next clears the loop.
    core.next();
    expect(core.snapshot.loop).toEqual({ a: null, b: null, active: false });
    expect(core.loopState.active).toBe(false);
    core.pause();
  });

  it('clearLoop resets the region and emits a loop event', () => {
    const { core, decks } = setup();
    const loops: unknown[] = [];
    core.events.on('loop', (state) => loops.push(state));
    decks.a.currentTime = 5;
    core.setLoopA();
    decks.a.currentTime = 9;
    core.setLoopB();
    core.clearLoop();
    expect(core.snapshot.loop).toEqual({ a: null, b: null, active: false });
    expect(loops[loops.length - 1]).toEqual({ a: null, b: null, active: false });
  });

  it('fades out and pauses for the sleep timer, and play cancels the fade', () => {
    const { core, decks, scheduler } = setup();
    core.play();
    scheduler.advance(40);
    core.fadeOutAndPause(5);
    expect(core.snapshot.fadingOut).toBe(true);
    expect(decks.a.gainCalls[decks.a.gainCalls.length - 1]).toEqual({ value: 0, seconds: 5, shape: 'out' });

    // Pressing play again during the fade restores full gain and keeps playing.
    scheduler.advance(1000);
    expect(core.isPlaying).toBe(true);
    core.play();
    expect(core.snapshot.fadingOut).toBe(false);
    expect(decks.a.gain).toBe(1);
    scheduler.advance(6000);
    expect(core.isPlaying).toBe(true);
    expect(decks.a.paused).toBe(false);

    // Without interruption the fade pauses the player at the end.
    core.fadeOutAndPause(2);
    scheduler.advance(2005);
    expect(core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
    expect(core.snapshot.fadingOut).toBe(false);
    expect(decks.a.gain).toBe(1);
    expect(scheduler.pending()).toBe(0);
  });

  it('stops at the end of the current track when auto advance is blocked (sleep end of track)', () => {
    let blocked = false;
    const { core, decks, scheduler, trackEnds, endedCount } = setup({ shouldAutoAdvance: () => !blocked });
    core.play();
    blocked = true;
    decks.a.currentTime = 199.95;
    scheduler.advance(40);
    expect(core.currentTrack?.id).toBe('t1');
    expect(core.snapshot.fading).toBe(false);
    expect(decks.b.playCalls).toBe(0);

    decks.a.finish();
    expect(core.isPlaying).toBe(false);
    expect(core.currentTrack?.id).toBe('t1');
    expect(core.snapshot.ended).toBe(false);
    expect(trackEnds).toEqual([{ advanced: false }]);
    expect(endedCount()).toBe(0);

    // After the timer is off, the next end advances normally.
    blocked = false;
    decks.a.finish();
    expect(core.currentTrack?.id).toBe('t2');
    expect(core.isPlaying).toBe(true);
    expect(trackEnds[1]).toEqual({ advanced: true });
    core.pause();
  });

  it('reports a rejected play() promise as an error and returns to paused', async () => {
    const { core, decks, errors } = setup();
    decks.a.playError = new Error('autoplay blocked');
    core.play();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(errors.length).toBe(1);
    expect(errors[0].message).toBe('autoplay blocked');
    expect(core.isPlaying).toBe(false);
    expect(core.snapshot.playing).toBe(false);
  });

  it('releases timers and decks on destroy', () => {
    const { core, decks, scheduler } = setup({ settings: { crossfadeSeconds: 3 } });
    core.play();
    core.fadeOutAndPause(4);
    core.destroy();
    expect(scheduler.pending()).toBe(0);
    expect(core.isPlaying).toBe(false);
    expect(decks.a.paused).toBe(true);
  });
});
