import type { Track } from './types';
import * as store from './store';
import { getSyncPlaylists, mergeRemotePlaylist, type SyncPlaylist } from './library';
import { trackMap } from './catalog';

/* Optional playlist sync through Supabase (email + password, anon key only).
   The app is fully usable without it. Configure VITE_SUPABASE_URL and
   VITE_SUPABASE_ANON_KEY at build time to switch it on. Row Level Security
   (see supabase/schema.sql) keeps every row private to its owner. */

const URL_BASE = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '');
const ANON = import.meta.env.VITE_SUPABASE_ANON_KEY || '';

export function syncConfigured(): boolean {
  return Boolean(URL_BASE && ANON);
}

interface Session {
  access_token: string;
  refresh_token: string;
  user: { id: string; email?: string };
}

const SESSION_KEY = 'lumen.sync.session.v1';

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

function saveSession(s: Session | null): void {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

export function currentSession(): { email?: string; userId?: string } | null {
  const s = loadSession();
  return s ? { email: s.user.email, userId: s.user.id } : null;
}

async function auth(path: string, body: Record<string, unknown>): Promise<Session> {
  const res = await fetch(`${URL_BASE}/auth/v1/${path}`, {
    method: 'POST',
    headers: { apikey: ANON, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (!res.ok) {
    const msg = data.error_description || data.msg || data.error || data.message || `HTTP ${res.status}`;
    throw new Error(String(msg));
  }
  if (!data.access_token) {
    // Email confirmation may be required by the Supabase project settings.
    throw new Error('confirm-email');
  }
  const session: Session = { access_token: data.access_token, refresh_token: data.refresh_token, user: { id: data.user?.id, email: data.user?.email } };
  saveSession(session);
  return session;
}

export async function signUp(email: string, password: string): Promise<Session> {
  return auth('signup', { email, password });
}

export async function signIn(email: string, password: string): Promise<Session> {
  return auth('token?grant_type=password', { email, password });
}

export function signOut(): void {
  saveSession(null);
}

async function authedFetch(path: string, init: RequestInit = {}): Promise<Response> {
  let s = loadSession();
  if (!s) throw new Error('signed-out');
  const doFetch = (sess: Session) =>
    fetch(`${URL_BASE}${path}`, {
      ...init,
      headers: { apikey: ANON, Authorization: `Bearer ${sess.access_token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
    });
  let res = await doFetch(s);
  if (res.status === 401 && s.refresh_token) {
    const rr = await fetch(`${URL_BASE}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: ANON, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: s.refresh_token }),
    });
    if (rr.ok) {
      const data = (await rr.json()) as Record<string, any>;
      s = { access_token: data.access_token, refresh_token: data.refresh_token || s.refresh_token, user: { id: data.user?.id || s.user.id, email: data.user?.email || s.user.email } };
      saveSession(s);
      res = await doFetch(s);
    }
  }
  return res;
}

interface RemoteRow {
  id: string;
  name: string;
  items: Array<{ id: string; t?: Track }>;
  updated_at: string;
}

/** Pulls remote playlists and merges them into the on-device library (newest wins per id or name). */
export async function pullPlaylists(): Promise<SyncPlaylist[]> {
  const s = loadSession();
  if (!s) throw new Error('signed-out');
  const res = await authedFetch(`/rest/v1/playlists?select=id,name,items,updated_at&user_id=eq.${encodeURIComponent(s.user.id)}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const rows = (await res.json()) as RemoteRow[];
  const local = getSyncPlaylists();
  const merged = new Map<string, SyncPlaylist>();
  for (const p of local) merged.set(p.id, p);
  for (const r of rows) {
    const updatedAt = Date.parse(r.updated_at) || Date.now();
    const remote: SyncPlaylist = {
      id: r.id,
      name: r.name,
      trackIds: (r.items || []).map((i) => i.id),
      createdAt: updatedAt,
      updatedAt,
    };
    (r.items || []).forEach((i) => {
      if (i.t) store.cacheTrack(i.t);
    });
    const mine = merged.get(r.id) || local.find((p) => p.name === r.name);
    if (!mine || remote.updatedAt > mine.updatedAt) {
      merged.set(r.id, remote);
      await mergeRemotePlaylist(remote);
    }
  }
  const list = [...merged.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  store.setSync({ ...store.getState().sync, email: s.user.email, userId: s.user.id, lastSync: Date.now() });
  return list;
}

/** Pushes every local playlist to the signed-in account. */
export async function pushPlaylists(): Promise<void> {
  const s = loadSession();
  if (!s) throw new Error('signed-out');
  const playlists = getSyncPlaylists();
  const rows = playlists.map((p) => ({
    id: p.id,
    user_id: s.user.id,
    name: p.name,
    items: p.trackIds.map((id) => {
      const local = trackMap.get(id);
      return local ? { id } : { id, t: store.resolveTrack(id) };
    }),
    updated_at: new Date(p.updatedAt).toISOString(),
  }));
  if (rows.length) {
    const res = await authedFetch('/rest/v1/playlists?on_conflict=user_id,id', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(rows),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  }
  store.setSync({ ...store.getState().sync, email: s.user.email, userId: s.user.id, lastSync: Date.now() });
}
