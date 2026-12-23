<p align="center">
  <img src="repnotch/brand/readme.png" alt="Repnotch — Know your machine. Keep your progress." width="100%">
</p>

# Repnotch

**Machine-first training log. Optional cardio. Your server.** Know your machine. Keep your progress. Repnotch remembers the exact physical machine at your gym — its alias, seat, pads and real stack pins — keeps actual typed loads and optional cardio (walk, treadmill, stationary bike, elliptical) separate and honest, recovers offline work without duplicates, and stays free, open-source, self-hosted and local-first. No ads, tracking, billing, walk goals or required AI.

[Try the demo](https://qadanm.github.io/repnotch/) · [Product site](https://qadanm.github.io/repnotch/about/) · [Self-host guide](docs/repnotch/self-host.md) · [Architecture](ARCHITECTURE.md) · [Releases](https://github.com/qadanm/repnotch/releases) · [Screenshots](docs/repnotch/screenshots/README.md) · [Walkthrough video](repnotch/media/repnotch-phase7-walkthrough.mp4)

[![CI](https://github.com/qadanm/repnotch/actions/workflows/ci.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/ci.yml) [![Repnotch walkthrough](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml)

<p align="center">
  <img src="docs/repnotch/screenshots/p7-today-known-390.png" alt="Phase 7 Today on a phone: machine-first Start machine workout card with warm editorial gym image, optional cardio section and quiet weekly strip" width="240">
  <img src="docs/repnotch/screenshots/p7-active-known-390.png" alt="Phase 7 active Leg press at Riverside: Near window, Seat 4, previous 50 lb sets and prefilled 55 lb next real stack pin" width="240">
  <img src="docs/repnotch/screenshots/p7-cardio-chooser-390.png" alt="Phase 7 optional cardio chooser with four equal 2 by 2 illustrated choices: Walk, Treadmill, Stationary bike, Elliptical" width="240">
</p>

_Actual **Phase 7** production captures from the signed-in web app with synthetic accounts, invented fixtures and a disposable PostgreSQL database (Chromium, 390×844 CSS viewport). The [Phase 7 manifest](docs/repnotch/screenshots/manifest.json) records production commit `b9817b53283e7293b85ee2644adbf2239c751795`, capture time, engine, viewport, theme, state, synthetic fixture and SHA-256 for all 44 `p7-*.png` files. Historical Phase 4/5 captures and manifests remain in the same folder and `docs/repnotch/screenshots/README.md`; they are archive evidence, not current collateral. The [standalone demo](https://qadanm.github.io/repnotch/) is a separate synthetic interactive sample, not the signed-in app._

## Current release: `v0.6.0-beta.1` — gym-floor edition

The core surface is the signed-in web app/PWA. Phase 7 is a **prerelease**: automated web, database and browser-engine checks are green, while physical iPhone Safari/PWA, real screen readers, real HealthKit/Apple Health export, camera QR, signed builds, paired Watch runtime and real gym visits remain unverified field gates (see [Known limits](#known-limits-not-hidden)).

**What Phase 7 adds:**

- **An elevated, machine-first interface.** Warm paper/evergreen/safety-orange design tokens in both light and dark modes, Space Grotesk display headings, sentence-case labels, 48 px controls and 56 px primary actions, meaningful desktop rail + secondary column, and a 22-image original illustration library used across Today, Train, equipment chooser/setup, rest, Plan, recorded sets, history, progress, cardio, auth and the demo. Generic portraits are recognition cues only — never a claim about a specific physical unit, setup or safety.
- **Exact save receipts with honest outcomes.** The browser derives the immutable owner generation and exact server-normalized canonical SHA-256 fingerprint from the persisted outbox body (shared browser-safe contract + Web Crypto). The server checks under the owner row lock and returns explicit `confirmed` (with exact digest/verified flag), `review-required`, resolved review state, `stale-generation`, `conflict`, `unverified`, `account-not-found` (minimal, no target leak) or `not-found`. Legacy v1 payloads use the documented exact-ID path and are explicitly labelled. Stale or conflicting receipts never auto-retry or auto-discard; operation UUIDs stay behind **Technical details**.
- **History and calendar truth.** Date-only records keep their stored local calendar date in every viewer timezone and never display a fabricated clock; timed/interval and legacy rows use the real instant in the selected zone. History list rows show machine-specific titles, exact-equipment grouping, typed load primary with marked display conversion, actual machine count, and dedicated cardio modality/source/precision badges. History detail aligns with the viewer's zone through a validated IANA handoff, and a first-party `repnotch_tz` cookie keeps server rendering, `next-intl` formatters and browser dates deterministic across midnight/UTC-server boundaries.
- **Optional cardio that stays optional.** A 2×2 equal-priority chooser (Walk, Treadmill, Stationary bike, Elliptical), blank default duration/distance, optional measured distance with typed value/unit, explicit-only start time (date-only otherwise), optional applicable machine settings, and no walk goal pressure. Unit changes convert physical distance/speed with a visible converted notice and drift-free canonical anchors; editing a number records a new measurement. Switching activity keeps common fields and clears incompatible settings/equipment; active-field validation auto-opens details; a gym removed during entry is not sent.
- **Progress and lists without invented metrics.** Dedicated machine history and progress group only by the exact `gymId + GymEquipment.id`, keep typed loads primary, show a point-only chart when at least two dates exist, keep explicit unknown gear table-only with no trend line, and never compare across gyms. Optional cardio progress summarizes actual duration by activity and local date with measured-only distance, no fabricated zero, no planned-walk-day count and no default goal; an existing legacy walk goal is shown only as an opt-in note.
- **More responsive, more accessible surfaces.** Settings import actions wrap (fixing the 504 px Strong CSV overflow), More and preferences are compact and grouped, 320/390/430 layouts have no horizontal scroll, 200% zoom-equivalent reflow keeps the primary action visible, visible focus outlines and reduced-motion handling are consistent, and all new copy is translated across the 11 supported locale catalogs with ICU parity.
- **Current public demo and landing.** The standalone root demo is rewritten around the Phase 7 machine-first flow (four equal cardio tiles, blank actuals, typed unit conversion, overlap review, honest pending/receipt/offline simulations, same-alias two-gym and unknown scenarios, dark theme) with all images/fonts inlined and zero network requests. The `/about/` landing carries the actual build SHA, current production captures, how-it-works, self-host/backup/cost/limits and provenance. The README cover/social assets were refreshed for this edition.

## What it solves

- **Today is machine-first.** A planned machine day starts with **Start workout**; any day offers **Start machine workout** as the primary action. Optional cardio is a separate section with Add cardio, recent confirmed activity and distinct pending/review counts — never a required daily walk or cardio pressure. Pending finishes, confirmed sessions and review states come from verified owner state plus one atomic IndexedDB draft/outbox read — never optimistic UI. Previous-account workouts are hidden on logout/account switch; account/utility links live under More.
- **Real pins, not invented stacks.** Configure actual pin weights for each physical machine. After two sets at the same load with 12+ reps and confirmed "at least 2 reps left", the next real pin is suggested only when it is at most 10% heavier; otherwise the reason is shown (top pin, gap too large, changed stack, repeat). First visits leave the load blank; every suggestion is editable. One tap logs the prefilled set.
- **Exact physical identity.** The stable identity is the account-owned `gymId` + `GymEquipment.id`, never a station key or label. Each gym can reuse the same human alias (`Near window`) without sharing setup, history, progress or prefill. A new draft freezes its owner/generation and selected gym at Start; changing gym on Today affects only the next workout and never rewrites the active draft or queued outbox bytes. The chooser orders recent units first, disambiguates duplicate aliases with known details, hides archived gear, and always offers explicit **Use without identifying** (blank load, no pin guess, no generic portrait, no stale setup; separate unknown progress bucket).
- **Busy equipment without losing work.** Do later moves the current station behind remaining work with one-tap inline Undo. Swap is allowed only before the first set. Focused rest shows a dominant absolute-deadline timer, +30s and Ready early; reaching zero announces readiness once and never auto-logs a set or raises the keyboard. Finish/Undo stay reachable without cluttering the timer.
- **Correct any unsubmitted set.** Recorded sets open in a sheet grouped by machine; Edit is keyed by the durable `localId`. Saving changes only load, reps and effort — current inputs, rest deadline, order, variant, machine, timestamps and other sets stay intact, offline and across reload.
- **Optional cardio with honest measurements.** Walk, Treadmill, Stationary bike and Elliptical are equal choices with blank duration/distance. Actual duration is required; optional distance/unit, date, explicit-only start time, gym and applicable settings are stored without invention. DST gaps and ambiguous local times are rejected rather than guessed; `localDate`, IANA zone and `interval`/`date-only` precision are preserved. Same-family manual/imported overlap opens a symmetric durable owner review — never an automatic merge.
- **Local-first recovery you can inspect.** Workouts, cardio and setup changes are immutable outbox operations with one UUID and payload. The **Sync and recovery** sheet offers retry, an owner-only exact save-status check, a JSON recovery download and guarded discard only for permanent refusals. A queued or refused finish blocks a new draft inside the same IndexedDB transaction, including from a stale idle tab. Stale drafts older than a day are visibly marked.
- **Backup v22 with portable native provenance.** JSON export/import includes machine preferences, physical setup fields, gym/session calendar metadata, typed-load metadata and optional cardio fields plus sanitized experimental native provenance. Restore is one owner-locked transaction: it validates before purge, relinks portable references to new IDs, restores devices with placeholder hashes and `epoch+1`, downgrades cross-binding receipts to `review-required` with imported provenance, refuses duplicate/corrupt/forbidden keys and newer versions, preserves the Watch generation high-water, and increments `ownerGeneration`/`restoredAt` to fence stale offline work. Older backups v1–v21 import with defaults; v23+ is refused. Device-local drafts/outbox/photos stay on the device and are never exported.
- **Fail-closed offline privacy.** Authenticated HTML, RSC, JSON, photos, backups, pairing data and API responses are never cached. Only public static assets (including the Phase 7 public art under `/repnotch/machines/phase7/`) and `/offline.html` are cacheable. Cold offline navigation shows a generic public shell with no private identity/body/history; an already-loaded verified tab keeps working locally and offline finish keeps the durable queued shell visible. Pages and APIs send `Cache-Control: private, no-store`; logout/account switch broadcasts across tabs, wipes private DOM synchronously and completes offline logout safely online.
- **Optional experimental iPhone companion + read-only Watch mirror (unchanged source-only).** Source-only SwiftUI protocol-v2 companion with bound server/account/device epochs, Keychain credentials, partitioned checksummed queue, bounded HealthKit reads and exact-receipt removal; durable owner reviews in Settings. The watchOS target is a read-only mirror with server lease fencing, ordered tombstones and no writer/logging role. Both remain **experimental source-only** — see [native.md](docs/repnotch/native.md).
- **Progress by exact physical gear.** Completed sets at the selected gym group by exact `equipment:<gymId>:<equipmentId>` with alias/gym labels; gym-less/legacy or explicit unknown rows stay separate and never feed prefill/charts. Includes 4-week/12-week/all-time filters, point-only recorded-load chart with actual reps when at least two dates exist, newest-first table, and optional cardio summary by activity/local date.
- **All inherited advanced features remain reachable.** Mobile bottom tabs (Today, Train, History, More), named desktop rail, and the inherited account/history/program/coach/catalog/settings/import/backup/native-review routes remain under More or their direct URLs. AI coach/chat stays optional and off unless configured; no new required dependency or hosted service was introduced.

## How the local-first flow fits together

```text
Phone / browser (account-scoped)                    Self-hosted server
┌─────────────────────────────────────┐             ┌──────────────────────────────┐
│ Today + Machine Day UI              │             │ Next.js route handlers       │
│                                     │  HTTPS      │  /api/machines               │
│ IndexedDB "GymCoachDB"              │ ──────────▶ │   importKey + generation +   │
│  machineDrafts   (revision+lease)   │             │   canonical fingerprint      │
│  machineOutbox   (immutable body)   │ ◀────────── │  /api/machines/receipt       │
│  machinePhotos   (device only)      │  receipt    │  /api/machines/preferences   │
│ Service worker: public static only  │             │  /api/machines/setup         │
│  (no /api/* CacheStorage)           │             │  /api/backup (v22)           │
│                                     │             │  /api/native/* (experimental)│
└─────────────────────────────────────┘             └──────────────┬───────────────┘
                                                                   │ Prisma 7
                                                            PostgreSQL 16+
```

One draft exists per account. Each mutation checks its revision and tab lease inside an IndexedDB transaction. Finishing freezes the draft into one outbox row and clears the draft atomically. The server locks the owning account and validates the payload, storing each operation under `machines:<operation UUID>` with a canonical SHA-256 fingerprint: an identical retry returns the same session; changed content on that key is 409. Restore, receipt checks, writes, review resolution and mutable record re-links all serialize on the same owner row lock; owner generation is checked before exact replay, and gym/equipment ownership is rechecked inside the transaction before new mutations. A finished session is corrected through the history editor with an expected-value stale guard. The full design is in [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/repnotch/architecture.md](docs/repnotch/architecture.md).

## Quickstart

### 1. Standalone synthetic demo (no server)

Open **[the live static demo](https://qadanm.github.io/repnotch/)**, or build and open the standalone file:

```bash
node repnotch/showcase/build.mjs
# open repnotch/showcase/index.html in a browser
```

The static Phase 7 sample has no account, backend, IndexedDB, analytics or network requests; it resets on reload. Scenarios include first visit (machine CTA first, no walk goal), returning known pin at Riverside (`Near window`, 55 lb next pin), same alias in another gym blank, explicit unknown, rest/ready/defer/undo/edit/finish, four-cardio chooser, blank bike and measured treadmill, typed unit conversion, activity switch, overlap review, simulated pending → exact receipt once, honest recovery export (no personal data), simulated cold offline shell and dark theme. The product landing is **[qadanm.github.io/repnotch/about/](https://qadanm.github.io/repnotch/about/)**.

### 2. Self-host the real app (Docker Compose)

Requires Docker Compose 2.24.4+ (for `!override`). The override builds local source instead of pulling an upstream image and binds the app to loopback only.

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

`LLM_PROVIDER=demo` gives offline canned answers on the optional Coach/Chat screens; no key is required for machine training, optional cardio, history, progress, imports, backup or self-hosting. For private HTTPS on an iPhone, backup/restore, upgrade/rollback, Apple Health export steps and the manual physical-device checklist, read [docs/repnotch/self-host.md](docs/repnotch/self-host.md).

The software is free and open source; you provide the server. Infrastructure (VPS or home machine, domain, TLS) and optional Apple developer provisioning for the experimental companion can cost money. None of that is required to run the web tracker.

## Current release and supported environment

| Surface | Status in `v0.6.0-beta.1` | Evidence / limits |
| --- | --- | --- |
| Web app + PWA | **Prerelease** — core supported surface | Unit 246 files/5,705 tests; real PostgreSQL 18 integration 83 files/1,031 tests; production-build Playwright Repnotch (Chromium + WebKit) 53 passed/1 expected skip; Machines 39 passed/1 expected skip; upstream suite 92/92 under both `TZ=UTC` and `TZ=America/Los_Angeles`; CI Docker smoke `linux/amd64`. Physical iPhone Safari/PWA install, real on-screen keyboard and screen-reader sessions remain manual field gaps. |
| Self-hosting | Docker Compose + PostgreSQL, loopback default, optional reverse proxy | CI builds and probes the production image (`linux/amd64`, entrypoint migrations, health/register/login) on every PR. Phase 7 did not re-run the local arm64 Colima field rehearsal; the last local field rehearsal was Phase 6 and is documented as historical in [testing.md](docs/repnotch/testing.md). |
| Experimental iOS companion | **Source-only, experimental** | No Phase 7 native code change or device run. Prior simulator evidence (iOS 27 Swift contract/store tests; live-server test skipped without config) is historical and unchanged. No physical iPhone, real HealthKit samples, camera QR or signed build. |
| Experimental Watch mirror | **Source-only, read-only, experimental** | watchOS target compiles against the watchOS Simulator SDK with shared ordered-receiver contract tests (historical). No watchOS simulator runtime or paired Watch hardware was available; no Watch runtime verification is claimed. No writer role. |
| Accessibility | Automated checks pass; manual device/screen-reader passes pending | Demo axe 0 violations across 10 states, landing axe 0 at 390/1440; 320/390/430 layouts, 200% zoom-equivalent reflow, keyboard focus targets, reduced motion, real light/dark theme toggle and 11 locale catalogs covered. VoiceOver/TalkBack on real devices is unverified. |
| Locales | 11 catalogs | `lib/i18n.test.ts` 2,110 tests pass; Phase 7 new strings translated in de/es/fr/it/nl/pl/pt/ru/tr/zh-CN with ICU parity. |

## Verification snapshot (final local gate on `b9817b5`)

Exact commands, failures found/fixed, environment, capture recipes and blocked gates are in [docs/repnotch/testing.md](docs/repnotch/testing.md) (Phase 7 section). Local results on production code commit `b9817b53283e7293b85ee2644adbf2239c751795` (branch `phase7/gym-floor-edition`):

- `npm run typecheck` and `npm run lint` exit 0 (7 unused-local/import warnings and no errors: 1 inherited in `lib/import/gpx.ts` plus 6 left by Phase 7 refactors — recorded in `testing.md`); `npm run build` exit 0.
- Unit/component: **246 files / 5,705 tests passed**. Integration against disposable PostgreSQL 18.1 with all 53 migrations: **83 files / 1,031 tests passed** (adds exact receipt reconciliation/fencing, date-only month-boundary projection, cardio unit/validation, and Phase 7 history).
- `npm run checks:repnotch` exit 0: version `0.6.0-beta.1`; pure contracts; deterministic showcase build; walkthrough at 7 widths + Phase 7 scenarios (no remote requests/page errors); axe **0 violations in 10 demo states**; staged site **56 files** `SITE PASS` at 390 and 1440 (axe 0 on landing, bundled font, links/images/copy button/build SHA, no overflow or remote requests).
- Browser matrices against the production build and disposable PostgreSQL: **Repnotch Chromium + WebKit 53 passed, 1 expected skip** (WebKit generic cold-offline navigation limitation); **Machines Chromium + WebKit 39 passed, 1 expected skip** (inherited offline-reload WebKit limitation); **upstream suite 92 passed** under `TZ=UTC` and **92 passed** under `TZ=America/Los_Angeles`. One transient WebKit RSC prefetch console error during an early combined run did not reproduce in isolated or full reruns; WebKit remains emulation, not a physical iPhone/Safari claim.
- Interaction budgets measured with a real trusted-click listener at 390×844: Today→active **1 tap**, prefilled Log **1**, resume **1**, choose known exact machine **2**, swap before first set **1**, Do later **1**, Undo defer **1**, correct earlier unsubmitted set **3** + typing, Today → Add cardio → choose → Save **3** + actual input, pending receipt check **2**; pending finish survives reload with **0** stray Start buttons. Script: `repnotch/checks/measure-flows.mjs`.
- Fresh evidence: **44 `p7-*.png`** production screenshots from build `b9817b53` in [docs/repnotch/screenshots/manifest.json](docs/repnotch/screenshots/manifest.json) (14 gallery copies, historical `manifest-phase4.json`/`manifest-phase5.json` preserved); [Phase 7 walkthrough MP4](repnotch/media/repnotch-phase7-walkthrough.mp4) **49.00 s, 390×844, 25 fps H.264 yuv420p, 695,344 bytes**, SHA-256 `431d2c427f428ba1c4a2c7dec87a8df90f1e1ab4cdaa3c1a88c8b197537559b1` and SRT SHA-256 `317bb21a8d63475ac5fb8714280578d7004f0314cd132bf51bba6396e3340de9`; historical Phase 4/5 media preserved.
- Not re-run this phase: local arm64 Docker field rehearsal (left to CI Docker smoke), native Xcode simulator/watchOS build and any physical-device/health/field test. Existing Phase 6 native evidence is historical; native/Watch stay experimental source-only.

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
# disposable PostgreSQL on localhost:5434 (see docs/repnotch/testing.md / CI action):
DATABASE_URL=postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test \
  npx vitest run --config vitest.integration.config.ts
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts
npx playwright test --config playwright.repnotch.config.ts
TZ=UTC npx playwright test
TZ=America/Los_Angeles npx playwright test
# optional evidence scripts against a disposable production server on :3033:
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse HEAD) node repnotch/checks/measure-flows.mjs
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse HEAD) node repnotch/checks/capture-phase7.mjs
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse HEAD) node repnotch/checks/record-phase7-walkthrough.mjs
```

## Screenshot gallery (current Phase 7 production captures)

All images are full-resolution PNGs from the signed-in production build with synthetic accounts; click any image on the [landing page](https://qadanm.github.io/repnotch/about/) or open the files in [docs/repnotch/screenshots](docs/repnotch/screenshots/README.md). The manifest records each SHA-256 and fixture.

| File | Surface | What it proves |
| --- | --- | --- |
| `p7-today-known-390.png` | Today (returning, off-plan) | Machine CTA first, optional cardio section, quiet weekly strip, no walk goal |
| `p7-active-known-390.png` | Active known Leg press | Exact gym + alias `Near window`, Seat 4, used pins 50/55/60 → 55 lb next real pin prefilled with explicit reason |
| `p7-chooser-390.png` | Exact equipment chooser | Same-variant units disambiguated by known details; Use without identifying stays explicit |
| `p7-rest-390.png` | Focused rest | Absolute-deadline timer, +30s, Ready early, Up next portrait/setup, never auto-logs |
| `p7-cardio-chooser-390.png` | Optional cardio chooser | Four equal 2×2 original illustration tiles, nothing preselected |
| `p7-cardio-bike-390.png` | Optional cardio form | Blank duration/distance; actual duration required; no invented clock/distance |
| `p7-machine-history-detail-390.png` | Machine history detail | Typed 50 lb load primary, display-only kg toggle marked ≈, exact equipment grouping, no volume/1RM |
| `p7-history-date-only-390.png` | History list | Machine-specific title/summary; date-only cardio says Time not recorded |
| `p7-progress-exact-390.png` | Progress by exact machine | Point-only chart with actual reps, display conversion marked, unknown table-only |
| `p7-progress-cardio-390.png` | Progress optional cardio | Duration by activity/local date, measured-only distance, no planned walk pressure |
| `p7-sync-pending-390.png` | Pending finish recovery | Honest local-only state, immutable operation, exact receipt check, UUID hidden |
| `p7-settings-strong-390.png` | Settings (390 px) | Strong CSV import actions wrap without horizontal scrolling |
| `p7-today-1440.png` | Desktop Today | Named rail, fluid central machine column, meaningful week column |
| `p7-today-dark-390.png` | Dark Today | Real UI theme toggle: warm dark surface, text, muted and light-green primary |

Full set: 44 files including signup, first visit, off-plan, pending/confirmed, 320 px, true 200% zoom-equivalent reflow, private-photo local fallback, defer/undo, Plan, recorded correction, finish confirm, treadmill/elliptical/walk forms, overlap review, unknown progress, generic offline shell, More, preferences, kg display and alternative variant.

## Known limits (not hidden)

- **Physical/field gates remain blocked.** Physical iPhone Safari/PWA install, real on-screen keyboard/numeric input, VoiceOver/TalkBack, real HealthKit authorization and Apple Health export, camera QR scanning, signed native builds, paired watchOS runtime/hardware and three real gym visits have not been performed. Repnotch therefore stays a **prerelease**; native/Watch stay **experimental source-only**.
- **Automated browser evidence is emulation.** Playwright Chromium and WebKit at phone widths are not a physical iPhone or Safari install. WebKit's Playwright build has a known limitation navigating offline, so the generic cold-offline-shell cold-reload E2E runs in Chromium; WebKit still verifies fail-closed offline logout and no-private-CacheStorage behavior. No fabricated WebKit/device claim is made.
- **Artwork is illustration, not authority.** The 22 original AI-generated WebP illustrations are generic recognition cues, not photographs of your specific gym machine, manufacturer diagrams, setup/safety instructions or CC0 artwork. They never identify equipment IDs or infer seat/pin/load; a user's own optional private photo (stored only in IndexedDB for the exact equipment) is preferred when saved.
- **Local Docker rehearsal not repeated in Phase 7.** CI builds and probes the production image on fresh `linux/amd64`, including entrypoint migrations and health/auth flow; the local arm64 Colima field flow was last exercised in Phase 6 and is labelled historical. A local Phase 6 fix-after-rehearsal re-run was resource-gated and left to CI.
- **No Phase 7 native simulator run.** Swift source, contracts and any earlier native evidence are unchanged from Phase 6; no new iOS/watchOS build, runtime, HealthKit or hardware verification is claimed here.
- **Upstream exercise media remains removed.** The 164 `free-exercise-db` frames stay blocked; the app renders neutral setup notes and original Phase 7 illustrations where appropriate. Detailed attribution and Phase 3–7 provenance are in [docs/repnotch/provenance.md](docs/repnotch/provenance.md) and [docs/repnotch/licenses.md](docs/repnotch/licenses.md).

## Privacy, security and data

- **No analytics, ads, tracking pixels or remote fonts.** App, demo and landing load assets from the same origin (or local file/bundled data for the standalone demo). The walkthrough and screenshots contain only synthetic data.
- **Your server owns server data.** Sessions, sets, typed loads, cardio, gyms/equipment, preferences, backups and experimental native records live in your PostgreSQL volume. **Drafts, pending outbox rows and machine photos** live only in this browser's IndexedDB on this device; photos are never uploaded and never included in backups.
- **API privacy headers:** `/api/:path*` sends `Cache-Control: private, no-store`; the service worker never caches API responses or authenticated pages. Pending/failed local data stays visible in Sync and recovery.
- **Export/import:** Settings → Export downloads a JSON backup (v22); Settings → Import validates and restores transactionally. `pg_dump`/restore commands are in the self-host guide. Changing hostname/origin does not move IndexedDB — sync pending work and re-add local photos on the new origin. Restoring a backup requires owner approval and isolated validation; roll back application code with a normal PR revert (additive migrations stay compatible).
- **Optional integrations:** AI coach/chat is opt-in via provider configuration; MCP is disabled until you create a token; Apple Health XML/ZIP import is a user-initiated local file picker; the experimental native companion uses hashed, revocable device tokens and excludes all credentials from backups. See [PRIVACY.md](PRIVACY.md) and [docs/repnotch/privacy.md](docs/repnotch/privacy.md).
- **Delete:** remove sessions, cardio, measurements, goals and photos from the existing screens, or erase the self-hosted volumes/account rows as the operator.

## Documentation map

- [Testing and verification evidence](docs/repnotch/testing.md) — exact commands, counts, environment, failures found/fixed and blocked gates for Phase 3–7.
- [Self-host guide](docs/repnotch/self-host.md) — Docker Compose, HTTPS on iPhone, backup/restore, upgrades, rollback and manual device checklist.
- [Architecture](ARCHITECTURE.md) / [docs/repnotch/architecture.md](docs/repnotch/architecture.md) — owner boundaries, outbox, restore fences and projections.
- [Screenshots and evidence](docs/repnotch/screenshots/README.md) — current Phase 7 manifest and historical archive.
- [Native companion notes](docs/repnotch/native.md) — experimental source-only iOS/Watch boundaries and what is unverified.
- [Accessibility](docs/repnotch/accessibility.md), [Privacy](docs/repnotch/privacy.md), [Provenance](docs/repnotch/provenance.md), [Licenses](docs/repnotch/licenses.md), [Case study](docs/repnotch/case-study.md).
- [Upstream changelog](docs/repnotch/upstream-changelog.md) and [upstream readme](docs/repnotch/upstream-readme.md) are preserved for attribution.

## License and provenance

Repnotch is an independent derivative of GymCoach, maintained by qadanm. MIT code, upstream license and notices are retained (`LICENSE`, `LICENSE-REPNOTCH`, `LICENSES/`). Space Grotesk Bold is bundled under SIL OFL 1.1; the 16 earlier generic equipment diagrams are original CC0-1.0 fallback artwork; the 22 Phase 7 WebP illustrations are original AI-generated artwork commissioned for Repnotch Phase 7 and are **not** claimed as CC0 (see `public/repnotch/machines/phase7/manifest.json`); third-party notices and the CycloneDX SBOM (1,299 npm packages + 22 Phase 7 asset files) are regenerated by `npm run licenses:repnotch`. See [docs/repnotch/licenses.md](docs/repnotch/licenses.md) and [docs/repnotch/provenance.md](docs/repnotch/provenance.md).

Contributions: read [CONTRIBUTING.md](CONTRIBUTING.md) and [SUPPORT.md](SUPPORT.md). Security reports: [SECURITY.md](SECURITY.md) — never include real health data, credentials or personal photos in a public issue.
