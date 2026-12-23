# Changelog

## v0.6.0-beta.1 — Phase 7 gym-floor edition prerelease

### Added

- **Phase 7 interface and original art library:** warm-paper/evergreen/safety-orange semantic tokens in light and dark modes, Space Grotesk display hierarchy, sentence-case labels, 48 px controls / 56 px primary actions, responsive desktop rail + secondary column, and the 22-file original WebP illustration library (16 machine-variant portraits, four cardio portraits, pin-stack detail, editorial gym) integrated across Today, Train, equipment chooser/setup, rest, Plan, recorded sets, history, progress, cardio, auth and demo. Generic portraits never imply exact physical identity or valid setup; existing private device-local photos still take precedence, and 16 CC0 SVG fallback drawings remain.
- **Exact receipt reconciliation:** shared browser-safe canonical derivation (`lib/receipt-contract.mjs`) + Web Crypto SHA-256 hashes the exact server-normalized v2 lift/v3 cardio/v2 walk payload; server `/api/machines/receipt` checks under the owner lock and returns explicit `confirmed` (with verified digest), `review-required`, resolved review state, `stale-generation`, `conflict`, `unverified`, or minimal `not-found`; legacy v1 uses the documented exact-ID path (`legacy=1`) and is explicitly labelled. Client discriminated outcomes never mutate the immutable body; stale/conflict stop auto-retry, resolved reviews never resurrect, UUIDs stay under Technical details, and pending/transport errors remain pending.
- **Date-only history and timezone integrity:** date-only records keep their stored local calendar date in every viewer zone and show no invented clock; timed/legacy rows use the real instant in the selected zone. Shared helpers (`historySessionDateKey`, `hasRecordedClock`, `compareHistorySessions`, exact `localDate` month bounds + padded instant range union) power server query + UI; HistoryCalendar takes a server-rendered viewer-zone today key for stable hydration; a validated first-party `repnotch_tz` cookie feeds next-intl and server pages; history detail aligns to viewer zone through a validated `tz` handoff. Dedicated machine/cardio history views show exact-equipment groups, typed load primary with marked display conversion, actual machine count, modality/date-only/source/precision badges and no generic volume/1RM.
- **Optional cardio v3 follow-through:** equal 2×2 chooser with blank actuals; typed distance/speed unit switches convert physical distance (e.g. 1 mi → 1.609344 km) with a visible converted notice and drift-free canonical anchors, while editing records a new measurement; switching activity preserves common fields, clears incompatible settings/equipment and stale removed gym IDs; active invalid optional fields auto-open details and disable Save visibly.
- **Progress and optional cardio summary:** optional cardio progress grouped by activity and local date with actual duration, measured-only distance (never a fabricated zero), source labels, no planned-walk-day count and no default goal; existing legacy walk goal shown only as an opt-in note. Exact machine charts/tables and separate unknown table-only bucket preserved; display unit conversions are marked `≈`.
- **Current public demo/landing and refreshed covers:** standalone root demo rewritten around Phase 7 machine-first Today, four-type optional cardio, blank defaults, typed unit conversion, activity switch, overlap review, simulated pending → exact receipt once, honest recovery export (no personal data), simulated cold offline shell, same-alias two-gym isolation, explicit unknown, kg/lb display, dark theme and deterministic reload; all 22 images/font/logos embedded locally with zero remote requests. `/about/` landing refreshed with build SHA, current production captures, how-it-works, trust/self-host/backup v22/cost/limits, copy install commands and provenance. README cover/social previews regenerated from current production captures and brand tokens.
- **Fresh evidence and release assets:** 44 `p7-*.png` production screenshots from build `b9817b5` (manifest with SHA-256, viewport, theme, engine, fixture, build SHA; Phase 4/5 manifests preserved), 49.00 s 390×844 H.264 Phase 7 walkthrough MP4 + exact SRT captions, updated tap measurement script, Phase 7 provenance/license/SBOM updates and release staging including Phase 7 walkthrough, screenshot evidence ZIP, provenance and screenshots manifest.

### Changed

- Phase 7 UI surfaces use the shared semantic tokens and responsive spacing; settings import actions wrap instead of forcing horizontal scroll; More/preferences are compact and grouped with a sticky Apply footer above the mobile bar; auth screens use the new editorial layout; tracker/rest/plan/recorded/review colors and labels follow the palette and hierarchy.
- History calendar/list/detail date policy now distinguishes date-only from timed/legacy rows; Month query includes an exact localDate OR branch and post-filters in the viewer zone.
- Legacy docs/manifest terminology: Phase 7 current evidence is `manifest.json` with `p7-*`; Phase 4/5 are archive (`manifest-phase4.json`, `manifest-phase5.json`). README/CHANGELOG/docs/provenance/licenses and SBOM now describe Phase 7.
- All new copy translated in all 11 supported locale catalogs (ICU parity tests pass).

### Fixed

- **Supplied patch 01 / audit regressions:** half-hour DST folds (Australia/Lord_Howe) and invalid calendar dates now validate correctly; stale prior-generation v2/v3 replay is fenced under the owner lock before exact replay; inactive cardio fields no longer disable Save after activity switching; v3 gym ownership is rechecked inside the owner-locked transaction before review/mutation; setup generation is fenced.
- **Hydration and timezone mismatch:** date/clock mismatch on History at UTC-server vs browser-zone boundaries fixed via server today-key handoff + validated timezone cookie/provider; stale draft/day computations in Today/week/tracker/history use explicit zones; no global suppressHydrationWarning for the calendar mismatch.
- **History projections:** machine rows no longer show as “Free session” with generic volume or `0 min`; date-only cardio no longer shows a UTC-noon fake time; typed loads and measured distances remain primary with marked conversion.
- **Cardio/unit/validation:** hidden invalid fields, silent numeric reinterpretation on mi/km change, stale gym reference, and preserving fields across modality switches fixed with tests.
- **Responsive settings:** Strong CSV import action wrapping removes the 504 px overflow; 320/390/430 checks cover Settings, More, preferences and Today.
- **Setup/save misleading state:** a setup row saved earlier no longer announces “Setup saved” when merely opening an unidentified machine; known/unknown identity text, chooser and blank unknown load are explicit.
- **Receipt consistency:** raw v3 cardio requests with unowned gyms return 403 before creating a review; stored missing fingerprint → explicit unverified; changed fingerprint → 409 conflict; stale generation → stale-generation even if the op was relinked; resolved review outcomes project without creating new sessions.

### Verification and limits

- Final local gate on production code `b9817b53283e7293b85ee2644adbf2239c751795`: typecheck/lint clean (only inherited `lib/import/gpx.ts` unused-var warning); build exit 0; unit **246 files / 5,705 tests**; real PostgreSQL 18.1 integration (53 migrations) **83 files / 1,031 tests**; `checks:repnotch` exit 0 with axe **0 violations in 10 demo states** and staged site `SITE PASS` (56 files); Repnotch Chromium+WebKit **53 passed / 1 expected WebKit offline skip**; Machines Chromium+WebKit **39 passed / 1 expected skip**; upstream suite **92/92 in TZ=UTC** and **92/92 in TZ=America/Los_Angeles**. Measured taps at 390×844: Today→active 1, prefilled Log 1, resume 1, choose known exact machine 2, swap 1, Do later 1, Undo defer 1, correct earlier set 3 + typing, Add cardio→choose→Save 3 + input, pending receipt check 2, no stray Start button when pending.
- Docker smoke on CI `linux/amd64` covers production image build/migrations/health/auth; local arm64 Colima field rehearsal was not repeated in Phase 7 (last local field flow was Phase 6). No Phase 7 native simulator/watchOS build was run; native/Watch remain experimental source-only from Phase 6. Physical iPhone Safari/PWA, real keyboard, VoiceOver/TalkBack, real HealthKit/Apple Health export, camera QR, signed builds, paired Watch runtime/hardware and three real gym visits remain unverified, so this is a **prerelease**, not a stable/production claim.
- Historical Phase 4/5 screenshots and walkthrough videos remain preserved and labelled historical; current Phase 7 evidence is the 44 `p7-*` screenshots and `repnotch-phase7-walkthrough.mp4`/`.srt`.

## v0.5.0-beta.1 — Phase 6 machine-first prerelease

### Added

- **Machine-first Today:** Today always prioritizes the machine workout (start, resume, review finish, view session). Off-plan days say “No machine workout planned” with “Start machine workout” and never promote walking; optional cardio is a separate section with recent confirmed activity and distinct pending/review counts. New accounts default to no daily walk goal (`walkGoalEnabled` SQL/code default false only; existing explicit preferences and all historical/imported walks remain untouched).
- **Optional cardio v3:** Add cardio offers Walk, Treadmill, Stationary bike and Elliptical equally with blank duration/distance; actual duration required; optional typed distance/unit, date, explicit start time, gym and applicable machine settings. Local date/zone/precision preserved, DST gaps/ambiguities rejected, IndexedDB commit before async flush; existing Session/Set/outbox path reused and v1/v2 operations/fingerprints unchanged.
- **Typed history and dedicated renderers:** `Set.cardioActivity`, `Set.enteredDistance`, `Set.enteredDistanceUnit`; dedicated cardio history (modality, actual date/duration, typed distance with display-only toggle, source/precision, review state, no strength metrics) and machine strength history (frozen station order, exact equipment groups, typed load primary with secondary conversion, explicit unknown, no generic volume/1RM). Generic live/imported cardio keeps track charts/settings/totals. Strength PATCH derives canonical kg from strict typed load, rejects mismatches, clears stale typed metadata on weight change, preserves canonical+typed on no-op edits and includes typed values in the stale guard.
- **Durable receipts/reviews/backup v22:** Owner/generation/fingerprint receipt projection; no resurrection after resolved reviews; resolution fingerprint conflicts on changed retries; target/revision/provenance revalidation; source deletion never removes manual linked records; symmetric cardio-family overlap; backup v22 typed cardio + sanitized review payloads with validated portable relink/gym-name mapping, raw-ref/unknown-field/secret rejection before purge, v1–v21 still import. Additive migration `20261222150000_phase6_optional_cardio_integrity`.
- **Exact equipment chooser and conservative progress:** same-gym/station-variant active equipment ordered recent then alphabetical, duplicate-label disambiguation, archived hidden, explicit “Use without identifying”; progress shows typed loads, hides charts for unknown equipment and keeps actual reps.
- **All new copy translated across 11 locales** (ICU parity 2074 tests).

### Verification and limits

- Unit 243 files/5633 tests; integration 81 files/1025 tests; typecheck/lint/build clean; `checks:repnotch` exit 0; E2E Repnotch Chromium+WebKit 47 passed/1 skipped, Machines 39 passed/1 skipped, upstream 89/89 in UTC and America/Los_Angeles.
- Native (optional, experimental source-only): Xcode 27.1 iOS 27.0 simulator tests 10 (1 live-server test skipped), 0 failures; watchOS SDK build succeeded (no runtime/paired hardware run).
- Docker field rehearsal: production arm64 container built, 52 migrations applied, health 200; real Playwright flow (signup, optional cardio, machine set, machine history, two-gym same-alias isolation, v22 backup export with SHA-256, restore into isolated second Compose project/DB, restart persistence) passed. The UTC-server hydration mismatch exposed by the rehearsal was fixed; the final Docker re-run after the fix was blocked by the local resource gate and left to CI Docker smoke.
- Physical iPhone Safari/PWA, VoiceOver/TalkBack, real HealthKit/camera QR/signed builds/paired Watch/hardware and field visits remain unverified. Phase 6 screenshot recapture, updated static demo copy and a new Phase 6 walkthrough video were not produced before cutoff; historical Phase 4/5 media remain labelled as such.

## v0.4.0-beta.1 — Phase 5 field-ready prerelease

### Added

- **Physical identity v2:** `gymId` + `GymEquipment.id` is the durable machine identity; aliases are optional repeatable labels (1–60 chars), renames/seats/units preserve the ID, archived gear rejects new setup edits while frozen pending lift writes may commit, and explicit unknown gear is a discriminated state with blank load, no pin suggestion and a separate progress bucket. Snapshot history and prefill use only the selected/frozen gym and exact equipment row; default gym is created for brand-new accounts. Progress groups by `equipment:<gymId>:<equipmentId>` with alias/gym labels and newest-first table.
- **Draft/outbox v2 and gym freeze:** new drafts capture owner context, generation, selected gym and per-set equipment/typed-load metadata at Start. Changing gym while a draft is active asks “Use this gym for your next workout?” and only affects the next session; resuming a frozen draft fetches its original gym snapshot from the private `GET /api/machines/snapshot?gymId=` route. Legacy v1 lift/setup writes reject 409 on multi-gym/restored accounts; exact committed receipts still replay idempotently.
- **Walk calendar integrity and symmetric overlap review:** explicit local date, IANA zone and precision on walks; completion-day projection; blank walk fields with explicit 1 mi preset; local IndexedDB commit closes the dialog before asynchronous flush. Manual date-only walks use their captured zone as fallback when compared with measured native/imported walks; manual-after-native and native-after-manual both create durable reviews (`manual:<opId>` idempotent), while multiple explicit manual walks in one day remain allowed. Resolving a manual overlap review as a separate walk keeps manual provenance.
- **Exact typed load:** input strings with `lb`/`kg` and at most two decimals are retained beside canonical rational kilograms (no display round-trip drift); UI only sends typed metadata after an edit/step, writes remain bounded and validated server-side.
- **Backup v21:** portable native provenance (binding refs, receipts, samples, open/resolved reviews with typed payload session/bodyweight references), raw recursive forbidden-secret scan before schema stripping, duplicate/business-key/corrupt-link validation before any purge, transactional relink to new session/bodyweight IDs, revoked placeholder devices (`epoch+1`, `tokenLast4 ----`, random unused hash), cross-binding downgrade to `review-required` + imported provenance, Watch generation high-water preservation, and `ownerGeneration`/`restoredAt` increment to fence stale offline work. Older v1–v20 backups still import; v22+ refused.
- **Fail-closed offline privacy:** service worker caches only public versioned static assets and `/offline.html`; authenticated HTML/RSC/JSON and APIs are never cached. Pages and APIs send `Cache-Control: private, no-store`; custom worker handles offline navigation with the generic public shell and purges obsolete caches. Logout/account switch broadcasts across tabs, clears private DOM synchronously and navigates fully; offline logout marks `repnotch-logout-pending`, shows the generic shell and the next online request completes sign-out/clears cookies.
- **Server-fenced read-only Watch mirror:** start allocates monotonic owner-wide generation + random `mirrorId`; publish requires exact active lease/session/epoch/owner generation with strictly increasing `seq` (exact retry idempotent, conflicting duplicate 409); stop persists exact-generation tombstones; stale stop cannot touch a newer lease; rotation/revocation/restore fence instead of deleting the row; projection rechecks token/scope/epoch/owner generation/lease in one transaction. PWA stores leases in `sessionStorage`, reuses only valid unexpired leases, gates responses by generation and stops exact leases. Swift receiver persists ordered state incl. clear tombstones across restarts, rejects stale clears/snapshots, shows `Last updated …` and honest expired copy, adds bounded user-initiated Refresh and never gets token/writer authority.
- **Native pairing/queue UX:** deep links open a candidate-host/account confirmation sheet instead of auto-exchanging; default device label is generic; Disconnect revokes the token and keeps the inactive queue/preview/anchors in its original verified partition, with separate counted/confirmed Clear, raw export and count preview; watch bridge reset on credential change and generation-gated polling.
- **Session-scoped Today flow:** finishing online returns to Today with a one-time session handoff notice (no stale saved toast on hard reload); offline finish keeps the local queued shell visible instead of attempting cached navigation; Today has one walk entry and a compact gym selector.

### Changed

- Backup v21 / `ownerGeneration` fencing; `/api/machines` v2 bodies; `/api/machines/setup` v2 bodies and gym-specific response; `/api/machines/snapshot` private route added.
- Device rows/mirrors on revoke/rotation are retained as tombstones; tests updated from row deletion to `stoppedAt` fence assertions.
- Existing Phase 4 demo and historical evidence remain in the repository; Phase 5 adds new captures/docs and keeps the prerelease label.

### Fixed

- New accounts could start a v2 draft with no gym and then fail every lift with a `gymId null` validation error; snapshots now create/return the default gym before the first write.
- Finishing an offline workout attempted a client navigation to uncached Today; it now stays in the loaded local shell with queued status, while cold offline reload always shows the generic public shell.
- Client-minted equipment names used raw station keys (`chest-press`) instead of human variant labels; now uses variant names.
- Manual-after-native/native-after-manual date-only overlap misses (captured manual zone was dropped and date-only rows were outside timestamp windows) fixed in the shared overlap helper.
- Progress no longer relabels another gym’s sets as unknown; gym-less legacy rows remain unknown, selected-gym rows stay exact by equipment ID.
- Raw secret keys in backup JSON could be stripped before validation; now scanned on the raw tree first.
- WebKit refusing offline navigation after logout/account switch could leave prior DOM visible; fail-closed shell replacement now wipes private DOM synchronously before navigation.

### Verification and limits

- See [docs/repnotch/testing.md](docs/repnotch/testing.md) Phase 5 section for exact command results, counts, failures and environment. Physical iPhone Safari/PWA install, real on-screen keyboard, VoiceOver/TalkBack, real HealthKit authorization/samples, real Apple Health export, paired Watch runtime, signed native builds and three real field visits remain unverified; native/Watch remain experimental source-only and this is a prerelease, not a stable/production claim.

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
