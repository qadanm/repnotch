<p align="center">
  <img src="repnotch/brand/readme.png" alt="Repnotch — Your last set, right where you left it." width="100%">
</p>

# Repnotch

**One machine at a time.** A free, open-source, self-hosted machine training log for the gym floor: remember each machine's setup, follow the real pins on your stack, work around busy equipment and keep recording offline. No ads, tracking, billing or required AI.

[Try the demo](https://qadanm.github.io/repnotch/) · [Product site](https://qadanm.github.io/repnotch/about/) · [Self-host guide](docs/repnotch/self-host.md) · [Architecture](ARCHITECTURE.md) · [Releases](https://github.com/qadanm/repnotch/releases)

<p align="center">
  <img src="docs/repnotch/screenshots/today-390.png" alt="Repnotch Today screen: one Start workout action, weekly strip and daily walk" width="260">
  <img src="docs/repnotch/screenshots/pin-suggestion-390.png" alt="Repnotch station: Seat 4, last session 50 lb × 12, Try 55 lb next pin" width="260">
  <img src="docs/repnotch/screenshots/progress-390.png" alt="Repnotch Progress by machine: exact machine selector, recorded-load chart and table" width="260">
</p>

_Actual Phase 3 production captures from the signed-in app with synthetic accounts and a disposable database (Chromium, viewport 390×844). The [screenshot manifest](docs/repnotch/screenshots/manifest.json) records build SHA, engine, date and fixture. The [standalone demo](https://qadanm.github.io/repnotch/) is a separate synthetic walkthrough, not the signed-in app._

## What it does

- **Today has one primary action.** Resume an unfinished circuit, start today's workout, log a walk on a walk-first day, view a completed session, or rest — chosen from account-scoped local state, server week data and your preferences. No marketing hero, questionnaire or body-metric gate inside the signed-in app.
- **Machine Day is built around the next set.** An immersive header (Exit, x / 16 sets, Plan), one station card, a Details sheet and a focused rest mode. Nothing else competes with the machine you are on.
- **Real pins, not invented stacks.** Configure actual pin weights for each physical machine. After two sets at the same load with 12+ reps and confirmed "at least 2 reps left", the next real pin is suggested only when it is at most 10% heavier; otherwise the reason is shown (top pin, gap too large, changed stack, repeat). First visits leave the load blank. Every suggestion is editable.
- **Exact physical identity.** A station variant is keyed as `<station>:<variant>` and a physical machine as `<station>:<variant>:<machineNumber>`. A second unit of the same model has its own setup, history and suggestion. Manually named gym items are never adopted by display name.
- **Optional effort, never assumed.** Effort is Not recorded, At least 2 reps left, or Fewer than 2 reps left. Older unconfirmed `false` effort stays unknown; only explicit positive evidence can unlock a pin increase.
- **Correct any unsubmitted set.** Recorded sets open in a sheet; Edit is keyed by the set's durable `localId`. Saving changes only load, reps and effort — current typed inputs, rest deadline, order, variant, machine, timestamps and other sets stay intact. This works offline and persists in IndexedDB.
- **Busy equipment without losing work.** Do later moves the current station behind the remaining work with an inline Undo. Swap machine is allowed only before the first set. Rest has an absolute deadline, +30s and Ready early; reaching zero announces readiness once and never auto-logs a set or raises the keyboard.
- **Local-first recovery you can inspect.** Workouts, walks and setup changes are immutable outbox operations with one UUID and payload. A compact status bar opens a Sync and recovery sheet with operation IDs, retry, an owner-only save receipt check (for a lost response), a JSON recovery download and a guarded discard only for permanent refusals. Pending is never painted as confirmed success.
- **Plan preferences you control.** Under More → Training preferences: planned lifting weekdays, walk goal on/off and target (stored in metres), lb/kg display, preferred variant and machine per station, and the order for new sessions. Apply is explicit. A new draft freezes an immutable plan/display snapshot; changing preferences never rewrites an active draft or history.
- **Progress by exact machine.** Progress groups completed sets by the exact physical machine key, with 4-week, 12-week and all-time filters, a recorded-load chart only when at least two different dates exist, and an exact date/load/reps/effort table. Walking is shown by local date against planned walk days, with manual/imported source. Equipment is never combined.
- **Original equipment recognition art.** 16 original generic SVG diagrams (8 stations × 2 variants, CC0-1.0) live under `public/repnotch/machines/`. They help you pick a machine; they are not a specific manufacturer model or setup instruction. A device-local private photo takes precedence when present. Removed upstream exercise frames are never restored.
- **Backup v20.** JSON export/import now includes machine preferences and the Phase 2 physical-machine setup/variant fields. Older backups (v1–v19) still import; newer versions are refused. Pairing tokens and credentials are never exported; device-local photos/drafts stay on the device.
- **Optional experimental iOS Health companion.** A bounded SwiftUI source companion and server pairing/receipt endpoints let an iPhone preview walking workouts (and optional body mass only when separately enabled) and send only user-confirmed events over verified HTTPS; overlaps, missing distance, existing body-mass days and source deletions become review receipts, never automatic merges/deletes. Tokens/challenges are stored hashed, devices are revocable from Settings, and the browser never claims HealthKit access. See [native.md](docs/repnotch/native.md) for what is proven and what remains hardware-unverified.
- **Portable and accessible.** Mobile bottom tabs (Today, Train, History, More), a named desktop rail, and every inherited account, history, program, coach/chat, catalog, settings and import feature remain reachable. Keyboard focus, 44px targets, 200% text, light/dark themes and 11 locale catalogs are tested; see [accessibility](ACCESSIBILITY.md).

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
│                                     │             │  /api/sets/[id] (amend)      │
│ Service worker: pages/api/static    │             │  /api/backup (v20)           │
└─────────────────────────────────────┘             └──────────────┬───────────────┘
                                                                   │ Prisma 7
                                                            PostgreSQL 16
```

One draft exists per account. Each mutation checks its revision and tab lease inside an IndexedDB transaction. Finishing freezes the draft into one outbox row and clears the draft atomically. The server validates, locks the account and stores the session under `machines:<operation UUID>` with a canonical fingerprint; an identical retry returns the same session, while changed content on that key returns 409. A finished session is corrected through the history editor, which sends an expected-value token so a stale tab gets 409 instead of overwriting. See [ARCHITECTURE.md](ARCHITECTURE.md) and [docs/repnotch/architecture.md](docs/repnotch/architecture.md).

## Try it

### 1. Standalone walkthrough (no server)

Open **[the live static demo](https://qadanm.github.io/repnotch/)**, or run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html`. It uses synthetic in-memory data, makes no network requests, and resets on reload. The product landing page is at **[qadanm.github.io/repnotch/about/](https://qadanm.github.io/repnotch/about/)**.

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

`LLM_PROVIDER=demo` gives offline canned answers on the optional Coach/Chat screens. Omit it or configure a provider key only if you want a real AI coach; no key is required for lifting, walking, history, progress, imports, backup or self-hosting. For private HTTPS on an iPhone, backup/restore, upgrade/rollback, Apple Health export steps and the manual physical-device script, read [docs/repnotch/self-host.md](docs/repnotch/self-host.md).

## Privacy and data portability

- **No analytics, ads, tracking pixels or remote fonts.** The app and landing page load their assets from the same origin (or the local file for the standalone demo).
- **Server data** lives in your PostgreSQL volume. **Drafts, pending outbox rows and machine photos** live only in this browser's IndexedDB on this device; photos are never uploaded and never included in backups.
- **Export/import:** Settings → Export downloads a JSON backup (v20); Settings → Import validates and restores it transactionally. `pg_dump`/restore commands for the whole server are in the self-host guide. Changing hostname/origin does not move IndexedDB — sync pending work and re-add local photos on the new origin.
- **Optional integrations:** AI coach/chat is opt-in via provider configuration; MCP is disabled until you create a token; Apple Health XML/ZIP import is a user-initiated local file picker (a web app cannot read HealthKit directly). Overlapping walks are reviewed before adding.
- **Delete:** remove sessions, measurements, goals, photos and individual data from the existing screens, or erase the self-hosted volumes/account rows as the operator. See [PRIVACY.md](PRIVACY.md) and [docs/repnotch/privacy.md](docs/repnotch/privacy.md).

## Verification snapshot

Phase 3 verification evidence is recorded in [docs/repnotch/testing.md](docs/repnotch/testing.md), including exact commands, counts, failures fixed, environment and limitations. At the time of writing the candidate passed:

- `npm run typecheck`, `npm run lint` (only the inherited unused-variable warning in `lib/import/gpx.ts`), `npm run build`.
- Unit/component tests: **232 files / 5,364 tests passed**; integration tests against disposable PostgreSQL: **77 files / 1,000 tests passed**.
- Shared contract tests: decisions 15/15, read model 14/14, native event contract 6/6; showcase walkthrough and axe 0 violations; staged product site + preserved demo root verified at 390 and 1440 (axe 0, no broken images/overflow/remote requests).
- Browser matrices (Chromium + WebKit, real production build + PostgreSQL): Repnotch **30/30** (15 flows on each engine, including the native pairing UI and media removal) and Phase 1 Machine Day **33 passed / 1 expected WebKit skip**; upstream Playwright suite **77/77** under UTC clock (the inherited FIT history test is timezone-dependent, and the WebKit offline-navigation reload case is covered by Chromium). Exact environment, failures and limitations are in the testing document.
- Native iOS companion: Xcode 27.1 simulator build succeeded; Swift contract/store tests **6/6** passed; app launched and its empty Connection state was captured. No physical iPhone, real HealthKit data or camera pairing was tested.
- Docker: GitHub Actions `linux/amd64` image build/smoke on the final commit; local arm64 Colima rebuild was blocked by low Docker VM disk (1.1 GB free after removing our old image/container/cache while leaving unrelated images intact). Phase 2's local Docker smoke remains historical evidence; details and CI result are in the testing document.

### Reproduce locally

```bash
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm run build
npm run checks:repnotch          # decisions, read-model, showcase, walkthrough, axe, staged site
TMPDIR=/private/var/folders/... npm test
# disposable PostgreSQL on localhost:5434 (see .github/actions/start-postgres):
npm run test:integration
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts
npx playwright test --config playwright.repnotch.config.ts
```

Contributions: read [CONTRIBUTING.md](CONTRIBUTING.md) and [SUPPORT.md](SUPPORT.md). Security reports: [SECURITY.md](SECURITY.md) — never include real health data or credentials in a public issue.

## Known limits (not hidden)

- **Physical iPhone / native hardware is not claimed as tested** in the automated web evidence. Playwright WebKit at phone widths is emulation. Safari/PWA install, VoiceOver/TalkBack, camera capture, on-screen keyboard behavior and a real Health app export need the manual checklist in the self-host guide.
- **Optional native companion is experimental.** The iOS source builds and its Swift contract/store tests pass on an iOS 27 simulator, and the server pairing/ingest/receipt flow passes integration and browser-pairing tests. A physical iPhone, real HealthKit data, camera QR scanning and end-to-end simulator-to-server pairing were **not** tested on hardware; no Watch companion or signed/App Store build is shipped. The browser app never claims direct HealthKit access.
- Older inherited Machine Day catalog strings fall back to English in some locales; new Repnotch Today, navigation, preferences, progress and correction copy is translated in the 11 locale catalogs where noted. The whole-repo `format:check` still flags pre-existing inherited formatting drift; every touched/new file is formatted.
- Inline editing applies to unsubmitted draft sets and finished history sessions via the existing editor; there is no inline edit of an arbitrary non-latest set in a review sheet beyond those paths.
- The standalone walkthrough is intentionally synthetic and backend-free; it is not the production app.

## Origins and license

Repnotch builds on [GymCoach](https://github.com/gymcoach-app/gymcoach). GymCoach contributors created the original training platform, account system, imports and much of the underlying infrastructure; the completed Phase 1 Machine Day work lives in [qadanm/gymcoach PR #1](https://github.com/qadanm/gymcoach/pull/1). The upstream MIT notice is preserved in [LICENSE](LICENSE) and original Repnotch contributions carry their own MIT notice in [LICENSE-REPNOTCH](LICENSE-REPNOTCH). The bundled Space Grotesk Bold font is under [SIL OFL 1.1](LICENSES/SpaceGrotesk-OFL.txt). The 16 original equipment diagrams are CC0-1.0 (see [public/repnotch/machines/manifest.json](public/repnotch/machines/manifest.json)). Third-party notices and the CycloneDX SBOM are in [LICENSES/](LICENSES/) with the review in [docs/repnotch/licenses.md](docs/repnotch/licenses.md).

Removed upstream exercise frames with unresolved ownership are listed with SHA-256 digests in [data/exercise-media.json](data/exercise-media.json) and are not distributed. Repnotch is independently maintained and has no official affiliation with, endorsement from, or sponsorship by the upstream project. The public repository is a clean reviewed source export; see [docs/repnotch/provenance.md](docs/repnotch/provenance.md).
