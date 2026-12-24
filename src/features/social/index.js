// Public entry for the social area (features 66-73).
// Call createSocialArea() after createAccountArea() from the account area.

import { createLocalBackend, sanitizeTaste } from './core/backend-local.js';
import { createSupabaseBackend, commentFromRow, playlistFromRow, playlistToRow, profileFromRow, profileToRow } from './core/backend-supabase.js';
import { createIdentityProvider } from './core/identity.js';
import { createProfileService } from './core/profile.js';
import { createFollowService } from './core/follows.js';
import { createActivityService, isPlayingNow, NOW_PLAYING_WINDOW_MS } from './core/activity.js';
import {
  createPlaylistService,
  decodePlaylistCode,
  encodePlaylistCode,
  parseShareInput,
} from './core/playlists.js';
import {
  computeTasteMatch,
  createTasteService,
  emptySummary,
  summarizeTaste,
} from './core/taste.js';
import { createCommentService, MAX_COMMENTS_PER_MINUTE } from './core/comments.js';
import { buildStorySvg, escapeXml, renderStoryPng, shareStory, storyLink, wrapText } from './core/stories.js';
import { createLiveSession, generateRoomCode, normalizeRoomCode } from './core/live.js';
import {
  createBroadcastChannelTransport,
  createMemoryBus,
  createSupabaseRealtimeTransport,
} from './core/transports.js';
import { SocialError, validateCommentBody, validateHandle } from './core/records.js';
import { isTrackAllowed } from '../account/core/explicit.js';
export { createFriendsView } from './ui/friends-view.js';
export { createTogetherView, createSilentPlayer } from './ui/together-view.js';

export {
  createLocalBackend,
  createSupabaseBackend,
  createIdentityProvider,
  createProfileService,
  createFollowService,
  createActivityService,
  createPlaylistService,
  createTasteService,
  createCommentService,
  createLiveSession,
  createBroadcastChannelTransport,
  createMemoryBus,
  createSupabaseRealtimeTransport,
  buildStorySvg,
  renderStoryPng,
  shareStory,
  storyLink,
  encodePlaylistCode,
  decodePlaylistCode,
  parseShareInput,
  computeTasteMatch,
  summarizeTaste,
  emptySummary,
  sanitizeTaste,
  isPlayingNow,
  generateRoomCode,
  normalizeRoomCode,
  SocialError,
  validateHandle,
  validateCommentBody,
  profileFromRow,
  profileToRow,
  playlistFromRow,
  playlistToRow,
  commentFromRow,
  NOW_PLAYING_WINDOW_MS,
  MAX_COMMENTS_PER_MINUTE,
  wrapText,
  escapeXml,
};

/**
 * @param {Object} options
 * @param {ReturnType<typeof import('../account/index.js').createAccountArea>} options.accountArea
 * @param {any} [options.backend] Defaults to Supabase when accountArea has a client, else the local demo backend.
 * @param {Storage} [options.storage]
 * @param {() => string} [options.shareBase] Base URL for playlist links (no hash).
 * @param {() => number} [options.now]
 */
export function createSocialArea(options) {
  const accountArea = options.accountArea;
  const account = accountArea.account;
  const storage = options.storage || accountArea.storage;
  const now = options.now || (() => Date.now());
  const backend =
    options.backend ||
    (accountArea.supabase
      ? createSupabaseBackend({ client: accountArea.supabase, getAccessToken: account.getAccessToken, now })
      : createLocalBackend({ storage, now }));
  const identity = createIdentityProvider({ account, storage });

  const profile = createProfileService({ backend, identity, now });
  const follows = createFollowService({ backend, identity, storage });
  const activity = createActivityService({ backend, identity, account, now });
  const playlists = createPlaylistService({
    backend,
    identity,
    storage,
    library: accountArea.adapter,
    onLibraryChange: () => accountArea.sync?.markLocalChange(),
    now,
    shareBase: options.shareBase,
  });
  const taste = createTasteService({ backend, identity, account, storage, now });
  const comments = createCommentService({ backend, identity, storage, now });

  return { account, backend, identity, profile, follows, activity, playlists, taste, comments };
}

/**
 * Playback bridge for the shell: call onTrackStart(track) when a track
 * starts. It records taste and shares the track with friends only when the
 * profile opted in and the session is not private. It never throws.
 *
 * @param {{ activity: any, taste: any, account: any }} services
 */
export function createPlaybackBridge(services) {
  const { activity, taste, account } = services;
  return {
    /** @param {{ id: string, title?: string, artist?: string, licence?: string, explicit?: boolean }} track */
    async onTrackStart(track) {
      if (!track || typeof track.id !== 'string') return { shared: false, taste: false };
      if (account.isPrivateSession()) return { shared: false, taste: false, reason: 'private' };
      const [shared, recorded] = await Promise.allSettled([activity.publishPlayed(track), taste.recordPlay(track)]);
      return {
        shared: shared.status === 'fulfilled' && shared.value.shared === true,
        taste: recorded.status === 'fulfilled' && recorded.value.recorded === true,
      };
    },
    /**
     * True when the track passes the account's explicit filter.
     * @param {any} track
     */
    isAllowed(track) {
      return isTrackAllowed(track, account.getSettings().explicitFilter);
    },
  };
}
