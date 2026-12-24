# Player and audio module

The player area of Lumen: playback of a track queue, waveform seek bar with cached peaks,
crossfade / gapless / speed / A-B loop, equalizer, bass boost, loudness normalisation, quality
levels, a visualizer, cover-art colours, Media Session controls, car mode, sleep timer,
data saver and storage numbers.

Everything lives in `src/features/player/` (plain TypeScript + DOM, no runtime dependencies,
no keys, no network services, no build step). Tests are in `tests/player/`. The module is
self-contained: it does not import anything from the rest of the app and it does not touch
`localStorage`, IndexedDB or `navigator.mediaSession` without a feature check.

## Files

| File | Purpose |
| --- | --- |
| `index.ts` | Public surface: re-exports every module. |
| `app.ts` | `PlayerApp` / `createPlayerApp`: wires view, core, graph, visualizer, Media Session, sleep timer, palette, peaks and storage. |
| `player-view.ts` | `PlayerView`: the compact player panel (DOM, events, labels, aria). |
| `player.css` | Scoped styles for `.lm-player`, car mode, focus rings, reduced motion. |
| `playback.ts` | `PlaybackCore`: two decks, queue, gapless handoff, crossfade, A-B loop, speed, sleep fade. |
| `decks.ts` | `Deck` interface, `HtmlDeck` (hidden `<audio>` element, optional gain channel). |
| `queue.ts` | `PlayQueue`: order, shuffle, repeat, previous/next. |
| `crossfade.ts` | Fade curves, crossfade length. |
| `ab-loop.ts` | `AbLoop`: A/B points, 1 s minimum, region check. |
| `audio-graph.ts` | `AudioGraph`: deck gain → input → bass shelf → 10 EQ bands → normalisation → master → analyser → output. `scheduleDeckGain`. |
| `audio-settings.ts` | Settings model, defaults, normalisation, presets, data policy (`resolveDataPolicy`), stream/artwork pickers, load/save. |
| `loudness.ts` | `normalizationGainDb`: target LUFS, ±12 dB limit, −1 dBFS peak ceiling. |
| `peaks.ts` | Peak analysis, compact record codec (`LMPK`), `MemoryPeakStore`, `IndexedDbPeakStore`, `PeakService` (cache first, in-flight dedupe). |
| `waveform.ts` | `WaveformSeekBar`: canvas bars, loop region, thumb; pointer, touch and keyboard scrubbing. |
| `palette.ts` | Colour maths, dominant cover colour, `derivePalette`, `ensureContrast`, `applyPalette`, `CoverPaletteService`. |
| `visualizer.ts` | Spectrum bars from the single `AnalyserNode`, attack/release smoothing, frame cap, reduced motion. |
| `media-session.ts` | `MediaSessionController`: metadata, playback/position state, action handlers. |
| `sleep-timer.ts` | `SleepTimer`: minutes or end of track, fade before pause. |
| `storage.ts` | `StorageReporter`: browser usage/quota plus byte counts per category, clear. |
| `strings.ts` | English and German strings, `t(locale, key, params)`. |
| `icons.ts` | Inline SVG transport icons (no emoji, no image files). |
| `types.ts`, `util.ts` | Shared types, `Emitter`, `Scheduler`, stores, time formatting. |

## Quick start in the core shell

```ts
import {
  applyPalette,
  createPlayerApp,
  type Palette,
  type PlayerApp,
  type Track,
} from './features/player';
import './features/player/player.css';

const player: PlayerApp = createPlayerApp({
  container: document.querySelector('#player')!, // receives the panel and two hidden <audio> elements
  tracks,
  locale: 'de', // 'en' | 'de'
  startIndex: 0,
  onPalette: (palette: Palette | null) => {
    // Tint the page behind the player; null means "no cover colour".
    applyPalette(document.documentElement.style, palette, 'lm');
  },
});

// The catalog changed (reload, search result, new queue):
player.updateTracks(nextTracks, { startIndex: 0 });

// Network changed (navigator.connection 'change'): re-read hints and re-apply the data policy.
player.refreshPolicy();

// Leave the player route:
player.destroy();
```

`player.css` is a plain stylesheet; import it once from the shell. Its selectors are all
under `.lm-player`. The panel is a compact card: `width: 100%`, `max-width: 720px`,
centred, never full screen. The settings panel scrolls inside `max-height: min(58vh, 520px)`.

## Integration points

### 1. Container and generated DOM

`createPlayerApp({ container })` appends, in this order:

1. Two hidden `<audio data-lm-deck="a|b">` elements (the two decks). The shell must not
   remove or hide them in another way; they need to stay in the document to play.
2. One `<section class="lm-player" role="region" aria-label="Player" lang="…" data-car="false">`
   holding header, status line, visualizer canvas, cover image slot, waveform, transport,
   chips and the settings panel.

The panel is fully keyboard reachable. Transport buttons are real `<button type="button">`
elements with `aria-label`; the waveform is `role="slider"` with arrow/Page/Home/End keys;
every control is a native input with a label. Pass `mountUi: false` to run without the panel
(see "Using parts without the panel").

### 2. Track data

`Track` (see `types.ts`) is the only catalog contract:

```ts
interface Track {
  id: string;            // stable; used as peak cache key
  title: string;
  artist: string;
  album?: string;
  url: string;           // always required, default stream
  sources?: Partial<Record<'low' | 'normal' | 'high' | 'lossless', string>>;
  duration?: number;     // seconds, when the catalog knows it
  artwork?: { src: string; sizes?: string; type?: string }[];
  loudnessDb?: number;   // optional measured integrated loudness in LUFS
}
```

- `sources`: the player picks the tier from the data policy (`low`, `normal`, `high`,
  `lossless`) and falls back to lower tiers, then to `url`. Missing tiers never block playback.
- `artwork`: `sizes` must look like `96x96` for the smallest/largest pick. Under data saver
  only the smallest entry is used for the panel, Media Session and cover colour. Media
  Session artwork URLs should be absolute (`https://…`); the browser rejects relative paths
  there.
- Cover colour extraction draws the image into a canvas and reads pixels. This needs CORS
  headers on the image host or `paletteOptions: { crossOrigin: null }` with a same-origin
  proxy. On any failure the palette stays neutral; playback is not affected.
- `loudnessDb` is optional. When it is missing, normalisation uses the loudness measured
  from the decoded peaks record of the current track.

### 3. Options of `createPlayerApp` (`PlayerAppOptions`)

Only `container` and `tracks` are required. All others are optional hooks for the shell or
for tests; the defaults use browser APIs.

| Option | Default | Use in the shell / tests |
| --- | --- | --- |
| `startIndex` | `0` | Initial track in the queue. |
| `locale` | `'en'` | `'en'` or `'de'`. Change live with `player.setLocale(locale)`. |
| `settings` | stored values | Partial override of `AudioSettings`, applied on top of stored settings. |
| `storage` | `localStorage` | Key-value store for settings and cover colours. `null` disables storage. |
| `peakStore` | IndexedDB, else memory | `IndexedDbPeakStore`, `MemoryPeakStore` or your own; `null` decodes without cache. |
| `peaks` | `{ buckets: 800 }` | `buckets` (16..4096), `fetch(url)`, `decode(buffer)` overrides. |
| `paletteService` / `paletteOptions` | own service | Share a palette cache or set `crossOrigin`, `size`, `loadPixels`. |
| `createAudioContext` | `AudioContext` / `webkitAudioContext` | Test double. |
| `createDeck` | `HtmlDeck` | Test double; returns a `Deck`. |
| `scheduler` | real timers | `setTimeout` / `clearTimeout` / `now`; tests pass a manual clock. |
| `mediaSession` | `navigator.mediaSession` | `null` disables; tests pass `FakeMediaSession`. |
| `metadataFactory` | `MediaMetadata` | Builds the metadata object. |
| `network` | `navigator.connection` | Returns `{ saveData, effectiveType }` for the data policy. |
| `reducedMotion`, `raf`, `caf` | DOM / window | Visualizer hooks. |
| `storageEstimate`, `storagePersisted` | `navigator.storage` | Storage numbers. |
| `storageCategories` | none | Extra rows for the storage panel (see below). |
| `onPalette(palette \| null)` | none | Tint the page background, theme the shell. |
| `onTrackChange(track, reason)` | none | `reason`: `'load' \| 'manual' \| 'auto'`. |
| `onError(error)` | none | Playback errors; the panel also shows a localized message. |
| `autoplay` | `false` | Start without a gesture. Web Audio processing starts at the first gesture. |
| `mountUi` | `true` | `false` creates no DOM panel (headless controller). |

### 4. Palette and CSS variables

`onPalette` receives a `Palette` (or `null` when cover colours are off, there is no artwork,
or extraction failed). The panel itself gets the palette as inline custom properties on
`.lm-player`; the shell background is the shell's job:

```ts
onPalette: (palette) => applyPalette(document.documentElement.style, palette, 'lm'),
```

`applyPalette(target, palette, prefix)` writes (`null` removes them):
`--{prefix}-bg`, `-surface`, `-text`, `-text-muted`, `-accent`, `-on-accent`,
`-wave-played`, `-wave-unplayed`, `-border`, `-viz-0..2`, `-surface-rgb`.
`FALLBACK_PALETTE` is the neutral palette. `palette.contrast` has the measured ratios;
text on background/surface, muted text, accent and button text are all kept at 4.5:1 or
more for every hue (tested over the hue wheel).

`player.css` reads these variables (with fallbacks) on `.lm-player`:
`--lm-player-bg`, `--lm-player-surface`, `--lm-player-text`, `--lm-player-text-muted`,
`--lm-player-accent`, `--lm-player-on-accent`, `--lm-player-wave-played`,
`--lm-player-wave-unplayed`, `--lm-player-border`, `--lm-player-viz-0..2`,
`--lm-player-gap`. Shell tokens it can reuse if present: `--lm-radius-lg`, `--lm-shadow`,
`--lm-font`. Override `--lm-player-*` on `.lm-player` or a parent to theme without code.

### 5. Persistence keys

| What | Where | Key / name |
| --- | --- | --- |
| Settings JSON | `storage` (localStorage) | `lm.player.settings.v1` (`SETTINGS_STORAGE_KEY`) |
| Cover colour (hex of the base colour) | `storage` | `lm.player.cover.v1:<hash of artwork URL>` |
| Waveform peaks | IndexedDB database `lm-player`, store `peaks` | `${track.id}:v1:b${buckets}` |

Corrupt or foreign data is ignored and replaced with defaults. Storage failures (private
mode, quota) are swallowed; the player keeps working in memory.

### 6. Settings model

`AudioSettings` is one flat object; `updateSettings(patch)` and `updateEq(patch)` validate
and clamp every field (`normalizeSettings`), persist and apply at once.

| Field | Range / values | Default |
| --- | --- | --- |
| `crossfadeSeconds` | 0..12 | `0` |
| `gapless` | boolean | `true` |
| `speed` | 0.5..2.5 | `1` |
| `repeat` | `'off' \| 'all' \| 'one'` | `'off'` |
| `shuffle` | boolean | `false` |
| `eq.enabled` | boolean | `false` |
| `eq.preset` | `flat`, `bass`, `vocal`, `rock`, `jazz`, `electronic`, `custom` | `'flat'` |
| `eq.gains` | 10 bands × −12..12 dB at 31, 62, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz | all 0 |
| `bassBoostDb` | 0..12 dB, low shelf at 90 Hz | `0` |
| `normalizeLoudness` | boolean | `false` |
| `targetLoudness` | −24..−9 LUFS | `-14` |
| `quality` | `'auto' \| 'low' \| 'normal' \| 'high' \| 'lossless'` | `'auto'` |
| `dataSaver` | boolean | `false` |
| `carMode` | boolean | `false` |
| `coverBackground` | boolean | `true` |
| `visualizer` | boolean | `true` |
| `sleepFadeSeconds` | 0..15 | `5` |

A preset stays in charge of its gains: sending `updateEq({ gains })` without
`preset: 'custom'` is ignored while a known preset is active.

### 7. App methods (all used by the panel, also callable from the shell)

- Transport: `play()`, `pause()`, `togglePlay()`, `previous()`, `next()`, `seek(seconds)`,
  `seekPreview(seconds)` (scrub preview), `setSpeed(rate)`.
- Loop: `setLoopA()`, `setLoopB()`, `clearLoop()`.
- Sleep timer: `setSleepOff()`, `setSleepMinutes(minutes)`, `setSleepEndOfTrack()`.
- Settings: `updateSettings(patch)`, `updateEq(patch)`, `setCarMode(on)`,
  `setDataSaver(on)`, `setLocale(locale)`.
- Catalog / policy: `updateTracks(tracks, { startIndex?, autoplay? })` keeps the current
  track playing when it still exists; `refreshPolicy()`.
- Storage: `refreshStorage()`, `clearStorageCategory(id)`.
- Lifecycle: `destroy()` removes the panel, the hidden audio elements, timers and listeners,
  clears Media Session and pauses the decks.
- Read-only getters: `core`, `view`, `graph`, `visualizer`, `palette`, `settings`, `locale`,
  `audio` (the two `<audio>` elements), `decks`, `storageState` (`{ report, busy }`),
  `mediaSession`, `sleepTimer`, `peaks`, `palettes`, `storageReporter`,
  `getPolicy()` (`DataPolicy`).

Keyboard shortcuts are the shell's job; the panel has no global key listeners. Use `player`
methods from your shortcut handler.

### 8. Media Session

`PlayerApp` binds `navigator.mediaSession` (or `options.mediaSession`) automatically:

- metadata: title, artist, album, artwork (largest two entries; smallest only under data saver),
- playback state: `playing` / `paused` / `none`,
- position state: on every state change and at most once per second while playing,
- actions: `play`, `pause`, `nexttrack`, `previoustrack`, `seekto`, `seekbackward` (10 s),
  `seekforward` (10 s). Unsupported actions are skipped silently.

Pass `mediaSession: null` if the shell owns lock-screen controls itself.

### 9. Data saver and quality

`player.getPolicy()` returns the `DataPolicy` derived from `settings.quality`,
`settings.dataSaver` and the network hints (`saveData`, `effectiveType`):

| | normal | data saver (setting or browser hint) |
| --- | --- | --- |
| stream tier | `auto` → `normal` on 2g/3g, else `high`; or the chosen tier | `low` |
| deck preload | `auto`, next track preloaded on the standby deck | `none`, no preload |
| peaks | fetch + decode on first play, then cached | cache only; no fetch, no decode |
| artwork | largest entry | smallest entry |
| visualizer | up to 60 fps | up to 12 fps |
| normalisation | uses `loudnessDb` | uses `loudnessDb` |

`setDataSaver(true/false)` and `refreshPolicy()` re-apply the policy to both decks and the
Media Session metadata. The data policy never disables the visualizer by itself; the
`visualizer` setting and car mode do.

### 10. Storage numbers

The storage panel shows `navigator.storage.estimate()` usage/quota (or the sum of the
categories when the browser gives no numbers) plus byte counts per category:

| id | Name (en / de) | Source | Clear |
| --- | --- | --- | --- |
| `peaks` | Waveform cache / Wellenform-Cache | `peakStore.bytes()` | `peakStore.clear()` |
| `palette` | Cover colours / Cover-Farben | keys with prefix `lm.player.cover.v1:` | deletes those keys |
| `settings` | Settings / Einstellungen | `lm.player.settings.v1` entry size | deletes the key (memory values stay) |
| your ids | your `labelKey` (add the key to `strings.en` and `strings.de` in `strings.ts`) | `bytes(): number \| Promise<number>` | `clear()` |

Add catalog-owned data (for example offline downloads):

```ts
createPlayerApp({
  container,
  tracks,
  storageCategories: [{
    id: 'downloads',
    labelKey: 'storageDownloads', // add this key to the shell strings or extend strings.ts
    bytes: () => downloadBytes(),
    clear: () => clearDownloads(),
  }],
});
```

After a category is cleared the panel refreshes. Open the panel (`panelToggled(true)`
internally calls `refreshStorage()`) or call `player.refreshStorage()` after shell-side
changes. The numbers are re-read after peaks are stored and after a cover colour is
computed.

### 11. Using parts without the panel

Every part is exported on its own for a shell that wants its own layout:

```ts
import { AudioGraph, HtmlDeck, MediaSessionController, PlaybackCore, SleepTimer, WaveformSeekBar } from './features/player';
```

- `PlaybackCore` needs `createDeck` and `settings`; it emits `state`, `time`, `track`,
  `trackend`, `ended`, `loop`, `error` (`core.on(...)` returns an unsubscribe function).
- `AudioGraph` wraps the context; `graph.attach(element)` returns a `DeckChannel`
  (`source`, `gain`, `now()`, `disconnect()`) for `HtmlDeck`. Create the graph lazily on a
  user gesture, as `PlayerApp` does.
- `WaveformSeekBar` takes peaks, duration, title, locale and `onChange` / `onScrub` callbacks.
- `MediaSessionController({ session })` works with any `MediaSessionLike`.
- `SleepTimer({ scheduler, onFadeStart, onExpire })`.

## Behaviour notes

- **Web Audio is lazy.** The chain (bass boost → 10 biquad filters → normalisation gain →
  master → one `AnalyserNode` → destination) is built on the first `play()` call, which is a
  user gesture in the browser. Before that, tracks play through the `<audio>` elements
  without processing (relevant for `autoplay: true`). Only one `AnalyserNode` exists per
  graph; the visualizer reads it and nothing else.
- **Two decks.** The active deck plays; the standby deck preloads the next track (`preload
  = 'auto'`). Gapless playback starts the next deck 0.12 s before the end when the next
  track is ready; if not, the next track starts on `ended`. Crossfade starts
  `crossfadeSeconds` before the end, limited to half of a short track. Any seek or manual
  next/previous completes a running transition at once.
- **A-B loop.** Minimum region 1 s. While B is set, the tick jumps back to A when the
  playhead passes B (also on the shared element via `currentTime`). The region clears on
  track change. Feedback strings: `too-short`, `no-a`, `no-b`.
- **Loudness normalisation.** Gain = target LUFS − track loudness (or peaks estimate),
  limited to ±12 dB and to a −1 dBFS peak ceiling. It is a smooth parameter ramp, no
  compressor. Tracks without loudness data play unchanged unless peak analysis measured them.
- **Visualizer.** Starts only while playing, with the panel mounted, settings
  `visualizer: true` and not in car mode. One `requestAnimationFrame` loop. Reduced motion
  draws a single static frame. Frame cap 60 (12 under data saver); it also pauses when the
  document is hidden.
- **Sleep timer.** Minute choices 5, 10, 15, 30, 45, 60; or end of track. At
  `sleepFadeSeconds` before zero a gain fade starts, then `pause()`. In end-of-track mode the
  core does not auto-advance or crossfade; the track ends, the player pauses and the timer
  resets. A tap on play cancels a running fade.
- **Car mode.** Adds `data-car="true"` to the panel: the options button, settings panel,
  visualizer, chips and eyebrow line are hidden; the car-mode button stays so the user can
  leave car mode. Transport buttons grow to 76 px (88 px primary, 68 / 80 px below 400 px
  width), the waveform to 72 px, and title and artist text get larger. Play, previous, next,
  title, artist and waveform stay.
- **Compact panel.** Settings live in a collapsible panel (`aria-expanded`,
  `aria-controls`). Range inputs, checkboxes and selects are native controls. All touch
  targets are at least 44 px; the waveform sets `touch-action: none` and captures the
  pointer. Transport buttons use text icons from `icons.ts` (inline SVG, `aria-hidden`).
- **Focus and motion.** `:focus-visible` outlines use the accent colour;
  `prefers-reduced-motion: reduce` turns off all transitions, animations and smooth
  scrolling inside the panel.
- **Errors.** A rejected `play()` and media errors emit `error`, pause the core and show
  "This track cannot be played." (de: "Dieser Titel kann nicht abgespielt werden.") in the
  status line. The message clears on the next successful play.

## Tests and checks

```bash
# unit and DOM tests (bun test runner, happy-dom for DOM tests)
bun test tests/player

# typecheck of the module source
./node_modules/.bin/tsc -p src/features/player/tsconfig.json --noEmit
```

Dev-only packages needed for these two commands (not runtime dependencies, not imported by
`src/`): `happy-dom`, `typescript`, `bun-types` in the workspace `node_modules`
(`npm install --no-save --no-package-lock happy-dom typescript bun-types`).

172 tests in 12 files: `peaks`, `waveform`, `playback`, `queue`, `audio` (settings, graph,
`scheduleDeckGain`, `HtmlDeck`), `visualizer`, `palette`, `media-session`, `sleep-storage`,
`strings`, `player-view` (DOM, labels en/de, car mode, CSS rules) and `app` (full wiring
with fake decks, media session, stores and scheduler).

Test helpers (`tests/player/helpers.ts`): `ManualScheduler`, `FakeDeck`, fake Web Audio
nodes, `FakeMediaSession`, `MemoryKeyValueStore`, `createDom()` with a recording canvas
(2D context), pointer event helper, track and buffer factories. All tests import the test
API through `tests/player/_test-api.ts` (a single re-export of `bun:test`) so a later move
to another runner only touches that file.

`src/features/player/tsconfig.json` includes `**/*.ts` in the module folder only; the test
files are executed by bun and are not part of the source typecheck.

## Known limits and what is not proven

- No browser is available in this workspace: nothing was run in a real browser. Web Audio,
  real `AudioContext` output, real `decodeAudioData`, cover image loading and canvas pixel
  reads, Media Session on a lock screen, `navigator.storage`, IndexedDB and the actual CSS
  layout were not exercised; tests use fakes and happy-dom. The first real-browser pass
  should cover: audio actually sounding through the graph, EQ/normalisation audibility,
  gapless/crossfade timing on real `timeupdate`/`ended` events, canvas rendering at device
  pixel ratio, image CORS for cover colours, lock-screen controls and layout at 320 px.
- `bun test` was run on the versions present in this workspace; the root project has no
  `package.json` yet, so no lockfile pins them.
- Layout rules (44 px minimum targets, panel `max-height`, car-mode sizes) are checked as CSS
  text assertions, not by measuring boxes in a browser.
- Cover colour extraction needs CORS-enabled artwork or `crossOrigin: null`; otherwise the
  player falls back to the neutral palette.
- Media Session artwork must use absolute URLs.
- Settings are saved only after the first change; a fresh profile shows `0 B` for the
  settings category until then.
- Normalisation loudness from peaks is an estimate (RMS of the decoded audio); the catalog
  can provide measured `loudnessDb` for exact values.
- The player does not download, cache or stream audio itself beyond the `<audio>` elements
  and the optional peak fetch; offline downloads and source switching on network change are
  the catalog's job (`refreshPolicy()` reapplies the policy; the next load uses the new
  stream URL).
