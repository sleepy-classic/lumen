import { useMemo } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { Art } from '../components/Art';
import { MixCard, SectionHead } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { player } from '../lib/player';
import { albums, albumTracks, genres, mixes, tracks, type MixDef } from '../lib/catalog';
import { buildForYou } from '../lib/mixes';
import { fmtDate, greetingKey } from '../lib/format';
import type { Track } from '../lib/types';

const HERO_PALETTE: [string, string, string] = ['#ffd27d', '#ff8a66', '#7c8cff'];

export function Home() {
  const { t, lang } = useT();
  const appState = store.useStore((s) => s);
  const forYou = useMemo(() => buildForYou(appState), [appState.history, appState.trackCache, appState.likes]);
  const recent = useMemo(() => store.recentlyPlayed(5), [appState.history, appState.trackCache]);
  const fresh = useMemo<Track[]>(() => {
    const sorted = [...albums].sort((a, b) => (b.year || 0) - (a.year || 0) || b.duration - a.duration);
    const out: Track[] = [];
    for (const a of sorted) {
      const first = albumTracks.get(a.id)?.[0];
      if (first && !out.some((x) => x.genre === first.genre)) out.push(first);
      if (out.length >= 6) break;
    }
    return out;
  }, []);

  const forYouTracks = forYou.trackIds.map((id) => store.resolveTrack(id)).filter((x): x is Track => Boolean(x));
  const recentIds = recent.map((x) => x.id);
  const freshIds = fresh.map((x) => x.id);
  const greeting = t('greeting' + greetingKey(new Date().getHours()).replace(/^./, (c) => c.toUpperCase()));
  const dateStr = fmtDate(Date.now(), lang, { weekday: 'long', day: 'numeric', month: 'long' });
  const heroSub =
    forYou.reason === 'fresh'
      ? t('homeForYouSubFresh')
      : forYou.topArtist && forYou.topGenre
        ? t('forYouBoth', { genre: forYou.topGenre, artist: forYou.topArtist })
        : forYou.topGenre
          ? t('homeForYouSubGenre', { genre: forYou.topGenre })
          : t('homeForYouSubArtist', { artist: forYou.topArtist || '' });

  const mixCards: MixDef[] = mixes;

  return (
    <div className="page page-home">
      <header className="hello">
        <p className="hello-date">{dateStr}</p>
        <h1 className="hello-title">{greeting}</h1>
      </header>

      <section className="hero glass glass-3" aria-labelledby="hero-title">
        <div className="hero-art" aria-hidden="true">
          <Art seed="for-you" palette={HERO_PALETTE} variant="orb" eager />
        </div>
        <div className="hero-copy">
          <p className="hero-kicker">{t('homeYourMix')}</p>
          <h2 id="hero-title" className="hero-title">
            {t('forYouTitle')}
          </h2>
          <p className="hero-sub">{heroSub}</p>
          <div className="hero-actions">
            <button type="button" className="btn btn-primary" onClick={() => player.playContext(forYou.trackIds, 0, 'foryou', '')} disabled={!forYouTracks.length}>
              <Icon name="play" size={18} />
              <span>{t('play')}</span>
            </button>
            <Link to="/for-you" className="btn btn-quiet">
              {t('homeOpenMix')}
            </Link>
          </div>
        </div>
      </section>

      <section className="section" aria-labelledby="mixes-title">
        <SectionHead title={t('homeMixes')} sub={t('homeMixesSub')} />
        <div className="hscroll" aria-label={t('homeMixes')}>
          {mixCards.map((m) => (
            <div className="hscroll-item" key={m.id}>
              <MixCard mix={m} />
            </div>
          ))}
        </div>
      </section>

      {recent.length > 0 && (
        <section className="section" aria-labelledby="recent-title">
          <SectionHead
            title={t('homeJumpBack')}
            action={
              <Link to="/library?tab=recent" className="text-link">
                {t('tabRecent')}
                <Icon name="chevronRight" size={16} />
              </Link>
            }
          />
          <ul className="list-card glass glass-2">
            {recent.map((tr) => (
              <TrackRow key={tr.id} track={tr} ids={recentIds} source="recent" />
            ))}
          </ul>
        </section>
      )}

      <section className="section" aria-labelledby="fresh-title">
        <SectionHead title={t('homeFresh')} sub={`${tracks.length} ${t('homeStatTracks')} · ${albums.length} ${t('homeStatAlbums')}`} />
        <ul className="list-card glass glass-2">
          {fresh.map((tr) => (
            <TrackRow key={tr.id} track={tr} ids={freshIds} source="catalog" />
          ))}
        </ul>
      </section>

      <section className="section" aria-labelledby="genres-title">
        <SectionHead title={t('homeGenres')} />
        <div className="chip-row">
          {genres.map((g) => (
            <Link key={g} to={`/search?q=${encodeURIComponent(g)}`} className="pill glass glass-1">
              {g}
            </Link>
          ))}
        </div>
      </section>

      <footer className="credit glass glass-1">
        <p>{t('homeCredit')}</p>
        <Link to="/settings" className="text-link">
          {t('homeCreditLink')}
          <Icon name="chevronRight" size={15} />
        </Link>
      </footer>
    </div>
  );
}
