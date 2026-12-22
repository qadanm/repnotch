# Repnotch architecture

This is the short architecture reference for contributors. The longer narrative, including retry/recovery diagrams and media policy, is in [docs/repnotch/architecture.md](docs/repnotch/architecture.md).

## Runtime

- **Next.js App Router + TypeScript**, **Prisma 7 + PostgreSQL 16**, **next-intl** (11 locales), **next-themes**, **Dexie/IndexedDB**, **Workbox service worker** through `@ducanh2912/next-pwa`, **Recharts** for progress charts, and optional upstream AI/MCP routes.
- `app/(app)/page.tsx` (Today) and `app/(app)/machines/page.tsx` are authenticated server readers. They load a bounded snapshot from `lib/machines-server.ts` plus plan preferences from `lib/machines-preferences-server.ts` and hand them to client controllers. Server rendering never creates a draft.
- `components/shared/app-shell.tsx` owns the standard signed-in shell: named desktop rail, mobile top bar with sync indicators, mobile Today/Train/History/More tab bar. `/machines` opts out so the tracker can render immersive workout chrome (or its own idle shell when no draft exists).
- `components/machines/progress-by-machine.tsx` renders the machine-progress and walking sections on `/progress`; the server loader is `lib/machines-progress-server.ts`.

## Machine draft reducer

`lib/machines-state.ts` is a pure, synchronous reducer (`machineReducer`) over:

```ts
interface MachineDraft {
  id: string; // operation UUID, reused as Session.importKey "machines:<id>"
  startedAt: number;
  sets: DraftSet[]; // stable localId, station, variant, machineNumber, lb, reps, easy, optional effort, at
  variants: Partial<Record<StationId, Variant>>;
  machines: Partial<Record<string, string>>; // "<station>:<variant>" -> machineNumber
  order: StationId[]; // real plan order; Do later moves a station to the end
  current: StationId;
  restEndsAt: number | null; // absolute deadline, never a counting interval
  entry: Entry; // current typed inputs + optional explicit effort
  entryStation: StationId | null;
  plan?: DraftPlanSnapshot; // frozen weekdays, walk goal, lb/kg at draft creation
}
```

Actions include `SET_ENTRY`, `SELECT_STATION`, `SWAP_VARIANT` (only before a station has sets), `SET_MACHINE`, `LOG_SET`, `EDIT_SET`, `UNDO_LAST`, `EXTEND_REST`, `SKIP_REST`, `MOVE_TO_END`, `RESTORE_ORDER`. Reducer rules worth preserving:

- One variant and one physical machine per station per session; maximum two work sets per station and 16 total.
- `EDIT_SET` finds exactly one `localId`, changes only lb/reps/effort, validates the whole set list with `allowPartial`, returns the original draft on invalid input or an identical edit, and never touches order/current/rest/entry/timestamps.
- `MOVE_TO_END` refuses completed stations or a session with no other unfinished station. `RESTORE_ORDER` restores only order/current/typed entry; it does not touch logged sets or the rest deadline.
- `prefillEntry` uses the previous completed result for the exact physical machine key, the real stack pins (via `lib/machines-proposal.ts` → shared `lib/machines-decisions.mjs` `nextPin`) or an explicitly configured manual step capped at 10%. No history or a changed stack leaves the load blank, never invented.
- Explicit optional effort lives beside the legacy `easy` flag: only `easy === true` or `effort === true` counts as positive evidence; `effort === false` means fewer than 2 reps left and persists as 1 RIR on the server; absent/unknown never qualifies.

`lib/machines.ts` owns station/variant catalog data (`STATION_IDS`, `VARIANTS`), unit constants (`POUND_KG = 0.45359237`, `INCH_CM = 2.54`, `MILE_M = 1609.344`), validation, `effortFromStored`, `rirForStoredEffort`, canonical payload normalization/fingerprints, local-day/week helpers (Monday–Sunday, DST-safe), walk timestamp resolution and Pareto-safe `nextPin` wiring.

## IndexedDB, lease and immutable outbox

`lib/indexeddb.ts` keeps the inherited database name `GymCoachDB` (Dexie schema version 2; native IndexedDB version 20). Stores:

| Store           | Key                                                   | Purpose                                                                                                                        |
| --------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `machineDrafts` | `userId`                                              | exactly one active draft per account, `revision`, `leaseOwner`, `leaseUntil`, `updatedAt`                                      |
| `machineOutbox` | `${userId}\|${opId}`                                  | immutable serialized body, kind (`lift`/`walk`/`setup`), status, attempts, `nextAttemptAt`, claim lease, `serverId`, `savedAt` |
| `machinePhotos` | `${userId}\|${station}\|${variant}\|${machineNumber}` | device-local JPEG bytes; never uploaded or backed up                                                                           |

`lib/machines-store.ts` writes only inside Dexie transactions:

- `startOrResumeDraft(userId, tabId, draft, now)` allocates one draft or returns the existing one. Both Today's direct Start and the tracker's idle Start call `lib/machines-start.ts` (`freshMachineDraft` / `startOrResumeMachineWorkout`), which uses a shared per-tab id (`lib/machines-tab.ts`). No route parameter or prefetch can create a draft.
- `mutateDraft(userId, tabId, expectedRevision, updater, now)` rejects stale revisions (`conflict`) and another live tab's lease (`lease`). A stale tab sees a visible reload banner; it never silently overwrites.
- `finishDraft(...)` atomically writes the immutable lift outbox row and deletes the draft. Repeated finish returns the existing row.
- `enqueueOperation(...)` stores an immutable walk/setup body once. `claimOutboxOp` uses a per-page claim id plus a per-tab id so a reloaded tab can take over its own abandoned in-flight claim immediately, while another tab must wait for the claim TTL.
- `confirmOutboxOp(...)` settles a row to `saved` from an owned server receipt without changing its body.
- `listOutbox(userId)` is account-scoped. A second account never reads, displays or flushes another account's rows.

`lib/machines-sync.ts` classifies HTTP results: 2xx saved; 408/429/5xx and network errors retry with bounded exponential backoff and the same operation UUID/body; 401/permanent 4xx become `action-required` with retry/recovery controls; 403 (stale `x-account`) keeps the row queued for the original account and signals account change. Setup ops flush before lifts/walks so configuration lands first. Retrying the same body after a lost response is deduplicated server-side.

## Server contracts

- **`POST /api/machines`** (`app/api/machines/route.ts`): requires the session cookie and matching `x-account` header; validates with zod; normalizes a canonical lift/walk payload; computes `importKey = "machines:" + id` and `importFingerprint = SHA-256(canonical payload)`. Inside a transaction it takes a per-account advisory lock (`lockMachineUser`), returns an existing identical session, or creates the session and sets/equipment/exercise rows. A different payload on the same key returns 409. Walk sessions store distance in metres, duration in seconds and the event timestamp; lift sets store canonical kilograms, reps, optional RIR (2 for explicit easy, 1 for explicit hard, null for unknown) and client completion timestamps.
- **`GET /api/machines/receipt?opId=<uuid>`** (`app/api/machines/receipt/route.ts`): authenticated receipt lookup returning `{status:'confirmed', opId, sessionId, fingerprint}` only for the signed-in owner, or `{status:'not-found', opId}`. It never creates or mutates a session and never reveals a foreign one.
- **`GET/PUT /api/machines/preferences`** (`app/api/machines/preferences/route.ts`): strictly validates the versioned preference payload (`schemaVersion: 1`), upserts one `MachinePreference` row per account. Invalid writes leave the previous row intact.
- **`POST /api/machines/setup`** resolves/creates the `GymEquipment` row using strict `station:variant:machineNumber` identity, never by display name; stores seat, notes, canonical step kg, weight options (stack pins) and machine identity.
- **`PATCH /api/sets/[id]`**: in-progress edits on the live table require no `amend` flag; finished-session amendments require `amend: true`. Phase 3 adds an optional `expected` token (strength: weight/reps/rir; cardio: duration/distance/heart-rate/machine fields) compared under the existing session→set→goal lock order; a mismatch is 409. Legacy callers without `expected` still work. `DELETE /api/sets/[id]` remains the delete path; goal achievement is re-derived under locks.
- **`GET/POST /api/backup`**: export/import format version 20 (v19 added physical machine setup/variant fields; v20 adds `machinePreferences`). v1–v19 imports default the missing preferences; v20+ round-trips them; v21+ is refused before replacement. Import stays transactional; invalid preferences reject the whole import.

## Machine identity and prefs

- `Exercise.machineKey` = `<station>:<variant>` for catalog exercises created by Machine Day. Legacy name aliases are read-only lookup, never new identity.
- `GymEquipment.machineKey` = `<station>:<variant>:<machineNumber>`, unique per gym, with `machineStation`, `machineVariant`, `machineNumber`, `seatPosition`, `setupNotes`, `stepKg`, `weightOptions` (canonical kg). Empty machine number is a stable unassigned slot; labels such as `2` or `B` create a distinct physical unit with its own setup/history/suggestion.
- `MachinePreference` (additive migration `20261221120000_add_machine_preferences`): `schemaVersion`, `trainingDays` (0 Sunday…6 Saturday, default [1,3,5]), `walkGoalEnabled`, `walkGoalMeters`, `weightUnit` (`LB`/`KG`), `preferredVariants` JSON, `preferredMachines` JSON keyed `<station>:<variant>`, `stationOrder` (permutation of 8). `lib/machines-preferences.ts` holds strict write parsing and lenient read normalization. `newDraftWithPlan` freezes the plan snapshot into `MachineDraft.plan`; old drafts without `plan` remain valid and default to lb.
- Display units convert only at UI edges (`lib/machines-units.ts`); draft/outbox/API/storage stay canonical pounds/kilograms.

## Progress, media and assets

- `lib/machines-progress-server.ts` reads only the signed-in user's finished sessions' actual sets, resolves station/variant from `Exercise.machineKey` (legacy alias fallback) and number from `GymEquipment` snapshot, groups by exact machine key, converts kg→lb, and returns walking sets separately. Edits/deletes re-derive on the next read.
- `lib/machines-art.test.ts` + `public/repnotch/machines/` enforce 16 original CC0 diagrams, exact 8×2 mapping, static markup (no scripts/events/external refs) and absence of `public/exercise-media`.
- Removed upstream frames (164 JPEGs) are listed with SHA-256 digests in `data/exercise-media.json`; `lib/exercise-media.ts` resolves none; the technique viewer renders original setup notes + neutral glyph; `purgeRetiredExerciseMediaCache` removes old caches on load.

## Static demo and public site

- `repnotch/showcase/build.mjs` embeds `lib/machines-decisions.mjs`, tokens, fonts/logos and the editorial selector image into one self-contained `repnotch/showcase/index.html` (ignored by Git).
- `repnotch/site/about/index.html` is the adapted product landing source with local assets under `repnotch/site/assets/` (bundled Space Grotesk, compressed editorial JPEG, exact production screenshots).
- `repnotch/checks/build-site.mjs` stages `site/index.html` (existing demo root) + `site/about/index.html` + `site/assets/`; `repnotch/checks/site.mjs` verifies both pages (no page errors, no unsolicited remote requests, images/fonts loaded, internal links resolve, no horizontal overflow, axe 0) at 390 and 1440. `.github/workflows/repnotch-pages.yml` runs these checks then deploys the artifact.

## Test map

| Layer                                                                | Location                                                                                 | Notes                                                                                                                              |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Pure domain, reducer, decisions, read model, preferences, units, art | `lib/*.test.ts`, `repnotch/engineering/*.test.mjs`                                       | Node/Vitest; paired Node tests for shared JS modules                                                                               |
| React components                                                     | `components/**/*.test.tsx`                                                               | Vitest + Testing Library                                                                                                           |
| API + database                                                       | `tests/integration/**/*.test.ts`                                                         | Real disposable PostgreSQL on :5434; includes machine routes, receipt, preferences, progress, backup v20, set-amend expected token |
| Browser flows                                                        | `tests/e2e/repnotch.spec.ts`, `exercise-media.spec.ts` (`playwright.repnotch.config.ts`) | Chromium + WebKit against production build                                                                                         |
| Phase 1 Machine Day regression                                       | `tests/e2e/machines.spec.ts` (`playwright.machines.config.ts`)                           | Chromium + WebKit                                                                                                                  |
| Static demo/site                                                     | `repnotch/checks/walkthrough.mjs`, `a11y.mjs`, `site.mjs`                                | Chromium, axe-core, staged site                                                                                                    |
| Production captures                                                  | `repnotch/checks/capture-app.mjs`                                                        | Real signed-in production pages at 390×844 / 1440×900; manifest includes build SHA                                                 |

## Phase 4 (field-ready) implementation notes

- `TodayDashboard` now projects one agenda from the pure `projectDay`/`walkTotals` contract (`lib/machines-read-model.mjs`, adapter `lib/machines-day.ts`), verified owner id, atomic IndexedDB draft+outbox read, and confirmed server sessions. `startOrResumeDraft` enforces the unresolved-finish guard inside the same IndexedDB transaction, so a stale second tab cannot create a draft after a pending finish. Walks are logged from Today through `LogWalkDialog` as immutable outbox rows; pending and confirmed totals never mix.
- Machine details saving now persists setup together with a changed machine label and reloads the target unit's fields on variant/label change. Exact-machine progress keeps legacy rows without exact keys in an "Unrecognized equipment" bucket excluded from load suggestions.
- `/api/*` responses carry `Cache-Control: private, no-store` via `lib/security-headers.cjs`; the PWA has no API runtime cache. `middleware.ts` admits only the cookie-less native bearer/pairing routes to their own auth while browser-only native review/management/mirror-write routes remain session-protected.
- Native protocol v2 (additive migrations `20261222000000_phase4_native_integrity`, `20261222010000_phase4_watch_mirror`): one random `ServerInstance`, pseudonymous account bindings, device token/epoch rotation, stable sample identity, durable owner reviews resolved with revision/idempotency guards, and transactional ingest ordered `User` → `Device` → revalidate token/epoch/revoked → receipt/sample/review/domain. Apple Health XML/ZIP batch shares the user lock. The optional read-only Watch projection is an ephemeral sparse row (60s TTL, monotonic session/epoch/seq) cleared on disable/end/revoke/rotation; the watch target has no token or writer.
- Optional Swift companion v2, bounded HealthKit querying, partitioned checksummed store and watch bridge are documented with exact proof/limits in `docs/repnotch/native.md` and `docs/repnotch/testing.md`.
