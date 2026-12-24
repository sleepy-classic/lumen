// Listen together live (feature 70).
// A room has one host. The host's player is the clock: it publishes the
// track, position and play state. Guests follow the same track and position.
// Guests extrapolate position from the time a message arrived, so clock skew
// between devices does not matter. No audio goes through this module.
//
// Honest limits: room state is not stored. When the host leaves, the room
// ends. There is no moderation in the room; anyone with the code can join.

export const DRIFT_TOLERANCE_MS = 1200;
export const HOST_HEARTBEAT_MS = 2000;
export const GUEST_TICK_MS = 500;

/** @param {any} track */
function trackId(track) {
  return track && typeof track.id === 'string' ? track.id : null;
}

/**
 * @typedef {Object} LivePlayer
 * @property {() => { track: any, positionMs: number, playing: boolean }} getState
 * @property {(track: any, positionMs: number) => void} play
 * @property {() => void} pause
 * @property {(positionMs: number) => void} seek
 */

/**
 * @param {Object} options
 * @param {string} options.roomId
 * @param {'host' | 'guest'} options.role
 * @param {{ send: (event: string, payload: any) => void, onMessage: (cb: (event: string, payload: any) => void) => () => void, close: () => void }} options.transport
 * @param {LivePlayer} options.player
 * @param {{ id: string, displayName: string }} options.identity
 * @param {() => number} [options.now]
 * @param {(state: any) => void} [options.onState]
 * @param {number} [options.heartbeatMs]
 * @param {number} [options.guestTickMs]
 * @param {number} [options.driftToleranceMs]
 */
export function createLiveSession(options) {
  const { roomId, role, transport, player, identity } = options;
  const now = options.now || (() => Date.now());
  const onState = options.onState || (() => {});
  const heartbeatMs = options.heartbeatMs ?? HOST_HEARTBEAT_MS;
  const guestTickMs = options.guestTickMs ?? GUEST_TICK_MS;
  const driftToleranceMs = options.driftToleranceMs ?? DRIFT_TOLERANCE_MS;

  let closed = false;
  let ended = false;
  /** @type {{ id: string, name: string } | null} */
  let host = role === 'host' ? { id: identity.id, name: identity.displayName } : null;
  /** @type {Map<string, string>} */
  const guests = new Map();
  /** @type {{ track: any, positionMs: number, playing: boolean, receivedAt: number } | null} */
  let hostState = null;
  let corrections = 0;
  let lastCorrectionAt = 0;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  const unsubscribe = transport.onMessage(handleMessage);

  function targetPosition() {
    if (!hostState) return null;
    return hostState.positionMs + (hostState.playing ? Math.max(0, now() - hostState.receivedAt) : 0);
  }

  function snapshot(extra = {}) {
    const local = player.getState();
    return {
      roomId,
      role,
      hostId: host ? host.id : null,
      hostName: host ? host.name : '',
      ended,
      guests: [...guests.entries()].map(([id, name]) => ({ id, name })),
      track: local.track || (hostState && hostState.track) || null,
      playing: Boolean(local.playing),
      positionMs: Math.max(0, Math.round(local.positionMs || 0)),
      hostPositionMs: hostState ? Math.round(targetPosition() || 0) : null,
      corrections,
      lastCorrectionAt,
      ...extra,
    };
  }

  function emit(extra = {}) {
    if (closed) return;
    onState(snapshot(extra));
  }

  /** @param {number} intervalMs @param {() => void} tick */
  function startTimer(intervalMs, tick) {
    stopTimer();
    timer = setInterval(tick, intervalMs);
  }

  function stopTimer() {
    if (timer) clearInterval(timer);
    timer = null;
  }

  function hostPublish() {
    if (role !== 'host' || closed || ended) return;
    const local = player.getState();
    transport.send('state', {
      hostId: identity.id,
      hostName: identity.displayName,
      track: local.track || null,
      positionMs: Math.max(0, Math.round(local.positionMs || 0)),
      playing: Boolean(local.playing),
    });
  }

  /** @param {any} state */
  function applyHostState(state) {
    if (!state || typeof state.positionMs !== 'number') return;
    if (host && state.hostId && state.hostId !== host.id) return;
    if (!host && state.hostId) host = { id: String(state.hostId), name: String(state.hostName || 'Host') };
    hostState = {
      track: state.track || null,
      positionMs: Math.max(0, Number(state.positionMs) || 0),
      playing: state.playing === true,
      receivedAt: now(),
    };
    if (!hostState.track) {
      emit();
      return;
    }
    const local = player.getState();
    const target = targetPosition() || 0;
    let corrected = false;
    if (!trackId(local.track) || trackId(local.track) !== trackId(hostState.track)) {
      player.play(hostState.track, target);
      corrected = true;
    } else if (hostState.playing && !local.playing) {
      player.play(hostState.track, target);
      corrected = true;
    } else if (!hostState.playing && local.playing) {
      player.pause();
      corrected = true;
    } else if (Math.abs((local.positionMs || 0) - target) > driftToleranceMs) {
      player.seek(target);
      corrected = true;
    }
    if (corrected) {
      corrections += 1;
      lastCorrectionAt = now();
    }
    emit();
  }

  function guestTick() {
    if (closed || ended || !hostState || !hostState.track) return;
    const local = player.getState();
    const target = targetPosition() || 0;
    if (hostState.playing && !local.playing) {
      player.play(hostState.track, target);
      corrections += 1;
      lastCorrectionAt = now();
      emit();
      return;
    }
    if (!hostState.playing && local.playing) {
      player.pause();
      emit();
      return;
    }
    if (hostState.playing && Math.abs((local.positionMs || 0) - target) > driftToleranceMs) {
      player.seek(target);
      corrections += 1;
      lastCorrectionAt = now();
      emit();
    }
  }

  /** @param {string} event @param {any} payload */
  function handleMessage(event, payload) {
    if (closed) return;
    if (event === 'state') {
      if (role === 'guest') applyHostState(payload);
      return;
    }
    if (event === 'hello') {
      if (role === 'host' && payload && payload.guest && payload.guest.id && payload.guest.id !== identity.id) {
        guests.set(String(payload.guest.id), String(payload.guest.name || 'Guest'));
        hostPublish();
        emit();
      }
      return;
    }
    if (event === 'bye') {
      if (role === 'host' && payload && payload.guestId) {
        guests.delete(String(payload.guestId));
        emit();
      }
      return;
    }
    if (event === 'end') {
      if (role === 'guest' && (!payload || !payload.hostId || !host || payload.hostId === host.id)) {
        ended = true;
        stopTimer();
        player.pause();
        emit();
      }
    }
  }

  return {
    roomId,
    role,

    /** Start listening for messages and timers. Safe to call once. */
    join() {
      if (closed) return;
      if (role === 'host') {
        startTimer(heartbeatMs, () => {
          hostPublish();
          emit();
        });
      } else {
        transport.send('hello', { guest: { id: identity.id, name: identity.displayName } });
        startTimer(guestTickMs, guestTick);
      }
      emit();
    },

    getSnapshot: () => snapshot(),

    // ---- Host controls ----

    /** Host: play a track from a position (0 for a new track). @param {any} track @param {number} [positionMs] */
    hostPlay(track, positionMs = 0) {
      if (role !== 'host' || closed || ended) return;
      player.play(track, positionMs);
      hostPublish();
      emit();
    },

    /** Host: pause, publish, resume at the same position with hostPlay(track, positionMs). */
    hostPause() {
      if (role !== 'host' || closed || ended) return;
      player.pause();
      hostPublish();
      emit();
    },

    /** Host: move to a new position. @param {number} positionMs */
    hostSeek(positionMs) {
      if (role !== 'host' || closed || ended) return;
      player.seek(Math.max(0, positionMs));
      hostPublish();
      emit();
    },

    /** Host: call after any other player change (next track, natural seek) to publish it. */
    notify() {
      if (role !== 'host' || closed || ended) return;
      hostPublish();
      emit();
    },

    /** Host: say "playing" again after hostPause. */
    hostResume() {
      if (role !== 'host' || closed || ended) return;
      const local = player.getState();
      if (local.track) player.play(local.track, local.positionMs || 0);
      hostPublish();
      emit();
    },

    /** Leave the room (guest) or end it (host). */
    leave() {
      if (closed) return;
      if (role === 'host') {
        transport.send('end', { hostId: identity.id });
      } else {
        transport.send('bye', { guestId: identity.id });
      }
      ended = true;
      stopTimer();
      player.pause();
      emit();
      closed = true;
      try {
        unsubscribe();
      } catch {
        // Already removed.
      }
      transport.close();
    },

    /** Close without sending (page unload). */
    destroy() {
      if (closed) return;
      closed = true;
      stopTimer();
      try {
        unsubscribe();
      } catch {
        // Already removed.
      }
      transport.close();
    },
  };
}

/**
 * Room codes: 8 characters from a clear alphabet, e.g. "K7M2QX4P".
 * @returns {string}
 */
export function generateRoomCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const cryptoObj = globalThis.crypto;
  let out = '';
  if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
    const bytes = new Uint8Array(8);
    cryptoObj.getRandomValues(bytes);
    for (const byte of bytes) out += alphabet[byte % alphabet.length];
    return out;
  }
  for (let i = 0; i < 8; i += 1) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

/** @param {string} input */
export function normalizeRoomCode(input) {
  return String(input || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 12);
}
