# Optional native iPhone Health companion (experimental)

The browser app and PWA are complete without a native companion. A web app
cannot read HealthKit, so Repnotch keeps the existing user-initiated Apple
Health XML/ZIP export file import in Settings → Imports. This page documents an
**optional, experimental, source-only** iOS companion that reads a bounded set
of Apple Health samples and sends only user-confirmed events to a paired
self-hosted Repnotch instance.

No App Store build, paid developer account, certificate, background Health
sync, Watch writer or physical-device test is claimed.

## What is implemented

### Server (production code, tested)

- Additive models/migration `20261221150000_add_native_health_companion`:
  `NativeDevice`, `NativePairingChallenge`, `NativeHealthReceipt`.
- **Pairing challenge** (`POST /api/native/pairing/challenge`): authenticated
  browser session + `x-account`; returns a 5-minute one-time 256-bit base64url
  challenge and an 8-character manual code (`A–Z` minus I/O, `2–9`). Only
  SHA-256(challenge) and HMAC-SHA256(code, server pepper) are stored. Creation
  is rate-limited per account.
- **Pair exchange** (`POST /api/native/pair`): no cookie/JWT is accepted.
  Accepts exactly one of `challenge` or `code` (formatting-tolerant) plus a
  random persistent `sourceId` UUID, optional device name and explicit
  `bodyMassOptIn` switch. The challenge is consumed inside the same transaction
  that creates/re-enables the device. Issues a 32-byte bearer token shown once;
  only its SHA-256 hash and a 4-character suffix are stored. Active duplicate
  source pairings return 409; revoked sources can be re-enrolled with a fresh
  token; old tokens stop working. IP rate-limited; errors are generic for bad
  or expired codes. No CORS headers are returned.
- **Device list/revoke** (`GET /api/native/devices`, `DELETE /api/native/devices`,
  `DELETE /api/native/devices/[id]`): browser session + `x-account`; lists only
  token suffix/scopes/timestamps; owner-scoped revoke and revoke-all.
- **Self-revoke** (`DELETE /api/native/device`): bearer token can revoke itself
  when the phone disconnects.
- **Events** (`POST /api/native/health-events`): bearer token with
  `health:import` scope only; validates the v1 contract (`lib/native/health-contract.mjs`),
  binds `sourceId` to the device, enforces per-device rate limit and rejects
  body mass unless that device opted in. Each event is fingerprinted with
  SHA-256 of a canonical form. `(deviceId, operationId, kind)` is unique:
  identical replay returns the same receipt (`duplicate: true`), different
  content with the same operation ID returns 409. Walk creation + receipt are
  one transaction; body-mass creation + receipt use `mutateBodyweightHistory`
  (locks user row, updates User.bodyweight). Retry never creates a duplicate.
  - Walking workout with distance → imported session (canonical metres/duration)
    if it does not overlap an existing walking record.
  - Missing distance, interval overlap (including a start inside the ±2 minute
    window) → receipt `review-required` (`missing-distance` / `overlap-review`),
    no session created. Ambiguous entries are never merged or double counted.
  - Body mass → imported once per UTC calendar day; an existing body-mass entry
    on that day (manual or imported) → receipt `review-required`
    (`body-mass-day-has-entry`), no entry created.
  - `delete-walk` / `delete-body-mass` → receipt `source-deleted-review`; the
    imported/manual records are **never** automatically deleted or modified.
- **Receipt lookup** (`GET /api/native/receipts/[opId]`): bearer token with
  `health:receipt:read`; only receipts owned by that device; foreign/unknown
  ids are 404. Cookies never authorize native endpoints.
- Tokens, challenge/code hashes and pairing rows are never included in the
  JSON backup export. Imported walking sessions and bodyweight entries are
  ordinary user records and are exported without device secrets.

### iOS companion source (`native/ios/RepnotchCompanion/`)

- SwiftUI app with three tabs: **Connection**, **Health import**, **More**.
- **Connection**: disconnected empty state with QR scanner (camera permission
  only when opened; simulator guidance when no camera), pasteable pairing link,
  manual HTTPS host + 8-character code, explicit optional body-mass switch,
  scope explanation; connected state shows host, device name, token suffix,
  scopes, body-mass status, queue count, "Sync queue now", "Clear local queue"
  explanation and "Disconnect & revoke" with confirmation. Disconnect asks the
  server to revoke, clears Keychain token, local queue, HealthKit anchors,
  preview and receipts; server history stays.
- **Host security** (`Pairing.swift`): requires verified HTTPS with no embedded
  credentials/query/fragment; plain HTTP is allowed only for loopback hosts in
  `DEBUG` builds. Ephemeral URLSession with no cookies/cache, TLS 1.2 minimum,
  and a delegate that refuses all HTTP redirects so bearer tokens/challenges
  cannot be forwarded cross-origin. Certificate failures show a clear message.
- **Keychain**: device token stored as a generic password with
  `kSecAttrAccessibleWhenUnlockedThisDeviceOnly`; never in UserDefaults/logs.
  The random source UUID is device identity (not a hardware serial).
- **Health import** (`HealthKitService.swift`): checks
  `HKHealthStore.isHealthDataAvailable()`, requests **read-only**
  `HKObjectType.workoutType()` and optionally body mass only when separately
  enabled; never requests write access, heart rate, location or unrelated
  metadata. Uses `HKAnchoredObjectQuery` bounded by a user-selected window
  (7/30/90/365 days, default 30) including deleted objects; the anchor is
  advanced only when the user confirms the preview. Walking workouts use
  recorded `totalDistance` in metres; missing distance is shown as "Distance
  unavailable" and sent as a review event, never fabricated. Body-mass samples
  use exact kg at sample date. Zero readable samples show "No readable samples
  yet; check Health permissions" — HealthKit does not reveal read grant/deny.
- **Preview / confirm**: fetching builds an in-memory preview only (counts +
  synthetic-style summaries); nothing is queued or sent until "Confirm & add to
  queue". Confirmed events + new/old anchors are written in **one atomic,
  file-protected JSON file** in Application Support (excluded from backups).
  Retries send the same operation UUID and body until a receipt is received;
  only then is the queue row removed.
- **Durable outbox** (`LocalStore.swift`): queue survives relaunch, offline
  periods, revoked token, timeout after commit and malformed responses; a
  conflict/permanent error leaves the row queued with visible error/attempts,
  no silent discard. No payload mutation on retry.
- **Operation identity**: walking/body-mass/deletion operation UUIDs are
  deterministic (SHA-256 namespace of paired sourceId + kind + HealthKit's own
  UUID), so re-reading the same sample after reinstall/re-pair produces the same
  operation ID and the host deduplicates it.
- **More**: local device info (host, source ID, token suffix, scopes, queue
  count), privacy explanation and receipt-review explanation. No analytics,
  ads, tracking, certificates or store submission.
- **Watch**: not shipped. A Watch set-logging companion would require an
  explicit server-authoritative single-writer ownership handoff protocol with
  fencing, durable native outbox and proven recovery so it can never become a
  second writer beside the browser IndexedDB draft. That protocol is not
  implemented or proven here, so no Watch target, read-only preview or fake
  sync is claimed.

## Verification actually performed

Environment: Apple Silicon macOS, **Xcode 27.1 / iOS 27.1 SDK** selected via
`DEVELOPER_DIR` (the machine's default `xcode-select` pointed at Xcode 26.4.1,
whose SDK 26.4 could not see the installed iOS 27 simulator runtimes). A dedicated simulator device
`Repnotch Companion Test` (iPhone 17, iOS 27.0 runtime) was created for this
check, then shut down and deleted; no other simulator was touched.

| Check                                                  | Command / method                                                                               | Result                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pure JS contract                                       | `node --test native/contract.test.mjs`                                                         | 6/6 passed (fixture, unknown distance, body-mass opt-in, deletion review, idempotency/conflict, invalid payloads)                                                                                                                                                                                                                                           |
| Server integration                                     | `npx vitest run --config vitest.integration.config.ts tests/integration/native-health.test.ts` | 3/3 passed (challenge/code hashing, expiry, wrong/one-time/duplicate codes, revoke/re-pair/old-token rejection, owner-scoped receipts, walk/overlap/missing-distance/body-mass/day-duplicate/deletion review, opt-in enforcement, backup secret exclusion)                                                                                                  |
| Xcode project generation                               | `xcodegen generate` in `native/ios/RepnotchCompanion`                                          | generated `RepnotchCompanion.xcodeproj`                                                                                                                                                                                                                                                                                                                     |
| Simulator build                                        | `xcodebuild ... -destination 'platform=iOS Simulator,id=<dedicated iPhone 17>' build`          | **BUILD SUCCEEDED** (app + tests, Debug, arm64 simulator, health-kit read entitlement)                                                                                                                                                                                                                                                                      |
| Swift contract/store tests                             | `xcodebuild ... test`                                                                          | **6 tests, 0 failures, 0 skipped** (`Executed 6 tests, with 0 failures`) — fixture decode/validation, payload JSON shape (including distance null/delete `{}`), deterministic operation IDs, invalid sample rejection, pairing link + host policy (HTTPS/loopback/credentials/query), atomic local queue+anchor persistence/dedupe/retry error/remove/clear |
| App launch in simulator                                | `xcrun simctl install` + `launch app.repnotch.companion`                                       | launched (PID returned); Connection tab empty state rendered and captured as `docs/repnotch/screenshots/native-ios-connection-simulator.png`                                                                                                                                                                                                                |
| Physical iPhone / real HealthKit data / camera QR scan | —                                                                                              | **Not performed** (no physical device available and no real health data allowed)                                                                                                                                                                                                                                                                            |

Reproduce (macOS with Xcode + XcodeGen):

```bash
cd native/ios/RepnotchCompanion
xcodegen generate
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath /tmp/repnotch-ios-derived build
xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion \
  -destination 'platform=iOS Simulator,name=iPhone 17' \
  -derivedDataPath /tmp/repnotch-ios-derived test
```

Use your own available simulator name/OS (or create a disposable one). Select a
compatible Xcode via `DEVELOPER_DIR` if `xcode-select` points to an older SDK
that cannot see your installed simulator runtimes.

## What remains unverified / limitations

- **No physical iPhone test:** real HealthKit authorization prompts, a user's
  real walking workouts/body mass, camera QR scanning, Keychain on hardware,
  local-network prompts and iOS lifecycle/background behavior are untested on
  hardware. Simulator builds and pure/server tests do not substitute for that.
- **HealthKit queries were not exercised against real samples** in this
  environment. The anchored-query code compiles and handles the simulator
  "Health data not available" path in the UI; a synthetic test-only HealthKit
  sample harness was not built. The server ingestion path was exercised end to
  end with synthetic contract events.
- **No end-to-end UI pairing automation** was run between the simulator app and
  a live server; pairing exchange/revocation/events were verified through
  integration tests and the app UI was launched and inspected in its
  disconnected state.
- **No background sync:** confirmed queue entries flush on confirm, manual
  "Sync queue now" and app-active foreground best effort; HealthKit is never
  read in the background.
- **No Watch companion** (see above) and **no signed/App Store build**. No paid
  developer services were used. Release archives include native source only as
  experimental, clearly labelled, and are not required for the web release.
- If Apple signing/hardware is unavailable, release the verified web app as a
  prerelease and keep this companion experimental; do not mark native Health
  import as shipped/complete.

## Apple documentation consulted by design

- https://developer.apple.com/documentation/healthkit/authorizing-access-to-health-data
- https://developer.apple.com/documentation/healthkit/hkanchoredobjectquery
- https://developer.apple.com/documentation/healthkit/hkdeletedobject
- https://developer.apple.com/documentation/watchconnectivity/wcsession
- https://developer.apple.com/documentation/security/keychain-services
- https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity
