// Supabase backend for the social area. Uses the anon key plus the signed-in
// user's access token. Every table is protected by row level security; the
// SQL lives in docs/social.md.

import { SocialError, sanitizeActivity, sanitizeComment, sanitizePlaylist, sanitizeProfile } from './records.js';
import { sanitizeTaste } from './backend-local.js';

const PROFILE_COLUMNS = 'id,handle,display_name,bio,accent,share_activity,share_taste,updated_at';
const PLAYLIST_COLUMNS =
  'id,owner_id,owner_name,title,description,track_ids,share_id,visibility,updated_at,deleted';
const COMMENT_COLUMNS = 'id,target_type,target_id,author_id,author_name,body,created_at,status';

/** @param {any} row */
export function profileFromRow(row) {
  return sanitizeProfile({
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    bio: row.bio || '',
    accent: row.accent || 'violet',
    shareActivity: row.share_activity === true,
    shareTaste: row.share_taste === true,
    updatedAt: row.updated_at ? Date.parse(row.updated_at) : 0,
  });
}

/** @param {any} profile */
export function profileToRow(profile) {
  return {
    id: profile.id,
    handle: profile.handle,
    display_name: profile.displayName,
    bio: profile.bio || '',
    accent: profile.accent || 'violet',
    share_activity: profile.shareActivity === true,
    share_taste: profile.shareTaste === true,
    updated_at: new Date(profile.updatedAt || Date.now()).toISOString(),
  };
}

/** @param {any} row */
export function playlistFromRow(row) {
  return sanitizePlaylist({
    id: row.id,
    ownerId: row.owner_id,
    ownerName: row.owner_name || '',
    title: row.title,
    description: row.description || '',
    trackIds: row.track_ids || [],
    shareId: row.share_id,
    visibility: row.visibility || 'link',
    updatedAt: row.updated_at ? Date.parse(row.updated_at) : 0,
    deleted: row.deleted === true,
  });
}

/** @param {any} playlist */
export function playlistToRow(playlist) {
  return {
    id: playlist.id,
    owner_id: playlist.ownerId,
    owner_name: playlist.ownerName || '',
    title: playlist.title,
    description: playlist.description || '',
    track_ids: playlist.trackIds || [],
    share_id: playlist.shareId,
    visibility: 'link',
    updated_at: new Date(playlist.updatedAt || Date.now()).toISOString(),
    deleted: playlist.deleted === true,
  };
}

/** @param {any} row */
export function commentFromRow(row) {
  return sanitizeComment({
    id: row.id,
    targetType: row.target_type,
    targetId: row.target_id,
    authorId: row.author_id,
    authorName: row.author_name,
    body: row.body,
    createdAt: row.created_at ? Date.parse(row.created_at) : 0,
    status: row.status || 'visible',
  });
}

/** @param {any} error */
function wrap(error) {
  if (error instanceof SocialError) return error;
  const status = error && typeof error.status === 'number' ? error.status : 0;
  const message = String((error && error.message) || '');
  if (status === 0) return new SocialError('network', 'No connection to Lumen.');
  if (status === 401 || status === 403) return new SocialError('auth-required', 'Sign in to continue.');
  if (status === 409 || /duplicate|unique/i.test(message)) {
    return new SocialError(/handle/i.test(message) ? 'handle-taken' : 'conflict', message);
  }
  return new SocialError('backend', message || 'Request failed.');
}

/**
 * @param {{ client: ReturnType<typeof import('../../account/core/supabase.js').createSupabaseClient>, getAccessToken: () => Promise<string | null>, now?: () => number }} options
 */
export function createSupabaseBackend(options) {
  const client = options.client;
  const getAccessToken = options.getAccessToken;
  const now = options.now || (() => Date.now());

  async function token() {
    try {
      return await getAccessToken();
    } catch {
      return null;
    }
  }

  async function requireUserId() {
    const accessToken = await token();
    if (!accessToken) throw new SocialError('auth-required', 'Sign in to continue.');
    const user = await client.getUser(accessToken);
    if (!user || !user.id) throw new SocialError('auth-required', 'Sign in to continue.');
    return { userId: String(user.id), accessToken };
  }

  return {
    kind: 'supabase',
    /** Supabase Realtime is not wired for table changes. */
    /** @param {(table: string) => void} _listener */
    onChange(_listener) {
      return () => {};
    },
    close() {},

    /** @param {string} query */
    async searchProfiles(query) {
      const q = String(query || '')
        .trim()
        .replace(/[,()*%\\"]/g, ' ')
        .slice(0, 40);
      try {
        const params = q
          ? { select: PROFILE_COLUMNS, or: `(handle.ilike.*${q}*,display_name.ilike.*${q}*)`, limit: '20' }
          : { select: PROFILE_COLUMNS, order: 'handle.asc', limit: '20' };
        const rows = await client.select('lumen_profiles', params, { accessToken: await token() });
        return (rows || []).map(profileFromRow).filter(Boolean);
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId */
    async getProfile(userId) {
      try {
        const rows = await client.select('lumen_profiles', { id: `eq.${userId}`, select: PROFILE_COLUMNS, limit: '1' }, { accessToken: await token() });
        return rows && rows[0] ? profileFromRow(rows[0]) : null;
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {any} profile */
    async putProfile(profile) {
      const clean = sanitizeProfile({ ...profile, updatedAt: profile.updatedAt || now() });
      if (!clean) throw new SocialError('invalid-profile', 'Profile is not valid.');
      try {
        const rows = await client.upsert('lumen_profiles', profileToRow(clean), { accessToken: await token(), onConflict: 'id' });
        return rows && rows[0] ? profileFromRow(rows[0]) : clean;
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId */
    async listFollowing(userId) {
      try {
        const rows = await client.select('lumen_follows', { follower_id: `eq.${userId}`, select: 'followee_id' }, { accessToken: await token() });
        return (rows || []).map((/** @type {any} */ r) => String(r.followee_id));
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {string} targetId */
    async follow(userId, targetId) {
      if (userId === targetId) throw new SocialError('self-follow', 'You cannot follow yourself.');
      try {
        await client.upsert(
          'lumen_follows',
          { follower_id: userId, followee_id: targetId },
          { accessToken: await token(), onConflict: 'follower_id,followee_id', ignoreDuplicates: true },
        );
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {string} targetId */
    async unfollow(userId, targetId) {
      try {
        await client.remove('lumen_follows', { follower_id: `eq.${userId}`, followee_id: `eq.${targetId}` }, { accessToken: await token() });
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId */
    async listFollowers(userId) {
      try {
        const rows = await client.select('lumen_follows', { followee_id: `eq.${userId}`, select: 'follower_id' }, { accessToken: await token() });
        return (rows || []).map((/** @type {any} */ r) => String(r.follower_id));
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {any} activity */
    async putActivity(userId, activity) {
      try {
        const accessToken = await token();
        if (activity == null) {
          await client.remove('lumen_activity', { user_id: `eq.${userId}` }, { accessToken });
          return;
        }
        const clean = sanitizeActivity({ ...activity, userId });
        if (!clean) throw new SocialError('invalid-activity', 'Activity is not valid.');
        await client.upsert(
          'lumen_activity',
          { user_id: userId, track: clean.track, played_at: new Date(clean.playedAt || now()).toISOString() },
          { accessToken, onConflict: 'user_id' },
        );
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string[]} userIds */
    async getActivities(userIds) {
      if (!userIds || userIds.length === 0) return [];
      try {
        const list = userIds.map((id) => `"${id.replace(/"/g, '')}"`).join(',');
        const rows = await client.select(
          'lumen_activity',
          { user_id: `in.(${list})`, select: 'user_id,track,played_at' },
          { accessToken: await token() },
        );
        return (rows || [])
          .map((/** @type {any} */ r) => sanitizeActivity({ userId: r.user_id, track: r.track, playedAt: r.played_at ? Date.parse(r.played_at) : 0 }))
          .filter(Boolean);
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} ownerId */
    async listPlaylists(ownerId) {
      try {
        const rows = await client.select(
          'lumen_playlists',
          { owner_id: `eq.${ownerId}`, deleted: 'eq.false', select: PLAYLIST_COLUMNS, order: 'updated_at.desc' },
          { accessToken: await token() },
        );
        return (rows || []).map(playlistFromRow).filter(Boolean);
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {any} playlist */
    async putPlaylist(playlist) {
      const clean = sanitizePlaylist(playlist);
      if (!clean) throw new SocialError('invalid-playlist', 'Playlist is not valid.');
      try {
        const rows = await client.upsert('lumen_playlists', playlistToRow(clean), {
          accessToken: await token(),
          onConflict: 'id',
        });
        return rows && rows[0] ? playlistFromRow(rows[0]) : clean;
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} shareId */
    async getPlaylistByShareId(shareId) {
      try {
        const rows = await client.select(
          'lumen_playlists',
          { share_id: `eq.${shareId}`, deleted: 'eq.false', select: PLAYLIST_COLUMNS, limit: '1' },
          { accessToken: await token() },
        );
        return rows && rows[0] ? playlistFromRow(rows[0]) : null;
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {{ type: 'track' | 'playlist', id: string }} target */
    async listComments(target) {
      try {
        const rows = await client.select(
          'lumen_comments',
          {
            target_type: `eq.${target.type}`,
            target_id: `eq.${target.id}`,
            status: 'eq.visible',
            select: COMMENT_COLUMNS,
            order: 'created_at.asc',
            limit: '100',
          },
          { accessToken: await token() },
        );
        return (rows || []).map(commentFromRow).filter(Boolean);
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {any} comment */
    async addComment(comment) {
      const clean = sanitizeComment(comment);
      if (!clean) throw new SocialError('invalid-comment', 'Comment is not valid.');
      try {
        const rows = await client.insert(
          'lumen_comments',
          {
            id: clean.id,
            target_type: clean.targetType,
            target_id: clean.targetId,
            author_id: clean.authorId,
            author_name: clean.authorName,
            body: clean.body,
          },
          { accessToken: await token() },
        );
        return rows && rows[0] ? commentFromRow(rows[0]) : clean;
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {string} commentId */
    async deleteComment(userId, commentId) {
      try {
        await client.remove('lumen_comments', { id: `eq.${commentId}`, author_id: `eq.${userId}` }, { accessToken: await token() });
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {string} commentId @param {string} reason */
    async reportComment(userId, commentId, reason) {
      try {
        // Report rows are not readable by clients, so ask for no representation.
        await client.request('/rest/v1/lumen_comment_reports', {
          method: 'POST',
          body: { comment_id: commentId, reporter_id: userId, reason: String(reason || '').slice(0, 200) },
          accessToken: await token(),
          prefer: 'return=minimal',
        });
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId @param {any} summary */
    async putTaste(userId, summary) {
      try {
        await client.upsert(
          'lumen_taste',
          { user_id: userId, summary: sanitizeTaste(summary), updated_at: new Date(now()).toISOString() },
          { accessToken: await token(), onConflict: 'user_id' },
        );
      } catch (error) {
        throw wrap(error);
      }
    },

    /** @param {string} userId */
    async getTaste(userId) {
      try {
        const rows = await client.select('lumen_taste', { user_id: `eq.${userId}`, select: 'summary', limit: '1' }, { accessToken: await token() });
        return rows && rows[0] ? sanitizeTaste(rows[0].summary) : null;
      } catch (error) {
        throw wrap(error);
      }
    },
  };
}
