import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { getDesignArea } from '../lib/design';
import { mountThemePanel, type ThemePanelView } from '../features/design/theme-panel.ts';
import { storageInfo, syncStorageSupported, type StorageInfo } from '../lib/offline';
import { clearOffline } from '../lib/actions';
import { Link } from '../components/Link';
import { supabaseConfigured } from '../lib/supabase-config';
import { fmtBytes } from '../lib/format';
import { catalogStats } from '../lib/catalog';
import { player, usePlayer } from '../lib/player';
import { EQ_FREQS, EQ_PRESET_IDS, QUALITY_SETTINGS, SPEED_PRESETS } from '../features/player/audio-settings.ts';
import { t as playerT } from '../features/player/strings.ts';
import type { EqPresetId, QualitySetting } from '../features/player/types.ts';
function CommunityCard() {
  const { t } = useT();
  const configured = supabaseConfigured();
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
      ) : (
        <p className="set-hint">{t('settingsSyncIntro')}</p>
      )}
      <div className="action-row">
        <Link to="/community" className="btn btn-primary">
          <Icon name="user" size={18} />
          <span>{t('settingsOpenCommunity')}</span>
        </Link>
      </div>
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
          <Link to="/downloads" className="btn btn-primary">
            <Icon name="download" size={18} />
            <span>{t('settingsStorageManager')}</span>
          </Link>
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

      <section className="set-card glass glass-2" aria-labelledby="set-explore">
        <h2 className="set-title" id="set-explore">
          {t('settingsExplore')}
        </h2>
        <div className="action-row">
          <Link to="/stats" className="btn btn-quiet">
            <Icon name="sparkles" size={18} />
            <span>{t('settingsExploreStats')}</span>
          </Link>
          <Link to="/following" className="btn btn-quiet">
            <Icon name="heart" size={18} />
            <span>{t('settingsExploreFollowing')}</span>
          </Link>
          <Link to="/downloads" className="btn btn-quiet">
            <Icon name="download" size={18} />
            <span>{t('settingsExploreDownloads')}</span>
          </Link>
        </div>
      </section>

      <CommunityCard />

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
