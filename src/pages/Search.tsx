import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from '../components/Link';
import { Icon } from '../components/Icon';
import { AlbumCard } from '../components/Cards';
import { TrackRow } from '../components/TrackRow';
import { useT } from '../lib/i18n';
import * as store from '../lib/store';
import { albums, artists, genres, tracks } from '../lib/catalog';
import { searchArchive, searchJamendo } from '../lib/archive';
import { navigate, useRoute } from '../lib/router';
import type { Album, Track } from '../lib/types';

interface LiveState {
  loading: boolean;
  albums: Album[];
  tracks: Track[];
  error?: string;
}

interface LocalResults {
  tracks: Track[];
  albums: Album[];
  artists: typeof artists;
  genres: string[];
}

function localSearch(q: string): LocalResults {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return { tracks: [], albums: [], artists: [], genres: [] };
  const score = (fields: Array<[string, number]>) => {
    let total = 0;
    for (const tok of tokens) {
      let best = 0;
      for (const [hay, weight] of fields) {
        if (!hay) continue;
        if (hay === tok) best = Math.max(best, weight * 1.6);
        else if (hay.startsWith(tok)) best = Math.max(best, weight * 1.3);
        else if (hay.includes(tok)) best = Math.max(best, weight);
      }
      if (best === 0) return 0;
      total += best;
    }
    return total;
  };
  const tr = tracks
    .map((x) => ({ x, s: score([[x.title.toLowerCase(), 10], [x.artist.toLowerCase(), 7], [x.album.toLowerCase(), 5], [x.genre.toLowerCase(), 4]]) }))
    .filter((v) => v.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 10)
    .map((v) => v.x);
  const al = albums
    .map((x) => ({ x, s: score([[x.title.toLowerCase(), 9], [x.artist.toLowerCase(), 8], [x.genre.toLowerCase(), 4]]) }))
    .filter((v) => v.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 5)
    .map((v) => v.x);
  const ar = artists
    .map((x) => ({ x, s: score([[x.name.toLowerCase(), 10], [x.genres.join(' ').toLowerCase(), 3]]) }))
    .filter((v) => v.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, 4)
    .map((v) => v.x);
  const ge = genres.filter((g) => tokens.every((tok) => g.toLowerCase().includes(tok)) || tokens.some((tok) => g.toLowerCase() === tok));
  return { tracks: tr, albums: al, artists: ar, genres: [...new Set([...ge, ...tokens.map((t) => t.charAt(0).toUpperCase() + t.slice(1)).filter((t) => genres.some((g) => g.toLowerCase() === t.toLowerCase()))])] };
}

export function Search() {
  const { t } = useT();
  const route = useRoute();
  const qParam = new URLSearchParams(route.search).get('q') || '';
  const [input, setInput] = useState(qParam);
  const [live, setLive] = useState<LiveState | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const appState = store.useStore((s) => s);
  const trimmed = qParam.trim();

  useEffect(() => {
    setInput(qParam);
  }, [qParam]);

  useEffect(() => {
    const value = input.trim();
    if (value === qParam.trim()) return;
    const tm = setTimeout(() => {
      navigate(value ? `/search?q=${encodeURIComponent(value)}` : '/search', { replace: true });
    }, 280);
    return () => clearTimeout(tm);
  }, [input, qParam]);

  useEffect(() => {
    if (trimmed.length < 2) {
      setLive(null);
      return;
    }
    const ctrl = new AbortController();
    let alive = true;
    setLive({ loading: true, albums: [], tracks: [] });
    (async () => {
      const res = await searchArchive(trimmed, ctrl.signal);
      let extra: Track[] = [];
      try {
        extra = await searchJamendo(trimmed, ctrl.signal);
      } catch {
        extra = [];
      }
      if (!alive) return;
      const all = [...res.tracks, ...extra];
      if (all.length) store.cacheTracks(all);
      setLive({ loading: false, albums: res.albums, tracks: all, error: res.error });
    })().catch((e) => {
      if ((e as Error)?.name === 'AbortError' || !alive) return;
      setLive({ loading: false, albums: [], tracks: [], error: 'network' });
    });
    return () => {
      alive = false;
      ctrl.abort();
    };
  }, [trimmed]);

  const local = useMemo(() => localSearch(trimmed), [trimmed]);
  const localIds = useMemo(() => new Set(local.tracks.map((x) => x.id)), [local]);
  const liveTracksExtra = useMemo(() => (live ? live.tracks.filter((x) => !localIds.has(x.id)).slice(0, 6) : []), [live, localIds]);
  const liveIds = useMemo(() => (live ? live.tracks.map((x) => x.id) : []), [live]);
  const hasQuery = trimmed.length > 0;
  const nothing = hasQuery && local.tracks.length === 0 && local.albums.length === 0 && local.artists.length === 0 && !live?.loading && (liveTracksExtra.length === 0 && (live?.albums.length || 0) === 0);
  const suggestions = ['Nine Inch Nails', 'Kevin MacLeod', 'ProleteR', 'Boogie Belgique', 'Jazz', 'Piano'];

  const commitSearch = (value: string) => {
    const v = value.trim();
    if (v.length >= 2) store.rememberSearch(v);
  };

  return (
    <div className="page page-search" data-testid="search-page">
      <header className="page-head search-head">
        <span className="eyebrow"><span className="eyebrow-dot" aria-hidden="true" />{t('homeKickerNow')}</span>
        <h1 className="page-title search-title">{t('searchTitle')}</h1>
        <p className="page-sub">{t('searchSub')}</p>
      </header>

      <form
        className="search-field glass glass-2"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          commitSearch(input);
          const v = input.trim();
          navigate(v ? `/search?q=${encodeURIComponent(v)}` : '/search');
          inputRef.current?.blur();
        }}
      >
        <Icon name="search" size={21} />
        <input
          ref={inputRef}
          type="search"
          className="search-input"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={t('searchPlaceholder')}
          aria-label={t('searchPlaceholder')}
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          maxLength={80}
        />
        {input && (
          <button
            type="button"
            className="icon-btn search-clear"
            onClick={() => {
              setInput('');
              navigate('/search', { replace: true });
              inputRef.current?.focus();
            }}
            aria-label={t('searchClear')}
          >
            <Icon name="close" size={18} />
          </button>
        )}
      </form>

      {!hasQuery && (
        <>
          {appState.recentSearches.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2 className="section-title">{t('searchRecent')}</h2>
                <button type="button" className="text-btn" onClick={() => store.clearSearches()}>
                  {t('searchClearRecent')}
                </button>
              </div>
              <div className="chip-row">
                {appState.recentSearches.map((r) => (
                  <button key={r} type="button" className="pill glass glass-1" onClick={() => setInput(r)}>
                    <Icon name="clock" size={15} />
                    {r}
                  </button>
                ))}
              </div>
            </section>
          )}
          <section className="section">
            <div className="section-head">
              <h2 className="section-title">{t('searchTry')}</h2>
            </div>
            <div className="chip-row">
              {suggestions.map((s) => (
                <button key={s} type="button" className="pill glass glass-1" onClick={() => setInput(s)}>
                  {s}
                </button>
              ))}
            </div>
          </section>
          <section className="section">
            <div className="section-head">
              <h2 className="section-title">{t('searchGenres')}</h2>
            </div>
            <div className="chip-row">
              {genres.map((g) => (
                <Link key={g} to={`/search?q=${encodeURIComponent(g)}`} className="pill glass glass-1">
                  {g}
                </Link>
              ))}
            </div>
          </section>
        </>
      )}

      {hasQuery && (
        <>
          {nothing && (
            <div className="empty glass glass-2">
              <span className="empty-glyph" aria-hidden="true">
                <Icon name="search" size={30} />
              </span>
              <h3 className="empty-title">{t('searchNoResults')}</h3>
              <p className="empty-body">{t('searchNoResultsBody')}</p>
              <div className="chip-row center">
                {genres.slice(0, 6).map((g) => (
                  <button key={g} type="button" className="pill glass glass-1" onClick={() => setInput(g)}>
                    {g}
                  </button>
                ))}
              </div>
            </div>
          )}

          {local.artists.length > 0 && (
            <section className="section">
              <h2 className="section-title">{t('searchArtists')}</h2>
              <div className="artist-row">
                {local.artists.map((a) => (
                  <Link key={a.slug} to={`/artist/${a.slug}`} className="artist-chip glass glass-2" onClick={() => commitSearch(trimmed)}>
                    <span className="artist-chip-glyph" aria-hidden="true">
                      <Icon name="user" size={20} />
                    </span>
                    <span className="artist-chip-text">
                      <strong>{a.name}</strong>
                      <span>{a.genres.join(', ')}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {local.albums.length > 0 && (
            <section className="section">
              <h2 className="section-title">{t('searchAlbums')}</h2>
              <div className="card-grid">
                {local.albums.map((a) => (
                  <AlbumCard key={a.id} album={a} />
                ))}
              </div>
            </section>
          )}

          {local.tracks.length > 0 && (
            <section className="section">
              <div className="section-head">
                <h2 className="section-title">{t('searchLocal')}</h2>
                <span className="badge-quiet">{t('searchTracks')}</span>
              </div>
              <ul className="list-card glass glass-2">
                {local.tracks.map((tr) => (
                  <TrackRow key={tr.id} track={tr} ids={local.tracks.map((x) => x.id)} source="search" />
                ))}
              </ul>
            </section>
          )}

          {trimmed.length >= 2 && (
            <section className="section" aria-live="polite">
              <div className="section-head">
                <h2 className="section-title">{t('searchArchive')}</h2>
                <span className="badge-live glass glass-1">
                  <span className="live-dot" aria-hidden="true" />
                  {t('searchLiveBadge')}
                </span>
              </div>
              {live?.loading && <p className="note glass glass-1">{t('searchSearching')}</p>}
              {live && !live.loading && live.error && <p className="note glass glass-1">{t('searchOfflineNote')}</p>}
              {live && !live.loading && live.albums.length > 0 && (
                <div className="card-grid">
                  {live.albums.slice(0, 4).map((a) => (
                    <AlbumCard key={a.id} album={a} />
                  ))}
                </div>
              )}
              {liveTracksExtra.length > 0 && (
                <ul className="list-card glass glass-2 live-list">
                  {liveTracksExtra.map((tr) => (
                    <TrackRow key={tr.id} track={tr} ids={liveIds} source="search" onRemove={undefined} />
                  ))}
                </ul>
              )}
              {live && !live.loading && !live.error && live.albums.length === 0 && liveTracksExtra.length === 0 && local.tracks.length + local.albums.length > 0 && (
                <p className="note glass glass-1">{t('searchNoResultsBody')}</p>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
