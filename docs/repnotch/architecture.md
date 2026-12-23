# Repnotch architecture

Repnotch is a self-hosted, local-first machine training log built on the
GymCoach codebase (Next.js App Router, TypeScript, Prisma, PostgreSQL,
next-intl and IndexedDB). It keeps the existing account system, history,
programs, coach/chat, exercises, progress and settings pages, and adds a
machine-focused Today screen and Machine Day circuit on top of the same
database and browser stores.

This document describes the inherited decisions and what Repnotch adds or
changes. Internal identifiers that predate Repnotch (database name
`GymCoachDB`, session cookies, service-worker cache names, `machines:` session
`importKey`, backup versions and routes such as `/api/import/gymcoach`) were
kept so existing installations, drafts, outboxes and backups keep working.

## Runtime shape

```text
Browser (iPhone-first PWA)                     Node.js (Next.js standalone)
┌───────────────────────────────────────┐      ┌──────────────────────────────┐
│ App Router pages + client components  │      │ Route handlers (/api/*)      │
│  / (Today)          /machines         │─────▶│  /api/auth/*  /api/backup    │
│  /history /progress /programs ...     │ HTTPS│  /api/machines               │
│ next-themes, next-intl, sonner        │      │  /api/machines/setup         │
│                                       │      │  /api/bodyweight, /measure.. │
│ IndexedDB "GymCoachDB" (Dexie v2)     │      │  /api/import/* (Apple Health)│
│  machineDrafts  machineOutbox         │      │  optional AI / MCP routes    │
│  machinePhotos  sync outbox (upstream)│      └──────────────┬───────────────┘
│ CacheStorage (Workbox) + sw.js        │                     │ Prisma 7 + pg
└───────────────────────────────────────┘                     ▼
                                                    PostgreSQL 16
                                                    (users, exercises, gyms,
                                                     gymEquipment, sessions,
                                                     sets, measurements, ...)
```

- **Server rendering** (`app/(app)/page.tsx`, `app/(app)/machines/page.tsx`):
  requires the existing session, reads a bounded snapshot through
  `lib/machines-server.ts`, and hands it to small client controllers.
- **Machine Day client** (`app/(app)/machines/tracker.tsx`): owns the active
  draft, rest timer, outbox flush, photo blob URLs, setup form and weekly
  progress. Pure transitions live in `lib/machines-state.ts`, persistence in
  `lib/machines-store.ts`, outbox HTTP classification in `lib/machines-sync.ts`.
- **Domain rules** (`lib/machines.ts`): eight stations with standard and
  alternative variants, two sets each (16 total), validation, unit conversion,
  local Monday–Sunday week summary, walk timestamp resolution and canonical
  payload/fingerprint helpers.
- **Shared selector rules** (`lib/machines-decisions.mjs`): one dependency-free
  implementation of `nextPin`, `defer`, `isComplete` and `restLeft`, used by
  the standalone walkthrough and imported by `lib/machines-proposal.ts`, the
  typed production adapter. `repnotch/engineering/decisions.mjs` re-exports the
  same module so the walkthrough's Node tests exercise the production rule.
- **Exercise viewer** (`components/exercises/exercise-media-dialog.tsx`):
  renders a neutral equipment glyph and original setup notes. No shared
  upstream exercise photos are distributed (see below).
- **Brand shell** (`components/shared/app-header.tsx`,
  `components/shared/nav-links.tsx`, `components/shared/repnotch-logo.tsx`,
  `components/shared/today-machine-actions.tsx`): Repnotch wordmark, calm
  navigation, a quieter circuit header with an Exit link, and the Today primary
  action. The palette lives in `app/globals.css` as HSL tokens; Space Grotesk
  Bold is bundled locally through `next/font/local`.

## Machine identity and setup

- **Exercise variants** carry `Exercise.machineKey = '<station>:<variant>'`.
  A legacy exercise named by the starter prototype is adopted only when the
  station/variant identity is missing, never by a translated display name alone.
- **Physical machines** are `GymEquipment` rows with
  `machineKey = '<station>:<variant>:<machineNumber>'`, unique per gym, plus
  `machineStation`, `machineVariant`, `machineNumber`, `seatPosition`,
  `setupNotes`, `stepKg` and `weightOptions` (canonical kilograms). An empty
  machine number is one stable unassigned slot per gym/account; numbering
  ("1", "2", ...) selects a second physical unit independently, with its own
  setup and history. Display-name matches are never adopted automatically.
- **Server writes** happen inside one transaction with a per-account advisory
  lock (`lockMachineUser`) and idempotent `Session.importKey =
'machines:<uuid>'` plus `importFingerprint` (SHA-256 of the canonical
  payload). Identical retries return the original session id; the same key with
  different content returns HTTP 409.
- **Pins**: the setup form accepts an optional list of actual stack pins in
  pounds. Non-finite, non-positive, out-of-range and duplicate pins are
  rejected by both client and server; valid pins are stored once in canonical
  kilograms and shown again in pounds. Entries are rejected, not silently
  deduplicated. Only the eight stack/cable machine stations use the ascending
  stack rule; assisted, band, counterweight, plate-loaded and bodyweight modes
  are intentionally outside it.
- **No invented stacks**: with no previous session on the exact physical
  machine the weight input is blank. With history but no configured pins, the
  prior load is shown and the input is editable; an explicitly configured
  manual "smallest increase" may be offered, but it is labelled as a manual
  step, never as a pin. With real pins, if the previous load is no longer on
  the stack the input is blank and the reason says the stack changed. Saving new
  pins recomputes the current suggestion immediately, so a weight that is no
  longer on the stack is never left prefilled.

## The selector heuristic

`nextPin(machine, stack, previous)` in `lib/machines-decisions.mjs`:

1. Ignore invalid/duplicate pin values and sort them. No previous comparable
   sets for this machine → `{ load: null, reason: 'new-machine' }`.
2. If the previous load is not a real pin → `{ load: null, reason:
'check-stack' }`.
3. Only exactly two work sets at the same load qualify. Every set must have an
   integer rep count of 12 or more and an explicit "at least 2 reps left"
   confirmation (`reserve === true`). Otherwise repeat the load (`repeat`).
4. The next higher real pin is offered only when it is at most 10% heavier.
   Otherwise repeat (`gap`); at the top pin repeat (`top`).
5. The suggestion is always editable through the stepper or direct numeric
   entry. Set two repeats set one's load and reps; it is never silently raised.

Warmups, drop sets, abandoned attempts and unrelated sessions are not part of
the `previous` history. The snapshot takes only the newest finished session per
physical machine and station, and a partial session (one set) is kept only so
the next visit repeats that load instead of inventing an increase. The manual
step fallback uses the same two-set/12-rep/effort rule and 10% cap.

## Interruptible circuit model

- One active draft per account (`machineDrafts`, keyed by `userId`) with a
  revision for optimistic concurrency and a short tab lease. Opening
  `/machines` resumes an unfinished draft; Today offers **Resume unfinished
  circuit** before any new start.
- Each station slot has a variant and machine number; logged sets record the
  station, variant, machine number, load, reps, effort flag and client
  timestamp. The plan order is data (`draft.order`), so deferring a station
  never rewrites history.
- **Do later** rotates the current incomplete station behind the remaining
  work, preserves its logged set and setup, and offers an inline **Undo**
  (restores order, current station and typed entry without touching sets or the
  rest deadline). A completed station is never rotated and the action is hidden
  when no other unfinished station can come forward.
- **Swap machine** (before set one only) switches variant and reloads only that
  variant's setup/history. After a set is logged, the reducer refuses to switch
  variant or machine number until the station's sets are undone.
- **Rest** is derived from an absolute deadline (`restEndsAt`) so suspending or
  backgrounding cannot drift a counting interval. The panel shows the upcoming
  station/set/setup, +30s, Skip and Return to set. At zero it announces
  readiness once in a live region and leaves Return/Undo/Log accessible; it
  never auto-logs a set.
- **Finish** freezes the finished draft's lift payload into one immutable
  outbox row and clears the draft. An early finish asks for confirmation and
  stores a partial session that stays out of the full-workout day count.

## Local persistence, sync and recovery

**Storage** (same IndexedDB database and schema as the completed Phase 1
implementation — Dexie database `GymCoachDB`, schema version 2, native IDB
version 20; no migration was needed for Repnotch):

| Store           | Key        | Contents                                  |
| --------------- | ---------- | ----------------------------------------- | -------------------------------------------------------------------------------------------- | ----------------- | ---------------------------------------------------------- |
| `machineDrafts` | `userId`   | active draft, revision, lease owner/until |
| `machineOutbox` | `${userId} | ${opId}`                                  | immutable serialized operation body, status, attempts, nextAttemptAt, claim lease, server id |
| `machinePhotos` | `${userId} | ${station}                                | ${variant}                                                                                   | ${machineNumber}` | JPEG bytes as `ArrayBuffer` + MIME type, device-local only |

A legacy localStorage draft from the starter prototype is migrated once into
the draft store and removed only after the IndexedDB transaction commits.
Photos are resized/re-encoded with metadata removed on a canvas, blob URLs are
revoked on cleanup, and an account switch never reads or sends another
account's records (`lib/signed-in-account` + account guard on every request).

**Normal sync**

```mermaid
sequenceDiagram
    participant U as Phone (IndexedDB)
    participant A as POST /api/machines
    participant D as PostgreSQL
    U->>U: Finish tap → freeze operation UUID + canonical body in machineOutbox
    U->>A: POST body (same UUID, client timestamps) + x-account header
    A->>A: Session cookie is the authority; x-account must match
    A->>D: transaction: lock user, insert Session/Sets/Equipment by machineKey
    D-->>A: committed session id
    A-->>U: 200 { id }
    U->>U: mark outbox row saved (or action-required); refresh snapshot
```

**Retry after a lost response or offline use**

```mermaid
sequenceDiagram
    participant U as Phone (IndexedDB)
    participant A as POST /api/machines
    participant D as PostgreSQL
    U->>A: POST frozen body (attempt 1)
    A->>D: transaction commits session
    D-->>A: session id
    A--xU: response lost / 503 / connection reset
    U->>U: keep row queued, attempts+1, exponential backoff
    Note over U: reload / reconnect / retry timer (same opId + byte-identical body)
    U->>A: POST same frozen body (attempt 2)
    A->>A: compute fingerprint; find existing importKey
    A-->>U: 200 original { id } — one database record
```

- **Classification** (`lib/machines-sync.ts`): 2xx saved; 401 / 4xx
  (except 408/429) action-required with Retry save + Discard; 408/429/5xx and
  network errors retry with bounded attempts and backoff; 403 keeps the row
  queued for the original account because the browser session switched.
- **Idempotency**: server compares SHA-256 canonical fingerprints. A changed
  payload on the same `machines:<uuid>` key is a visible 409, never an
  overwrite.
- **Two tabs**: every draft mutation checks the revision and tab lease; a
  stale tab gets a visible conflict banner with Reload latest instead of
  overwriting. Outbox claims use a per-tab id plus a per-page-instance id so a
  reloaded tab can recover its own abandoned in-flight claim immediately.
- **Setup edits** sync through the same outbox (`kind: 'setup'`); because setup
  operations are flushed before lifts and overlaid on the server snapshot, an
  offline setup change still applies its pins to the next workout.
- **Weekly summary**: local calendar dates Monday–Sunday, local-day bucketing
  from session timestamps, full days and partial days counted separately,
  walking goals via total distance with a 1 m tolerance (Apple Health rounds
  distances to whole metres), never rounding 0.99 mi up.
- **Walks**: distance, minutes and an editable local event date (`at` = now for
  today, local noon for a past day, future dates refused). Partial walks add up
  on the same day and delayed uploads keep their original timestamp.
- **Apple Health**: file import runs on device, preview is a dry run with
  record units and counts, confirmation imports in batches and deduplicates
  across imports, overlapping walking sessions are flagged and can be kept
  existing (skipped) or added separately; the tracker refreshes its snapshot
  after import. No HealthKit API or background sync is claimed.

## Media removal and distribution hygiene

The upstream snapshot vendored 164 frames from `free-exercise-db` under
`public/exercise-media/free-exercise-db`. The bundled README called them public
domain, but the source project distinguishes the exercise dataset from images
whose ownership is unresolved (issue #13). Repnotch blocks those frames:

- the files and the `scripts/sync-exercise-media.mjs` vendoring script are
  removed from this tree;
- `data/exercise-media.json` is a removal manifest with assetId, path, source,
  owner/license status, scope, evidence, SHA-256 digest, byte size, mapped
  names and review date for all 164 frames plus the two removed text files;
- `lib/exercise-media.ts` resolves no media; the viewer, catalog cards and
  session strip render original setup notes and a neutral equipment glyph,
  never an unrelated or broken image; the Wikimedia Commons search link opens
  only when the user clicks it;
- the service worker no longer precaches or runtime-caches `/exercise-media/`;
  `purgeRetiredExerciseMediaCache()` removes leftover `exercise-media` caches
  and Workbox expiration rows on the next page load without touching pending
  drafts or outbox items;
- CI and the checks inventory fail if any `public/exercise-media/free-exercise-db`
  frame reappears.

The removed blobs still exist in inherited Git history (upstream commit
`5e96fd3`). They were never rewritten or deleted from the existing fork. The
independent public repository is a clean reviewed export with fresh history;
see [provenance.md](provenance.md) for the commit mapping and tradeoff.

## Optional integrations and network boundaries

- **No tracking or analytics**, no remote fonts, no CDN dependency. Fonts and
  illustrations are served from the app itself.
- **AI coach/chat** is optional. Without an API key the self-host stack runs as
  a plain tracker; `LLM_PROVIDER=demo` returns canned responses for tests and
  demos. When configured, only the existing upstream AI provider receives the
  request data (Anthropic, OpenRouter, OpenAI-compatible or Codex-LB).
- **MCP** is optional and disabled unless a user creates a token; inherited
  MCP route names, scopes and token prefixes were kept for compatibility.
- **Apple Health** import is a user-initiated local file picker; no HealthKit
  or background access exists in a web app.
- **Private photos** never leave the device; the only server-side images are
  upstream's optional gym-equipment image upload (Settings/MCP), unchanged.

## Configuration identifiers kept for compatibility

| Identifier                | Value / path                                                                              | Why it is unchanged                                                                                                                           |
| ------------------------- | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| IndexedDB database        | `GymCoachDB` (Dexie v2)                                                                   | existing drafts/outbox/photos upgrade in place                                                                                                |
| Service-worker caches     | `workbox-precache*`, `static-assets` (legacy `pages`/`api-get`/`start-url` purged)        | old installs update; no authenticated HTML/API is cached by Phase 5                                                                           |
| Session import key prefix | `machines:<uuid>`                                                                         | idempotent server replay across upgrades                                                                                                      |
| Backup file version       | now 21 (was 20; 19 added machine fields; 18 before Phase 2)                               | v20 added account preferences; v21 adds physical identity/calendar/typed load/portable native provenance; older backups import, newer refused |
| Auth cookie / auth routes | existing GymCoach paths                                                                   | existing sessions and bookmarks                                                                                                               |
| Import routes             | `/api/import/gymcoach` etc.                                                               | historical format names and links kept                                                                                                        |
| localStorage/session keys | `gymcoach.*`, `gymcoach-machine-tab`, `repnotch.watchMirror.*`, `repnotch-logout-pending` | tab leases/reload guard survive; Phase 5 leases and fail-closed logout marker                                                                 |

## Phase 3 additions (implemented)

### Shell, navigation and read model

- `components/shared/app-shell.tsx` replaces the old horizontal header for
  signed-in pages: desktop named rail (`nav-links.tsx`), mobile brand bar and
  four bottom destinations (`Today / Train / History / More`), and a `/more`
  page listing Progress, Programs, Coach, Chat, Catalog, Settings, Training
  preferences and theme/language/logout. `/machines` is excluded from the
  standard shell; the tracker renders its own immersive chrome (Exit, count,
  Plan, 16-segment rail) while a draft exists, and a small brand bar + bottom
  tabs when idle.
- `lib/machines-read-model.mjs` is the shared pure contract for Today's primary
  action, sync status precedence and correction routing, re-exported by
  `repnotch/engineering/read-model.mjs` and tested by
  `repnotch/engineering/read-model.test.mjs`. `TodayDashboard`
  (`components/shared/today-dashboard.tsx`) adapts account-scoped Dexie live
  queries, snapshot week sessions and account preferences into that contract;
  it refreshes on focus, visibility, online and a 60-second clock, and calls
  the same guarded `startOrResumeMachineWorkout` as the tracker's idle Start.
- `components/shared/today-week.tsx` shows the week summary, planned lifting
  dots, recorded/partial marks, walk goal dots and today's ring with text
  labels (not colour alone).

### Active session and correction

- `StationCard` (`station-card.tsx`): one station, art/private photo, compact
  setup row + Details trigger, last-session line and concise pin/step reason,
  load/reps steppers, explicit effort select, disabled-log reason and primary
  Log button. `MachineDetailsSheet` (`machine-details.tsx`) edits identity
  (variant/machine label; locked after sets), setup notes, one progression mode
  (real pins / fixed increment / no rule; mutually exclusive payload fields) and
  a secondary collapsible private photo section.
- `RestTimer` (`rest-timer.tsx`) is now a focused rest mode replacing the
  station form: absolute deadline, dark clock, +30s, Ready early, up-next
  station/set/setup, one polite ready announcement, heading focus at zero and
  explicit Return; no auto-log and no input focus/keyboard.
- `PlanSheet` and `RecordedSetsSheet` (`session-sheets.tsx`) show the draft's
  real order and every unsubmitted set. Editing uses `EDIT_SET` keyed by
  `localId`; the controller verifies the displayed original values, applies
  through `mutateDraft` at the latest revision/lease, and never changes the
  current entry, rest deadline, order or equipment. Conflicts leave a reload
  banner instead of overwriting.
- `SyncStatusBar` / `SyncSheet` (`sync-status.tsx`) consolidate status into one
  region: action-required > pending/queued > syncing > saved notice. The sheet
  shows operation IDs, retry, `GET /api/machines/receipt` check (which settles
  the local row via `confirmOutboxOp` only when the owner receipt exists),
  download of a JSON recovery copy, saved-session edit links and a guarded
  discard only for action-required rows.
- Finished-history amendments (`PATCH /api/sets/[id]`) accept an optional
  `expected` token captured by `SessionEditor`; the server compares it under the
  existing session→set→goal lock order and returns 409 on stale content.
  Creation `importFingerprint` is never recomputed after an amendment.

### Preferences, units and progress

- `MachinePreference` (`prisma/migrations/20261221120000_add_machine_preferences`)
  stores versioned per-account plan/display defaults. Pure parsing/normalizing
  lives in `lib/machines-preferences.ts`; Prisma access in
  `lib/machines-preferences-server.ts`; `GET/PUT /api/machines/preferences`
  enforces strict validation. `/more/preferences` holds the explicit Apply form.
- `newDraftWithPlan` freezes `plan` (`trainingDays`, `walkGoalEnabled`,
  `walkGoalMeters`, `weightUnit`) and seeds `order`, `variants`, `machines` on a
  new draft. `normalize`/draft validation accept older drafts with no `plan`
  (they default to lb and keep their existing order). `lib/machines-start.ts`
  is the shared creation adapter for Today and idle Tracker.
- `lib/machines-units.ts` converts display load ↔ canonical pounds; entry,
  suggestions, recorded set list/edit, details pins/step, review and weekly
  loads render lb or kg while payloads/API/backup stay canonical.
- `lib/machines-progress-server.ts` reads only the owner's finished sessions'
  sets, resolves exact identity via `Exercise.machineKey` (legacy name alias
  fallback) + `GymEquipment` snapshot, groups by full key, converts kg→lb, and
  returns walking sets separately with manual/imported source. No cached
  aggregate exists: edits/deletes re-derive on next read.
- `ProgressByMachine` (`components/machines/progress-by-machine.tsx`) renders
  range filters (4/12 weeks/all), exact-machine selector (stable key visible),
  chart only when ≥2 distinct dates exist, exact table, and walking planned vs
  recorded by local date from preferences. The earlier bodyweight,
  measurements, photos, conditioning and dashboard sections remain below it.

### Equipment art and backup

- `public/repnotch/machines/` holds 16 original CC0 SVGs + `manifest.json`.
  `lib/machines-art.test.ts` validates all 8×2 mappings, exact files, static
  markup (no scripts/event handlers/external refs) and absence of removed
  `public/exercise-media`. `StationCard` renders the exact station+variant file
  (decorative alt because the localized name is adjacent; private photo takes
  precedence).
- Backup `VERSION = 20` adds `machinePreferences` to the export and import
  schema. Import validates it strictly before the transaction, deletes/recreates
  the row in the replacement transaction, leaves no row (defaults) for backups
  without the field (v1–v19), and still rejects `version > 20`. All prior
  integration assertions were updated from 19 to 20; a dedicated round-trip
  test covers prefs, legacy defaults, invalid rejection and newer rejection.

## Phase 4 additions (implemented)

- **Pure day projection** (`lib/machines-read-model.mjs`: `projectDay`, `mayCreateNewDraft`, `walkTotals`) is a side-effect-free contract shared by tests and the browser. `lib/machines-day.ts` adapts verified owner id, atomic IndexedDB draft/outbox rows and server week sessions into the projection. `startOrResumeDraft` enforces the unresolved-finish guard in the same IndexedDB transaction that reads `machineOutbox`; a stale tab pressing Start fails closed with `MachineStorageError('unresolved-finish')`.
- **Today composition:** `TodayDashboard` derives one primary agenda from verified owner + storage state + draft/outbox + confirmed sessions + preferences; queued/saved receipts, exact session view, pending finish, walk totals and week summary stay separate. `LogWalkDialog` writes an immutable walk operation locally before any network attempt. The PWA shell keeps React Query providers, IndexedDB `GymCoachDB`, the service worker (pages/static only) and backup compatibility.
- **Machine identity details:** Details form is keyed by `station:variant:machineNumber` so variant switches load that variant's setup; changing the machine label reloads the target unit's setup fields unless setup fields were already edited, and saving a changed label switches unit then queues the setup op for that unit. Unknown legacy rows go to a separate progress bucket and are excluded from previous-load suggestions.
- **API privacy boundary:** `lib/security-headers.cjs` adds `Cache-Control: private, no-store` for `/api/:path*`; `next.config.js` has no API runtime cache. `middleware.ts` lets exactly the cookie-less native bearer/pairing routes reach their own auth while keeping native management/reviews/mirror-write behind the browser session. `profile-section` consumes its PATCH body.
- **Native protocol v2:**
  - Additive models `ServerInstance`, `User.nativeAccountBinding`, `NativeDevice.deviceId/accountBinding/epoch`, `NativeHealthReceipt.protocolVersion/sampleKey/reviewId/instanceId`, `NativeHealthSample`, `NativeHealthReview`, `NativeWatchMirror` (migrations `20261222000000_phase4_native_integrity`, `20261222010000_phase4_watch_mirror`).
  - Ingest transaction lock order: `User FOR UPDATE` → `NativeDevice FOR UPDATE` → revalidate token hash/epoch/revoked → existing receipt → sample/review/domain writes; pairing rotation and revoke routes take the same locks. Apple Health XML/ZIP confirm batch and native ingest share the `User` lock; body mass goes through `mutateBodyweightHistory` inside the same transaction. Overlap query is bounded/indexed.
  - v2 events add strict contract validation and canonical fingerprint excluding deletion observation time; receipts/reviews are written atomically; review resolution is optimistic-revision + idempotency guarded with allowed actions per reason.
- **Watch mirror:** ephemeral `NativeWatchMirror` row with owner browser POST/DELETE and bearer GET/DELETE projection endpoints; monotonic session/epoch/seq (409 stale), 60s TTL; cleared on disable/end/pagehide/unmount/revoke/rotation. PWA sends from the active draft (station label, x/16, rest deadline) on changes + 20s heartbeat; phone bridge forwards via WCSession; watch target accepts only valid unexpired newer snapshots and has no writer path.
- **Swift companion:** protocol v2 models, Keychain credential with verified binding, SHA-256-checksummed partitioned manifests with explicit corrupt/unsupported/failed states and raw export/legacy quarantine, pre-read persisted preview/resume, bounded `HKAnchoredObjectQuery` pages (limit 100), fixed-start incremental anchors, frozen-window backfill, deterministic sample/operation identity, exact-receipt queue removal, and DEBUG-only pairing-link automation.

## Phase 5 additions (implemented)

### Physical identity and frozen context

- `lib/machines-identity.mjs` is the pure policy home for strict IANA local-day
  projection (`zonedDateKey`/`eventDate`), date-only vs measured interval
  overlap (`candidateOverlap`, ±2 min margin, manual-vs-manual allowed,
  captured manual zone fallback) and exact rational typed load (`typedLoad`
  with 1e10-scaled kg) + alias normalization (`normalizeAlias`, 1–60 chars).
- `MachineDraft` v2 keeps existing IndexedDB draft/revision/lease behavior and
  adds `{version:2, ownerContext:{ownerId,generation}, gymId, gymName,
unknownStations}` plus per-set `{equipmentId, equipmentLabel, load}` frozen
  from `GymEquipment.id` at logging time. v1 drafts remain valid.
- `loadMachineSnapshot(userId, now, reader, requestedGymId?)` creates the
  default gym for a brand-new account, includes `gyms` + `ownerGeneration`,
  filters archived setups, and only counts previous results whose session gym
  and physical equipment row match the selected gym + station/variant key.
  `GET /api/machines/snapshot?gymId=` is owner-only, no-store, and lets a
  resumed frozen draft load its original gym after the user switches the active
  gym for the next workout.
- v2 `POST /api/machines` verifies owner lock/generation, gym ownership,
  per-station single physical equipment, station/variant/number compatibility,
  archived gear allowed only for frozen pending writes, typed load bounds and
  unknown `equipmentId:null`; unknown sets store no equipment FK and never
  create exact prefill history. v2 `POST /api/machines/setup` accepts
  `equipmentId` (client-minted stable UUID allowed for brand-new offline gear),
  keeps the same ID across alias/seat/unit/stack edits, rejects archived gear
  and returns the setup's own gym/previous context. Legacy v1 bodies on
  multi-gym or restored accounts return 409 instead of guessing a gym; exact
  committed receipts replay.
- `lib/walk-overlap-server.ts` is the shared symmetric overlap lookup for
  manual v2 walks and native Health ingest: indexed bounded time window plus
  nearby calendar dates for date-only rows, mapped with session timeZone, then
  pure `candidateOverlap`. Manual overlaps become durable `NativeHealthReview`
  rows keyed `sourceOperationId: manual:<opId>`; retries compare fingerprints;
  resolution keeps manual provenance (`machines:walk-review:<reviewId>`,
  `Daily walk`).

### Backup v21 and owner generation fence

- `lib/backup-native.ts` builds/validates portable `native` provenance with
  device binding refs, receipts, samples, reviews and typed payload session/
  bodyweight indices; excluded secrets are recursively detected on the raw JSON
  tree before Zod parsing (so unknown keys cannot be stripped silently).
- Restore validates duplicate portable IDs, duplicate business keys
  (device source IDs, receipt device+op+kind, sample instance+key, review
  receipt+reason, review sourceOperationId) and all foreign/session/bodyweight
  indices before starting the destructive transaction. The transaction locks
  the user, preserves Watch generation high-water, purges native rows before
  linked sessions/bodyweights, relinks restored rows/payload references,
  restores devices revoked with placeholder hashes/epoch+1, downgrades
  cross-binding receipts and increments `ownerGeneration`/`restoredAt`.
- `User.ownerGeneration` fences v2 outbox payloads; `User.watchMirrorGeneration`
  keeps Watch lease generations monotonic across device replacement/restore.

### Fail-closed offline/private runtime

- Runtime worker routes: `/api/*` NetworkOnly, public static allowlist
  CacheFirst, no HTML/page/start-url routes. `worker/index.js` supplies custom
  navigation handling using the precached generic `/offline.html` and deletes
  non-allowlisted caches on activate. `PwaUpdateManager` sequentially purges
  legacy per-user caches then auth/retired entries on boot.
- Middleware marks every page/API response `Cache-Control: private, no-store`,
  treats `repnotch-logout-pending=1` as signed out, clears auth cookies on
  normal protected responses when pending/invalid, lets login/register routes
  replace the session and conditionally clear the marker, and excludes
  `/offline.html` and worker/static assets from auth gating.
- `lib/signed-in-account.ts` broadcasts account changes via BroadcastChannel +
  storage events; `lib/fail-closed-shell.ts` synchronously replaces the
  document with the generic public shell before full navigation on logout or
  stale-tab account change; logout uses full `window.location.replace` (no
  client router cache); login/signup also full-navigate after clearing caches.
  Offline finish stays on the loaded local tracker shell (`navigator.onLine`
  check) so queued status remains visible without cached RSC.

### Watch mirror lease protocol

- `NativeWatchMirror` row stores server lease + durable fence (`mirrorId`,
  `generation`, `ownerGeneration`, `payloadHash`, `stoppedAt`, session/epoch,
  seq, sparse fields, expiry). `lib/native/watch-mirror-server.ts` centralizes
  snapshot/fence/hash serialization and stop helpers. Exact start/publish/stop
  semantics are documented in [native.md](native.md). PWA lease state is in
  sessionStorage; Swift shared contract + watch receiver persist ordered
  state/tombstone across restarts.
