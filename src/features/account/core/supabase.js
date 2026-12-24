// Dependency-free Supabase client for PUBLIC-SAFE keys only (anon key + RLS).
// It covers the small part of GoTrue, PostgREST and Realtime that this area needs.

export class SupabaseError extends Error {
  /**
   * @param {string} message
   * @param {number} [status]
   * @param {any} [body]
   */
  constructor(message, status = 0, body = null) {
    super(message);
    this.name = 'SupabaseError';
    this.status = status;
    this.body = body;
  }
}

/**
 * Decode the payload of a JWT. Returns null for strings that are not a JWT.
 * @param {string} token
 * @returns {Record<string, any> | null}
 */
export function decodeJwtPayload(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const binary = atob(padded);
    return JSON.parse(binary);
  } catch {
    return null;
  }
}

/**
 * Refuse keys that must never reach a browser. Only the anon key is allowed.
 * New Supabase secret keys start with "sb_secret_". Legacy secret keys are
 * JWTs with role "service_role".
 * @param {string} key
 */
export function assertPublicKey(key) {
  if (typeof key !== 'string' || key.trim() === '') {
    throw new Error('Missing Supabase anon key.');
  }
  const trimmed = key.trim();
  if (trimmed.startsWith('sb_secret_')) {
    throw new Error('Refusing a Supabase secret key. Use the anon key only.');
  }
  const payload = decodeJwtPayload(trimmed);
  if (payload && typeof payload.role === 'string' && payload.role !== 'anon') {
    throw new Error(`Refusing a Supabase key with role "${payload.role}". Use the anon key only.`);
  }
  return trimmed;
}

/**
 * @param {Record<string, any>} params
 * @returns {string}
 */
export function toQuery(params) {
  const parts = [];
  for (const [key, value] of Object.entries(params)) {
    if (value == null) continue;
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  return parts.join('&');
}

/**
 * @param {any} body
 * @param {string} fallback
 * @returns {string}
 */
function errorMessage(body, fallback) {
  if (!body) return fallback;
  if (typeof body === 'string') return body;
  return (
    body.msg ||
    body.error_description ||
    body.message ||
    body.error ||
    body.hint ||
    fallback
  );
}

/**
 * @typedef {Object} SupabaseConfig
 * @property {string} url
 * @property {string} anonKey
 * @property {typeof fetch} [fetchImpl]
 * @property {any} [WebSocketImpl]
 */

/**
 * Create a small Supabase client. Throws when the key is not public-safe.
 * @param {SupabaseConfig} config
 */
export function createSupabaseClient(config) {
  const url = String(config.url || '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\//.test(url)) {
    throw new Error('Supabase URL must start with https://');
  }
  const anonKey = assertPublicKey(config.anonKey);
  const fetchImpl = config.fetchImpl || globalThis.fetch?.bind(globalThis);

  /**
   * @param {string} path
   * @param {{ method?: string, body?: any, accessToken?: string | null, headers?: Record<string, string>, prefer?: string }} [options]
   */
  async function request(path, options = {}) {
    if (!fetchImpl) throw new SupabaseError('fetch is not available', 0);
    const { method = 'GET', body, accessToken, headers = {}, prefer } = options;
    /** @type {Record<string, string>} */
    const finalHeaders = {
      apikey: anonKey,
      Authorization: `Bearer ${accessToken || anonKey}`,
      Accept: 'application/json',
      ...headers,
    };
    if (body !== undefined) finalHeaders['Content-Type'] = 'application/json';
    if (prefer) finalHeaders.Prefer = prefer;
    let response;
    try {
      response = await fetchImpl(`${url}${path}`, {
        method,
        headers: finalHeaders,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      throw new SupabaseError(error instanceof Error ? error.message : 'Network error', 0, null);
    }
    const text = await response.text();
    let parsed = null;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch {
        parsed = text;
      }
    }
    if (!response.ok) {
      throw new SupabaseError(errorMessage(parsed, `Request failed (${response.status})`), response.status, parsed);
    }
    return parsed;
  }

  // ---- GoTrue (auth) ----

  /** @param {string} email @param {string} password */
  async function signUp(email, password) {
    return request('/auth/v1/signup', { method: 'POST', body: { email, password } });
  }

  /** @param {string} email @param {string} password */
  async function signInWithPassword(email, password) {
    return request('/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } });
  }

  /** @param {string} refreshToken */
  async function refreshSession(refreshToken) {
    return request('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: { refresh_token: refreshToken },
    });
  }

  /** @param {string} accessToken */
  async function signOut(accessToken) {
    return request('/auth/v1/logout', { method: 'POST', accessToken });
  }

  /** @param {string} accessToken */
  async function getUser(accessToken) {
    return request('/auth/v1/user', { accessToken });
  }

  // ---- PostgREST ----

  /**
   * @param {string} table
   * @param {Record<string, any> | string} [params]
   * @param {{ accessToken?: string | null }} [options]
   */
  async function select(table, params, options = {}) {
    const query = typeof params === 'string' ? params : toQuery(params || {});
    return request(`/rest/v1/${table}${query ? `?${query}` : ''}`, { accessToken: options.accessToken });
  }

  /**
   * @param {string} table
   * @param {any} rows
   * @param {{ accessToken?: string | null, onConflict?: string, ignoreDuplicates?: boolean }} [options]
   */
  async function upsert(table, rows, options = {}) {
    const conflict = options.onConflict ? `?on_conflict=${encodeURIComponent(options.onConflict)}` : '';
    const resolution = options.ignoreDuplicates ? 'ignore' : 'merge';
    return request(`/rest/v1/${table}${conflict}`, {
      method: 'POST',
      body: rows,
      accessToken: options.accessToken,
      prefer: `resolution=${resolution}-duplicates,return=representation`,
    });
  }

  /**
   * @param {string} table
   * @param {any} rows
   * @param {{ accessToken?: string | null }} [options]
   */
  async function insert(table, rows, options = {}) {
    return request(`/rest/v1/${table}`, {
      method: 'POST',
      body: rows,
      accessToken: options.accessToken,
      prefer: 'return=representation',
    });
  }

  /**
   * @param {string} table
   * @param {Record<string, any> | string} params
   * @param {{ accessToken?: string | null }} [options]
   */
  async function remove(table, params, options = {}) {
    const query = typeof params === 'string' ? params : toQuery(params);
    return request(`/rest/v1/${table}?${query}`, {
      method: 'DELETE',
      accessToken: options.accessToken,
      prefer: 'return=representation',
    });
  }

  /** @param {string} fn @param {any} [args] @param {{ accessToken?: string | null }} [options] */
  async function rpc(fn, args = {}, options = {}) {
    return request(`/rest/v1/rpc/${fn}`, { method: 'POST', body: args, accessToken: options.accessToken });
  }

  return {
    url,
    anonKey,
    request,
    signUp,
    signInWithPassword,
    refreshSession,
    signOut,
    getUser,
    select,
    upsert,
    insert,
    remove,
    rpc,
  };
}

/**
 * Minimal Phoenix-protocol client for Supabase Realtime broadcast/presence.
 * It is stateless on the server: room state lives in the host's messages.
 * NOTE: written against the documented protocol; not yet verified against a
 * live Supabase project.
 * @param {{ url: string, anonKey: string, WebSocketImpl?: any, heartbeatMs?: number, reconnectMs?: number, now?: () => number }} options
 */
export function createRealtime(options) {
  const wsBase = String(options.url || '').trim().replace(/\/+$/, '').replace(/^http/, 'ws');
  const anonKey = assertPublicKey(options.anonKey);
  const WebSocketImpl = options.WebSocketImpl || (/** @type {any} */ (globalThis).WebSocket);
  const heartbeatMs = options.heartbeatMs ?? 25000;
  const reconnectMs = options.reconnectMs ?? 2000;

  /** @type {any} */
  let socket = null;
  let refCounter = 0;
  /** @type {any} */
  let heartbeatTimer = null;
  /** @type {any} */
  let reconnectTimer = null;
  let closedByUser = false;
  /** @type {Map<string, any>} */
  const channels = new Map();
  /** @type {Map<string, { resolve: (value: any) => void, reject: (error: any) => void }>} */
  const pendingReplies = new Map();

  function nextRef() {
    refCounter += 1;
    return String(refCounter);
  }

  /** @param {any} message */
  function rawSend(message) {
    if (!socket || socket.readyState !== 1) return false;
    socket.send(JSON.stringify(message));
    return true;
  }

  /**
   * @param {any} channel
   * @param {string} event
   * @param {any} payload
   * @param {string | null} [joinRef]
   * @returns {string}
   */
  function push(channel, event, payload, joinRef = null) {
    const ref = nextRef();
    const message = {
      topic: channel.topic,
      event,
      payload,
      ref,
      ...(joinRef ? { join_ref: joinRef } : {}),
    };
    const socketReady = Boolean(socket && socket.readyState === 1);
    const allowedBeforeJoin = event === 'phx_join' || event === 'phx_leave';
    if (socketReady && (channel.joined || allowedBeforeJoin)) {
      rawSend(message);
    } else {
      if (!channel.queue) channel.queue = [];
      channel.queue.push(message);
    }
    return ref;
  }

  function startHeartbeat() {
    stopHeartbeat();
    heartbeatTimer = setInterval(() => {
      const ref = nextRef();
      rawSend({ topic: 'phoenix', event: 'heartbeat', payload: {}, ref });
    }, heartbeatMs);
  }

  function stopHeartbeat() {
    if (heartbeatTimer) clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }

  /** @param {any} channel */
  function join(channel) {
    channel.joinRef = nextRef();
    const message = {
      topic: channel.topic,
      event: 'phx_join',
      payload: {
        config: {
          broadcast: { ack: false, self: false },
          presence: { key: channel.key || '' },
          private: false,
        },
        access_token: channel.accessToken || anonKey,
      },
      ref: channel.joinRef,
      join_ref: channel.joinRef,
    };
    rawSend(message);
  }

  /** @param {any} channel */
  function flushQueue(channel) {
    if (!channel.queue || channel.queue.length === 0) return;
    const queued = channel.queue.splice(0);
    for (const message of queued) rawSend(message);
  }

  function onSocketOpen() {
    closedByUser = false;
    startHeartbeat();
    for (const channel of channels.values()) {
      channel.status = 'joining';
      channel.joined = false;
      channel.notifyStatus?.(channel.status);
      join(channel);
    }
  }

  /** @param {any} event */
  function onSocketMessage(event) {
    /** @type {any} */
    let message;
    try {
      message = JSON.parse(typeof event.data === 'string' ? event.data : String(event.data));
    } catch {
      return;
    }
    if (!message || typeof message.event !== 'string') return;
    if (message.topic === 'phoenix') return;

    if (message.event === 'phx_reply') {
      const reply = message.payload || {};
      if (message.ref && pendingReplies.has(message.ref)) {
        const waiter = pendingReplies.get(message.ref);
        pendingReplies.delete(message.ref);
        if (reply.status === 'ok') waiter?.resolve(reply.response);
        else waiter?.reject(new SupabaseError(reply.response?.reason || 'Realtime error'));
      }
      const channel = channels.get(message.topic);
      if (channel && message.ref === channel.joinRef) {
        channel.status = reply.status === 'ok' ? 'joined' : 'error';
        channel.joined = channel.status === 'joined';
        channel.notifyStatus?.(channel.status);
        if (channel.joined) flushQueue(channel);
      }
      return;
    }

    const channel = channels.get(message.topic);
    if (!channel) return;
    if (message.event === 'broadcast') {
      const data = message.payload || {};
      channel.onBroadcast?.(data.event, data.payload);
    } else if (message.event === 'presence_state') {
      channel.onPresence?.(message.payload || {}, 'state');
    } else if (message.event === 'presence_diff') {
      channel.onPresence?.(message.payload || {}, 'diff');
    } else if (message.event === 'phx_error' || message.event === 'phx_close') {
      channel.status = 'closed';
      channel.notifyStatus?.(channel.status);
    }
  }

  function scheduleReconnect() {
    if (closedByUser || reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (channels.size > 0) ensureSocket();
    }, reconnectMs);
  }

  function ensureSocket() {
    if (socket && (socket.readyState === 0 || socket.readyState === 1)) return socket;
    if (!WebSocketImpl) throw new SupabaseError('WebSocket is not available');
    closedByUser = false;
    const url = `${wsBase}/realtime/v1/websocket?apikey=${encodeURIComponent(anonKey)}&vsn=1.0.0`;
    socket = new WebSocketImpl(url);
    socket.onopen = onSocketOpen;
    socket.onmessage = onSocketMessage;
    socket.onclose = () => {
      stopHeartbeat();
      socket = null;
      for (const channel of channels.values()) {
        channel.joined = false;
        if (channel.status === 'joined') {
          channel.status = 'reconnecting';
          channel.notifyStatus?.(channel.status);
        }
      }
      scheduleReconnect();
    };
    socket.onerror = () => {
      for (const channel of channels.values()) channel.notifyStatus?.('error');
    };
    return socket;
  }

  /**
   * @param {string} topic e.g. "room:ABCD1234"
   * @param {{ accessToken?: string, key?: string, onBroadcast?: (event: string, payload: any) => void, onPresence?: (payload: any, kind: 'state' | 'diff') => void, onStatus?: (status: string) => void }} [handlers]
   */
  function channel(topic, handlers = {}) {
    // Supabase Realtime expects the wire topic to start with "realtime:".
    const wireTopic = `realtime:${topic}`;
    const existing = channels.get(wireTopic);
    if (existing) channels.delete(wireTopic);
    const ch = {
      topic: wireTopic,
      key: handlers.key || '',
      accessToken: handlers.accessToken || anonKey,
      onBroadcast: handlers.onBroadcast || (() => {}),
      onPresence: handlers.onPresence || (() => {}),
      notifyStatus: handlers.onStatus || (() => {}),
      status: 'joining',
      joined: false,
      joinRef: null,
      queue: [],
    };
    channels.set(wireTopic, ch);
    ensureSocket();
    // (Re)join happens in onSocketOpen when the socket is still connecting.
    if (socket && socket.readyState === 1) join(ch);
    return {
      get status() {
        return ch.status;
      },
      /** @param {string} event @param {any} payload */
      send(event, payload) {
        return push(ch, 'broadcast', { type: 'broadcast', event, payload });
      },
      /** @param {any} data @param {string} [ref] */
      track(data, ref) {
        return push(ch, 'presence', { type: 'presence', event: 'track', payload: data }, ref || null);
      },
      close() {
        if (channels.get(wireTopic) === ch) {
          push(ch, 'phx_leave', {});
          channels.delete(wireTopic);
        }
        if (channels.size === 0) {
          closedByUser = true;
          stopHeartbeat();
          if (reconnectTimer) clearTimeout(reconnectTimer);
          reconnectTimer = null;
          const current = socket;
          socket = null;
          try {
            current?.close();
          } catch {
            // Already closed.
          }
        }
      },
    };
  }

  function close() {
    closedByUser = true;
    stopHeartbeat();
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    channels.clear();
    const current = socket;
    socket = null;
    try {
      current?.close();
    } catch {
      // Already closed.
    }
  }

  return { channel, close };
}
