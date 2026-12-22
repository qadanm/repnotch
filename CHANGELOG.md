# Changelog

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
