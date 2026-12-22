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

Phase 4 adds two additive Prisma migrations on top of the Phase 3 companion:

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

All existing v1 rows remain valid. A database restored from a Phase 3 backup
simply has no `ServerInstance` row until the first native use, which creates a
new random instance; clients with old credentials then see a binding mismatch
and must re-pair.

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

- **Connection**: pairing form with in-app QR scanner (camera permission only
  when opened), pasted `repnotch://pair` link, manual HTTPS host + 8-character
  code, device name, explicit optional body-mass switch; verification state
  shows host, account label, instance prefix, device epoch, device name, token
  suffix, scopes, body-mass opt-in, local storage status, local queue count,
  "Verify connection & instance", "Prepare raw local export", "Share private
  export", "Sync queue now", "Clear local queue" and "Disconnect, revoke &
  clear this queue" with confirmation. Disconnect asks the host to revoke,
  deletes the Keychain credential, clears the active partition's queue, preview
  and anchors; server history stays; other partitions are preserved but not
  attached to a new pairing automatically.
- **Pairing links**: `repnotch://pair?host=<url>&challenge=<one-time>` opens the
  same verified pairing path via `.onOpenURL`. DEBUG builds additionally accept
  the `REPNOTCH_DEBUG_PAIR_LINK` environment variable for repository
  live-simulator automation; it uses the same `pair()` code path.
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

### Read-only Watch mirror (experimental)

The Watch is a **display-only** mirror of the active web session; it has no
logging button, no bearer token and no way to mutate or enqueue workouts.

- **Server**:
  - `POST /api/native/watch/mirror` (browser session + `x-account`):
    owner-scoped, same User + Device locks, rate-limited. A snapshot is sparse
    (`v`, `sessionId`, `epoch`, `seq`, `mode` station/rest/review/ended,
    `done`, `total` ≤ 16, station label ≤ 120 chars, optional absolute
    `restEndsAt`), expires after 60 seconds, and is validated by the shared
    pure contract. Within the same session, `epoch`/`seq` must strictly advance;
    older updates return 409 with the latest snapshot. `disabled: true` clears
    it immediately.
  - `DELETE /api/native/watch/mirror?deviceId=` (owner browser) clears it.
  - `GET /api/native/watch/projection` (bearer `health:receipt:read`) returns
    only this device's snapshot or `null`. `DELETE` lets the phone stop
    mirroring.
  - Revoking a device, revoking all devices, self-revoking or rotating a token
    in pairing clears its projection in the same transaction.
- **PWA** (`components/machines/use-watch-mirror.ts`): controls appear in the
  active session's Plan sheet only when the owner has a paired device with
  read scope. Default off. While opted in and the session is active, it sends
  on meaningful changes (station, variant, machine, progress, rest deadline,
  mode) plus a 20-second foreground heartbeat, and clears on disable, leaving
  the session, unmount or `pagehide`. It never sends weights, reps, notes,
  photos, health values or tokens. The watch value is never trusted for
  workout state; the local draft remains authoritative.
- **Phone bridge** (`WatchMirrorBridge.swift`): foreground-only polling (every
  10 s) of the sparse projection; forwards via `WCSession` application context
  plus a reachable message when available. No background Health reads.
  A pending "Stop mirroring" message clears the server projection and Watch
  context.
- **Watch app** (`WatchSources/`, shared `../Shared/WatchMirrorContract.swift`):
  `RepnotchWatchApp` + receiver + view showing Not mirroring, station/set
  progress, absolute rest countdown, review prompt, or "Snapshot expired — open
  Repnotch on iPhone to refresh." It accepts only valid unexpired snapshots and
  strictly newer sequence within the same session/epoch; foreign sessions,
  older sequences and expired snapshots never overwrite current state. The
  shared Swift contract matches `lib/machines-watch-mirror.mjs` and both are
  unit tested.
- The watchOS target compiles against the watchOS 27.0 Simulator SDK. **No
  watchOS simulator runtime or paired Watch hardware was available**, so it was
  not run and no Watch runtime screenshots exist.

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
