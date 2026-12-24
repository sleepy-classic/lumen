import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { useT } from '../lib/i18n';
import { ensureCommunity, type CommunityRuntime } from '../lib/community';
import { supabaseConfigured } from '../lib/supabase-config';
import { player } from '../lib/player';
import * as store from '../lib/store';
import { likedCount, listManualPlaylists } from '../lib/library';

type Tab = 'account' | 'friends' | 'together';

const TABS: Array<{ id: Tab; labelKey: string }> = [
  { id: 'account', labelKey: 'communityTabAccount' },
  { id: 'friends', labelKey: 'communityTabFriends' },
  { id: 'together', labelKey: 'communityTabTogether' },
];

/* Real shell player adapter for listen-together rooms. */
function makeShellPlayerAdapter() {
  return {
    getState() {
      const snap = player.getSnapshot();
      const full = store.resolveTrack(snap.currentId);
      return {
        track: full ? { id: full.id, title: full.title, artist: full.artist, licence: full.license.code } : null,
        positionMs: Math.max(0, Math.round(player.getPosition() * 1000)),
        playing: player.isPlaying(),
      };
    },
    play(track: { id?: string } | null, positionMs = 0) {
      const full = track && store.resolveTrack(track.id);
      if (!full) return;
      player.playTrack(full);
      if (positionMs > 200) {
        window.setTimeout(() => {
          if (player.getSnapshot().currentId === full.id) player.seek(positionMs / 1000);
        }, 250);
      }
    },
    pause() {
      player.pause();
    },
    seek(positionMs: number) {
      player.seek(Math.max(0, positionMs) / 1000);
    },
  };
}

export function CommunityPage() {
  const { t } = useT();
  const [tab, setTab] = useState<Tab>('account');
  const [runtime, setRuntime] = useState<CommunityRuntime | null>(null);
  const [failed, setFailed] = useState(false);
  const mountRef = useRef<HTMLDivElement>(null);
  const configured = supabaseConfigured();

  useEffect(() => {
    let alive = true;
    ensureCommunity()
      .then((rt) => {
        if (alive) setRuntime(rt);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!runtime) return;
    const host = mountRef.current;
    if (!host) return;
    let cancelled = false;
    let view: { mount(el: HTMLElement): void; destroy(): void } | null = null;

    const mount = async () => {
      let next: { mount(el: HTMLElement): void; destroy(): void } | null = null;
      if (tab === 'account') {
        const mod = await import('../features/account/index.js');
        next = mod.createAccountView({
          area: runtime.area,
          summary: () => ({ playlists: listManualPlaylists().length, likes: likedCount() }),
        });
      } else if (tab === 'friends') {
        const mod = await import('../features/social/index.js');
        next = mod.createFriendsView({ area: runtime.area, social: runtime.social, i18n: runtime.area.i18n });
      } else {
        const mod = await import('../features/social/index.js');
        const catalog = runtime.catalog.filter((track) => runtime.bridge.isAllowed(track));
        next = mod.createTogetherView({
          area: runtime.area,
          social: runtime.social,
          i18n: runtime.area.i18n,
          catalog,
          player: makeShellPlayerAdapter(),
          makeTransport: runtime.makeTransport,
        });
      }
      if (cancelled || !mountRef.current) {
        next?.destroy();
        return;
      }
      view = next;
      next?.mount(mountRef.current);
    };
    void mount().catch(() => {
      if (!cancelled) setFailed(true);
    });

    return () => {
      cancelled = true;
      view?.destroy();
      view = null;
    };
  }, [runtime, tab]);

  return (
    <div className="page page-community" data-community-tab={tab}>
      <header className="page-head">
        <h1 className="page-title">{t('communityTitle')}</h1>
        <p className="page-sub">{t('communitySub')}</p>
      </header>

      <div className="tabs glass glass-2" role="tablist" aria-label={t('communityTitle')}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab ${tab === item.id ? 'is-active' : ''}`}
            data-community-tab-btn={item.id}
            onClick={() => setTab(item.id)}
          >
            <span>{t(item.labelKey)}</span>
          </button>
        ))}
      </div>

      {!configured && (
        <p className="note glass glass-1 community-sync-note" role="status" data-sync-off>
          <Icon name="info" size={16} />
          <span>
            <strong>{t('settingsSyncOffTitle')}</strong> — {t('settingsSyncOffBody')}
          </span>
        </p>
      )}

      {failed ? (
        <div className="note glass glass-1" role="alert">
          {t('toastGenericError')}
        </div>
      ) : !runtime ? (
        <div className="note glass glass-1" role="status" aria-busy="true">
          {t('loading')}…
        </div>
      ) : null}

      <div ref={mountRef} className="lm-area community-mount" data-community-view={tab} />
    </div>
  );
}
