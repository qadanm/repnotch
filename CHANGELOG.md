# Changelog

## v0.3.0-beta.1 — Phase 4 field-ready prerelease

### Added

- **Pure day projection** (`projectDay`, `mayCreateNewDraft`, `walkTotals`) shared by Today and tests: verified owner + atomic IndexedDB draft/outbox read + confirmed sessions; unresolved finishes block a second draft inside the same store transaction (including a stale idle tab); exact receipts clear pending state.
- **Rebuilt Today** as a compact day agenda: planned machine day or walk-first day, confirmed partial/full session vs pending finish vs review, independent **Log walk** dialog from Today (today or earlier date), daily walk card with separate confirmed/pending/attention totals, Sync status bar + Sync and recovery sheet, week panel. Account/tools/legacy active session live under More; previous-account workouts hide on logout.
- **Field UX corrections**: blank load `—` placeholder and disabled steppers without a stack/value; 320px/200% header becomes static instead of sticky; concise Swap control with full accessible target; large diagram and dirty status in Details; Finish/Undo moved into Plan during focused rest; long converted loads (e.g. 24.95 kg) shrink instead of clipping; sticky preferences Apply bar sits above the mobile tab bar; progress point-only chart with actual reps and a separate unknown-equipment bucket; no name-fallback prefill.
- **Exact machine Details save**: changing the machine label and saving still persists seat/notes/pins for the target unit; switching variant/label loads that unit's own setup fields.
- **Native protocol v2** (additive migrations `20261222000000_phase4_native_integrity`, `20261222010000_phase4_watch_mirror`): persistent random `ServerInstance`, pseudonymous per-account bindings, device `deviceId`/`epoch`, stable `sampleKey`, `NativeHealthSample` and durable `NativeHealthReview`; v2 pairing returns a verified binding and rotates token/epoch under account+device locks; v1 remains compatible with duplicate active source still 409.
- **Owner review workflow**: `GET /api/native/reviews` and `POST /api/native/reviews/[id]/resolve` with `expectedRevision`, `idempotencyKey`, typed payloads and real actions (enter distance, keep existing, import separately, replace confirmed, review/remove linked import with explicit `confirmRemoval`, dismiss/rescan); legacy v1 receipts surface honestly without invented data; Settings section and More count link.
- **Read-only Watch mirror**: ephemeral sparse server projection (`POST/DELETE /api/native/watch/mirror`, `GET/DELETE /api/native/watch/projection`) with 60s TTL, monotonic session/epoch/seq, 409 on stale, cleared on disable/end/revoke/rotation; opt-in foreground PWA control in the Plan sheet (changes + 20s heartbeat, clear on disable/unmount/pagehide); phone `WatchMirrorBridge` and source-only watchOS target + shared contract. No writer role.
- **Protocol v2 iOS companion source**: Keychain credential with verified binding, partitioned checksummed local manifests (absent/loaded/corrupt/unsupported/failed; raw export; legacy quarantine), preview/resume/discard, bounded HealthKit pages (limit 100; no `HKObjectQueryNoLimit`), fixed-start incremental anchors, frozen-window backfill, deterministic identity (pseudonymous), exact-receipt guard requiring binding + operation + kind + canonical fingerprint (and `reviewDurablyStored` for reviews), backoff, pairing deep link and DEBUG live-simulator automation hook.
- **Portable evidence**: 30 Phase 4 production screenshots + connected iOS Simulator capture + manifest, recorded 44.6s production walkthrough MP4 + SRT captions, Phase 4 static demo parity (first visit, returning pins, pending state demonstration, rest, defer/undo, stable-ID edit, walks, progress, dark, units, reset/reload determinism) and rewritten product landing with full-size screenshot links, build SHA, explicit experimental native/Watch status, cost nuance and working install copy.
- **Release tooling**: `0.3.0-beta.1` version integrity; day-projection/watch-mirror contracts in `checks:repnotch` and CI; native archive staging includes `Shared`, `WatchSources`, `WatchResources`; walkthrough MP4/SRT staged as release assets.

### Changed

- PWA: no `/api/*` runtime caching; API responses send `Cache-Control: private, no-store`; page shell remains NetworkFirst. Profile save consumes its response body.
- Offline sync status shows `· Offline` rather than repeating the pending sentence.
- Today no longer shows the account email or legacy other-training form; More keeps them reachable.
- Machine Day review/progress copy uses human equipment labels and explicit unknown-identity text.
- E2E time-dependent Today flows pin a deterministic Monday clock or start from Train; FIT import expectations compute the browser-local date for UTC-midnight-adjacent fixtures; `openMachines` accepts the walk-first optional start.

### Fixed

- Machine setup entered together with a new machine label was silently dropped; label changes now load the target unit's own setup.
- KG-converted 5-character loads were clipped in the stepper.
- 200% text trust/header took over the viewport; preferences Apply was hidden behind the mobile tab bar.
- Session-cookie middleware returned 401 to cookie-less native routes; only the exact bearer/pairing paths bypass the cookie gate and enforce their own auth.
- Keychain credential dates lost sub-second precision; live simulator test now compares fields explicitly.

### Security / privacy

- Token, challenge/code hashes, pairing rows, native reviews and sample keys are excluded from backups; API responses are private/no-store and never cached by the service worker.
- Native ingest serializes via `User` → `Device` locks, revalidates token hash/epoch/revocation under the lock, and keeps receipt+sample+review+domain writes in one transaction; Apple Health XML/ZIP confirmation joins the same account lock.
- Watch projection contains no token, weight, reps, notes, photos or health values and expires within 60 seconds.

### Verification and limits

- Local final gate: unit 233 files / 5,458 tests; integration 77 files / 1,006 tests (native-health 7/7, machines 21/21); contracts 55 tests; Repnotch E2E 42/42; Machine Day 33 passed / 1 expected WebKit skip; upstream 83/83 UTC and 83/83 America/Los_Angeles; Swift contract/store 8/8 + live Simulator synthetic protocol v2 PASS; iOS Simulator build and watchOS Simulator-SDK build succeeded; Docker arm64 isolated backup/restore/restart flow passed. CI / Pages / release verification is recorded in `docs/repnotch/testing.md`.
- **Still unverified:** physical iPhone Safari/PWA, real VoiceOver/TalkBack, camera QR scan, real HealthKit samples/authorization, real Apple Health export, paired Watch hardware/runtime (no watchOS runtime installed), signed native/App Store distribution and live field visits. Web stays a prerelease; native and Watch stay experimental source-only.

## v0.2.0-beta.1 — Phase 3 candidate

### Added

- **State-driven Today** with one primary action: resume draft → completed today → planned lifting → walk-first → overview; explicit loading and local-storage recovery states; browser-local clock refresh across midnight/visibility. No marketing hero, forced questionnaire or body-metric gate inside the signed-in app.
- **Focused app shell**: mobile Today/Train/History/More tab bar, desktop named rail, More page with every inherited feature, History/Progress tabs, and an immersive Machine Day chrome (Exit, x / 16 sets, Plan) with no theme/logout inside the workout.
- **Rebuilt Machine Day session**: station card with equipment diagram or private photo, compact setup row, Details sheet (identity, setup notes, one progression mode, secondary private photo), explicit optional effort, disabled-log reason, recorded sets sheet, Plan sheet, focused rest mode (+30s, Ready early, one readiness announcement, no auto-log, heading focus) and single compact sync/recovery status.
- **Offline set correction**: inline Edit in Recorded sets keyed by durable `localId`; saves only load/reps/effort through IndexedDB revision/lease, preserving typed inputs, rest deadline, order, current station, variant, machine and timestamps. Conflict/stale/no-op feedback.
- **Finished-history stale-edit guard**: optional expected-value token on `PATCH /api/sets/[id]`, checked under the existing session/set/goal lock order; 409 on another tab's change; legacy callers and immutable creation fingerprints stay intact.
- **Owner-only machine receipt** endpoint and Sync and recovery sheet: operation IDs, retry, receipt check (settles a lost-response finish), JSON recovery download, guarded discard for permanent refusals; retrying never mutates the immutable outbox payload.
- **16 original CC0 equipment diagrams** (8 stations × 2 variants) with manifest, static-markup/integrity tests, active-station display, and preserved removal of unresolved upstream exercise frames.
- **Versioned plan/display preferences** (`MachinePreference`, additive migration): training weekdays, walk goal on/off and metres, lb/kg display, preferred variant/machine, starting order; explicit Apply under More → Training preferences. New drafts freeze an immutable snapshot; active drafts/history are never rewritten. Old drafts stay valid and default to lb.
- **Unit-aware Machine Day** for lb and kg at UI edges (load entry, suggestions, sets, edit, details, review, weekly loads) with canonical storage and backup.
- **Progress by exact machine** on Progress: 4/12-week/all-time filters, exact machine selector/key, recorded-load chart only with two or more distinct dates, exact date/load/reps/effort table, and walking planned vs recorded by local date with manual/imported source.
- **Backup v20**: exports/imports machine preferences, keeps v19 physical-machine setup/variant fields, defaults older backups (v1–v19), rejects newer versions and invalid preferences before replacement.
- **Public product site** at `/about/` with the existing demo root preserved at `/`, local editorial/brand/font assets, exact Phase 3 production screenshots, internal-link/offline/axe verification, and a reusable static site staging script.
- **Phase 3 production screenshots** (20) recaptured from a known build SHA with manifest.
- Optional experimental native iOS companion work is tracked separately; see `docs/repnotch/native.md` and the testing document for what is proven versus hardware-blocked.

### Changed

- Package, lockfile and release metadata realigned through a version-integrity gate (`scripts/repnotch-version-check.mjs`).
- Primary action colour is ink-on-paper (inverted in dark mode); signal orange is an accent for progress, active state and pins.
- Explicit optional effort semantics: at least 2 reps left is evidence; fewer than 2 is persisted as 1 RIR; older unconfirmed `false` remains unknown and never unlocks an increase.
- Measurements/body metrics and Apple Health import live on Progress and in the walk card's collapsed Apple Health section, not in the active workout flow.
- Existing Phase 2 test suites were updated for intentional UX/copy changes and backup v20; no product coverage was removed.

## v0.1.0-beta.2 — Phase 2

- Independent public Repnotch source export, live static walkthrough, licenses/SBOM/notices, Docker self-host override, backup v19 machine setup fields, machine-key identity, offline drafts/outbox/photos, Apple Health overlap review and removal of unresolved upstream exercise frames.
