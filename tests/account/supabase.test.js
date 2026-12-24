import test from 'node:test';
import assert from 'node:assert/strict';

import {
  assertPublicKey,
  createRealtime,
  createSupabaseClient,
  decodeJwtPayload,
  SupabaseError,
  toQuery,
  normalizeSession,
} from '../../src/features/account/index.js';

function jwt(payload) {
  const enc = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${enc({ alg: 'HS256', typ: 'JWT' })}.${enc(payload)}.signature`;
}

test('assertPublicKey accepts an anon JWT and refuses secret keys', () => {
  const anon = jwt({ role: 'anon', iss: 'supabase' });
  const service = jwt({ role: 'service_role', iss: 'supabase' });
  assert.equal(assertPublicKey(anon), anon);
  assert.equal(assertPublicKey('sb_publishable_abc123'), 'sb_publishable_abc123');
  assert.throws(() => assertPublicKey(service), /service_role/);
  assert.throws(() => assertPublicKey('sb_secret_abc123'), /secret key/);
  assert.throws(() => assertPublicKey(''), /Missing/);
  assert.equal(decodeJwtPayload(anon).role, 'anon');
  assert.equal(decodeJwtPayload('not-a-jwt'), null);
});

test('createSupabaseClient refuses a service_role key before any request', () => {
  assert.throws(
    () => createSupabaseClient({ url: 'https://example.supabase.co', anonKey: jwt({ role: 'service_role' }) }),
    /anon key only/,
  );
  assert.throws(() => createSupabaseClient({ url: 'example.supabase.co', anonKey: 'anon' }), /https/);
});

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const result = handler(url, init);
    const status = result.status ?? 200;
    return {
      ok: status >= 200 && status < 300,
      status,
      text: async () => (result.body === undefined ? '' : JSON.stringify(result.body)),
    };
  };
  return { calls, fetchImpl };
}

test('client: sign in and token refresh hit the GoTrue endpoints with the anon key', async () => {
  const anonKey = jwt({ role: 'anon' });
  const { calls, fetchImpl } = fakeFetch((url) => {
    if (url.includes('grant_type=password')) {
      return { body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600, user: { id: 'u1', email: 'a@b.co' } } };
    }
    return { body: { access_token: 'at2', refresh_token: 'rt2', expires_at: 2000000000, user: { id: 'u1', email: 'a@b.co' } } };
  });
  const client = createSupabaseClient({ url: 'https://proj.supabase.co/', anonKey, fetchImpl });
  const raw = await client.signInWithPassword('a@b.co', 'secret123');
  const session = normalizeSession(raw, 1000);
  assert.equal(session.accessToken, 'at');
  assert.equal(session.refreshToken, 'rt');
  assert.equal(session.expiresAt, 1000 + 3_600_000);
  assert.equal(calls[0].url, 'https://proj.supabase.co/auth/v1/token?grant_type=password');
  assert.equal(calls[0].init.headers.apikey, anonKey);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${anonKey}`);
  assert.deepEqual(JSON.parse(calls[0].init.body), { email: 'a@b.co', password: 'secret123' });

  const refreshed = normalizeSession(await client.refreshSession('rt'));
  assert.equal(refreshed.expiresAt, 2000000000 * 1000);
});

test('client: PostgREST select, upsert, insert and remove build the right requests', async () => {
  const anonKey = jwt({ role: 'anon' });
  const { calls, fetchImpl } = fakeFetch(() => ({ body: [{ id: 'x' }] }));
  const client = createSupabaseClient({ url: 'https://proj.supabase.co', anonKey, fetchImpl });

  await client.select('lumen_profiles', { id: 'eq.u1', select: 'id,handle', limit: '1' }, { accessToken: 'user-token' });
  assert.equal(calls[0].url, 'https://proj.supabase.co/rest/v1/lumen_profiles?id=eq.u1&select=id%2Chandle&limit=1');
  assert.equal(calls[0].init.headers.Authorization, 'Bearer user-token');

  await client.upsert('lumen_follows', { follower_id: 'a', followee_id: 'b' }, { accessToken: 'user-token', onConflict: 'follower_id,followee_id', ignoreDuplicates: true });
  assert.equal(calls[1].url, 'https://proj.supabase.co/rest/v1/lumen_follows?on_conflict=follower_id%2Cfollowee_id');
  assert.equal(calls[1].init.method, 'POST');
  assert.match(calls[1].init.headers.Prefer, /resolution=ignore-duplicates/);

  await client.insert('lumen_comments', { body: 'hi' }, { accessToken: 'user-token' });
  assert.equal(calls[2].init.method, 'POST');
  assert.equal(calls[2].init.headers.Prefer, 'return=representation');

  await client.remove('lumen_comments', { id: 'eq.c1', author_id: 'eq.u1' }, { accessToken: 'user-token' });
  assert.equal(calls[3].init.method, 'DELETE');
  assert.equal(calls[3].url, 'https://proj.supabase.co/rest/v1/lumen_comments?id=eq.c1&author_id=eq.u1');
  assert.equal(toQuery({ a: 1, b: null, c: 'x y' }), 'a=1&c=x%20y');
});

test('client: errors carry status and the server message', async () => {
  const { fetchImpl } = fakeFetch(() => ({ status: 400, body: { error_description: 'Invalid login credentials' } }));
  const client = createSupabaseClient({ url: 'https://proj.supabase.co', anonKey: jwt({ role: 'anon' }), fetchImpl });
  await assert.rejects(
    () => client.signInWithPassword('a@b.co', 'bad'),
    (error) => error instanceof SupabaseError && error.status === 400 && /Invalid login credentials/.test(error.message),
  );
});

test('realtime: joins the channel, sends broadcasts, receives broadcasts and leaves', () => {
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.readyState = 0;
      this.sent = [];
      FakeWebSocket.last = this;
    }
    send(data) {
      this.sent.push(JSON.parse(data));
    }
    close() {
      this.readyState = 3;
      if (this.onclose) this.onclose();
    }
    open() {
      this.readyState = 1;
      if (this.onopen) this.onopen();
    }
    receive(message) {
      if (this.onmessage) this.onmessage({ data: JSON.stringify(message) });
    }
  }
  const anonKey = jwt({ role: 'anon' });
  const realtime = createRealtime({ url: 'https://proj.supabase.co', anonKey, WebSocketImpl: FakeWebSocket, heartbeatMs: 10_000_000 });
  const received = [];
  const statuses = [];
  const channel = realtime.channel('room:ABC23456', {
    onBroadcast: (event, payload) => received.push({ event, payload }),
    onStatus: (status) => statuses.push(status),
  });
  const socket = FakeWebSocket.last;
  assert.match(socket.url, /^wss:\/\/proj\.supabase\.co\/realtime\/v1\/websocket\?apikey=/);
  socket.open();
  const join = socket.sent[0];
  assert.equal(join.event, 'phx_join');
  assert.equal(join.topic, 'realtime:room:ABC23456');
  assert.equal(join.payload.access_token, anonKey);
  assert.equal(join.payload.config.broadcast.self, false);

  // Messages sent before the join reply are queued, then flushed.
  channel.send('state', { positionMs: 5 });
  assert.equal(socket.sent.filter((m) => m.event === 'broadcast').length, 0);
  socket.receive({ topic: 'realtime:room:ABC23456', event: 'phx_reply', ref: join.ref, payload: { status: 'ok', response: {} } });
  assert.equal(statuses.includes('joined'), true);
  const broadcast = socket.sent.find((m) => m.event === 'broadcast');
  assert.deepEqual(broadcast.payload, { type: 'broadcast', event: 'state', payload: { positionMs: 5 } });

  socket.receive({ topic: 'realtime:room:ABC23456', event: 'broadcast', payload: { event: 'state', payload: { positionMs: 9 } } });
  assert.deepEqual(received, [{ event: 'state', payload: { positionMs: 9 } }]);

  channel.close();
  assert.equal(socket.sent.some((m) => m.event === 'phx_leave'), true);
  realtime.close();
});
