// Friends view (features 66, 67, 68, 73): my profile, sharing switch, find
// and follow people, the friend feed, and taste match.

import { formatRelative } from '../../account/core/i18n.js';
import { escapeHtml, icon, replaceHtml, switchButton } from '../../account/ui/dom.js';
import { isPlayingNow } from '../core/activity.js';
import { computeTasteMatch } from '../core/taste.js';

const PROFILE_ERROR_KEYS = {
  'invalid-handle': 'profile.invalidHandle',
  'invalid-name': 'profile.invalidName',
  'invalid-bio': 'profile.invalidBio',
  'handle-taken': 'profile.handleTaken',
};

/**
 * @param {{ area: any, social: any, i18n: any, demo?: { createDemoFriend?: () => Promise<void> } }} ctx
 */
export function createFriendsView(ctx) {
  const { social, i18n } = ctx;
  const account = social.account || ctx.area.account;
  /** @type {(key: string, vars?: any) => string} */
  const t = (key, vars) => i18n.t(key, vars);
  const ui = {
    handle: '',
    displayName: '',
    bio: '',
    fieldsFor: '',
    profileErrorKey: '',
    profileNoticeKey: '',
    searchQuery: '',
    searchResults: /** @type {any[] | null} */ (null),
    findMessageKey: '',
    activityMessageKey: '',
    tasteMessageKey: '',
    demoMessageKey: '',
    busy: false,
  };
  /** @type {any} */
  const data = {
    loaded: false,
    myProfile: null,
    following: [],
    followingIds: new Set(),
    feed: [],
    taste: { topArtists: [], topTracks: [], plays: 0 },
    friends: [],
  };
  /** @type {HTMLElement | null} */
  let root = null;
  /** @type {Array<() => void>} */
  let unsubs = [];
  /** @type {ReturnType<typeof setTimeout> | null} */
  let reloadTimer = null;
  let reloadSeq = 0;

  /** @param {any} profile @param {boolean} [force] */
  function loadFields(profile, force = false) {
    const identity = social.identity.current();
    if (!force && ui.fieldsFor === identity.id) return;
    ui.fieldsFor = identity.id;
    ui.handle = profile?.handle || '';
    ui.displayName = profile?.displayName || (identity.isGuest ? '' : identity.displayName);
    ui.bio = profile?.bio || '';
    ui.profileErrorKey = '';
    ui.profileNoticeKey = '';
    ui.activityMessageKey = '';
    ui.tasteMessageKey = '';
  }

  async function reload() {
    const seq = ++reloadSeq;
    try {
      const myProfile = await social.profile.getMine();
      const following = await social.follows.listProfiles();
      const feed = await social.activity.feed();
      const ownTaste = social.taste.summary();
      /** @type {any[]} */
      const friends = [];
      for (const friend of following) {
        let friendTaste = null;
        if (friend.shareTaste === true) {
          try {
            friendTaste = await social.taste.friendTaste(friend.id);
          } catch {
            friendTaste = null;
          }
        }
        friends.push({ profile: friend, taste: friendTaste });
      }
      if (seq !== reloadSeq) return;
      data.myProfile = myProfile;
      data.following = following;
      data.followingIds = new Set(following.map((/** @type {any} */ p) => p.id));
      data.feed = feed;
      data.taste = ownTaste;
      data.friends = friends;
      data.loaded = true;
      loadFields(myProfile);
      render();
    } catch (error) {
      if (seq !== reloadSeq) return;
      data.loaded = true;
      render();
    }
  }

  function scheduleReload() {
    if (reloadTimer) clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      reloadTimer = null;
      void reload();
    }, 150);
  }

  /** @param {any} profile */
  function avatar(profile) {
    // (profile: { displayName?: string, handle?: string, accent?: string })
    const initial = escapeHtml(String(profile.displayName || profile.handle || '?').trim().charAt(0).toUpperCase() || '?');
    return `<span class="lm-avatar lm-accent-${escapeHtml(profile.accent || 'violet')}" aria-hidden="true">${initial}</span>`;
  }

  function render() {
    if (!root) return;
    const state = account.getState();
    const locale = i18n.getLocale();
    const myProfile = data.myProfile;
    const shareActivity = myProfile?.shareActivity === true;
    const shareTaste = myProfile?.shareTaste === true;
    const isPrivate = state.settings.privateSession;
    const now = Date.now();

    const activityStatus = !myProfile
      ? t('friends.activity.needProfile')
      : isPrivate
        ? t('friends.activity.paused')
        : shareActivity
          ? t('friends.activity.on')
          : t('friends.activity.off');

    const searchResults = data.searchResults
      ? data.searchResults.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('friends.find.empty'))}</p>`
        : `<ul class="lm-list">${data.searchResults
            .map((/** @type {any} */ profile) => {
              const following = data.followingIds.has(profile.id) || profile.id === social.identity.current().id;
              const isMe = profile.id === social.identity.current().id;
              return `<li class="lm-row">
                  ${avatar(profile)}
                  <span class="lm-row-label lm-row-label-block">
                    <strong>${escapeHtml(profile.displayName)}${isMe ? ` <span class="lm-pill">${escapeHtml(t('common.you'))}</span>` : ''}</strong>
                    <span class="lm-hint">@${escapeHtml(profile.handle)}</span>
                  </span>
                  ${isMe
                    ? ''
                    : following
                      ? `<button type="button" class="lm-btn lm-btn-ghost" data-action="unfollow" data-id="${escapeHtml(profile.id)}" data-focus="unfollow-${escapeHtml(profile.id)}">${escapeHtml(t('friends.unfollow'))}</button>`
                      : `<button type="button" class="lm-btn lm-btn-primary" data-action="follow" data-id="${escapeHtml(profile.id)}" data-focus="follow-${escapeHtml(profile.id)}">${escapeHtml(t('friends.follow'))}</button>`}
                </li>`;
            })
            .join('')}</ul>`
      : '';

    const followingList =
      data.following.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('friends.list.empty'))}</p>`
        : `<ul class="lm-list">${data.following
            .map(
              (/** @type {any} */ profile) => `<li class="lm-row">
                ${avatar(profile)}
                <span class="lm-row-label lm-row-label-block">
                  <strong>${escapeHtml(profile.displayName)}</strong>
                  <span class="lm-hint">@${escapeHtml(profile.handle)}</span>
                </span>
                <button type="button" class="lm-btn lm-btn-ghost" data-action="unfollow" data-id="${escapeHtml(profile.id)}" data-focus="following-unfollow-${escapeHtml(profile.id)}">${escapeHtml(t('friends.unfollow'))}</button>
              </li>`,
            )
            .join('')}</ul>`;

    const feedList =
      data.feed.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('friends.feed.empty'))}</p>`
        : `<ul class="lm-list">${data.feed
            .map((/** @type {any} */ item) => {
              const when = isPlayingNow(item.playedAt, now)
                ? t('common.playingNow')
                : t('common.playedAgo', { time: formatRelative(item.playedAt, now, locale) });
              return `<li class="lm-row lm-row-top">
                  ${avatar(item)}
                  <span class="lm-row-label lm-row-label-block">
                    <span class="lm-feed-meta"><strong>${escapeHtml(item.displayName)}</strong><span class="lm-pill ${isPlayingNow(item.playedAt, now) ? 'lm-pill-live' : ''}">${escapeHtml(when)}</span></span>
                    <strong class="lm-track-title">${escapeHtml(item.track.title || t('common.track'))}</strong>
                    <span class="lm-hint">${escapeHtml(item.track.artist)}${item.track.licence ? ` · ${escapeHtml(item.track.licence)}` : ''}</span>
                  </span>
                </li>`;
            })
            .join('')}</ul>`;

    const topArtists =
      data.taste.topArtists.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('friends.taste.noneYet'))}</p>`
        : `<ul class="lm-chips">${data.taste.topArtists
            .map((/** @type {any} */ artist) => `<li class="lm-chip">${escapeHtml(artist.name)} <span class="lm-chip-count">${artist.count}</span></li>`)
            .join('')}</ul>`;

    const tasteFriends = data.friends.length === 0
      ? `<p class="lm-empty">${escapeHtml(t('friends.taste.empty'))}</p>`
      : `<ul class="lm-list">${data.friends
          .map((/** @type {any} */ entry) => {
            const profile = entry.profile;
            let detail = '';
            if (profile.shareTaste !== true) {
              detail = `<p class="lm-hint">${escapeHtml(t('friends.taste.notShared'))}</p>`;
            } else if (!entry.taste || entry.taste.plays === 0) {
              detail = `<p class="lm-hint">${escapeHtml(t('friends.taste.low'))}</p>`;
            } else if (data.taste.plays === 0) {
              detail = `<p class="lm-hint">${escapeHtml(t('friends.taste.noneYet'))}</p>`;
            } else {
              const match = computeTasteMatch(data.taste, entry.taste);
              detail = `<div class="lm-match">
                  <span class="lm-match-score">${escapeHtml(t('friends.taste.score', { score: match.score }))}</span>
                  <span class="lm-hint">${escapeHtml(match.sharedArtists.length ? t('friends.taste.sharedArtists', { list: match.sharedArtists.join(', ') }) : t('friends.taste.noShared'))}</span>
                  ${match.confidence === 'low' ? `<span class="lm-hint">${escapeHtml(t('friends.taste.low'))}</span>` : ''}
                </div>`;
            }
            return `<li class="lm-row lm-row-top">
                ${avatar(profile)}
                <span class="lm-row-label lm-row-label-block">
                  <span class="lm-feed-meta"><strong>${escapeHtml(profile.displayName)}</strong><span class="lm-hint">@${escapeHtml(profile.handle)}</span></span>
                  ${detail}
                </span>
              </li>`;
          })
          .join('')}</ul>`;

    const demoCard = ctx.demo && ctx.demo.createDemoFriend
      ? `<section class="lm-card lm-glass lm-span lm-demo-card" aria-labelledby="lm-demo-title">
          <h2 class="lm-card-title" id="lm-demo-title">${icon('info')}<span>${escapeHtml(t('nav.demo'))}</span></h2>
          <p class="lm-hint">${escapeHtml(t('together.demoNote'))}</p>
          <button type="button" class="lm-btn lm-btn-ghost" data-action="demo-friend" data-focus="demo-friend">${icon('plus', 18)}<span>${escapeHtml(t('demo.createFriend'))}</span></button>
          ${ui.demoMessageKey ? `<p class="lm-status lm-status-info" role="status">${icon('check', 16)}<span>${escapeHtml(t(ui.demoMessageKey))}</span></p>` : ''}
        </section>`
      : '';

    replaceHtml(
      root,
      `<div class="lm-view">
        <header class="lm-view-head">
          <p class="lm-kicker">LUMEN</p>
          <h1>${escapeHtml(t('friends.heading'))}</h1>
        </header>
        <div class="lm-cards">
          <section class="lm-card lm-glass" aria-labelledby="lm-myprofile-title">
            <h2 class="lm-card-title" id="lm-myprofile-title">${icon('account')}<span>${escapeHtml(t('profile.heading'))}</span></h2>
            <p class="lm-note">${icon(state.isGuest ? 'lock' : 'globe', 16)}<span>${escapeHtml(t(state.isGuest ? 'friends.profile.guestNote' : 'friends.profile.accountNote'))}</span></p>
            ${myProfile
              ? `<div class="lm-profile-chip">${avatar(myProfile)}<span class="lm-row-label lm-row-label-block"><strong>${escapeHtml(myProfile.displayName)}</strong><span class="lm-hint">@${escapeHtml(myProfile.handle)}${myProfile.bio ? ` · ${escapeHtml(myProfile.bio)}` : ''}</span></span></div>`
              : ''}
            <form data-form="profile" novalidate class="lm-stack">
              <label class="lm-field">
                <span class="lm-label">${escapeHtml(t('profile.handle'))}</span>
                <input class="lm-input" type="text" name="handle" maxlength="20" autocapitalize="none" autocomplete="username" spellcheck="false" data-field="handle" data-focus="profile-handle" value="${escapeHtml(ui.handle)}" />
                <span class="lm-hint">${escapeHtml(t('profile.handleHint'))}</span>
              </label>
              <label class="lm-field">
                <span class="lm-label">${escapeHtml(t('profile.displayName'))}</span>
                <input class="lm-input" type="text" name="displayName" maxlength="40" autocomplete="nickname" data-field="displayName" data-focus="profile-display" value="${escapeHtml(ui.displayName)}" />
              </label>
              <label class="lm-field">
                <span class="lm-label">${escapeHtml(t('profile.bio'))}</span>
                <input class="lm-input" type="text" name="bio" maxlength="120" data-field="bio" data-focus="profile-bio" value="${escapeHtml(ui.bio)}" />
              </label>
              ${ui.profileErrorKey ? `<p class="lm-status lm-status-error" role="alert">${icon('info', 16)}<span>${escapeHtml(t(ui.profileErrorKey))}</span></p>` : ''}
              ${ui.profileNoticeKey ? `<p class="lm-status lm-status-ok" role="status">${icon('check', 16)}<span>${escapeHtml(t(ui.profileNoticeKey))}</span></p>` : ''}
              <button type="submit" class="lm-btn lm-btn-primary" data-focus="profile-save" ${ui.busy ? 'disabled' : ''}>${escapeHtml(t('profile.save'))}</button>
            </form>
          </section>

          <section class="lm-card lm-glass" aria-labelledby="lm-share-title">
            <h2 class="lm-card-title" id="lm-share-title">${icon('eye')}<span>${escapeHtml(t('friends.activity.heading'))}</span></h2>
            <div class="lm-row lm-row-switch">
              <span class="lm-row-label">${escapeHtml(t('friends.activity.label'))}</span>
              ${switchButton(shareActivity, 'share-activity', t('friends.activity.label'), 'data-focus="share-activity"')}
            </div>
            <p class="lm-status lm-status-${shareActivity && !isPrivate ? 'ok' : isPrivate ? 'info' : 'info'}" role="status">${icon(isPrivate ? 'lock' : shareActivity ? 'eye' : 'eyeOff', 16)}<span>${escapeHtml(activityStatus)}</span></p>
            <p class="lm-hint">${escapeHtml(t('friends.activity.note'))}</p>
            ${isPrivate ? `<p class="lm-note">${icon('lock', 16)}<span>${escapeHtml(t('settings.privateOn'))}</span></p>` : ''}
          </section>

          <section class="lm-card lm-glass" aria-labelledby="lm-find-title">
            <h2 class="lm-card-title" id="lm-find-title">${icon('search')}<span>${escapeHtml(t('friends.find.heading'))}</span></h2>
            ${state.isGuest && social.backend.kind === 'supabase' ? `<p class="lm-note">${icon('lock', 16)}<span>${escapeHtml(t('friends.find.signin'))}</span></p>` : ''}
            <form data-form="search" class="lm-inline-form" role="search">
              <input class="lm-input" type="search" name="query" autocomplete="off" data-field="search" data-focus="friend-search" placeholder="${escapeHtml(t('friends.find.placeholder'))}" aria-label="${escapeHtml(t('friends.find.placeholder'))}" value="${escapeHtml(ui.searchQuery)}" />
              <button type="submit" class="lm-btn lm-btn-primary" data-focus="friend-search-submit">${icon('search', 18)}<span>${escapeHtml(t('friends.find.button'))}</span></button>
            </form>
            ${ui.findMessageKey ? `<p class="lm-status lm-status-error" role="alert">${icon('info', 16)}<span>${escapeHtml(t(ui.findMessageKey))}</span></p>` : ''}
            ${searchResults}
          </section>

          <section class="lm-card lm-glass" aria-labelledby="lm-following-title">
            <h2 class="lm-card-title" id="lm-following-title">${icon('friends')}<span>${escapeHtml(t('friends.list.heading'))}</span></h2>
            ${followingList}
          </section>

          <section class="lm-card lm-glass lm-span" aria-labelledby="lm-feed-title">
            <div class="lm-card-head">
              <h2 class="lm-card-title" id="lm-feed-title">${icon('together')}<span>${escapeHtml(t('friends.feed.heading'))}</span></h2>
              <button type="button" class="lm-btn lm-btn-ghost lm-btn-sm" data-action="refresh" data-focus="refresh-feed">${icon('refresh', 18)}<span>${escapeHtml(t('friends.refresh'))}</span></button>
            </div>
            <p class="lm-note">${icon('shield', 16)}<span>${escapeHtml(t('friends.feed.note'))}</span></p>
            ${feedList}
          </section>

          <section class="lm-card lm-glass lm-span" aria-labelledby="lm-taste-title">
            <h2 class="lm-card-title" id="lm-taste-title">${icon('heart')}<span>${escapeHtml(t('friends.taste.heading'))}</span></h2>
            <div class="lm-row lm-row-switch">
              <span class="lm-row-label">${escapeHtml(t('friends.taste.share'))}</span>
              ${switchButton(shareTaste, 'share-taste', t('friends.taste.share'), 'data-focus="share-taste"')}
            </div>
            <p class="lm-hint">${escapeHtml(t('friends.taste.note'))}</p>
            ${ui.tasteMessageKey ? `<p class="lm-status lm-status-error" role="alert">${icon('info', 16)}<span>${escapeHtml(t(ui.tasteMessageKey))}</span></p>` : ''}
            <div class="lm-subsection">
              <h3 class="lm-section-label">${icon('music', 18)}<span>${escapeHtml(t('friends.taste.topArtists'))}</span></h3>
              ${topArtists}
            </div>
            <div class="lm-subsection">
              <h3 class="lm-section-label">${icon('friends', 18)}<span>${escapeHtml(t('friends.taste.heading'))}</span></h3>
              ${tasteFriends}
            </div>
            <button type="button" class="lm-btn lm-btn-ghost" data-action="taste-reset" data-focus="taste-reset">${icon('reset', 18)}<span>${escapeHtml(t('friends.taste.reset'))}</span></button>
          </section>
          ${demoCard}
        </div>
      </div>`,
    );
  }

  /** @param {MouseEvent} event */
  async function onClick(event) {
    const target = /** @type {HTMLElement | null} */ (/** @type {any} */ (event.target).closest('[data-action]'));
    if (!target || !root || !root.contains(target)) return;
    const action = target.dataset.action;
    const id = String(target.dataset.id || '');
    ui.findMessageKey = '';
    if (action === 'follow' || action === 'unfollow') {
      try {
        if (action === 'follow') await social.follows.follow(id);
        else await social.follows.unfollow(id);
      } catch (error) {
        const code = error && /** @type {any} */ (error).code;
        ui.findMessageKey = code === 'auth-required' ? 'friends.find.signin' : 'common.error';
      }
      await reload();
      return;
    }
    if (action === 'share-activity') {
      const profile = data.myProfile;
      if (!profile) {
        ui.profileNoticeKey = '';
        ui.profileErrorKey = 'friends.activity.needProfile';
        render();
        return;
      }
      const next = profile.shareActivity !== true;
      try {
        await social.profile.setSharing({ shareActivity: next });
      } catch {
        ui.findMessageKey = 'common.error';
      }
      await reload();
      return;
    }
    if (action === 'share-taste') {
      const profile = data.myProfile;
      if (!profile) {
        ui.tasteMessageKey = 'friends.taste.needProfile';
        render();
        return;
      }
      try {
        await social.taste.setSharing(profile.shareTaste !== true);
      } catch (error) {
        const code = error && /** @type {any} */ (error).code;
        ui.tasteMessageKey = code === 'auth-required' ? 'friends.activity.signin' : 'common.error';
      }
      await reload();
      return;
    }
    if (action === 'taste-reset') {
      await social.taste.reset();
      await reload();
      return;
    }
    if (action === 'refresh') {
      await reload();
      return;
    }
    if (action === 'demo-friend' && ctx.demo && ctx.demo.createDemoFriend) {
      try {
        await ctx.demo.createDemoFriend();
        ui.demoMessageKey = 'demo.friendCreated';
      } catch {
        ui.demoMessageKey = '';
      }
      await reload();
    }
  }

  /** @param {Event} event */
  function onInput(event) {
    const target = /** @type {any} */ (event.target);
    const field = target && target.dataset ? target.dataset.field : null;
    if (field === 'handle') ui.handle = String(target.value || '');
    if (field === 'displayName') ui.displayName = String(target.value || '');
    if (field === 'bio') ui.bio = String(target.value || '');
    if (field === 'search') ui.searchQuery = String(target.value || '');
  }

  /** @param {Event} event */
  async function onSubmit(event) {
    event.preventDefault();
    if (!root) return;
    const form = /** @type {any} */ (event.target);
    const kind = form?.dataset?.form;
    if (kind === 'profile') {
      ui.busy = true;
      ui.profileErrorKey = '';
      ui.profileNoticeKey = '';
      render();
      try {
        const saved = await social.profile.saveMine({
          handle: form.querySelector('[data-field="handle"]')?.value || '',
          displayName: form.querySelector('[data-field="displayName"]')?.value || '',
          bio: form.querySelector('[data-field="bio"]')?.value || '',
        });
        loadFields(saved, true);
        ui.profileNoticeKey = 'profile.saved';
      } catch (error) {
        const code = error && /** @type {any} */ (error).code;
        ui.profileErrorKey = /** @type {Record<string, string>} */ (PROFILE_ERROR_KEYS)[code] || 'common.error';
      } finally {
        ui.busy = false;
      }
      await reload();
      return;
    }
    if (kind === 'search') {
      const query = String(form.querySelector('[data-field="search"]')?.value || '');
      ui.searchQuery = query;
      ui.findMessageKey = '';
      try {
        data.searchResults = await social.profile.search(query);
      } catch {
        ui.findMessageKey = 'common.error';
        data.searchResults = null;
      }
      render();
    }
  }

  return {
    /** @param {HTMLElement} element */
    mount(element) {
      root = element;
      const boundClick = /** @param {MouseEvent} e */ (e) => {
        void onClick(e);
      };
      const boundInput = onInput;
      const boundSubmit = /** @param {Event} e */ (e) => {
        void onSubmit(e);
      };
      root.addEventListener('click', boundClick);
      root.addEventListener('input', boundInput);
      root.addEventListener('submit', boundSubmit);
      unsubs.push(() => root?.removeEventListener('click', boundClick));
      unsubs.push(() => root?.removeEventListener('input', boundInput));
      unsubs.push(() => root?.removeEventListener('submit', boundSubmit));
      unsubs.push(account.onChange(() => scheduleReload()));
      unsubs.push(i18n.onLocaleChange(() => render()));
      if (typeof social.backend.onChange === 'function') unsubs.push(social.backend.onChange(() => scheduleReload()));
      render();
      void reload();
    },
    destroy() {
      if (reloadTimer) clearTimeout(reloadTimer);
      reloadTimer = null;
      for (const off of unsubs) off();
      unsubs = [];
      root = null;
    },
    render,
  };
}
