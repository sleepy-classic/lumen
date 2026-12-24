# Lumen library and playlists

Area module for the Lumen music app: playlists, liked songs, folders, covers, smart playlists, local audio, import and export, the 30-day bin, duplicate detection, play history insights (recently played, recently added, pinned playlists, listening time, top artist, song of the day, daily mixes, badges, streaks), the private session switch and the explicit content filter.

The core "Lumen music app" shell did not exist in this worktree when this module was built (the repository had no files). The module is therefore standalone and headless: plain TypeScript, no UI framework, no runtime dependencies, no network calls, no external services. It stores everything locally in IndexedDB through a small wrapper (`idb.ts`).

Owned paths (nothing outside them was changed):

- `src/features/library/`
- `tests/library/`
- `docs/library.md`

## Run the checks

```bash
# Node tests (zero dependencies; node:test + built-in TypeScript type stripping)
node --test tests/library/*.test.ts

# Strict type check of the module (no tsconfig needed)
npx -y -p typescript@5.9.2 tsc --noEmit --strict --noUncheckedIndexedAccess \
  --noUnusedLocals --noUnusedParameters --target es2022 --module esnext \
  --moduleResolution bundler --allowImportingTsExtensions --lib es2022,dom,dom.iterable \
  src/features/library/*.ts
```

Tested with Node v24.22.1. Node 23.6+ (or 22.18+) is needed for `.ts` files without flags. Imports use explicit `.ts` extensions, so the shell `tsconfig.json` needs `"allowImportingTsExtensions": true` (Vite templates with `"noEmit": true` and `"moduleResolution": "bundler"` accept it) or the shell can use any bundler (Vite, esbuild, Bun), which resolves them without extra flags. The code uses erasable TypeScript syntax only.

Suggested shell scripts: `"test:library": "node --test tests/library/*.test.ts"`.

The browser check (IndexedDB adapter, real `File` import, blob URLs, reopen) is manual and needs a bundler and a browser:

```bash
bun build tests/library/browser/harness.ts --outfile tests/library/browser/smoke.js --target browser --format esm
python3 -m http.server 3000 --bind 0.0.0.0 --directory tests/library/browser
# open http://localhost:3000/index.html; the page shows the JSON result
```

## File map

| File | Contents |
| --- | --- |
| `types.ts` | All data types: `Track`, `Playlist`, `PlaylistFolder`, `PlayEvent`, `SmartRules`, `TrackQuery`, views, import/export and insight types. |
| `errors.ts` | `LibraryError` with `code` (see error codes below) and optional `details`. |
| `i18n.ts` | English and German strings, `t(locale, key, params)`, `plural(locale, base, count)`, `getStrings`, `isLocale`. |
| `normalize.ts` | Accent/case folding for search, duplicate keys, file name helpers, `hashString`. |
| `dates.ts` | Local-time day helpers (`startOfLocalDay`, `localDayKey`, `localDayRange`, `addLocalDays`, `addLocalDayStart`). |
| `idb.ts` | IndexedDB wrapper: `openLibraryDatabase`, `deleteLibraryDatabase`, `IndexedDbBackend`, store names. |
| `backend.ts` | `LibraryBackend` interface, `MemoryBackend`, `createIndexedDbBackend`. |
| `covers.ts` | Generated cover SVG (`generatedCoverSvg`), palettes, monogram, upload checks (`validateCoverImage`). |
| `sortFilter.ts` | Shared filter/sort for tracks, playlists and folders (`filterTracks`, `sortTracks`, `selectTracks`, `filterPlaylists`, `sortPlaylists`, `sortFolders`, `resolveExplicitMode`). |
| `smart.ts` | Smart rule validation (`validateSmartRules`), matching (`evaluateSmartRules`), full resolution (`resolveSmartTracks`). |
| `duplicates.ts` | Duplicate groups and keep-candidate ordering. |
| `insights.ts` | Play stats, listening time, top artist, streaks, song of the day, daily mixes, badges. |
| `playlistFiles.ts` | M3U parser and JSON playlist parser, format detection. |
| `library.ts` | `Library` facade and `openLibrary()`; pure helpers `parseAudioFileName`, `normalizeSmartRules`. |
| `browser.ts` | Browser-only helpers: `pickFiles`, `downloadTextFile`. |
| `index.ts` | Public exports for everything above. |

## Storage layout (IndexedDB)

- Database name: `lumen-library`, version `1`. Override with `createIndexedDbBackend({ name, version, factory })`.
- Stores:
  - `tracks` (keyPath `id`): `Track` records. Audio bytes are **not** stored here.
  - `playlists` (keyPath `id`): `Playlist` records, including smart playlists and playlists in the bin (`deletedAt`).
  - `folders` (keyPath `id`): `PlaylistFolder` records.
  - `playEvents` (keyPath `id`): `PlayEvent` records (device play history).
  - `meta` (keyPath `key`): one record `{ key: 'settings', value: LibrarySettings }`.
  - `blobs` (keyPath `key`): binary data. Audio keys are `audio:<trackId>`; uploaded cover keys are `cover:<playlistId>:<nonce>`.
- `Library` keeps an in-memory view, loads everything in `openLibrary()`, and writes every change through to the backend before it updates the view. Returned objects are copies; mutating them does not change stored data.
- The wrapper opens the database lazily, waits for transaction `complete` on writes, and closes on `versionchange`.
- `autoPurgeBin` (default `true`) removes bin entries older than 30 days at open time.
- No cross-tab synchronization: a second tab does not see changes made by the first tab until it is reopened.

## Start the module

```ts
import { openLibrary, MemoryBackend, LibraryError, t, plural } from './features/library/index.ts';

// Browser: default IndexedDB backend, database "lumen-library".
const library = await openLibrary();

// Tests or other non-browser hosts:
const lib = await openLibrary({ backend: new MemoryBackend(), now: () => Date.now() });
```

`openLibrary(options?)` options:

| Option | Default | Use |
| --- | --- | --- |
| `backend` | `createIndexedDbBackend()` | Pass `MemoryBackend` or a custom backend. |
| `now` | `Date.now` | Clock injection. |
| `newId` | `crypto.randomUUID` based | Id factory `(prefix) => string`; prefixes `trk`, `pl`, `fd`, `ev`, `c`. |
| `locale` | `'en'` | Initial locale when no settings are stored yet. Stored settings win. |
| `maxAudioFileBytes` | `MAX_AUDIO_FILE_BYTES` (150 MiB) | Per-file size guard. |
| `maxLibraryAudioBytes` | `MAX_LIBRARY_AUDIO_BYTES` (2 GiB) | Total audio size guard. |
| `getStorageEstimate` | none | Optional `() => Promise<{ usage?, quota? }>`. A file that would not fit in `quota - usage` is rejected. |
| `autoPurgeBin` | `true` | Remove bin entries older than 30 days on open. |
| `url` | `URL.createObjectURL/revokeObjectURL` | Object URL injection. |

Call `await library.close()` on teardown.

## API (`Library`)

All methods that change data are `async` and must be awaited. List and insight methods are synchronous. Sizes: `DAY_MS`, `BIN_RETENTION_DAYS` (30), `BIN_RETENTION_MS`, `COVER_MAX_BYTES` (4 MiB).

### Settings, language, accessible labels

| Method | Result |
| --- | --- |
| `getSettings()` | Copy of `{ privateSession, explicitFilter, locale }`. Persisted in `meta`. |
| `setPrivateSession(enabled)` | Saves the switch. When `true`, `recordPlay()` writes nothing. Existing history stays readable. |
| `setExplicitFilter(enabled)` | Saves the flag. When `true`, list views hide explicit tracks unless the query sets `explicit`. |
| `setLocale('en' \| 'de')` | Saves the locale (other values throw `INVALID_FILE`). |
| `getLocale()`, `isPrivateSession()`, `isExplicitFilterOn()` | Current values. |
| `t(key, params?)` | Translates in the current locale. Falls back to English, then to the key. |
| `plural(base, count, params?)` | Picks `<base>.one` for 1 and `<base>.other` otherwise, adds `{ count }`. |

### Tracks and likes

| Method | Notes |
| --- | --- |
| `getTrack(id)` | Copy of the `Track` or `undefined`. |
| `listTracks({ query?, sort? })` | Filtered and sorted views (`TrackWithStats` = track + `stats`). No `sort` keeps library order (by `addedAt`). |
| `listLiked({ query?, sort? })` | Tracks with `likedAt !== null`. Default sort: `likedAt` desc. |
| `updateTrack(id, patch)` | Patch of `title`, `artist`, `album`, `genre`, `year` (1000-9999 or `null`), `durationSec` (>= 0 or `null`), `explicit`. Throws `INVALID_NAME` / `INVALID_TRACK`. |
| `setExplicit(id, bool)` | Shortcut for `updateTrack`. |
| `toggleLike(id)` / `setLiked(id, bool)` / `isLiked(id)` | Likes store a timestamp in `track.likedAt`. Liking again keeps the first time. |
| `getTrackStats(id)` | `{ playedCount, lastPlayedAt, totalMsPlayed }`. |
| `hasAudio(id)`, `getAudioUsage()` | `{ count, totalBytes }` of stored audio files. |
| `importAudioFiles(files, defaults?)` | See below. Returns `{ imported, rejected }`. |
| `getAudioBlob(id)` | `StoredBlob \| null` (`data` is the stored `ArrayBuffer` in browsers). |
| `createPlaybackUrl(id)` | Object URL for `<audio src>` from stored bytes; `null` when the track has no audio. |
| `releasePlaybackUrl(url)` | Revokes the object URL. |

`importAudioFiles(files: AudioFileInput[], defaults?: { artist?, album?, genre?, year?, explicit? })`:

- `AudioFileInput` matches browser `File` (`name`, `type`, `size`, `arrayBuffer()`), so `importAudioFiles(Array.from(input.files))` or `importAudioFiles(await pickFiles({ accept: 'audio/*', multiple: true }))` works.
- File name parsing: `"Artist - Title.ext"` gives artist and title; otherwise the title is the file stem and the artist is empty. `defaults.artist` overrides the parsed artist; other defaults fill empty fields. `addedAt` is the import time; `likedAt` is `null`; `source` is `'local'`.
- Accepted by file extension (`AUDIO_EXTENSIONS`: mp3, m4a, mp4, aac, ogg, oga, opus, wav, flac, webm, weba, aif, aiff) or by `audio/*` MIME type. MIME type is guessed from the extension when the browser gives none.
- Guard order and rejection reasons: `unsupported-type`, `empty-file` (`size <= 0` or empty buffer), `too-large` (over `maxAudioFileBytes`, includes `limitBytes`), `library-limit` (total limit, storage estimate or `QuotaExceededError`, includes `limitBytes`), `read-failed` (`arrayBuffer()` threw). Rejected files do not stop the other files. When a guard rejects a file with `too-large`, `empty-file` or `library-limit`, the file is not read.
- A track is added only after its blob and record were stored. On failure the blob is removed.
- Duration is not decoded; `durationSec` is `null` until `updateTrack` sets it. Embedded tags are not read.
- Playback is offline: bytes come from IndexedDB into a `Blob` object URL. No network request is made.

### Playlists

| Method | Notes |
| --- | --- |
| `createPlaylist({ name, description?, folderId?, trackIds?, cover? })` | Manual playlist. Names are trimmed and must not be empty (`INVALID_NAME`). `folderId` must exist. `trackIds` must exist and have no duplicates (`TRACK_NOT_FOUND`, `INVALID_TRACK_LIST`). `cover`: `{ kind: 'none' }` or `{ kind: 'generated', palette?, seed? }` (defaults: palette from the name, seed = name). `order` = highest existing `order` + 1. |
| `createSmartPlaylist({ name, description?, folderId?, rules, cover? })` | Smart playlist (`kind: 'smart'`, `trackIds: []`). Rules are validated (`INVALID_RULES` with `details.errors`). |
| `getPlaylist(id)` | Raw copy (also for playlists in the bin) or `undefined`. |
| `updatePlaylist(id, patch)` | `name?`, `description?`, `folderId?` (id or `null`), `smartRules?` (smart playlists only, else `NOT_SMART_PLAYLIST`). Renaming a playlist whose generated cover seed equals the old name updates the seed. Does not work on bin entries (`PLAYLIST_DELETED`). |
| `setPlaylistTracks(id, trackIds)` | Replaces the list (manual only; duplicates rejected). |
| `addTracksToPlaylist(id, trackIds, position?)` | Appends by default. Existing ids are skipped (idempotent). `position` is clamped to the list length; non-integers throw `INVALID_INDEX`. |
| `removeTrackFromPlaylist(id, trackId)` | No-op when the track is not in the list. |
| `movePlaylistTrack(id, fromIndex, toIndex)` | Moves one track inside a manual playlist. Out-of-range or non-integer indexes throw `INVALID_INDEX`. |
| `reorderPlaylists(orderedIds)` | Listed active playlists come first in that order; the rest follow in their current order. New `order` = 0..n-1. Duplicates throw `INVALID_PLAYLIST_ORDER`; bin entries throw `PLAYLIST_DELETED`. |
| `listPlaylists({ query?, sort?, includeDeleted? })` | Returns `PlaylistView[]` (`trackCount` counts the tracks that the current explicit filter shows; for smart playlists that is the resolved count with limit). |
| `listPinnedPlaylists()` | Active pinned playlists, newest pin first. |
| `getPlaylistTracks(id, { query?, sort? })` | Track views in playlist order (manual) or resolved order (smart). Throws `PLAYLIST_NOT_FOUND` / `PLAYLIST_DELETED`. |
| `setPinned(id, bool)` / `togglePinned(id)` | `pinnedAt` timestamp or `null`. Pinning again keeps the first time. |

`PlaylistQuery`: `{ text?, folderId?: 'all' | null | string, pinned?: boolean | null, kind?: 'all' | 'manual' | 'smart' }`.

`PlaylistSortKey`: `manual` (default: pinned first, then `order` asc), `name`, `createdAt`, `updatedAt`, `trackCount`, `pinnedAt`, `deletedAt`. Only `manual` puts pinned playlists first.

### Covers

| Method | Notes |
| --- | --- |
| `setGeneratedCover(id, { palette?, seed? })` | Stores `{ kind: 'generated', palette, seed }`. Default palette comes from the playlist name. Unknown palette throws `INVALID_COVER`. |
| `getPlaylistCoverSvg(id)` | SVG markup string for generated covers, else `null`. |
| `uploadPlaylistCover(id, file)` | `ImageFileInput` matches `File`. Types: JPEG, PNG, WebP, GIF, AVIF (`COVER_MIME_TYPES`); max `COVER_MAX_BYTES` (4 MiB). Errors: `COVER_UNSUPPORTED_TYPE`, `COVER_TOO_LARGE`, `INVALID_COVER` (read failure). The image is stored in the `blobs` store on this device. |
| `setPlaylistCoverNone(id)` | Removes the cover (and deletes an uploaded blob). |
| `createPlaylistCoverUrl(id)` | Object URL for an uploaded cover, else `null`. Revoke with `releaseCoverUrl(url)`. |

Replacing or removing an uploaded cover deletes the old blob. Permanent playlist deletion and bin purge delete the uploaded blob too. Generated covers are deterministic SVG text from `covers.ts` (`generatedCoverSvg`, `generatedCoverDataUrl`): 300x300, gradient, geometric shapes, up to two initials, escaped text, no scripts, no links, no external fonts. Palettes: `amber`, `moss`, `tide`, `dusk`, `clay`, `slate` (`COVER_PALETTES`).

### Folders

`createFolder(name)`, `renameFolder(id, name)`, `deleteFolder(id)` (playlists inside, including ones in the bin, move to the top level with `folderId: null`), `listFolders({ query?: { text? }, sort? })` (returns `playlistCount` of active playlists; default sort name asc), `movePlaylistToFolder(playlistId, folderId | null)`.

### Bin (soft delete, 30 days)

| Method | Notes |
| --- | --- |
| `deletePlaylist(id)` | Sets `deletedAt = now`. The playlist disappears from active lists and cannot be edited or played (`PLAYLIST_DELETED`). |
| `listBin({ query?, sort? })` | Purges expired entries first. Returns `BinEntry[]` = playlist view + `expiresAt` + `daysLeft` (`ceil((expiresAt - now) / DAY_MS)`). Default sort: `deletedAt` desc. |
| `restorePlaylist(id)` | Clears `deletedAt` and returns the view. `PLAYLIST_NOT_FOUND`, `PLAYLIST_NOT_DELETED`, or `BIN_EXPIRED` when the 30 days are over (the record is removed in that case). |
| `purgeExpiredBin()` | Removes entries with `deletedAt + 30 days <= now`. Returns the count. Also runs at open (unless `autoPurgeBin: false`), in `listBin`, and when restoring or deleting. |
| `deletePlaylistPermanently(id)` | Hard delete, active or in bin. Removes the uploaded cover blob. |
| `emptyBin()` | Hard deletes all bin entries. Returns the count. |

### Smart playlists

`previewSmartRules(rules, { query?, sort? })` validates and resolves rules without saving. `createSmartPlaylist` / `updatePlaylist({ smartRules })` save them. A saved smart playlist is re-evaluated on every read.

```ts
type SmartRule =
  | { field: 'genre' | 'artist'; op: 'is' | 'contains' | 'notContains'; value: string }
  | { field: 'year'; op: 'eq' | 'gte' | 'lte' | 'between'; value: number; value2?: number }
  | { field: 'liked'; value: boolean }
  | { field: 'playedCount'; op: 'eq' | 'gte' | 'lte' | 'between'; value: number; value2?: number }
  | { field: 'addedDate'; op: 'inLastDays' | 'olderThanDays' | 'between'; value: number; value2?: number };

interface SmartRules { match: 'all' | 'any'; rules: SmartRule[]; limit?: number | null }
```

- Limits: 1 to 12 rules (`smart.error.emptyRules`, `smart.error.tooManyRules`), `limit` is a whole number >= 1 or `null` (`smart.error.limit`).
- Genre/artist text rules compare case-, accent- and punctuation-insensitively (`is` = exact, `contains`, `notContains`).
- `year`: whole numbers 1000-9999; `between` is inclusive. Tracks with `year: null` never match year rules.
- `liked`: uses `likedAt !== null`.
- `playedCount`: from `playEvents`; non-negative numbers; `between` inclusive.
- `addedDate`: `inLastDays` = `addedAt >= now - days * DAY_MS`; `olderThanDays` = `addedAt < now - days * DAY_MS`; `between` = absolute epoch milliseconds, inclusive. `now` is the library clock.
- `evaluateSmartRules()` (exported) returns `[]` for an empty or missing rule set. Validation rejects empty rule sets before saving.
- Resolution order in views and previews: rules -> explicit filter and `query` filter -> sort -> `limit`. Default sort is `title` asc. `getPlaylistTracks()` on a smart playlist uses the same path; with no `sort` it uses title asc, then applies the limit. `sort` applies before the limit.
- Validation errors from `normalizeSmartRules` are thrown as `LibraryError('INVALID_RULES')` with `details.errors: Array<{ ruleIndex: number | null, key: string }>`; `key` is an i18n key (`smart.error.*`).

### Duplicates

- `listDuplicates({ query? })`: filters tracks with `query` and the explicit filter, then groups by duplicate key:
  - Title key: lower case, accents removed, `ß` -> `ss`; bracketed parts like `(Remastered 2011)`, `[Live]` removed; `feat.`/`ft.`/`featuring` tails removed; punctuation removed. Falls back to the full title when nothing stays.
  - Artist key: lower case, accents removed; featured-artist tails removed; `&` -> `and`; leading `the` removed; punctuation removed.
  - Both parts must match. Only groups with two or more tracks are returned. Group title/artist come from the suggested keep copy.
- Keep order (`compareKeepCandidates`): has audio first, then larger audio file, then longer duration, then earlier `addedAt`, then id. `suggestedKeepId` is the first copy; `duplicateIds` are the others.
- Groups are sorted by copy count desc, then title asc.
- `removeDuplicate(duplicateTrackId, keepTrackId)`: both tracks must have the same duplicate key (`NOT_DUPLICATE`). Removes the duplicate from all manual playlists, deletes its audio blob and track record, keeps play history events. Returns `{ removedTrackId, keepTrackId, affectedPlaylistIds }`. Smart playlists update by themselves.

### Play history and insights

| Method | Notes |
| --- | --- |
| `recordPlay({ trackId, startedAt?, msPlayed, completed? })` | Returns `{ recorded: true, event }` or `{ recorded: false, reason: 'private-session' \| 'unknown-track' }`. In a private session nothing is written (checked first). Invalid `msPlayed` (< 0, not finite) or `startedAt` throws `INVALID_PLAY`. The shell decides what counts as a play (for example: on pause, app close or track end). |
| `listPlayEvents()` / `clearHistory()` | All events (local time order) / removes all events (`{ removed }`). |
| `getRecentlyPlayed({ limit?, query?, sort? })` | Distinct tracks with at least one event. Default sort `lastPlayedAt` desc, default limit 20. |
| `getRecentlyAdded({ limit?, query?, sort? })` | Default sort `addedAt` desc, default limit 20. |
| `getListeningTimeToday(now?)` | Sum of `msPlayed` for the local day `[local midnight, next local midnight)`. Returns `{ msPlayed, minutes, plays }`; `minutes = round(msPlayed / 60000)`. |
| `getTopArtistOfWeek(now?)` | Rolling window `(now - 7 days, now]`. Sums `msPlayed` per artist (case/accent-insensitive grouping, display name from the first seen track). Ranked by milliseconds, then plays, then artist name. Tracks without an artist, unknown tracks and events after `now` are ignored. Returns `{ artist, msPlayed, plays } \| null`. |
| `getListeningStreaks(now?)` | Local days with at least one event (`startedAt <= now`) form runs. `current` ends today or yesterday (a streak stays alive through yesterday), `longest` is the best run, `playedToday`, `lastPlayedDay` (`YYYY-MM-DD` or `null`). Two plays on one day count once. Private-session plays never count. |
| `getStreakInfo(now?)` | Same values as `getListeningStreaks`. |
| `getSongOfTheDay(now?)` | Deterministic per local date. Visible tracks = all tracks minus explicit ones when the explicit filter is on. Pool: (1) visible tracks with audio that are liked or were played until `now`; (2) else all visible tracks with audio; (3) else all visible tracks. The pick is the track with the highest FNV-1a hash of `"<YYYY-MM-DD>|<trackId>"`. Returns a track view or `null`. |
| `getDailyMixes(now?, { count?, limitPerMix? })` | See below. |
| `getBadges(now?)` | See below. Returns all 13 badges in a fixed order. |
| `getHomeSummary({ now?, recentLimit?, mixCount? })` | `{ now, recentlyPlayed, recentlyAdded, pinnedPlaylists, listeningToday, topArtistOfWeek, streaks, songOfTheDay, dailyMixes, badges }` using the given `now` for the insight parts (default 10, 3). |

**Daily mixes** (`count` clamped to 1..6, default 3; `limitPerMix` clamped to 1..100, default 20):

1. Affinity from events in `(now - 30 days, now]`: artists, genres and decades (`Math.floor(year / 10) * 10`) ranked by `msPlayed`, then plays, then name.
2. Rotation by local date: the top artist stays first, other artists rotate by hash of the day; genres and decades rotate by hash of the day.
3. Candidate order: top artist, top genre, liked songs, discovery (added in the last 30 days and `playedCount <= 0`), top decade, second artist, second genre, third artist, second decade, relaxed discovery (added in the last 365 days and `playedCount <= 1`), recent additions (last 90 days), wide recent additions (last 36500 days).
4. Candidates without matching tracks (after the explicit filter) are skipped. The relaxed discovery mix is skipped when the stricter discovery mix was chosen; the wide recent mix is skipped when the 90-day mix was chosen. The first `count` non-empty mixes are returned.
5. Each mix has `{ key, kind, titleKey, titleParams, rules, tracks }`. `rules` is a valid `SmartRules` with `limit`; tracks are title-sorted views. `titleKey` is one of `mix.artist.title` (`{artist}`), `mix.genre.title` (`{genre}`), `mix.liked.title`, `mix.discovery.title`, `mix.decade.title` (`{decade}`), `mix.recent.title`.
6. Empty library: `[]`.

**Badges** (`id`, target):

| id | Earned when | `earnedAt` |
| --- | --- | --- |
| `first-play` | 1 play event | time of that event |
| `ten-plays` | 10 events | time of the 10th event |
| `hundred-plays` | 100 events | time of the 100th event |
| `one-hour` | 3,600,000 ms listened | event that crossed the sum |
| `ten-hours` | 36,000,000 ms listened | event that crossed the sum |
| `five-artists` | 5 distinct artists played | event of the 5th new artist |
| `genre-explorer` | 5 distinct genres played | event of the 5th new genre |
| `librarian` | 10 tracks with stored audio | `addedAt` of the 10th such track |
| `curator` | 3 active playlists (not in bin) | `createdAt` of the 3rd playlist |
| `collector` | 25 liked tracks | `likedAt` of the 25th like |
| `streak-3`, `streak-7`, `streak-30` | longest run of consecutive play days reaches 3, 7, 30 | first event on the day the run reached the target |

`progress` is capped at `target`; `earnedAt` is `null` until earned; events after `now` are ignored. `labelKey = badge.<camelName>.label`, `descriptionKey = badge.<camelName>.description` (for example `badge.firstPlay.label`).

### Playlist file import and library export

`importPlaylistFile({ name, text })` returns `{ format, playlists, tracksCreated, matchedCount, unmatchedCount }`.

- Format: `.m3u`/`.m3u8` -> `m3u`; `.json` -> `json`; otherwise content sniffing (`#` -> M3U, `{`/`[` -> JSON), else `UNSUPPORTED_FILE`.
- Entry resolution: each entry is matched to an existing track by duplicate key (title + artist). Without an artist, a title-only match is tried. Unmatched entries create a placeholder track (`source: 'placeholder'`, `audio: null`, `addedAt = now`, `likedAt: null`). Placeholders are reused by later imports. `matchedCount` counts entries linked to existing tracks; `unmatchedCount` counts entries that created placeholders.
- M3U: `#EXTM3U` ignored; `#PLAYLIST:Name` sets the playlist name; `#EXTINF:seconds,Artist - Title` sets duration, artist and title (duration `-1` or invalid -> `null`; display without `" - "` -> title only); other `#` lines are comments; every other non-empty line is a path or URL. A path-only line is split from the file name (`Artist - Title.ext` -> artist + title). Remote URLs and absolute paths are stored in `origin` for display and are never fetched. Title-less entries fall back to the file stem. Duplicate tracks inside one playlist are dropped. Playlist name falls back to the file stem, then `'Imported playlist'`. An empty M3U creates an empty playlist.
- Simple JSON: one playlist object `{ name, description?, tracks: [...] }`, an array of them, or `{ playlists: [...] }`. `title` is accepted for `name`; `songs`/`entries` for `tracks`. A track entry is a string (the title) or `{ title, artist?, album?, genre?, year?, durationSec?, explicit? }` (`duration` is accepted for `durationSec`). Invalid shapes throw `INVALID_FILE`.
- Lumen export JSON (`format: 'lumen.library'`): exports `tracks`, active `playlists`, `folders`, `settings`; playlists in the bin are skipped. Each manual playlist entry is resolved through its exported track id; missing references are skipped. Smart playlists keep their rules (`INVALID_FILE` with `details.errors` when invalid). Folder names are reused when a folder with the same normalized name exists, otherwise the folder is created. Exported settings and history are ignored. New playlist and track ids are always generated, so importing into the same library does not overwrite anything.

`exportLibraryJson({ pretty?, includeHistory? })` returns a JSON string (pretty by default, `pretty: false` gives one line):

```json
{
  "format": "lumen.library",
  "version": 1,
  "app": "Lumen",
  "exportedAt": 1781510400000,
  "tracks": [
    {
      "id": "trk_...",
      "title": "Rock Anthem",
      "artist": "The Band",
      "album": "",
      "genre": "Rock",
      "year": 1999,
      "durationSec": null,
      "explicit": false,
      "addedAt": 1781510000000,
      "likedAt": null,
      "source": "local",
      "hasAudio": true
    }
  ],
  "playlists": [],
  "folders": [],
  "settings": { "privateSession": false, "explicitFilter": false, "locale": "en" }
}
```

Not in the export: audio binaries, uploaded cover images and playlists in the bin. `audio` metadata is replaced by `hasAudio`. `history` (an array of `PlayEvent`) is added only with `includeHistory: true`. Because audio is absent, a full import on a fresh device yields placeholder tracks without audio until the audio files are imported again on that device.

### Errors

`LibraryError` (`isLibraryError(error, code?)`) has `code` and optional `details`.

| Code | Suggested string |
| --- | --- |
| `INVALID_NAME` | `error.nameRequired` |
| `PLAYLIST_NOT_FOUND` | `error.playlistNotFound` |
| `TRACK_NOT_FOUND` | `error.trackNotFound` |
| `FOLDER_NOT_FOUND` | `error.folderNotFound` |
| `COVER_TOO_LARGE` | `error.coverTooLarge` with `{ limit: COVER_MAX_BYTES / (1024 * 1024) }` |
| `COVER_UNSUPPORTED_TYPE` | `error.coverType` |
| `BIN_EXPIRED` | `error.binExpired` |
| `PLAYLIST_DELETED`, `PLAYLIST_NOT_DELETED`, `NOT_SMART_PLAYLIST`, `NOT_MANUAL_PLAYLIST`, `NOT_DUPLICATE`, `INVALID_RULES`, `INVALID_TRACK`, `INVALID_INDEX`, `INVALID_TRACK_LIST`, `INVALID_PLAYLIST_ORDER`, `INVALID_COVER`, `INVALID_PLAY`, `UNSUPPORTED_FILE`, `INVALID_FILE` | `error.generic` or context-specific shell copy; `INVALID_RULES` carries `details.errors[].key` |
| Audio rejections (not errors) | `import.reject.tooLarge` (`{ limit }` MB), `import.reject.unsupportedType`, `import.reject.libraryLimit`, `import.reject.emptyFile`, `import.reject.readFailed` |

## Sorting and filtering

Track queries (`TrackQuery`): `text` (all words across title, artist, album, genre; case- and accent-insensitive), `genre` (exact, case-insensitive), `artist` (exact, case-insensitive), `yearFrom`, `yearTo`, `liked` (`true`/`false`), `explicit` (`'include' | 'exclude' | 'only'`), `addedWithinDays` (relative to the library clock).

Explicit mode resolution: an explicit `query.explicit` wins; otherwise the explicit filter setting decides (`exclude` when on, `include` when off). The filter applies in `listTracks`, `listLiked`, `getRecentlyPlayed`, `getRecentlyAdded`, `getPlaylistTracks`, `listPlaylists` counts, `previewSmartRules`, `getDailyMixes`, `getSongOfTheDay` and `listDuplicates`. Use `explicit: 'include'` or `'only'` to override the device flag for one view.

Track sort keys (`{ key, direction: 'asc' | 'desc' }`): `manual` (input order), `title`, `artist`, `album`, `genre`, `year`, `duration` (`durationSec`), `addedAt`, `likedAt`, `playedCount`, `lastPlayedAt`, `totalMsPlayed`. Missing values (`null`, empty text) always sort last in both directions. Sorts are stable and use `Intl.Collator` with base sensitivity and numeric order for text.

Where sort/filter apply:

- Tracks: `listTracks`, `listLiked`, `getPlaylistTracks` (manual and smart), `previewSmartRules`.
- History lists: `getRecentlyPlayed`, `getRecentlyAdded` accept `limit`, `query` and `sort`.
- Playlists: `listPlaylists` and `listBin` accept `PlaylistQuery` and playlist `sort`. Folders accept `{ query: { text? }, sort }` (`name`, `createdAt`, `playlistCount`).
- Duplicates accept `query` (groups are ordered by copy count, then title).
- Daily mixes, badges and songs of the day have fixed rules; filter their tracks with a query after reading them if needed.

## Strings and accessible labels

- `i18n.ts` holds English (`en`) and German (`de`) catalogs with the same keys and the same `{placeholder}` names (a test enforces parity).
- No emoji and no icon glyphs: all strings match letters, numbers, spaces and plain punctuation only (enforced by a test).
- `t(locale, key, params?)` and `plural(locale, base, count, params?)` work without a `Library` instance; `library.t()` / `library.plural()` use the current locale.
- Accessible labels for controls are the `aria.*` keys. Use them as `aria-label` or visible label text:

| Key | Placeholders | English |
| --- | --- | --- |
| `aria.likeAdd` / `aria.likeRemove` | `{title}` | Like {title} / Remove like from {title} |
| `aria.playTrack` | `{title}`, `{artist}` | Play {title} by {artist} |
| `aria.pinPlaylist` / `aria.unpinPlaylist` | `{name}` | Pin {name} / Unpin {name} |
| `aria.editPlaylist` / `aria.deletePlaylist` | `{name}` | Edit {name} / Delete {name} |
| `aria.restorePlaylist` / `aria.deleteForever` | `{name}` | Restore {name} / Delete {name} permanently |
| `aria.moveTrackUp` / `aria.moveTrackDown` | `{title}` | Move {title} up / Move {title} down |
| `aria.removeFromPlaylist` | `{title}`, `{name}` | Remove {title} from {name} |
| `aria.playlistCover` | `{name}` | Cover of {name} |
| `aria.uploadCover`, `aria.generateCover`, `aria.removeCover` | none | Upload cover image, Generate cover, Remove cover |
| `aria.privateSession`, `aria.explicitFilter` | none | Private session, Hide explicit songs |
| `aria.sortBy`, `aria.sortDirection`, `aria.filterBy` | none | Sort by, Sort direction, Filter |
| `aria.searchLibrary`, `aria.searchPlaylists`, `aria.searchBin`, `aria.searchDuplicates` | none | Search library / playlists / bin / duplicates |
| `aria.chooseAudioFiles`, `aria.choosePlaylistFile`, `aria.exportLibrary` | none | Choose audio files, Choose playlist file, Export library as JSON |
| `aria.removeDuplicate` | `{title}`, `{artist}` | Remove duplicate {title} by {artist} |

- Label keys for options: `sort.*` (one per sort key plus `asc`/`desc`), `filter.*` (labels, including `filter.searchPlaceholder`, `filter.explicitInclude` / `Exclude` / `Only`, `filter.likedOnly`, `filter.unlikedOnly`, `filter.pinnedOnly`, `filter.kind*`, `filter.folder*`), `cover.palette.*`, `smart.field.*`, `smart.op.*`, `settings.language*`, `home.*` (listening today, top artist, streak, song of the day, private session, explicit filter, empty states, `home.badgesEarned`), `count.*` plural bases, `import.*`, `export.*`, `bin.*`, `duplicates.*`, `playlist.*`.
- Show an unknown artist, album or placeholder with `track.unknownArtist`, `track.unknownAlbum`, `track.unavailable`. Show `track.explicit` as the explicit badge text.

## Integration points for the shell

The shell owns all UI, routing, the audio element and styles. It should call only the public API from `src/features/library/index.ts`. The module draws no HUD and covers no screen.

1. **Startup**: `const library = await openLibrary();` once at app start (after `DOMContentLoaded` or inside an async app bootstrap). While it loads, show a small status line (for example `home.noRecentAdded` or a shell loading text). On teardown call `library.close()`.
2. **Home / library landing**: call `library.getHomeSummary()`. Render `pinnedPlaylists`, `recentlyPlayed`, `recentlyAdded`, `songOfTheDay`, `dailyMixes`, `listeningToday`, `topArtistOfWeek`, `streaks` and the badges with `earned === true` as small sections or panels. Use `home.listeningTodayValue` with `{ minutes }`, `home.topArtistTime` with `{ minutes }`, `home.topArtistPlays.one/other`, `home.streakCurrent.one/other`, `home.streakLongest.one/other`, `home.songOfTheDayHint`, `mix.*.title` with `titleParams`, `t(locale, badge.labelKey)` and `t(locale, badge.descriptionKey)`.
3. **Tracks list, liked songs, playlist detail**: call `listTracks`, `listLiked` or `getPlaylistTracks` with `{ query, sort }` built from the filter and sort controls. Use `TrackWithStats` fields for rows (`title`, `artist || t('track.unknownArtist')`, `likedAt`, `explicit`, `audio === null` -> `track.unavailable`, `stats.playedCount`).
4. **Playback**: when the user starts a track, `const url = await library.createPlaybackUrl(track.id)`. If `null`, the track has no audio on this device: show `track.unavailable` / `error.audioUnavailable` and disable play. Otherwise set `audio.src = url` and call `library.releasePlaybackUrl(url)` when switching tracks or on unmount. When playback ends, pauses or the app is hidden, call `await library.recordPlay({ trackId, startedAt, msPlayed, completed })` with the milliseconds actually played. `recordPlay` returns `{ recorded: false, reason: 'private-session' }` in a private session; do not show an error for that.
5. **Private session switch**: toggle with `await library.setPrivateSession(next)`. Show `home.privateSessionHint` and, when on, `home.privateSessionActive` as a small status line (not an overlay). Initialize from `library.isPrivateSession()`.
6. **Explicit filter toggle**: `await library.setExplicitFilter(next)`. All list calls then hide explicit tracks automatically. Re-read the current view after the change. For an explicit-only browser view pass `query: { explicit: 'only' }`.
7. **Language switch**: `await library.setLocale('en' | 'de')`, then re-render with `library.t(...)` / `library.plural(...)` (or `t(locale, key)`). Strings in `i18n.ts` cover both languages.
8. **Create / edit playlists**: `createPlaylist({ name })` from a "New playlist" button with a name field (`playlist.namePlaceholder`, `aria.editPlaylist` for existing ones, `updatePlaylist`). For renaming and description use `updatePlaylist`. Validate empty names on the client with `error.nameRequired` and catch `INVALID_NAME`.
9. **Reorder tracks in a playlist**: move buttons (up/down) with `aria.moveTrackUp` / `aria.moveTrackDown` call `movePlaylistTrack(id, from, to)`; drag-and-drop can call the same method with the new index. Add songs with `addTracksToPlaylist`, remove with `removeTrackFromPlaylist` (`aria.removeFromPlaylist`). Reorder the playlist grid with `reorderPlaylists(orderedIds)`.
10. **Folders**: `listFolders()`, `createFolder(name)`, `renameFolder`, `deleteFolder` (`playlist.deleteFolderHint` warns that playlists move to the top level), and `movePlaylistToFolder` or `updatePlaylist({ folderId })` from a select. Filter with `listPlaylists({ query: { folderId } })`.
11. **Pinning**: `setPinned(id, true/false)` or `togglePinned(id)` with `aria.pinPlaylist` / `aria.unpinPlaylist`. Pinned playlists appear first in `listPlaylists()` and in `getHomeSummary().pinnedPlaylists`.
12. **Covers**: "Upload image" button -> `const [file] = await pickFiles({ accept: 'image/jpeg,image/png,image/webp,image/gif,image/avif' })` then `await uploadPlaylistCover(id, file)`. "Generate cover" -> `await setGeneratedCover(id, { palette })` with palette choices from `cover.palette.*`. Render a generated cover from `library.getPlaylistCoverSvg(id)` (inline SVG or `generatedCoverDataUrl({ palette, seed })`) and an uploaded cover from `await library.createPlaylistCoverUrl(id)` in an `<img>` with `alt={t('aria.playlistCover', { name })}`; revoke with `releaseCoverUrl`. "Remove cover" -> `setPlaylistCoverNone(id)`.
13. **Smart playlist editor**: build `SmartRules` from `smart.field.*` / `smart.op.*` controls (fields: genre, artist, year, liked, playedCount, addedDate) and call `previewSmartRules(rules, { query, sort })` while editing. Show `validateSmartRules(rules)` errors through `t(locale, error.key)`. Save with `createSmartPlaylist` or `updatePlaylist({ smartRules })`. Smart playlists appear in `listPlaylists()` with `kind: 'smart'`; do not show reorder/remove controls for them (the API rejects manual edits with `NOT_MANUAL_PLAYLIST`).
14. **Import audio**: button (`aria.chooseAudioFiles`, label `import.chooseAudio`) -> `const files = await pickFiles({ accept: 'audio/*,audio/mpeg,audio/mp4,audio/flac,audio/wav,audio/ogg,audio/webm,.mp3,.m4a,.flac,.wav,.ogg,.opus,.aac', multiple: true })` -> `const result = await library.importAudioFiles(files)`. Show `import.resultMatched` style summary (`import.resultTitle`, `import.resultRejected` with `result.rejected.length`) and map rejections to `import.reject.*`; for `too-large`/`library-limit` show the MB value from `limitBytes`. Add a size hint with `import.audioHint` and `{ limit: MAX_AUDIO_FILE_BYTES / (1024 * 1024) }` (150).
15. **Import playlist file**: button (`aria.choosePlaylistFile`) -> `pickFiles({ accept: '.m3u,.m3u8,.json,audio/x-mpegurl,application/json' })` -> `const text = await file.text()` -> `await library.importPlaylistFile({ name: file.name, text })`. Show `import.resultPlaylists` (`result.playlists.length`), `resultMatched`, `resultCreated`; catch `UNSUPPORTED_FILE` -> `import.fileUnsupported`, `INVALID_FILE` -> `import.fileInvalid`.
16. **Export library**: button (`aria.exportLibrary`, label `export.button`) -> `const text = await library.exportLibraryJson({ pretty: true })` -> `downloadTextFile('lumen-library.json', text)`; show `export.done` and the `export.hint` note (no audio, covers or bin entries in the file).
17. **Bin**: show `listBin()` entries with `daysLeft` using `bin.daysLeft.one/other` and restore/delete buttons (`bin.restore`, `bin.deleteForever`, `aria.restorePlaylist`, `aria.deleteForever`), plus `emptyBin` (`bin.emptyBin`). Call `restorePlaylist(id)` and catch `BIN_EXPIRED` (`error.binExpired`). Empty state: `bin.empty` + `bin.hint`.
18. **Duplicates**: `listDuplicates({ query })`; for each group render copies, mark `suggestedKeepId` with `duplicates.suggestedKeep`, and give every other copy a "Remove duplicate" button (`duplicates.remove`, `aria.removeDuplicate`) that calls `removeDuplicate(copy.id, group.suggestedKeepId)` (or another chosen keep id). Empty state: `duplicates.none`.
19. **Search and sort controls**: one search input per list (`aria.searchLibrary` / `aria.searchPlaylists` / `aria.searchBin` / `aria.searchDuplicates`, placeholder `filter.searchPlaceholder`), a sort select (`aria.sortBy`, options `sort.<key>`) and a direction toggle (`aria.sortDirection`, `sort.asc` / `sort.desc`), and filter controls (`aria.filterBy`, `filter.*`). Pass them as `query` and `sort` to the list calls; do not sort or filter returned arrays in the shell unless a view has no options (daily mix tracks, badge lists).
20. **Errors**: wrap calls in `try/catch`, check `isLibraryError(error)`, map `code` with the table above, and fall back to `error.generic`.

## Counts and verification

- Node tests: 77 tests in 16 suites across 6 files: `playlists.test.ts` (15), `smart.test.ts` (10), `importExport.test.ts` (11), `binDuplicates.test.ts` (12), `historyInsights.test.ts` (16), `core.test.ts` (13). They run on `MemoryBackend` with an injected clock and id factory.
- Strict `tsc` check of `src/features/library/*.ts` with `--strict --noUncheckedIndexedAccess --noUnusedLocals --noUnusedParameters`: no errors.
- Browser smoke test (`tests/library/browser/`): 31 checks in a Chromium cloud browser on the real IndexedDB backend: object stores, folder/playlist creation, generated cover SVG, uploaded cover as a real `File` with blob URL round trip, audio `File` import, playback blob URL byte round trip, playlist order, smart playlist resolution, bin delete and restore, play recording, listening time, badge, mixes and song of the day, private session skip, JSON export shape, reopen on a fresh connection (tracks, playlists, likes, history, settings, audio blob, playback, cover), and database deletion.

## What is not included or not proven

- No rendered UI. The shell did not exist, so no screen, layout, keyboard flow, focus handling or screen-reader run was done. Accessible labels exist as `aria.*` strings and are not attached to elements yet.
- `pickFiles` and `downloadTextFile` in `browser.ts` were only checked for existence in the browser smoke test. The real OS file picker and the browser download were not triggered.
- Embedded audio tags (ID3, Vorbis comments, MP4 atoms) and album art are not read. Imported audio gets title and artist from the file name or from M3U/JSON metadata, and `durationSec` stays `null` until the shell calls `updateTrack`.
- Actual sound playback (decoding and playing through an `<audio>` element) was not exercised. The smoke test proved that the stored bytes can be fetched through the playback blob URL before and after a reopen.
- Size guards were tested with fake sizes and a simulated `QuotaExceededError`, not with real 150 MiB files. `getStorageEstimate` is advisory; browser eviction of stored data and private-browsing storage limits were not tested, and there is no `navigator.storage.persist()` request.
- Only database version 1 exists. There is no upgrade or migration path yet; a later schema change must add an upgrade handler in `idb.ts`.
- No automatic synchronization between tabs. Two open tabs each keep their own memory view.
- The browser smoke test ran in one Chromium browser. Firefox and Safari (including their IndexedDB blob behavior) were not tested.
- `getSongOfTheDay` and the daily mix rotation are deterministic hashes. They are stable within a local day and vary across days, but a very small library can get the same pick on two days by chance.
- Performance on very large libraries (tens of thousands of tracks or events) was not measured. Statistics are recomputed from the in-memory event list on each call.
- JSON export does not contain audio files, cover images or bin entries by design; it is not a device backup for audio. History is exported only on request.
- Remote M3U paths are never fetched; they become placeholder tracks with an `origin` for display.
- No root `package.json`, `tsconfig.json` or test script was added, because those files belong to the core chat.
