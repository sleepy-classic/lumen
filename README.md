# Lumen

**Free music, lit from within.** A liquid-glass music player for the iPhone home screen. Lumen streams Creative Commons and public-domain recordings from the Internet Archive plus famous live concerts from the Internet Archive Live Music Archive (`collection:etree`), and shows the artist, licence or band permission and source link on every track.

**Live:** https://sleepy-classic.github.io/lumen/
**Freebuff host:** https://lumen-fq3u1u.freebuff.site

Lumen is now **Prism**: ink-black liquid glass, vivid coral accents, asymmetric squircle panels, editorial display type and a live WebGL glass background. See [CHANGELOG.md](CHANGELOG.md) for the full redesign.

![Lumen home screen in the Solar theme](screenshots/home-dark.png)

## Screenshots

All phone screenshots are 390 × 844 CSS px at 2× DPR, rendered by the end-to-end test run (`docs/e2e-report.json`) against the Prism design. Home, Search, Library, Now Playing, Settings, Stats, Following and Downloads are shown in Solar (dark) and Tide (light); the rest are dark-theme captures and extras.

| Screen | Dark — Solar | Light — Tide |
| --- | --- | --- |
| Home | ![Home dark](screenshots/home-dark.png) | ![Home light](screenshots/home-light.png) |
| Home — Live tonight shelf | ![Live shelf dark](screenshots/live-home-dark.png) | ![Live shelf light](screenshots/live-home-light.png) |
| Live artist page | ![Live artist dark](screenshots/live-artist-dark.png) | ![Live artist light](screenshots/live-artist-light.png) |
| Concert page | ![Concert dark](screenshots/live-show-dark.png) | ![Concert light](screenshots/live-show-light.png) |
| Search | ![Search dark](screenshots/search-dark.png) | ![Search light](screenshots/search-light.png) |
| Library | ![Library dark](screenshots/library-dark.png) | ![Library light](screenshots/library-light.png) |
| Now Playing | ![Now Playing dark](screenshots/now-playing-dark.png) | ![Now Playing light](screenshots/now-playing-light.png) |
| Now Playing — synced lyrics | ![Now Playing with lyrics](screenshots/now-playing-lyrics-dark.png) | — |
| Fullscreen lyrics | ![Fullscreen lyrics](screenshots/lyrics-fullscreen-dark.png) | — |
| Lyrics — honest empty state | ![No lyrics state](screenshots/lyrics-empty-dark.png) | — |
| Player bar (compact, no lyrics surface) | ![Lyrics-free player bar](screenshots/player-lyrics-free-dark.png) | — |
| Settings | ![Settings dark](screenshots/settings-dark.png) | ![Settings light](screenshots/settings-light.png) |
| Stats & fun | ![Stats dark](screenshots/stats-dark.png) | ![Stats light](screenshots/stats-light.png) |
| Following | ![Following dark](screenshots/following-dark.png) | ![Following light](screenshots/following-light.png) |
| Downloads & offline | ![Downloads dark](screenshots/downloads-dark.png) | ![Downloads light](screenshots/downloads-light.png) |
| Account & community | ![Account dark](screenshots/community-account-dark.png) | — |
| Friends | ![Friends dark](screenshots/community-friends-dark.png) | — |
| Together | ![Together dark](screenshots/community-together-dark.png) | — |
| Shared playlist (`#/playlist/`) | ![Shared playlist](screenshots/shared-playlist-dark.png) | — |
| Story link (`#/story/track/`) | ![Shared story](screenshots/shared-story-dark.png) | — |

Extras: [Settings in German](screenshots/settings-de.png) · [desktop home, 1440 × 900](screenshots/desktop-home.png) · [live concert in Now Playing](screenshots/live-now-playing-dark.png) · [show saved as a playlist](screenshots/live-playlist-light.png) · [live search for Grateful Dead](screenshots/live-search-light.png) · [throttled live home](screenshots/live-throttled-home.png) · [live Now Playing](screenshots/live-now-playing.png) · [live community](screenshots/live-community.png)

## What it does

- **Live concerts** — the first thing on Home: the "Live tonight — Famous bands, free live shows" shelf with famous bands from the Internet Archive Live Music Archive, a "Legendary bands" chip, an `/artists` list of all 22 bands, band pages holding their concerts, and a concert page with the full setlist (play show, shuffle show, add to queue, save as playlist, play from any track), source, taper, uploader, downloads, the permission line, the archive.org item link and the band's taping-policy link. Queue and playlists hold whole shows (show name as album, band as artist, venue/city · date as subtitle, real durations). Details: [`docs/catalog-live.md`](docs/catalog-live.md).
- **Home** — Prism front page: time-aware greeting, the Live tonight shelf, featured Viral now card with artist, real Archive downloads and licence, Viral now rail, Viral chart, mixes, fresh albums and recently played.
- **Search** — instant local search over the 229-track catalogue (tracks, albums, artists, genres), live-concert matches above the results ("Grateful Dead" finds its four concerts at once, "moe." finds moe., plus O.A.R., SCI, Disco Biscuits and Umphrey's aliases), plus a live search that queries the Internet Archive audio API and shows extra CC/PD recordings with their licence.
- **Library** — four tabs: playlists (create, rename, add, reorder by drag or buttons, delete), liked tracks, recently played and pinned (offline) tracks. A listening Recap page shows minutes, plays, top artists, top tracks, top genres and a month-by-month view, all from local history, with links to Stats, Following and Downloads.
- **Stats & fun** — lazy `/stats` page computes from real local play events: top songs, artists and genres for all time, this year or the last 30 days; current and longest listening streaks; all 13 library badges with real progress; a month-by-month listening calendar; and a five-round guess-the-song quiz built from real catalog metadata and your own play counts. Everything rule-based is labelled rule-based and not AI.
- **Following** — Follow / Following on artist pages and a lazy `/following` page with followed artists, real catalog albums by them and per-artist release-alert preferences. The page says plainly that it is not a live release feed, that alert wishes are saved locally only with no push server, and that no concert dates are shown because there is no free concert-data source.
- **Downloads & offline** — lazy `/downloads` page lists pinned tracks with real cached bytes, play and remove; enforces an offline-mode switch in the player gate so unpinned streams are blocked with a notice; and offers the data-saver switch plus a storage manager with five category rows (downloaded audio, cover cache, Archive metadata cache, local library files, app-shell files), per-cache clear actions and browser persistence request. Exact cached sizes are shown where the cache reports them; estimates are labelled.
- **Account & community** — a lazy `/community` page with Account, Friends and Together tabs from the account and social modules: guest mode is the default; local demo accounts, profiles, follows, feed, shared playlists, listen-together rooms and comments work in the browser with no sign-in. With no Supabase keys the page says sync is off. Account settings include language, explicit filter, private session (which calls `syncWithPrivacy(true)` and makes the playback bridge skip sharing and taste) and notification preference switches. Next to the notification switches the page states that notifications on iPhone only work after adding Lumen to the home screen and giving permission, and that no delivery is promised. When signed in with sync available, the real shell library — playlists including bin tombstones, liked songs and preferences — is the snapshot that merges and syncs; signing out leaves the shell library unchanged on the device.
- **For You** — a personalised mix rebuilt from your likes, plays and skips, stored on the device.
- **Player** — persistent glass player bar; full-screen Now Playing with seek, play/pause, next/previous, shuffle, repeat off/all/one, volume, sleep timer, optional crossfade, like, offline pin, add-to-playlist, a draggable queue sheet, and a source row (artist · licence · licence link).
- **Lyrics in Now Playing** — the lyrics module panel is mounted inside Now Playing with the real player clock. LRCLIB synced lines highlight and seek on tap; a fullscreen view opens over the sheet (Escape closes only the fullscreen layer, a second Escape closes Now Playing); an optional MyMemory second-language translation, karaoke and count-in controls are included. Tracks without a synced match show an honest "No lyrics for this track" state, never generated lines.
- **Shared links** — `#/playlist/…` opens a shared playlist (guest/local links carry the data in the URL; signed-in links use the share id) with Play playlist and Add to my library; `#/story/track/…` resolves a track with Play track, Go to album and Go to artist. Both work from a cold load with no account, and unknown links show an honest missing state.
- **Album, Artist, Mix, Playlist, Artists, Concert pages**, with deep links (`/album/…`, `/artist/…`, `/artists`, `/show/<id>`, `/playlist/…`).
- **Running order and resume** — queue, position and history survive a reload.
- **Discover** — search, browse (genre, mood, collection, country), mixes, radio and prompt views from the discover module; live Archive results pass the licence allow-list before playback.
- **Themes** — Prism theme picker in Settings: Solar (ink glass, coral accent, default), Tide, Bloom, Grove and Iris, each in dark and light mode, with custom accent colour, text size, motion, haptics and language. A live contrast report shows each pair, and custom accents are contrast-checked before they apply.
- **Library extras** — smart playlists, import/export, bin, duplicate cleanup, explicit filter and private session come from the library module.
- **Share studio** — lyric and recap cards export as PNG from the design module.
- **Languages** — English and German.
- **Motion** — spring presses, page transitions, song-change snap and art pop, sheets and thumb-following scrubbing, with reduced-motion and the in-app motion switch respected. The single WebGL `glass3d` background reacts to audio energy, artwork colours, scroll and device tilt, updates in place on theme changes, pauses when the tab is hidden, drops quality on slow devices and draws a still frame when motion is off.
- **Media Session** — lock-screen/notification metadata and transport controls via the Media Session API.
- **Offline** — service worker precaches the app shell; tracks you pin are stored in the Cache API (with HTTP Range support) and replay with the network off.
- **PWA** — web manifest, maskable icons, Apple touch icon, standalone display, Add to Home Screen.
- **Optional sync** — account and social data can sync to your own Supabase project with row-level security (public anon key only). The client reads one public build-time config value (`src/lib/supabase-config.ts`, from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`); when it is empty the account UI runs in guest mode with an honest sync-off note (see below).

## Free and legal music only

The CC/PD catalogue is generated by `scripts/build-catalog.mjs` from real Internet Archive items and committed as `src/data/catalog.json`:

- **42 albums, 229 tracks**, 15.3 hours, 11 licence variants: CC BY 4.0 (12 albums), CC BY-NC-ND 3.0 (8), CC BY-NC-SA 3.0 (5), CC BY-SA 3.0 (4), CC BY 3.0 (3), CC0 1.0 (3), CC BY-NC-ND 4.0 (2), CC BY-NC-SA 4.0 (2), CC BY-SA 4.0 (1), CC BY-NC 4.0 (1), Public Domain Mark 1.0 (1).
- The 99 new tracks were selected from real Internet Archive items with download, week and month counts. Recognisable legal artists include Nine Inch Nails (*Ghosts I–IV*, *The Slip*), Kevin MacLeod (*Monkeys Spinning Monkeys*, Classical Sampler), Boogie Belgique, ProleteR, Aydio, Mounika, Dumbo Gets Mad, Riding Alone for Thousands of Miles, Miranda Shvangiradze, Jahzzar, Scott Buckley, Alexander Nakarada, Keys of Moon, Nomyn, Komiku, The Freak Fandango Orchestra, Dhalius Music, Artur Bayramgalin, Dmitriy Samoylenko, Nameless Dancers, and public-domain 1920s/30s recordings by Al Jolson, Gene Austin, Fred Astaire and Paul Whiteman.
- **Viral now** and the **Viral chart** rank tracks with real Archive item popularity (`downloads + week * 52 + month * 12`) mixed with local plays; one row per album. `viralTrackIds` seeds the top 30 (at most two tracks per album). Full catalogue facts: [`docs/catalog-viral.md`](docs/catalog-viral.md).
- No commercial copyrighted song was streamed, hosted, embedded or faked. Every track row and the Now Playing screen show artist, licence code and a link to the licence deed; album pages link to the source item on archive.org.
- Nothing is re-hosted. Audio and cover art stream from archive.org with `crossOrigin="anonymous"`.
- The live Archive search (`advancedsearch.php`) filters to Creative Commons and public-domain licences; anything you choose to play from those results shows its licence chip before you play it.

### Live concerts (Live Music Archive)

The live-concert catalogue is separate, lazy data (`public/shows.json`, 162.3 KB) built by `scripts/build-shows.mjs` from real items in `collection:etree` only:

- **22 bands, 67 shows, 1,382 tracks**, 154.1 hours (recorded 1971-08-06 to 2026-10-31). Sources: 45 soundboards (67 %), 19 audience recordings, 2 FM broadcasts, 1 matrix.
- Ranked by real Archive downloads, favouring soundboards with clean metadata and at least 8 titled VBR MP3 tracks (venue, city, date, taper or uploader, item link). Shows are picked 3 per band (Grateful Dead 4).
- **Licence line on every show:** "Live Music Archive recording, shared with the band's permission." with the archive.org item link and the band's artist-collection link. These shows are **not** labelled CC; the note says "Streams from archive.org, not Creative Commons."
- **No item outside `collection:etree` is used.** Phish (11,321 Archive audio items), Dave Matthews Band (128), Gov't Mule (417) and The Black Crowes have **no items in etree** and no CC/PD licence on their Archive audio, so they are excluded. O.A.R. is found in etree as creator "Of A Revolution".
- Modern chart hits are copyrighted and are not streamed, hosted, embedded or scraped.
- Explicit flags are title-based only: 7 of 1,382 titles contain clear profanity (Ween, The Smashing Pumpkins); no other title is flagged.
- Every live stream is checked during the build and again by `npm run check:streams`: **1,382 / 1,382 → HTTP 206, `audio/mpeg`, CORS `*`** (median 400 ms).
- Band list, show counts, skipped bands and rules: [`docs/catalog-live.md`](docs/catalog-live.md).

## Measured results

Reports are committed in [`docs/`](docs/). All numbers are from headless Chromium (Playwright 1.66.1) on this Linux machine, not from a real iPhone.

| Check | Result | Report |
| --- | --- | --- |
| Static quality checks | 71 / 71 pass | [`docs/checks.json`](docs/checks.json) |
| Browser end-to-end checks (mock-free mobile + desktop, 5 themes, 2 themes light, 2 languages, lyrics, community, shared links, sync, live concerts, offline, 44 px touch targets) | 121 / 121 pass | [`docs/e2e-report.json`](docs/e2e-report.json) |
| Real streams (HTTP Range `bytes=0-2047` per track) | CC/PD catalogue 229 / 229 → HTTP 206, `audio/mpeg`, CORS `*`, median 453 ms (458 KB sampled); live concerts 1,382 / 1,382 → HTTP 206, `audio/mpeg`, CORS `*`, median 400 ms (2.83 MB sampled) | [`docs/stream-verification.json`](docs/stream-verification.json) |
| Live site checks (perf, playback, Media Session, lyrics, CSP, community, manifest, SW, offline reload, live concerts) | 27 / 27 pass | [`docs/live-report.json`](docs/live-report.json) |
| Module test suites | player 172 / 172, library 77 / 77, discover 140 pass + 8 skip, design 51 / 51, lyrics 33 / 33, account 33 / 33, social 27 / 27 | `npm run test:modules` |

Live performance on https://sleepy-classic.github.io/lumen/ (Slow 4G + 4× CPU slowdown, 390 × 844 at 2× DPR, run 2026-12-25T08:27Z, build `index-BiQM1KTy.js` + `index-jw-lH0w-.css`, service worker `9dd0ca91bf7f`):

| Metric | Value |
| --- | --- |
| LCP | 828 ms on `h1.boot-title`; home ready at 2630 ms |
| FCP | 828 ms |
| CLS | 0 |
| INP (observed, 9 interactions: open Settings, switch two themes) | 152 ms |
| TTFB | 169 ms |
| First load before images | **239.9 KB transferred in 5 requests** — JS 180.9 KB transferred (180.6 KB compressed), CSS 20.2 KB transferred (19.9 KB compressed), HTML 3.1 KB, `boot.js` 0.7 KB, lazy `shows.json` 40.7 KB (40.4 KB compressed) |
| Fonts / third-party | 0 B fonts, 0 B third-party (GitHub Pages adds no beacon; CSP is a build-time meta tag) |

Headless Chromium draws WebGL with a software rasteriser. Lumen detects that renderer and paints the same glass3d shader once at the low tier in a small canvas, then redraws only on theme, resize or visibility changes, paired with lighter CSS blur. Real GPUs keep the full-resolution live loop. This keeps taps and theme switches from queueing behind slow software frames.

Live playback check: "Aria" by Kimiko Ishizaka streamed from archive.org with `302` → `206 audio/mpeg`, `Content-Range: bytes 0-5849599/5849600`, and `currentTime` advanced 3.24 s → 4.75 s of 299.52 s. Lock-screen metadata reported `Aria — Kimiko Ishizaka · Open Goldberg Variations (playing)`. Now Playing mounted the live lyrics panel with the shell "Lyrics" label and the honest "No lyrics for this track" state for Aria. With the network switched off, a reload of the album page still rendered from the 43-file service-worker shell cache (`lumen-shell-9dd0ca91bf7f`). A deep link to `/lumen/album/OpenGoldbergVariations` returns `404.html` (HTTP 404) and opens the album. The live site checks also passed the CSP host check (archive.org, LRCLIB, MyMemory, Supabase REST + realtime) and `/lumen/community` in guest mode with the sync-off note and mapped `--lm-*` tokens.

Live concerts on the published site: `/artists` listed 22 bands; `/artist/grateful-dead` held 4 shows; `/show/gd87-04-03.sennme80.clark-miller.24898.sbeok.shnf` rendered 20 tracks with real durations, the LMA permission line, the archive.org item link and the band's policy link; Play show queued all 20 tracks and streamed `gd87-04-03d1t01.mp3` with HTTP `206 audio/mpeg`, `Content-Range: bytes 0-8519679/8519680`, `currentTime` advanced to 3.05 s of 352.21 s, and lock-screen metadata read `Hell In A Bucket -> — Grateful Dead · The Centrum`; live search for "Grateful Dead" found 4 concerts; the service worker precached `/shows.json` (43 files) and a concert page reloaded offline from the shell + cached shows.json.

Earlier throttled runs failed INP because cover art above the fold was a large image paint and the software WebGL loop blocked the main thread for 600–800 ms at a time. Cover art now paints as lazy CSS backgrounds and only below-the-fold artwork is requested, and the software-rasteriser profile above removed the continuous software WebGL loop; the runs above passed 27 / 27. One run before the final scripts measured INP 280 ms when the shelf data arrived during the first click; the next two runs measured 152 ms, so INP here varies with GitHub Pages latency.

First load is measured on the deployed site; the catalogue, CSS and app code are the only things loaded before images. Cover art loads lazily per view as CSS backgrounds, so it is never an LCP image. The GitHub Pages workflow builds with `BASE_PATH=/lumen/`, so hashed asset names differ from the root-host build and the small base-path constant in the router is baked in differently.

## How it is built

- **Stack:** Vite 8, React 19, TypeScript 7, hand-written CSS (`src/styles/app.css`), a tiny History-API router, no UI or CSS framework. Playwright and sharp are dev-only.
- **Audio:** the player module owns a two-deck core with a lazy-loaded Web Audio graph (10-band EQ, bass boost, loudness normalisation, crossfade, gapless, A-B loop, speed, sleep timer, waveform seek, cover palette tint, Media Session). Volume and fades run through the gain node because iOS ignores `element.volume`. The engine chunk loads on first intent (pointer, touch, key or non-home route). One analyser feeds the background canvas.
- **Prism liquid glass:** 33 `--lu-*` tokens per theme from `src/features/design/themes.ts` (five themes × dark/light), mapped once onto the shell's `--lu-*`/`--lm-player-*` variables in `src/styles/app.css`. Every shipped theme and mode passes the 4.5:1 body-text gate; custom accents must pass before they apply. Glass depth levels (`glass` 1–5), refracted rims, rim light, inner shadows, asymmetric squircle radii and the full shell live in `src/styles/app.css`; legacy module sheets are restyled in `community.css`, `extras.css`, `lyrics.css`, `player.css`, `account.css` and `social.css`.
- **Live glass background:** `src/components/Background.tsx` — one `<canvas>`, one `requestAnimationFrame` loop, WebGL fragment shader for SDF glass capsule, orb and lens with refraction, dispersion, environment reflection, Fresnel rim, hard specular, caustics, volume beams, dust, grain and vignette. Audio energy and pulse, palette pulled from the current artwork and theme, scroll and device-tilt parallax, paused on `visibilitychange`, auto quality drop, still frame under reduced motion or motion off, 2D canvas fallback, and it never paints before first content (not the LCP element). Software rasterisers (SwiftShader, llvmpipe) draw the same shader once at the low tier in a small canvas and redraw on theme, resize or visibility changes, with lighter CSS blur.
- **Service worker:** generated at build time by `scripts/build-sw.mjs` into `dist/sw.js` (revision 5, 43 precached files including `/shows.json`). Base-aware precache for `/lumen/`, a `404.html` SPA fallback, network-first navigations with a redirect-safe offline shell, cache-first hashed assets and `/shows.json`, Range-aware track cache (`lumen-tracks-v1`) and separate cover cache. Registration waits 2.5 s after `load` so the background precache does not compete with the first interactions. The version hash changes when the precache list or `SW_REVISION` changes.
- **Host:** GitHub Pages is the deployed target; `vite.config.ts` builds with `base` and injects the CSP meta tag (`script-src 'self'`; archive.org for images/media/connect; LRCLIB and MyMemory for lyrics; Supabase REST + WebSocket for optional sync/realtime), and `scripts/build-sw.mjs` writes `404.html`. The Freebuff host worker (`worker/site-worker.js`) still serves the same build with header CSP and hardening headers at the old URL.
- **Modules wired:** `src/features/player` (two-deck engine, Web Audio graph, waveform, Media Session), `src/features/library` (playlists, folders, likes, smart lists, import/export, bin, duplicates, private session, explicit filter), `src/features/discover` (Prism-styled search, browse, trending, mixes, prompt, radio, licence allow-list), `src/features/design` (theme tokens, contrast gate, figure/theme helpers, share studio for Recap), `src/features/lyrics` (LyricsPanel inside Now Playing with the real player clock, fullscreen Escape guard, LRCLIB + MyMemory, honest empty state), and `src/features/account` + `src/features/social` (createAccountArea, createSocialArea and createPlaybackBridge wired through the lazy `src/lib/community.ts` runtime and `src/lib/playback-gate.ts`; private session calls `syncWithPrivacy(true)`; explicit filter; guest mode default). Home (`src/pages/Home.tsx`) and Settings (`src/pages/Settings.tsx` + `src/components/ThemePicker.tsx`) are native React screens; the old design demo home, widgets and theme panel are no longer mounted. `account.css` and `social.css` load once in the lazy `/community` chunk, and `src/styles/community.css` maps all eight `--lm-*` variables onto the shell `--lu-*` tokens. `cssCodeSplit` keeps the lyrics and community CSS out of the first load.
- **PWA assets:** Prism manifest, 192/512/maskable icons, Apple touch icon and favicons drawn and generated by `scripts/build-icons.mjs` (SVG → PNG); `robots.txt` and `sitemap.xml` in `public/`.

```
index.html              boot splash, iOS meta, pre-paint theme script
public/                 manifest, icons, robots.txt, sitemap.xml, boot.js
public/shows.json       live concerts: 22 bands, 67 shows, 1,382 tracks from collection:etree (lazy)
src/
  data/                 catalog.json (42 albums, 229 tracks), cover palettes, mixes
  lib/shows.ts          lazy loader + show/band/track mapping and search for public/shows.json
  components/Live.tsx   LiveShowCard, playShow, LiveSearchPanel
  pages/                Home, Artists, Artist, Show, Search, Library, Playlist, Album, Mix, ForYou, Recap, Stats, Following, Downloads, Settings, Community, SharedLink
  features/player       two-deck audio engine, Web Audio graph, player views, player.css
  features/library      playlist/folder/like/smart/bin store and UI helpers
  features/discover     search, browse, mixes, radio, prompt views
  features/design       Prism theme tokens, contrast gate, share studio; legacy demo fixtures for tests
  features/lyrics       LyricsPanel, fullscreen lyrics, LRCLIB + MyMemory controller, lyrics.css
  features/account      account area (guest/demo + Supabase), settings, sync, account.css
  features/social       social area, playback bridge, playlists, feed, live rooms, comments, social.css
  lib/                  player adapter, design bridge/events, archive API, offline cache, lazy community runtime, playback gate, supabase-config, store, router, i18n
  components/           Shell, Background (glass3d WebGL), PlayerBar, NowPlaying (with lyrics panel), ThemePicker (Prism settings), OverlaySheets, TrackRow, Icon, Art, …
  styles/app.css        Prism design system: tokens, glass recipe, type, motion and every shell screen
  styles/community.css  maps the account/social --lm-* variables onto the shell --lu-* tokens
scripts/                catalog, build-shows, icons, service worker, check, e2e, live, verify-streams
tests/                  player, library, discover, design, lyrics, account and social test suites
worker/site-worker.js   host worker (assets, SPA fallback, security headers)
supabase/schema.sql     optional playlist-sync table + row-level security (account/social SQL is in docs/account.md and docs/social.md)
docs/                   reports (checks, e2e, live, streams)
screenshots/            phone + desktop + live screenshots
```

## Run it locally

```bash
npm install
npm run dev            # http://localhost:3000
npm run build          # typecheck, Vite build, generate dist/sw.js
npm run preview        # http://localhost:4173 (needed by the browser checks)
npm run check          # 71 static checks -> docs/checks.json
npm run test:modules   # player, library, discover, design, lyrics, account and social test suites
npm run check:e2e      # browser checks + screenshots -> docs/e2e-report.json
npm run check:live     # throttled perf + live playback/PWA checks -> docs/live-report.json
npm run check:streams  # 229 catalogue + 1,382 live HTTP Range probes + live site probes
```

`check:e2e` and `check:live` need Playwright's Chromium (`npx playwright install chromium`). On a minimal Linux container without system libraries or fonts, run `node scripts/setup-browser-libs.mjs` first; it extracts the needed Ubuntu packages and Inter into `~/.local/pwlibs` without root, and the scripts pick them up automatically. On macOS or a normal desktop nothing extra is needed.

`check:live` targets the production URL in `site.config.json`; set `SITE_URL` to point it elsewhere.

## Deploy

The live site is published to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`:

- Build with `BASE_PATH=/lumen/ npm run build`. Vite rewrites the app shell and manifest for `/lumen/`; `scripts/build-sw.mjs` emits a base-aware service worker and a `404.html` SPA fallback.
- The workflow uploads `dist/` and deploys it to `https://sleepy-classic.github.io/lumen/`.
- The original Freebuff Sites config (`sites.manifest.json`, `worker/site-worker.js`) is kept for that host, but GitHub Pages is the deployed target.

If you change the domain, update `site.config.json`, `public/sitemap.xml` and `public/robots.txt`.

## Optional: Supabase sync and social

Sync is off in the deployed build because no Supabase keys are set. The client reads one public config value in `src/lib/supabase-config.ts`, built from `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. When either is empty, `/community` and Settings run in guest mode with the local demo and show: "Sync is off on this build". To turn on real accounts, sync and social:

1. Create a Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) (playlist sync table) and the SQL blocks in [`docs/account.md`](docs/account.md) (profiles, follows, sync snapshot) and [`docs/social.md`](docs/social.md) (playlists, live rooms, comments, taste, activity, reports) in the SQL editor.
3. In Supabase → Project Settings → API, copy the **Project URL** and the **anon public** key.
4. Build with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in the build environment. For GitHub Pages, the owner must also map those variables into `.github/workflows/pages.yml`.

Never put a `service_role` key in the client or in this repository; the client refuses a key that is not public and falls back to guest mode. Sign-in uses Supabase email + password auth (sign-up creates the account). The shell passes `createShellLibraryAdapter()` (`src/lib/sync-adapter.ts`) to the account area, so the real IndexedDB library is the sync source: manual playlists, liked songs, bin/removal tombstones and preferences merge with the remote snapshot and write back into the library once when a merged snapshot arrives. Local edits call `markLocalChange()` only while signed in; signed out, the library stays on the device and is not changed by sync. `importToLibrary` on a shared playlist also adds the playlist and its tracks to the shell library locally.

## Install on the iPhone

1. Open https://sleepy-classic.github.io/lumen/ in Safari.
2. Tap **Share → Add to Home Screen**.
3. Launch Lumen from the home-screen icon. It opens standalone, with the glass theme matching the system appearance on first launch.
4. Tap the download icon on a track (Now Playing) to keep it offline.

## What is not proven yet

- **A real iPhone.** Everything here was run in headless Chromium on Linux. iOS Safari, standalone home-screen mode, touch feel, the Dynamic Island safe area, real lock-screen controls, iOS Web Audio behaviour, background playback and live-concert streaming from archive.org have **not** been tested on a physical iPhone.
- **Live concerts over time.** The live catalogue is a snapshot built 2026-12-25 from archive.org's Live Music Archive (etree) metadata and download counts. Playback depends on archive.org staying online and on the bands' recordings staying in etree; if archive.org drops an item, the builder's stream gate drops the show on the next rebuild. Nothing is re-hosted, so no offline download of whole shows is offered.
- **Real Supabase backend.** No keys are configured, so account, sync and social ran only in guest/local demo mode. Real sign-in, sync, PostgREST and RLS behavior, and the Supabase SQL blocks in `docs/account.md` and `docs/social.md` have not been exercised against a live project.
- **Library sync adapter.** Cross-device merge of shell playlists and liked songs is verified in Chromium with two separate browser contexts using the local demo auth and remote store. It has not been run against a live Supabase project; if two devices edit offline at the same time, last-write-wins applies per playlist/favourite, and remote playlist IDs are mapped to local IDs in `lumen.shell.sync.v1`.
- **Release alerts and concert dates.** Following and release-alert wishes are local preferences only. No release feed, push server or free concert-data source is connected, so no alerts or concert dates are delivered; the UI says so.
- **Storage manager sizes.** Downloaded audio bytes come from cache headers or response size. Cover and Archive metadata cache sizes may fall back to browser estimates, and app-shell/local-library rows are read-only; browser quota varies by device.
- **Realtime live rooms.** The browser checks cover the local BroadcastChannel demo. The Supabase Realtime transport exists in the code but has not been tested against a live Supabase project.
- **Push notifications.** Notification switches store preferences only; real push delivery is not built and needs a server. The account page states that iPhone notifications only work after adding the app to the home screen and giving permission, and does not promise delivery.
- **Lyrics live data.** Browser checks verified synced lines for ProleteR — April Showers and the honest empty state for Aria (Open Goldberg Variations) and Kai Engel — Waking Stars. The MyMemory second-language translation was covered by module tests with stubbed fetches, not by a browser run here; live lyric requests depend on LRCLIB/MyMemory availability and rate limits.
- **Explicit filter cold start.** The account/social runtime is lazy. The first track played on a cold start can begin before the bridge loads, so the account explicit filter applies from the next check (once `/community`, a shared link, or the first track start has loaded the runtime).
- **Lab numbers.** LCP, INP and CLS come from one throttled Chromium session; INP is observed event timing over 9 interactions, not field data. Real-device numbers will differ. Headless software rasterisers get the single-frame low-tier background described above; a real iPhone with a hardware GPU runs the live glass loop. Earlier throttled runs before that profile failed INP (672–768 ms), and GitHub Pages latency varies between runs.
- **Crossfade and sleep timer** are covered by unit-level UI checks, not by listening tests.
- **The old Freebuff host.** Freebuff's edge injects a Cloudflare beacon script into HTML responses; Lumen's CSP refuses it, so it never runs. This produces one blocked-request console message on that host only; GitHub Pages adds no beacon.

## Credits and licences

All recordings and cover art belong to their artists. CC/PD catalogue recordings are used under the Creative Commons or public-domain terms shown on each album page. Live concerts come from the Internet Archive Live Music Archive (`collection:etree`) and are shared with the bands' permission; they are not labelled CC — each concert page shows "Live Music Archive recording, shared with the band's permission." with the item link and the band's Archive collection link. Source items live on the Internet Archive; nothing is re-hosted. No code licence file has been added yet; the source is published for reference and personal use.
