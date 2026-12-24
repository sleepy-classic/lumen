// "See what friends play" (feature 68).
// Rules: sharing is OFF by default. Nothing is published unless the signed-in
// profile has shareActivity === true, the session is not private and the
// listener is signed in. Turning sharing off removes the shared track.

/**
 * @param {{ backend: any, identity: { current: () => { id: string, displayName: string, isGuest: boolean } }, account: { isPrivateSession: () => boolean }, now?: () => number }} options
 */
export function createActivityService(options) {
  const backend = options.backend;
  const identity = options.identity;
  const account = options.account;
  const now = options.now || (() => Date.now());

  /**
   * @param {any} track
   * @returns {Promise<{ shared: boolean, reason?: string }>}
   */
  async function publishPlayed(track) {
    const me = identity.current();
    if (me.isGuest) return { shared: false, reason: 'guest' };
    if (account.isPrivateSession()) return { shared: false, reason: 'private' };
    if (!track || typeof track.id !== 'string' || track.id === '') return { shared: false, reason: 'invalid-track' };
    const profile = await backend.getProfile(me.id);
    if (!profile || profile.shareActivity !== true) return { shared: false, reason: 'off' };
    await backend.putActivity(me.id, {
      track: {
        id: track.id,
        title: String(track.title || ''),
        artist: String(track.artist || ''),
        licence: String(track.licence || ''),
      },
      playedAt: now(),
    });
    return { shared: true };
  }

  return {
    publishPlayed,

    /** Remove the shared track for the current identity. */
    async clear() {
      const me = identity.current();
      if (me.isGuest) return;
      await backend.putActivity(me.id, null);
    },

    /**
     * Call when settings change. A private session removes the shared track.
     * @param {boolean} privateOn
     */
    async syncWithPrivacy(privateOn) {
      if (privateOn) await this.clear();
    },

    /**
     * Feed of tracks that friends chose to share. Only people I follow who
     * have shareActivity on are included. Newest first.
     */
    async feed() {
      const me = identity.current();
      const following = await backend.listFollowing(me.id);
      if (following.length === 0) return [];
      const profiles = await Promise.all(following.map((/** @type {string} */ id) => backend.getProfile(id).catch(() => null)));
      const sharing = profiles.filter((profile) => profile && profile.shareActivity === true);
      if (sharing.length === 0) return [];
      const activities = await backend.getActivities(sharing.map((/** @type {any} */ p) => p.id));
      const byId = new Map(sharing.map((/** @type {any} */ p) => [p.id, p]));
      return activities
        .filter((/** @type {any} */ activity) => byId.has(activity.userId))
        .map((/** @type {any} */ activity) => {
          const profile = byId.get(activity.userId);
          return {
            userId: activity.userId,
            displayName: profile.displayName,
            handle: profile.handle,
            accent: profile.accent,
            track: activity.track,
            playedAt: activity.playedAt,
          };
        })
        .sort((/** @type {any} */ a, /** @type {any} */ b) => b.playedAt - a.playedAt);
    },
  };
}

/** A track started within this window counts as "playing now". */
export const NOW_PLAYING_WINDOW_MS = 10 * 60 * 1000;

/**
 * @param {number} playedAt
 * @param {number} now
 */
export function isPlayingNow(playedAt, now) {
  return now - playedAt >= 0 && now - playedAt <= NOW_PLAYING_WINDOW_MS;
}
