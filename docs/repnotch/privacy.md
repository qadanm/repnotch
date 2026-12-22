# Privacy, data locations and deletion

Repnotch is self-hosted and local-first. It has no analytics, advertising,
tracking pixels, billing, remote fonts or third-party telemetry. The public
GitHub Pages demo is a separate static walkthrough with synthetic in-memory
data; it is not connected to any account or server.

## What is stored, and where

| Data                                                                                                                                                                 | Location                                                                                    | Notes                                                                                                                                                                      |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account, email, display name, password hash, settings, theme/unit choice                                                                                             | Your PostgreSQL database                                                                    | Password hashed with bcrypt; session in an httpOnly, signed cookie.                                                                                                        |
| Exercises, programs, workouts, sessions, sets, machine setup (`seatPosition`, `setupNotes`, `stepKg`, `weightOptions`, machine key), measurements, bodyweight, goals | Your PostgreSQL database                                                                    | Exported/restored through the JSON backup endpoint.                                                                                                                        |
| Active Machine Day draft (`machineDrafts`), pending operations/outbox (`machineOutbox`), device-local machine photos (`machinePhotos`)                               | Browser IndexedDB `GymCoachDB` on the device                                                | Account-scoped by user id; not uploaded automatically except when a finished workout/walk/setup operation is synced. **Photos are never uploaded or included in backups.** |
| Legacy starter draft                                                                                                                                                 | `localStorage` key for the prototype, migrated once into IndexedDB and removed after commit | No new data is written there.                                                                                                                                              |
| PWA caches (`pages`, `api-get`, `static-assets`, Workbox precache)                                                                                                   | Browser CacheStorage on the device                                                          | Per-user caches are purged on login/logout; retired exercise media caches are purged on app load.                                                                          |
| Uploaded gym-equipment images (optional, upstream Settings/MCP feature)                                                                                              | Server `uploads` volume / database                                                          | Separate from machine photos; only if the user uploads one there.                                                                                                          |
| Server logs                                                                                                                                                          | Your host                                                                                   | Standard request/error logs; do not enable verbose body logging on a shared host. Request bodies are never logged by Repnotch.                                             |

## Local-first behaviour

- Sets are saved on the device first (IndexedDB draft/outbox) before any
  network request. The UI only shows a saved state after the durable write.
- A failed request keeps the immutable operation and typed inputs; retries use
  the same operation UUID and timestamps so the server stores one record.
- Signing in as another account never reads or sends the previous account's
  draft, outbox or photos; requests carry an `x-account` guard checked against
  the session cookie.
- Device-local photos are resized, stripped of metadata, stored as JPEG bytes,
  and shown from blob URLs that are revoked when no longer needed. They never
  leave the phone unless the user shares the screen/photo separately.

## Optional network boundaries

- **AI coach/chat**: only used if you configure a provider key (Anthropic,
  OpenRouter, OpenAI-compatible or Codex-LB). Then the relevant training
  context is sent to that provider under its terms. With no key the app runs
  as a plain tracker; `LLM_PROVIDER=demo` is a canned offline test/demo mode.
- **MCP**: disabled until you create a token in Settings; token scopes limit
  read/write access.
- **Apple Health**: export.zip/xml is parsed in the browser; only parsed
  workout/body-mass summaries needed for preview/import are sent to your own
  server. No HealthKit or background access exists in a web app.
- **Wikimedia Commons link**: an ordinary outbound link in the exercise viewer
  that opens only when you click it. No image is fetched automatically.
- **Exercise media**: no shared upstream exercise frames are downloaded,
  precached or displayed.

## Deleting data

- **Machine Day draft**: discard it in the tracker or finish it as a partial
  workout. Discarding removes the draft from IndexedDB on that device.
- **Pending offline operations**: use Discard on an action-required item or
  clear site data for the origin. Queued/saved items are local; saved items
  are pruned automatically after the retention window.
- **Machine photos**: "Remove photo" in machine setup deletes that photo from
  IndexedDB on the device.
- **Account and server data**: delete individual sessions, measurements,
  goals, photos and other records from the existing History/Progress/Settings
  screens. There is no self-service "delete my account" button in the
  inherited app: a self-host operator deletes the account row (and its
  cascade-related rows) in PostgreSQL, or replaces the account's data through
  `/api/backup` restore. Export a JSON backup first if you may want it later.
- **Clearing browser storage / uninstalling the PWA** removes this device's
  IndexedDB draft, outbox (including unsynced work), photos and caches. Synced
  history stays on the server. Worker/service-worker caches are origin-wide,
  so clearing site data also removes offline pages.
- **Hosting the app yourself**: you control the PostgreSQL volume and uploads
  volume. Deleting those volumes erases all server data; keep encrypted
  backups if you need recovery.

## Backup boundaries

The in-app JSON export (Settings → Export) and `pg_dump` cover server data,
including machine setup and machine identity as of backup version 19. They do
not include device-local IndexedDB drafts, outbox or photos. If you change
hostname or origin, IndexedDB data from the old origin is not visible to the
new one: finish/sync pending work and download any photos you need before
moving, then re-add local photos on the new origin. Keep the same origin/port
for upgrades when possible.

## Children and health data

Repnotch is a general fitness log, not a medical device, and makes no medical
promises. Do not enter data you are not authorised to store on your host.
Apple Health import is user-initiated and optional.

## Phase 3 additions

- **Account preferences** (`MachinePreference`): planned lifting weekdays, walk goal enabled/target in metres, lb/kg display, preferred variants/machines and starting order. They are account-side data, exported in backup v20, contain no secrets, and are never encoded into public URLs.
- **Local plan snapshot:** each new draft freezes only the preference fields that affect that draft (training days, walk goal, display unit) in its existing IndexedDB draft record; it never leaves the device.
- **Site and standalone demo:** the landing page at `/about/` and the demo at `/` load no cookies, analytics, external fonts or remote assets and submit no forms. The demo keeps all data in memory and resets on reload.
- **Optional native companion (if built):** pairing tokens/challenges are stored hashed on the server, device tokens in Keychain on the native device, and are never included in backups or logs. Only user-confirmed synthetic or personal Health events are sent to the paired self-hosted instance; no personal health data is part of this repository or its public demo. See [native.md](native.md) when present.
- **Progress:** the machine-progress queries read only the signed-in user's finished sessions and expose exact physical-machine history; they add no public profile, ranking, points or social feature.

## Phase 4 additions

- **API responses are private and uncached:** `/api/:path*` sends `Cache-Control: private, no-store`; the PWA service worker no longer runtime-caches API GET responses, leaving only the page shell and static assets in CacheStorage. After sign-out or an account switch, the open tab hides the previous account's workout until sign-in again.
- **Queue contents stay local:** immutable outbox rows (lift/walk/setup) and setup photos remain account-scoped in IndexedDB. Recovery export is user-initiated and contains only the pending operation. The server never receives a photo or draft.
- **Native protocol v2:** server keeps one random `ServerInstance` id (opaque, persisted, retained by database restores) and a random per-account `accountBinding` pseudonym; never an email. HealthKit sample identities are pseudonymous deterministic 64-hex `sampleKey` values per account/instance; raw HealthKit UUIDs are not stored server-side. Pairing challenges/codes and device tokens are stored only as hashes/suffixes. Samples carry only kind, source id, dates and optional imported session/bodyweight link and tombstone state.
- **Durable reviews:** `NativeHealthReview` rows keep only the minimal typed payload needed for an owner decision (walk times/distance, existing vs incoming body mass, linked record ids). Reviews are owner-only, protected by the browser session plus `x-account`, and never returned to a bearer token. Backups exclude native devices, challenges, receipts, samples, reviews, tokens and all hashes.
- **Watch mirror is ephemeral and sparse:** at most one snapshot per paired device, containing only an opaque session id, epoch/sequence, mode, progress counts (0–16), station label and optional absolute rest timestamp. No token, weight, reps, notes, photo or health value is stored or forwarded; it expires after 60 seconds and is deleted on disable/end/pagehide/leave/unmount, revoke and pairing rotation. The Watch never holds the bearer token.
- **Captures and video:** all screenshots, native Simulator capture and the walkthrough video use synthetic accounts (`@capture.invalid`), invented fixtures, a disposable database and a sanitized `TEST-ONLY` pairing placeholder. No real account, personal photo, health record, secret or private host appears. Raw screen recordings remain local; only the edited walkthrough MP4/SRT and curated screenshots are published.
- **Settings copy body:** profile save consumes the response body (connection hygiene) so the private/no-store header does not leave unread response bodies in Chromium/Playwright tooling.
