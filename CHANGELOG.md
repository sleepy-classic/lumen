# Changelog

## Unreleased — live concerts from the Live Music Archive

- New lazy catalogue `public/shows.json` (162.3 KB) built by
  `scripts/build-shows.mjs` from Internet Archive `collection:etree` only:
  **22 bands, 67 shows, 1,382 tracks**, 154.1 hours, ranked by real Archive
  downloads with soundboards preferred (45 SBD, 19 AUD, 2 FM, 1 matrix). No CC
  or public-domain claim is made for these shows; every show carries
  "Live Music Archive recording, shared with the band's permission." with the
  archive.org item link and the band's Archive collection link.
- New home shelf "Live tonight — Famous bands, free live shows" opens the home
  page (top 10 shows, at most two per band) with a "Legendary bands" chip;
  Viral now and the Viral chart are unchanged below it.
- New lazy pages `/artists` (all 22 bands, "Legendary bands" chip) and
  `/show/:id` (full setlist, Play show, Shuffle show, Add show to queue, Save as
  playlist, play from any track, source, taper, uploader, downloads, licence,
  item and taping-policy links); `/artist/<band>` now holds that band's concerts.
- Search shows live concerts above the catalogue results: "Grateful Dead",
  "Phish" (no etree items — see docs/catalog-live.md), "moe.", O.A.R. and
  aliases match at once.
- Queue and playlists hold whole shows: album = show name (venue), artist =
  band, subtitle = venue, city · date, real durations, LMA licence code.
  Explicit flags are title-based only (7 titles with clear profanity).
- Service worker revision 5 precaches `/shows.json` (43 files) and serves it
  cache-first, so concert pages reload offline.
- Bands with no items in `collection:etree` (Phish, Dave Matthews Band,
  Gov't Mule, The Black Crowes) are excluded and listed in `docs/catalog-live.md`.
- Stream verification: 1,382 / 1,382 live tracks and 229 / 229 catalogue tracks
  answer HTTP 206, `audio/mpeg`, CORS `*` (median 400 ms / 453 ms).
- New docs: `docs/catalog-live.md`; extended `scripts/check.mjs`,
  `scripts/verify-streams.mjs`, `scripts/e2e.mjs`, `scripts/live.mjs`.

## Unreleased — Prism redesign

A full redesign from scratch. The old flat shell CSS is gone; every screen now
runs on the new Prism liquid-glass system.

### Design system

- New palettes per theme and mode: Solar (ink glass, coral `#ff6b3d`, default),
  Tide, Bloom, Grove, Iris, each with dark and light variants and 33 `--lu-*`
  tokens.
- New type scale (`--font-display` New York/ui-serif for editorial headings,
  system UI body), spacing, radii (signature asymmetric squircle panels, round
  pills), shadows and a five-level real liquid-glass recipe: layered blur and
  saturation, diagonal sheen, refraction edge, rim light, inner shadow, deep
  drop shadow. Every shipped theme and mode passes the 4.5:1 contrast gate.
- New motion: spring presses, page-transition rise, song-change snap and art
  pop, bottom sheets, thumb-following scrubbing. All of it respects reduced
  motion and the in-app motion switch.
- New Prism identity: drawn Prism mark (orbit ring, prism capsule, dark
  aperture, warm core), new app/PWA icons (`scripts/build-icons.mjs`, SVG to
  PNG: 192, 512, maskable, Apple touch, favicon) and a new boot splash.
- New live glass3d background (`src/components/Background.tsx`): one WebGL
  canvas, one loop; SDF glass capsule, orb and lens with refraction, dispersion,
  environment reflections, Fresnel rims, speculars, caustics, volume beams and
  dust; theme and artwork palettes; audio energy; scroll and device-tilt
  parallax; pauses when hidden; auto quality drop; still frame for reduced
  motion; never the LCP element; 2D fallback. Software rasterisers (SwiftShader,
  llvmpipe) get the same shader as a single low-tier frame in a small canvas,
  redrawn on theme, resize or visibility changes, with lighter CSS blur so taps
  never queue behind slow software WebGL frames. Cover art paints as lazy CSS
  backgrounds, so it is never an LCP image.

### Shell and screens

- Rebuilt shell: glass top bar with Prism brand and live dot, four-item dock
  with sliding accent lens, desktop side rail, compact glass player bar with
  waveform, and the immersive Now Playing sheet with mirrored art plinth,
  recoloured glow, deck, transport, loop, like/pin/sleep controls, credit row,
  queue sheet and lyrics.
- New Home (`src/pages/Home.tsx`): time-aware greeting, featured Viral now card
  with artist, real Archive downloads and licence, Viral now rail, Viral chart
  (real Archive popularity mixed with local plays, one row per album), mixes,
  fresh albums and recently played.
- New Search/Discover styling on the same tokens (`src/features/discover/styles.ts`).
- New `ThemePicker` in Settings (`src/components/ThemePicker.tsx`) with mode,
  theme cards and contrast badges, custom accent gate, text size, motion,
  haptics, language and the live contrast report.
- Library, album, artist, playlist, mix, stats, following, downloads,
  community, lyrics and shared-link pages were restyled onto the Prism tokens,
  glass recipe and radii; `extras.css`, `community.css`, `lyrics.css`,
  `player.css` defaults and mapped `--lm-*` account/social variables updated.
- Touch targets across measured shell controls are at least 44×44 px at 390 px;
  skip-link focus and reduced-motion behaviour restored.

### Catalogue — viral and popular free music

- Catalogue expanded from 19 albums / 130 tracks to **42 albums / 229 tracks**
  (15.3 hours): all 130 old tracks kept, 99 new tracks across 23 added or newly
  included albums, 11 licence variants, all on the CC/public-domain allow-list.
- Recognisable legal artists added: Nine Inch Nails (*Ghosts I–IV*, *The
  Slip*), Kevin MacLeod (*Monkeys Spinning Monkeys*, Classical Sampler), Boogie
  Belgique, ProleteR, Aydio, Mounika, Dumbo Gets Mad, Riding Alone for Thousands
  of Miles, Miranda Shvangiradze, Jahzzar, Scott Buckley, Alexander Nakarada,
  Keys of Moon, Nomyn, Komiku, The Freak Fandango Orchestra, Dhalius Music,
  Artur Bayramgalin, Dmitriy Samoylenko, Nameless Dancers, and public-domain
  1920s/30s recordings.
- Real Archive popularity metadata (`downloads`, `week`, `month`, `score`,
  `rank`) stored per album and track; `viralTrackIds` is the ordered top-30 seed
  (at most two per album). Details: `docs/catalog-viral.md`.
- No commercial copyrighted song was streamed, hosted, embedded or faked.
- Stream verification: 229 / 229 tracks answer HTTP 206, `audio/mpeg`, CORS `*`
  (`docs/stream-verification.json`).

### Removed / cleaned up

- Removed the old flat shell stylesheet content (replaced by the Prism
  `src/styles/app.css`), the unused legacy `src/lib/theme.ts`,
  `src/data/themes.json` and `src/lib/sync.ts`.
- Removed the mount of the old design home, twelve widgets and old theme panel
  from the app shell; the design module's standalone page remains only as a
  test fixture.
- Removed unused `Search.tsx` route styling (the `/search` route renders the
  Discover module's search view) and refreshed its suggestions.

### Checks and docs

- Updated `scripts/check.mjs`, `scripts/e2e.mjs` and `scripts/live.mjs` for the
  new design, catalog counts, manifest colours and the 250 KB first-load
  budget.
- New/updated documentation: `README.md`, `docs/design.md`,
  `docs/catalog-viral.md`, regenerated `docs/checks.json`,
  `docs/e2e-report.json`, `docs/live-report.json`,
  `docs/stream-verification.json`.
- Final measured run: static checks 63 / 63, browser checks 102 / 102, streams
  229 / 229 (median 456 ms), live site 17 / 17 (LCP 704 ms, INP 144 ms, CLS 0,
  194.3 KB first load in 6 requests, 40-file offline shell).
