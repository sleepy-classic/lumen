// Together view (features 69, 70, 71, 72): shared playlists, listen-together
// rooms, song comments and story cards.

import { escapeHtml, formatClock, icon, replaceHtml, copyText } from '../../account/ui/dom.js';
import { formatRelative } from '../../account/core/i18n.js';
import { createLiveSession, generateRoomCode, normalizeRoomCode } from '../core/live.js';
import { buildStorySvg, renderStoryPng, shareStory, storyLink } from '../core/stories.js';
import { createBroadcastChannelTransport } from '../core/transports.js';

/**
 * Silent player for the demo and tests. The position moves, there is no
 * sound. The shell passes its real player adapter instead (same three methods).
 * @param {() => number} [now]
 */
export function createSilentPlayer(now = () => Date.now()) {
  /** @type {any} */
  let track = null;
  let base = 0;
  let playing = false;
  let startedAt = 0;
  const position = () => (playing ? base + (now() - startedAt) : base);
  return {
    getState: () => ({ track, positionMs: position(), playing }),
    /** @param {any} nextTrack @param {number} positionMs */
    play(nextTrack, positionMs) {
      track = nextTrack;
      base = Math.max(0, positionMs || 0);
      startedAt = now();
      playing = true;
    },
    pause() {
      base = position();
      playing = false;
    },
    /** @param {number} positionMs */
    seek(positionMs) {
      base = Math.max(0, positionMs || 0);
      startedAt = now();
    },
  };
}

/**
 * @param {{ area: any, social: any, i18n: any, catalog?: any[], player?: any, makeTransport?: (code: string) => any }} ctx
 */
export function createTogetherView(ctx) {
  const { social, i18n } = ctx;
  const account = social.account || ctx.area.account;
  /** @type {(key: string, vars?: any) => string} */
  const t = (key, vars) => i18n.t(key, vars);
  const catalog = Array.isArray(ctx.catalog) ? ctx.catalog : [];
  const player = ctx.player || createSilentPlayer();
  const makeTransport = ctx.makeTransport || ((/** @type {string} */ code) => createBroadcastChannelTransport(`lumen.room.${code}`));
  /** @param {string} id */
  const trackById = (id) => catalog.find((track) => track.id === id) || null;
  /** @param {number} n */
  const trackCount = (n) => t(n === 1 ? 'playlists.trackCountOne' : 'playlists.trackCount', { n });
  /** @param {string} id */
  const trackLabel = (id) => {
    const track = trackById(id);
    return track ? `${track.title} — ${track.artist}` : id;
  };

  const ui = {
    list: /** @type {any[]} */ ([]),
    links: /** @type {Record<string, string>} */ ({}),
    opened: /** @type {{ playlist: any, local: boolean } | null} */ (null),
    pMessageKey: '',
    pMessageTone: 'ok',
    openInput: '',
    newTitle: '',
    newDescription: '',
    live: /** @type {any} */ (null),
    liveSig: '',
    joinCode: '',
    liveMessageKey: '',
    liveTrackId: catalog.length ? catalog[0].id : '',
    commentTrackId: catalog.length ? catalog[0].id : '',
    comments: /** @type {any[]} */ ([]),
    commentText: '',
    commentMessageKey: '',
    commentMessageTone: 'error',
    storyTrackId: catalog.length ? catalog[0].id : '',
    storySvg: '',
    storyMessageKey: '',
  };
  /** @type {HTMLElement | null} */
  let root = null;
  /** @type {Array<() => void>} */
  let unsubs = [];
  /** @type {ReturnType<typeof setInterval> | null} */
  let liveTicker = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let playlistTimer = null;
  /** @type {any} */
  let liveSession = null;

  async function reloadPlaylists() {
    try {
      ui.list = await social.playlists.list();
    } catch {
      ui.list = [];
    }
    render();
  }

  async function reloadComments() {
    if (!ui.commentTrackId) {
      ui.comments = [];
      render();
      return;
    }
    try {
      ui.comments = await social.comments.list({ type: 'track', id: ui.commentTrackId });
    } catch {
      ui.comments = [];
    }
    render();
  }

  // ---- live room ----

  function handleLiveState(/** @type {any} */ snapshot) {
    ui.live = snapshot;
    const sig = [snapshot.track?.id || '', snapshot.playing ? '1' : '0', snapshot.guests.length, snapshot.ended ? '1' : '0', snapshot.role].join('|');
    if (sig !== ui.liveSig) {
      ui.liveSig = sig;
      render();
    } else {
      updateLiveTickerDom();
    }
  }

  function updateLiveTickerDom() {
    if (!root || !ui.live) return;
    const clock = root.querySelector('[data-live-clock]');
    if (clock) clock.textContent = formatClock(ui.live.positionMs || 0);
    const people = root.querySelector('[data-live-people]');
    if (people) people.textContent = t('live.people', { n: ui.live.guests.length + (ui.live.role === 'host' ? 1 : 0) });
  }

  function startLiveTicker() {
    if (liveTicker) clearInterval(liveTicker);
    liveTicker = setInterval(() => {
      if (!liveSession) return;
      ui.live = liveSession.getSnapshot();
      updateLiveTickerDom();
    }, 300);
  }

  function stopLiveTicker() {
    if (liveTicker) clearInterval(liveTicker);
    liveTicker = null;
  }

  function startRoom() {
    if (liveSession) return;
    const code = generateRoomCode();
    liveSession = createLiveSession({
      roomId: code,
      role: 'host',
      transport: makeTransport(code),
      player,
      identity: social.identity.current(),
      onState: handleLiveState,
    });
    liveSession.join();
    ui.live = liveSession.getSnapshot();
    ui.liveMessageKey = '';
    ui.liveSig = '';
    startLiveTicker();
    render();
  }

  function joinRoom() {
    if (liveSession) return;
    const code = normalizeRoomCode(ui.joinCode);
    if (code.length < 4) {
      ui.liveMessageKey = 'live.invalidCode';
      render();
      return;
    }
    liveSession = createLiveSession({
      roomId: code,
      role: 'guest',
      transport: makeTransport(code),
      player,
      identity: social.identity.current(),
      onState: handleLiveState,
    });
    liveSession.join();
    ui.live = liveSession.getSnapshot();
    ui.liveMessageKey = '';
    ui.liveSig = '';
    startLiveTicker();
    render();
  }

  function leaveRoom() {
    if (liveSession) liveSession.leave();
    liveSession = null;
    ui.live = null;
    ui.liveSig = '';
    stopLiveTicker();
    render();
  }

  // ---- render ----

  function render() {
    if (!root) return;
    const state = account.getState();
    const locale = i18n.getLocale();
    const isGuest = state.isGuest;

    // Playlists
    const playlistItems =
      ui.list.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('playlists.empty'))}</p>`
        : `<ul class="lm-list">${ui.list
            .map((playlist) => {
              const link = ui.links[playlist.id];
              const tracks = playlist.trackIds.length
                ? `<ul class="lm-chips">${playlist.trackIds.map((/** @type {string} */ id) => `<li class="lm-chip">${escapeHtml(trackLabel(id))}</li>`).join('')}</ul>`
                : '';
              return `<li class="lm-playlist">
                  <div class="lm-playlist-head">
                    <div class="lm-row-label lm-row-label-block">
                      <strong class="lm-track-title">${escapeHtml(playlist.title)}</strong>
                      <span class="lm-hint">${escapeHtml(t('playlists.by', { name: playlist.ownerName || t('common.you') }))} · ${escapeHtml(trackCount(playlist.trackIds.length))}</span>
                      ${playlist.description ? `<span class="lm-hint">${escapeHtml(playlist.description)}</span>` : ''}
                    </div>
                    <button type="button" class="lm-btn lm-btn-icon" data-action="delete-playlist" data-id="${escapeHtml(playlist.id)}" data-focus="delete-playlist-${escapeHtml(playlist.id)}" aria-label="${escapeHtml(t('playlists.remove'))}" title="${escapeHtml(t('playlists.remove'))}">${icon('trash', 18)}</button>
                  </div>
                  ${tracks}
                  <div class="lm-inline-form">
                    <select class="lm-input lm-select" data-field="add-track-${escapeHtml(playlist.id)}" data-focus="add-track-${escapeHtml(playlist.id)}" aria-label="${escapeHtml(t('playlists.addTrack'))}">
                      ${catalog.map((track) => `<option value="${escapeHtml(track.id)}" ${playlist.trackIds.includes(track.id) ? 'disabled' : ''}>${escapeHtml(track.title)} — ${escapeHtml(track.artist)}</option>`).join('')}
                    </select>
                    <button type="button" class="lm-btn lm-btn-ghost" data-action="add-track" data-id="${escapeHtml(playlist.id)}" data-focus="add-track-btn-${escapeHtml(playlist.id)}">${icon('plus', 18)}<span>${escapeHtml(t('playlists.addTrack'))}</span></button>
                  </div>
                  <button type="button" class="lm-btn lm-btn-ghost lm-btn-sm" data-action="share-link" data-id="${escapeHtml(playlist.id)}" data-focus="share-link-${escapeHtml(playlist.id)}">${icon('link', 18)}<span>${escapeHtml(t('playlists.share'))}</span></button>
                  ${link
                    ? `<div class="lm-inline-form">
                        <input class="lm-input" type="text" readonly value="${escapeHtml(link)}" data-focus="link-${escapeHtml(playlist.id)}" aria-label="${escapeHtml(t('playlists.sharedLinkLabel'))}" />
                        <button type="button" class="lm-btn lm-btn-primary" data-action="copy-link" data-id="${escapeHtml(playlist.id)}" data-focus="copy-link-${escapeHtml(playlist.id)}">${icon('copy', 18)}<span>${escapeHtml(t('playlists.copy'))}</span></button>
                      </div>`
                    : ''}
                </li>`;
            })
            .join('')}</ul>`;

    const opened = ui.opened
      ? `<div class="lm-opened">
          <div class="lm-row-label lm-row-label-block">
            <strong class="lm-track-title">${escapeHtml(ui.opened.playlist.title)}</strong>
            <span class="lm-hint">${ui.opened.playlist.ownerName ? `${escapeHtml(t('playlists.by', { name: ui.opened.playlist.ownerName }))} · ` : ''}${escapeHtml(trackCount(ui.opened.playlist.trackIds.length))}</span>
          </div>
          ${ui.opened.playlist.trackIds.length ? `<ul class="lm-chips">${ui.opened.playlist.trackIds.map((/** @type {string} */ id) => `<li class="lm-chip">${escapeHtml(trackLabel(id))}</li>`).join('')}</ul>` : ''}
          <button type="button" class="lm-btn lm-btn-primary" data-action="import-playlist" data-focus="import-playlist">${icon('plus', 18)}<span>${escapeHtml(t('playlists.import'))}</span></button>
        </div>`
      : '';

    // Live room
    let liveBody = '';
    if (!ui.live) {
      liveBody = `<button type="button" class="lm-btn lm-btn-primary" data-action="start-room" data-focus="start-room">${icon('room', 18)}<span>${escapeHtml(t('live.create'))}</span></button>
        <form data-form="join-room" class="lm-inline-form">
          <input class="lm-input" type="text" name="code" autocomplete="off" autocapitalize="characters" spellcheck="false" data-field="joinCode" data-focus="join-code" placeholder="${escapeHtml(t('live.code'))}" aria-label="${escapeHtml(t('live.code'))}" value="${escapeHtml(ui.joinCode)}" />
          <button type="submit" class="lm-btn lm-btn-ghost" data-focus="join-room-submit">${escapeHtml(t('live.join'))}</button>
        </form>`;
    } else {
      const live = ui.live;
      const isHost = live.role === 'host';
      const track = live.track;
      liveBody = `<div class="lm-live-head">
          <span class="lm-pill lm-pill-live">${escapeHtml(t('live.roomCode', { code: live.roomId }))}</span>
          <span class="lm-pill">${escapeHtml(t(isHost ? 'live.host' : 'live.guest'))}</span>
        </div>
        ${isHost ? `<p class="lm-hint" data-live-people>${escapeHtml(t('live.people', { n: live.guests.length + 1 }))}</p>` : ''}
        ${live.ended
          ? `<p class="lm-status lm-status-info" role="status">${icon('info', 16)}<span>${escapeHtml(t('live.ended'))}</span></p>`
          : track
            ? `<div class="lm-now">
                <span class="lm-badge lm-badge-soft">${icon(live.playing ? 'play' : 'pause', 20)}</span>
                <div class="lm-row-label lm-row-label-block">
                  <strong class="lm-track-title">${escapeHtml(track.title)}</strong>
                  <span class="lm-hint">${escapeHtml(track.artist)}${track.licence ? ` · ${escapeHtml(track.licence)}` : ''}</span>
                </div>
              </div>
              <p class="lm-live-clock"><span class="lm-label">${escapeHtml(t('live.position'))}</span> <strong data-live-clock>${escapeHtml(formatClock(live.positionMs || 0))}</strong></p>`
            : `<p class="lm-empty">${escapeHtml(t(isHost ? 'live.noTrack' : 'live.waiting'))}</p>`}
        ${isHost && !live.ended
          ? `<label class="lm-field">
              <span class="lm-label">${escapeHtml(t('live.pickTrack'))}</span>
              <select class="lm-input lm-select" data-field="liveTrack" data-focus="live-track">
                ${catalog.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === ui.liveTrackId ? 'selected' : ''}>${escapeHtml(item.title)} — ${escapeHtml(item.artist)}</option>`).join('')}
              </select>
            </label>
            <div class="lm-live-controls">
              <button type="button" class="lm-btn lm-btn-primary" data-action="live-play" data-focus="live-play">${icon('play', 18)}<span>${escapeHtml(t('live.play'))}</span></button>
              ${live.playing
                ? `<button type="button" class="lm-btn lm-btn-ghost" data-action="live-pause" data-focus="live-pause">${icon('pause', 18)}<span>${escapeHtml(t('live.pause'))}</span></button>`
                : `<button type="button" class="lm-btn lm-btn-ghost" data-action="live-resume" data-focus="live-resume">${icon('play', 18)}<span>${escapeHtml(t('live.play'))}</span></button>`}
              <button type="button" class="lm-btn lm-btn-ghost" data-action="live-forward" data-focus="live-forward">${icon('forward', 18)}<span>${escapeHtml(t('live.forward'))}</span></button>
            </div>
            <p class="lm-hint">${escapeHtml(t('live.codeHint'))}</p>`
          : ''}
        ${isHost ? `<p class="lm-hint">${escapeHtml(t('live.demoPlayer'))}</p>` : ''}
        <button type="button" class="lm-btn lm-btn-ghost" data-action="leave-room" data-focus="leave-room">${icon('close', 18)}<span>${escapeHtml(t(isHost ? 'live.end' : 'live.leave'))}</span></button>`;
    }

    // Comments
    const commentsList =
      ui.comments.length === 0
        ? `<p class="lm-empty">${escapeHtml(t('comments.empty'))}</p>`
        : `<ul class="lm-list">${ui.comments
            .map((comment) => {
              const mine = !isGuest && state.user && comment.authorId === state.user.id;
              return `<li class="lm-comment">
                  <div class="lm-comment-head">
                    <strong>${escapeHtml(comment.authorName)}</strong>
                    <span class="lm-hint">${escapeHtml(formatRelative(comment.createdAt, Date.now(), locale))}</span>
                  </div>
                  <p class="lm-comment-body">${escapeHtml(comment.body)}</p>
                  ${mine
                    ? `<button type="button" class="lm-btn lm-btn-ghost lm-btn-sm" data-action="delete-comment" data-id="${escapeHtml(comment.id)}" data-focus="delete-comment-${escapeHtml(comment.id)}">${icon('trash', 16)}<span>${escapeHtml(t('comments.delete'))}</span></button>`
                    : !isGuest
                      ? `<button type="button" class="lm-btn lm-btn-ghost lm-btn-sm" data-action="report-comment" data-id="${escapeHtml(comment.id)}" data-focus="report-comment-${escapeHtml(comment.id)}">${icon('flag', 16)}<span>${escapeHtml(t('comments.report'))}</span></button>`
                      : ''}
                </li>`;
            })
            .join('')}</ul>`;

    const commentForm = isGuest
      ? `<p class="lm-note">${icon('lock', 16)}<span>${escapeHtml(t('comments.signin'))}</span></p>`
      : `<form data-form="comment" class="lm-stack">
          <label class="lm-field">
            <span class="lm-label">${escapeHtml(t('comments.placeholder'))}</span>
            <textarea class="lm-input lm-textarea" name="comment" rows="3" maxlength="500" data-field="comment" data-focus="comment-input" placeholder="${escapeHtml(t('comments.placeholder'))}">${escapeHtml(ui.commentText)}</textarea>
          </label>
          <div class="lm-comment-foot">
            <span class="lm-hint" data-comment-count>${escapeHtml(t('comments.count', { n: ui.commentText.length }))}</span>
            <button type="submit" class="lm-btn lm-btn-primary" data-focus="comment-submit">${escapeHtml(t('comments.post'))}</button>
          </div>
        </form>`;

    // Stories
    const storyPreview = ui.storySvg
      ? `<div class="lm-story">
          <img class="lm-story-img" src="data:image/svg+xml;charset=utf-8,${encodeURIComponent(ui.storySvg)}" width="1080" height="1920" alt="${escapeHtml(t('stories.preview'))}" />
          <div class="lm-stack">
            <button type="button" class="lm-btn lm-btn-primary" data-action="share-story" data-focus="share-story">${icon('share', 18)}<span>${escapeHtml(t('stories.share'))}</span></button>
            <button type="button" class="lm-btn lm-btn-ghost" data-action="save-story" data-focus="save-story">${icon('story', 18)}<span>${escapeHtml(t('stories.download'))}</span></button>
          </div>
        </div>`
      : '';

    replaceHtml(
      root,
      `<div class="lm-view">
        <header class="lm-view-head">
          <p class="lm-kicker">LUMEN</p>
          <h1>${escapeHtml(t('together.heading'))}</h1>
          <p class="lm-note lm-head-note">${icon('info', 16)}<span>${escapeHtml(t('together.demoNote'))}</span></p>
        </header>
        <div class="lm-cards">
          <section class="lm-card lm-glass lm-span" aria-labelledby="lm-playlists-title">
            <h2 class="lm-card-title" id="lm-playlists-title">${icon('music')}<span>${escapeHtml(t('playlists.heading'))}</span></h2>
            <p class="lm-note">${icon(isGuest ? 'link' : 'globe', 16)}<span>${escapeHtml(t('playlists.guestNote'))}</span></p>
            <form data-form="create-playlist" novalidate class="lm-stack">
              <label class="lm-field">
                <span class="lm-label">${escapeHtml(t('playlists.title'))}</span>
                <input class="lm-input" type="text" name="title" maxlength="80" data-field="newTitle" data-focus="playlist-title" value="${escapeHtml(ui.newTitle)}" />
              </label>
              <label class="lm-field">
                <span class="lm-label">${escapeHtml(t('playlists.description'))}</span>
                <input class="lm-input" type="text" name="description" maxlength="200" data-field="newDescription" data-focus="playlist-description" value="${escapeHtml(ui.newDescription)}" />
              </label>
              <button type="submit" class="lm-btn lm-btn-primary" data-focus="playlist-create">${icon('plus', 18)}<span>${escapeHtml(t('playlists.create'))}</span></button>
            </form>
            ${ui.pMessageKey ? `<p class="lm-status lm-status-${ui.pMessageTone}" role="status">${icon(ui.pMessageTone === 'error' ? 'info' : 'check', 16)}<span>${escapeHtml(t(ui.pMessageKey))}</span></p>` : ''}
            ${playlistItems}
            <div class="lm-subsection">
              <h3 class="lm-section-label">${icon('link', 18)}<span>${escapeHtml(t('playlists.open'))}</span></h3>
              <form data-form="open-playlist" class="lm-inline-form">
                <input class="lm-input" type="text" name="open" autocomplete="off" spellcheck="false" data-field="openInput" data-focus="open-input" placeholder="${escapeHtml(t('playlists.openPlaceholder'))}" aria-label="${escapeHtml(t('playlists.openPlaceholder'))}" value="${escapeHtml(ui.openInput)}" />
                <button type="submit" class="lm-btn lm-btn-ghost" data-focus="open-submit">${escapeHtml(t('playlists.openButton'))}</button>
              </form>
              ${opened}
            </div>
          </section>

          <section class="lm-card lm-glass lm-span" aria-labelledby="lm-live-title">
            <h2 class="lm-card-title" id="lm-live-title">${icon('room')}<span>${escapeHtml(t('live.heading'))}</span></h2>
            <p class="lm-note">${icon('shield', 16)}<span>${escapeHtml(t('live.note'))}</span></p>
            ${state.settings.privateSession ? `<p class="lm-note">${icon('lock', 16)}<span>${escapeHtml(t('live.privatePaused'))}</span></p>` : ''}
            ${ui.liveMessageKey ? `<p class="lm-status lm-status-error" role="alert">${icon('info', 16)}<span>${escapeHtml(t(ui.liveMessageKey))}</span></p>` : ''}
            ${liveBody}
          </section>

          <section class="lm-card lm-glass" aria-labelledby="lm-comments-title">
            <h2 class="lm-card-title" id="lm-comments-title">${icon('story')}<span>${escapeHtml(t('comments.heading'))}</span></h2>
            <p class="lm-note">${icon('shield', 16)}<span>${escapeHtml(t('comments.note'))}</span></p>
            <p class="lm-hint">${escapeHtml(t('comments.demoNote'))}</p>
            <label class="lm-field">
              <span class="lm-label">${escapeHtml(t('playlists.selectTrack'))}</span>
              <select class="lm-input lm-select" data-field="commentTrack" data-focus="comment-track">
                ${catalog.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === ui.commentTrackId ? 'selected' : ''}>${escapeHtml(item.title)} — ${escapeHtml(item.artist)}</option>`).join('')}
              </select>
            </label>
            ${ui.commentMessageKey ? `<p class="lm-status lm-status-${ui.commentMessageTone}" role="status">${icon(ui.commentMessageTone === 'error' ? 'info' : 'check', 16)}<span>${escapeHtml(t(ui.commentMessageKey))}</span></p>` : ''}
            ${commentsList}
            <button type="button" class="lm-btn lm-btn-ghost lm-btn-sm" data-action="refresh-comments" data-focus="refresh-comments">${icon('refresh', 18)}<span>${escapeHtml(t('friends.refresh'))}</span></button>
            ${commentForm}
          </section>

          <section class="lm-card lm-glass" aria-labelledby="lm-stories-title">
            <h2 class="lm-card-title" id="lm-stories-title">${icon('storySend')}<span>${escapeHtml(t('stories.heading'))}</span></h2>
            <p class="lm-note">${icon('share', 16)}<span>${escapeHtml(t('stories.note'))}</span></p>
            <label class="lm-field">
              <span class="lm-label">${escapeHtml(t('playlists.selectTrack'))}</span>
              <select class="lm-input lm-select" data-field="storyTrack" data-focus="story-track">
                ${catalog.map((item) => `<option value="${escapeHtml(item.id)}" ${item.id === ui.storyTrackId ? 'selected' : ''}>${escapeHtml(item.title)} — ${escapeHtml(item.artist)}</option>`).join('')}
              </select>
            </label>
            <button type="button" class="lm-btn lm-btn-primary" data-action="create-story" data-focus="create-story">${icon('story', 18)}<span>${escapeHtml(t('stories.create'))}</span></button>
            ${ui.storyMessageKey ? `<p class="lm-status lm-status-${ui.storyMessageKey === 'stories.error' || ui.storyMessageKey === 'stories.cancelled' ? 'info' : 'ok'}" role="status">${icon('check', 16)}<span>${escapeHtml(t(ui.storyMessageKey))}</span></p>` : ''}
            ${storyPreview}
          </section>
        </div>
      </div>`,
    );
  }

  // ---- events ----

  /** @param {MouseEvent} event */
  async function onClick(event) {
    const target = /** @type {HTMLElement | null} */ (/** @type {any} */ (event.target).closest('[data-action]'));
    if (!target || !root || !root.contains(target)) return;
    const action = target.dataset.action;
    const id = String(target.dataset.id || '');
    if (action === 'share-link') {
      try {
        ui.links[id] = await social.playlists.linkFor(id);
        ui.pMessageKey = '';
      } catch {
        ui.pMessageKey = 'common.error';
        ui.pMessageTone = 'error';
      }
      render();
      return;
    }
    if (action === 'copy-link') {
      const link = ui.links[id];
      const ok = link ? await copyText(link) : false;
      ui.pMessageKey = ok ? 'playlists.copied' : 'common.error';
      ui.pMessageTone = ok ? 'ok' : 'error';
      render();
      return;
    }
    if (action === 'add-track') {
      const select = /** @type {HTMLSelectElement | null} */ (root.querySelector(`[data-field="add-track-${id}"]`));
      const trackId = select ? select.value : '';
      if (trackId) {
        try {
          await social.playlists.addTrack(id, trackId);
        } catch {
          ui.pMessageKey = 'common.error';
          ui.pMessageTone = 'error';
        }
        await reloadPlaylists();
      }
      return;
    }
    if (action === 'delete-playlist') {
      await social.playlists.remove(id);
      delete ui.links[id];
      ui.opened = null;
      await reloadPlaylists();
      return;
    }
    if (action === 'import-playlist' && ui.opened) {
      try {
        await social.playlists.importToLibrary(ui.opened.playlist);
        ui.pMessageKey = 'playlists.imported';
        ui.pMessageTone = 'ok';
        ui.opened = null;
      } catch {
        ui.pMessageKey = 'common.error';
        ui.pMessageTone = 'error';
      }
      render();
      return;
    }
    if (action === 'start-room') {
      startRoom();
      return;
    }
    if (action === 'leave-room') {
      leaveRoom();
      return;
    }
    if (action === 'live-play') {
      const track = trackById(ui.liveTrackId);
      if (track && liveSession) liveSession.hostPlay(track, 0);
      return;
    }
    if (action === 'live-pause') {
      if (liveSession) liveSession.hostPause();
      return;
    }
    if (action === 'live-resume') {
      if (liveSession) liveSession.hostResume();
      return;
    }
    if (action === 'live-forward') {
      if (liveSession) liveSession.hostSeek((ui.live?.positionMs || 0) + 10_000);
      return;
    }
    if (action === 'refresh-comments') {
      ui.commentMessageKey = '';
      await reloadComments();
      return;
    }
    if (action === 'delete-comment') {
      const comment = ui.comments.find((item) => item.id === id);
      if (!comment) return;
      try {
        await social.comments.remove(comment);
        ui.commentMessageKey = '';
      } catch {
        ui.commentMessageKey = 'comments.error.failed';
        ui.commentMessageTone = 'error';
      }
      await reloadComments();
      return;
    }
    if (action === 'report-comment') {
      const comment = ui.comments.find((item) => item.id === id);
      if (!comment) return;
      try {
        await social.comments.report(comment, 'user report');
        ui.commentMessageKey = 'comments.reported';
        ui.commentMessageTone = 'ok';
      } catch {
        ui.commentMessageKey = 'comments.error.auth';
        ui.commentMessageTone = 'error';
      }
      render();
      return;
    }
    if (action === 'create-story') {
      const track = trackById(ui.storyTrackId);
      if (!track) return;
      ui.storySvg = buildStorySvg({ track, displayName: social.identity.current().displayName });
      ui.storyMessageKey = '';
      render();
      return;
    }
    if (action === 'share-story') {
      const track = trackById(ui.storyTrackId);
      if (!track || !ui.storySvg) return;
      const base = globalThis.location ? `${globalThis.location.origin}${globalThis.location.pathname}` : '';
      const result = await shareStory({
        svg: ui.storySvg,
        title: track.title,
        text: `${track.title} — ${track.artist} · ${track.licence || ''}`.trim(),
        url: storyLink(track.id, base),
      });
      ui.storyMessageKey =
        result.method === 'files' || result.method === 'share'
          ? 'stories.shared'
          : result.method === 'copy'
            ? 'stories.linkCopied'
            : result.method === 'cancelled'
              ? 'stories.cancelled'
              : 'stories.error';
      render();
      return;
    }
    if (action === 'save-story') {
      const track = trackById(ui.storyTrackId);
      if (!track || !ui.storySvg) return;
      const blob = await renderStoryPng(ui.storySvg);
      if (!blob) {
        ui.storyMessageKey = 'stories.error';
        render();
        return;
      }
      const url = URL.createObjectURL(blob);
      const anchor = /** @type {any} */ (globalThis.document).createElement('a');
      anchor.href = url;
      anchor.download = 'lumen-story.png';
      anchor.rel = 'noopener';
      /** @type {any} */ (globalThis.document).body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      ui.storyMessageKey = 'stories.downloaded';
      render();
    }
  }

  /** @param {Event} event */
  function onInput(event) {
    const target = /** @type {any} */ (event.target);
    const field = target && target.dataset ? target.dataset.field : null;
    if (field === 'newTitle') ui.newTitle = String(target.value || '');
    if (field === 'newDescription') ui.newDescription = String(target.value || '');
    if (field === 'openInput') ui.openInput = String(target.value || '');
    if (field === 'joinCode') ui.joinCode = String(target.value || '');
    if (field === 'comment') {
      ui.commentText = String(target.value || '');
      const counter = root?.querySelector('[data-comment-count]');
      if (counter) counter.textContent = t('comments.count', { n: ui.commentText.length });
    }
  }

  /** @param {Event} event */
  function onChange(event) {
    const target = /** @type {any} */ (event.target);
    const field = target && target.dataset ? target.dataset.field : null;
    if (field === 'liveTrack') {
      ui.liveTrackId = String(target.value || '');
      return;
    }
    if (field === 'commentTrack') {
      ui.commentTrackId = String(target.value || '');
      ui.commentMessageKey = '';
      void reloadComments();
      return;
    }
    if (field === 'storyTrack') {
      ui.storyTrackId = String(target.value || '');
      ui.storySvg = '';
      ui.storyMessageKey = '';
      render();
    }
  }

  /** @param {Event} event */
  async function onSubmit(event) {
    event.preventDefault();
    if (!root) return;
    const form = /** @type {any} */ (event.target);
    const kind = form?.dataset?.form;
    if (kind === 'create-playlist') {
      ui.newTitle = String(form.querySelector('[data-field="newTitle"]')?.value || '');
      ui.newDescription = String(form.querySelector('[data-field="newDescription"]')?.value || '');
      try {
        await social.playlists.create({ title: ui.newTitle, description: ui.newDescription, trackIds: [] });
        ui.newTitle = '';
        ui.newDescription = '';
        ui.pMessageKey = '';
        ui.pMessageTone = 'ok';
      } catch (error) {
        const code = error && /** @type {any} */ (error).code;
        ui.pMessageKey = code === 'invalid-title' ? 'playlists.invalidTitle' : code === 'invalid-description' ? 'common.error' : 'common.error';
        ui.pMessageTone = 'error';
      }
      await reloadPlaylists();
      return;
    }
    if (kind === 'open-playlist') {
      const input = String(form.querySelector('[data-field="openInput"]')?.value || '');
      ui.openInput = input;
      ui.pMessageKey = '';
      try {
        ui.opened = await social.playlists.openShare(input);
      } catch (error) {
        ui.opened = null;
        const code = error && /** @type {any} */ (error).code;
        ui.pMessageKey = code === 'not-found' ? 'playlists.error.notFound' : code === 'invalid-link' ? 'playlists.error.link' : 'common.error';
        ui.pMessageTone = 'error';
      }
      render();
      return;
    }
    if (kind === 'join-room') {
      ui.joinCode = String(form.querySelector('[data-field="joinCode"]')?.value || '');
      joinRoom();
      return;
    }
    if (kind === 'comment') {
      ui.commentText = String(form.querySelector('[data-field="comment"]')?.value || '');
      ui.commentMessageKey = '';
      try {
        await social.comments.add({ type: 'track', id: ui.commentTrackId }, ui.commentText);
        ui.commentText = '';
        ui.commentMessageTone = 'ok';
      } catch (error) {
        const code = error && /** @type {any} */ (error).code;
        ui.commentMessageTone = 'error';
        ui.commentMessageKey =
          code === 'empty'
            ? 'comments.error.empty'
            : code === 'too-long'
              ? 'comments.error.long'
              : code === 'rate-limited'
                ? 'comments.error.rate'
                : code === 'auth-required'
                  ? 'comments.error.auth'
                  : 'comments.error.failed';
        render();
        return;
      }
      await reloadComments();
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
      const boundChange = onChange;
      const boundSubmit = /** @param {Event} e */ (e) => {
        void onSubmit(e);
      };
      root.addEventListener('click', boundClick);
      root.addEventListener('input', boundInput);
      root.addEventListener('change', boundChange);
      root.addEventListener('submit', boundSubmit);
      unsubs.push(() => root?.removeEventListener('click', boundClick));
      unsubs.push(() => root?.removeEventListener('input', boundInput));
      unsubs.push(() => root?.removeEventListener('change', boundChange));
      unsubs.push(() => root?.removeEventListener('submit', boundSubmit));
      unsubs.push(account.onChange(() => render()));
      unsubs.push(i18n.onLocaleChange(() => render()));
      if (typeof social.backend.onChange === 'function') {
        unsubs.push(
          social.backend.onChange(() => {
            if (playlistTimer) clearTimeout(playlistTimer);
            playlistTimer = setTimeout(() => {
              playlistTimer = null;
              void reloadPlaylists();
            }, 150);
          }),
        );
      }
      render();
      void reloadPlaylists();
      void reloadComments();
    },
    destroy() {
      if (playlistTimer) clearTimeout(playlistTimer);
      playlistTimer = null;
      stopLiveTicker();
      if (liveSession) {
        liveSession.destroy();
        liveSession = null;
      }
      for (const off of unsubs) off();
      unsubs = [];
      root = null;
    },
    render,
  };
}
