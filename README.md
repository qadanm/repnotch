<p align="center">
  <img src="repnotch/brand/readme.png" alt="Repnotch — Your last set, right where you left it." width="100%">
</p>

# Repnotch

**Machine-first training log. Optional cardio. Your server.** Know your machine. Keep your progress. Repnotch remembers each physical machine, its seat, pads and real stack pins, keeps actual recorded loads and optional cardio (walk, treadmill, stationary bike, elliptical) separate and honest, recovers offline work without duplicates, and stays free, open-source, self-hosted and local-first. No ads, tracking, billing, walk goals or required AI.

[Try the demo](https://qadanm.github.io/repnotch/) · [Product site](https://qadanm.github.io/repnotch/about/) · [Self-host guide](docs/repnotch/self-host.md) · [Architecture](ARCHITECTURE.md) · [Releases](https://github.com/qadanm/repnotch/releases)

<p align="center">
  <img src="docs/repnotch/screenshots/p5-today-two-gyms-390.png" alt="Phase 5 Today screen with a Gym selector showing Riverside, one Log walk action and the compact week panel" width="260">
  <img src="docs/repnotch/screenshots/p5-known-alias-prefill-390.png" alt="Phase 5 returning Riverside leg press: alias Near window, seat 4, previous 50 lb and prefilled 55 lb next pin" width="260">
  <img src="docs/repnotch/screenshots/p5-rest-390.png" alt="Phase 5 focused rest with absolute timer, +30s, Ready early and Up next Leg press set 2 of 2" width="260">
</p>

_Actual **Phase 5** production captures from the signed-in web app with synthetic accounts and a disposable database (Chromium, 390×844 CSS viewport). The [screenshot manifest](docs/repnotch/screenshots/manifest.json) records web build commit `7c4c3d933830598a41dcc6fa0f39ad5dd0411122`, capture time, engine, viewport, surface, theme and synthetic fixture for every file; Phase 4 captures remain in the directory and `manifest-phase4.json`. The [standalone demo](https://qadanm.github.io/repnotch/) is a separate synthetic walkthrough, not the signed-in app._

## What it solves

- **Today is machine-first.** A planned machine day starts with **Start workout**; any day offers **Start machine workout** as the primary action. Optional cardio (walk, treadmill, stationary bike, elliptical) is a separate section with Add cardio, recent confirmed activity, and distinct pending/review counts — never a required daily walk or cardio pressure. Pending finishes, confirmed sessions and review states come from verified owner state plus one atomic IndexedDB draft/outbox read — never from optimistic UI. Previous-account workouts are hidden on logout/account switch; account/utility links live under More.
- **Machine Day is built around the next set.** An immersive header (Exit, x / 16 sets, Plan, and a progress rail), one station card, a Details sheet and a focused rest mode. At 320px or 200% text the header becomes static instead of consuming the viewport. Blank loads show `—`; steppers wait until they have a real stack or value; long converted loads such as 24.95 kg stay unclipped.
- **Real pins, not invented stacks.** Configure actual pin weights for each physical machine. After two sets at the same load with 12+ reps and confirmed "at least 2 reps left", the next real pin is suggested only when it is at most 10% heavier; otherwise the reason is shown (top pin, gap too large, changed stack, repeat). First visits leave the load blank. Every suggestion is editable.
- **Exact physical identity (Phase 5).** The stable identity is the account-owned `gymId` + `GymEquipment.id`, never a station key or label. Each gym can reuse the same human alias (`Near window`) without sharing setup, history, progress or prefill. A new draft freezes its owner/generation and selected gym at Start; changing gym on Today asks to use it for the next workout and never rewrites the active draft or queued outbox bytes. First visits show a gym-labelled physical gear selector: choose/identify a machine or explicitly **Use without identifying** (blank load, no pin suggestion, separate unknown progress group). A machine alias is optional (1–60 chars), renames/seats/units keep the same ID, archived gear rejects new setup edits while frozen pending lifts may still commit, and manual machine labels keep their entered setup. Legacy v1 writes are fenced on multi-gym/restored accounts; exact old receipts still replay.
- **Optional effort, never assumed.** Effort is Not recorded, At least 2 reps left, or Fewer than 2 reps left. Older unconfirmed `false` effort stays unknown; only explicit positive evidence can unlock a pin increase.
- **Correct any unsubmitted set.** Recorded sets open in a sheet; Edit is keyed by the set's durable `localId`. Saving changes only load, reps and effort — current typed inputs, rest deadline, order, variant, machine, timestamps and other sets stay intact. This works offline and persists in IndexedDB.
- **Busy equipment without losing work.** Do later moves the current station behind the remaining work with an inline Undo. Swap is allowed only before the first set. Rest has an absolute deadline, +30s and Ready early; reaching zero announces readiness once and never auto-logs a set or raises the keyboard. Finish/Undo live in the Plan sheet during focused rest so the timer stays uncluttered.
- **Optional cardio with honest measurements.** Add cardio offers Walk, Treadmill, Stationary bike and Elliptical equally, starts with blank duration/distance, requires actual duration and records optional measured distance/unit, explicit date, optional start time, gym and applicable machine settings. Entries commit durably to IndexedDB before closing, with network flush running asynchronously. Local date, IANA zone and `interval`/`date-only` precision are preserved; DST gaps/ambiguous times are rejected rather than guessed. Manual records stay separate; cross-source same-family overlap (walking/cycling/elliptical) becomes a durable symmetric owner review — never an automatic merge. Legacy walks, imports and explicit preferences are preserved.
- **Local-first recovery you can inspect.** Workouts, walks and setup changes are immutable outbox operations with one UUID and payload. A compact status bar opens a **Sync and recovery** sheet with operation IDs, the error, retry, an owner-only save-receipt check (for a lost response), a JSON recovery download and a guarded discard only for permanent refusals. A queued or refused finish blocks a new draft inside the same IndexedDB transaction, including from a stale idle tab. Stale drafts older than a day are visibly marked.
- **Plan preferences you control.** Under More → Training preferences: planned lifting weekdays, walk goal on/off and target (stored in metres), lb/kg display, preferred variant and machine per station, and starting order. Changes show a dirty state with a sticky Apply bar above the mobile tab bar. A new draft freezes an immutable plan/display snapshot; changing preferences never rewrites an active draft or history.
- **Progress by exact physical gear.** Completed sets at the selected gym group by `equipment:<gymId>:<equipmentId>` (with full alias and gym label) while gym-less/legacy or explicit unknown rows stay in separate `unknown:<exercise>` groups and never feed prefill/charts. Includes 4-week, 12-week and all-time filters, a compact point-only recorded-load chart with actual reps when at least two dates exist, a newest-first date/load/reps/effort table, and walking by explicit local date. Exact typed loads (e.g. `40 kg`, `55 lb`, `42.5 lb`) keep their entered string/unit and rational canonical kilograms without display round-trip drift.
- **Original equipment recognition art.** 16 original generic SVG diagrams (8 stations × 2 variants, CC0-1.0) live under `public/repnotch/machines/`; they help pick a machine, never claim a manufacturer model or setup instruction. A device-local private photo takes precedence. Removed upstream exercise frames are never restored.
- **Backup v21 with portable native provenance.** JSON export/import includes machine preferences, physical setup fields, gym/session calendar metadata, typed-load metadata and portable native Health provenance (devices as binding refs, receipts, samples and open/resolved reviews with typed session/bodyweight links). Restore is one owner-locked transaction: it purges/replaces safely, relinks review payload references to new IDs, restores devices revoked with placeholder hashes and `epoch+1`, downgrades cross-binding receipts to `review-required` with imported provenance, refuses duplicate IDs/corrupt links/forbidden keys recursively (before any purge), preserves the Watch generation high-water and increments `ownerGeneration`/`restoredAt` to fence stale offline work. Older backups (v1–v20) still import with defaults; newer versions are refused. Bearer tokens, token hashes, pairing codes/challenges/hashes, auth secrets and ephemeral Watch leases are never exported; device-local drafts/outbox/photos stay on the device.
- **Optional experimental iPhone companion + durable reviews.** Source-only SwiftUI protocol v2 companion with verified server/account/device bindings, Keychain-held credentials, partitioned checksummed local queue, bounded paged HealthKit reads (no `HKObjectQueryNoLimit`), and exact-receipt removal. Phase 5 adds an explicit deep-link host/account confirmation sheet (no automatic pairing or Health request), generic default device labels, and Disconnect that revokes the token while retaining the inactive verified queue in its original partition; clearing is a separate action with item count, preview, confirmation and raw export. Walking/body-mass overlap, missing distance, existing body-mass day, duplicate sample and source-deletion events become durable owner reviews in Settings → Imports to review — never automatic merges or deletions. See [native.md](docs/repnotch/native.md) for what is proven and what remains hardware-unverified.
- **Experimental read-only Watch mirror with server lease fencing.** The PWA explicitly starts a short-lived lease; the server allocates a monotonic owner-wide generation and random `mirrorId`, and publish/stop must match that exact lease with strictly increasing sequence (exact retry idempotent, conflicting duplicate 409, legacy body 409 upgrade). Stops persist generation tombstones and rotation/revocation/restore keep the fence instead of deleting it. The phone carries generation/seq/expiry to the Watch; the Watch receiver persists ordered state including clear tombstones across restarts, rejects stale clears/snapshots, shows “Last updated …” and an expired “Open Repnotch on your phone” state, and offers only bounded user-initiated Refresh plus read-only display. No Watch token, logging control, writer or mutation endpoint exists.
- **Portable, private and fail-closed offline policy.** Mobile bottom tabs (Today, Train, History, More), a named rail and every inherited account/history/program/coach/catalog/settings/import feature remain reachable. The service worker never caches authenticated HTML, RSC, JSON, photos, backups, pairing or API responses: only public versioned static assets and `/offline.html` are cached. Offline navigation returns the generic public shell with no private identity/body/history; an already-loaded open tab keeps working locally and offline finish keeps the durable queued shell visible. Pages and APIs send `Cache-Control: private, no-store`. Logout/account switch broadcasts across tabs, synchronously wipes private DOM and does full navigation; offline logout sets a non-secret pending marker, shows the generic shell and the next online request completes sign-out/clears cookies. Cold offline reload never displays private cached HTML; durable drafts/outbox stay in IndexedDB for the same verified account. Keyboard focus, 44px targets, 200% text, dark theme and 11 locale catalogs are tested; see [accessibility](docs/repnotch/accessibility.md).

## How the local-first flow fits together

```text
Phone / browser (account-scoped)                    Self-hosted server
┌─────────────────────────────────────┐             ┌──────────────────────────────┐
│ Today + Machine Day UI              │             │ Next.js route handlers       │
│                                     │  HTTPS      │  /api/machines               │
│ IndexedDB "GymCoachDB"              │ ──────────▶ │   importKey + fingerprint    │
│  machineDrafts   (revision+lease)   │             │  /api/machines/receipt       │
│  machineOutbox   (immutable body)   │ ◀────────── │  /api/machines/preferences   │
│  machinePhotos   (device only)      │  receipt    │  /api/machines/setup         │
│ Service worker: public static only  │             │  /api/backup (v21)           │
│  (no /api/* CacheStorage)           │             │  /api/native/* (experimental)│
└─────────────────────────────────────┘             └──────────────┬───────────────┘
                                                                   │ Prisma 7
                                                            PostgreSQL 16
```

One draft exists per account. Each mutation checks its revision and tab lease inside an IndexedDB transaction. Finishing freezes the draft into one outbox row and clears the draft atomically. The server validates, locks the account and stores the session under `machines:<operation UUID>` with a canonical fingerprint; an identical retry returns the same session, while changed content on that key returns 409. A finished session is corrected through the history editor, which sends an expected-value token so a stale tab gets 409 instead of overwriting. Native walk ingest and the Apple Health XML/ZIP batch share the same account lock; review resolution is optimistic-revision guarded. See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/repnotch/architecture.md](docs/repnotch/architecture.md).

## Quickstart

### 1. Standalone synthetic walkthrough (no server)

Open **[the live static demo](https://qadanm.github.io/repnotch/)**, or run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html`. It is a static synthetic walkthrough of the Phase 5 UI (first visit, returning known pins, two gyms sharing one alias, explicit unidentified gear with blank load, pending finish demonstration, blank walk dialog with explicit 1 mi preset, stale Watch-mirror contract state, rest, defer/undo, stable-ID edit, walks, progress, dark theme, kg/lb display), makes no network requests, has no account and resets on reload. The product landing page is **[qadanm.github.io/repnotch/about/](https://qadanm.github.io/repnotch/about/)**.

### 2. Self-host the real app (Docker Compose)

Requires Docker Compose 2.24.4+ (for `!override`). The override builds your local source instead of pulling an upstream image and binds the app to loopback only.

```bash
git clone https://github.com/qadanm/repnotch.git repnotch
cd repnotch
printf 'POSTGRES_PASSWORD=%s\nJWT_SECRET=%s\nLLM_PROVIDER=demo\n' \
  "$(openssl rand -hex 24)" "$(openssl rand -base64 48)" > .env
chmod 600 .env
docker compose -f docker-compose.selfhost.yml -f compose.repnotch.yml \
  -p repnotch up -d --build
# open http://127.0.0.1:3000
```

`LLM_PROVIDER=demo` gives offline canned answers on the optional Coach/Chat screens. Omit it or configure a provider key only if you want a real AI coach; no key is required for lifting, walking, history, progress, imports, backup or self-hosting. For private HTTPS on an iPhone, backup/restore, upgrade/rollback, Apple Health export steps and the manual physical-device checklist, read [docs/repnotch/self-host.md](docs/repnotch/self-host.md).

The app is free and open source; you provide the server. Infrastructure (a VPS or home machine, domain, TLS) and optional Apple developer provisioning for the experimental companion may cost money.

## Current release and supported environment

| Surface                    | Status in `v0.5.0-beta.1`                                                | Evidence / limits                                                                                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app + PWA              | **Prerelease** — core supported surface                                  | Chromium + WebKit production-build E2E matrices, unit/integration suites, local Docker arm64 field flow and CI `linux/amd64` smoke. Physical iPhone Safari/PWA, real camera input and screen-reader sessions remain manual field gaps.                         |
| Self-hosting               | Docker Compose + PostgreSQL 16, loopback default, optional reverse proxy | Local arm64 isolated Phase 5 deployment, cross-account v21 restore in the deployed container, v22 refusal, restart persistence (isolated second project blocked locally by resource gate); CI `linux/amd64` Docker smoke.                                      |
| Experimental iOS companion | **Source-only, experimental**                                            | Xcode 27.1 / iOS 27.1 SDK build; **9** Swift contract/store tests passed + 1 live test skipped on a disposable iPhone 18 Pro simulator (Phase 4 live simulator evidence is historical). No physical iPhone, real HealthKit samples, camera QR or signed build. |
| Experimental Watch mirror  | **Source-only, read-only, experimental**                                 | watchOS target compiles against watchOS 27.0 Simulator SDK; shared JS/Swift mirror contract + ordered-receiver tombstone tests pass. No watchOS runtime installed, no paired Watch hardware run, no Watch logging or writer.                                   |
| Accessibility              | Automated checks pass; manual screen-reader/device passes pending        | axe 0 violations on demo states and landing; 320/390/430/desktop, short landscape, 200% text, keyboard focus, reduced motion, dark theme covered. VoiceOver/TalkBack on real devices is unverified.                                                            |
| Locales                    | 11 catalogs                                                              | Existing i18n parity tests; new Phase 4/5 English strings fall back where translations are absent.                                                                                                                                                             |

## Phase 5 — field-ready integrity (v0.4.0-beta.1)

Phase 5 makes physical identity, calendar truth, backup/restore, offline privacy and the experimental Watch handoff safe enough to trust beyond a demo. It is still a **prerelease**: the physical iPhone Safari/PWA install, real screen-reader sessions, real HealthKit samples/authorization, paired Watch runtime, signed builds and three real field visits remain manual gates.

- **Migrations (additive only):** `20261222120000_phase5_identity_integrity` adds `User.ownerGeneration/restoredAt`, `GymEquipment.alias/archivedAt`, `Session.localDate/timeZone/datePrecision`, `Set.enteredWeight/enteredUnit`, `NativeHealthSample.provenance`, `NativeHealthReview.provenance/sourceOperationId` and mirror fence columns; `20261222130000_phase5_watch_mirror_fence` adds `User.watchMirrorGeneration` and `NativeWatchMirror.ownerGeneration`. Existing rows are untouched and older backups still restore.
- **Offline client upgrade:** old IndexedDB drafts/outbox v1 remain readable. v2 drafts freeze gym/equipment identity and are built into v2 lift/setup/walk operations; legacy v1 payloads on a multi-gym or restored account are rejected 409 for recovery/review rather than guessed against the active gym. Complete already-synced or queued work before switching origin/host, and keep device-local photos exported separately.
- **Backup version:** now **v21**. v1–v20 still import; v22+ is refused. A v21 restore changes `ownerGeneration`, so stale queued v2 clients are fenced and need review/refresh. Read [self-host.md](docs/repnotch/self-host.md) for upgrade/rollback and backup rehearsal commands.
- **Look at the evidence:** [testing.md](docs/repnotch/testing.md) records exact Phase 5 commands/results and blocked hardware gates; [native.md](docs/repnotch/native.md) documents the lease/deep-link/disconnect changes; [privacy.md](docs/repnotch/privacy.md) documents the fail-closed offline policy; and the [Phase 5 screenshot manifest](docs/repnotch/screenshots/manifest.json) records production captures from synthetic accounts.

## Verification snapshot (local final gate)

Exact Phase 5 evidence, failures fixed, environment and limitations are recorded in [docs/repnotch/testing.md](docs/repnotch/testing.md); Phase 4 history remains below that section. Local results on web build `7c4c3d933830598a41dcc6fa0f39ad5dd0411122` (branch `phase5/field-ready`):

- `npm run typecheck`, `npm run lint` (only the inherited unused-variable warning in `lib/import/gpx.ts`), `npm run build` pass.
- Unit/component: **238 files / 5,479 tests passed**. Integration against disposable PostgreSQL: **79 files / 1,015 tests passed** (adds Phase 5 two-gym identity, typed load, archived/unknown/legacy fencing, symmetric walk overlap/review, backup v21 native provenance/relink/cross-binding/corruption, Watch mirror leases/revocation/owner-generation fences).
- `npm run checks:repnotch` exit 0: version `0.4.0-beta.1`; **55/55** pure contract tests (decisions 15, read model 14, day projection 15, watch mirror 5, native contract 6); showcase walkthrough **7 widths** plus same-alias/unknown/stale-mirror scenarios; axe **0 violations in 7 demo states**; staged site **31 files** with `SITE PASS` at 390 and 1440 (axe 0, fonts/links/images/copy button/build SHA verified, no overflow or remote requests).
- Browser matrices (production build + PostgreSQL): **Repnotch Chromium 24/24** and **WebKit 23 passed + 1 expected skip** (generic cold-offline navigation is skipped in WebKit’s Playwright build; offline logout fail-closed and no-private-cache policy are still verified there). **Machine Day Chromium 20/20** and **WebKit 19 passed + 1 expected skip** (inherited offline-reload skip; one observed WebKit main-path Finish flake passed in isolation and in the subsequent full run). Upstream Playwright suite: **89/89 under UTC** and **89/89 under America/Los_Angeles**.
- Native: iOS companion target builds with Xcode 27.1 / iOS 27.1 SDK; Swift contract/store tests **9 passed + 1 live test skipped** on a disposable iPhone 18 Pro simulator (booted and shut down; live test requires explicit config). Watch target builds against watchOS 27.0 Simulator SDK; no watchOS runtime or paired Watch hardware. No new native runtime screenshot is claimed for Phase 5; the Phase 4 simulator capture remains historical.
- Docker (local arm64, Colima `wh-verify`): image `repnotch:local` built from Phase 5 source; field project on `127.0.0.1:3041` health 200; synthetic flow created two gyms, alias setup, lift with typed `40 kg` load, manual walk, paired native device + synthetic walk event; v21 export summary verified 2 gyms / 3 sessions (2 walks) / typed load / 1 device+receipt+sample with no token, token hash or pairing code. Cross-account v21 restore in the deployed container returned 200; re-export kept gyms/sessions/typed load, downgraded receipt to `review-required` (`imported-other-binding`), marked sample provenance, device epoch 2 / bindingRef null, and rejected v22 with 400. Restart persistence: 6 sessions / 4 gyms / 2 native samples before and after, health 200. The isolated second Docker project could not be created because the local resource gate refused at ~11 GB free/swap pressure; that is substitute deployed-container evidence, and CI `linux/amd64` Docker smoke must pass before merge. Field project containers/network/volumes were removed and Colima stopped; temp env/log files removed.
- Public: **20** Phase 5 production screenshots from build `7c4c3d93` in `docs/repnotch/screenshots/manifest.json` (Phase 4 manifest preserved as `manifest-phase4.json`; 13 site copies), refreshed landing page (`/about/`, axe 0 at 390/1440) and preserved demo root with Phase 5 scenarios. Recorded [Phase 5 walkthrough](repnotch/media/repnotch-phase5-walkthrough.mp4) (**46.24 s, 390×844, 25 fps H.264 yuv420p, 541,321 bytes**, SHA-256 `61546b6c…`) with SRT `477eb041…`; Phase 4 video/SRT preserved.

### Reproduce locally

```bash
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run build
npm run checks:repnotch          # contracts, showcase, walkthrough, axe, staged site checks
node --test native/contract.test.mjs
# disposable PostgreSQL on localhost:5434 (see .github/actions/start-postgres):
npm run test:integration
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts
npx playwright test --config playwright.repnotch.config.ts
# upstream suite in both time zones:
TZ=UTC npx playwright test
TZ=America/Los_Angeles npx playwright test
# optional native checks on macOS with Xcode + xcodegen (see docs/repnotch/native.md):
cd native/ios/RepnotchCompanion && xcodegen generate && xcodebuild -list
```

Contributions: read [CONTRIBUTING.md](CONTRIBUTING.md) and [SUPPORT.md](SUPPORT.md). Security reports: [SECURITY.md](SECURITY.md) — never include real health data or credentials in a public issue.

## Known limits (not hidden)

- **Phase 5 field gates remain blocked.** Physical iPhone Safari/PWA install/on-screen keyboard/VoiceOver, real HealthKit authorization/samples, real Apple Health export, paired Watch runtime, signed builds and three real field sessions are still not performed. Offline cold reload intentionally shows only the generic public shell; offline local work continues only in an already-loaded verified tab and durable IndexedDB drafts/outbox remain available to the same account once online. WebKit’s automated offline navigation has a known Playwright harness limitation, so the generic-shell cold-reload E2E is exercised in Chromium.
- **Physical iPhone / native hardware is not claimed as tested** in the automated web evidence. Playwright WebKit at phone widths is emulation. Safari/PWA install, VoiceOver/TalkBack, camera capture, on-screen keyboard behavior and a real Health app export need the manual checklist in [docs/repnotch/self-host.md](docs/repnotch/self-host.md).
- **Optional native companion is experimental.** The iOS source builds and 9 Swift contract/store tests pass on an iOS 27 Simulator, and server integrity/review tests pass against PostgreSQL. The Phase 5 live Simulator-to-server test was skipped without live config (the Phase 4 live test passed historically against a synthetic fixture). A physical iPhone, real HealthKit samples/authorization, camera QR scanning, signed builds and hardware lifecycle behavior are **not** tested. The browser never claims direct HealthKit access.
- **Watch mirror is experimental and read-only.** It compiles against the watchOS 27.0 Simulator SDK and its JS/Swift contract and ordered-receiver tests pass, but no watchOS simulator runtime was installed and no paired Watch was exercised, so station/rest/stale UI, WCSession delivery, locked-phone and reconnect behavior are unverified. It has no logging or writer role.
- **Field validation is incomplete.** Real field visits, physical Safari/PWA install, real screen readers, real Health export and camera/manual pairing on hardware still need user-confirmed sessions; the web app therefore stays a prerelease and native/watch stay experimental.
- **Upstream exercise media remains removed.** The 164 `free-exercise-db` frames stay blocked; the app renders setup notes instead. Detailed upstream attribution and Phase 4/5 provenance are in [docs/repnotch/provenance.md](docs/repnotch/provenance.md) and [docs/repnotch/licenses.md](docs/repnotch/licenses.md).

## Privacy, security and data

- **No analytics, ads, tracking pixels or remote fonts.** App, demo and landing load assets from the same origin (or the local file/bundled data for the standalone demo).
- **Server data** lives in your PostgreSQL volume. **Drafts, pending outbox rows and machine photos** live only in this browser's IndexedDB on this device; photos are never uploaded and never included in backups.
- **API privacy headers:** `/api/:path*` sends `Cache-Control: private, no-store`; the service worker never caches API responses. Pending/failed local data stays on the device and is visible in Sync and recovery.
- **Export/import:** Settings → Export downloads a JSON backup (v21); Settings → Import validates and restores transactionally. `pg_dump`/restore commands are in the self-host guide. Changing hostname/origin does not move IndexedDB — sync pending work and re-add local photos on the new origin.
- **Optional integrations:** AI coach/chat is opt-in via provider configuration; MCP is disabled until you create a token; Apple Health XML/ZIP import is a user-initiated local file picker; the experimental native companion uses hashed, revocable device tokens and excludes all credentials from backups. See [PRIVACY.md](PRIVACY.md) and [docs/repnotch/privacy.md](docs/repnotch/privacy.md).
- **Delete:** remove sessions, measurements, goals, photos and individual data from the existing screens, or erase the self-hosted volumes/account rows as the operator.

## License and provenance

Repnotch is an independent derivative of GymCoach. MIT code, upstream license and notices are retained (`LICENSE`, `LICENSE-REPNOTCH`, `LICENSES/`). Space Grotesk Bold is bundled under SIL OFL 1.1; the 16 generic equipment diagrams are original CC0-1.0 artwork; third-party notices and SBOM are regenerated by `npm run licenses:repnotch`. See [docs/repnotch/licenses.md](docs/repnotch/licenses.md), [docs/repnotch/provenance.md](docs/repnotch/provenance.md) and [docs/repnotch/upstream-changelog.md](docs/repnotch/upstream-changelog.md).
