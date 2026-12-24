import { describe, expect, it } from './_test-api';
import {
  MEDIA_SESSION_ACTIONS,
  MediaSessionController,
  SEEK_STEP_SECONDS,
  clampPositionState,
  resolveMediaArtwork,
  type MediaSessionHandlers,
  type MediaSessionLike,
} from '../../src/features/player/media-session';
import { FakeMediaSession, makeTracks } from './helpers';

function setup(options: { session?: MediaSessionLike | null; metadataFactory?: (init: Record<string, unknown>) => unknown } = {}) {
  const session = options.session === undefined ? new FakeMediaSession() : options.session;
  const metas: Array<Record<string, unknown>> = [];
  const controller = new MediaSessionController({
    session,
    metadataFactory:
      options.metadataFactory ??
      ((init) => {
        metas.push(init as Record<string, unknown>);
        return { ...init, kind: 'fake-meta' };
      }),
  });
  const calls: string[] = [];
  const handlers: MediaSessionHandlers = {
    play: () => calls.push('play'),
    pause: () => calls.push('pause'),
    nexttrack: () => calls.push('next'),
    previoustrack: () => calls.push('prev'),
    seekto: (time, fastSeek) => calls.push(`seekto:${time}:${fastSeek}`),
    seekbackward: (offset) => calls.push(`back:${offset}`),
    seekforward: (offset) => calls.push(`forward:${offset}`),
  };
  return { session: session as FakeMediaSession, controller, metas, calls, handlers };
}

describe('Media Session metadata and state', () => {
  it('is a safe no-op without the API', () => {
    const controller = new MediaSessionController({ session: null });
    expect(controller.supported).toBe(false);
    const track = makeTracks(1)[0];
    expect(() => {
      controller.setTrack(track);
      controller.setPlaybackState('playing');
      controller.bind({ play: () => undefined, pause: () => undefined, nexttrack: () => undefined, previoustrack: () => undefined });
      controller.clear();
    }).not.toThrow();
    expect(controller.setPosition(200, 10, 1)).toBe(false);

    const broken = new MediaSessionController({ session: {} as unknown as MediaSessionLike });
    expect(broken.supported).toBe(false);
  });

  it('publishes title, artist, album and artwork', () => {
    const { controller, session, metas } = setup();
    expect(controller.supported).toBe(true);
    const track = makeTracks(1)[0];
    controller.setTrack(track);
    expect(metas.length).toBe(1);
    expect(metas[0].title).toBe('Track 1');
    expect(metas[0].artist).toBe('Artist 1');
    expect(metas[0].album).toBe('Album');
    expect((metas[0].artwork as Array<{ src: string }>).map((a) => a.src)).toEqual([
      'https://art.test/1-96.jpg',
      'https://art.test/1-640.jpg',
    ]);
    expect(session.metadata).toMatchObject({ title: 'Track 1', kind: 'fake-meta' });

    // Small variant (data saver) sends only the smallest artwork.
    const small = resolveMediaArtwork(track, 'small');
    expect(small.length).toBe(1);
    expect(small[0].sizes).toBe('96x96');

    // Tracks without album or artwork leave those fields out.
    controller.setTrack({ ...track, album: undefined, artwork: [] });
    expect('album' in metas[1]).toBe(false);
    expect('artwork' in metas[1]).toBe(false);
    controller.setTrack({ ...track, album: undefined }, []);
    expect('artwork' in metas[2]).toBe(false);
  });

  it('uses a plain object when MediaMetadata is not available', () => {
    const session = new FakeMediaSession();
    const controller = new MediaSessionController({ session });
    controller.setTrack({ ...makeTracks(1)[0], album: undefined, artwork: [] });
    expect(session.metadata).toEqual({ title: 'Track 1', artist: 'Artist 1' });
  });

  it('tracks playback state and clamps position state before it reaches the browser', () => {
    const { controller, session } = setup();
    controller.setPlaybackState('playing');
    expect(session.playbackState).toBe('playing');
    controller.setPlaybackState('paused');
    expect(session.playbackState).toBe('paused');

    expect(controller.setPosition(200, 50, 1.5)).toBe(true);
    expect(session.positionCalls[0]).toEqual({ duration: 200, position: 50, playbackRate: 1.5 });
    expect(controller.setPosition(200, 500, 1)).toBe(true);
    expect(session.positionCalls[1].position).toBe(200);
    expect(controller.setPosition(200, -5, 1)).toBe(true);
    expect(session.positionCalls[2].position).toBe(0);
    expect(controller.setPosition(200, 10, 2)).toBe(true);
    expect(session.positionCalls[3].playbackRate).toBe(2);

    // Invalid states never reach setPositionState.
    const count = session.positionCalls.length;
    expect(controller.setPosition(0, 10, 1)).toBe(false);
    expect(controller.setPosition(Number.NaN, 10, 1)).toBe(false);
    expect(controller.setPosition(Number.POSITIVE_INFINITY, 10, 1)).toBe(false);
    expect(controller.setPosition(200, Number.NaN, 1)).toBe(false);
    expect(session.positionCalls.length).toBe(count);

    // A throwing browser method is contained.
    session.throwOnPosition = true;
    expect(controller.setPosition(200, 10, 1)).toBe(false);

    expect(clampPositionState({ duration: 100, position: 5, playbackRate: 0 })).toEqual({ duration: 100, position: 5, playbackRate: 1 });
    expect(clampPositionState({ duration: 100, position: 5, playbackRate: -2 })).toEqual({ duration: 100, position: 5, playbackRate: 1 });
    expect(clampPositionState({ duration: 100, position: Number.NaN })).toBeNull();
  });
});

describe('Media Session actions', () => {
  it('binds play, pause, next, previous, seekto, seekbackward and seekforward', () => {
    const { controller, session, calls, handlers } = setup();
    controller.bind(handlers);
    for (const action of ['play', 'pause', 'nexttrack', 'previoustrack', 'seekto', 'seekbackward', 'seekforward']) {
      expect(typeof session.handlers.get(action)).toBe('function');
    }
    expect(session.handlers.get('stop')).toBeNull();

    session.trigger('play');
    session.trigger('pause');
    session.trigger('nexttrack');
    session.trigger('previoustrack');
    session.trigger('seekto', { seekTime: 42, fastSeek: true });
    session.trigger('seekto', { seekTime: 43, fastSeek: false });
    session.trigger('seekto', { seekTime: null });
    session.trigger('seekto', {});
    session.trigger('seekbackward', { seekOffset: 30 });
    session.trigger('seekbackward', {});
    session.trigger('seekbackward', { seekOffset: -5 });
    session.trigger('seekforward', { seekOffset: 5 });
    session.trigger('seekforward');
    expect(calls).toEqual([
      'play',
      'pause',
      'next',
      'prev',
      'seekto:42:true',
      'seekto:43:false',
      'back:30',
      `back:${SEEK_STEP_SECONDS}`,
      `back:${SEEK_STEP_SECONDS}`,
      'forward:5',
      `forward:${SEEK_STEP_SECONDS}`,
    ]);
  });

  it('registers only the handlers that exist and supports stop', () => {
    const { controller, session, calls } = setup();
    let stopped = 0;
    controller.bind({
      play: () => calls.push('play'),
      pause: () => calls.push('pause'),
      nexttrack: () => calls.push('next'),
      previoustrack: () => calls.push('prev'),
      stop: () => {
        stopped += 1;
      },
    });
    expect(session.handlers.get('seekto')).toBeNull();
    expect(session.handlers.get('seekbackward')).toBeNull();
    expect(session.handlers.get('seekforward')).toBeNull();
    session.trigger('seekto', { seekTime: 10 });
    session.trigger('stop');
    expect(stopped).toBe(1);
    expect(calls).toEqual([]);
  });

  it('replaces handlers on rebind and skips actions the browser does not support', () => {
    const { controller, session, calls, handlers } = setup();
    session.unsupported.add('seekto');
    session.unsupported.add('stop');
    controller.bind({ ...handlers, stop: () => calls.push('stop') });
    expect(session.handlers.has('seekto')).toBe(false);
    expect(session.handlers.get('play')).toBeDefined();
    session.trigger('play');
    expect(calls).toEqual(['play']);

    controller.bind({
      play: () => calls.push('play-2'),
      pause: () => calls.push('pause-2'),
      nexttrack: () => calls.push('next-2'),
      previoustrack: () => calls.push('prev-2'),
    });
    session.trigger('play');
    expect(calls).toEqual(['play', 'play-2']);
  });

  it('clears metadata, handlers and position state', () => {
    const { controller, session, calls, handlers } = setup();
    controller.setTrack(makeTracks(1)[0]);
    controller.setPlaybackState('playing');
    controller.setPosition(200, 20, 1);
    controller.bind(handlers);
    controller.clear();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    for (const action of MEDIA_SESSION_ACTIONS) {
      if (session.handlers.has(action)) expect(session.handlers.get(action)).toBeNull();
    }
    expect(session.positionCalls[session.positionCalls.length - 1]).toBeUndefined();
    session.trigger('play');
    expect(calls).toEqual([]);

    // dispose behaves like clear.
    controller.bind(handlers);
    controller.dispose();
    expect(session.handlers.get('play')).toBeNull();
  });

  it('contains a throwing setPositionState-less session and metadata errors', () => {
    const session = new FakeMediaSession();
    const controller = new MediaSessionController({
      session,
      metadataFactory: () => {
        throw new Error('metadata failed');
      },
    });
    expect(() => controller.setTrack(makeTracks(1)[0])).not.toThrow();
    expect(session.metadata).toBeNull();

    const noPosition: MediaSessionLike = {
      metadata: null,
      playbackState: 'none',
      setActionHandler: () => undefined,
    };
    const second = new MediaSessionController({ session: noPosition });
    expect(second.setPosition(100, 10, 1)).toBe(false);
  });
});
