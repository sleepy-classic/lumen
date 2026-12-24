// Transports for live listen-together rooms.
// A transport is: { kind, send(event, payload), onMessage(cb) -> unsubscribe, close() }.

/**
 * Same-browser transport for the demo (BroadcastChannel). Sends do not echo
 * back to the sender.
 * @param {string} name
 */
export function createBroadcastChannelTransport(name) {
  const channel = new BroadcastChannel(name);
  /** @type {Set<(event: string, payload: any) => void>} */
  const listeners = new Set();
  channel.onmessage = (event) => {
    const data = event.data;
    if (!data || typeof data.event !== 'string') return;
    for (const listener of [...listeners]) listener(data.event, data.payload);
  };
  return {
    kind: 'broadcast-channel',
    /** @param {string} event @param {any} payload */
    send(event, payload) {
      try {
        channel.postMessage({ event, payload });
      } catch {
        // Channel closed.
      }
    },
    /** @param {(event: string, payload: any) => void} callback */
    onMessage(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    close() {
      listeners.clear();
      try {
        channel.close();
      } catch {
        // Already closed.
      }
    },
  };
}

/**
 * In-memory bus for tests. Each transport joins a named room; messages reach
 * the other transports asynchronously and never echo to the sender.
 */
export function createMemoryBus() {
  /** @type {Map<string, Set<any>>} */
  const rooms = new Map();
  return {
    /** @param {string} name */
    transport(name) {
      /** @type {Set<(event: string, payload: any) => void>} */
      const listeners = new Set();
      if (!rooms.has(name)) rooms.set(name, new Set());
      /** @type {any} */
      const self = {
        kind: 'memory',
        /** @param {string} event @param {any} payload */
        send(event, payload) {
          const peers = rooms.get(name);
          if (!peers) return;
          for (const peer of [...peers]) {
            if (peer === self) continue;
            queueMicrotask(() => {
              for (const listener of [...peer.listeners]) listener(event, payload);
            });
          }
        },
        /** @param {(event: string, payload: any) => void} callback */
        onMessage(callback) {
          listeners.add(callback);
          return () => {
            listeners.delete(callback);
          };
        },
        close() {
          listeners.clear();
          rooms.get(name)?.delete(self);
        },
        listeners,
      };
      rooms.get(name)?.add(self);
      return self;
    },
  };
}

/**
 * Supabase Realtime broadcast transport. NOT verified against a live project.
 * @param {ReturnType<typeof import('../../account/core/supabase.js').createRealtime>} realtime
 * @param {string} topic e.g. "room:ABCD2345"
 * @param {{ accessToken?: string, key?: string }} [options]
 */
export function createSupabaseRealtimeTransport(realtime, topic, options = {}) {
  /** @type {Set<(event: string, payload: any) => void>} */
  const listeners = new Set();
  const channel = realtime.channel(topic, {
    accessToken: options.accessToken,
    key: options.key,
    onBroadcast: (event, payload) => {
      for (const listener of [...listeners]) listener(event, payload);
    },
  });
  return {
    kind: 'supabase-realtime',
    /** @param {string} event @param {any} payload */
    send(event, payload) {
      channel.send(event, payload);
    },
    /** @param {(event: string, payload: any) => void} callback */
    onMessage(callback) {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    },
    close() {
      listeners.clear();
      channel.close();
    },
  };
}
