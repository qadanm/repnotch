# Optional native iPhone Health companion and read-only Watch mirror (experimental)

The browser app is complete without a native companion. A web app cannot read
HealthKit, so Repnotch keeps the existing user-initiated Apple Health XML/ZIP
export file import in Settings → Imports. This page documents the **optional,
experimental, source-only** iOS companion (protocol v2), its durable owner
reviews, and the experimental **read-only** Watch mirror.

No App Store build, paid developer account, certificate, background Health
sync, Watch writer or physical-device test is claimed. The web app is the only
workout writer.

## What is implemented

### Server (production code, tested)

#### Additive schema and instance binding

Phase 4 added two additive Prisma migrations on top of the Phase 3 companion:

- `20261222000000_phase4_native_integrity`:
  - `ServerInstance` — one persistent random opaque `instanceId`
    (`inst_<32 hex>`), initialized once and never derived from hostname or
    environment. A restored database keeps it; a fresh database gets a new one.
  - `User.nativeAccountBinding` (unique) — random opaque per-account pseudonym
    (`acct_<32 hex>`), never an email.
  - `NativeDevice.deviceId` (unique), `accountBinding`, `epoch` (default 1).
  - `NativeHealthReceipt.protocolVersion`, `sampleKey`, `reviewId`, `instanceId`
    (existing v1 rows default to protocol 1; no rewrite).
  - `NativeHealthSample` — pseudonymous per-account/instance sample identity
    (`@@unique([userId, instanceId, sampleKey])`) linking an imported session or
    body-mass entry, plus source-deletion tombstone state. Raw HealthKit UUIDs
    are never stored server-side.
  - `NativeHealthReview` — durable, owner-resolvable review with typed payload,
    `state`, optimistic `revision`, `resolutionIdempotencyKey`, linked
    session/bodyweight ids and timestamps (`@@unique([receiptId, reason])`).
- `20261222010000_phase4_watch_mirror`:
  - `NativeWatchMirror` — at most one ephemeral sparse snapshot per paired
    device (`deviceId` unique), with `sessionId`, `epoch`, `seq`, mode,
    progress counts, station label, optional absolute rest deadline, `sentAt`
    and `expiresAt`. No weights, reps, notes, photos, health samples or tokens.

Phase 5 adds two more additive migrations on top of those:

- `20261222120000_phase5_identity_integrity`: adds the Watch mirror lease fence
  columns (`NativeWatchMirror.mirrorId`, `generation`, `ownerGeneration`,
  `payloadHash`, `stoppedAt`), plus `NativeHealthSample.provenance`,
  `NativeHealthReview.provenance/sourceOperationId`, and the gym/draft/calendar/
  typed-load/owner-generation columns documented in [architecture.md](architecture.md).
- `20261222130000_phase5_watch_mirror_fence`: adds the owner-wide
  `User.watchMirrorGeneration` high-water and per-row
  `NativeWatchMirror.ownerGeneration` captured at lease start.

All existing v1 and Phase 4 rows remain valid. A database restored from an older
backup simply has no `ServerInstance` row until the first native use, which
creates a new random instance; clients with old credentials then see a binding
mismatch and must re-pair. The Phase 5 server lease protocol is described in
the read-only Watch mirror section below; the Phase 4 evidence table is kept as
historical record only.

#### Middleware boundary

The session-cookie middleware permits exactly these cookie-less native paths
to reach their own authentication: `POST /api/native/pair`,
`GET /api/native/connection`, `POST /api/native/health-events`,
`DELETE /api/native/device`, `GET /api/native/receipts/[opId]`,
`GET|DELETE /api/native/watch/projection`. They never accept a browser cookie
as authorization. Management, review and mirror-write routes
(`/api/native/pairing/challenge`, `/api/native/devices*`, `/api/native/reviews*`,
`/api/native/watch/mirror`) stay behind the browser session plus `x-account`.

#### Pairing and verified binding

- `POST /api/native/pairing/challenge` (browser session + `x-account`): returns
  a 5-minute one-time 256-bit base64url challenge and 8-character manual code.
  Only challenge SHA-256 and HMAC-SHA256(code, server pepper) are stored.
- `POST /api/native/pair`: accepts exactly one of `challenge` or `code`, a
  random persistent `sourceId` UUID, optional device name and explicit
  `bodyMassOptIn`. No cookie/JWT.
  - v1 requests receive the original response shape. An active duplicate
    source still returns 409.
  - `protocolVersion: 2` returns `protocolVersion`, `accountLabel` (display
    name or `Repnotch account`), and a verified
    `binding { origin, instanceId, accountBinding, deviceId, epoch }`.
  - Challenge consumption, account-binding creation, and device
    creation/rotation happen in one transaction under the account `User` row
    lock and `NativeDevice FOR UPDATE`. A v2 re-pair for the same active source
    rotates the bearer token/epoch atomically and clears the device's watch
    mirror; the old token/epoch fails on the next request. Only a token SHA-256
    hash and 4-character suffix are stored. IP rate-limited; bad/expired codes
    are generic 401.
- `GET /api/native/connection` (bearer `health:receipt:read`): verifies the
  token and returns the same binding plus current account label and scopes.
  A fresh database, rotated token/epoch, revoked token or missing binding fails
  here before any event is sent.
- `GET /api/native/devices`, `DELETE /api/native/devices`,
  `DELETE /api/native/devices/[id]` (browser session + `x-account`): list only
  suffix/scopes/timestamps; owner-scoped revoke takes the same User and Device
  locks and clears any watch mirror. `DELETE /api/native/device` lets the
  bearer token revoke itself after rechecking hash/epoch under the locks.

#### Events (protocol v2, v1 compatible)

`POST /api/native/health-events` (bearer `health:import`):

- v1 events keep their original validation, fingerprint and receipt semantics.
- v2 events add `version: 2` and an exact 64-hex `sampleKey` from the client.
  Validation is strict about keys/types: `walk` requires `endAt > eventAt` and
  a non-negative `distanceM` or `null`; `body-mass` requires `0 < kg <= 1000`;
  `delete-walk`/`delete-body-mass` accept `{}` or optional `{ deletedAt }`.
  The canonical v2 fingerprint intentionally excludes observation wall-clock
  metadata on deletions, so a regenerated retry matches the original operation.
- v2 responses include `protocolVersion` and the verified `binding`.
- Device `sourceId` must match the paired source. Body mass additionally
  requires the device's `bodyMassOptIn` (403 otherwise).
- Lock order for every write: account `User` row `FOR UPDATE` →
  `NativeDevice` row `FOR UPDATE` → re-read and revalidate token hash, epoch
  and revocation → existing receipt → sample/review/domain writes. Pairing
  rotation and both revoke paths take the same locks, so a committed revoke or
  rotation is a barrier. All receipt, sample, review, session and body-mass
  writes happen in that one transaction.
- `(deviceId, operationId, kind)` is unique and immutable: identical replay
  returns the same receipt (`duplicate: true`); different content or a protocol
  version mismatch returns 409. Receipts expose `reviewId` when applicable.
- Stable `sampleKey`: the same sample arriving under a new operation ID never
  imports twice. If an open review exists for that sample, the new receipt is
  attached to it; otherwise a `duplicate-sample-review` is created.
- Domain rules:
  - Walking with distance: imported as an ordinary cardio session unless it
    overlaps an existing walking record. The overlap lookup is an indexed,
    bounded time-window query (no fixed 300-row cap). Overlap → review
    `overlap-review`; no merge.
  - Walking without distance → review `missing-distance`.
  - Body mass: imported once per UTC day; an existing entry that day →
    review `body-mass-day-has-entry`. Writes go through
    `mutateBodyweightHistory` inside the same transaction, so the profile
    current value stays consistent.
  - `delete-*` → receipt `source-deleted-review` and a durable
    `deletion-review-required` review; the linked sample is marked tombstone,
    but no imported/manual record is deleted or modified automatically.
- Every review outcome returns `reviewDurablyStored: true`, `reviewId` and the
  review JSON; the receipt row stores the `reviewId` in the same transaction.
- The existing Apple Health XML/ZIP confirm batch now runs under the same User
  lock and re-plans overlaps inside the transaction, so manual, batch and
  native walk writes serialize.
- `GET /api/native/receipts/[opId]` (bearer `health:receipt:read`): only
  receipts owned by that device; foreign/unknown ids are 404.

#### Owner reviews

- `GET /api/native/reviews?state=open|resolved|dismissed|all&cursor=&limit=`
  (browser session only): owner-scoped durable review list with open count and
  cursor pagination, `Cache-Control: private, no-store`. Legacy v1 review
  receipts that never stored a payload are surfaced honestly as
  `legacy-v1-unavailable`-style rows with `hasPayload: false` and only
  `dismiss`/`rescan` actions; no payload is invented.
- `POST /api/native/reviews/[id]/resolve` (browser session + `x-account`):
  requires `action`, `expectedRevision` (optimistic lock) and an
  `idempotencyKey`. Same lock order as ingest. Actions are checked against the
  review's reason and payload:
  - `missing-distance`: `enter-distance` (miles → metres; creates one walking
    session from the stored start/end) or `dismiss`.
  - `overlap-review`: `keep-existing` (links the existing session),
    `import-separately` (creates one new walking session), or `dismiss`.
  - `body-mass-day-has-entry`: `keep-existing`, `replace-confirmed` (updates the
    existing entry through `mutateBodyweightHistory`), or `dismiss`.
  - `duplicate-sample-review`: `keep-existing` or `dismiss`.
  - `deletion-review-required`: `keep-existing`, `review-linked-import` with
    explicit `confirmRemoval: true` to delete the linked imported record and
    leave a tombstone, or `dismiss`.
  - Legacy no-payload rows: `dismiss` or `rescan`.
  - Replaying the same idempotency key + action returns the resolved review
    (`idempotent: true`). A stale revision or already-resolved row returns 409
    with `code: 'revision-conflict'` and the latest review; it never overwrites.
- UI: Settings → **Imports to review** lists open reviews with the minimal
  payload comparison (existing vs incoming walk times/distance, existing vs
  incoming body mass, linked-record confirmation) and real action buttons.
  More shows an owner-scoped open-review count link (`/settings#health-reviews`).

#### Private HTTP responses

`/api/:path*` responses carry `Cache-Control: private, no-store` in
`lib/security-headers.cjs`, and the PWA service worker no longer runtime-caches
any `/api/*` GET response (see `next.config.js`). Authenticated API data cannot
sit in shared or CacheStorage reachable by another account. Backups exclude
native tokens, token hashes, challenge/code hashes, pairing rows, review rows
and `sampleKey` values.

### iOS companion source (`native/ios/RepnotchCompanion/`)

Protocol v2, SwiftUI, three tabs: **Connection**, **Health import**, **More**.

- **Connection (Phase 5):** pairing form with in-app QR scanner (camera
  permission only when opened), pasted `repnotch://pair` link, manual HTTPS host
  - 8-character code, generic default device label (`iPhone companion`),
    explicit optional body-mass switch. Externally opened `repnotch://pair` links
    and scanned QR content **never auto-exchange**: they open a candidate-host /
    account confirmation sheet (`PairingLinkConfirmationView`) showing the
    normalized host, warning when a credential will be replaced, and a generic
    default device label. Only **Verify host & pair** exchanges the one-time
    challenge; Health permission is requested separately on the Health import tab.
    Connection shows host, account label, instance prefix, device epoch, device
    name, token suffix, scopes, body-mass opt-in, local storage status, queue
    count, verify action, raw export, **Sync queue now**, **Clear local queue**
    (count/confirmation) and **Disconnect & revoke token** (confirmation).
    Disconnect asks the host to revoke, deletes the Keychain credential, and
    **retains** the verified partition's queue, preview and anchors as inactive;
    it is never attached to another pairing. Inactive local data is shown with
    origin/account summary and separate raw export plus **Clear inactive local
    data…** with queued/preview counts and confirmation (corrupt files are never
    overwritten). Other verified partitions stay preserved on disk.
- **Pairing links (Phase 5):** `repnotch://pair?host=<url>&challenge=<one-time>`
  is parsed by `.onOpenURL` and stored as `model.pendingPairingLink`, which
  presents the confirmation sheet — no exchange, token storage or Health
  request happens automatically. DEBUG builds still accept the
  `REPNOTCH_DEBUG_PAIR_LINK` environment variable for repository live-simulator
  automation; that hook calls the same explicit pair exchange code path and is
  absent from release builds.
- **Host security** (`Pairing.swift`): verified HTTPS, no embedded
  credentials/query/fragment; plain HTTP only for loopback hosts in DEBUG;
  ephemeral URLSession with no cookies/cache, TLS 1.2 minimum, certificate
  errors surfaced, and a delegate that refuses all redirects. The returned
  binding origin must equal the normalized host before the token is trusted.
- **Keychain** (`KeychainStore.swift`): one generic-password item (service
  `app.repnotch.companion`) stores the token together with the verified
  origin/instance/account/device/epoch, source UUID, account label, device
  name, token suffix, body-mass opt-in and pairing date (millisecond dates).
  `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`; never UserDefaults/files/logs.
- **Partitioned local store** (`LocalStore.swift`): every verified binding owns
  a directory keyed by SHA-256 of `origin|instanceId|accountBinding|deviceId`.
  Each manifest is one atomically replaced, file-protected JSON envelope with a
  schema version and SHA-256 checksum over the payload. Load status
  distinguishes `absent`, `loaded`, `corrupt(reason)`,
  `unsupportedVersion(n)` and `failed(reason)`; an unreadable/corrupt/newer
  manifest is never treated as empty or overwritten and blocks scanning/upload
  until the user exports the raw bytes or repairs it. Raw export copies the
  exact bytes to a private export folder without touching the original. Legacy
  unpartitioned `state.json` has no verified binding; it is inspected, kept
  exportable, and can be quarantined (copied, then removed) but never attached
  to a new pairing or uploaded. The store base directory is excluded from
  device backups.
- **Preview / confirm**: scanning persists a `PendingPreview` record _before_
  reading HealthKit. Each bounded page updates the preview and (for
  incremental scans) its per-type anchors on disk. An interrupted scan stays
  resumable or discardable; its incremental cursor is not advanced. "Confirm &
  add to queue" adds events and advances anchors in one atomic checksummed
  write and clears the preview. Nothing is queued or sent until confirmation.
- **HealthKit boundary** (`HealthKitService.swift`): read-only authorization for
  `HKObjectType.workoutType()` and optionally body mass only when that paired
  credential opted in; never write access, heart rate or location. All
  `HKAnchoredObjectQuery` calls use a finite page limit (100), never
  `HKObjectQueryNoLimit`:
  - Incremental: fixed-start predicate + stored per-type anchors, paged until a
    short page; pending preview snapshots saved through callbacks.
  - Backfill: frozen `[start, end]` window with no reused anchor; page cursor
    is local to the scan; confirmation does not move incremental anchors.
  - Walking workouts use recorded `totalDistance` in metres; missing distance
    is kept `null` and sent for review. Body mass uses kg at sample date.
    Source deletions become delete events for review. Stable sample/operation
    IDs are deterministic SHA-256 namespaces derived from the verified account
    binding + kind + HealthKit UUID (pseudonymous; raw UUID not uploaded).
    Readable sample cap per preview is 1,000; exceeding it is an explicit error.
    Zero readable samples show "No readable samples yet; check Health
    permissions" — HealthKit does not reveal grant/deny.
- **Durable queue and exact receipts** (`CompanionModel.swift`): queued events
  are immutable; retries reuse the same operation ID and body with exponential
  backoff + jitter (5-minute cap). An item leaves the queue only when
  `mayRemoveQueuedEvent` succeeds: exact operation ID + kind, canonical v2
  fingerprint match, response binding equals the credential binding (origin,
  instance, account, device, epoch), terminal status `imported`, or
  `review-required`/`source-deleted-review` **with**
  `reviewDurablyStored === true`. A mismatch keeps the item with a visible
  error. A 401 marks the credential revoked/mismatched; local data stays.
- **More**: device/binding summary, storage status, raw export, legacy
  quarantine, Watch bridge status, privacy/data explanation. No analytics, ads,
  tracking, certificates or store submission.

### Read-only Watch mirror (experimental, Phase 5 lease fence)

The Watch is a **display-only** mirror of the active web session; it has no
logging button, no bearer token and no way to mutate or enqueue workouts. No
Watch writer/action endpoint exists.

- **Wire contract** (`lib/machines-watch-mirror.mjs` + shared Swift
  `WatchMirrorContract.swift`): sparse snapshot `{v:1, generation, mirrorId,
sessionId, epoch, seq, mode, done, total, station, restEndsAt, sentAt,
expiresAt}`, validated for generation ≥1, random `mirrorId`, seq ≥1,
  counts ≤16, TTL ≤120s and bounded fields. Projection responses also carry a
  durable fence `{generation, mirrorId, sessionId, epoch, ownerGeneration,
active, stoppedAt, expiresAt, reason}` and `serverNow`; DELETE responses
  carry the same fence. Receiver state `{generation, mirrorId, seq, clear,
snapshot}` is ordered by generation then strictly increasing seq; same-
  generation clear tombstones are idempotent and cannot be revived by later
  same-generation snapshots; lower generations/old clears are rejected; a
  higher generation resets seq/tombstone.
- **Server lease protocol** (`POST /api/native/watch/mirror`, owner browser
  session + `x-account`, User + Device locks, rate-limited):
  - `{action:'start', deviceId, sessionId, total?}` requires an active-owned
    paired device with `health:receipt:read`, an unfinished Machine Day draft
    UUID (a session with matching `machines:<sessionId>` importKey is refused 409) and allocates a monotonic **owner-wide** generation
    (`max(User.watchMirrorGeneration, row.generation)+1`, high-water updated)
    plus random `wm_…` mirrorId, device epoch, owner generation and 60s expiry.
    Previous leases are fenced by the generation bump; there is no implicit
    lease allocation for legacy bodies.
  - `{action:'publish', deviceId, mirrorId, generation, sessionId, epoch, seq,
mode, done, total, station, restEndsAt}` requires exact active lease
    fields, current device epoch/owner generation, unexpired server-clock TTL,
    strict `seq` increase and field bounds (`rest` needs an absolute deadline
    within -5/+30 min of server now; non-rest must have null deadline). Exact
    retry of the same seq+payload is idempotent and does not extend TTL;
    conflicting duplicate or older seq returns 409 (`staleSequence`); wrong
    generation/mirrorId/session/epoch/stopped/expired returns 409
    (`staleLease`). There is no upsert from publish; old publish never revives.
  - `{action:'stop', deviceId, mirrorId, generation, sessionId?, epoch?}`
    stops only the exact matching generation idempotently and persists
    `stoppedAt`; a delayed old stop returns 409 without touching a newer lease.
  - Legacy Phase 4 bodies (`disabled`, raw session/seq payloads) return 409
    `upgradeRequired` with a safe message.
  - `DELETE /api/native/watch/mirror?deviceId=` is the owner current-lease stop
    (retains tombstone). `GET|DELETE /api/native/watch/projection` use a paired
    bearer and re-check token hash, scope, device epoch, owner generation and
    active lease inside one transaction; both return `Cache-Control: private,
no-store` with fence data. DELETE persists the current tombstone. Pairing
    rotation, single/all revoke, self-revoke and backup restore fence via
    `stoppedAt`/generation high-water instead of deleting history; backup
    restore preserves `User.watchMirrorGeneration` and recreates devices revoked.
- **PWA** (`components/machines/use-watch-mirror.ts`): Plan-sheet controls
  appear only for a paired read-scope device, default off. A lease is kept in
  `sessionStorage` per user+device and reused across hook remount only if
  unexpired and still for the same draft; a stopped/expired lease is never
  revived automatically. Start/publish/stop require exact lease fields;
  attempted seq is persisted before awaiting the network so a lost response
  retries at a higher seq; responses are ignored after generation/intent/
  device/draft changes. Visible-foreground only: meaningful draft changes plus
  a 20s heartbeat, no `pagehide` clear assumption (the 60s TTL and Watch stale
  state cover background/kill), explicit disable/finish/unmount sends exact
  stop. It never sends weights, reps, notes, photos, health values or tokens.
- **Phone bridge** (`WatchMirrorBridge.swift`): foreground-only 10s polling of
  the projection envelope; ignores delayed responses from older generations or
  after credential/bridge epoch changes; forwards ordered snapshots or a
  generation-fenced clear via `WCSession.updateApplicationContext` plus a
  reachable message. A restart or credential change resets in-flight gates and
  forwards a clear for the last known generation. Bounded Watch-initiated
  `refresh` only replies `ok:true` after a fresh authorized projection was
  retrieved; `stopMirroring` calls projection DELETE and forwards the returned
  tombstone, falling back to the last known snapshot/fence offline.
- **Watch receiver/view** (`WatchMirrorReceiver.swift`, `WatchMirrorView.swift`):
  loads/persists `WatchMirrorReceiverState` JSON in `UserDefaults`; applies
  only accepted ordered messages and persists tombstones across restarts.
  Displays station/set progress, absolute rest timer, review prompt, or honest
  stale “Snapshot expired — Open Repnotch on your phone” plus `Last updated …`;
  shows Last updated on active states. Refresh is single-shot bounded (no
  automatic retries) and Stop persists a local clear tombstone before asking a
  reachable phone to stop the server lease. No logging UI exists.
- **Build status:** both iOS companion target and watchOS target compile on
  this machine with Xcode 27.1 / iOS 27.1 SDK + watchOS 27.0 Simulator SDK
  (Phase 5 builds succeeded). Swift simulator test execution and any real
  Watch runtime remain separate status; no paired Watch hardware has been used.
  The Phase 4 evidence table below is historical; Phase 5 evidence is recorded
  in the Phase 5 section of `testing.md` (and is not expanded beyond what ran).

## Verification actually performed

Environment: Apple Silicon macOS, **Xcode 27.1 / iOS 27.1 SDK** selected via
`DEVELOPER_DIR` (default `xcode-select` pointed at an older Xcode that could
not see the installed iOS 27 simulator runtimes). A dedicated disposable
simulator `Repnotch P4 Test` (iPhone 17, iOS 27.0 runtime) was created for this
check and shut down afterwards; no other simulator or user project was touched.
The local server was the disposable production build on `http://localhost:3033`
with the local test PostgreSQL on `:5434`.

| Check                                                                     | Command / method                                                                                                                                                                                                                                                                     | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pure JS v1+v2 contract                                                    | `node --test native/contract.test.mjs`                                                                                                                                                                                                                                               | 6/6 passed (fixture, unknown distance, body-mass opt-in, deletion review, idempotency/conflict, invalid payloads); v2 paths exercised via integration and Swift tests                                                                                                                                                                                                                                                                                                                                                         |
| Server integration                                                        | `npx vitest run --config vitest.integration.config.ts tests/integration/native-health.test.ts`                                                                                                                                                                                       | **7/7 passed** (v1 pairing/receipt/revoke, v2 instance/binding/rotation, concurrent same-sample dedupe + durable review, exact replay/409, review actions/revision/idempotency, body-mass replace sync, deletion confirm-removal, legacy no-payload rows, owner scoping, backup secret exclusion, watch mirror lifecycle + stale/seq/ownership/disable/stop/revoke)                                                                                                                                                           |
| Xcode project generation                                                  | `xcodegen generate` in `native/ios/RepnotchCompanion`                                                                                                                                                                                                                                | regenerated iOS + watch schemes and Info.plist (bundle version 0.3.0)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| iOS Simulator build                                                       | `xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion -destination 'platform=iOS Simulator,id=<disposable iPhone 17>' -derivedDataPath <temp> build`                                                                                                            | **BUILD SUCCEEDED**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Swift tests                                                               | same `-scheme RepnotchCompanion ... test`                                                                                                                                                                                                                                            | **8 contract/store tests passed + 1 live test skipped without config** (`Executed 9 tests, with 1 test skipped and 0 failures`); (v1 fixture encode/decode, v2 deterministic sampleKey/operationId/canonical fingerprint incl. deletion sans observation time, payload JSON shape, invalid inputs, pairing link + host policy, partitioned store binding/atomic checksum/corruption/unsupported version/legacy quarantine/export, exact receipt guard incl. binding/fingerprint/durable review, shared watch mirror contract) |
| Live simulator ↔ local server test                                        | `xcodebuild ... -only-testing:RepnotchCompanionTests/LiveSimulatorServerTests test` with a fresh browser-created one-time challenge at `/tmp/repnotch-live-test.json` (skipped automatically when no config exists; the default `test` run reports `9 tests, 1 skipped, 0 failures`) | **PASS** — final run output `LIVE_SIM_PAIR_INGEST_PASS origin=http://localhost:3033 instance=inst_42d3a89f9238732d5e3dde3649c90ea2 epoch=1 operation=1d54db54-62e4-43a1-b5c6-1ebd38e4f348 session=cmxyigg4900mu1n2goiu4hd9x`; used an **invented v2 walk fixture**, **not HealthKit**; exercised challenge exchange, Keychain round-trip, verified connection, synthetic event ingest + exact receipt, duplicate replay, empty projection, self-revoke + rejected verify                                                      |
| Simulator connected state                                                 | `xcrun simctl install` + `simctl launch` with `SIMCTL_CHILD_REPNOTCH_DEBUG_PAIR_LINK` (DEBUG hook feeding the normal pairing path), reboot to clear the system URL prompt, launch, `xcrun simctl io screenshot`                                                                      | captured `docs/repnotch/screenshots/native-ios-connected-simulator.png` showing Verified connection with `http://localhost:3033`, synthetic account label, instance prefix, device epoch 1, scopes, body-mass off, partitioned local storage and empty queue (synthetic account, disposable DB)                                                                                                                                                                                                                               |
| watchOS target build                                                      | `xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchWatch -destination 'generic/platform=watchOS Simulator' -derivedDataPath <temp> build`                                                                                                                              | **BUILD SUCCEEDED** against watchOS 27.0 Simulator SDK                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| watchOS runtime test                                                      | `xcrun simctl list runtimes`                                                                                                                                                                                                                                                         | **Not run** — no watchOS simulator runtime installed (SDK only, no runtime); no paired Watch hardware                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Physical iPhone / real HealthKit samples / camera QR / real Health export | —                                                                                                                                                                                                                                                                                    | **Not performed** (no physical device available and no real health data used)                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

Reproduce (macOS with Xcode + XcodeGen + Playwright Chromium):

```bash
cd native/ios/RepnotchCompanion
xcodegen generate
xcodebuild -list

# iOS companion build + Swift tests on an available iPhone simulator
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath /tmp/repnotch-ios-derived build
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath /tmp/repnotch-ios-derived test

# watch target compile-only (needs watchOS Simulator SDK; runtime separately installed)
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchWatch \
  -destination 'generic/platform=watchOS Simulator' \
  -derivedDataPath /tmp/repnotch-watch-derived build

# Live simulator-to-local-server synthetic test:
# start a disposable production server on http://localhost:3033, create a
# synthetic account, POST /api/native/pairing/challenge with its x-account id,
# write {origin, challenge, deviceName} to /tmp/repnotch-live-test.json
# (challenges expire after 5 minutes and are one-time), then run:
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath /tmp/repnotch-ios-derived \
  -only-testing:RepnotchCompanionTests/LiveSimulatorServerTests test
```

Select a compatible Xcode via `DEVELOPER_DIR` if `xcode-select` points to an
SDK that cannot see the installed simulator runtimes.

## What remains unverified / limitations

- **No physical iPhone test:** real HealthKit authorization prompts, real
  walking workouts/body mass, camera QR scanning, Keychain on hardware,
  local-network prompts, lock/airplane behavior and iOS lifecycle/background
  behavior are untested on hardware. Simulator builds and synthetic tests do
  not substitute for that.
- **HealthKit queries were not exercised against real samples.** The bounded
  query code compiles and the Simulator reports Health data unavailable in this
  environment; no real samples or a synthetic HealthKit sample harness were
  used. Server ingestion was exercised end to end with synthetic contract
  events, and the simulator live test used an invented walk fixture.
- **No Watch runtime or paired hardware test.** The watchOS target compiles
  against the Simulator SDK and its shared contract passes, but no watchOS
  runtime was installed, so real Watch UI, `WCSession` transfer, locked-phone
  behavior, delayed context, offline/reconnect and watch display sizes were not
  observed. The mirror is foreground-only and read-only; it never logs sets.
- **No background Health sync:** confirmed queue entries flush on confirm,
  manual "Sync queue now", and app-active foreground best effort; HealthKit is
  never read in the background.
- **No signed/App Store build.** No paid developer services or certificates
  were used. Release archives include native and watch source only as
  experimental, clearly labelled, and are not required for the web release.
- If Apple signing/hardware is unavailable, release the verified web app as a
  prerelease and keep this companion and Watch mirror experimental; do not mark
  native Health import or Watch as shipped/complete.

## Apple documentation consulted by design

- https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data
- https://developer.apple.com/documentation/healthkit/hkanchoredobjectquery
- https://developer.apple.com/documentation/healthkit/hkdeletedobject
- https://developer.apple.com/documentation/watchconnectivity/wcsession
- https://developer.apple.com/documentation/security/keychain-services
- https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity
