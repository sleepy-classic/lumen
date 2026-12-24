import { useEffect, useState } from 'react';
import { Background } from './components/Background';
import { Shell } from './components/Shell';
import { NowPlaying } from './components/NowPlaying';
import { OverlaySheets, ToastHost } from './components/OverlaySheets';
import { Home } from './pages/Home';
import { Search } from './pages/Search';
import { Library } from './pages/Library';
import { PlaylistPage } from './pages/Playlist';
import { AlbumPage } from './pages/Album';
import { ArtistPage } from './pages/Artist';
import { MixPage } from './pages/Mix';
import { ForYouPage } from './pages/ForYou';
import { RecapPage } from './pages/Recap';
import { Settings } from './pages/Settings';
import { NotFound } from './pages/NotFound';
import { useRoute } from './lib/router';
import { useStore } from './lib/store';
import { applyTheme } from './lib/theme';
import { translate } from './lib/i18n';
import { showToast } from './lib/ui';
import { player } from './lib/player';

function renderRoute(path: string) {
  if (path === '/') return <Home />;
  if (path === '/search') return <Search />;
  if (path === '/library') return <Library />;
  if (path === '/for-you') return <ForYouPage />;
  if (path === '/recap') return <RecapPage />;
  if (path === '/settings') return <Settings />;
  let m = path.match(/^\/playlist\/([^/]+)$/);
  if (m) return <PlaylistPage id={decodeURIComponent(m[1])} />;
  m = path.match(/^\/album\/([^/]+)$/);
  if (m) return <AlbumPage id={decodeURIComponent(m[1])} />;
  m = path.match(/^\/artist\/([^/]+)$/);
  if (m) return <ArtistPage slug={decodeURIComponent(m[1])} />;
  m = path.match(/^\/mix\/([^/]+)$/);
  if (m) return <MixPage id={decodeURIComponent(m[1])} />;
  return <NotFound />;
}

export function App() {
  const route = useRoute();
  const settings = useStore((s) => s.settings);
  const [npOpen, setNpOpen] = useState(false);

  useEffect(() => {
    player.init();
  }, []);

  useEffect(() => {
    applyTheme(settings.theme, settings.customAccent);
  }, [settings.theme, settings.customAccent]);

  useEffect(() => {
    document.documentElement.lang = settings.lang;
  }, [settings.lang]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.path]);

  useEffect(() => {
    const onOnline = () => showToast(translate(settings.lang, 'online'));
    const onOffline = () => showToast(translate(settings.lang, 'offline'));
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [settings.lang]);

  return (
    <>
      <a
        href="#main"
        className="skip-link"
        onClick={(e) => {
          e.preventDefault();
          const main = document.getElementById('main');
          main?.focus();
          main?.scrollIntoView();
        }}
      >
        {translate(settings.lang, 'skipToContent')}
      </a>
      <Background />
      <Shell onOpenNowPlaying={() => setNpOpen(true)}>
        <div className="page-transition" key={route.path}>
          {renderRoute(route.path)}
        </div>
      </Shell>
      <NowPlaying open={npOpen} onClose={() => setNpOpen(false)} />
      <OverlaySheets />
      <ToastHost />
    </>
  );
}
