# Lumen: Search and discovery

This feature is the "search and discovery" area of Lumen. It finds free music on the
Internet Archive with a Creative Commons or public-domain licence. It uses no API keys,
no paid catalog, no scraping and no AI. It is built as a standalone module with zero
runtime dependencies, so the core shell can mount it or call the service directly.

Location: `src/features/discover/`, tests in `tests/discover/`.

## What it does

| Area | Behaviour |
| --- | --- |
| Search | Local index first, with 300 ms debounce. Songs (release and track titles), artists, albums and lyric lines in metadata. "Search the full archive" asks archive.org directly. A local miss falls back to the archive automatically. |
| Lyrics | Searches notes/description text only. The UI says clearly that most items have no lyrics in their metadata. |
| Voice search | Web Speech API only when the browser has it (`SpeechRecognition` / `webkitSpeechRecognition`). Typing always works. The UI says that the browser may send audio to its speech service. |
| Genre and mood pages | 16 genres, 8 moods. Mood pages are rule-based tag lists; the UI says "Rule-based. No AI is used." |
| Charts | 3 collections (netlabels, audio_music, opensource_audio) and 28 country charts, ranked by all-time downloads. |
| Home | Trending this week (`week desc`), new releases (last 365 days, `date desc`), recently added (`publicdate desc`). |
| Mixes | Workout, study and sleep mixes from fixed include/exclude tag rules. The rules are shown on the page. |
| Radio | Pick a seed track (trending list or "Radio" on any card). The queue starts with the seed, then same artist, shared tags, same genre. Each entry shows its reason. |
| Swipe previews | Up to 12 similar items. Cards play a 30-second preview of the full free track. Swipe left = skip, right = keep; buttons and arrow keys work too; undo is available. Kept songs stay on the page. |
| Prompt playlist | A keyword rule engine (English and German words) for genres, moods, activities, countries, decades, tags, "not / ohne / without" exclusions and a song count. The page says "Keyword rules, not AI" and shows the matched rules and ignored words. |
| Player | One persistent bottom player. "Play" plays the full track and queues the MP3s of an item (Next works); swipe previews stop at 30 seconds and are labelled "30-second preview". |

### Licence rule

Every item must have a licence URL on `creativecommons.org` that passes the allow-list
(CC BY, BY-SA, BY-ND, BY-NC, BY-NC-SA, BY-NC-ND, ports, legacy `by-nd-nc`, CC0, Public
Domain Mark, Public Domain Dedication, other CC tools such as `sampling+`). Missing,
non-CC and look-alike hosts are rejected. Every card, lyric hit, player entry and queue
entry shows artist, licence name and a link to the licence deed.

Licence metadata is checked again before playback: `/metadata/<id>` must still contain an
allowed licence, otherwise the track is rejected with reason `license` and the player
shows an honest message. Only `.mp3` files are played. Low-bitrate duplicates are dropped
by base name; the highest-bitrate copy wins.

### Honest states

- Live counts are archive `numFound` values: "Showing 12 of 48,249 matching items in the
  free catalog." or "All 3 matching items ... are shown."
- Without a live count (local fallback) the UI says the archive total is not known.
- Empty feed: "No items in the free catalog match this filter right now. The archive count is 0."
- All returned docs filtered out (bad licence): "The archive returned N items, but none had
  an allowed CC or public-domain licence."
- Error with no cache: error state with a "Try again" button.
- Error with cached data: cached items with `source: 'cache', stale: true` and the note
  "The Internet Archive did not answer. Showing saved results from <time>."
- Mix or prompt when the archive is down: local index only, marked `localFallback: true`
  with the note "Built from the local index only. The archive total is not known."
- Index bar: "Local index: 531 of 732,747 free-catalog items indexed." It is built from
  the first pages of selected feeds; it is not the whole catalog, and the UI never says so.
- No emoji and no icon glyphs. Every control has a text label and an accessible name in
  English and German (all UI strings live in `i18n.ts`; tests check key parity and
  placeholders).

## Files

| File | Role |
| --- | --- |
| `types.ts` | Shared data types. |
| `text.ts` | Folding, tokens, durations, counts, snippets, `mapLimit`, `debounce`. |
| `license.ts` | Licence URL parser and allow-list. |
| `archive.ts` | `ArchiveClient` (search + metadata, timeout, retries), URL builders, `CATALOG_BASE_QUERY`. |
| `catalog.ts` | Doc → `CatalogItem`, MP3 extraction, bounded `CatalogIndex`, storage adapters. |
| `rules.ts` | Fixed lists: genres, moods, mixes, collections, countries; local matchers. |
| `discovery.ts` | Archive queries per page type; local rule fallbacks. |
| `search.ts` | Local search, archive text/lyrics query builders, `createVoiceSearch`. |
| `similar.ts` | Similarity scoring, radio queue builder, genre labels. |
| `swipe.ts` | Swipe deck reducer (pure). |
| `prompt.ts` | Prompt parser, query builder, local matcher. |
| `service.ts` | `DiscoverService`: feeds, caches, index seeding, search, mixes, radio, prompt, tracks. |
| `i18n.ts` | English and German strings. |
| `styles.ts` | Scoped CSS (`DISCOVER_STYLES`, `ensureDiscoverStyles`). |
| `ui.ts` | `mountDiscover(root, options)` DOM UI. |
| `index.ts` | Public exports. |
| `demo/`, `demo-dist/` | Standalone demo page for local review (not needed by the shell). |
| `tsconfig.json` | Typecheck config for this folder only. |

The base query is
`mediatype:audio AND licenseurl:(*creativecommons.org*) AND collection:(netlabels OR audio_music OR opensource_audio)`.
All feeds add this filter, so an empty archive answer really means zero free-catalog items.

## Integration points for the core shell

### Option A: mount the ready-made UI

```ts
import { mountDiscover } from './features/discover/index.ts';

const handle = mountDiscover(document.getElementById('discover')!, {
  lang: 'en',            // 'en' | 'de'; the UI has its own switch in the header
  // storage: ...,       // optional IndexStorage; default = localStorage + memory fallback
  // service: ...,       // optional pre-built DiscoverService (uses serviceOptions if omitted)
  // serviceOptions: { maxIndexItems: 1200, rows: 24, timeoutMs: 12000, ... },
  // fetch: customFetch, // optional fetch implementation
  // voice: customVoice, // optional VoiceSearchAdapter (tests or native bridge)
  // initialView: 'home' | 'search' | 'browse' | 'mixes' | 'radio' | 'prompt',
});

handle.setLanguage('de');
handle.setView('search');
handle.element;  // root DOM node
handle.service;  // DiscoverService instance
handle.destroy(); // removes listeners, aborts voice, stops audio, removes the root
```

- Styles: `mountDiscover` calls `ensureDiscoverStyles()` once and injects
  `<style data-lumen-discover>` into `document.head`. All selectors are scoped under
  `.ld-root`, so shell styles are not touched.
- Theming: override the CSS variables on `.ld-root` (or a parent): `--ld-bg`, `--ld-surface`,
  `--ld-surface-2`, `--ld-text`, `--ld-muted`, `--ld-accent`, `--ld-accent-ink`,
  `--ld-border`, `--ld-danger`, `--ld-radius`. A light palette is used automatically with
  `prefers-color-scheme: light`.
- The root fills the container width (max content width 1040 px, 390 px first, touch
  targets at least 44 px). The player bar is `position: fixed` at the bottom; the main
  area reserves 210 px bottom padding.
- The UI keeps its own view state. If the shell has routing, call `handle.setView(...)`
  when the route changes, or render only the mounted area you need.

### Option B: call the service directly

```ts
import { DiscoverService } from './features/discover/index.ts';

const service = new DiscoverService({ rows: 24 });
await service.ensureIndex({ onProgress: ({ done, total }) => { /* progress */ } });
const trending = await service.getTrending({ limit: 12 });
const outcome = await service.search('jazz piano', { live: 'fallback' });
const track = await service.resolveTracks(outcome.local.songs[0].item);
```

`DiscoverService` methods (all return plain data, never throw for archive failures except
`resolveTracks` which returns `status: 'error'`):

| Method | Returns |
| --- | --- |
| `ensureIndex({ force?, onProgress?, rows? })` | Seeds total count, trending, new releases, recently added, 3 collections and 16 genres into the local index and persists it. |
| `getTotal(force?)` | Archive catalog size (`numFound`) or `null`. |
| `getTrending(q?)`, `getNewReleases(q?)`, `getRecentlyAdded(q?)` | `FeedResult<CatalogItem>` (`limit`, `page`). |
| `getGenrePage(id, q?)`, `getMoodPage(id, q?)`, `getCollectionChart(id, q?)`, `getCountryChart(id, q?)` | `FeedResult<CatalogItem>`. |
| `search(query, { limit?, live?: boolean \| 'fallback' })` | `SearchOutcome`: `local` (`SearchResult`: songs, artists, albums, lyrics, counts), `archive` (`FeedResult \| null`), `archiveTried`, `indexed`, `indexTotal`. |
| `searchLyrics(query, opts?)` | `LyricsOutcome`: `local`, `archiveHits`, `archive`, `archiveTried`, ... |
| `getSimilar(seed, { limit?, rows? })` | `SimilarResult`: `matches` (`item`, `score`, `reasons`, `sharedTags`, `sharedGenres`), `feed`, `totalInArchive`, `source`, `error?`, `messageKey?`. |
| `buildArtistRadio(seed, { size?, similar? })` | `RadioResult`: `entries` (`item`, `reason`, `sharedTags`, `sharedGenres`), `insufficient`, `similar`. |
| `getMix(mixId, { limit? })` | `MixResult`: `feed`, `localFallback`, `definition` (`include`, `exclude`, labels). |
| `playlistFromPrompt(text, { limit? })` | `PromptPlaylistResult`: `parsed` (`includes`, `excludes`, `limit`, `ignoredWords`), `status` (`ok \| empty \| no-rules \| error`), `items`, `total`, `totalKnown`, `localFallback`, `error?`. |
| `resolveTracks(item \| identifier, { force? })` | `TrackResolution`: `status` (`ok \| empty \| error`), `tracks` (`Track`: `id`, `identifier`, `fileName`, `title`, `artist`, `album`, `license`, `url`, `durationSec`, ...), `reason?` (`not-found \| license \| no-mp3 \| invalid \| network \| http \| parse \| aborted \| unknown`). |
| `stats()`, `clearCaches()`, `clearAll()` | Index/cache helpers. |

Other exports the shell may use: `createVoiceSearch(env?)`, `createWebStorageAdapter`,
`createMemoryStorage`, `CatalogIndex`, `searchItems`, `parsePrompt`, rules lists
(`GENRES`, `MOODS`, `MIXES`, `COLLECTIONS`, `COUNTRIES`), `STRINGS` / `t`, `DISCOVER_STYLES`.

### Persistence and TypeScript

- Index storage key: `lumen.discover.index.v2` (`INDEX_VERSION = 2`). Default storage is
  `localStorage` when present, with memory fallback; quota errors trim the index and retry
  once; if storage still fails the service continues in memory. Pass `storage` to use
  another namespace, `storage: null` to disable persistence.
- Feed cache TTL 6 h, index stale after 12 h (rebuilt by `ensureIndex`), total count TTL
  24 h. In-flight requests are de-duplicated. A stale cache entry is shown with
  `source: 'cache', stale: true, error`.
- Import paths use `.ts` extensions (`import { t } from './i18n.ts'`). The shell's TypeScript
  config needs `allowImportingTsExtensions: true` (with `noEmit` or `rewriteRelativeImportExtensions`)
  and `moduleResolution: "bundler"` (or NodeNext with `rewriteRelativeImportExtensions`).
  The code is erasable TypeScript only (no enums, namespaces or parameter properties), so
  Node 24 runs it directly and any bundler can consume it. No DOM APIs are used outside
  `ui.ts`, `styles.ts`, `search.ts` (voice only) and `catalog.ts` (optional `localStorage`).

## Commands

```bash
# unit tests (Node 24 built-in runner, no install needed)
node --test tests/discover/*.test.ts

# opt-in live tests against archive.org
LIVE=1 node --test tests/discover/live.test.ts

# typecheck (TypeScript 5.8+ for erasableSyntaxOnly)
tsc -p src/features/discover/tsconfig.json

# rebuild the standalone demo bundle
esbuild src/features/discover/demo/main.ts --bundle --format=esm --target=es2022 \
  --outfile=src/features/discover/demo-dist/app.js
cp src/features/discover/demo/index.html src/features/discover/demo-dist/index.html

# serve the demo
python3 -m http.server 3000 --bind 0.0.0.0 -d src/features/discover/demo-dist
```

## Test status (2026-12-24)

- Unit tests: 148 total, 140 pass, 0 fail, 8 skipped (the live tests are skipped unless `LIVE=1`).
- Live tests: 8 of 8 pass (`LIVE=1`), about 11 s.
- Typecheck: `tsc -p src/features/discover/tsconfig.json` passes with `strict`,
  `noUnusedLocals`, `noUnusedParameters`, `erasableSyntaxOnly`.
- Demo bundle builds with esbuild.

Live values measured on 2026-12-24 (all change over time; shown as evidence of real data):
free catalog `numFound` 732,743–732,747; trending first items `as-2-39-ia` (63,498 downloads
this week), `rall_hrp` (41,596), `dmitriy-samoylenko-elements-knowledge` (39,308); new
releases include items dated 2026-12-24; recently added includes items with `publicdate`
2026-12-24T10:02:09Z; jazz 48,249 | calm 8,549 | netlabels 61,665 | germany 1,044 | study
mix 105,040 | prompt "calm jazz for study" 428 | "jazz 5 lieder" 48,249 | German prompt
with exclusions 428; local search "Macroform" → 1 song, 1 artist, 1 album, 1 lyric;
lyrics "heartbreak" → local hit plus 24 archive hits with snippets; archive search
"Macroform" → 24 items; radio from `dmitriy-samoylenko-elements-knowledge` → queue with
seed, shared tag, same artist reasons; MP3 stream answers 206 `audio/mpeg` with CORS `*`.

Browser checks (headless Chromium through the preview, 390 px viewport): home with live
feeds; debounced search keeps focus and does not re-render the form; archive search;
empty live search ("zzzqqqjjj" → 0 items, honest message); lyrics mode; language switch
English/German keeps query and results; browse genre/mood/collection/country pages; mix
build; prompt examples and German prompt; radio seed → queue → swipe deck; preview
playback (audio actually played, 0:02/0:30), pause/resume, skip/keep/undo, 30-second
stop on seek to the end, replay after finish; "Play radio" resolved 10 queue items and
played full tracks; Next and Stop; voice button in a browser without microphone access
showed the honest "microphone is blocked" message and typing still worked.

## What is not proven

- Real voice recognition with a working microphone (headless Chromium blocked the
  microphone; only the error path and the "typing always works" fallback were seen).
- Touch swipe gestures on a real touch device. Pointer-event dragging and keyboard arrows
  are implemented; the browser check used the Skip/Keep buttons and ArrowLeft only.
- Playback in Firefox and Safari (only Chromium was tested; archive.org sends CORS `*`
  and supports range requests).
- The feature inside the Lumen shell itself. The shell did not exist in this workspace,
  so the UI was mounted on a blank page with the demo entry only.
- Index freshness: the persisted index is rebuilt when the archive answers and the index
  is older than 12 h. If all index requests fail, the last saved index stays and the
  partial-failure note is shown.
- `week` and country charts depend on archive figures and tags. Top downloads can include
  non-music audio (for example talk shows in `opensource_audio`), and country charts only
  match items whose tags name the country; the UI states the country limitation.
