# Lumen — account and device area (features 99–105)

Owner: area chat "social and account".
Paths: `src/features/account/`, `tests/account/`, `docs/account.md`, plus the shared demo in
`src/features/account/demo/` (the demo also mounts the social views).

What this area does:

| # | Feature | Status |
|---|---------|--------|
| 99 | Sign up and login | Built with email + password. Backend is Supabase GoTrue (anon key). Without a Supabase config the app uses a local demo auth that stays in this browser. |
| 100 | Guest mode | Default. Playback never reads account state. |
| 101 | Sync across devices | Built: local-first merge of the shell library's playlists, liked songs, tombstones and preferences. The shell passes a real-library adapter; local demo sync is tested in the browser. Degrades to local-only when signed out, offline or on error. Real Supabase remote is untested. |
| 102 | Notification settings | Preference switches saved per device and synced as preferences. Next to the switches the UI says plainly that notifications on iPhone only work after the app is added to the home screen and permission is given, and that no delivery is promised. Browser permission helper. Push delivery is NOT built (needs a server). |
| 103 | Multiple languages | English and German strings for the whole area (`MESSAGES`), `Intl` relative dates, live locale switch. |
| 104 | Private session | Switch. Stops friend sharing and taste tracking. Playback still works. |
| 105 | Explicit content filter | `all` (default) and `clean`. Metadata only (`explicit: true` or `contentRating: 'explicit'`). Tracks without a label stay visible. |

## Files

```
src/features/account/
  index.js                 public exports + createAccountArea()
  core/storage.js          STORAGE_KEYS, readJson/writeJson, safeStorage, createMemoryStorage
  core/supabase.js         tiny Supabase REST + GoTrue + Realtime client (anon key only)
  core/auth.js             createSupabaseAuth(), createDemoAuth(), normalizeSession()
  core/account.js          createAccountService()  (99, 100, 102–105)
  core/sync.js             mergeSnapshots(), createSyncEngine(), adapters, remotes (101)
  core/settings.js         defaults, sanitizeSettings(), canShareActivity(), permission helpers
  core/explicit.js         trackIsExplicit(), isTrackAllowed(), filterTracks()
  core/i18n.js             MESSAGES (en/de), createI18n(), formatRelative(), formatDateTime()
  core/emitter.js          createEmitter()
  ui/dom.js                escapeHtml, icon (drawn SVG), replaceHtml, switchButton, copyText
  ui/account-view.js       createAccountView(ctx) — settings screen
  ui/account.css           liquid glass base and controls (class prefix .lm-)
  demo/index.html|demo.js|demo.css   standalone demo page
  tsconfig.json            typecheck config for account + social
```

## What the shell must do (integration)

```js
import { createAccountArea, filterTracks } from './src/features/account/index.js';
// only if you want the built-in screen:
import { createAccountView } from './src/features/account/index.js';

const area = createAccountArea({
  storage: localStorage,            // optional; safeStorage() is used when omitted
  sessionStorage: localStorage,     // or sessionStorage if you want one session per tab
  // Public-safe config only. Omit it to run with the local demo auth + local demo remote.
  supabase: window.LUMEN_SUPABASE,  // { url: 'https://<ref>.supabase.co', anonKey: '<anon key>' }
});
await area.account.init();          // restores a saved session if present; otherwise guest
// You may mount the settings view anywhere:
// const view = createAccountView({ area }); view.mount(element);  // view.destroy() on unmount
```

Rules for the shell:

1. **Never gate playback on the account.** `area.account.getState().isGuest` is `true` until a user signs in. Guest mode is the normal state.
2. **Apply the explicit filter** to every track list you render:
   `const mode = area.account.getSettings().explicitFilter; const visible = filterTracks(tracks, mode);`
   Call it again when `account.onChange` fires (the setting can change at any time). For a single track use `isTrackAllowed(track, mode)`.
3. **The shell library is the source of truth for sync.** Pass an adapter that reads and writes the shell library, not a second localStorage snapshot. The shell does this in `src/lib/sync-adapter.ts`: `createShellLibraryAdapter()` builds `{ playlists, favorites, preferences }` from the real IndexedDB library (manual playlists incl. bin tombstones, liked tracks, removal tombstones) and applies a merged snapshot back into the library. After a local edit the shell calls `area.sync.markLocalChange()` only while signed in; while signed out nothing is written to the library and everything stays on the device. `adapter.write` may return a Promise; the sync engine awaits it before pushing. Default key `lumen.account.library.v1` is kept only for standalone module demos/tests:
   ```js
   const snapshot = area.adapter.read();
   snapshot.playlists.push({ id, title, trackIds, updatedAt: Date.now(), deleted: false });
   snapshot.updatedAt = Date.now();
   await area.adapter.write(snapshot);
   area.sync.markLocalChange();       // schedules a sync in ~800 ms when signed in; no-op for guests
   ```
   Delete a playlist by setting `deleted: true` and a new `updatedAt` (tombstone). Never remove the record: a sync would bring it back from another device.
4. **On language change** the area updates its own i18n store and fires `i18n.onLocaleChange(locale)`. Set `document.documentElement.lang = locale`. Use `area.i18n.t(key, vars)` for strings that come from this area.
5. **Private session hooks** (social area): when `state.settings.privateSession` turns on, call `social.activity.syncWithPrivacy(true)` (it removes the shared "last played" track). `createPlaybackBridge()` in the social area already skips sharing and taste recording while private. Playback must keep working.
6. **Notifications**: the switches only store preferences. Next to them the account view states in English and German that notifications on iPhone only work after the app is added to the home screen and notification permission is given, and that Lumen does not promise delivery because no push server is connected. Call `requestNotificationPermission()` from a click if you want the browser permission; real delivery needs a push server, which is not part of this work.
7. **Design tokens / glass**: `account.css` is self-contained with `--lm-*` variables and a dark glass recipe. Load it (or copy its rules into the shell's glass recipe) and keep `class="lm-area"` on a wrapper so the variables apply. If the shell defines its own tokens, override `--lm-text`, `--lm-text-soft`, `--lm-accent`, `--lm-accent-strong` on `.lm-area`.

### Exact API — `area` (from `createAccountArea(options)`)

`options`: `{ storage?, sessionStorage?, supabase?: { url, anonKey }, auth?, remote?, adapter?, online?: () => boolean, now?: () => number, fetchImpl?, autoSync?: boolean }`

| Member | Meaning |
|--------|---------|
| `area.account.init()` | Restore session (refreshes when expired), load settings. Returns state. |
| `area.account.getState()` | `{ mode: 'guest' \| 'account', isGuest, user: { id, email } \| null, settings, profile: { displayName }, demo: boolean, sync: { state, reason, lastSyncAt, pending } }` |
| `area.account.onChange(fn)` | Fires on sign in, sign out, profile, settings and sync status changes. Returns unsubscribe. |
| `area.account.signUp(email, password)` | `{ needsConfirmation: boolean }`. Throws `AccountError` with `code`: `invalid-email`, `weak-password`, `email-taken`, `unavailable`. |
| `area.account.signIn(email, password)` | Throws `AccountError` (`invalid-credentials`, …). Runs a sync after sign-in. |
| `area.account.signOut()` | Clears the session only. Local library, settings and profile stay. |
| `area.account.updateProfile({ displayName })` | Trimmed to 40 chars. |
| `area.account.updateSettings(patch)` | `{ language?, explicitFilter?, privateSession?, notifications?: Partial<NotificationPrefs> }`. Unknown keys are dropped. Marks the library snapshot as changed and schedules a sync. |
| `area.account.syncNow()` | Force a sync; adopts newer remote preferences. Returns the sync status. |
| `area.account.getSession()` | `{ userId, accessToken } \| null` (may be expired; prefer `getAccessToken()`). |
| `area.account.getAccessToken()` | Refreshes when fewer than 60 s remain. Returns `string \| null`. |
| `area.account.isGuest() / isSignedIn() / isPrivateSession()` | Booleans. |
| `area.account.getSettings() / getProfile()` | Current records. |
| `area.account.notifyChange()` | Re-emits the current state (used by the wiring factory). |
| `area.sync.markLocalChange()` | Tell the sync engine that local data changed. |
| `area.sync.sync()` / `area.sync.getStatus()` | Run a sync now / read the last status. |
| `area.adapter.read() / write(snapshot)` | Local library snapshot (default key `lumen.account.library.v1`). |
| `area.setLanguage('en' \| 'de')` | Shorthand for `account.updateSettings({ language })`. |
| `area.i18n` | `{ t(key, vars?), getLocale(), setLocale(locale), onLocaleChange(fn) }`. |
| `area.supabase` | The Supabase client, or `null` in local mode. Reuse it for Realtime (`createRealtime`). |
| `area.storage` | The device Storage in use (localStorage or memory fallback). |

Other exports used by the shell: `filterTracks`, `isTrackAllowed`, `trackIsExplicit`,
`DEFAULT_SETTINGS`, `NOTIFICATION_TYPES`, `canShareActivity`, `getNotificationPermission`,
`requestNotificationPermission`, `createAccountView`, `formatDateTime`, `formatRelative`,
`MESSAGES`, `LOCALES`, `STORAGE_KEYS`, `createI18n`, `createMemoryStorage`, `safeStorage`,
`createAccountService`, `createDemoAuth`, `createSupabaseAuth`, `createSupabaseClient`,
`createRealtime`, `createSyncEngine`, `createLibraryAdapter`, `createLocalRemote`,
`createSupabaseRemote`, `mergeSnapshots`, `sanitizeSnapshot`, `createEmptySnapshot`,
`assertPublicKey`, `decodeJwtPayload`, `SupabaseError`, `normalizeSession`, `toQuery`,
`AccountError`, `AuthError`, `isValidEmail`, `isValidPassword`, `sanitizeSettings`.

### Events

| Event | When | Payload |
|-------|------|---------|
| `area.account.onChange(fn)` | Sign in/out, settings, profile, sync status | state object (same shape as `getState()`) |
| `area.i18n.onLocaleChange(fn)` | Language changed | `'en' \| 'de'` |
| `sync.onStatus` (option on `createSyncEngine`) | Each sync state change | `{ state: 'local-only' \| 'syncing' \| 'synced' \| 'error', reason: 'guest' \| 'offline' \| 'network' \| null, lastSyncAt, pending }` |

### Storage keys (all prefixed `lumen.account.`)

| Key | Written by | Shape |
|-----|-----------|-------|
| `lumen.account.session` | account service (in `sessionStorage` option or device storage) | `{ accessToken, refreshToken, expiresAt, user: { id, email } }` |
| `lumen.account.settings` | account service | `{ settings: { language, explicitFilter, privateSession, notifications: { newFollower, comments, liveInvite, friendActivity } }, updatedAt }` |
| `lumen.account.profile.<userId>` / `lumen.account.profile.guest` | account service | `{ displayName }` |
| `lumen.account.library.v1` | default adapter for standalone demos/tests | `{ version: 1, playlists: [{ id, title, trackIds, updatedAt, deleted? }], favorites: [{ trackId, updatedAt, deleted? }], preferences: { value: Settings, updatedAt } \| null, updatedAt }` |
| `lumen.shell.sync.v1` | `src/lib/sync-adapter.ts` in the shell | `{ localToRemote, remoteToLocal, last: LibrarySnapshot }` mapping and last merged snapshot for the real shell library |
| `lumen.account.sync.meta` | sync engine | `{ lastSyncAt }` |
| `lumen.demo.accounts` | demo auth only | map of demo accounts with password hashes (NOT secure; demo only) |
| `lumen.demo.remote.library.<userId>` | local demo remote only | last pushed snapshot |

## Sync rules

- **Pull → merge → write local → push.** The local snapshot is read *after* the pull, so a change made during the pull is kept.
- **Merge** is per item by `updatedAt`; the newer change wins. Items that exist on only one side are kept. Tombstones travel like items. Preferences use their own `updatedAt`; after a sync the account adopts remote preferences only when they are newer than the local ones.
- **Local data is never deleted by a sync.** On a network error the status becomes `error` with `pending: true` and local data is untouched.
- **Guest or offline** → status `local-only`, no remote calls.
- **Push payload** is the merged snapshot; the server stores it as one JSON row per user.

### Sync SQL (Supabase, run once)

```sql
create table if not exists public.lumen_user_library (
  user_id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.lumen_user_library enable row level security;

create policy "library: owner reads" on public.lumen_user_library
  for select to authenticated using (auth.uid() = user_id);
create policy "library: owner inserts" on public.lumen_user_library
  for insert to authenticated with check (auth.uid() = user_id);
create policy "library: owner updates" on public.lumen_user_library
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "library: owner deletes" on public.lumen_user_library
  for delete to authenticated using (auth.uid() = user_id);
```

## Supabase setup and safety

- Use only the project URL and the **anon** (public) key on the client. `createSupabaseClient` and `assertPublicKey` refuse `sb_secret_…` keys and any JWT whose `role` is not `anon`.
- GoTrue endpoints used: `/auth/v1/signup`, `/auth/v1/token?grant_type=password`, `/auth/v1/token?grant_type=refresh_token`, `/auth/v1/logout`, `/auth/v1/user`.
- If "Confirm email" is on, `signUp` returns `needsConfirmation: true` and the UI shows "Check your email…".
- Access tokens are refreshed when less than 60 s remain.
- The demo page reads `window.LUMEN_SUPABASE = { url, anonKey }` when present; otherwise it uses the local demo auth and local demo remote.

## Demo and checks

```bash
# demo page (serve the repo root, then open:)
#   /src/features/account/demo/index.html
python3 -m http.server 3001 --bind 0.0.0.0

# unit tests (Node 24, no install needed)
node --test "tests/account/*.test.js" "tests/social/*.test.js"

# typecheck (TypeScript 5.9, no emit)
npx -y typescript@5 tsc -p src/features/account/tsconfig.json
```

The demo has three tabs: Account, Friends, Together. Without a Supabase config the session
lives in `sessionStorage`, so two browser tabs can be two different people (for example
alice@example.com and bob@example.com) and the local demo backend is shared between them.

## Screenshots from the browser check

- `src/features/account/demo/screenshots/account-390.png` — guest account screen, 390 px
- `src/features/account/demo/screenshots/account-signed-in-390.png` — after sign-up, sync "Synced"
- `src/features/account/demo/screenshots/account-de-390.png` — German strings, private session on
- `src/features/account/demo/screenshots/account-desktop.png` — desktop layout

## Unproven / not built

- **Real Supabase sign-in, e-mail confirmation, token refresh and logout** were not run against a live project. They were tested against a fake `fetch` and fake `WebSocket` only.
- **Real iPhone Safari**: not tested. Open risks: `backdrop-filter` performance on long pages, `sessionStorage` behaviour when iOS restores tabs, and Web Share with files (only tested with a stub navigator).
- **Push notifications** are not delivered; only preferences and the browser permission helper exist.
- **Password reset / change e-mail / delete account** screens are not built (GoTrue endpoints exist, UI does not).
- **Account data export or deletion** is not built; the SQL above allows delete via the owner policy.
- **Settings sync conflicts**: the whole settings object is last-write-wins, so two devices changing different switches at the same time keep only the newer object.
- **Sync while editing**: the sync engine is not run automatically on network reconnect; the shell can call `area.account.syncNow()` on the `online` event.
- **Real Supabase sync**: cross-device merge of shell playlists and liked songs is verified in the browser with the local demo auth/remote and two separate browser contexts, not against a live Supabase project.

## What the owner must provide

1. A Supabase project URL and its **anon** key (saved as a project secret for deploy, and passed to `createAccountArea({ supabase })` or `window.LUMEN_SUPABASE`).
2. Run the `lumen_user_library` SQL above (and the tables in `docs/social.md`).
3. Auth settings: enable Email provider; decide whether "Confirm email" is on; set the Site URL and redirect URLs to the deployed Lumen domain.
4. A push server (or a Supabase Edge Function + VAPID keys) if notification delivery is wanted; iOS Web Push needs the PWA installed to the home screen.
5. A core-shell change (this chat does not own core files): mount the account view or call the API from the shell's settings route, load `account.css` (or map `--lm-*` to core tokens), and route the demo-free URLs that the social area links to.
