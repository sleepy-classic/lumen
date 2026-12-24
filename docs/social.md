# Lumen — social area (features 66–73)

Owner: area chat "social and account".
Paths: `src/features/social/`, `tests/social/`, `docs/social.md`; the standalone demo page lives in
`src/features/account/demo/` and mounts both areas.

Privacy rules that the code enforces:

- Listening works without an account. Social actions work locally for guests; anything that needs a backend user (comments, reporting, remote playlist links, palettes on Supabase) says so honestly.
- "See what friends play" and "share my taste" are **OFF by default**. A track is published only when the signed-in profile has `shareActivity === true` and the session is not private. Turning sharing off removes the shared track.
- No location, no contacts, no posting on the user's behalf. Profile discovery is by handle or display name only.
- Guests can read comments but cannot write or report (a backend user is required).

| # | Feature | Status |
|---|---------|--------|
| 66 | User profiles | Built. Handle, display name, bio (≤120), accent. Unique handle. Guests can save a local profile; it stays on the device until sign-in. |
| 67 | Follow friends | Built. One-way follow/unfollow, search by handle/name, local cache when offline. |
| 68 | See what friends play | Built, opt-in and off by default. Feed shows only the last track a followed friend chose to share, with artist and licence. |
| 69 | Shared playlists | Built. Signed-in: link `#/playlist/<shareId>`, updates reach others. Guest: the playlist is encoded in the link (`#/playlist/local:<code>`), no account needed. "Add to my library" writes to the local library (sync pushes it). |
| 70 | Listen together live | Built as a host/guest room with a pluggable transport. Host player is the clock; guests follow track, play state and position, with drift correction. Demo uses BroadcastChannel (same browser); Supabase Realtime transport is written but not verified against a live project. No audio goes through the module. |
| 71 | Comments on songs | Built against an abstract backend: list, post (signed-in), delete own, report. Client validation, 500-char limit, client rate limit (5/min, bypassable → add the SQL trigger). Moderation is honest: the SQL has author delete, `status` for moderators, and a reports table; no auto-moderation, no moderator UI. |
| 72 | Share to stories | Built: 1080×1920 SVG story card with title, artist, licence, "Free music. No ads. No trackers.", shared via the Web Share API (PNG file when supported), falling back to text share, then clipboard. |
| 73 | Music taste match | Built. Local play counts → summary (top artists/tracks only). Summary shared only after opt-in. Match = 75 % artist cosine similarity + 25 % shared-track Jaccard; low-confidence flag under 5 plays. Private session records nothing. |

## Files

```
src/features/social/
  index.js                     public exports, createSocialArea(), createPlaybackBridge()
  core/records.js              validators, sanitizers, SocialError, generateShareId(), uuid()
  core/identity.js             signed-in user or local guest identity
  core/backend-local.js        local demo backend (one localStorage key + BroadcastChannel)
  core/backend-supabase.js     Supabase backend (PostgREST + RLS, anon key + user token)
  core/profile.js              features 66 (+ sharing flags)
  core/follows.js              feature 67
  core/activity.js             feature 68 (publishPlayed, feed, syncWithPrivacy)
  core/playlists.js            feature 69 (codes, links, import to library)
  core/taste.js                feature 73 (recordPlay, summarizeTaste, computeTasteMatch)
  core/comments.js             feature 71
  core/stories.js              feature 72 (buildStorySvg, renderStoryPng, shareStory, storyLink)
  core/live.js                 feature 70 (createLiveSession, generateRoomCode, normalizeRoomCode)
  core/transports.js           BroadcastChannel, memory bus (tests), Supabase Realtime transport
  ui/friends-view.js           createFriendsView(ctx) — profile, find/follow, feed, taste
  ui/together-view.js          createTogetherView(ctx) — playlists, live room, comments, stories; createSilentPlayer()
  ui/social.css                view styles (built on the account glass base .lm-*)
```

## What the shell must do (integration)

```js
import { createAccountArea } from './src/features/account/index.js';
import {
  createSocialArea,
  createPlaybackBridge,
  createFriendsView,
  createTogetherView,
  createBroadcastChannelTransport,
  createSupabaseRealtimeTransport,
  createRealtime,
} from './src/features/social/index.js';

const area = createAccountArea({ supabase: window.LUMEN_SUPABASE /* or omit */ });
await area.account.init();
const social = createSocialArea({ accountArea: area });   // backend: Supabase when area.supabase exists, else local demo backend
const bridge = createPlaybackBridge({ activity: social.activity, taste: social.taste, account: area.account });

// 1. On every track start (the one hook playback needs):
await bridge.onTrackStart(track);        // { shared, taste, reason? } — never throws, skips when private

// 2. Before showing a track list:
const visibleTracks = tracks.filter((track) => bridge.isAllowed(track));

// 3. When the private-session switch turns on:
social.activity.syncWithPrivacy(true);   // removes the "last played" track; playback is not touched

// 4. Optional built-in screens:
const friends = createFriendsView({ area, social, i18n: area.i18n, demo: undefined });
const together = createTogetherView({
  area,
  social,
  i18n: area.i18n,
  catalog: tracks,                       // the shell's loaded catalog (objects with id, title, artist, licence)
  player: realPlayerAdapter,             // { getState(), play(track, positionMs), pause(), seek(positionMs) }
  makeTransport: (code) => area.supabase
    ? createSupabaseRealtimeTransport(realtime, `room:${code}`, { accessToken: area.account.getSession()?.accessToken, key: social.identity.current().id })
    : createBroadcastChannelTransport(`lumen.room.${code}`),
});
friends.mount(el); together.mount(el);   // .destroy() on unmount (also closes the live room)
```

Router links to support (hash routes used by the area; query `?playlist=<code>` is also parsed):

| Link | Meaning | Shell action |
|------|---------|--------------|
| `#/playlist/<shareId>` | Shared playlist served by the backend | Call `social.playlists.openShare(location.hash)`, show the result or a loader |
| `#/playlist/local:<code>` | Playlist encoded in the link (works without an account) | Same call: returns `{ playlist, local: true }` |
| `#/story/track/<trackId>` | Story link from `storyLink()` | Open the track page |

`shareBase` (option of `createSocialArea`, default `location.origin + location.pathname`) controls
the part of playlist links before the hash. Pass the deployed base URL if the app uses a different
route style; the parser also accepts `?playlist=…`.

### Real player adapter for live rooms

```js
{
  getState() { return { track, positionMs, playing }; }, // track: { id, title, artist, licence } | null
  play(track, positionMs) {},  // start/resume the given track at positionMs
  pause() {},
  seek(positionMs) {},
}
```

For a host: after any player change you make yourself (next track, natural seek), call
`liveSession.notify()`. The demo uses `createSilentPlayer()` (position moves, no sound).

### Exact API — `createSocialArea({ accountArea, backend?, storage?, shareBase?, now? })`

Returns `{ account, backend, identity, profile, follows, activity, playlists, taste, comments }`.
`backend` defaults to `createSupabaseBackend` when `accountArea.supabase` exists, else
`createLocalBackend`. Every backend method is async and throws `SocialError` with a `code`
(`auth-required`, `not-found`, `invalid-*`, `handle-taken`, `rate-limited`, `forbidden`, `network`, …).

| Service | Methods |
|---------|---------|
| `identity` | `current() → { id, displayName, isGuest }`, `setGuestName(name)` |
| `profile` (66) | `getMine()`, `get(userId)`, `search(query)`, `saveMine({ handle, displayName, bio?, accent?, shareActivity?, shareTaste? })`, `setSharing({ shareActivity?, shareTaste? })`, `onChange(fn)` |
| `follows` (67) | `listFollowing()`, `follow(targetId)`, `unfollow(targetId)`, `isFollowing(targetId)`, `listProfiles()` |
| `activity` (68) | `publishPlayed(track) → { shared, reason? }`, `clear()`, `syncWithPrivacy(privateOn)`, `feed() → [{ userId, displayName, handle, accent, track, playedAt }]`; helper `isPlayingNow(playedAt, now)` (10-minute window) |
| `playlists` (69) | `list()`, `create({ title, description?, trackIds? }) → { playlist, synced }`, `update(id, patch)`, `addTrack(id, trackId)`, `removeTrack(id, trackId)`, `remove(id)`, `linkFor(id)`, `openShare(input) → { playlist, local }`, `importToLibrary(shared) → libraryPlaylistId`, `onChange(fn)` |
| `taste` (73) | `summary()`, `topArtists(limit?)`, `recordPlay(track) → { recorded, published, reason? }`, `publishSummary()`, `setSharing(enabled)`, `reset()`, `friendTaste(userId)` |
| `comments` (71) | `list({ type, id })`, `add({ type, id }, body)`, `remove(comment)`, `report(comment, reason?)`, `onChange(fn)`; `MAX_COMMENTS_PER_MINUTE = 5` |
| helpers | `computeTasteMatch(mine, theirs) → { score, sharedArtists, sharedTracks, confidence }`, `summarizeTaste(taste, limit?)`, `encodePlaylistCode`, `decodePlaylistCode`, `parseShareInput`, `buildStorySvg`, `renderStoryPng`, `shareStory`, `storyLink`, `createLiveSession`, `generateRoomCode`, `normalizeRoomCode`, `createMemoryBus` |
| bridge | `createPlaybackBridge({ activity, taste, account }) → { onTrackStart(track), isAllowed(track) }` |

`backend` interface (for a custom backend): `searchProfiles`, `getProfile`, `putProfile`,
`listFollowing`, `follow`, `unfollow`, `listFollowers`, `putActivity`, `getActivities`,
`listPlaylists`, `putPlaylist`, `getPlaylistByShareId`, `listComments`, `addComment`,
`deleteComment`, `reportComment`, `putTaste`, `getTaste`, `onChange(cb) → unsubscribe`, `close()`.
`kind` is `'local'` or `'supabase'`. `onChange` fires for local backend changes (also from other
tabs). **Supabase table changes are not pushed over Realtime**; the demo's refresh buttons and
re-fetches cover this.

### Events

| Event | When | Payload |
|-------|------|---------|
| `social.profile.onChange(fn)` | Profile saved or sharing flags changed | profile |
| `social.playlists.onChange(fn)` | Created, updated, removed, imported | `'playlists'` |
| `social.comments.onChange(fn)` | Comment added or removed | `{ type, id }` or `null` |
| `social.backend.onChange(fn)` (local only) | Any table changed, including other tabs | table name string |
| `liveSession` `onState(snapshot)` (option) | Host: play/pause/seek/notify/guests; guest: host state, drift corrections, end | `{ roomId, role, hostId, hostName, ended, guests: [{ id, name }], track, playing, positionMs, hostPositionMs, corrections, lastCorrectionAt }` |

### Storage keys (all prefixed `lumen.social.` unless noted)

| Key | Written by | Shape |
|-----|-----------|-------|
| `lumen.social.guest` | identity (guest only) | `{ id, displayName }` |
| `lumen.social.follows.<identityId>` | follows cache | `string[]` of followee ids |
| `lumen.social.playlists.<identityId>` | playlist service | `[{ id, ownerId, ownerName, title, description, trackIds, shareId, visibility: 'link', updatedAt, deleted }]` |
| `lumen.social.taste.<identityId>` | taste service | `{ artists: { name: count }, tracks: { [id]: { id, title, artist, count } }, plays, updatedAt }` |
| `lumen.social.commentRate` | comments service | `number[]` of recent post timestamps (60 s window) |
| `lumen.demo.backend.v1` | local demo backend only | `{ profiles, follows, activity, playlists, comments, reports, tastes }` |
| `lumen.demo.remote.library.<userId>` | local demo remote (account sync) only | last pushed library snapshot |

Playlist "Add to my library" writes into `lumen.account.library.v1` through the account adapter
(see `docs/account.md`) and calls `sync.markLocalChange()`.

## Live room protocol and timing

- Transport: `{ send(event, payload), onMessage(cb), close() }`. Messages: `state` (host → guests,
  2 s heartbeat and on every change), `hello` (guest joins), `bye` (guest leaves), `end` (host leaves).
- The host's player is the clock. `state` carries `{ hostId, hostName, track, positionMs, playing }`.
- Guests extrapolate from **receipt time** (`positionMs + (now - receivedAt)` while playing), so
  device clock skew does not matter; network latency (half a round trip) is ignored.
- Drift tolerance: 1200 ms. A guest seeks when drift is larger, both when a state message arrives
  and on a 500 ms tick. `corrections` counts how often the guest was pulled back.
- Room state is not stored. When the host leaves, guests receive `end`, pause and see "The host ended the room". Anyone with the room code can join; there is no room moderation and no persistent history.
- Room codes: 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`.

## Supabase SQL (run once in the SQL editor)

All tables live in `public` with RLS on. Clients use the anon key plus the user's access token.

```sql
-- 66 profiles (public read, owner writes)
create table if not exists public.lumen_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  handle text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 1 and 40),
  bio text not null default '' check (char_length(bio) <= 120),
  accent text not null default 'violet',
  share_activity boolean not null default false,
  share_taste boolean not null default false,
  updated_at timestamptz not null default now()
);
alter table public.lumen_profiles enable row level security;
create policy "profiles readable" on public.lumen_profiles for select using (true);
create policy "profile insert own" on public.lumen_profiles for insert to authenticated with check (auth.uid() = id);
create policy "profile update own" on public.lumen_profiles for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

-- 67 follows (one-way, owner-only visibility after insert)
create table if not exists public.lumen_follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
alter table public.lumen_follows enable row level security;
create policy "follows read own" on public.lumen_follows for select to authenticated using (follower_id = auth.uid());
create policy "follows insert own" on public.lumen_follows for insert to authenticated with check (follower_id = auth.uid());
create policy "follows delete own" on public.lumen_follows for delete to authenticated using (follower_id = auth.uid());

-- 68 last shared track (readable only by followers when the profile shares)
create table if not exists public.lumen_activity (
  user_id uuid primary key references auth.users(id) on delete cascade,
  track jsonb not null,
  played_at timestamptz not null default now()
);
alter table public.lumen_activity enable row level security;
create policy "activity read own or followed and shared" on public.lumen_activity
  for select to authenticated using (
    user_id = auth.uid()
    or (
      exists (
        select 1 from public.lumen_follows f
        where f.follower_id = auth.uid() and f.followee_id = lumen_activity.user_id
      )
      and exists (
        select 1 from public.lumen_profiles p
        where p.id = lumen_activity.user_id and p.share_activity = true
      )
    )
  );
create policy "activity insert own when sharing" on public.lumen_activity
  for insert to authenticated with check (
    user_id = auth.uid()
    and exists (select 1 from public.lumen_profiles p where p.id = auth.uid() and p.share_activity = true)
  );
create policy "activity update own when sharing" on public.lumen_activity
  for update to authenticated
  using (user_id = auth.uid())
  with check (
    user_id = auth.uid()
    and exists (select 1 from public.lumen_profiles p where p.id = auth.uid() and p.share_activity = true)
  );
create policy "activity delete own" on public.lumen_activity for delete to authenticated using (user_id = auth.uid());

-- 69 shared playlists (link-only; anyone with the share id can read a live one)
create table if not exists public.lumen_playlists (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  owner_name text not null default '',
  title text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 200),
  track_ids jsonb not null default '[]'::jsonb,
  share_id text not null unique,
  visibility text not null default 'link' check (visibility in ('link')),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
alter table public.lumen_playlists enable row level security;
create policy "playlists read live or own" on public.lumen_playlists
  for select using (deleted = false or owner_id = auth.uid());
create policy "playlists insert own" on public.lumen_playlists
  for insert to authenticated with check (owner_id = auth.uid());
create policy "playlists update own" on public.lumen_playlists
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy "playlists delete own" on public.lumen_playlists for delete to authenticated using (owner_id = auth.uid());

-- 73 taste summary (visible to followers only when the profile shares taste)
create table if not exists public.lumen_taste (
  user_id uuid primary key references auth.users(id) on delete cascade,
  summary jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.lumen_taste enable row level security;
create policy "taste read own or followed and shared" on public.lumen_taste
  for select to authenticated using (
    user_id = auth.uid()
    or (
      exists (
        select 1 from public.lumen_follows f
        where f.follower_id = auth.uid() and f.followee_id = lumen_taste.user_id
      )
      and exists (
        select 1 from public.lumen_profiles p
        where p.id = lumen_taste.user_id and p.share_taste = true
      )
    )
  );
create policy "taste insert own" on public.lumen_taste
  for insert to authenticated with check (user_id = auth.uid());
create policy "taste update own" on public.lumen_taste
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- 71 comments (public read of visible rows, signed-in write, author delete, moderator status)
create table if not exists public.lumen_comments (
  id uuid primary key,
  target_type text not null check (target_type in ('track', 'playlist')),
  target_id text not null check (char_length(target_id) between 1 and 120),
  author_id uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(author_name) between 1 and 40),
  body text not null check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  status text not null default 'visible' check (status in ('visible', 'hidden', 'removed'))
);
alter table public.lumen_comments enable row level security;
create policy "comments read visible" on public.lumen_comments for select using (status = 'visible');
create policy "comments insert own" on public.lumen_comments
  for insert to authenticated with check (author_id = auth.uid() and status = 'visible');
create policy "comments delete own" on public.lumen_comments
  for delete to authenticated using (author_id = auth.uid());

-- Reports: write-only for clients; read them in the Supabase dashboard (service role / SQL editor).
create table if not exists public.lumen_comment_reports (
  comment_id uuid not null references public.lumen_comments(id) on delete cascade,
  reporter_id uuid not null references auth.users(id) on delete cascade,
  reason text not null default '' check (char_length(reason) <= 200),
  created_at timestamptz not null default now(),
  primary key (comment_id, reporter_id)
);
alter table public.lumen_comment_reports enable row level security;
create policy "reports insert own" on public.lumen_comment_reports
  for insert to authenticated with check (reporter_id = auth.uid());

-- Server-side rate limit for comments (the client limit can be bypassed):
create or replace function public.lumen_comment_rate_limit()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.lumen_comments
      where author_id = new.author_id and created_at > now() - interval '1 minute') >= 5 then
    raise exception 'rate-limited' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists lumen_comment_rate_limit on public.lumen_comments;
create trigger lumen_comment_rate_limit
  before insert on public.lumen_comments
  for each row execute function public.lumen_comment_rate_limit();
```

Moderation process (honest and manual for now): reports land in `lumen_comment_reports`; the
owner (SQL editor / service role) hides a comment with
`update public.lumen_comments set status = 'hidden' where id = '…';` and authors can delete
their own. There is no automatic content filter and no moderator screen.

### Realtime (live rooms)

- Enable Realtime for the project; rooms use the broadcast channel topic `realtime:room:<CODE>`
  (public channel, `broadcast.self = false`). No table or RLS is involved, so the code is the only
  gate. The client sends `access_token` in the join payload, which is harmless for a public channel.
- The Supabase transport in `core/transports.js` and the Phoenix-protocol client in
  `account/core/supabase.js` were written from the protocol docs and tested against a fake
  WebSocket. **They have not been run against a live Supabase project.**

## Browser check for this area

Done in the cloud browser on the demo page at 390 px and at 1280 px (Chromium; not Safari):

- Guest screen renders with no console errors and no sideways scroll (`scrollWidth == clientWidth` at 375 css px in a 390 px viewport).
- Sign up (demo auth) → "Signed in", sync "Synced"; sign out keeps local data (unit-tested).
- Profile save, demo friend, search, follow, sharing switch, demo play → friend feed in a second tab shows the track, artist, licence and "Playing now".
- Two tabs: alice hosts a room and plays; bob joins with the room code and follows the same track and position; alice sees 2 people in the room.
- Bob posts a comment; alice refreshes and sees it with a Report button (no Delete); bob's comment exists once.
- Alice turns on the private session → her shared track disappears from bob's feed; the demo player reports "Private session is on".
- Explicit filter "Hide explicit tracks" removes the flagged track from the demo player list.
- Language switch to German changes headings and bottom navigation with no console errors and no sideways scroll.
- Story card preview image loads; "Save image"/"Share" buttons appear.
- Desktop (1280 px): two-column card grid, no sideways scroll.

Screenshots: `src/features/account/demo/screenshots/` (`friends-390.png`, `friends-feed-390.png`,
`friends-bob-390.png`, `live-guest-390.png`, `together-390.png`, `together-live-390.png`,
`friends-desktop.png`, `together-desktop.png`, `account-*.png`).

## Unproven / not built

- **Live Supabase backend**: all Supabase queries, RLS policies, Realtime channels and the GoTrue flows were tested only against fakes. Run the SQL and test with a real project.
- **Moderation**: only author delete, a `status` column, a write-only reports table and a manual SQL process. No automated filter, no queue UI, no moderator role. Until someone reviews reports, reported comments stay visible.
- **Comments live updates**: no Realtime subscription for new comments; the user refreshes (the local demo updates after posting and via refresh).
- **Real iPhone Safari**: not tested. Web Share with files, `navigator.canShare`, story PNG rendering from SVG and `backdrop-filter` are the main risks.
- **Live room audio sync**: the module syncs a player adapter; real audible drift depends on the shell's audio engine and network latency. Latency is not compensated.
- **Room privacy/moderation**: anyone with the 8-character code can join; there is no kick, ban, or report in rooms.
- **Blocking users / private profiles**: not built. Every saved profile is searchable; sharing switches only gate activity and taste.
- **Taste match across real devices**: computed client-side from shared summaries; covered by unit tests, not yet with real Supabase reads.
- **Playlist link previews** (Open Graph tags for iMessage/WhatsApp) are a shell/HTML concern and not built here.
- **Notification delivery** for follows/comments/live invites is not built (preferences only, see `docs/account.md`).
- **Following while signed out on Supabase**: the follow button will show the "Sign in to search and follow people" message because RLS requires a user; the local demo backend allows it for guests.

## What the owner must provide

1. Supabase project URL and **anon** key only (never a service key in client code or the repo). Put them where the shell reads its config and pass `{ supabase: { url, anonKey } }` to `createAccountArea`.
2. Run all SQL above (`lumen_profiles`, `lumen_follows`, `lumen_activity`, `lumen_playlists`, `lumen_taste`, `lumen_comments`, `lumen_comment_reports`, the rate-limit trigger) and the `lumen_user_library` table from `docs/account.md`.
3. Enable Realtime and decide whether live rooms stay on public broadcast channels (code-as-key) or need a signed-in edge function for private rooms.
4. A moderation owner/process: who reads `lumen_comment_reports`, and how fast comments are hidden. Moderation of comments and live rooms is a policy and staffing decision, not something the client can guarantee.
5. A core-shell change (not owned by this chat): add routes for the account, friends and together screens; route `#/playlist/…` and `#/story/track/…`; call the playback bridge on track start and `syncWithPrivacy` on the private switch; pass the catalog and the real player adapter to the Together view; load `social.css` and `account.css` (or map `--lm-*` to the shell tokens).
