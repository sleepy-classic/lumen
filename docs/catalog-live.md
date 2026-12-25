# Lumen catalogue — live concerts (Internet Archive Live Music Archive)

Built 2026-12-25T08:03Z by `scripts/build-shows.mjs` from real items in the Internet Archive Live Music Archive, `collection:etree` only. Data file: `public/shows.json` (lazy, 162.3 KB raw). Build report: `docs/catalog-live-build.json`.

## Result

- **22 bands, 67 shows, 1,382 tracks**, 154.1 hours of live music, recorded 1971-08-06 to 2026-10-31.
- **Sources:** 45 soundboards (SBD), 19 audience (AUD), 2 FM broadcasts, 1 matrix. 45 of 67 shows (67 %) are soundboards.
- **1,382 / 1,382 live streams verified**: HTTP 206, `audio/mpeg`, CORS `*`, Range `bytes=0-2047`, median 400 ms, 2.83 MB sampled. Shows that fail any stream are dropped by the builder; 0 shows were dropped in the final run.
- **Catalogue:** 229 / 229 CC/PD streams still pass the same probe (median 453 ms). See `docs/stream-verification.json`.
- **Licence on every show:** "Live Music Archive recording, shared with the band's permission." — with the archive.org item link and the band's artist-collection page on archive.org. The app never says Creative Commons for these shows; the note under the licence says plainly "Streams from archive.org, not Creative Commons."
- **Explicit filter:** 7 of 1,382 titles are flagged because the title clearly contains profanity (Ween, The Smashing Pumpkins). No other live title is flagged, and the show page says how many titles are flagged.

## Bands included

Downloads are the real Archive download counts of the selected shows, summed per band. Legendary bands carry the "Legendary bands" chip.

| Band | Shows | Tracks | Archive downloads | Taping-policy link | Legendary |
| --- | ---: | ---: | ---: | --- | --- |
| O.A.R. | 3 | 64 | 2,903,115 | [archive.org/details/OfARevolution](https://archive.org/details/OfARevolution) | yes |
| Grateful Dead | 4 | 77 | 2,244,503 | [archive.org/details/GratefulDead](https://archive.org/details/GratefulDead) | yes |
| Jack Johnson | 3 | 46 | 1,355,042 | [archive.org/details/JackJohnson](https://archive.org/details/JackJohnson) | — |
| Ryan Adams | 3 | 76 | 713,145 | [archive.org/details/RyanAdams](https://archive.org/details/RyanAdams) | — |
| John Mayer | 3 | 50 | 710,720 | [archive.org/details/JohnMayerMusic](https://archive.org/details/JohnMayerMusic) | — |
| moe. | 3 | 53 | 636,053 | [archive.org/details/moe](https://archive.org/details/moe) | yes |
| The Smashing Pumpkins | 3 | 88 | 558,419 | [archive.org/details/SmashingPumpkins](https://archive.org/details/SmashingPumpkins) | — |
| The Disco Biscuits | 3 | 45 | 461,778 | [archive.org/details/DiscoBiscuits](https://archive.org/details/DiscoBiscuits) | yes |
| Phil Lesh and Friends | 3 | 53 | 443,087 | [archive.org/details/PhilLeshandFriends](https://archive.org/details/PhilLeshandFriends) | yes |
| Elliott Smith | 3 | 48 | 350,770 | [archive.org/details/ElliottSmith](https://archive.org/details/ElliottSmith) | — |
| Yonder Mountain String Band | 3 | 95 | 303,651 | [archive.org/details/YonderMountainStringBand](https://archive.org/details/YonderMountainStringBand) | yes |
| Umphrey's McGee | 3 | 75 | 264,570 | [archive.org/details/UmphreysMcGee](https://archive.org/details/UmphreysMcGee) | yes |
| Dead & Company | 3 | 57 | 238,374 | [archive.org/details/DeadAndCompany](https://archive.org/details/DeadAndCompany) | yes |
| Death Cab for Cutie | 3 | 48 | 182,563 | [archive.org/details/DeathCabforCutie](https://archive.org/details/DeathCabforCutie) | — |
| The String Cheese Incident | 3 | 59 | 171,088 | [archive.org/details/StringCheeseIncident](https://archive.org/details/StringCheeseIncident) | yes |
| My Morning Jacket | 3 | 52 | 167,811 | [archive.org/details/MyMorningJacket](https://archive.org/details/MyMorningJacket) | — |
| Ween | 3 | 83 | 149,972 | [archive.org/details/Ween](https://archive.org/details/Ween) | — |
| Blues Traveler | 3 | 60 | 117,715 | [archive.org/details/BluesTraveler](https://archive.org/details/BluesTraveler) | yes |
| Leftover Salmon | 3 | 74 | 113,353 | [archive.org/details/LeftoverSalmon](https://archive.org/details/LeftoverSalmon) | — |
| ...And You Will Know Us by the Trail of Dead | 3 | 34 | 40,498 | [archive.org/details/AndYouWillKnowUsBytheTrailofDead](https://archive.org/details/AndYouWillKnowUsBytheTrailofDead) | — |
| Widespread Panic | 3 | 68 | 29,585 | [archive.org/details/WidespreadPanic](https://archive.org/details/WidespreadPanic) | yes |
| Galactic | 3 | 77 | 2,146 | [archive.org/details/GalacticFunk](https://archive.org/details/GalacticFunk) | — |

The taping-policy link points to the band's artist collection on archive.org (for example `GratefulDead`, `OfARevolution`, `moe`), where the Live Music Archive lists that band's policy and permitted recordings. Every show page also links its own item: `https://archive.org/details/<identifier>`.

## Bands searched in etree but not included

These bands were checked with `collection:etree AND creator:"<band>"` and the Archive metadata API:

| Band | Archive audio items outside etree | In `collection:etree` | Why excluded |
| --- | --- | ---: | --- |
| Phish | 11,321 | 0 | Their Archive audio is not in the Live Music Archive collection and carries no CC/PD licence on the allow-list. |
| Dave Matthews Band | 128 | 0 | Same: outside etree, no CC/PD licence, so it would be a bootleg with no legal basis. |
| Gov't Mule | 417 | 0 | Same. |
| The Black Crowes | — | 0 | No etree items. |

Tribute or similarly named acts in etree (for example DeadPhish Orchestra, Galactic Cowboy Orchestra, Chad Galactic) were rejected by the exact creator check and are not in the catalog. O.A.R. appears in etree under the creator name "Of A Revolution", which is how its shows were found.

## How shows are chosen

`scripts/build-shows.mjs` (Archive lookups cached in `/tmp/lumen-shows-cache`, verification results cached per item):

1. Search: `collection:etree AND creator:"<creator>" AND format:"VBR MP3"`, sorted by `downloads desc`, top 22 evaluated per band (30 searched for Galactic, whose name collides with other acts).
2. Metadata gate for each candidate: metadata creator exactly matches the band; item belongs to `collection:etree`; not access-restricted; venue, city/coverage, date, taper or uploader present; source classifiable as SBD, Matrix, FM or AUD (source strings naming microphones or preamps count as AUD); at least 8 `VBR MP3` derivative files, each with a real title, duration and size.
3. Ranking score: `log10(1 + downloads)` + 0.55 for SBD / 0.30 for Matrix + 0.10 for 12 or more tracks; AUD and FM only rank on downloads.
4. Pick 3 shows per band (Grateful Dead 4) and run the stream gate: every track must answer `Range: bytes=0-2047` with HTTP 206, `Content-Type: audio/mpeg…` and `Access-Control-Allow-Origin: *`. A show with any failing track is dropped and the next candidate is tried.
5. Write `public/shows.json` and `docs/catalog-live-build.json`.

MP3 derivative files carry the real song titles from the item metadata (for example `Help On The Way ->`, `Franklin's Tower`), real durations and byte sizes. Shows whose MP3 derivatives have no titles (some Galactic and Disco Biscuits items) or no city were skipped as unclean metadata.

## Licence and honesty rules

- Items are included only from `collection:etree`; no item outside etree is used. None of these shows is labelled CC or public domain.
- Every show, track row, queue row and Now Playing sheet shows the band, venue/city, date and the LMA permission badge; the concert page states the full permission line and links the item and the band's Archive collection.
- Audio streams straight from archive.org (`https://archive.org/download/<item>/<file>`); nothing is re-hosted.
- Explicit flags are title-based only (clear profanity like "Fuck", "Shit", "Bitch" in the title); no lyrics analysis, no other content warnings.

## App integration

- `public/shows.json` is copied to `dist/shows.json`, is not inlined into any JS chunk and is not preloaded in `index.html`. The app fetches it lazily after first paint (`src/lib/shows.ts`); first load stays at 198.0 KB gzip (budget 250 KB).
- Home opens with the "Live tonight — Famous bands, free live shows" shelf (top 10 shows by the score above, at most two per band, so 8 bands appear) with the "Legendary bands" chip; Viral now and the Viral chart are unchanged below it.
- `/artists` lists all 22 bands with show counts and the "Legendary bands" chip; `/artist/<band>` shows the band's concerts; `/show/<id>` shows the full setlist with Play show, Shuffle show, Add show to queue, Save as playlist, Play from any track, source, taper, uploader, downloads, licence, item link and taping-policy link.
- Search shows live matches above the catalogue results: "Grateful Dead" finds 4 Grateful Dead concerts, "moe." finds moe. concerts, album and band names match aliases (O.A.R., SCI, the Disco Biscuits, Umphrey's).
- Queue and playlists hold whole shows: album = show name (venue), artist = band, subtitle = venue, city · date, real track durations from the item files, and the LMA licence code on every row. Queues with live tracks are restored after a reload.
- Service worker revision 5 precaches `/shows.json` and serves it cache-first, so a reload of a concert page works offline (checked in the browser and on the live site).

## Verification

- `npm run check`: 71 / 71 static checks, including the live catalogue file, licence wording, source mix, explicit share, lazy loading and SW precache rules.
- `npm run check:streams`: 1,382 / 1,382 live tracks and 229 / 229 catalogue tracks pass (see above).
- `npm run check:e2e`: 121 / 121 browser checks (289 s), covering the home shelf, both chips, the Artists list, an artist page, a concert page, play-from-track, queue row metadata, playlist save, live search, the queue holding a whole show, Now Playing, and the 390 px / 320 px layout audits for `/artists` and the concert page. Screenshots: `screenshots/live-home-light.png`, `live-home-dark.png`, `live-artist-light.png`, `live-artist-dark.png`, `live-show-light.png`, `live-show-dark.png`, `live-playlist-light.png`, `live-search-light.png`, `live-now-playing-dark.png`.
- `npm run check:live` on https://sleepy-classic.github.io/lumen/ (build `index-BiQM1KTy.js`, CSS `index-jw-lH0w-.css`, service worker `9dd0ca91bf7f`, 43 precached files): 27 / 27 pass, including the live shelf (10 shows from 7 bands, at most two per band), `/artists` (22 bands), the Grateful Dead artist page, the concert page, a 206 `audio/mpeg` play of the whole show, live search, `/shows.json` in the SW cache and an offline concert reload. First load 239.9 KB transferred in 5 requests (HTML + boot.js + JS + CSS + lazy shows.json), LCP 828 ms, INP 152 ms, CLS 0.

## Rebuild

```bash
node scripts/build-shows.mjs   # Archive search + metadata cached in /tmp/lumen-shows-cache
npm run build && npm run check
```
