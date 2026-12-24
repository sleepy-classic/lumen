// Account view (features 99-105): guest state, sign in / sign up, profile
// name, sync status, language, explicit filter, private session, notifications.

import {
  NOTIFICATION_TYPES,
  getNotificationPermission,
  requestNotificationPermission,
} from '../core/settings.js';
import { formatDateTime } from '../core/i18n.js';
import { escapeHtml, icon, replaceHtml, switchButton } from './dom.js';

const ERROR_KEYS = {
  'invalid-email': 'account.error.email',
  'weak-password': 'account.error.password',
  'invalid-credentials': 'account.error.credentials',
  'email-taken': 'account.error.emailTaken',
  unavailable: 'account.error.unavailable',
};

/**
 * @param {{ area: ReturnType<typeof import('../index.js').createAccountArea>, demo?: boolean }} ctx
 */
export function createAccountView(ctx) {
  const area = ctx.area;
  const account = area.account;
  const i18n = area.i18n;
  /** @type {(key: string, vars?: any) => string} */
  const t = (key, vars) => i18n.t(key, vars);
  const doc = () => /** @type {any} */ (globalThis.document);
  const ui = {
    authMode: 'signin',
    email: '',
    password: '',
    busy: false,
    errorKey: '',
    noticeKey: '',
    displayName: '',
    nameLoaded: false,
    permission: '',
  };
  /** @type {HTMLElement | null} */
  let root = null;
  /** @type {Array<() => void>} */
  let unsubs = [];
  let lastIdentity = '';

  /** @param {any} state */
  function syncFields(state) {
    const identity = state.isGuest ? 'guest' : state.user.id;
    if (identity !== lastIdentity) {
      lastIdentity = identity;
      ui.errorKey = '';
      ui.noticeKey = '';
      ui.displayName = state.profile.displayName || '';
      ui.nameLoaded = true;
    }
    if (!ui.nameLoaded) {
      ui.displayName = state.profile.displayName || '';
      ui.nameLoaded = true;
    }
    if (!ui.permission) ui.permission = getNotificationPermission();
  }

  function render() {
    if (!root) return;
    const state = account.getState();
    syncFields(state);
    const settings = state.settings;
    const syncState = state.sync;
    const isGuest = state.isGuest;
    const errorText = ui.errorKey ? t(ui.errorKey) : '';
    const noticeText = ui.noticeKey ? t(ui.noticeKey) : '';

    const hero = isGuest
      ? `<section class="lm-card lm-glass lm-span lm-hero">
          <span class="lm-badge lm-badge-soft">${icon('account', 22)}</span>
          <div>
            <h2 class="lm-card-title">${escapeHtml(t('account.guest.title'))}</h2>
            <p class="lm-body">${escapeHtml(t('account.guest.body'))}</p>
          </div>
        </section>`
      : `<section class="lm-card lm-glass lm-span lm-hero">
          <span class="lm-badge lm-badge-soft">${icon('account', 22)}</span>
          <div class="lm-grow">
            <h2 class="lm-card-title">${escapeHtml(t('account.signedIn.title', { email: state.user ? state.user.email : '' }))}</h2>
            ${noticeText ? `<p class="lm-status lm-status-ok" role="status">${icon('check', 16)}<span>${escapeHtml(noticeText)}</span></p>` : ''}
          </div>
          <button type="button" class="lm-btn lm-btn-ghost" data-action="signout" data-focus="signout">${escapeHtml(t('account.signout'))}</button>
        </section>`;

    const authCard = isGuest
      ? `<section class="lm-card lm-glass" aria-labelledby="lm-auth-title">
          <h2 class="lm-card-title" id="lm-auth-title">${icon('shield')}<span>${escapeHtml(t('account.heading'))}</span></h2>
          <div class="lm-seg" role="tablist" aria-label="${escapeHtml(t('account.heading'))}">
            <button type="button" role="tab" class="lm-seg-btn" aria-selected="${ui.authMode === 'signin'}" data-action="auth-mode" data-mode="signin" data-focus="tab-signin">${escapeHtml(t('account.signin.tab'))}</button>
            <button type="button" role="tab" class="lm-seg-btn" aria-selected="${ui.authMode === 'signup'}" data-action="auth-mode" data-mode="signup" data-focus="tab-signup">${escapeHtml(t('account.signup.tab'))}</button>
          </div>
          <form data-form="auth" novalidate class="lm-stack">
            <label class="lm-field">
              <span class="lm-label">${escapeHtml(t('account.email'))}</span>
              <input class="lm-input" type="email" inputmode="email" autocomplete="email" name="email" data-field="email" data-focus="auth-email" value="${escapeHtml(ui.email)}" required />
            </label>
            <label class="lm-field">
              <span class="lm-label">${escapeHtml(t('account.password'))}</span>
              <input class="lm-input" type="password" autocomplete="${ui.authMode === 'signup' ? 'new-password' : 'current-password'}" name="password" data-field="password" data-focus="auth-password" value="${escapeHtml(ui.password)}" required minlength="8" />
              <span class="lm-hint">${escapeHtml(t('account.password.hint'))}</span>
            </label>
            ${errorText ? `<p class="lm-status lm-status-error" role="alert">${icon('info', 16)}<span>${escapeHtml(errorText)}</span></p>` : ''}
            ${noticeText ? `<p class="lm-status lm-status-ok" role="status">${icon('check', 16)}<span>${escapeHtml(noticeText)}</span></p>` : ''}
            <button type="submit" class="lm-btn lm-btn-primary lm-full" data-focus="auth-submit" ${ui.busy ? 'disabled' : ''}>${escapeHtml(t(ui.authMode === 'signup' ? 'account.signup.submit' : 'account.signin.submit'))}</button>
          </form>
          ${state.demo ? `<p class="lm-note">${icon('info', 16)}<span>${escapeHtml(t('account.demoNote'))}</span></p>` : ''}
        </section>`
      : `<section class="lm-card lm-glass" aria-labelledby="lm-profile-title">
          <h2 class="lm-card-title" id="lm-profile-title">${icon('account')}<span>${escapeHtml(t('profile.heading'))}</span></h2>
          <form data-form="profile-name" novalidate class="lm-stack">
            <label class="lm-field">
              <span class="lm-label">${escapeHtml(t('profile.displayName'))}</span>
              <input class="lm-input" type="text" maxlength="40" autocomplete="nickname" name="displayName" data-field="displayName" data-focus="profile-name" value="${escapeHtml(ui.displayName)}" />
            </label>
            <button type="submit" class="lm-btn lm-btn-primary" data-focus="profile-save">${escapeHtml(t('profile.save'))}</button>
          </form>
        </section>`;

    const syncKey =
      syncState.state === 'synced'
        ? 'sync.synced'
        : syncState.state === 'syncing'
          ? 'sync.syncing'
          : syncState.state === 'error'
            ? 'sync.error'
            : 'sync.localOnly';
    const syncTone = syncState.state === 'synced' ? 'ok' : syncState.state === 'error' ? 'error' : 'info';
    const lastSync = syncState.lastSyncAt ? t('sync.last', { time: formatDateTime(syncState.lastSyncAt, i18n.getLocale()) }) : '';
    const summary = !isGuest && typeof ctx.summary === 'function' ? ctx.summary() : null;
    const summaryText =
      summary && typeof summary.playlists === 'number'
        ? t('sync.librarySummary', { playlists: summary.playlists, likes: summary.likes })
        : '';
    const syncCard = `<section class="lm-card lm-glass" aria-labelledby="lm-sync-title">
        <h2 class="lm-card-title" id="lm-sync-title">${icon('sync')}<span>${escapeHtml(t('sync.heading'))}</span></h2>
        <p class="lm-status lm-status-${syncTone}" role="status">${icon(syncTone === 'ok' ? 'check' : syncTone === 'error' ? 'info' : 'sync', 16)}<span>${escapeHtml(t(syncKey))}</span></p>
        ${isGuest ? `<p class="lm-body">${escapeHtml(t('sync.guestHint'))}</p>` : ''}
        ${summaryText ? `<p class="lm-body" data-sync-library-summary>${escapeHtml(summaryText)}</p>` : ''}
        ${!isGuest && lastSync ? `<p class="lm-hint">${escapeHtml(lastSync)}</p>` : ''}
        ${!isGuest ? `<button type="button" class="lm-btn lm-btn-ghost" data-action="sync-now" data-focus="sync-now" ${syncState.state === 'syncing' ? 'disabled' : ''}>${icon('refresh', 18)}<span>${escapeHtml(t('sync.now'))}</span></button>` : ''}
        <p class="lm-hint">${escapeHtml(t('sync.hint'))}</p>
      </section>`;

    /** @param {string} action @param {string} value @param {string} label @param {boolean} selected */
    const segBtn = (action, value, label, selected) =>
      `<button type="button" class="lm-seg-btn" aria-pressed="${selected}" data-action="${action}" data-value="${value}" data-focus="${action}-${value}">${escapeHtml(label)}</button>`;

    const prefs = /** @type {Record<string, boolean>} */ (settings.notifications);
    const notifyRows = NOTIFICATION_TYPES.map((key) => {
      const checked = prefs[key] === true;
      return `<li class="lm-row lm-row-switch">
          <span class="lm-row-label">${escapeHtml(t(`settings.notify.${key}`))}</span>
          ${switchButton(checked, 'notify', t(`settings.notify.${key}`), `data-key="${key}" data-focus="notify-${key}"`)}
        </li>`;
    }).join('');

    const permissionKey =
      ui.permission === 'granted'
        ? 'settings.notify.granted'
        : ui.permission === 'denied'
          ? 'settings.notify.denied'
          : ui.permission === 'unsupported'
            ? 'settings.notify.unsupported'
            : '';

    const settingsCard = `<section class="lm-card lm-glass lm-span" aria-labelledby="lm-settings-title">
        <h2 class="lm-card-title" id="lm-settings-title">${icon('globe')}<span>${escapeHtml(t('settings.heading'))}</span></h2>
        <div class="lm-field">
          <span class="lm-label" id="lm-lang-label">${escapeHtml(t('settings.language'))}</span>
          <div class="lm-seg" role="group" aria-labelledby="lm-lang-label">
            ${segBtn('language', 'en', t('settings.language.en'), settings.language === 'en')}
            ${segBtn('language', 'de', t('settings.language.de'), settings.language === 'de')}
          </div>
        </div>
        <div class="lm-field">
          <span class="lm-label" id="lm-explicit-label">${escapeHtml(t('settings.explicit'))}</span>
          <div class="lm-seg" role="group" aria-labelledby="lm-explicit-label">
            ${segBtn('explicit', 'all', t('settings.explicit.all'), settings.explicitFilter === 'all')}
            ${segBtn('explicit', 'clean', t('settings.explicit.clean'), settings.explicitFilter === 'clean')}
          </div>
          <span class="lm-hint">${escapeHtml(t('settings.explicit.hint'))}</span>
        </div>
        <ul class="lm-list">
          <li class="lm-row lm-row-switch">
            <span class="lm-row-label lm-row-label-block">
              <strong>${escapeHtml(t('settings.private'))}${settings.privateSession ? ` <span class="lm-pill">${escapeHtml(t('settings.privateOn'))}</span>` : ''}</strong>
              <span class="lm-hint">${escapeHtml(t('settings.private.hint'))}</span>
            </span>
            ${switchButton(settings.privateSession, 'private', t('settings.private'), 'data-focus="private"')}
          </li>
        </ul>
        <div class="lm-section-label">${icon('bell', 18)}<span>${escapeHtml(t('settings.notifications'))}</span></div>
        <ul class="lm-list">${notifyRows}</ul>
        <p class="lm-hint lm-notify-honesty" data-notify-honesty>${escapeHtml(t('settings.notify.iphone'))}</p>
        <p class="lm-hint">${escapeHtml(t('settings.notify.hint'))}</p>
        ${ui.permission !== 'unsupported' && ui.permission !== 'granted'
          ? `<button type="button" class="lm-btn lm-btn-ghost" data-action="notify-permission" data-focus="notify-permission">${icon('bell', 18)}<span>${escapeHtml(t('settings.notify.allow'))}</span></button>`
          : ''}
        ${permissionKey ? `<p class="lm-hint">${escapeHtml(t(permissionKey))}</p>` : ''}
      </section>`;

    replaceHtml(
      root,
      `<div class="lm-view">
        <header class="lm-view-head">
          <p class="lm-kicker">LUMEN</p>
          <h1>${escapeHtml(t('account.heading'))}</h1>
        </header>
        <div class="lm-cards">${hero}${authCard}${syncCard}${settingsCard}</div>
      </div>`,
    );
  }

  /** @param {string} key */
  function setError(key) {
    ui.errorKey = key;
    ui.noticeKey = '';
  }

  /** @param {MouseEvent} event */
  async function onClick(event) {
    const target = /** @type {HTMLElement | null} */ (/** @type {any} */ (event.target).closest('[data-action]'));
    if (!target || !root || !root.contains(target)) return;
    const action = target.dataset.action;
    if (action === 'auth-mode') {
      ui.authMode = target.dataset.mode === 'signup' ? 'signup' : 'signin';
      ui.errorKey = '';
      ui.noticeKey = '';
      render();
      return;
    }
    if (action === 'signout') {
      ui.noticeKey = '';
      ui.errorKey = '';
      await account.signOut();
      return;
    }
    if (action === 'sync-now') {
      ui.errorKey = '';
      ui.noticeKey = '';
      await account.syncNow();
      render();
      return;
    }
    if (action === 'language') {
      area.setLanguage(target.dataset.value === 'de' ? 'de' : 'en');
      return;
    }
    if (action === 'explicit') {
      account.updateSettings({ explicitFilter: target.dataset.value === 'clean' ? 'clean' : 'all' });
      return;
    }
    if (action === 'private') {
      const current = account.getSettings().privateSession;
      account.updateSettings({ privateSession: !current });
      return;
    }
    if (action === 'notify') {
      const key = String(target.dataset.key || '');
      if (!NOTIFICATION_TYPES.includes(key)) return;
      const current = /** @type {Record<string, boolean>} */ (account.getSettings().notifications)[key] === true;
      account.updateSettings({ notifications: { [key]: !current } });
      return;
    }
    if (action === 'notify-permission') {
      ui.permission = await requestNotificationPermission();
      render();
    }
  }

  /** @param {Event} event */
  function onInput(event) {
    const target = /** @type {any} */ (event.target);
    const field = target && target.dataset ? target.dataset.field : null;
    if (!field) return;
    if (field === 'email') ui.email = String(target.value || '');
    if (field === 'password') ui.password = String(target.value || '');
    if (field === 'displayName') ui.displayName = String(target.value || '');
  }

  /** @param {Event} event */
  async function onSubmit(event) {
    event.preventDefault();
    if (!root) return;
    const form = /** @type {any} */ (event.target);
    if (!form || !form.dataset) return;
    const kind = form.dataset.form;
    if (kind === 'auth') {
      const email = String(form.querySelector('[data-field="email"]')?.value || '').trim();
      const password = String(form.querySelector('[data-field="password"]')?.value || '');
      ui.email = email;
      ui.password = password;
      ui.busy = true;
      ui.errorKey = '';
      ui.noticeKey = '';
      render();
      try {
        if (ui.authMode === 'signup') {
          const result = await account.signUp(email, password);
          ui.password = '';
          if (result.needsConfirmation) ui.noticeKey = 'account.confirm';
        } else {
          await account.signIn(email, password);
          ui.password = '';
        }
      } catch (error) {
        const code = error && typeof (/** @type {any} */ (error).code) === 'string' ? /** @type {any} */ (error).code : 'unavailable';
        setError(/** @type {Record<string, string>} */ (ERROR_KEYS)[code] || 'common.error');
      } finally {
        ui.busy = false;
        render();
      }
      return;
    }
    if (kind === 'profile-name') {
      const input = form.querySelector('[data-field="displayName"]');
      account.updateProfile({ displayName: input ? input.value : ui.displayName });
      ui.errorKey = '';
      ui.noticeKey = 'profile.saved';
      render();
    }
  }

  return {
    /** @param {HTMLElement} element */
    mount(element) {
      root = element;
      ui.permission = getNotificationPermission();
      const boundClick = onClick;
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
      unsubs.push(account.onChange(() => render()));
      unsubs.push(i18n.onLocaleChange(() => render()));
      render();
    },
    destroy() {
      for (const off of unsubs) off();
      unsubs = [];
      root = null;
    },
    render,
  };
}
