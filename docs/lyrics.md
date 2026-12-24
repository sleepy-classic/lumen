# Lyrics — features 61–64

Synced lyrics, fullscreen lyrics, karaoke mode and line-by-line translation for Lumen.

- Source folder: `src/features/lyrics/` (own `tsconfig.json` for a typecheck of this folder only, like the other areas on main)
- Tests: `tests/lyrics/`
- Demo: `src/features/lyrics/demo/` (run: `npx vite --config src/features/lyrics/demo/vite.config.ts`, then open `http://localhost:3001/`)
- Demo screenshots: `src/features/lyrics/demo/screenshots/`

Nothing outside these paths was changed (except this doc). The module imports its own CSS (`src/features/lyrics/lyrics.css`) and its own English/German strings, so `src/lib/i18n.ts`, `src/styles/app.css`, `package.json` and the tsconfig stay untouched.

## What it does

| # | Feature | Behaviour |
|---|---------|-----------|
| 61 | Synced lyrics | LRCLIB synced lines (`[mm:ss.xx]`) are parsed and sorted. The line that matches the player position is highlighted (`aria-current="true"`). Tapping a line calls `onSeek(line.time)`. Plain (unsynced) lyrics are shown as text and are not tappable. |
| 62 | Fullscreen lyrics | Opens as a full-viewport glass layer over the live background (`createPortal` to `document.body`, z-index 140). Big type: `clamp(1.42rem, 6.2vw, 2.35rem)` at 390 px. Closes with: drag down (rubber band + velocity, or any drag past 96 px), the top-left collapse button, the bottom "Back to player" pill, or Escape. Focus is trapped inside, then restored. |
| 63 | Karaoke mode | Toggle in the panel and in fullscreen. "Hide next line" masks the upcoming line with three bars (its words are not in the DOM). "Count-in and play" seeks to 1.5 s before the first line, counts 4 beats at 90 BPM (4 dots + big number), then calls `onPlay()`. "Backing volume" (default 35 %) is sent to the shell through `onSetVolume(originalVolume × backing)`. The original volume is restored when karaoke is turned off or the track changes. **Honest note shown in the UI:** a web app cannot remove the lead vocal from one mixed track, so karaoke lowers the whole track to a softer backing volume instead. |
| 64 | Translation | Second language picked from Deutsch, English, Français, Español, Italiano, Português. Each translated line is shown under its source line. Uses **MyMemory** (`api.mymemory.translated.net/get`) — free, keyless, CORS `*`. The UI labels it: "Machine translation by MyMemory. Not checked by a person." Cache and quota failures are reported honestly (source lines stay visible). |

Empty and error states never show invented lyrics:
- LRCLIB marks the recording instrumental → "No lyrics for this track" + "LRCLIB marks this recording as instrumental."
- No record or no strict match → "No lyrics for this track" + explanation that LRCLIB has none.
- Network/HTTP failure → "Lyrics did not load" + "Try again"; HTTP 429 → "LRCLIB is busy right now…".

## Lyrics source: LRCLIB

- Base: `https://lrclib.net/api` (`/get` and `/search`). Free, keyless, no account. CORS `access-control-allow-origin: *`.
- Browser requests cannot set `User-Agent`; LRCLIB accepts requests without it. No custom headers are sent except `Accept: application/json`.
- Lookup order in `fetchLyrics(track)`:
  1. `GET /api/get?artist_name&track_name&album_name&duration` — exact record.
  2. `GET /api/search?track_name&artist_name` — best candidate by score.
  3. `GET /api/search?q=<title> <artist>` — best candidate by score.
- Match gate (`src/features/lyrics/match.ts`): title must match (exact 1.0, containment 0.8, token overlap ≥ 0.66 → 0.6), artist must match (1.0 / 0.7 / 0.5), duration must be within 15 s (within 3 s = 1.0, within 8 s = 0.6, within 15 s = 0.25, else rejected). Score = title·0.45 + artist·0.25 + duration·0.30, with small bonuses for synced (+0.03) or plain (+0.02) lyrics; threshold 0.6. This is why "Kai Engel — Waking Stars" (catalog: 319 s) does **not** use LRCLIB's 173 s "Waking Stars": the duration gate rejects it, and the track shows "No lyrics for this track".
- Requests are spaced at least 600 ms apart. A 429 is retried once (after `Retry-After` or 2 s), then reported as rate-limited. Timeout 9 s.
- Results (including "none") are cached in `localStorage` under `lumen.lyrics.v1` (60 entries, 14 days for lyrics, 3 days for "none"). `clearLyricsCache()` wipes it.
- Only tracks the shell passes in are looked up. The Lumen catalog holds only Creative Commons / public domain recordings; the module has no code path to look up anything else. It never calls a paid or scraped service.

### Real requests (24 Dec 2026)

From `node tests/lyrics/live-probe.mjs` → `tests/lyrics/live-report.json`:

| Catalog track (licence) | `/api/get` | `/api/search` | Result used by Lumen |
|---|---|---|---|
| ProleteR — April Showers, 269 s (CC BY-NC-ND 3.0) | **200**, synced + plain, 18 timed lines | 200 (20 hits) | synced lyrics |
| ProleteR — U Can Get It, 259 s (CC BY-NC-ND 3.0) | **200**, synced + plain, 35 timed lines | 200 (12 hits) | synced lyrics |
| ProleteR — Downtown Irony, 261 s (CC BY-NC-ND 3.0) | **200**, instrumental=true, no lyrics | 200 (12 hits) | instrumental → "No lyrics for this track" |
| Boogie Belgique — Black Train, 310 s (CC BY-NC-ND 3.0) | **200**, instrumental=true, no lyrics | 200 (3 hits) | instrumental → "No lyrics for this track" |
| Kai Engel — Waking Stars, 319 s (CC BY-NC-SA 4.0) | **404** | 200 (2 hits, 173 s version — rejected by duration gate) | none → "No lyrics for this track" |
| Kai Engel — Melancholy Aftersounds, 309 s (CC BY-NC-SA 4.0) | **404** | 200 (1 hit, rejected) | none |
| Monplaisir — Yellow Star, 237 s (CC0 1.0) | **404** | 200 (0 hits) | none |
| Lee Rosevere — Let That Sink In, 125 s (CC BY 4.0) | **404** | 200 (0 hits) | none |
| Kevin MacLeod — AcidJazz, 212 s (CC BY 3.0) | **404** | 200 (0 hits) | none |

Earlier one-by-one probing of 30 catalog tracks (Boogie Belgique, ProleteR, Candlegravity, Kai Engel, Monplaisir) hit **HTTP 429** after a fast burst, which is why the client throttles to one request per 600 ms. A `search` with no hits returns **200** with `[]`.

In the real browser run (`tests/lyrics/screenshot-report.json`) the demo made these live calls:

| Request | Status |
|---|---|
| `lrclib.net/api/get?artist_name=ProleteR&track_name=April+Showers&album_name=Curses+From+Past+Times&duration=269` | 200 |
| `lrclib.net/api/get?artist_name=Kai+Engel&track_name=Waking+Stars&album_name=Evening+Colors&duration=319` | 404 |
| `lrclib.net/api/search?track_name=Waking+Stars&artist_name=Kai+Engel` | 200 |
| `lrclib.net/api/search?q=Waking+Stars+Kai+Engel` | 200 |
| `lrclib.net/api/get?artist_name=Boogie+Belgique&track_name=Black+Train&album_name=Blueberry+Hill&duration=310` | 200 |
| `api.mymemory.translated.net/get?…&langpair=Autodetect%7Cde` (×2 batches) | 200 |
| `api.mymemory.translated.net/get?…&langpair=Autodetect%7Cfr` (×2 batches) | 200 |

The only console error in that run is the browser logging the expected LRCLIB 404 for Waking Stars.

## Translation: MyMemory

- `GET https://api.mymemory.translated.net/get?q=<lines joined by \n>&langpair=Autodetect|<target>`; CORS `*`; status 200; `quotaFinished: false` in the probes.
- Lines are batched up to 420 characters (MyMemory's limit is 500 bytes per query). If a batch comes back with a different line count, the client retries each line alone.
- Up to 80 lines per track; lines past that stay untranslated and the UI says so ("Some lines are not translated: the free limit allows 80 lines per track.").
- Anonymous MyMemory allows about 5000 characters per day per IP (shared). When `quotaFinished` or `responseStatus` 429/403 appears, the state becomes `quota` and the UI shows "The free MyMemory limit is reached for now. The original lyrics stay visible."
- Translated lines are cached in `lumen.lyrics.tr.v1` (600 entries). `clearTranslateCache()` wipes it.
- Source language is auto-detected by MyMemory (`Autodetect`); the user picks only the second language.

## How the shell mounts it

Imports (from `src/features/`: `./lyrics`; from `src/`: `./features/lyrics`):

```ts
import { LyricsPanel, FullscreenLyrics, requestFullscreenLyrics, LYRICS_EVENTS } from './features/lyrics';
```

`index.ts` imports `lyrics.css` once. `app.css` must be loaded before it (the shell and the demo both load it) because the module uses the shared glass tokens (`--ink`, `--ink-2`, `--glass-tint-5`, `--accent-deep`, `--scrim`, `--ease-out`, …).

### `<LyricsPanel>` — inline panel with its own fullscreen layer

```tsx
<LyricsPanel
  track={{ id: track.id, title: track.title, artist: track.artist, album: track.album, duration: track.duration }}
  position={position}          // seconds, updated by the shell from player.subscribePosition
  positionAt={positionAt}      // optional: performance.now() when position was sampled
  playing={playing}
  lang={lang}                  // 'en' | 'de'
  reducedMotion={reduced}
  onSeek={(s) => player.seek(s)}
  onPlay={() => void player.play()}
  onSetVolume={(v) => player.setVolume(v)}
  getVolume={() => player.getSnapshot().volume}
/>
```

| Prop | Type | Use |
|---|---|---|
| `track` | `LyricsTrack \| null` (`id, title, artist, album?, duration`) | `null` shows the idle panel. LRCLIB needs `duration` in seconds close to the real length. |
| `position` | `number` | Player position in seconds. Between shell updates the panel advances it by at most 1.2 s while `playing`. |
| `positionAt` | `number?` | `performance.now()` at sampling time. Without it the panel uses its own clock when `position` changes. |
| `playing` | `boolean` | Makes the active line follow the clock and controls auto-scroll. |
| `lang` | `'en' \| 'de'` | UI strings. Default `'en'`. |
| `reducedMotion` | `boolean?` | Defaults to `prefers-reduced-motion`. |
| `fetchImpl` | `typeof fetch?` | For tests. |
| `onSeek` | `(seconds: number) => void` | Line tap and count-in lead-in. |
| `onPlay` | `() => void` | Called when the 4-beat count-in ends. Must start playback at the current (already seeked) position. |
| `onSetVolume` | `(0..1) => void` | Karaoke backing volume; also used to restore the volume when karaoke ends. |
| `getVolume` | `() => number` | Volume saved when karaoke starts. With `src/lib/player.ts`: `() => player.getSnapshot().volume`. |
| `className` | `string?` | Extra class on the `<section>`. |

The panel's top-right button opens the fullscreen layer itself. The shell can also open it from anywhere by dispatching the window event:

```ts
requestFullscreenLyrics();                 // dispatches window event 'lumen:lyrics-open'
window.addEventListener(LYRICS_EVENTS.close, onClosed); // 'lumen:lyrics-close'
```

### `<FullscreenLyrics>` — standalone, if the shell keeps its own open state

```tsx
<FullscreenLyrics open={fsOpen} onClose={() => setFsOpen(false)} {...samePlaybackProps} />
```

It accepts the same props plus `open` and `onClose`, creates its own controller (LRCLIB cache makes a second lookup free) and dispatches `lumen:lyrics-close` when it closes.

### Other exports

`useLyricsController(args)` (the state hook behind both components), `fetchLyrics`, `clearLyricsCache`, `parseLrc`, `parsePlain`, `buildLyricDoc`, `activeLineIndex`, `selectBestCandidate`, `translateLines`, `TARGET_LANGS`, `lyricsT`, `LYRICS_EVENTS`, `requestFullscreenLyrics`, types in `types.ts`. See `src/features/lyrics/index.ts`.

### Shell changes needed

- Wire the props above where the shell shows lyrics (for example inside the Now Playing screen or a lyrics sheet). No changes are needed inside the module.
- If the shell wants a lyrics button in the player bar, call `requestFullscreenLyrics()` while a `<LyricsPanel>` is mounted on the page.
- `src/lib/i18n.ts` needs no new keys: the module carries its own English and German strings.
- Volume restore caveat: if the user moves the shell's own volume control while karaoke is on, turning karaoke off restores the volume saved at karaoke start. A shell that wants stricter behaviour can pass its own `onSetVolume` wrapper.

## Design and accessibility

- Phone first at 390 px: all nine screenshots are 390 × 844 (2× DPR); every check for `scrollWidth <= innerWidth` passed. No sideways scroll.
- 44 px targets: icon buttons 44 px, chips/selects/retry/back button ≥ 44 px, each lyric line ≥ 44 px (56 px and larger in fullscreen), checkbox row 44 px, slider 44 px. The browser script verified every visible fullscreen control is ≥ 44 px tall.
- Contrast (computed from the tokens, not measured with a colour tool): `--ink #f6faff` on the glass over a bright blue and a pink light = 15.7:1 and 14.8:1; `--ink-2 #d5e1f6` = 12.5:1 and 11.7:1; `--accent-ink #041222` on `--accent-deep #b5ecff` = 14.7:1. All above 4.5:1.
- Keyboard: every control is a native `button`, `select`, `input` or link. Fullscreen traps Tab, closes on Escape and restores focus. Line buttons have labels like "Jump to 1:04: Make way for sweet May flowers" (EN) / "Zu 1:04 springen: …" (DE).
- Reduced motion: `prefers-reduced-motion` (or the `reducedMotion` prop) turns off the mask pulse, count-in pop and sheet animations and switches auto-scroll to instant.
- Icons are drawn SVG paths (`Glyphs.tsx`). No emoji, no icon font, no external image.
- The module loads no fonts and no images; glass comes from the shared `.glass` classes.

## Screenshots (390 px)

| File | State |
|---|---|
| `01-synced-panel-390.png` | Synced lyrics in the panel, active line highlighted, at 1:05 of April Showers |
| `02-fullscreen-390.png` | Fullscreen lyrics over the live background |
| `03-karaoke-panel-390.png` | Karaoke on, backing 35 %, next line hidden with bars |
| `04-karaoke-countin-390.png` | Count-in overlay (beat 2 of 4) |
| `05-fullscreen-karaoke-390.png` | Fullscreen + karaoke, next line hidden |
| `06-fullscreen-karaoke-translated-390.png` | Fullscreen + karaoke + German translation under each line |
| `07-no-lyrics-390.png` | Kai Engel — Waking Stars: "No lyrics for this track" |
| `08-instrumental-de-390.png` | Boogie Belgique — Black Train, German UI: instrumental message |
| `09-synced-panel-de-translated-390.png` | German UI, French second language in the panel |

## Checks and how to run them

```bash
npx tsc -p src/features/lyrics/tsconfig.json                           # typecheck of the lyrics folder (passes, exit 0)
node --import ./tests/lyrics/register.mjs --test tests/lyrics/*.test.ts # unit tests (33 pass)
node tests/lyrics/live-probe.mjs                                        # real LRCLIB + MyMemory requests → tests/lyrics/live-report.json
npx vite --config src/features/lyrics/demo/vite.config.ts               # demo on http://localhost:3001
node tests/lyrics/screenshots.mjs                                       # real browser run (needs the demo running)
```

The root `npx tsc --noEmit` on main fails with TS5097 in `src/features/design`, `src/features/discover`, `src/features/library` and `src/features/player`, because those folders use `.ts` import suffixes and the root tsconfig has `allowImportingTsExtensions` off. None of those errors point at `src/features/lyrics` (this area keeps extensionless imports as the shell does), so use the folder tsconfig above.

If Chromium cannot start on a bare container: `npx playwright install chromium && node scripts/setup-browser-libs.mjs`, then `. ~/.local/pwlibs/env.sh` before running the screenshot script. `tests/lyrics/register.mjs` is a small Node resolve hook so `node --test` can follow the project's extensionless TypeScript imports (`allowImportingTsExtensions` is off in the tsconfig, so `.ts` import suffixes fail `tsc`).

Last run (24 Dec 2026): typecheck exit 0; unit tests 33/33; browser script 33/33 checks passed, 9 screenshots, 9 live requests logged (8 × 200, 1 × 404 for Waking Stars).

## What is proven and what is not

Proven:
- LRCLIB and MyMemory answers for the tracks above (status codes and payloads in `tests/lyrics/live-report.json`), including synced, plain, instrumental and missing cases, and the duration gate that blocks a wrong-length match.
- Parser, matcher, sync, count-in, dedupe and translation logic under `node --test` with stubbed fetches, including 404 fallbacks, malformed batches, quota and the 80-line cap.
- Real Chromium at 390 × 844 on the demo page: highlight follows the demo clock, tap-to-seek moves the clock, fullscreen opens and closes by drag and Escape, karaoke lowers the volume to 35 %, hides exactly one line, count-in runs and playback starts after it, translation appears under lines, empty/instrumental states render, no sideways scroll, 44 px targets in fullscreen.

Not proven:
- Real audio playback. The demo uses a simulated clock; the module was never attached to a real `HTMLAudioElement` (the shell's player was not in this worktree), so sync accuracy against real decoding, seeking latency and iOS Safari audio behaviour are untested.
- iPhone / mobile Safari. Chromium emulation at 390 px only. Backdrop blur performance on an iPhone is untested.
- Screen-reader output (VoiceOver/TalkBack) was not tested; it was only checked in the DOM (roles, labels, focus trap).
- Contrast was computed from the CSS tokens, not measured with a contrast checker on the rendered pixels.
- MyMemory's daily quota-exceeded response was only tested with a stubbed reply, not with the real quota exhausted. Real translation quality was not reviewed.
- The module was not compiled inside the newer shell that has `src/features/`; see the note below.

## Note about the repository state

This chat's worktree arrived empty. The only Lumen copy available was the shell snapshot in a sibling worktree (`src/` React app, `src/lib/player.ts`, `src/lib/i18n.ts`, `src/styles/app.css`, catalog of 130 tracks; no `src/features/`). That snapshot was copied into this worktree and the module was built against it. The module does not import anything from `src/lib/`, so it does not depend on that shell. If the newer shell changed `player.ts`, only the shell's wiring code is affected.
