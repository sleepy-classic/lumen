# Lumen — feature audit and new owner features

The owner's literal 108-line list is not checked into this repository. This audit
uses every numbered module table in `docs/` (lyrics 61–65, social 66–73, account
99–105), the owner-listed gaps 74–77, 78, 80–83 and 89–92, and a route/action
review of the shell. No stub or fake-data implementation was left in the closed
gaps.

## Closed gaps

| # | Feature | What is live now | Data / honesty |
|---|---------|------------------|----------------|
| 74 | Follow artists | Follow / Following button on every artist page; `/following` lists followed artists. Saved in `lumen.following.v1` on this device. | Real local state. |
| 75 | Release alerts | Per-artist alert-wish switch on `/following`. State says it is a saved preference only. | No release feed or push server is connected; no alert is sent. |
| 76 | Artist release feed state | `/following` shows real albums already in the local Lumen catalog by followed artists. | Clearly labelled "not a live release feed". |
| 77 | Concert dates | `/following` shows an explicit empty state: no free concert-data source is configured. | No dates are shown or invented. |
| 78 | Stats hub | `/stats` shows all-time / this-year / last-30-days plays and minutes, top songs, top artists and top genres. | Real local play events only; labelled rule-based, no AI. |
| 80 | Listening streaks | Current streak, longest streak, played-today state from `getListeningStreaks()`. | Rule-based local play days; two plays one day count once. |
| 81 | Badges | All 13 library-module badges with earned state, progress and earned date from `getBadges()`. | Real library activity; locked badges show real progress. |
| 82 | Listening calendar | Month grid with previous/next navigation, today ring, per-day minutes/plays and intensity. | Real local play history; zero days are empty, not filled. |
| 83 | Guess-the-song quiz | Five-round multiple-choice quiz; clues use real album, genre, year, duration and the listener's own play count. After answering, the real track can be played. | Rule-based from the local catalog and play history; no AI, no audio clip download. |
| 89 | Offline mode | Switch on `/downloads` (`settings.offlineOnly`). Only downloaded tracks and local imported files play; other tracks show a notice instead of streaming. | Does not change the device network; enforcement happens in the player gate. |
| 90 | Downloads | Existing Cache API pinning plus `/downloads` list with per-track size, play, remove, clear all. | Real archive.org track bytes stored whole in `lumen-tracks-v1`. |
| 91 | Storage manager | `/downloads` shows browser usage/quota, persisted state, downloaded audio, cover cache, Archive metadata cache, local library files and app-shell files; clear actions per cache. | Exact cached bytes where headers exist, browser estimate marked otherwise; local library/shell rows are read-only. |
| 92 | Data saver | Switch on `/downloads` and in Settings (`player.setDataSaver`), plus the player module's low-quality/no-preload policy. | Same persisted player setting; no fake savings numbers. |
| 1 | Library sync gap | `src/lib/sync-adapter.ts` makes the real shell IndexedDB library the sync snapshot: manual playlists, liked songs, tombstones and preferences. Signing in merges and shows the shell state; signing out leaves it unchanged. | Local demo cross-device sync verified in Chromium with two contexts; real Supabase untested. |
| 2 | Notification honesty | Next to the account switches: iPhone notifications only work after adding the app to the home screen and giving permission; no delivery is promised. | Switches still store preferences and sync as before. |

## Existing numbered areas rechecked

- **61–65 lyrics**: mounted in Now Playing, real clock, fullscreen Escape guard,
  honest empty state; unchanged.
- **66–73 social**: profiles, follows, feed, shared playlists, listen together,
  comments, stories and taste match remain lazy on `/community` and shared links.
- **79 recap**: existing yearly Recap and share studio retained; `/stats` links to it.
- **84–88, 93–98, 106–108**: covered by the existing player, discover, library and
  design modules and shell actions; the full browser suite exercises their live
  routes and found no placeholder implementations. The owner's exact line names
  for these numbers are not in the repository.
- **99–105 account**: guest default, sign up / login (demo or Supabase),
  languages, private session and explicit filter remain live; notification copy
  updated as above.

## Checks for the new work

- Static checks now include lazy-page English/German dictionary parity and key
  coverage (`scripts/check.mjs`).
- Browser checks cover `/stats` (top lists, streaks, badges, calendar, five-round
  quiz), artist follow and `/following` honesty, `/downloads` offline mode,
  data saver, real Archive pin into Cache API, unpin cleanup, storage manager
  bytes, notification honesty/preference storing, two-context library sync, and
  390/320 px layout at light and dark.
