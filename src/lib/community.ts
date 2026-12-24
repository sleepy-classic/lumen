/* Lazy account + social wiring. Loaded on the first track start, on the
   Community page, or on a #/playlist/ or #/story/ link. It never blocks
   playback and guest mode stays the default. */
import '../features/account/ui/account.css';
import '../features/social/ui/social.css';
import '../styles/community.css';
import * as store from './store';
import { tracks as catalogTracks } from './catalog';
import { SUPABASE_CONFIG, supabaseConfigured } from './supabase-config';
import { withBase } from './router';
import { registerPlaybackBridge, type PlaybackBridgeLike } from './playback-gate';
import { subscribeLibrary } from './library';
import { createShellLibraryAdapter } from './sync-adapter';

export interface CommunityRuntime {
  area: any;
  social: any;
  bridge: PlaybackBridgeLike;
  syncAdapter: { read: () => any; write: (snapshot: any) => Promise<boolean> | boolean; isApplying: () => boolean };
  syncConfigured: boolean;
  makeTransport: (code: string) => any;
  catalog: Array<{ id: string; title: string; artist: string; album: string; licence: string; explicit?: boolean }>;
}

let runtimePromise: Promise<CommunityRuntime> | null = null;
let runtime: CommunityRuntime | null = null;

async function initCommunity(): Promise<CommunityRuntime> {
  const accountMod = await import('../features/account/index.js');
  const socialMod = await import('../features/social/index.js');

  let supabase: { url: string; anonKey: string } | null = null;
  if (SUPABASE_CONFIG) {
    try {
      accountMod.assertPublicKey(SUPABASE_CONFIG.anonKey);
      supabase = SUPABASE_CONFIG;
    } catch {
      /* A non-public key is refused; the app stays in guest mode. */
      supabase = null;
    }
  }

  /* The shell library itself is the sync snapshot: playlists, likes and tombstones. */
  const syncAdapter = createShellLibraryAdapter();
  const area = accountMod.createAccountArea({ supabase, adapter: syncAdapter });
  await area.account.init();

  /* Local library edits schedule a sync only while signed in. Sync applies are ignored. */
  subscribeLibrary(() => {
    if (syncAdapter.isApplying()) return;
    if (!area.account.isGuest()) area.sync.markLocalChange();
  });

  /* The shell language is the source of truth when the area first opens. */
  const shellLang = store.getState().settings.lang;
  if (area.account.getSettings().language !== shellLang) area.setLanguage(shellLang);

  const social = socialMod.createSocialArea({
    accountArea: area,
    /* Always share the app root (base path on Pages) so links open the shared route on any page. */
    shareBase: () => `${window.location.origin}${withBase('/')}`,
  });
  const bridge = socialMod.createPlaybackBridge({
    activity: social.activity,
    taste: social.taste,
    account: area.account,
  }) as PlaybackBridgeLike;
  /* Hand the real bridge to the player gate so onTrackStart / isAllowed run in the shell player. */
  registerPlaybackBridge(bridge);

  /* Private session clears the shared "last played" track; playback is not touched. */
  let privateOn = area.account.getSettings().privateSession === true;
  if (privateOn) void Promise.resolve(social.activity.syncWithPrivacy(true)).catch(() => {});
  area.account.onChange((state: any) => {
    const nextPrivate = state.settings.privateSession === true;
    if (nextPrivate && !privateOn) void Promise.resolve(social.activity.syncWithPrivacy(true)).catch(() => {});
    privateOn = nextPrivate;
    const nextLang = state.settings.language === 'de' ? 'de' : 'en';
    if (store.getState().settings.lang !== nextLang) store.setSettings({ lang: nextLang });
  });
  store.subscribe(() => {
    const nextLang = store.getState().settings.lang;
    if (area.account.getSettings().language !== nextLang) area.setLanguage(nextLang);
  });

  let realtime: any = null;
  const makeTransport = (code: string) => {
    if (area.supabase && SUPABASE_CONFIG) {
      if (!realtime) realtime = accountMod.createRealtime({ url: SUPABASE_CONFIG.url, anonKey: SUPABASE_CONFIG.anonKey });
      return socialMod.createSupabaseRealtimeTransport(realtime, `room:${code}`, {
        accessToken: area.account.getSession()?.accessToken,
        key: social.identity.current().id,
      });
    }
    return socialMod.createBroadcastChannelTransport(`lumen.room.${code}`);
  };

  const seen = new Map<string, { id: string; title: string; artist: string; album: string; licence: string; explicit?: boolean }>();
  for (const track of [...catalogTracks, ...store.allCachedTracks()]) {
    if (seen.has(track.id)) continue;
    const flags = track as unknown as { explicit?: boolean; contentRating?: string };
    seen.set(track.id, {
      id: track.id,
      title: track.title,
      artist: track.artist,
      album: track.album,
      licence: track.license.code,
      ...(flags.explicit === true || flags.contentRating === 'explicit' ? { explicit: true } : {}),
    });
  }

  const built: CommunityRuntime = {
    area,
    social,
    bridge,
    syncAdapter,
    syncConfigured: area.supabase !== null,
    makeTransport,
    catalog: [...seen.values()],
  };
  runtime = built;

  if (typeof window !== 'undefined') {
    const w = window as unknown as { __lumen?: Record<string, unknown> };
    if (!w.__lumen) w.__lumen = {};
    w.__lumen.community = { ensure: ensureCommunity, current: () => runtime };
  }
  return built;
}

export function ensureCommunity(): Promise<CommunityRuntime> {
  if (runtime) return Promise.resolve(runtime);
  if (!runtimePromise) {
    runtimePromise = initCommunity().catch((error) => {
      runtimePromise = null;
      throw error;
    });
  }
  return runtimePromise;
}

export function ensureCommunityBridge(): Promise<PlaybackBridgeLike> {
  return ensureCommunity().then((r) => r.bridge);
}

export function communitySyncConfigured(): boolean {
  return supabaseConfigured();
}

/** True when the client's single Supabase config value is set. */
export function communityHasBackend(): boolean {
  return runtime ? runtime.syncConfigured : supabaseConfigured();
}
