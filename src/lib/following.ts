import { useSyncExternalStore } from 'react';

/* Artist follows and release-alert preferences, stored on this device only.
   There is no free release feed or concert-data source: Lumen never invents
   release dates, concert dates or alerts. Release alerts are a saved wish,
   not a delivery promise. */

export interface FollowedArtist {
  slug: string;
  name: string;
  followedAt: number;
  releaseAlert: boolean;
}

interface FollowState {
  version: 1;
  artists: Record<string, FollowedArtist>;
}

const KEY = 'lumen.following.v1';
const listeners = new Set<() => void>();
let state: FollowState = load();
let version = 0;

function load(): FollowState {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FollowState>;
      const artists: Record<string, FollowedArtist> = {};
      if (parsed.artists && typeof parsed.artists === 'object') {
        for (const [slug, value] of Object.entries(parsed.artists)) {
          if (!value || typeof value !== 'object') continue;
          const v = value as Partial<FollowedArtist>;
          if (typeof v.name !== 'string' || !v.name.trim()) continue;
          artists[slug] = {
            slug,
            name: v.name.trim(),
            followedAt: typeof v.followedAt === 'number' && Number.isFinite(v.followedAt) ? v.followedAt : Date.now(),
            releaseAlert: v.releaseAlert === true,
          };
        }
      }
      return { version: 1, artists };
    }
  } catch {
    /* corrupted or blocked storage: start with no follows */
  }
  return { version: 1, artists: {} };
}

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* storage full or blocked: keep follows in memory */
  }
}

function emit(): void {
  version += 1;
  save();
  listeners.forEach((listener) => listener());
}

export function subscribeFollowing(callback: () => void): () => void {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}

export function useFollowingVersion(): number {
  return useSyncExternalStore(
    subscribeFollowing,
    () => version,
    () => version,
  );
}

export function getFollowingVersion(): number {
  return version;
}

export function getFollowedArtists(): FollowedArtist[] {
  return Object.values(state.artists).sort((a, b) => b.followedAt - a.followedAt);
}

export function isFollowing(slug: string): boolean {
  return Boolean(state.artists[slug]);
}

export function getFollowedArtist(slug: string): FollowedArtist | undefined {
  return state.artists[slug];
}

export function followArtist(slug: string, name: string): FollowedArtist {
  const existing = state.artists[slug];
  const clean = name.trim() || existing?.name || slug;
  if (existing && existing.name === clean) return existing;
  const next: FollowedArtist = {
    slug,
    name: clean,
    followedAt: existing?.followedAt ?? Date.now(),
    releaseAlert: existing?.releaseAlert ?? false,
  };
  state = { ...state, artists: { ...state.artists, [slug]: next } };
  emit();
  return next;
}

export function unfollowArtist(slug: string): void {
  if (!state.artists[slug]) return;
  const artists = { ...state.artists };
  delete artists[slug];
  state = { ...state, artists };
  emit();
}

export function setReleaseAlert(slug: string, on: boolean): void {
  const existing = state.artists[slug];
  if (!existing || existing.releaseAlert === on) return;
  state = {
    ...state,
    artists: { ...state.artists, [slug]: { ...existing, releaseAlert: on } },
  };
  emit();
}
