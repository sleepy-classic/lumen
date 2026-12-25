import { lazy, Suspense, useEffect, useState } from 'react';
import { Background } from './components/Background';
import { Shell } from './components/Shell';
import { OverlaySheets, ToastHost } from './components/OverlaySheets';
import { useRoute, useLocationHash } from './lib/router';
import { useStore } from './lib/store';
import * as store from './lib/store';
import { registerPlaybackBridgeLoader } from './lib/playback-gate';
import { translate } from './lib/i18n';
import { showToast } from './lib/ui';
import { player } from './lib/player';
import { setLibraryLocale } from './lib/library';
import { loadShows, scheduleShowsLoad } from './lib/shows';
import { Home } from './pages/Home';
import { Settings } from './pages/Settings';

const CommunityPage = lazy(() => import('./pages/Community').then((m) => ({ default: m.CommunityPage })));
const SharedLinkPage = lazy(() => import('./pages/SharedLink').then((m) => ({ default: m.SharedLinkPage })));
const StatsPage = lazy(() => import('./pages/Stats').then((m) => ({ default: m.StatsPage })));
const DownloadsPage = lazy(() => import('./pages/Downloads').then((m) => ({ default: m.DownloadsPage })));
const FollowingPage = lazy(() => import('./pages/Following').then((m) => ({ default: m.FollowingPage })));
const ArtistsPage = lazy(() => import('./pages/Artists').then((m) => ({ default: m.ArtistsPage })));
const ShowPage = lazy(() => import('./pages/Show').then((m) => ({ default: m.ShowPage })));

const DiscoverPage = lazy(() => import('./pages/Discover').then((m) => ({ default: m.DiscoverPage })));
const Library = lazy(() => import('./pages/Library').then((m) => ({ default: m.Library })));
const PlaylistPage = lazy(() => import('./pages/Playlist').then((m) => ({ default: m.PlaylistPage })));
const AlbumPage = lazy(() => import('./pages/Album').then((m) => ({ default: m.AlbumPage })));
const ArtistPage = lazy(() => import('./pages/Artist').then((m) => ({ default: m.ArtistPage })));
const MixPage = lazy(() => import('./pages/Mix').then((m) => ({ default: m.MixPage })));
const ForYouPage = lazy(() => import('./pages/ForYou').then((m) => ({ default: m.ForYouPage })));
const RecapPage = lazy(() => import('./pages/Recap').then((m) => ({ default: m.RecapPage })));
const NotFound = lazy(() => import('./pages/NotFound').then((m) => ({ default: m.NotFound })));
const NowPlaying = lazy(() => import('./components/NowPlaying').then((m) => ({ default: m.NowPlaying })));

function renderRoute(path: string) {
  if (path === '/') return <Home />;
  if (path === '/search' || path === '/discover/search') return <DiscoverPage view="search" />;
  if (path === '/discover' || path === '/discover/home') return <DiscoverPage view="home" />;
  if (path === '/discover/browse') return <DiscoverPage view="browse" />;
  if (path === '/discover/mixes') return <DiscoverPage view="mixes" />;
  if (path === '/discover/radio') return <DiscoverPage view="radio" />;
  if (path === '/discover/prompt') return <DiscoverPage view="prompt" />;
  let m = path.match(/^\/discover\/(genre|mood|collection|country)\/([^/]+)$/);
  if (m) return <DiscoverPage view="browse" browseKind={m[1] as 'genre' | 'mood' | 'collection' | 'country'} browseId={decodeURIComponent(m[2])} />;
  if (path === '/artists') return <ArtistsPage />;
  if (path === '/library') return <Library />;
  if (path === '/for-you') return <ForYouPage />;
  if (path === '/recap') return <RecapPage />;
  if (path === '/stats') return <StatsPage />;
  if (path === '/downloads') return <DownloadsPage />;
  if (path === '/following') return <FollowingPage />;
  if (path === '/settings') return <Settings />;
  if (path === '/community') return <CommunityPage />;
  m = path.match(/^\/playlist\/([^/]+)$/);
  if (m) return <PlaylistPage id={decodeURIComponent(m[1])} />;
  m = path.match(/^\/album\/([^/]+)$/);
  if (m) return <AlbumPage id={decodeURIComponent(m[1])} />;
  m = path.match(/^\/artist\/([^/]+)$/);
  if (m) return <ArtistPage slug={decodeURIComponent(m[1])} />;
  m = path.match(/^\/show\/([^/]+)$/);
  if (m) return <ShowPage id={decodeURIComponent(m[1])} />;
  m = path.match(/^\/mix\/([^/]+)$/);
  if (m) return <MixPage id={decodeURIComponent(m[1])} />;
  return <NotFound />;
}

export function App() {
  const route = useRoute();
  const hash = useLocationHash();
  const sharedHash = hash.startsWith('#/playlist/') || hash.startsWith('#/story/track/') ? hash : '';
  const settings = useStore((s) => s.settings);
  const [npOpen, setNpOpen] = useState(false);
  const [npMounted, setNpMounted] = useState(false);

  useEffect(() => {
    player.init();
  }, []);

  /* Live concerts load lazily after the first paint. A restored queue with
     live tracks waits for the file, then resolves its titles again. */
  useEffect(() => {
    scheduleShowsLoad();
    const ids = store.getState().queue.ids;
    if (ids.some((id) => id.startsWith('live:'))) {
      void loadShows().then(() => {
        player.init();
      });
    }
  }, []);

  /* Account + social stay lazy: load on the first track start or a community view. */
  useEffect(() => {
    registerPlaybackBridgeLoader(() => import('./lib/community').then((m) => m.ensureCommunityBridge()));
  }, []);

	/* The audio engine is split out of the initial home load; other pages use it at once. */
	useEffect(() => {
		if (route.path !== '/') player.prepare();
	}, [route.path]);


  useEffect(() => {
    player.setLocale(settings.lang);
    void setLibraryLocale(settings.lang);
  }, [settings.lang]);

  useEffect(() => {
    document.documentElement.lang = settings.lang;
  }, [settings.lang]);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [route.path, sharedHash]);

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
      <Shell
        onOpenNowPlaying={() => {
          setNpMounted(true);
          setNpOpen(true);
        }}
      >
        <div className="page-transition" key={route.path + sharedHash}>
          <Suspense fallback={<div className="page" aria-busy="true" />}>
            {sharedHash ? <SharedLinkPage hash={sharedHash} /> : renderRoute(route.path)}
          </Suspense>
        </div>
      </Shell>
      {npMounted && (
        <Suspense fallback={null}>
          <NowPlaying open={npOpen} onClose={() => setNpOpen(false)} />
        </Suspense>
      )}
      <OverlaySheets />
      <ToastHost />
    </>
  );
}
