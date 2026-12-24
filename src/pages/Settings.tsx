import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { getDesignArea } from '../lib/design';
import { mountThemePanel, type ThemePanelView } from '../features/design/theme-panel.ts';
import { storageInfo, syncStorageSupported, type StorageInfo } from '../lib/offline';
import { clearOffline } from '../lib/actions';
import * as sync from '../lib/sync';
import { showToast } from '../lib/ui';
import { fmtBytes, fmtDate } from '../lib/format';
import { catalogStats } from '../lib/catalog';
import { player, usePlayer } from '../lib/player';
import { EQ_FREQS, EQ_PRESET_IDS, QUALITY_SETTINGS, SPEED_PRESETS } from '../features/player/audio-settings.ts';
import { t as playerT } from '../features/player/strings.ts';
import type { EqPresetId, QualitySetting } from '../features/player/types.ts';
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

const EQ_PRESET_LABEL: Record<EqPresetId, Parameters<typeof playerT>[1]> = {
  flat: 'presetFlat',
  bass: 'presetBass',
  vocal: 'presetVocal',
  rock: 'presetRock',
  jazz: 'presetJazz',
  electronic: 'presetElectronic',
  custom: 'presetCustom',
};

const QUALITY_LABEL: Record<QualitySetting, Parameters<typeof playerT>[1]> = {
  auto: 'qualityAuto',
  low: 'qualityLow',
  normal: 'qualityNormal',
  high: 'qualityHigh',
  lossless: 'qualityLossless',
};

export function Settings() {
  const { t, lang } = useT();
  const audio = usePlayer((s) => s);
  const pinnedCount = store.useStore((s) => s.pinned.length);
  const themeRef = useRef<HTMLDivElement>(null);
  const [storage, setStorage] = useState<StorageInfo | null>(null);
  const [clearing, setClearing] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    storageInfo().then((s) => {
      if (alive) setStorage(s);
    });
    return () => {
      alive = false;
    };
  }, [pinnedCount]);

  /* Paint the header first, then mount the heavy panel and cards on the next task. */
  useEffect(() => {
    const id = window.setTimeout(() => setReady(true), 0);
    return () => window.clearTimeout(id);
  }, []);

  /* Theme, accent, text size, motion, haptics and language come from the design area. */
  useEffect(() => {
    if (!ready) return;
    const el = themeRef.current;
    if (!el) return;
    const view: ThemePanelView = mountThemePanel(el, getDesignArea());
    return () => view.destroy();
  }, [ready]);

  return (
    <div className="page page-settings">
      <header className="page-head">
        <h1 className="page-title">{t('settingsTitle')}</h1>
        <p className="page-sub">{t('settingsSub')}</p>
      </header>

      <div ref={themeRef} className="settings-theme-mount" />

      {ready && (
        <>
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
            aria-checked={audio.crossfadeSeconds > 0}
            aria-label={t('settingsCrossfade')}
            className={`switch ${audio.crossfadeSeconds > 0 ? 'is-on' : ''}`}
            onClick={() => player.updateAudioSettings({ crossfadeSeconds: audio.crossfadeSeconds > 0 ? 0 : 4 })}
          >
            <span />
          </button>
        </div>
      </section>

      <section className="set-card glass glass-2" aria-labelledby="set-sound">
        <h2 className="set-title" id="set-sound">
          {playerT(lang, 'sound')}
        </h2>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'gapless')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.gapless}
            aria-label={playerT(lang, 'gapless')}
            className={`switch ${audio.gapless ? 'is-on' : ''}`}
            onClick={() => player.updateAudioSettings({ gapless: !audio.gapless })}
          >
            <span />
          </button>
        </div>
        <label className="field">
          <span className="field-label">{playerT(lang, 'speed')}</span>
          <select className="input" value={audio.speed} onChange={(e) => player.updateAudioSettings({ speed: Number(e.target.value) })}>
            {SPEED_PRESETS.map((rate) => (
              <option key={rate} value={rate}>
                {rate}×
              </option>
            ))}
          </select>
        </label>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'equalizer')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.eq.enabled}
            aria-label={playerT(lang, 'eqEnable')}
            className={`switch ${audio.eq.enabled ? 'is-on' : ''}`}
            onClick={() => player.updateEq({ enabled: !audio.eq.enabled })}
          >
            <span />
          </button>
        </div>
        <label className="field">
          <span className="field-label">{playerT(lang, 'eqPreset')}</span>
          <select
            className="input"
            value={audio.eq.preset}
            disabled={!audio.eq.enabled}
            onChange={(e) => player.updateEq({ preset: e.target.value as EqPresetId })}
          >
            {EQ_PRESET_IDS.map((id) => (
              <option key={id} value={id}>
                {playerT(lang, EQ_PRESET_LABEL[id])}
              </option>
            ))}
          </select>
        </label>
        {audio.eq.enabled && (
          <div className="eq-grid">
            {EQ_FREQS.map((freq, i) => (
              <label key={freq} className="eq-band">
                <span className="eq-band-top">
                  <span>{freq >= 1000 ? `${freq / 1000}k` : freq}</span>
                  <span>{audio.eq.gains[i] > 0 ? '+' : ''}{audio.eq.gains[i]} dB</span>
                </span>
                <input
                  type="range"
                  className="set-range"
                  min={-12}
                  max={12}
                  step={1}
                  value={audio.eq.gains[i] ?? 0}
                  onChange={(e) => {
                    const gains = [...audio.eq.gains];
                    gains[i] = Number(e.target.value);
                    player.updateEq({ preset: 'custom', gains });
                  }}
                  aria-label={playerT(lang, 'bandLabel', { freq })}
                />
              </label>
            ))}
          </div>
        )}
        <label className="field">
          <span className="field-label">
            <span>{playerT(lang, 'bassBoost')}</span>
            <span>{playerT(lang, 'bassBoostValue', { db: audio.bassBoostDb })}</span>
          </span>
          <input
            type="range"
            className="set-range"
            min={0}
            max={12}
            step={1}
            value={audio.bassBoostDb}
            onChange={(e) => player.updateAudioSettings({ bassBoostDb: Number(e.target.value) })}
          />
        </label>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'normalize')}</p>
            <p className="set-hint">{playerT(lang, 'normalizeHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.normalizeLoudness}
            aria-label={playerT(lang, 'normalize')}
            className={`switch ${audio.normalizeLoudness ? 'is-on' : ''}`}
            onClick={() => player.updateAudioSettings({ normalizeLoudness: !audio.normalizeLoudness })}
          >
            <span />
          </button>
        </div>
        {audio.normalizeLoudness && (
          <label className="field">
            <span className="field-label">
              <span>{playerT(lang, 'targetLoudness')}</span>
              <span>{playerT(lang, 'targetLoudnessValue', { value: audio.targetLoudness })}</span>
            </span>
            <input
              type="range"
              className="set-range"
              min={-24}
              max={-9}
              step={1}
              value={audio.targetLoudness}
              onChange={(e) => player.updateAudioSettings({ targetLoudness: Number(e.target.value) })}
            />
          </label>
        )}
        <label className="field">
          <span className="field-label">{playerT(lang, 'quality')}</span>
          <select className="input" value={audio.quality} onChange={(e) => player.updateAudioSettings({ quality: e.target.value as QualitySetting })}>
            {QUALITY_SETTINGS.map((q) => (
              <option key={q} value={q}>
                {playerT(lang, QUALITY_LABEL[q])}
              </option>
            ))}
          </select>
        </label>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'dataSaver')}</p>
            <p className="set-hint">{playerT(lang, 'dataSaverHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.dataSaver}
            aria-label={playerT(lang, 'dataSaver')}
            className={`switch ${audio.dataSaver ? 'is-on' : ''}`}
            onClick={() => player.setDataSaver(!audio.dataSaver)}
          >
            <span />
          </button>
        </div>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'coverBackground')}</p>
            <p className="set-hint">{playerT(lang, 'coverBackgroundHint')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.coverBackground}
            aria-label={playerT(lang, 'coverBackground')}
            className={`switch ${audio.coverBackground ? 'is-on' : ''}`}
            onClick={() => player.updateAudioSettings({ coverBackground: !audio.coverBackground })}
          >
            <span />
          </button>
        </div>
        <div className="switch-row">
          <div>
            <p className="set-lead">{playerT(lang, 'visualizer')}</p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={audio.visualizer}
            aria-label={playerT(lang, 'visualizer')}
            className={`switch ${audio.visualizer ? 'is-on' : ''}`}
            onClick={() => player.updateAudioSettings({ visualizer: !audio.visualizer })}
          >
            <span />
          </button>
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
        </>
      )}
    </div>
  );
}
