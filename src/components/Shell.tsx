import { Link } from './Link';
import { Icon, Logo, type IconName } from './Icon';
import { useT } from '../lib/i18n';
import { useStore } from '../lib/store';
import { likedCount, useLibraryVersion } from '../lib/library';
import { useRoute } from '../lib/router';
import { PlayerBar } from './PlayerBar';
import { catalogStats } from '../lib/catalog';

const TABS: Array<{ to: string; key: string; icon: IconName; match: (p: string) => boolean }> = [
  { to: '/', key: 'navHome', icon: 'home', match: (p) => p === '/' || p.startsWith('/mix/') || p.startsWith('/album/') || p.startsWith('/artist/') || p.startsWith('/playlist/') },
  { to: '/search', key: 'navSearch', icon: 'search', match: (p) => p === '/search' || p.startsWith('/discover') },
  { to: '/library', key: 'navLibrary', icon: 'library', match: (p) => p === '/library' || p === '/recap' || p === '/stats' || p === '/downloads' || p === '/following' },
  { to: '/for-you', key: 'navForYou', icon: 'sparkles', match: (p) => p === '/for-you' },
];

export function TopBar() {
  const { t } = useT();
  const path = useRoute().path;
  return (
    <header className="topbar glass glass-2" data-testid="topbar">
      <Link to="/" className="brand" aria-label={t('brandAria')}>
        <Logo size={27} />
        <span className="brand-word">lumen</span>
      </Link>
      <span className="topbar-live" aria-hidden="true"><span className="topbar-live-dot" />prism</span>
      <Link to="/settings" className={`icon-btn topbar-gear ${path === '/settings' ? 'is-on' : ''}`} aria-label={t('navSettings')} aria-current={path === '/settings' ? 'page' : undefined}>
        <Icon name="settings" size={21} />
      </Link>
    </header>
  );
}

export function Dock() {
  const { t } = useT();
  const path = useRoute().path;
  const activeIndex = Math.max(0, TABS.findIndex((tab) => tab.match(path)));
  return (
    <nav className="dock glass glass-4" aria-label={t('navPrimary')} style={{ ['--dock-index' as string]: activeIndex }}>
      <span className="dock-lens" aria-hidden="true" />
      {TABS.map((tab) => {
        const active = tab.match(path);
        return (
          <Link key={tab.to} to={tab.to} className={`dock-item ${active ? 'is-active' : ''}`} aria-current={active ? 'page' : undefined}>
            <span className="dock-icon">
              <Icon name={tab.icon} size={22} filled={false} />
            </span>
            <span className="dock-label">{t(tab.key)}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function Rail() {
  const { t } = useT();
  const path = useRoute().path;
  useLibraryVersion();
  const pinnedCount = useStore((s) => s.pinned.length);
  const counts = `${likedCount()}/${pinnedCount}`;
  const items: Array<{ to: string; key: string; icon: IconName; active: boolean }> = [
    { to: '/', key: 'navHome', icon: 'home', active: path === '/' },
    { to: '/search', key: 'navSearch', icon: 'search', active: path === '/search' },
    { to: '/discover', key: 'navDiscover', icon: 'disc', active: path.startsWith('/discover') },
    { to: '/library', key: 'navLibrary', icon: 'library', active: path === '/library' || path.startsWith('/playlist/') },
    { to: '/for-you', key: 'navForYou', icon: 'sparkles', active: path === '/for-you' },
    { to: '/recap', key: 'navRecap', icon: 'recap', active: path === '/recap' },
    { to: '/stats', key: 'navStats', icon: 'sparkles', active: path === '/stats' },
    { to: '/following', key: 'navFollowing', icon: 'heart', active: path === '/following' || path.startsWith('/artist/') },
    { to: '/downloads', key: 'navDownloads', icon: 'download', active: path === '/downloads' },
    { to: '/community', key: 'navCommunity', icon: 'user', active: path === '/community' },
    { to: '/settings', key: 'navSettings', icon: 'settings', active: path === '/settings' },
  ];
  const active = Math.max(0, items.findIndex((it) => it.active));
  return (
    <aside className="rail glass glass-3" aria-label={t('navPrimary')} style={{ ['--rail-index' as string]: active }}>
      <Link to="/" className="brand rail-brand" aria-label={t('brandAria')}>
        <Logo size={36} />
        <span className="brand-word">lumen</span>
      </Link>
      <span className="rail-tag">liquid radio</span>
      <nav className="rail-nav" aria-label={t('navPrimary')}>
        <span className="rail-lens" aria-hidden="true" />
        {items.map((it) => (
          <Link key={it.to} to={it.to} className={`rail-item ${it.active ? 'is-active' : ''}`} aria-current={it.active ? 'page' : undefined}>
            <Icon name={it.icon} size={19} />
            <span>{t(it.key)}</span>
          </Link>
        ))}
      </nav>
      <div className="rail-foot" data-counts={counts}>
        <p className="rail-credit">{t('homeCredit')}</p>
        <p className="rail-stats">
          {catalogStats.tracks} {t('homeStatTracks')} · {catalogStats.albums} {t('homeStatAlbums')}
        </p>
      </div>
    </aside>
  );
}

export function Shell({ children, onOpenNowPlaying }: { children: React.ReactNode; onOpenNowPlaying: () => void }) {
  const playerActive = useStore((s) => s.queue.ids.length > 0);
  return (
    <div className={`app ${playerActive ? 'has-player' : ''}`}>
      <Rail />
      <div className="shell">
        <TopBar />
        <main id="main" className="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <PlayerBar onOpenNowPlaying={onOpenNowPlaying} />
      <Dock />
    </div>
  );
}
