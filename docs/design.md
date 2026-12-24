# Lumen — Prism design system and design module

Lumen's shipped interface is **Prism**: ink-black liquid glass, vivid coral
accents, asymmetric squircle panels, editorial display headings and a living
WebGL glass background. It was rebuilt from scratch — there is no legacy flat
sheet left in the app.

## Shipped Prism system (app)

| Part | Where | What it does |
| --- | --- | --- |
| Tokens and palettes | `src/features/design/themes.ts`, `contrast.ts` | Five themes (Solar default, Tide, Bloom, Grove, Iris) × dark/light, 33 `--lu-*` tokens each, custom accent sanitisation and the 4.5:1 contrast gate. |
| Token bridge | `src/styles/app.css` | Maps `--bg-0`, `--ink`, `--accent`, `--focus`, `--lm-player-*` onto the single `--lu-*` set. No hardcoded theme colours in shell CSS. |
| Material | `src/styles/app.css`, `src/styles/community.css`, `src/styles/extras.css` | Five glass depth levels (`glass` 1–5): layered `backdrop-filter` blur + saturation, diagonal sheen, refraction edge, rim light, inner shadow and soft drop shadow; themed for light mode. Radii use a large three-corner squircle plus one tight corner. |
| Type | `src/styles/app.css`, `index.html` | `--font-display`: New York / ui-serif / Georgia for headings; `--font-body`: system UI stack. No external fonts, no `@font-face`. |
| Motion | `src/styles/app.css` | Spring presses, page-transition rise, song-change snap and art pop, sheet slides, thumb-following scrubbing. All animation is disabled for reduced motion and `data-motion='off'`. |
| Identity | `src/components/Icon.tsx` (`Logo`), `scripts/build-icons.mjs`, `public/icons/*`, `index.html` | Drawn Prism mark: orbit ring, prism capsule, dark aperture, warm core. Generated SVG + PNG favicon, 192/512/maskable/Apple icons and a matching pre-paint splash. |
| Live background | `src/components/Background.tsx` | One WebGL canvas, one loop: SDF glass capsule, orb and lens with refraction, dispersion (high tier), environment reflections, Fresnel rim, speculars, caustics, volume beams, dust, grain and vignette; audio energy, theme + artwork palette blending, scroll and device-tilt parallax, hidden-tab pause, quality drop, reduced-motion still frame, never the LCP element, 2D fallback. |
| Home | `src/pages/Home.tsx` | Greeting, featured Viral now card, Viral now rail, Viral chart (real Archive popularity plus local plays, one row per album), mixes, fresh albums, recently played. |
| Settings picker | `src/components/ThemePicker.tsx` | Mode, five theme cards with contrast badges, custom accent with live gate, text size, motion, haptics, language and the contrast report (`data-testid="theme-picker"`). |
| Other screens | `src/features/discover/styles.ts`, `src/features/lyrics/lyrics.css`, `src/features/player/player.css`, `src/features/account/ui/account.css`, `src/features/social/ui/social.css`, `src/styles/community.css`, `src/styles/extras.css` | Discover search/browse, lyrics, player defaults, account/social, stats, following and downloads restyled onto Prism tokens and radii; `--lm-*` maps onto `--lu-*`. |
| Share studio | `src/features/design/share-studio.ts`, `share.ts` | Recap and lyric PNG cards, still used by `/recap`. |

First load ships one CSS file (`src/styles/app.css`) plus the player engine CSS;
the old `features/design/styles/*.css` files are no longer imported by the app.

---

## Legacy design module demo (kept for tests only)

The rest of this file documents the framework-free design module: twelve glass
widgets, a reorderable demo home, the old theme panel, canvas share cards and
`standalone.html`. The app no longer mounts the demo home, widgets or old theme
panel — React pages (`Home.tsx`, `ThemePicker.tsx`) replace them. The module
code and tests remain for the contrast gate, theme tokens, share studio and the
standalone demo fixture. It has zero runtime dependencies, no external fonts,
no images, no trackers and no network calls.

---

## 1. Direction

* **Liquid glass on live light.** A soft, breathing light field sits behind
  frosted panels. Glass has a bright top edge, a dark bottom edge and a single
  specular sheen; it is a material, not a flat grey card.
* **Editorial type, drawn art.** System UI and serif stacks only. Album art,
  icons, the Lumen aperture mark and the lyric quote glyph are all drawn in
  SVG or canvas by this module.
* **Five themes, two modes.** Solar (warm amber, default), Tide, Bloom, Grove,
  Iris. Each has a dark and a light palette; a custom accent slots into any of
  them and is auto-tuned so text stays readable.
* **Calm motion.** One view entrance, short state transitions, a drag that
  tracks the finger 1:1 with FLIP swaps. Motion turns off with the device
  preference or the in-app switch.
* **No emoji anywhere.** Not in copy, icons or share cards.

---

## 2. Run the demo

```bash
# 1. Build the standalone bundle (IIFE, for the CSP in standalone.html)
bun build src/features/design/demo.ts \
  --outfile src/features/design/dist/standalone.js \
  --format iife --target browser

# 2. Serve the folder (the repo has no root package.json; any static server works)
python3 -m http.server 3000 --bind 0.0.0.0 --directory src/features/design
# open http://127.0.0.1:3000/standalone.html

# 3. Unit tests (Node 24 type stripping, no dependencies)
node --test tests/design/*.test.ts

# 4. Typecheck
bunx tsc -p src/features/design/tsconfig.json
```

`standalone.html` loads `styles/base.css`, `styles/widgets.css`,
`styles/screens.css` and `dist/standalone.js`. Its CSP is
`default-src 'self'; script-src 'self'; connect-src 'none'` and it links a
`data:,` favicon, so the page makes no request other than those four files.

---

## 3. Files

| File | Role |
| --- | --- |
| `types.ts` | Modes, palettes, settings, resolved theme, contrast report, storage type. |
| `contrast.ts` | Hex parsing, sRGB luminance, WCAG ratio, `ensureContrast`, `pickInk`, the 4.5:1 gate (`evaluateResolvedTheme`). |
| `themes.ts` | Five themes × dark/light, `resolveTheme`, `themeContrast`, `tokensFromTheme`, `swatchColors`, `FONT_SCALES`. |
| `store.ts` | Storage keys, `sanitizeSettings`, load/save for settings and order, in-memory storage for tests. |
| `i18n.ts` | English + German dictionaries, plural rules, `createTranslator`, date/time/number formatting. |
| `controller.ts` | `createDesignArea`: state, tokens on the root, persistence, live background, haptics, announcer. |
| `haptics.ts` | `supportsHaptics`, `haptic`, `hapticNamed`, `HAPTIC_PATTERNS` via `navigator.vibrate`. |
| `live-background.ts` | Canvas light field: drifting four-colour aura, palette blending, pauses when motion is off or reduced. |
| `home-order.ts` | Pure order helpers: defaults, normalisation, move, keyboard mapping. |
| `home.ts` | Home view: greeting, five shelves, pointer + keyboard reorder, reset, events. |
| `widgets.ts` | Twelve widgets, demo player/queue, sleep timer, mood, shuffle, events. |
| `theme-panel.ts` | Mode, theme swatches with contrast badges, custom accent, text size, switches, language, contrast report. |
| `share.ts` | Canvas drawing for lyric + recap cards in 1080×1350 and 1200×630. |
| `share-studio.ts` | Live preview, kind/format choices, PNG download, `lumen:share`. |
| `icons.ts`, `covers.ts`, `data.ts` | Drawn SVG icon set, procedural cover art (8 motifs + mosaic), invented demo catalogue. |
| `dom.ts`, `events.ts` | Small DOM helpers and the custom event names/detail types. |
| `demo.ts`, `standalone.html` | Standalone entry: top bar tabs (roving tabindex, arrow keys, hash sync), language switch, demo shell wiring. |
| `styles/base.css` | Static tokens, glass material, controls, focus ring, utilities, motion / reduced-motion / transparency / contrast rules. |
| `styles/widgets.css` | Widgetboard grid and per-widget container queries. |
| `styles/screens.css` | Demo chrome, home screen, theme panel, share studio. |
| `tsconfig.json` | Strict no-emit typecheck config (`allowImportingTsExtensions`, DOM lib). |
| `index.ts` | Public exports for the core shell. |

---

## 4. Integration points for the core shell

### 4.1 Create the controller once

```ts
import { createDesignArea } from './features/design/index.ts';

const area = createDesignArea({
  root: document.documentElement, // where data-* attributes and tokens go
  storage: window.localStorage,   // optional; falls back to localStorage / memory
  language: undefined,            // optional; otherwise stored or navigator.languages (de → de, else en)
  settings: undefined,            // optional overrides, sanitised
  liveCanvas: document.querySelector('#lu-live-bg'), // optional; omit to skip the light field
  now: () => Date.now(),          // optional, for tests
  announce: undefined,            // optional; otherwise the area adds [data-lumen-live]
});
```

`createDesignArea` returns `DesignArea`:

| Member | Meaning |
| --- | --- |
| `settings` | Current `DesignSettings` (`themeId`, `mode`, `customAccent`, `fontScale`, `smoothMotion`, `haptics`, `language`). |
| `resolved`, `report` | `ResolvedTheme` and its `ContrastReport` (9 checks, `passes`, `bodyRatio`). |
| `language`, `t` | `'en' \| 'de'` and the bound translator (`t(key, vars)`, `t.plural(key, count, vars)`). |
| `update(patch)` | Applies a settings patch, persists it and notifies views. Returns `{ applied, settings, resolved, report }`. **If the resulting palette fails the 4.5:1 gate, nothing is applied** (`applied: false`). |
| `setLanguage(lang)`, `pulse(name)`, `announce(text)`, `subscribe(fn)`, `destroy()` | Language switch, haptic pulse, live-region message, change listener, teardown. |
| `supportsHaptics()`, `prefersReducedMotion()`, `motionOn()` | Capability helpers. |

On every change the controller writes to the root element: `data-theme`,
`data-mode`, `data-motion` (`smooth` / `off`), `data-reduced-motion`,
`data-lang`, `style.colorScheme`, the `--lu-*` colour and glass tokens,
`--lu-font-scale`, and the `content` of `<meta name="theme-color">`.

### 4.2 Mount the four views

Each mount adds `lu-app` to its element, renders, and stays in sync through
`area.subscribe`. Each returns a view with `destroy()`.

| Call | Element | Returns |
| --- | --- | --- |
| `mountHomeScreen(el, area, data?)` | home screen container | `HomeView { order, moveSection(id, toIndex), resetOrder(), destroy() }` |
| `mountWidgetBoard(el, area, { data?, player?, nowMs? })` | widgets container | `WidgetBoard { player, mood, shuffleActive, setPlayer(patch), destroy() }` |
| `mountThemePanel(el, area)` | theme settings container | `ThemePanelView { destroy() }` |
| `mountShareStudio(el, area)` | share container | `ShareStudioView { destroy() }` |

`data` is any object shaped like `DemoData` (`src/features/design/data.ts`):
tracks, albums, mixes, playlists, moods, trending, listening buckets, recap.
Swap in the real library by passing the same shape, or keep the demo data for
marketing surfaces.

### 4.3 Shell duties (what the demo does, and what a real shell must do)

The demo in `demo.ts` shows the minimum wiring:

1. **Playback.** Listen for `lumen:play`. When `detail.trackId` is known, call
   `board.setPlayer({ trackId, playing: true, progress: 0.04, liked: false })`
   and announce `t('w.playbackStatus', { title, artist })`. A real shell starts
   audio there instead and feeds `progress` back with
   `board.setPlayer({ progress })` (0–1) as the track plays.
2. **Transport.** The now-playing and lock-screen widgets update their own
   state optimistically and emit `lumen:player` with
   `{ action: 'toggle' | 'next' | 'prev' | 'like', trackId, playing, liked, progress, source }`.
   The shell should drive real audio, then call `board.setPlayer(...)` with the
   authoritative result (the demo only handles play requests with a known track).
3. **Sleep timer.** `lumen:sleep` fires with `{ state: 'started' | 'stopped' | 'finished', minutes }`.
   On `finished`, pause playback. The countdown ticks once per second in the
   widget while it is mounted; the state itself is `board` state (`nowMs` is
   injectable for tests).
4. **Navigation.** "See all" buttons emit `lumen:navigate` with
   `{ section, target }`; route to the matching library view.
5. **Language.** `area.setLanguage(lang)` updates all views. The shell owns
   `<html lang>`; do `root.lang = area.language` on subscribe (the demo does).
6. **Order.** Section order is saved on the device under
   `lumen.design.home-order.v1`; `lumen:orderchange` carries `{ order }` if the
   shell wants to mirror it.
7. **Share.** On `lumen:share` (`{ kind, format, file }`) the shell may show a
   toast or open a native share sheet. The PNG is created on the device with
   `canvas.toBlob` and a temporary object URL; no upload happens.

### 4.4 Events

All events bubble and are dispatched on the view element (`composed: true`), so
one listener on the root is enough. Names are in `LUMEN_EVENTS`.

| Event | Detail | Emitted by |
| --- | --- | --- |
| `lumen:play` | `{ kind: 'track' \| 'album' \| 'mix' \| 'playlist' \| 'continue', id, title?, trackId?, source: 'home' \| 'widgets' }` | home cards, trending rows, pinned tiles, widget play buttons |
| `lumen:player` | `{ action, trackId, playing, liked, progress, source: 'now-playing' \| 'lock-screen' }` | both players |
| `lumen:mood` | `{ mood: string \| null }` | mood buttons |
| `lumen:sleep` | `{ state: 'started' \| 'stopped' \| 'finished', minutes }` | sleep timer widget |
| `lumen:shuffle` | `{ active, count }` | shuffle all widget |
| `lumen:navigate` | `{ section?, target }` | "See all" buttons |
| `lumen:orderchange` | `{ order: string[] }` | home reorder (drag, keyboard, reset) |
| `lumen:share` | `{ kind: 'lyric' \| 'recap', format: 'story' \| 'wide', file }` | share studio after a successful download |

### 4.5 Storage keys

| Key | Value |
| --- | --- |
| `lumen.design.settings.v1` | `DesignSettings` JSON (sanitised on read; unknown fields and bad values are dropped). |
| `lumen.design.home-order.v1` | Section ids in display order, e.g. `["continue","made","trending","recent","pinned"]`. |

Corrupt JSON, quota errors and missing storage never throw: the area falls back
to defaults (or memory when no storage exists).

---

## 5. Theme system and tokens

* **Themes:** `solar`, `tide`, `bloom`, `grove`, `iris`; **modes:** `dark`,
  `light`; **font scale:** `0.9`, `1`, `1.1`, `1.25`; **default:** Solar dark.
* **Settings:** `themeId`, `mode`, `customAccent` (`#rrggbb` or `null`),
  `fontScale`, `smoothMotion`, `haptics`, `language`.
* **Contrast gate:** nine foreground/background pairs are checked
  (`text`/`textMuted`/`accentText` against `bg`, `surface`, and
  `surfaceStrong` for the first two; `onAccent` on `accent`). Every pair must
  reach **4.5:1**. `update()` refuses anything that fails, theme buttons that
  fail are disabled and badged, and the report is shown live in the panel with
  ratios floored (never rounded up) to two decimals.
* **Custom accent:** the chosen hex is kept exactly as `--lu-accent` and
  `--lu-aura-1`; `accentText` (accent-coloured text, links, focus ring) and
  `onAccent` (ink on accent buttons) are derived with `ensureContrast` so the
  gate still passes for any hex — including pale yellow in light mode or near
  black in dark mode.
* **Text size:** type tokens are `calc(… * var(--lu-font-scale, 1))`; the
  controller sets `--lu-font-scale` on the root, so every `--lu-t-*` token and
  every view scales together.
* **Smooth motion switch:** sets `data-motion="off"`, which stops the live
  background and removes transitions/animations in CSS. The device preference
  `prefers-reduced-motion` does the same and shows a note in the panel.

### 5.1 CSS custom properties

Set by `tokensFromTheme()` on the root (33 colours/materials):

`--lu-bg`, `--lu-surface`, `--lu-surface-strong`, `--lu-text`,
`--lu-text-muted`, `--lu-accent`, `--lu-accent-2`, `--lu-accent-3`,
`--lu-on-accent`, `--lu-accent-text`, `--lu-aura-1` … `--lu-aura-4`,
`--lu-border`, `--lu-glass-hi`, `--lu-glass-lo`, `--lu-glass-inset`,
`--lu-glass-inset-strong`, `--lu-edge-hi`, `--lu-edge-lo`, `--lu-edge-shade`,
`--lu-sheen`, `--lu-shadow`, `--lu-shadow-soft`, `--lu-focus` (= accent text,
so the ring reaches 4.5:1 on the ground), `--lu-selection`, `--lu-scrim`,
`--lu-track`, `--lu-chip`, `--lu-chip-hover`, `--lu-danger`, `--lu-success`.

Static tokens in `base.css` (the shell may override them): `--lu-font-sans`,
`--lu-font-serif`, `--lu-font-mono`, `--lu-t-2xs` … `--lu-t-5xl`,
`--lu-r-xs` … `--lu-r-panel`, `--lu-r-pill`, `--lu-gap`, `--lu-pad`,
`--lu-dur-1` … `--lu-dur-4`, `--lu-ease`, `--lu-ease-spring`. Fallback values
for Solar dark are declared on `.lu-app` so the page renders before the
controller runs.

### 5.2 Contrast table (measured in the browser and in unit tests)

`body` is the lowest of the three body-text pairs (`text` on `bg`, `surface`,
`surfaceStrong`); `min` is the lowest of all nine checks. All must be ≥ 4.5.

| Theme | Mode | Body | Min | Lowest check |
| --- | --- | --- | --- | --- |
| Solar | dark | 16.43 | 8.85 | secondary text on raised glass |
| Solar | light | 15.58 | 4.52 | accent text on background |
| Tide | dark | 15.86 | 7.81 | secondary text on raised glass |
| Tide | light | 15.18 | 4.54 | accent text on background |
| Bloom | dark | 16.11 | 7.43 | secondary text on raised glass |
| Bloom | light | 15.65 | 4.74 | accent text on background |
| Grove | dark | 15.45 | 8.03 | secondary text on raised glass |
| Grove | light | 15.14 | 4.61 | accent text on background |
| Iris | dark | 15.82 | 7.10 | secondary text on raised glass |
| Iris | light | 16.01 | 6.07 | accent text on background |

---

## 6. Home screen

* **Greeting by hour:** 5–11 morning, 12–16 afternoon, 17–21 evening, 22–4
  night. Line: `{greeting}, {name}.` plus `{minutes} min listened today`,
  `{n} mixes ready for you`, the weekday date and a reorder hint.
* **Five shelves, in default order:** `continue` (Continue listening),
  `made` (Made for you), `trending` (Trending songs), `recent` (Recently
  added), `pinned` (Pinned playlists).
* **Pointer reorder:** grab the 36 px handle; the shelf follows the pointer
  1:1 (`translate3d`), swaps slots when its centre crosses a neighbour's
  centre, neighbours FLIP with WAAPI, edges auto-scroll, **Escape** cancels and
  restores the saved order, release commits, saves and returns focus to the
  handle. Pointer capture is taken on the stable home root and listeners live
  on `window`, because swapping shelves moves the handle in the DOM (which
  would otherwise drop the handle's capture — this was a real bug found in
  browser testing).
* **Keyboard reorder:** focus a handle; ArrowUp / ArrowDown / Home / End move
  the shelf, focus stays on the moved handle and the move is announced
  ("Pinned playlists moved to position 4 of 5.").
* **Persistence:** saved under `lumen.design.home-order.v1`; "Reset order"
  appears once the order differs from the default.
* **Container queries:** `.lu-home` is container `home`; each `.lu-shelf` is
  container `shelf`. Rails use `grid-auto-columns: max(13.5rem, (100cqi − 3·gap)/4)`
  and switch to `min(72cqi, 16.5rem)` under 52rem. The trending row drops its
  duration column under 38rem. Rails scroll and snap inside their own box, so
  the page never scrolls sideways.

---

## 7. Widgets

Twelve widgets, each an `<article class="lu-widget lu-glass" data-widget="…">`
and its own container (`widget`):

`now-playing`, `lock-screen`, `favourite-playlist`, `listening-time`,
`recently-played`, `song-of-the-day`, `daily-mix`, `new-releases`,
`mood-buttons`, `top-artist`, `sleep-timer`, `shuffle-all`.

The board is container `widgetboard`; the order above is chosen so the grid
tiles with **no gaps** at every breakpoint:

| Board width | Columns | Tiling per row band |
| --- | --- | --- |
| < 36rem | 1 | one card per row |
| 36–44rem | 2 | now; lock + fav; listening + recently; song + daily; new; mood; top + sleep; shuffle |
| 44–70rem | 6 | now; lock + fav; listening + recently; song + daily; new; mood; top + sleep; shuffle |
| ≥ 70rem | 12 | now (6×2) + lock (3×2) + fav (3) + listening (3); recently + song + daily (4 each); new + mood (6 each); top + sleep + shuffle (4 each) |

Notes:

* `listening-time` draws the 12 two-hour buckets with a peak bar and accessible
  summary; goal is 60 min with a reached state.
* `new-releases` is a three-column grid, which becomes a horizontal snap rail
  inside the card when the widget itself is under 25rem.
* `sleep-timer` offers 15 / 30 / 45 / 60 min, counts down once per second,
  disables the presets while running and emits `started`, `stopped` and
  `finished`.
* `mood-buttons` is a single-select group (Focus, Move, Unwind, Spark) with
  `aria-pressed`; its live text reports the selection.
* `shuffle-all` toggles and emits `{ active, count }` (248 songs in the demo).
* `lock-screen` mirrors the player state (track, progress, transport) in a
  phone-lock-screen composition inside the glass card.
* Haptics use `navigator.vibrate` only when supported and enabled: tap 8 ms,
  press 12 ms, snap `[8, 22, 12]`; the switch is disabled where unsupported.

---

## 8. Share cards

Drawn on a 2D canvas at exact pixel size, from the resolved theme:

| Kind | Format | Pixels | File name |
| --- | --- | --- | --- |
| Lyric | story | 1080 × 1350 | `lumen-lyric-1080x1350.png` |
| Lyric | wide | 1200 × 630 | `lumen-lyric-1200x630.png` |
| Recap | story | 1080 × 1350 | `lumen-recap-1080x1350.png` |
| Recap | wide | 1200 × 630 | `lumen-recap-1200x630.png` |

* **Artwork:** theme ground with four radial aura lights, fine aperture rings,
  a vignette, a frosted glass panel with sheen and 2 px edge, the Lumen mark
  (drawn arcs + wordmark), a drawn double-quote glyph, an accent rule, the
  album tile redrawn from its procedural cover spec, and a bar chart whose peak
  day is filled with the accent.
* **Fonts:** system stacks only — `ui-sans-serif, system-ui, -apple-system,
  "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` and `ui-serif,
  "Iowan Old Style", "Palatino Linotype", Georgia, serif`. No `@font-face`, no
  URLs.
* **No emoji:** only words, numbers and drawn geometry.
* **Text fitting:** `wrapText` wraps on words and breaks over-long words;
  `fitText` shrinks from 88 px to a floor until the text fits its line budget;
  `fitSingleLine` ellipsises. The story lyric keeps each of the four lines
  whole (maxLines 4, 88 → 42 px) and centres the block between the quote glyph
  and the accent rule; the wide recap keeps its note under the stats block.
* **Theme colours:** the card is redrawn from `area.resolved` whenever the
  theme, mode or accent changes.
* **Export:** `exportSharePng(canvas)` → `canvas.toBlob('image/png')`; the
  studio downloads via a temporary object URL and has 1.5 s later revoked, sets
  `[data-share-status]` ("Saved …" or a failure message) and emits
  `lumen:share`. Nothing leaves the device.

Real exports produced by the browser session are in `tests/design/exports/`
(all four cards, exported from the built page after the fixes below).

---

## 9. Language, accessibility, guidelines

* **English + German** dictionaries with key parity (`MessageKey` is derived
  from `en`; `de` is `Record<MessageKey, string>`), placeholder parity, plural
  families (`_one` / `_other`, via `Intl.PluralRules`), and Intl date, clock
  and number formatting. Every visible string comes from `i18n.ts`.
* **Focus:** one visible focus ring (`outline: 2px solid var(--lu-focus)` with
  offset), never removed except next to `:focus-visible`. A skip link jumps to
  `#lu-main`. Tabs use roving tabindex with ArrowLeft / ArrowRight / Home / End.
* **Announcements:** the controller appends a visually hidden
  `[data-lumen-live]` region (`role="status"`, `aria-live="polite"`,
  `aria-atomic="true"`) and fills it on reorder, theme, accent, size, switch,
  language, sleep, mood, shuffle, play and share events.
* **Drag alternative:** full keyboard reorder plus a visible reset button;
  handles have descriptive labels and `aria-describedby` on the hint.
* **Media preferences:** `prefers-reduced-motion` (also freezes the live
  background and shows a note), `prefers-reduced-transparency` (solid panels),
  `prefers-contrast: more` (stronger edges/focus), `forced-colors` friendly
  borders. `touch-action: none` on handles and `manipulation` on controls.
* **Touch targets:** 36 px handles and small icon buttons, 40–48 px tabs, 44 px
  primary buttons, 62 px size buttons.
* **No sideways scroll:** verified at 320, 390, 600, 640, 700, 768, 800, 1024
  and 1280 px. Horizontal scrolling exists only inside card rails and the
  new-releases rail.
* **Zero external requests:** static tests check source and bundle for `http(s)`
  URLs (only the SVG namespace is allowed), `url(`, `@import`, `@font-face`,
  `fetch`, `XMLHttpRequest`, `sendBeacon`, `WebSocket`; the browser session
  confirmed only the four local files load. (A preview proxy may inject its
  own beacon on a hosted preview domain; that is not part of this module.)

---

## 10. Tests and verification

### 10.1 Unit tests — 51 tests, all passing

`node --test tests/design/*.test.ts` (Node 24 strips types natively; no
dependencies). Helpers: `tests/design/mock-canvas.ts` (recording 2D context).

| File | Tests | Covers |
| --- | --- | --- |
| `contrast.test.ts` | 6 | hex normalisation, WCAG reference ratios, `mix`/`pickInk`, `ensureContrast` against several backgrounds, gate passes a good theme and fails washed-out body or muted text, ratio formatting never overstates. |
| `themes.test.ts` | 9 | five themes × two modes with stable ids, all 10 pass the 4.5:1 gate, dark is dark / light is light, the 33 tokens are complete and deterministic, custom accents (eight, both modes) keep the gate green, unknown theme falls back, swatch colours, sanitising settings, storage round-trip and corrupt-data recovery. |
| `i18n.test.ts` | 8 | key parity, placeholder parity per key, non-empty, no emoji, no `...` (uses `…`), no straight double quotes, plural families complete, plural selection EN/DE, interpolation, German touch points, `detectLanguage`, Intl date/clock/number/hours formatting. |
| `home.test.ts` | 6 | greeting at 17 hour boundaries, five shelves with translations, `normalizeHomeOrder` repairs, `moveItem` / `moveHomeSection` immutability, keyboard mapping (arrows, Home, End, no-ops at edges), order persistence including throwing storage. |
| `widgets.test.ts` | 6 | 12 distinct widgets with EN/DE titles, demo catalogue integrity (references, colours, sums, 248 songs, 42/60 min, 384 min week), `peakBucket`, sleep timer start/tick/done/stop/format, haptics with stub/disabled/unsupported/throwing navigator, `lerpPalette`. |
| `share.test.ts` | 8 | all four cards draw at exact sizes with balanced save/restore, every text inside the canvas bounds, theme colours used, arcs/rounded rects/curves drawn, no emoji or external font strings; lyric content; recap content and German labels; `wrapText` / `fitText` budgets and ellipsis; file names; dictionary keys. |
| `guidelines.test.ts` | 8 | only allowed folders, no URLs / network APIs / CSS `url()` / `@import` / `@font-face` in source and bundle, no emoji in source or bundle, container queries + `:focus-visible` + reduced motion/transparency/contrast present, no `transition: all`, single `outline: none` next to focus-visible, no fixed wide px widths or `100vw`, HTML zoomable/self-contained/no inline script or handlers, icons drawn as inline SVG, every static `lu-*` class has a CSS rule, no untranslated sentences in view templates. |

### 10.2 Typecheck and build

* `bunx tsc -p src/features/design/tsconfig.json` → clean (strict, no emit).
* `bun build … --format iife --target browser` → `dist/standalone.js`, about
  190 KB unminified, 0 external imports.

### 10.3 Browser verification (real Chromium, real rendering)

Local Chromium could not launch in this sandbox (no system libs such as
`libglib-2.0.so.0`, no root to install them), so the page was verified in the
Freebuff preview browser at the preview URL with Playwright scripts and real
screenshots. `tests/design/browser-check.mjs` mirrors this session as an
optional local script (needs Playwright + Chromium outside the repo;
`node --check` passes, but it was **not** executed end-to-end locally).

Verified in the browser (all green in the final state):

* **Home (1280):** greeting matches the clock, date + subtitle, five shelves
  in order, handles/See all/cards present, hint, hidden reset, live light
  canvas painted, no overflow, play emits `lumen:play` and announces.
* **Reorder:** pointer drag (live classes, live swap, commit, save, focus
  return, `lumen:orderchange`), Escape cancel, reload persistence, keyboard
  ArrowUp/Home/End/Tab with announcement, reset restores default and hides.
* **Widgets:** 12 cards, 12 columns at 1280 with five gap-free row bands, no
  overlaps or out-of-board cards, no emoji/placeholders/`NaN`, played track
  shown in now-playing and mirrored on the lock screen, play/pause label and
  `lumen:player`, sleep timer countdown + stop + events, mood single-select,
  shuffle on, no sideways scroll. Grid re-checked at 1024, 800, 768 (6 cols),
  700, 640 (2 cols), 600 (container 561 px → 1 col), 390, 320 (1 col).
* **Theme:** all 10 theme/mode pairs apply `data-theme`/`data-mode`/
  `color-scheme`, store settings, update `<meta name="theme-color">` and pass
  with 9/9 rows (lowest 4.52); custom accent `#e0457a` applies and passes;
  pale `#ffe066` in light mode is tamed (`accentText` `#7a6c31`, ink
  `#0a0a0f`); invalid `#12` shows an `role="alert"` error and keeps the accent;
  reset returns to the theme accent; 125 % scales the title 44 → 54.3 px with
  no overflow; smooth-motion switch sets `data-motion="off"`; haptics stub
  receives pulses when on and none when off; iris + light + `#0f766e` persist
  across reload with the hash restoring the theme tab.
* **Language:** DE switches `lang`, title, tabs (Start / Widgets / Design /
  Teilen), theme panel copy, theme names (Solar, Tide, Blüte, Hain, Iris),
  footer, skip link, home greeting/subtitle/shelf titles/hint, 12 German
  widget titles (Läuft gerade … Zufallswiedergabe), share heading; no English
  labels left, no emoji, no raw placeholders; EN restores everything.
* **Share:** all four cards at exact sizes, distinct colours 112–137 per
  sample, opaque pixels, pressed states and labels follow kind/format, preview
  stays in the viewport, light theme repaints the canvas, download produces
  `lumen-recap-1200x630.png` (real 1200×630 PNG, ~640 KB, saved to
  `tests/design/exports/`), status "Saved …" with `tone="ok"`, `lumen:share`
  emitted. All four cards were downloaded and inspected by eye.
* **Mobile (390, 320):** no sideways scroll or out-of-viewport element on any
  tab; four tabs fit (icon above label, 82 px / 64 px wide, 48 px tall); shelf
  rail scrolls inside its box; single-column widgets; swatch cards 316/246 px
  wide, four size buttons; share preview 333/263 px wide; page height
  2.2–3.8 k px.
* **Network / console:** zero external requests, no console errors, no page
  errors.

Issues found in browser verification and fixed:

1. `.lu-sr` was unstyled (CSS only had `.lu-sr-only`) — screen-reader text was
   visible and took grid cells in trending rows and the contrast list.
2. Pointer drag lost capture when the handle's shelf moved in the DOM, so a
   drag never committed. Capture now sits on the stable home root and
   listeners on `window`.
3. Missing CSS for `.lu-btn--soft`, `.lu-play--lg`, `.lu-chip--static`,
   `.lu-color` (now defined; a unit test guards static class names).
4. Wide recap card: the note overlapped the "Top genre" tile (moved under the
   stats); lyric wide: the top-right mark clipped the cover (moved into the
   gutter); lyric story wrapped with one-word orphans (now keeps each line
   whole, 88 → 42 px, centred block).
5. `translatePlural` now binds `{n}` as well as `{count}`, so plural strings
   using `{n}` render correctly.

Screenshots (`tests/design/screenshots/`, 17 files): `1280-home.png`,
`1280-home-de.png`, `1280-widgets.png`, `1280-theme-dark.png`,
`1280-theme-light.png`, `1280-theme-de.png`, `1280-share-lyric.png`,
`1280-share-lyric-wide.png`, `1280-share-recap-wide.png`, and
`390-{home,widgets,theme,share}.png`, `320-{home,widgets,theme,share}.png`.
Exports (`tests/design/exports/`): the four `lumen-*-{1080x1350,1200x630}.png`
cards.

---

## 11. What is not proven yet

* **Core shell integration.** Nothing here has run inside the real app: no real
  player, library, routing, auth or persistence layer was available. The shell
  must wire `lumen:play` / `lumen:player` / `lumen:navigate` / `lumen:sleep`
  itself (section 4.3).
* **Real audio and timing.** Progress is demo data (a fixed 0.04 start); the
  player has not been driven by real playback ticks.
* **Haptics on hardware.** Only a `navigator.vibrate` stub was exercised; iOS
  Safari does not expose `vibrate` and shows the switch disabled.
* **Touch drag on a real phone.** Pointer Events with capture on the home root
  and `touch-action: none` on handles were verified with a mouse at 1280 px;
  an actual touch drag was not performed (no physical device).
* **Other engines / OS fonts.** Canvas export and layout were verified in
  Chromium only (Linux font fallbacks). Safari/Firefox (e.g. `toBlob` and
  object-URL download quirks) and Apple/Windows font metrics (lyric fitting,
  `ui-serif`) are untested; the lyric fitter has a 42 px floor and four-line
  budget, but very long real lyrics/titles will ellipsise.
* **Emulated media preferences.** The CSS for `prefers-reduced-motion`,
  `prefers-reduced-transparency`, `prefers-contrast: more` and `forced-colors`
  exists and the in-app switches were tested, but the OS-level media emulation
  was not screenshotted.
* **Every light mode by eye.** All ten palettes were measured for contrast in
  the browser; Bloom light was reviewed in screenshots, the other light modes
  were checked numerically only.
* **The optional local Playwright script.** `tests/design/browser-check.mjs`
  was written from the verified session but could not be run end-to-end in
  this environment; run it once where Chromium has its system libraries.
* **Screenshot weight.** `tests/design/screenshots` is ~16 MB and
  `tests/design/exports` ~3.4 MB of PNG evidence; drop or shrink them if the
  branch needs to stay light.
