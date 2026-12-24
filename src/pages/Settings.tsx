import { useEffect, useState } from 'react';
import { Icon } from '../components/Icon';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { THEMES, normalizeHex } from '../lib/theme';
import { storageInfo, syncStorageSupported, type StorageInfo } from '../lib/offline';
import { clearOffline } from '../lib/actions';
import * as sync from '../lib/sync';
import { showToast } from '../lib/ui';
import { fmtBytes, fmtDate } from '../lib/format';
import { catalogStats } from '../lib/catalog';
import type { Lang, MotionPref, ThemeId } from '../lib/types';

const ACCENTS = ['#ff7a59', '#ffb454', '#5eead4', '#7dd3fc', '#f472b6', '#a78bfa', '#86efac', '#f87171'];
const MOTIONS: MotionPref[] = ['full', 'calm', 'off'];

function SyncCard() {
  const { t, lang } = useT();
  const info = store.useStore((s) => s.sync);
  const configured = sync.syncConfigured();
  const session = sync.currentSession();
  const [email, setEmail] = useState(session?.email || '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const doSync = async (announce = true) => {
    await sync.pullPlaylists();
    await sync.pushPlaylists();
    if (announce) showToast(t('toastSyncDone'));
  };

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      const msg = (e as Error)?.message || 'error';
      if (msg === 'confirm-email') showToast(t('toastConfirmEmail'));
      else {
        setError(msg);
        showToast(t('toastSyncError', { msg }));
      }
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    run(async () => {
      const s = await sync.signIn(email.trim(), password);
      setPassword('');
      await doSync(false);
      showToast(t('toastSignedIn', { email: s.user.email || email.trim() }));
    });

  const signUp = () =>
    run(async () => {
      const s = await sync.signUp(email.trim(), password);
      setPassword('');
      await doSync(false);
      showToast(t('toastSignedIn', { email: s.user.email || email.trim() }));
    });

  return (
    <section className="set-card glass glass-2" aria-labelledby="set-sync">
      <h2 className="set-title" id="set-sync">
        {t('settingsSync')}
      </h2>
      {!configured ? (
        <>
          <p className="set-lead">{t('settingsSyncOffTitle')}</p>
          <p className="set-hint">{t('settingsSyncOffBody')}</p>
        </>
      ) : info.email ? (
        <>
          <p className="set-lead">{t('settingsSyncedAs', { email: info.email })}</p>
          <p className="set-hint">{info.lastSync ? t('settingsLastSync', { when: fmtDate(info.lastSync, lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) }) : t('settingsNeverSynced')}</p>
          <div className="action-row">
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => run(() => doSync(true))}>
              <Icon name="recap" size={18} />
              <span>{t('settingsSyncNow')}</span>
            </button>
            <button
              type="button"
              className="btn btn-quiet"
              disabled={busy}
              onClick={() => {
                sync.signOut();
                store.setSync({});
                showToast(t('toastSignedOut'));
              }}
            >
              <Icon name="logout" size={18} />
              <span>{t('settingsSignOut')}</span>
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="set-hint">{t('settingsSyncIntro')}</p>
          <form
            className="form-col"
            onSubmit={(e) => {
              e.preventDefault();
              if (email.trim() && password) void signIn();
            }}
          >
            <label className="field">
              <span className="field-label">{t('settingsEmail')}</span>
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" inputMode="email" required />
            </label>
            <label className="field">
              <span className="field-label">{t('settingsPassword')}</span>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" minLength={6} required />
            </label>
            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}
            <div className="action-row">
              <button type="submit" className="btn btn-primary" disabled={busy || !email.trim() || password.length < 6}>
                {t('settingsSignIn')}
              </button>
              <button type="button" className="btn btn-quiet" disabled={busy || !email.trim() || password.length < 6} onClick={() => void signUp()}>
                {t('settingsSignUp')}
              </button>
            </div>
          </form>
        </>
      )}
    </section>
  );
}

export function Settings() {
  const { t, lang } = useT();
  const settings = store.useStore((s) => s.settings);
  const pinnedCount = store.useStore((s) => s.pinned.length);
  const [accentInput, setAccentInput] = useState(settings.customAccent || '');
  const [accentError, setAccentError] = useState('');
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [clearing, setClearing] = useState(false);

  useEffect(() => {
    setAccentInput(settings.customAccent || '');
  }, [settings.customAccent]);

  useEffect(() => {
    let alive = true;
    storageInfo().then((s) => {
      if (alive) setStorage(s);
    });
    return () => {
      alive = false;
    };
  }, [pinnedCount]);

  const applyAccent = (value: string) => {
    const hex = normalizeHex(value);
    if (!hex) {
      setAccentError(t('settingsInvalidHex'));
      return;
    }
    setAccentError('');
    store.setSettings({ customAccent: hex });
  };

  const currentHex = normalizeHex(accentInput) || settings.customAccent || '#7fdcff';

  return (
    <div className="page page-settings">
      <header className="page-head">
        <h1 className="page-title">{t('settingsTitle')}</h1>
        <p className="page-sub">{t('settingsSub')}</p>
      </header>

      <section className="set-card glass glass-2" aria-labelledby="set-theme">
        <h2 className="set-title" id="set-theme">
          {t('settingsTheme')}
        </h2>
        <p className="set-hint">{t('settingsThemeHint')}</p>
        <div className="theme-grid" role="group" aria-label={t('settingsTheme')}>
          {THEMES.map((th) => {
            const selected = settings.theme === th.id;
            return (
              <button
                key={th.id}
                type="button"
                className={`theme-tile ${selected ? 'is-active' : ''}`}
                aria-pressed={selected}
                onClick={() => store.setSettings({ theme: th.id as ThemeId })}
              >
                <span className="theme-prev" style={{ background: `linear-gradient(140deg, ${th.swatch[0]} 0%, ${th.swatch[1]} 58%, ${th.swatch[2]} 100%)` }} aria-hidden="true">
                  <span className="theme-prev-glass" style={{ background: th.vars['--glass-tint'], borderColor: th.vars['--glass-edge'] }} />
                </span>
                <span className="theme-name">{th.name[lang]}</span>
                {selected && (
                  <span className="theme-check" aria-hidden="true">
                    <Icon name="check" size={14} />
                  </span>
                )}
                {settings.customAccent && selected && <span className="sr-only">{t('settingsAccentOn')}</span>}
              </button>
            );
          })}
        </div>
      </section>

      <section className="set-card glass glass-2" aria-labelledby="set-accent">
        <h2 className="set-title" id="set-accent">
          {t('settingsCustomAccent')}
        </h2>
        <p className="set-hint">{t('settingsCustomAccentHint')}</p>
        <div className="accent-row">
          <label className="color-well" title={t('settingsCustomAccent')}>
            <input type="color" value={currentHex} onChange={(e) => applyAccent(e.target.value)} aria-label={t('settingsCustomAccent')} />
            <span aria-hidden="true" style={{ background: currentHex }} />
          </label>
          <form
            className="accent-form"
            onSubmit={(e) => {
              e.preventDefault();
              applyAccent(accentInput);
            }}
          >
            <input
              className="input accent-input"
              value={accentInput}
              onChange={(e) => {
                setAccentInput(e.target.value);
                setAccentError('');
              }}
              placeholder="#ff7a59"
              aria-label={t('settingsCustomAccent')}
              aria-invalid={Boolean(accentError)}
              maxLength={7}
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
            />
            <button type="submit" className="btn btn-primary">
              {t('settingsApply')}
            </button>
          </form>
        </div>
        {accentError && (
          <p className="form-error" role="alert">
            {accentError}
          </p>
        )}
        <div className="swatch-row" role="group" aria-label={t('settingsCustomAccent')}>
          {ACCENTS.map((hex) => (
            <button
              key={hex}
              type="button"
              className={`swatch ${settings.customAccent === hex ? 'is-active' : ''}`}
              style={{ background: hex }}
              onClick={() => applyAccent(hex)}
              aria-label={`${t('settingsCustomAccent')} ${hex}`}
              aria-pressed={settings.customAccent === hex}
            />
          ))}
        </div>
        {settings.customAccent && (
          <div className="action-row">
            <span className="set-lead">
              {t('settingsAccentOn')}: {settings.customAccent}
            </span>
            <button type="button" className="btn btn-quiet btn-sm" onClick={() => store.setSettings({ customAccent: null })}>
              {t('settingsResetAccent')}
            </button>
          </div>
        )}
      </section>

      <section className="set-card glass glass-2" aria-labelledby="set-lang">
        <h2 className="set-title" id="set-lang">
          {t('settingsLanguage')}
        </h2>
        <p className="set-hint">{t('settingsLanguageHint')}</p>
        <div className="seg" role="group" aria-label={t('settingsLanguage')}>
          {(['en', 'de'] as Lang[]).map((l) => (
            <button key={l} type="button" className={`seg-item ${settings.lang === l ? 'is-active' : ''}`} aria-pressed={settings.lang === l} onClick={() => store.setSettings({ lang: l })}>
              {l === 'en' ? 'English' : 'Deutsch'}
            </button>
          ))}
        </div>
      </section>

      <section className="set-card glass glass-2" aria-labelledby="set-play">
        <h2 className="set-title" id="set-play">
          {t('settingsPlayback')}
        </h2>
        <div className="switch-row">
          <div>
            <p className="set-lead">{t('settingsCrossfade')}</p>
            <p className="set-hint">{t('settingsCrossfadeHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.crossfade}
            aria-label={t('settingsCrossfade')}
            className={`switch ${settings.crossfade ? 'is-on' : ''}`}
            onClick={() => store.setSettings({ crossfade: !settings.crossfade })}
          >
            <span />
          </button>
        </div>
        <div className="motion-row">
          <div>
            <p className="set-lead">{t('settingsMotion')}</p>
            <p className="set-hint">{t('settingsMotionHint')}</p>
          </div>
          <div className="seg" role="group" aria-label={t('settingsMotion')}>
            {MOTIONS.map((m) => (
              <button key={m} type="button" className={`seg-item ${settings.motion === m ? 'is-active' : ''}`} aria-pressed={settings.motion === m} onClick={() => store.setSettings({ motion: m })}>
                {t('settingsMotion' + m.charAt(0).toUpperCase() + m.slice(1))}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="set-card glass glass-2" aria-labelledby="set-offline">
        <h2 className="set-title" id="set-offline">
          {t('settingsOffline')}
        </h2>
        <p className="set-hint">{t('settingsOfflineHint')}</p>
        <p className="set-lead">
          {t('settingsPinned', { n: pinnedCount })}
          {storage && syncStorageSupported() ? ` — ${t('settingsStorage', { size: fmtBytes(storage.usage, lang) })}` : ''}
        </p>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-quiet"
            disabled={clearing || pinnedCount === 0}
            onClick={async () => {
              setClearing(true);
              await clearOffline();
              const s = await storageInfo();
              setStorage(s);
              setClearing(false);
            }}
          >
            <Icon name="trash" size={18} />
            <span>{clearing ? t('settingsClearing') : t('settingsClearOffline')}</span>
          </button>
        </div>
      </section>

      <SyncCard />

      <section className="set-card glass glass-2" aria-labelledby="set-about">
        <h2 className="set-title" id="set-about">
          {t('settingsAbout')}
        </h2>
        <p className="set-hint">{t('settingsAboutBody')}</p>
        <div className="about-block">
          <p className="set-lead">{t('settingsInstall')}</p>
          <p className="set-hint">{t('settingsInstallBody')}</p>
        </div>
        <div className="about-block">
          <p className="set-lead">{t('settingsSource')}</p>
          <p className="set-hint">{t('settingsSourceBody', { tracks: catalogStats.tracks, albums: catalogStats.albums, artists: catalogStats.artists })}</p>
        </div>
        <p className="set-hint set-version">
          {t('settingsVersion', { v: '1.0.0' })} — {t('tagline')}
        </p>
      </section>
    </div>
  );
}
