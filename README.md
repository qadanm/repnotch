<p align="center">
  <img src="repnotch/brand/readme.png" alt="Repnotch — Your last set, right where you left it." width="100%">
</p>

# Repnotch

**A self-hosted tracker for machine workouts and walks.** Free, open-source and local-first: remember each physical machine, follow real stack pins, log walks on any day, recover offline work without duplicates, and keep your training log on a server you run. No ads, tracking, billing or required AI.

[Try the demo](https://qadanm.github.io/repnotch/) · [Product site](https://qadanm.github.io/repnotch/about/) · [Self-host guide](docs/repnotch/self-host.md) · [Architecture](ARCHITECTURE.md) · [Releases](https://github.com/qadanm/repnotch/releases)

<p align="center">
  <img src="docs/repnotch/screenshots/today-390.png" alt="Repnotch Today screen: Full body machine day with Start workout and Log walk, Daily walk goal and This week strip" width="260">
  <img src="docs/repnotch/screenshots/pin-suggestion-390.png" alt="Repnotch Leg press station: Seat 4, last session 50 lb × 12, Try 55 lb next pin, 55 prefilled" width="260">
  <img src="docs/repnotch/screenshots/rest-390.png" alt="Repnotch focused rest: 1:30 remaining, +30s, Ready early, Up next Chest press set 2 of 2" width="260">
</p>

_Actual **Phase 4** production captures from the signed-in web app with synthetic accounts and a disposable database (Chromium, 390×844 CSS viewport). The [screenshot manifest](docs/repnotch/screenshots/manifest.json) records the web build commit `efcf77f18df2c163528f640019ac654b8fae4c23`, capture time, engine, viewport, surface, theme and synthetic fixture for every file. The [standalone demo](https://qadanm.github.io/repnotch/) is a separate synthetic walkthrough, not the signed-in app._

## What it solves

- **Today is one calm day agenda.** A planned machine day starts with **Start workout**; a walk is always available on the same screen. A walk-first day offers **Log walk** first with an optional workout. Pending finishes, confirmed sessions and review states come from verified owner state plus one atomic IndexedDB draft/outbox read — never from optimistic UI. Previous-account workouts are hidden on logout/account switch; account/utility links live under More.
- **Machine Day is built around the next set.** An immersive header (Exit, x / 16 sets, Plan, and a progress rail), one station card, a Details sheet and a focused rest mode. At 320px or 200% text the header becomes static instead of consuming the viewport. Blank loads show `—`; steppers wait until they have a real stack or value; long converted loads such as 24.95 kg stay unclipped.
- **Real pins, not invented stacks.** Configure actual pin weights for each physical machine. After two sets at the same load with 12+ reps and confirmed "at least 2 reps left", the next real pin is suggested only when it is at most 10% heavier; otherwise the reason is shown (top pin, gap too large, changed stack, repeat). First visits leave the load blank. Every suggestion is editable.
- **Exact physical identity.** A variant is keyed `<station>:<variant>` and a physical machine `<station>:<variant>:<machineNumber>`. A second unit of the same model keeps its own setup, history and suggestion. Saving Details while changing a machine label now keeps the seat/notes/pins entered in that same sheet and loads the target unit's own setup. Legacy rows without an exact machine key go to a separate "Unrecognized equipment" progress bucket and never feed load suggestions.
- **Optional effort, never assumed.** Effort is Not recorded, At least 2 reps left, or Fewer than 2 reps left. Older unconfirmed `false` effort stays unknown; only explicit positive evidence can unlock a pin increase.
- **Correct any unsubmitted set.** Recorded sets open in a sheet; Edit is keyed by the set's durable `localId`. Saving changes only load, reps and effort — current typed inputs, rest deadline, order, variant, machine, timestamps and other sets stay intact. This works offline and persists in IndexedDB.
- **Busy equipment without losing work.** Do later moves the current station behind the remaining work with an inline Undo. Swap is allowed only before the first set. Rest has an absolute deadline, +30s and Ready early; reaching zero announces readiness once and never auto-logs a set or raises the keyboard. Finish/Undo live in the Plan sheet during focused rest so the timer stays uncluttered.
- **Independent walks.** Log a walk from Today on any day, including a past date. Confirmed distance, pending distance and attention states are separate; two half-mile walks add up without duplicates.
- **Local-first recovery you can inspect.** Workouts, walks and setup changes are immutable outbox operations with one UUID and payload. A compact status bar opens a **Sync and recovery** sheet with operation IDs, the error, retry, an owner-only save-receipt check (for a lost response), a JSON recovery download and a guarded discard only for permanent refusals. A queued or refused finish blocks a new draft inside the same IndexedDB transaction, including from a stale idle tab. Stale drafts older than a day are visibly marked.
- **Plan preferences you control.** Under More → Training preferences: planned lifting weekdays, walk goal on/off and target (stored in metres), lb/kg display, preferred variant and machine per station, and starting order. Changes show a dirty state with a sticky Apply bar above the mobile tab bar. A new draft freezes an immutable plan/display snapshot; changing preferences never rewrites an active draft or history.
- **Progress by exact machine.** Completed sets group by exact physical key, with 4-week, 12-week and all-time filters, a point-only recorded-load chart with actual reps when at least two dates exist (no fake line between different reps), and an exact date/load/reps/effort table. Walking is shown by local date against planned walk days with manual/imported source.
- **Original equipment recognition art.** 16 original generic SVG diagrams (8 stations × 2 variants, CC0-1.0) live under `public/repnotch/machines/`; they help pick a machine, never claim a manufacturer model or setup instruction. A device-local private photo takes precedence. Removed upstream exercise frames are never restored.
- **Backup v20.** JSON export/import includes machine preferences and physical-machine setup/variant fields. Older backups (v1–v19) still import with defaults; newer versions are refused. Sync credentials, native tokens, pairing hashes, reviews and device-local photos/drafts are never exported.
- **Optional experimental iPhone companion + durable reviews.** Source-only SwiftUI protocol v2 companion with verified server/account/device bindings, Keychain-held credentials, partitioned checksummed local queue, bounded paged HealthKit reads (no `HKObjectQueryNoLimit`), and exact-receipt removal. Walking/body-mass overlap, missing distance, existing body-mass day, duplicate sample and source-deletion events become durable owner reviews in Settings → Imports to review — never automatic merges or deletions. See [native.md](docs/repnotch/native.md) for what is proven and what remains hardware-unverified.
- **Experimental read-only Watch mirror.** An opt-in, foreground-only PWA control sends a sparse short-lived projection (station label, x/16, optional rest deadline; never weights, reps, notes, photos or health values) to a paired phone, which forwards it to the watch target through WCSession. The Watch has no token, no logging action and no writer role. See [native.md](docs/repnotch/native.md).
- **Portable, private and accessible.** Mobile bottom tabs (Today, Train, History, More), a named desktop rail, and every inherited account, history, program, coach/chat, catalog, settings and import feature remain reachable. `/api/*` responses are network-only in the service worker and `Cache-Control: private, no-store` over HTTP; authenticated API data never sits in CacheStorage. Keyboard focus, 44px targets, 200% text, dark theme and 11 locale catalogs are tested; see [accessibility](docs/repnotch/accessibility.md).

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
│ Service worker: pages/static only   │             │  /api/backup (v20)           │
│  (no /api/* CacheStorage)           │             │  /api/native/* (experimental)│
└─────────────────────────────────────┘             └──────────────┬───────────────┘
                                                                   │ Prisma 7
                                                            PostgreSQL 16
```

One draft exists per account. Each mutation checks its revision and tab lease inside an IndexedDB transaction. Finishing freezes the draft into one outbox row and clears the draft atomically. The server validates, locks the account and stores the session under `machines:<operation UUID>` with a canonical fingerprint; an identical retry returns the same session, while changed content on that key returns 409. A finished session is corrected through the history editor, which sends an expected-value token so a stale tab gets 409 instead of overwriting. Native walk ingest and the Apple Health XML/ZIP batch share the same account lock; review resolution is optimistic-revision guarded. See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/repnotch/architecture.md](docs/repnotch/architecture.md).

## Quickstart

### 1. Standalone synthetic walkthrough (no server)

Open **[the live static demo](https://qadanm.github.io/repnotch/)**, or run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html`. It is a static synthetic walkthrough of the Phase 4 UI (first visit, returning known pins, pending finish demonstration, rest, defer/undo, stable-ID edit, walks, progress, dark theme, kg/lb display), makes no network requests, has no account and resets on reload. The product landing page is **[qadanm.github.io/repnotch/about/](https://qadanm.github.io/repnotch/about/)**.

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

| Surface                    | Status in `v0.3.0-beta.1`                                                | Evidence / limits                                                                                                                                                                                                                      |
| -------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web app + PWA              | **Prerelease** — core supported surface                                  | Chromium + WebKit production-build E2E matrices, unit/integration suites, local Docker arm64 field flow and CI `linux/amd64` smoke. Physical iPhone Safari/PWA, real camera input and screen-reader sessions remain manual field gaps. |
| Self-hosting               | Docker Compose + PostgreSQL 16, loopback default, optional reverse proxy | Local arm64 isolated deployment, backup v20 exact restore into a second project, v19 fallback and v21 refusal, restart persistence, CI Docker smoke.                                                                                   |
| Experimental iOS companion | **Source-only, experimental**                                            | Xcode 27.1 / iOS 27 Simulator build, Swift contract/store tests, live Simulator-to-local-server synthetic v2 pairing/ingest/receipt test. No physical iPhone, real HealthKit samples, camera QR scan or signed build.                  |
| Experimental Watch mirror  | **Source-only, read-only, experimental**                                 | watchOS target compiles against watchOS 27.0 Simulator SDK; shared mirror contract tests pass. No watchOS runtime installed, no paired Watch hardware run, no Watch logging.                                                           |
| Accessibility              | Automated checks pass; manual screen-reader/device passes pending        | axe 0 violations on demo states and landing; 320/390/430/desktop, short landscape, 200% text, keyboard focus, reduced motion, dark theme covered. VoiceOver/TalkBack on real devices is unverified.                                    |
| Locales                    | 11 catalogs                                                              | Existing i18n parity tests; new Phase 4 English strings fall back where translations are absent.                                                                                                                                       |

## Verification snapshot (local final gate)

Phase 4 evidence is recorded in [docs/repnotch/testing.md](docs/repnotch/testing.md) with exact commands, counts, failures fixed, environment and limitations. Local results on the final code:

- `npm run typecheck`, `npm run lint` (only the inherited unused-variable warning in `lib/import/gpx.ts`), `npm run build`.
- Unit/component tests: **233 files / 5,458 tests passed**; integration tests against disposable PostgreSQL: **77 files / 1,006 tests passed** (includes native-health **7/7** and machines **21/21**).
- Shared contract tests: decisions 15/15, read model 14/14, day projection 15/15, watch mirror 5/5, native contract 6/6; showcase walkthrough at 7 widths, axe **0 violations** across 7 demo states, staged product site + preserved demo root verified at 390 and 1440 (axe 0, no broken images, overflow or remote requests, copy button works, all 12 key screens visible).
- Browser matrices (Chromium + WebKit, production build + PostgreSQL): Repnotch **42/42** (21 flows per engine, including native pairing UI, watch mirror opt-in/clear, durable review resolution, lost-response pending finish, two-tab guard and upstream media removal) and Machine Day **33 passed / 1 expected WebKit skip** (the inherited offline-reload skip). Upstream Playwright suite: **83/83 under UTC** and **83/83 under America/Los_Angeles**.
- Native: iOS simulator build succeeded; Swift contract/store **8/8**; gated live Simulator-to-local-server synthetic protocol v2 test **PASS** (`LIVE_SIM_PAIR_INGEST_PASS`); connected Simulator state captured (`docs/repnotch/screenshots/native-ios-connected-simulator.png`). Watch target compiled against the watchOS Simulator SDK; no runtime test or hardware.
- Docker (local arm64): isolated build from the Phase 4 production code, health 200, synthetic preferences + completed lift + walk, backup v20 restored into a separate isolated project with exact equality of prefs/session/walk values, v19 backup restored with defaults, v21 refused 400, restart persistence verified (4 sessions / 2 prefs / 0 native samples before and after), both projects removed with volumes. CI `linux/amd64` Docker smoke is required before merge.
- Public: 30 production web screenshots + one native simulator capture, recorded [Phase 4 walkthrough](repnotch/media/repnotch-phase4-walkthrough.mp4) (44.6s, 390×844 H.264, synthetic production build `efcf77f1`), refreshed landing and preserved demo root.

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

- **Physical iPhone / native hardware is not claimed as tested** in the automated web evidence. Playwright WebKit at phone widths is emulation. Safari/PWA install, VoiceOver/TalkBack, camera capture, on-screen keyboard behavior and a real Health app export need the manual checklist in [docs/repnotch/self-host.md](docs/repnotch/self-host.md).
- **Optional native companion is experimental.** The iOS source builds and its Swift tests pass on an iOS 27 Simulator, the live Simulator-to-server synthetic protocol test passes, and server integrity/review tests pass against PostgreSQL. A physical iPhone, real HealthKit samples/authorization, camera QR scanning, signed builds and hardware lifecycle behavior are **not** tested. The browser never claims direct HealthKit access.
- **Watch mirror is experimental and read-only.** It compiles against the Simulator SDK and its contracts are tested, but no watchOS simulator runtime was installed and no paired Watch was exercised, so station/rest/stale UI, WCSession delivery, locked-phone and reconnect behavior are unverified. It has no logging or writer role.
- **Field validation is incomplete.** Real field visits, physical Safari/PWA install, real screen readers, real Health export and camera/manual pairing on hardware still need user-confirmed sessions; the web app therefore stays a prerelease and native/watch stay experimental.
- **Upstream exercise media remains removed.** The 164 `free-exercise-db` frames stay blocked; the app renders setup notes instead. Detailed upstream attribution and Phase 4 provenance are in [docs/repnotch/provenance.md](docs/repnotch/provenance.md) and [docs/repnotch/licenses.md](docs/repnotch/licenses.md).

## Privacy, security and data

- **No analytics, ads, tracking pixels or remote fonts.** App, demo and landing load assets from the same origin (or the local file/bundled data for the standalone demo).
- **Server data** lives in your PostgreSQL volume. **Drafts, pending outbox rows and machine photos** live only in this browser's IndexedDB on this device; photos are never uploaded and never included in backups.
- **API privacy headers:** `/api/:path*` sends `Cache-Control: private, no-store`; the service worker never caches API responses. Pending/failed local data stays on the device and is visible in Sync and recovery.
- **Export/import:** Settings → Export downloads a JSON backup (v20); Settings → Import validates and restores transactionally. `pg_dump`/restore commands are in the self-host guide. Changing hostname/origin does not move IndexedDB — sync pending work and re-add local photos on the new origin.
- **Optional integrations:** AI coach/chat is opt-in via provider configuration; MCP is disabled until you create a token; Apple Health XML/ZIP import is a user-initiated local file picker; the experimental native companion uses hashed, revocable device tokens and excludes all credentials from backups. See [PRIVACY.md](PRIVACY.md) and [docs/repnotch/privacy.md](docs/repnotch/privacy.md).
- **Delete:** remove sessions, measurements, goals, photos and individual data from the existing screens, or erase the self-hosted volumes/account rows as the operator.

## License and provenance

Repnotch is an independent derivative of GymCoach. MIT code, upstream license and notices are retained (`LICENSE`, `LICENSE-REPNOTCH`, `LICENSES/`). Space Grotesk Bold is bundled under SIL OFL 1.1; the 16 generic equipment diagrams are original CC0-1.0 artwork; third-party notices and SBOM are regenerated by `npm run licenses:repnotch`. See [docs/repnotch/licenses.md](docs/repnotch/licenses.md), [docs/repnotch/provenance.md](docs/repnotch/provenance.md) and [docs/repnotch/upstream-changelog.md](docs/repnotch/upstream-changelog.md).
