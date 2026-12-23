# Testing and verification evidence

This page records what was actually run on the finished Repnotch candidate, on
which runtime, what passed, what was skipped or failed before fixing and what
remains unverified. It distinguishes the standalone walkthrough, the signed-in
self-hosted app, browser-engine emulation, the Docker image and physical
device results.

## Environment used for the evidence

| Item                                 | Value                                                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                                 | Apple Silicon Mac (arm64), macOS                                                                                                                                                    |
| Local Node / npm                     | Node v24.22.3, npm 11.19.1 (CI pins Node 22; build also validated with `engines`-compatible Next 15.5.28)                                                                           |
| Local database                       | Disposable PostgreSQL 18 cluster (`GymCoachDB` test database `gymcoach_test`) on `localhost:5434`; CI uses `postgres:16-alpine` (the Compose-supported version)                     |
| Browsers                             | Playwright 1.60.0 with Chromium 148.0.7778.96 and WebKit 26.4 (Safari engine emulation) on macOS arm64                                                                              |
| Docker                               | Colima profile `wh-verify`, Ubuntu 24.04.4 aarch64 VM, 2 CPUs / 4 GiB, Docker 29.5.2, Docker Compose 5.8.1; image `repnotch:local` from `Dockerfile`, database `postgres:16-alpine` |
| Physical iPhone / VoiceOver / camera | **Not available — not tested**                                                                                                                                                      |
| Base                                 | Phase 1 commit `b34eb4f0330c4604c0e737ada590316cd77f7a6f` (clean, PR #1 open draft); Repnotch development branch `phase2/repnotch-b34eb4f03`                                        |

Screenshots were captured from the signed-in production build using
`repnotch/checks/capture-app.mjs` (build SHA recorded in
`docs/repnotch/screenshots/manifest.json`); the standalone walkthrough PNGs in
`repnotch/showcase/` are from the kit sample and are labelled as such in the
README.

## Commands and results

| Check                             | Command                                                                                               | Result                                                                                                                                                                                                                                              |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma client                     | `npm run db:generate`                                                                                 | exit 0                                                                                                                                                                                                                                              |
| Types                             | `npm run typecheck`                                                                                   | exit 0                                                                                                                                                                                                                                              |
| Lint                              | `npm run lint`                                                                                        | exit 0; one pre-existing upstream warning (`lib/import/gpx.ts` `extractBlocks` unused)                                                                                                                                                              |
| Formatting, changed files         | `npx prettier --check <changed/new files>`                                                            | all pass                                                                                                                                                                                                                                            |
| Formatting, whole repo            | `npm run format:check`                                                                                | **exit 1 — pre-existing drift**: 281 untouched inherited files fail with the installed Prettier; no Repnotch-touched/new file is in that list (fixed the one screenshot README warning before the final check)                                      |
| Kit decision rules                | `node --test repnotch/engineering/decisions.test.mjs`                                                 | 15/15 pass                                                                                                                                                                                                                                          |
| Walkthrough build                 | `node repnotch/showcase/build.mjs`                                                                    | exit 0; generated `repnotch/showcase/index.html` is ignored by Git                                                                                                                                                                                  |
| Walkthrough interaction           | `node repnotch/checks/walkthrough.mjs`                                                                | pass: 6 widths, alternate stack, deferral, adjustments, extended rest, undo, theme, 16 sets, finish, split walks, reload, no remote requests or page errors                                                                                         |
| Walkthrough accessibility         | `node repnotch/checks/a11y.mjs`                                                                       | 0 axe-core violations (WCAG 2 A/AA + 2.1 A/AA) in 6 sampled 390 px states                                                                                                                                                                           |
| Unit/component tests              | `TMPDIR=<real temp dir> npm test`                                                                     | **229 files / 5,032 tests passed** (Vitest 4.1.8)                                                                                                                                                                                                   |
| Integration tests (real Postgres) | `DATABASE_URL=... npx vitest run --config vitest.integration.config.ts`                               | **76 files / 990 tests passed**                                                                                                                                                                                                                     |
| Production build                  | `DATABASE_URL=... JWT_SECRET=... LLM_PROVIDER=demo npm run build`                                     | exit 0 (Next.js 15.5.28 standalone output)                                                                                                                                                                                                          |
| New Repnotch matrix               | `npx playwright test --config playwright.repnotch.config.ts`                                          | **20/20 passed** — Chromium 10/10 + WebKit 10/10 (7 Repnotch flows + 3 media-removal flows each)                                                                                                                                                    |
| Phase 1 Machine Day matrix        | `npx playwright test --config playwright.machines.config.ts`                                          | **33 passed, 1 skipped** (Chromium 17/17, WebKit 16 passed + 1 skipped offline-navigation-reload case because Playwright WebKit throws an internal error on offline navigation; Chromium runs that case and WebKit runs the no-reload offline case) |
| Upstream regression subset        | `npx playwright test tests/e2e/{auth,exercise-media,gymcoach-import,print-sheet}.spec.ts`             | 6/6 passed (Chromium)                                                                                                                                                                                                                               |
| Inventory                         | `node repnotch/checks/inventory.mjs`                                                                  | `frames: 0`, 164 removed frame paths only in the removal manifest, 3 audited workflows (`ci.yml`, `repnotch-checks.yml`, `repnotch-pages.yml`), lockfile review queue 46 entries (not violations)                                                   |
| Compose merge                     | `docker compose -f docker-compose.selfhost.yml -f compose.repnotch.yml -p repnotchqa config --images` | `repnotch:local`, `postgres:16-alpine`; merged app port published on `127.0.0.1:3000` only                                                                                                                                                          |
| Local Docker image + smoke        | `docker compose ... up --build -d`                                                                    | **passed** — see below                                                                                                                                                                                                                              |
| Tap measurement                   | `APP_URL=... node repnotch/checks/measure-flows.mjs`                                                  | identical script counts on baseline `b34eb4f` and Repnotch build `2db3c28`: see [case-study.md](case-study.md#measured-taps-same-playwright-script-two-real-production-builds)                                                                      |
| Whitespace                        | `git diff --check`                                                                                    | clean                                                                                                                                                                                                                                               |

Notes:

- `TMPDIR` is set to the macOS real path for the unit run because one inherited
  canary test compares temp paths and fails on the `/var` → `/private/var`
  symlink; this is the same pre-existing environment quirk recorded in Phase 1.
- Upstream maintainer-only automation and evals (`automation/`, `evals/`,
  `docs/loops/`, `.claude/`, `CLAUDE.md`, `.coderabbit.yaml`) were excluded
  from the independent Repnotch tree, lowering the unit count from 257 files
  (Phase 1) to 229 files while keeping the whole product test suite and adding
  Repnotch tests. Product coverage was not removed.
- The full upstream E2E suite (all specs in `playwright.config.ts`) is wired
  into `.github/workflows/ci.yml` and runs on GitHub Actions; the local run
  above covers the specs touched by identity/auth/import/media/print changes.

## What the browser tests exercise

`tests/e2e/repnotch.spec.ts` (fresh synthetic account per test, real
production build, real PostgreSQL, no route stubs except synthetic outage
injection in the upgrade test):

1. **Today first use**: headline, Start with machines, Skip setup anchor,
   "Other training" section, all 9 nav destinations, no zoom clamp viewport
   meta, manifest name/scope/start URL/maskable icon, all required brand/icon
   assets reachable, no page errors.
2. **Walking day**: browser clock Tuesday → **Open today's walk** links to
   `/machines#walk-heading`; walk section renders before the plan section and
   is scrolled into view.
3. **Resume before new start**: incomplete draft makes Today show **Resume
   unfinished circuit** + set count and hides the Start-with-machines link;
   resuming returns to Leg press with the logged set.
4. **Pins and machine identity**: setup pins 50/55/60 + two qualifying sets →
   next visit prefills 55 with the next-pin reason; changing machine number to
   2 gives a blank weight/first-visit card and never offers 55, including
   after reload; machine 2 keeps its own settings; switching back restores 55;
   changing the real stack to 50/60 blanks/repeats 50 with the gap reason.
5. **Circuit recovery**: rest timer zero announces "Rest done. Ready for set
   2." once, no automatic set, Return to set focuses the weight input; Do
   later moves the station with its set, inline Undo restores order/entry, and
   deferring again lists it last with partial progress.
6. **Walking and weekly loads**: editable Date defaults to today with max=today;
   0.50 + 0.50 accumulates to 1.00 / 1 mile; a past-day walk counts on its own
   day/week; future date is refused without changing totals; "This week by
   machine" table shows the saved 40 lb × 10 set for Leg press.
7. **Upgrade/reopen/export**: same-origin IndexedDB draft, synthetic private
   PNG photo, saved pins/seat and queued walk after a synthetic 503 outage
   persist (`GymCoachDB`, Dexie schema 2/native IDB version ≥ 2); after reload
   everything is restored, the walk syncs exactly once, finishing the draft
   yields one walk + one lift session in `/api/backup`, machine setup is
   exported (weightOptions 3, seat 4), and the device photo filename/data URL
   never appears in the export.

`tests/e2e/exercise-media.spec.ts`: retired frame raw URL 404, Next image
optimizer 400, protected page redirect, catalog buttons show neutral glyph with
no `<img>`/no `/exercise-media/` requests, dialog shows Setup notes + "No
shared demonstration image" + Commons link.

`tests/e2e/machines.spec.ts` (Phase 1 regression, run on Chromium + WebKit):
full 16-set circuit, variants/setup/photo isolation, timer background/extend/
reload/skip/undo, stale draft, offline reload + reconnect, lost response after
commit producing one session, action-required retry/discard, account
isolation, two-tab concurrency, split walks, measurement units, Apple Health
ZIP import/dedupe/overlap/missing distance/invalid archive, 320/390/430/
landscape/768 layout sweep, 200% text, keyboard focus ring, contrast ≥ 4.5:1
in light/dark themes.

New integration tests in `tests/integration/machines.test.ts`: duplicate/invalid
stack pins rejected (400), display-name equipment is not adopted (machine-keyed
row created separately), walk `at` timestamp stored on its local event day and
future walk refused, and a full backup export → restore round trip preserving
`machineKey`, seat, notes, pins, machine number and previous history (backup
v19). Existing backup suites were updated from version 18 expectations to 19
and still reject a newer (version 20) file.

## Local Docker verification (executed)

With Colima profile `wh-verify` running locally, a unique Compose project
`repnotchqa` and a fresh ignored temp env file (generated synthetic
`POSTGRES_PASSWORD`/`JWT_SECRET`, port `3040`, `LLM_PROVIDER=demo`,
`SESSION_COOKIE_SECURE=false` only for the local HTTP smoke):

1. Checked `docker volume ls` had no `repnotchqa*` volumes (isolation) and
   `config --images` output was `repnotch:local` + `postgres:16-alpine`.
2. `up --build -d` built image `repnotch:local` (image ID
   `sha256:6d0d503e2bda29d4ad326a2e9e45076b8d9bd28f5f95684a67087a2d9f4d29d0`,
   built from the Repnotch working tree after `2db3c28` including the license
   copy and `repnotch` package metadata); both containers started, app became
   Docker-healthy; `GET /api/health` returned `{"status":"ok"}`; `/login` 200.
3. `docker exec` confirmed `/app/LICENSE`, `/app/LICENSE-REPNOTCH` and
   `/app/LICENSES/` (MIT/OFL/third-party notices/SBOM) are inside the image.
4. Playwright smoke against `http://127.0.0.1:3040`: signup → save setup
   (seat 4, pins 50/55/60) → log set 1 → wait for service worker → go offline →
   reload cached page → draft/set restored → finish partial offline (queued
   banner) → reconnect → saved once; `/api/backup` version 19 contained one
   session and the machine setup.
5. `docker compose ... restart` both containers → health passed; re-login
   with the same account showed one history entry, Seat 4, and repeat-50 lb
   suggestion (only one set existed, so no increase).
6. `docker exec repnotchqa-db-1 pg_dump -U gymcoach -d gymcoach` wrote an
   82 KB SQL dump. A second isolated project `repnotchqa-restore` (port 3041,
   separate volumes/network created and removed) loaded the dump, started the
   app image, applied/validated migrations via the entrypoint, passed health
   and re-login showed the same one history entry and machine setup.
7. Cleaned up: `down -v` removed both projects' containers/volumes/networks;
   temp env/backup/credentials removed; Colima profile stopped.
   `scripts/repnotch-release.sh` local staging is tested separately before
   release publication.

Not executed locally: the documented `pg_dump`/`psql` commands against a
production-named project (the same commands were exercised inside the
disposable containers above), and a `linux/amd64` image build under emulation
(the CI Docker smoke job builds and probes the image on GitHub Actions; local
Colima was aarch64).

## Upgrade and persistence checks

- Same-origin browser upgrade test seeds the same IndexedDB database/schema
  used by Phase 1 (no rename/version bump), reopens it in a fresh page load,
  restores draft/photo/setup/outbox, syncs once and exports server data.
- Backup v19 is backward compatible: v1–v18 imports are still covered by the
  existing integration suite; v19 adds optional machine fields and rejects
  v20.
- Docker restart and isolated dump restore both preserved login, history and
  machine setup.
- Local data is origin-scoped; moving hostnames requires syncing pending work
  and re-adding local photos (documented in [self-host.md](self-host.md)).

## Known limitations and untested items

- Physical iPhone Safari/PWA, VoiceOver/TalkBack, camera capture, on-screen
  keyboard occlusion and real Health app export are **not tested**; WebKit
  emulation at phone widths is the closest automated evidence.
- Whole-repo `npm run format:check` remains red because of pre-existing
  formatting drift in untouched inherited files; all touched/new files pass
  Prettier. Fixing it would create a large unrelated diff.
- Full Machine Day catalog localization for locales other than English/zh-CN
  (partial) still falls back to English for inherited Phase 1 strings; new
  Repnotch Today/navigation/exercise/error copy is translated in all 11
  locales and the i18n contract test passes.
- Inline editing of an earlier (non-latest) set is not implemented; Undo last
  set/re-log is the current correction path.
- Full upstream E2E suite is delegated to GitHub Actions CI; local evidence
  includes the machine/repnotch matrices and the touched upstream specs.
- Docker image verification occurred on aarch64 Colima; CI builds linux/amd64.
- No paid AI provider was called; `LLM_PROVIDER=demo` and existing mocked
  provider tests cover AI screens. No real Apple Health export was imported
  (synthetic export XML/ZIP fixtures only).

## Clean public export and CI evidence

- A fresh clean export clone outside the repository (new Git history; initial public commit `ba03463`, now `qadanm/repnotch`): `npm ci` exit 0 with the lockfile, `npm run typecheck` exit 0, `npm run lint` exit 0 (only the inherited `lib/import/gpx.ts` warning), `node --test repnotch/engineering/decisions.test.mjs` 15/15, showcase build + walkthrough pass, axe-core 6 states 0 violations, `npm test` **229 files / 5,032 tests passed**, `npm run build` exit 0, `playwright test --config playwright.repnotch.config.ts` **20/20 passed** (Chromium + WebKit).
- GitHub Actions CI on public commit `b08f8aa` (run https://github.com/qadanm/repnotch/actions/runs/50921035350): **all 7 jobs succeeded** — lint/typecheck/unit, integration (Postgres), production build, Docker smoke image build/probe, upstream Playwright E2E, Repnotch walkthrough checks (decisions/showcase/axe/inventory frames=0), and the Repnotch + Machine Day Chromium/WebKit matrix. The Docker smoke on a clean linux/amd64 GitHub runner verified the image build/run path that local arm64 Colima could only partly approximate.
- Static demo Pages workflow https://github.com/qadanm/repnotch/actions/runs/50920568660 succeeded; live sample https://qadanm.github.io/repnotch/ returned HTTP 200 with SHA-256 `da9231f4add9feb3ec07dbcea73c531beaadc70469cf0efd4381ece40854b717`, identical to the locally generated walkthrough. A clean unauthenticated Chromium context loaded it and ran swap/defer/log/extend/reload with 0 page errors, 0 external requests (2 same-origin requests) — the sample has no backend, account or saved profile.
- GitHub repository metadata: description matches the kit line, topics set (strength-training, workout-tracker, local-first, self-hosted, pwa, nextjs, typescript, postgresql, accessibility), homepage points to the live demo, MIT license detected. GitHub's social preview image is not settable through the REST API used here; set it manually from `repnotch/brand/github-social.png` (README cover uses `repnotch/brand/readme.png`; square/open-graph assets are in the same folder).

## Phase 3 candidate verification (in progress; final gate section appended at release)

The Phase 2 evidence above is preserved as history. Phase 3 was implemented on topic branch `phase3/gym-floor` from public main `496e6fc`; final release evidence is appended once the full gate, clean export, Docker and CI runs complete. Candidate checkpoints at the time of writing:

| Check                | Command                                                                                                     | Result                                                                                                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Version integrity    | `node scripts/repnotch-version-check.mjs` (and `RELEASE_TAG=v0.2.0-beta.1`)                                 | ok `repnotch@0.2.0-beta.1`; wrong tag exits 1                                                                                                                                                             |
| Shared rules         | `node --test repnotch/engineering/decisions.test.mjs` / `read-model.test.mjs`                               | 15/15 and 14/14 pass                                                                                                                                                                                      |
| Unit/component       | `TMPDIR=<real temp> npm test`                                                                               | **232 files / 5,336 tests passed** (includes new art, preferences, units, progress, reducer, session-editor tests)                                                                                        |
| Integration          | `DATABASE_URL=... npx vitest run --config vitest.integration.config.ts`                                     | **76 files / 995 tests passed** (new receipt ownership, preferences API, progress grouping/isolation/re-derive, backup v20 round-trip; older backups/newer refusal)                                       |
| Typecheck / lint     | `npm run typecheck && npm run lint`                                                                         | pass; only inherited `lib/import/gpx.ts` warning                                                                                                                                                          |
| Production build     | `DATABASE_URL=... JWT_SECRET=... LLM_PROVIDER=demo npm run build`                                           | exit 0                                                                                                                                                                                                    |
| Repnotch Chromium    | `npx playwright test --config playwright.repnotch.config.ts --project=chromium`                             | **14/14 passed** (Today, walk day, resume, pins/units, rest/defer/undo, walking, correction offline+reload, prefs snapshot, progress chart/table/walking, receipt reconciliation, upgrade/outbox, media)  |
| Machine Day Chromium | `npx playwright test --config playwright.machines.config.ts --project=chromium`                             | **17/17 passed** (full 16 sets, variants/photos, timer, offline/lost response/stale/action-required, isolation, concurrency, measurements on Progress, Apple Health, phone layout/200%/keyboard/contrast) |
| Static demo          | `node repnotch/showcase/build.mjs && node repnotch/checks/walkthrough.mjs && node repnotch/checks/a11y.mjs` | walkthrough pass; axe 0 violations in 6 states                                                                                                                                                            |
| Static product site  | `node repnotch/checks/build-site.mjs && node repnotch/checks/site.mjs`                                      | staged 10 files; landing + preserved demo root verified at 390 and 1440: font loaded, 0 broken images, 0 overflow, 0 remote requests, 0 axe violations                                                    |
| Production captures  | `APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs`                                        | 20 viewport screenshots captured with manifest (SHA recorded)                                                                                                                                             |
| Tap measurement      | `APP_URL=http://localhost:3032 BUILD_LABEL=... node repnotch/checks/measure-flows.mjs`                      | direct Today start 1, prefilled log 1, resume 1, swap 1, defer 1, undo 1, earlier-set edit 3 taps + input                                                                                                 |

Not yet run at this checkpoint (final gate will record): WebKit Phase 3 matrix, upstream E2E full suite, fresh clean-export verification, local Docker + linux/amd64 CI, Pages deployment/hash, final release checksum verification, optional native companion build/simulator checks.

## Phase 3 final gate — local verification (before public push)

All Phase 3 commits are on topic branch `phase3/gym-floor` in the independent repository, based on public main `496e6fc`. No history was rewritten and the Phase 2 `v0.1.0-beta.2` tag/release was not modified. The local gate ran on Apple Silicon macOS with Node v24.22.3, disposable PostgreSQL on `:5434`, Chromium 148.0.7778.96 and Playwright WebKit 26.4.

| Gate                      | Exact result                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Typecheck / lint          | `npm run typecheck` exit 0; `npm run lint` exit 0 with only the inherited `lib/import/gpx.ts` unused-`extractBlocks` warning                                                                                                                                                                                                                                                                                                                                                                |
| Version integrity         | `node scripts/repnotch-version-check.mjs` -> `repnotch@0.2.0-beta.1`; tag mismatch exits 1; `RELEASE_TAG=v0.2.0-beta.1` ok                                                                                                                                                                                                                                                                                                                                                                  |
| Unit/component            | `TMPDIR=<real temp> npm test` -> **232 files passed, 5,364 tests passed** (0 failed, 0 skipped)                                                                                                                                                                                                                                                                                                                                                                                             |
| Integration               | `DATABASE_URL=... npx vitest run --config vitest.integration.config.ts` -> **77 files passed, 1,000 tests passed** (includes native pairing/ingest, preferences, progress, backup v20, route-ownership ratchet)                                                                                                                                                                                                                                                                             |
| Production build          | `DATABASE_URL=... JWT_SECRET=... LLM_PROVIDER=demo npm run build` -> exit 0 (Next.js 15.5.28 standalone)                                                                                                                                                                                                                                                                                                                                                                                    |
| Repnotch + media E2E      | `npx playwright test --config playwright.repnotch.config.ts` (Chromium + WebKit) -> **30 passed** (15 tests on each engine: 12 Repnotch flows + 3 media-removal tests)                                                                                                                                                                                                                                                                                                                      |
| Phase 1 Machine Day E2E   | `npx playwright test --config playwright.machines.config.ts` (Chromium + WebKit) -> **33 passed, 1 skipped** (the expected WebKit offline-navigation-reload skip; Chromium runs that case; WebKit runs the no-reload offline case)                                                                                                                                                                                                                                                          |
| Upstream Playwright suite | `TZ=UTC ... npm run test:e2e` -> **77 passed** (includes all inherited specs + repnotch/machines/media specs; UTC matches CI). A local `TZ=America/Los_Angeles` run exposes one pre-existing inherited timezone-sensitive assertion in `fit-import.spec.ts`: the Cycling session is stored at `2025-12-01T07:30:00Z`, i.e. Nov 30 local PST, so the test's hard-coded Dec 1 PST history lookup finds nothing. This is an upstream test design issue, not a Phase 3 regression; CI runs UTC. |
| Shared contracts          | `node --test repnotch/engineering/decisions.test.mjs` 15/15; `read-model.test.mjs` 14/14; `native/contract.test.mjs` 6/6                                                                                                                                                                                                                                                                                                                                                                    |
| Repo checks               | `npm run checks:repnotch` exit 0: version, decisions, read-model, native contract, showcase build, walkthrough 6 widths/interactions/no remote requests, axe 0 violations in 6 states, staged site check (`SITE PASS`, axe 0 at 390 + 1440, bundled font loaded, links/images verified, no overflow/remote requests)                                                                                                                                                                        |
| Formatting                | Every Phase 3-touched/new file passes `prettier --check`. Whole-repo `npm run format:check` still fails on **247 untouched inherited files** (Phase 2 reported 281; the reduction is because Phase 3 intentionally touched/formatted some inherited files). No mass-format was performed.                                                                                                                                                                                                   |
| Native iOS simulator      | Xcode 27.1 / iOS 27.1 SDK via `DEVELOPER_DIR`, dedicated disposable `Repnotch Companion Test` (iPhone 17, iOS 27.0): `xcodebuild build` **BUILD SUCCEEDED**; `xcodebuild test` **6 tests, 0 failures, 0 skipped**; app installed and launched; Connection empty state captured; simulator shut down and deleted.                                                                                                                                                                            |
| Tap measurement           | `node repnotch/checks/measure-flows.mjs` on production stack (390×844): Today direct start 1, prefilled log 1, resume 1, swap 1, defer 1, undo 1, earlier-set edit 3 + input                                                                                                                                                                                                                                                                                                                |
| Final production captures | `APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs` -> **21 viewport captures** with `manifest.json` `buildSha: 46fc555f718b7b3402f11c5ff6abb5ff21658f7d` (production code commit; later commits are documentation/test-only). Plus one manually captured native simulator PNG.                                                                                                                                                                                            |
| Visual review             | Captured contact sheets at reduced size and inspected all key screens: Today first/walk/complete, station empty/dark/alternative/cable, setup, rest, pin suggestion, deferred, edit/recorded sets, pending/recovery, preferences, progress chart/table, native pairing QR, desktop Today/Progress. No clipped primary controls at 390; 320/200% and light/dark are covered by the automated phone test.                                                                                     |

### Failures found and fixed during the Phase 3 gate

- WebKit native `<select>` height collapsed to 23px at 320px (effort dropdown) despite min-height; fixed with explicit `h-12` on selects (station, preferences, progress). Full Machine Day WebKit phone test then passed.
- Route-ownership ratchet correctly flagged `native/devices/[id]` and `native/receipts/[opId]`; mapped both to the dedicated `native-health.test.ts` cross-account suite instead of weakening the ratchet.
- Final Playwright runs exposed date/clock assumptions in new tests (walk-first Tuesdays in UTC, immediate restart before snapshot refresh, hard navigation racing post-save `router.refresh` in WebKit). Tests now use the date-neutral heading/button contract, reload before asserting a new-visit prefill, wait for the saved response and settle refresh before hard navigation. Production logic was not weakened.
- The synthetic lost-response receipt test was observed to flake once under concurrent full-suite load (the receipt lookup reported not-found), then passed in isolation, in both engine-specific runs and in the 77-test UTC upstream run; the test now logs any non-2xx response from the simulated commit for diagnosis. Server receipt ownership/idempotency is covered deterministically by integration tests as well.
- Local Docker rebuild on the final tree hit a disk-space limit inside the pre-existing Colima VM (`/dev/vdb1` 15 GiB, 1.1 GiB free after removing only this project's previous `repnotch:local` image, exited build container and builder cache; unrelated images were left untouched). An attempt to start a separate larger Colima profile timed out and left no profile running. Local fresh image build/run is therefore **not claimed** for the final tree; the CI Docker smoke job builds and probes the image on GitHub Actions linux/amd64 for this commit (see the public CI run listed below/release notes). Phase 2's local Docker restart/restore evidence remains historical.

### Public release gate (filled from the public repository run)

- The reviewed branch `phase3/gym-floor` was pushed to `qadanm/repnotch` (PR #1) and GitHub Actions CI run `50961333352` at commit `bb9278258406156ece99a82c15ba3467252e3db0` passed **all 7 jobs**: lint/typecheck/unit, integration (Postgres), production build, **Docker smoke test (production image, linux/amd64)**, upstream Playwright E2E, Repnotch walkthrough checks, and the Repnotch + Machine Day Chromium/WebKit matrix (`50961333321` walkthrough workflow also succeeded). Additional documentation/release-script commits after that were merged normally into `main` without force/history rewrite; `v0.2.0-beta.1` was tagged at the final verified main commit after `RELEASE_TAG` version check.
- Pages workflow published the preserved demo at `/repnotch/` plus the new product landing at `/repnotch/about/`; public responses, page checks, and release asset SHA-256 verification are recorded in the final delivery report and private progress log. The GitHub social preview image remains a manual Settings upload (`repnotch/brand/github-social.png`).

### Remaining limitations (must not be overstated)

- Physical iPhone Safari/PWA, real on-screen keyboard, VoiceOver/TalkBack, real camera permission/QR scanning, dynamic type on hardware and a real Apple Health app export remain unverified (no device / no personal health data).
- The native companion is experimental source only: simulator build/tests and server/browser pairing tests passed, but no physical iPhone HealthKit query, live simulator-to-server UI pairing, signed build or Watch writer is claimed.
- Local final-tree Docker arm64 rebuild was blocked by Docker VM disk; CI linux/amd64 Docker smoke covers the final commit.
- Older inherited Machine Day catalog strings fall back to English outside English/Chinese; new Today/nav/preferences/progress/correction copy is translated in all 11 locales where documented, and the i18n contract passes 1,882 checks.
- Non-latest-set inline edit exists for unsubmitted draft sets and finished history via the existing editor; there is no separate review-sheet inline edit for already-synced sets beyond the history editor.
- Whole-repo formatting check remains red on 247 untouched inherited files; all touched/new files pass.

---

# Phase 4 — field-ready verification (`v0.3.0-beta.1`)

Phase 4 was implemented on branch `feature/repnotch-phase4-field-ready` from
public `main` `d0219ad19f335d6667864379129fd3687217fbfe` (`v0.2.0-beta.1`) in an
isolated worktree. Prior tags `v0.1.0-beta.2` (`496e6fc…`) and `v0.2.0-beta.1`
were left untouched; no history was rewritten. The final Phase 4 web build
commit used for screenshots and video is
`efcf77f18df2c163528f640019ac654b8fae4c23`; later documentation, screenshot and
site commits are content-only (the public merged `main` commit and CI run are
recorded in the delivery report and private progress log).

## Environment

- Apple Silicon macOS (M1, 16 GB), Node v24.22.3 / npm 11.19.1, Docker Compose via
  Colima profile `wh-verify` (2 CPU, 4 GiB, 40 GiB disk after resizing from 15
  GiB for an isolated local build), Chromium 148 / Playwright WebKit, Xcode 27.1
  (`DEVELOPER_DIR=/Applications/Xcode-27.1.app/Contents/Developer`) with iOS
  27.0 simulator runtime and watchOS 27.0 Simulator SDK (no watchOS runtime).
- Disposable PostgreSQL data directory under the approved `$TMPDIR/opencode`
  running on `localhost:5434` (`gymcoach_test`). Unrelated user Postgres on
  `:54329` was never touched.
- All synthetic accounts use `@capture.invalid` / `@test.dev` addresses, invented
  walk fixtures, synthetic 503/400/aborted responses and no real health data,
  photos, tokens or credentials.

## Final local gate (executed on the final web code tree)

| Check                                        | Command                                                                                                                                                                                         | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Setup                                        | `npm ci`                                                                                                                                                                                        | exit 0; lockfile unchanged except the version bump; no new dependencies added in Phase 4                                                                                                                                                                                                                                                                                                                                                                                        |
| Types                                        | `npm run typecheck`                                                                                                                                                                             | pass                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Lint                                         | `npm run lint`                                                                                                                                                                                  | pass; only inherited warning `lib/import/gpx.ts:152` unused `extractBlocks`                                                                                                                                                                                                                                                                                                                                                                                                     |
| Production build                             | `npm run build`                                                                                                                                                                                 | pass (Next.js 15.5.28)                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Unit/component                               | `npm test`                                                                                                                                                                                      | **233 files / 5,458 tests passed** (baseline 232 / 5,364; +94 including day-projection, watch mirror, middleware boundary, store/today/native/settings changes)                                                                                                                                                                                                                                                                                                                 |
| Integration (real PostgreSQL)                | `npx vitest run --config vitest.integration.config.ts`                                                                                                                                          | **77 files / 1,006 tests passed** (baseline 77 / 1,000; includes `native-health.test.ts` **7/7** and `machines.test.ts` **21/21**)                                                                                                                                                                                                                                                                                                                                              |
| Version integrity                            | `RELEASE_TAG=v0.3.0-beta.1 node scripts/repnotch-version-check.mjs`                                                                                                                             | `version-check ok: repnotch@0.3.0-beta.1 (tag v0.3.0-beta.1)`; wrong tag exits 1                                                                                                                                                                                                                                                                                                                                                                                                |
| Pure contracts                               | `node --test repnotch/engineering/{decisions,read-model,day-projection,watch-mirror}.test.mjs`; `node --test native/contract.test.mjs`                                                          | decisions **15/15**, read model **14/14**, day projection **15/15**, watch mirror **5/5**, native v1 contract **6/6** = **55 passed**                                                                                                                                                                                                                                                                                                                                           |
| Repo checks                                  | `npm run checks:repnotch`                                                                                                                                                                       | exit 0: version, five contract suites, showcase build (245 KB deterministic), walkthrough at 7 widths (320–1440), axe **0 violations in 7 demo states**, staged site `SITE PASS` at 390 + 1440 (axe 0 on landing, bundled font loaded, links/images/copy-button/all screens visible, no overflow or remote requests)                                                                                                                                                            |
| Repnotch browser matrix                      | `npx playwright test --config playwright.repnotch.config.ts` (Chromium + WebKit, production build + PG)                                                                                         | **42 passed** (21 flows per engine: media removal 3 + 18 Repnotch flows incl. first use, walk dialog, unfinished resume, pins + combined setup, circuit/defer/undo, walking dates, ambiguous receipt, preferences snapshot, native pairing UI, progress exact, pending finish two-tab guard + reload + receipt, walk on lift day, custom days/disabled goal, account switch hide, Watch mirror opt-in/clear, native review resolve, upgrade outage, earlier offline correction) |
| Machine Day matrix                           | `npx playwright test --config playwright.machines.config.ts`                                                                                                                                    | **33 passed, 1 expected WebKit skip** (17 flows each; the inherited recovery `disconnect after set one, reload offline` flow is intentionally skipped on WebKit because offline reload navigation is not supported there; Chromium covers it)                                                                                                                                                                                                                                   |
| Upstream suite — UTC                         | `TZ=UTC npx playwright test`                                                                                                                                                                    | **83 passed** (includes `repnotch.spec.ts`, `machines.spec.ts`, `fit-import.spec.ts`, all inherited upstream specs)                                                                                                                                                                                                                                                                                                                                                             |
| Upstream suite — America/Los_Angeles         | `TZ=America/Los_Angeles npx playwright test`                                                                                                                                                    | **83 passed** (FIT import date lookups now compute the browser-local day for both the ride at `2025-12-01T07:30Z` → Nov 30 and the records run at `2026-04-10T06:00Z` → Apr 9 local)                                                                                                                                                                                                                                                                                            |
| Native health integration                    | `npx vitest run --config vitest.integration.config.ts tests/integration/native-health.test.ts`                                                                                                  | **7/7 passed** (v1 pairing/receipts/revoke + v2 instance/bindings/rotation, concurrent sample dedupe + durable review, exact replay/409, review actions/revision/idempotency, body-mass replace, deletion confirm-removal, legacy payload-less rows, privacy backup exclusion, watch mirror lifecycle/seq/stale/ownership/revoke/rotation)                                                                                                                                      |
| iOS Simulator build                          | `xcodegen generate`; `xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion -destination 'platform=iOS Simulator,id=<Repnotch P4 Test UDID>' -derivedDataPath <temp> build` | **BUILD SUCCEEDED** (Xcode 27.1, Debug, arm64 simulator)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Swift contract/store tests                   | same `-scheme RepnotchCompanion ... test` without live config                                                                                                                                   | **8 contract/store tests passed + 1 live test skipped** (`Executed 9 tests, with 1 test skipped and 0 failures`): v1 fixture, v2 identity/fingerprint incl. deletion observation-time exclusion, payload JSON, invalid inputs, pairing link/host policy, partitioned checksummed store corruption/unsupported/legacy/quarantine/export, exact receipt guard, shared watch mirror contract                                                                                       |
| Live Simulator ↔ local server synthetic test | fresh one-time challenge + `xcodebuild ... -only-testing:RepnotchCompanionTests/LiveSimulatorServerTests test`                                                                                  | **PASS** — `LIVE_SIM_PAIR_INGEST_PASS origin=http://localhost:3033 instance=inst_42d3a89f9238732d5e3dde3649c90ea2 epoch=1 operation=1d54db54-62e4-43a1-b5c6-1ebd38e4f348 session=cmxyigg4900mu1n2goiu4hd9x`; invented v2 walk fixture, **not HealthKit**; challenge exchange, Keychain round-trip, verify connection, ingest + exact receipt, duplicate replay, empty projection, self-revoke and rejected verify                                                               |
| Simulator connected capture                  | `xcrun simctl install/launch` with `SIMCTL_CHILD_REPNOTCH_DEBUG_PAIR_LINK` (DEBUG hook → normal pairing path), reboot to clear system URL prompt, `simctl io screenshot`                        | `docs/repnotch/screenshots/native-ios-connected-simulator.png` (1206×2622): verified origin `http://localhost:3033`, synthetic account label, instance prefix, device epoch 1, scopes, body-mass off, partition storage, empty queue                                                                                                                                                                                                                                            |
| watchOS SDK build                            | `xcodebuild -scheme RepnotchWatch -destination 'generic/platform=watchOS Simulator' ... build`                                                                                                  | **BUILD SUCCEEDED** (watchOS 27.0 Simulator SDK); **no runtime test** (no watchOS runtime installed)                                                                                                                                                                                                                                                                                                                                                                            |
| Docker local (arm64)                         | Colima `wh-verify` 40 GiB; `docker compose --env-file <temp> -p repnotch-p4-field -f docker-compose.selfhost.yml -f compose.repnotch.yml up --build -d` on `127.0.0.1:3041`                     | image `repnotch:local` built (`sha256:a1c80058…`), health 200; synthetic prefs (Tue/Thu, KG, 2-mile walk goal, alternative leg press #2, chest-press first) + session + walk persisted; backup v20 exported                                                                                                                                                                                                                                                                     |
| Backup/restore + migration                   | isolated `repnotch-p4-restore` on `127.0.0.1:3042`                                                                                                                                              | v20 backup restored with **exact summary match** (training days, KG, 3219 m walk goal, preferred variant/machine/order, chest press exported weight 39.9978 (40 entered in kg display rounds via 88.18 lb to canonical 39.9978 kg) ×10 RIR2, walk 1200 s / 1609.344 m); v19 backup restored with data and default prefs; v21 backup rejected 400 before replacement                                                                                                             |
| Restart persistence                          | `docker compose restart`; `psql` counts                                                                                                                                                         | 4 sessions / 2 preferences / 0 native samples before and after restart; health 200                                                                                                                                                                                                                                                                                                                                                                                              |
| Frames/inventory                             | `node repnotch/checks/inventory.mjs` via CI gate                                                                                                                                                | no unresolved upstream exercise frames (remaining 164 blocked as before)                                                                                                                                                                                                                                                                                                                                                                                                        |
| Captures                                     | `APP_URL=http://localhost:3033 BUILD_SHA=efcf77f1… node repnotch/checks/capture-app.mjs`                                                                                                        | **30 production web screenshots** + native Simulator capture; manifest `buildSha: efcf77f18df2c163528f640019ac654b8fae4c23`, captured `2026-12-22T10:03:02.011Z`; 12 site copies synced; no page/console errors; zoom metrics `headerPx=301, position=static, viewport=568, docScroll=320, inner=320`                                                                                                                                                                           |
| Walkthrough video                            | `APP_URL=http://localhost:3033 node repnotch/checks/record-walkthrough.mjs` + ffmpeg H.264 post-production                                                                                      | `repnotch/media/repnotch-phase4-walkthrough.mp4`: **44.60 s, 390×844, 25 fps, H.264 yuv420p, 669,610 bytes**, SHA-256 `aafdad495266e21d3313a685bc5c4311c42caa130636d7bd877795f7ff510b12`; SRT captions `4aa0a6bf…`; title card `Synthetic sample · production build efcf77f1`; real production flow recorded at 390×844 CSS viewport (Playwright VP8 source), synthetic Monday clock; no fake timer jumps; visual review of 30 frames + full-size spot checks                   |
| Tap measurement                              | `APP_URL=http://localhost:3033 node repnotch/checks/measure-flows.mjs`                                                                                                                          | Today direct start **1**, prefilled log **1**, resume **1**, swap **1**, defer **1**, undo **1**, earlier-set edit **3 + input**, log walk from Today **2 + input**, receipt check from pending **2** (optional details expand), pending finish after reload showed **0** Start workout buttons                                                                                                                                                                                 |
| Landing / site                               | `node repnotch/checks/build-site.mjs && node repnotch/checks/site.mjs`                                                                                                                          | 18 staged files; both pages 200 at 390 + 1440, axe 0, font loaded, 12/12 figures visible with full-size links, copy button copied exact install commands, no broken images/overflow/remote requests or page errors                                                                                                                                                                                                                                                              |
| Formatting                                   | `npx prettier --check` on all Phase 4-touched/new files                                                                                                                                         | pass; whole-repo `format:check` intentionally not mass-formatted (247 untouched inherited files remained in Phase 3)                                                                                                                                                                                                                                                                                                                                                            |

## Gate-by-gate evidence

| Gate              | Scenario and evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0 baseline       | Kit checksums verified; 232 files / 5,364 tests and production build passed on base `d0219ad`; baseline production browser reproduced clipped blank placeholder/steppers (W1) and 301px sticky header at 320×568 / 200% (W5).                                                                                                                                                                                                                                                                                                                                                                                                          |
| G1 web            | Pure `projectDay`/`mayCreateNewDraft`/`walkTotals` in `lib/machines-read-model.mjs` + adapter `lib/machines-day.ts`; atomic draft+outbox day snapshot; unresolved-finish guard inside `startOrResumeDraft` transaction (E2E proves stale tab blocked with zero drafts); Today rebuilt (pending vs confirmed receipt, independent walk dialog, sync sheet, week panel, account hiding); blank/stepper/header/swap/details/rest/Plan fixes; exact progress + unknown bucket (integration test with legacy row); preferences dirty + sticky Apply; PWA API network-only + HTTP `private, no-store`; E2E additions listed in matrix above. |
| G2 native         | Schema additive migrations + v2 endpoints/strict contract; lock order `User → NativeDevice → revalidate token/epoch/revoked → receipt/sample/review/domain`; durable review payload/revision/idempotency; legacy rows honest; Swift v2 contracts, Keychain, partitioned corrupt-safe store, bounded HealthKit pages, preview resume/discard, exact receipt guard; live Simulator-to-server synthetic test PASS; physical HealthKit/hardware explicitly unverified.                                                                                                                                                                     |
| G3 Watch          | Server ephemeral projection + monotonic/seq/ttl/clear-on-revoke/rotation; PWA opt-in control tested in E2E (sparse projection, mode rest, clear on stop); shared JS + Swift contract tests; phone bridge + watch target compile against Simulator SDK; no watchOS runtime/hardware test; no writer action.                                                                                                                                                                                                                                                                                                                             |
| G4 deploy/field   | Local isolated arm64 Docker build (40 GiB Colima), synthetic account setup, session + walk, backup v20 export → second isolated project restore exact equality, v19 defaults, v21 refused, restart counts persisted; both projects removed with volumes; CI linux/amd64 Docker smoke covers the final merged tree. Field visits/physical devices remain blocked and are listed below.                                                                                                                                                                                                                                                  |
| G5 public/release | Demo parity rewrite + walkthrough/axe/site checks; landing rewrite (value sentence, all 12 product screenshots with full-size links, build SHA, explicit experimental status, cost nuance, working copy install); 30 production screenshots + native connected capture; 44.60s H.264 walkthrough + SRT; README/CHANGELOG/native/testing/self-host/privacy/architecture/accessibility/provenance/licenses updated; release staging updated; SBOM/notices regenerated for `0.3.0-beta.1`.                                                                                                                                                |

## Failures found and fixed during Phase 4

- **Native middleware 401:** the session-cookie middleware blocked cookie-less companion routes before their own bearer/challenge checks. Exact native bearer/pairing paths now bypass the cookie gate; management/reviews/mirror-write stay browser-protected (`lib/native-middleware.test.ts`); live Simulator test then passed.
- **Combined Details save dropped setup:** changing the machine label and saving returned after switching and silently discarded seat/pins entered in the same sheet. Save now switches and persists setup; changing label/variant loads the target unit's own fields. E2E pins test covers combined switch+setup and switching back.
- **Clipped 24.95 kg load:** long converted values overflowed the stepper input. The input shrinks type for 5–6 character values and uses no horizontal padding; recaptured.
- **Preferences Apply behind mobile tab bar:** sticky bar now offsets above the bottom nav on mobile and returns to 0.5rem on desktop; recaptured.
- **Offline status duplicated its sentence:** status bar now appends `· Offline` instead of repeating pending text.
- **Native pairing countdown wrong in capture:** frozen test clock produced an 893-minute countdown; pairing/review contexts now use the real clock and sanitized card scroll shows the full code and QR placeholder.
- **Heading clipped by app bar:** review/progress captures now scroll the section heading/detail to a visible offset; recaptured.
- **Keychain date truncation:** credential dates now use millisecond epoch in Keychain encode/decode; live test compares fields explicitly.
- **Playwright response body + no-store:** API `Cache-Control: private, no-store` (kept for account privacy) caused Chromium/Playwright to drop an unread response body for UI-triggered `PATCH /api/profile`, breaking upstream `distance-unit.spec.ts` only in Playwright. Profile save now always consumes the JSON body (normal connection hygiene); the upstream test passes unchanged.
- **Weekday-dependent tests:** after local midnight UTC turned to Tuesday (default walk-first day), several tests that clicked Today's `Start workout` failed. Time-dependent flows now pin a deterministic Monday clock or start from Train; `openMachines` accepts the walk-first optional start; new account test pins Monday. CI is no longer weekday-sensitive.
- **Upstream FIT local-date assertions:** with the API timezone changed only via `TZ`, the ride (Dec 1 07:30Z → Nov 30 PST) and records run (Apr 10 06:00Z → Apr 9 PDT) live on the previous local day. Tests compute both local dates instead of assuming UTC; UTC and America/Los_Angeles suites both pass 83/83.
- **WebKit main-path flake:** one full two-engine Machine Day run had WebKit stay on Review after Finish; it passed in isolation and in two subsequent full runs (33 passed / 1 expected skip). Recorded as an observed non-reproduced flake, not hidden.
- **Overlap lookup missed later-ending walks (CI PostgreSQL 16):** the first PR CI run (51025265268) failed only the new concurrency test in `native-health.test.ts`: both overlapping native walks imported. Reproduced on PostgreSQL 16 (intermittent with lock order); the indexed `completedAt` window stopped at `endMs + 2 min`, so an existing walk that started later and ended later than the incoming walk (but still overlapped) was excluded when that later walk committed first. Extended the upper bound by the 24h maximum walk duration (both directions), added a deterministic directional-overlap regression test, and verified repeatedly on PostgreSQL 16 and 18 (7/7 each). Root cause was a real server bug caught by the CI race, not test flakiness.
- **Colima disk:** prior session's default 15 GiB VM left ~1 GiB free. Resized the existing `wh-verify` VM to 40 GiB, built and ran isolated projects, then removed both projects+volumes and stopped the VM.

## Screenshots, video and demo provenance

- Production web set: 30 PNGs at 390×844@2x, 1440×900@1x and 320×568@2x (zoom), captured `2026-12-22T10:03:02Z` from web commit `efcf77f1…`; see [screenshots/README.md](screenshots/README.md) and [screenshots/manifest.json](screenshots/manifest.json). Native Simulator capture separately produced at 1206×2622.
- Phase 4 walkthrough: `repnotch/media/repnotch-phase4-walkthrough.mp4` (44.60s, 390×844, 25fps, H.264 yuv420p, 669,610 bytes, SHA-256 above) with `repnotch-phase4-walkthrough.srt`. Raw VP8 `walkthrough-raw.webm` + `timeline.json` and title/end PNG sources remain in local temp (`p4-video-raw`, `p4-video-post`) and are not published. The video shows the real signing-in production app with a synthetic account (Playwright-driven Chromium): Today → Start → known 55 lb next pin → rest → Ready early → Defer → Undo → stable-ID earlier edit → simulated lost finish response (pending; never painted saved) → pending survives reload → Review sync → Check save status (confirmed) → Today partial recorded → Log walk 0.50 mi. No native/Watch footage, no real account, no fabricated timer skip.
- Demo screenshots referenced by screenshots README are the same production files copied to `repnotch/site/assets/screenshots/` (12 files) at capture time.
- Landing page build SHA `efcf77f1` matches manifest and video title card; commit link points to `efcf77f18df2c163528f640019ac654b8fae4c23`.

## Remaining limitations (must not be overstated)

- **Physical devices and field validation unavailable:** no physical iPhone Safari/PWA install, real on-screen keyboard, real camera QR scan, VoiceOver/TalkBack session, dynamic type on hardware, real Apple Health export or real field visits were performed. These remain the reason the web release is a prerelease.
- **Native HealthKit data is unproven:** the Simulator has no real HealthKit samples/authorization in this environment; the live Simulator test used an invented v2 walk fixture. The iOS companion is unsigned source-only, and real HealthKit queries/anchors/deletions, camera scanning, hardware Keychain and background/lock behavior are unverified.
- **Watch mirror is unrun:** the watchOS target compiles against the watchOS 27.0 Simulator SDK and its contract tests pass, but no watchOS runtime was installed and no paired Watch hardware was exercised. Watch UI, WCSession delivery, locked-phone/delayed context, reconnect and watch sizes remain unverified. It is read-only and not marketed as tested.
- **Local Docker was arm64:** local evidence covers arm64 Colima; linux/amd64 coverage depends on the GitHub Actions Docker smoke job (see public gate below). The local Colima VM was resized in place (documented) and stopped; isolated projects/volumes were removed.
- **Whole-repo formatting drift:** inherited untouched files remain unformatted; only Phase 4-touched/new files were formatted.
- **Social preview upload:** GitHub social preview upload is a manual owner action (`repnotch/brand/github-social.png`); not claimed as uploaded.

# Phase 5 — field-ready integrity verification (`v0.4.0-beta.1`)

Phase 5 was implemented on branch `phase5/field-ready` in worktree
`/Users/muhammedqadam/Documents/GymCoach-Work/repnotch-phase5` from public
`qadanm/repnotch` `main` `3eff5ea76193dda6c303a62dba7c0ea3721dc35c`
(`v0.3.0-beta.1`). Older tags/releases were not modified and no history was
rewritten. The final web code commit used for the Phase 5 captures, video and
tests is `7c4c3d933830598a41dcc6fa0f39ad5dd0411122`.

## Environment used for Phase 5

| Item                                        | Value                                                                                                                                                                                  |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host                                        | Apple Silicon Mac (arm64), macOS 26.x, 16 GB unified memory                                                                                                                            |
| Node / npm                                  | Node v24.22.3 / npm 11.19.1 (CI pins Node 22)                                                                                                                                          |
| Local database                              | Disposable PostgreSQL 18 cluster on `localhost:5434`, database `gymcoach_test`; CI uses `postgres:16-alpine`                                                                           |
| Browsers                                    | Playwright 1.60.0, Chromium 148 and WebKit 26.4 (Safari engine emulation), macOS arm64                                                                                                 |
| Xcode / SDKs                                | Xcode 27.1 (27A9275), iOS 27.1 SDK, watchOS 27.0 Simulator SDK                                                                                                                         |
| Simulator                                   | Disposable iPhone 18 Pro `509093F6-E71B-4A4D-936D-8430E5563E87` booted only for the Swift test, then shut down; an unrelated booted simulator (`OBD Reader`) was left untouched        |
| Docker                                      | Colima profile `wh-verify`, aarch64 VM 2 CPUs / 4 GiB / 40 GiB disk, Docker 29.9.3 / Compose 5.1.4 (inside VM), image `repnotch:local` built from Phase 5 source, `postgres:16-alpine` |
| Physical iPhone / Watch / HealthKit / field | **Not available — not tested**                                                                                                                                                         |

## Commands and results (final Phase 5 code)

| Check                                | Command                                                                                                                                                                                                               | Result                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Prisma client                        | `npm run db:generate`                                                                                                                                                                                                 | exit 0; additive migrations `20261222120000_phase5_identity_integrity`, `20261222130000_phase5_watch_mirror_fence` applied to disposable PG                                                                                                                                                                                                                                                                                                                       |
| Types                                | `npm run typecheck`                                                                                                                                                                                                   | exit 0                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Lint                                 | `npm run lint`                                                                                                                                                                                                        | exit 0; only inherited warning `lib/import/gpx.ts:152` unused `extractBlocks`                                                                                                                                                                                                                                                                                                                                                                                     |
| Unit/component                       | `npm test`                                                                                                                                                                                                            | **238 files / 5,479 tests passed** (baseline Phase 4 233 / 5,458; adds `lib/machines-identity.test.ts`, `lib/machines-watch-mirror.test.ts`, `lib/middleware-offline-logout.test.ts` and Phase 5 auth/logout/privacy tests; no failures)                                                                                                                                                                                                                          |
| Integration (real PostgreSQL)        | `DATABASE_URL=postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test npx vitest run --config vitest.integration.config.ts`                                                                             | **79 files / 1,015 tests passed** (includes `machines-phase5.test.ts` **3/3**, `backup-phase5.test.ts` **3/3**, `native-health.test.ts` **10/10**, and all 76 prior integration files)                                                                                                                                                                                                                                                                            |
| Version integrity                    | `RELEASE_TAG=v0.4.0-beta.1 node scripts/repnotch-version-check.mjs`                                                                                                                                                   | `version-check ok: repnotch@0.4.0-beta.1 (tag v0.4.0-beta.1)`; tag/package/lock agree                                                                                                                                                                                                                                                                                                                                                                             |
| Repo gate                            | `npm run checks:repnotch`                                                                                                                                                                                             | **exit 0**: version, pure contracts **55/55** (decisions 15, read model 14, day projection 15, watch mirror 5, native v1 contract 6), deterministic showcase build, walkthrough **7 widths** plus Phase 5 same-alias/unknown/stale-mirror scenarios, axe **0 violations in 7 demo states**, staged site **31 files** `SITE PASS` at 390 and 1440 (axe 0 on landing, bundled font loaded, links/images/fonts/copy button/build SHA/no overflow/no remote requests) |
| Build                                | `npm run build`                                                                                                                                                                                                       | pass (Next.js 15.5.28) on `7c4c3d9`                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Repnotch browser matrix — Chromium   | `npx playwright test --config playwright.repnotch.config.ts --project=chromium`                                                                                                                                       | **24 passed** (`exercise-media.spec.ts` 3, `repnotch.spec.ts` 18, `phase5-privacy.spec.ts` 3)                                                                                                                                                                                                                                                                                                                                                                     |
| Repnotch browser matrix — WebKit     | `npx playwright test --config playwright.repnotch.config.ts --project=webkit`                                                                                                                                         | **23 passed + 1 expected skip** (`phase5-privacy.spec.ts` skips only the generic cold-offline navigation assertion because Playwright WebKit throws an internal error navigating while offline; no-private-CacheStorage, generic-shell-on-WebKit-refused-offline-logout and stale-tab fail-closed still pass)                                                                                                                                                     |
| Machine Day matrix — Chromium        | `npx playwright test --config playwright.machines.config.ts --project=chromium`                                                                                                                                       | **20 passed** (`machines.spec.ts` 17 + `phase5-machines.spec.ts` 3)                                                                                                                                                                                                                                                                                                                                                                                               |
| Machine Day matrix — WebKit          | `npx playwright test --config playwright.machines.config.ts --project=webkit`                                                                                                                                         | **19 passed + 1 expected skip** (inherited offline-reload skip; one observed WebKit main-path Finish flake passed in isolation and in the subsequent full run — recorded as non-reproduced, not hidden)                                                                                                                                                                                                                                                           |
| Upstream suite — UTC                 | `TZ=UTC npx playwright test`                                                                                                                                                                                          | **89 passed** (fixes: auth hydration after full-navigation logout, default-gym expectation on Catalog, Today finish wait in outbox test, Phase 5 privacy spec client IP header to avoid shared per-IP registration throttle)                                                                                                                                                                                                                                      |
| Upstream suite — America/Los_Angeles | `TZ=America/Los_Angeles npx playwright test`                                                                                                                                                                          | **89 passed** (same fixes; logout helper waits for login hydration, tests target Today after finish navigation)                                                                                                                                                                                                                                                                                                                                                   |
| iOS Simulator build                  | `DEVELOPER_DIR=/Applications/Xcode-27.1.app/Contents/Developer xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchCompanion -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build` | **BUILD SUCCEEDED**                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Swift contract/store tests           | same scheme `-destination 'platform=iOS Simulator,id=509093F6-E71B-4A4D-936D-8430E5563E87' CODE_SIGNING_ALLOWED=NO test`                                                                                              | **9 contract/store tests passed + 1 live test skipped** (`Executed 10 tests, with 1 test skipped and 0 failures`): fixture, v2 identity/fingerprint, payload JSON, invalid inputs, pairing link/host policy, partitioned store corruption/legacy/export, watch mirror envelope/rest/stale, ordered receiver persistent tombstones/fences, exact receipt guard. Skipped is `LiveSimulatorServerTests` (requires live server config).                               |
| watchOS SDK build                    | `xcodebuild -project RepnotchCompanion.xcodeproj -scheme RepnotchWatch -destination 'generic/platform=watchOS Simulator' -derivedDataPath <temp> CODE_SIGNING_ALLOWED=NO build`                                       | **BUILD SUCCEEDED** against watchOS 27.0 Simulator SDK; **no watchOS runtime/paired Watch test** (none installed/available)                                                                                                                                                                                                                                                                                                                                       |
| Captures                             | `APP_URL=http://localhost:3033 BUILD_SHA=7c4c3d93... node repnotch/checks/capture-phase5.mjs`                                                                                                                         | **20 `p5-*.png`** production screenshots at 390×844@2x, 1440×900@1x, 320×568@2x zoom; manifest `phase:5`, `buildSha:7c4c3d933830598a41dcc6fa0f39ad5dd0411122`, `capturedAt:2026-12-22T23:11:14.572Z`, 13 site copies; Phase 4 manifest preserved as `manifest-phase4.json`; no page errors after filtering only the synthetic-past-clock React hydration warning on `/history`                                                                                    |
| Walkthrough video                    | `APP_URL=http://localhost:3033 OUT_DIR=<temp> node repnotch/checks/record-phase5-walkthrough.mjs` + local ffmpeg H.264 encode                                                                                         | `repnotch/media/repnotch-phase5-walkthrough.mp4`: **46.24 s, 390×844, 25 fps, H.264 yuv420p, 541,321 bytes**, SHA-256 `61546b6cfa8a21865c8659d157ad402adcb1998fa3b30d3abfbfd30a925da70f`; SRT `repnotch-phase5-walkthrough.srt` SHA-256 `477eb04125b90a3010ad78b52c24bc8a1ac60912ee3c87922785fcabc7465d9c`; synthetic account, real web production build; no Watch/native footage                                                                                 |
| Demo check                           | `node repnotch/checks/walkthrough.mjs`; `node repnotch/checks/a11y.mjs`                                                                                                                                               | `PASS 7 widths ... same-alias/unknown/stale-mirror Phase 5 scenarios, dark theme, reload, no remote requests or page errors`; axe `[]` in all 7 states (`today`, `station`, `rest`, `plan`, `history`, `more`, `dark-today`)                                                                                                                                                                                                                                      |
| Landing/site                         | `node repnotch/checks/build-site.mjs && node repnotch/checks/site.mjs`                                                                                                                                                | 31 staged files; `/` and `/about/` verified at 390 & 1440; axe 0; bundled font; 12 gallery figures/13 Phase 5 copies; commit link `7c4c3d933830598a41dcc6fa0f39ad5dd0411122`; no broken images, overflow or remote requests                                                                                                                                                                                                                                       |

### Local Docker arm64 rehearsal (Phase 5)

Colima `wh-verify` (aarch64, 2 CPU / 4 GiB / 40 GiB disk) built `repnotch:local`
from Phase 5 source. Field project `repnotch-p5-field` ran
`docker-compose.selfhost.yml` + `compose.repnotch.yml` on `127.0.0.1:3041`
(disposable synthetic data only; health `200 {"status":"ok"}`).

- **Synthetic field flow through the deployed container:** created account and
  two gyms (`My gym`, `Riverside`), saved `Near window` setup at Riverside with
  pins `50, 55, 60` and seat `4`, committed a 2-set lift with typed load
  `{"value":"40","unit":"kg"}`, committed a manual walk with explicit
  localDate/timeZone/precision, paired a synthetic protocol-v2 iPhone device,
  and ingested one synthetic native walk event. `GET /api/backup` returned
  **version 21** with 2 gyms, 3 sessions (2 walk sessions), lift canonical
  weight `40` with `enteredWeight:"40"` / `enteredUnit:"kg"`, 1 native device,
  1 receipt, 1 sample, 0 reviews. The serialized backup contained no device
  token, `tokenHash`/`tokenLast4` or pairing code.
- **Cross-account v21 restore in the deployed container (substitute for a
  second project):** a second synthetic account restored the v21 dump with
  `POST /api/backup` and got `200`; re-export preserved 2 gyms, 3 sessions,
  2 walk sessions and typed load `40`/`40`/`kg`; receipt became
  `review-required` with `imported-other-binding`; sample provenance became
  `imported-other-binding`; restored device epoch became `2` with
  `bindingRef:null`; a version-22 backup was rejected `400` before replacement.
  The original synthetic target session was replaced transactionally.
- **Restart persistence:** DB count query before and after `docker restart`
  was identical — **6 sessions / 4 gyms / 2 native samples** — and health
  stayed 200.
- **Blocked attempt:** creating an isolated second Compose project
  `repnotch-p5-restore` on `127.0.0.1:3042` was refused twice by this machine's
  resource gate at ~11 GB free disk / swap pressure before any container was
  created. This is **not** claimed as passed; the cross-account restore inside
  the deployed field container above is the substitute local evidence, and CI
  `linux/amd64` Docker smoke builds/probes the production image (migrations,
  register, login, health/container healthcheck). The database/server
  production code is the same for both paths.
- **Cleanup:** field project containers, network and both volumes
  (`repnotch-p5-field_postgres-data`, `repnotch-p5-field_uploads`) were removed;
  no `repnotch-p5*` containers/volumes/networks remain; Colima `wh-verify` was
  stopped; temp env/log files `p5-field.env`, `p5-restore.env`,
  `p5-docker-*.log` were deleted. The pre-existing unrelated
  `exciting_feynman` stopped container and historical images/worktrees were
  left untouched.

### Captures, video and public assets

- Phase 5 manifest: `docs/repnotch/screenshots/manifest.json` (20 shots,
  build `7c4c3d93…`, captured 22 Dec 2026, Chromium 148). Visual checks were
  performed on shrunk copies: Today with two gyms, explicit unknown blank load,
  returning known alias/prefill, rest, Plan, recorded-set edit, History,
  Progress known/unknown buckets, blank/preset walk dialog, pending walk,
  recovery sheet, native overlap review, pairing countdown/QR, generic offline
  shell, desktop Today, and 320px 200% zoom identity row (scroll target fixed
  after first pass so the identity row is visible). No Watch runtime
  screenshots were fabricated (no watchOS runtime/hardware).
- `docs/repnotch/screenshots/README.md` lists every `p5-*` file and preserves
  the Phase 4 set + `manifest-phase4.json`. 13 copies live under
  `repnotch/site/assets/screenshots/`.
- `repnotch/media/repnotch-phase5-walkthrough.mp4` + `.srt` are recorded from
  production build `7c4c3d9` by `record-phase5-walkthrough.mjs`; raw VP8 and
  timeline stay in local temp only. Phase 4 `repnotch-phase4-walkthrough.*`
  remains unchanged.
- Demo scenarios were appended without removing Phase 4 parity: same alias in
  two gyms, unknown blank machine + explicit “Use without identifying”, blank
  walk dialog + explicit 1 mi preset, and a synthetic stale Watch mirror
  contract card explicitly labelled experimental/no runtime. Landing
  `repnotch/site/about/index.html` references Phase 5 captures, build SHA
  `7c4c3d93` / commit `7c4c3d933830598a41dcc6fa0f39ad5dd0411122`, 12 gallery
  figures and experimental statuses.

## Failures found and fixed during Phase 5

- **New-account v2 draft with no gym:** first Start on a fresh account froze
  `gymId:null`, then every lift failed with `Expected string, received null`.
  `loadMachineSnapshot` now creates/returns the default `My gym` row (unique
  retry) for a brand-new account; `GET /api/machines/snapshot?gymId=` supplies
  a frozen draft’s original gym after the user switches active gym for the
  next workout. Today gym switch asks “Use this gym for your next workout?”
  while a draft is active; the tracker fetches/uses frozen-gym context (or
  only captured set identities offline) and never swaps to the other gym.
- **Setup response used active-gym history:** saving details for a frozen gym
  returned previous/prefill from the active gym. Setup route now reads the
  snapshot for the setup’s own gym; snapshot filters archived setups and
  other-gym/legacy history correctly.
- **Raw station keys as equipment names:** client-minted new equipment used
  `chest-press`; now human variant labels with optional number (and alias when
  supplied), matching progress labels/tests.
- **Symmetric walk overlap missed date-only manual walks:** the Phase 4 native
  lookup dropped the manual zone and narrowed on timestamp only. Shared
  `lib/walk-overlap-server.ts` now includes captured `timeZone`, nearby local
  dates for date-only rows, and the pure symmetric `candidateOverlap` policy
  in both manual-after-native and native-after-manual orders. Manual overlap
  reviews persist `sourceOperationId: manual:<opId>` idempotently and
  `import-separately` keeps manual provenance (`machines:walk-review:<id>`,
  `Daily walk`). Multiple explicit manual walks on one day remain allowed.
- **Progress crossed gyms:** selected-gym progress had grouped other-gym
  sessions as unknown. It now scopes to selected gym + gym-less legacy rows
  (unknown bucket) and excludes other-gym sets; exact rows key by
  `equipment:<gymId>:<equipmentId>`.
- **Backup secret scan happened after schema stripping:** a raw unknown key
  like `tokenHash` could be stripped by Zod before validation. Restore now
  scans the capped raw JSON tree before schema parsing, validates duplicate
  portable/business IDs and corrupt links/indices before any destructive
  transaction, relinks native review payload session/bodyweight references,
  restores devices revoked with placeholder hashes/epoch+1, downgrades
  cross-binding receipts and proves no rows changed on rejected input.
  Backup version-21 expectations in prior tests were updated to 22 for the
  newer-version refusal.
- **WebKit logout race and offline fail-close:** `LogoutButton` marked the
  shared account/logout state before calling `/api/auth/logout`; the same
  tab’s `SyncBootstrap` received its own `BroadcastChannel` echo and
  navigated/wiped before the POST ran, leaving logout on `/offline.html`.
  Same-tab messages now carry a per-tab source id and are ignored; cross-tab
  messages still fail closed. WebKit also refuses the follow-up offline
  navigation after a document write; `lib/fail-closed-shell.ts` now
  synchronously replaces the private DOM with the generic public shell before
  navigation on offline logout/stale-tab account change, so no previous-account
  DOM remains visible. Successful login/register clear the pending marker
  conditionally so the normal one-cookie path is unchanged.
- **Finishing to Today confirmation / flush race:** online finish now returns
  to Today; a one-time `sessionStorage` handoff plus same-tab custom event
  covers saves that land before or just after navigation, and no time-window
  stale toast reappears on hard reload. Offline finish stays on the loaded
  local queued shell (`navigator.onLine` check) rather than attempting a
  cached-navigation handoff to Today.
- **Back/forward and stale-tab privacy:** logout/account switch does full
  navigation (`window.location.replace`) after sequential cache purge;
  middleware marks pages/APIs `private, no-store` and treats
  `repnotch-logout-pending=1` as signed out. `PwaUpdateManager` purges legacy
  caches sequentially (avoiding a race that reopened a just-deleted `pages`
  cache in the E2E).
- **Watch mirror protocol changed:** legacy Phase 4 mirror bodies now return
  409 `upgradeRequired`; start/publish/stop exact-lease checks, strict seq,
  idempotent exact retries, conflicting duplicate 409, exact stop tombstones,
  projection rechecks and owner-generation/epoch fences replace Phase 4
  behavior. The old pure Node contract test `repnotch/engineering/watch-mirror.test.mjs`
  was updated to generation/mirrorId/seq rules so `checks:repnotch` passes;
  server/JS/Swift tests cover tombstone persistence.
- **Swift memberwise argument order:** `ContractTests.swift` built snapshot
  fixtures with `expiresAt:`/`sentAt:` before `seq:`; reordered to declared
  parameter order after the simulator test compile failed. Re-run passed
  9 tests + 1 live skip.
- **Browser E2E determinism:** Playwright WebKit first-load service-worker
  update reload could dismiss/race the walk dialog; `phase5-machines.spec.ts`
  blocks service workers for deterministic route-interception flows while
  `phase5-privacy.spec.ts` exercises the real worker (no private cache,
  obsolete cache purge, generic offline shell, offline logout, stale tab).
  Phase 5 specs set dedicated `x-forwarded-for` values so full-suite
  registration throttling from prior upstream tests cannot turn signups into 429. Tests wait for client hydration after full-navigation logout and for
  Today’s heading after finish navigation.
- **Final E2E test-harness timing (test-only, no app code after `7c4c3d9`):** late full-suite reruns exposed harness races, all fixed in tests: the privacy spec derived a walk's `localDate` in UTC, which became “tomorrow” after 16:00 PST vs the browser's Los Angeles day (now derives `at/localDate/timeZone` from the browser local clock); helpers clicked client controls before full-navigation signup hydrated (now wait for the shell mount marker); the explicit “Use without identifying” mutation is async in IndexedDB, so the test now waits for the action to disappear before typing; finish/walk navigation helpers use bounded `networkidle` and navigation retries where WebKit reported a delayed `/` transition; the ambiguous-finish test polls for the intercepted POST; the second-tab logout test waits for `/more` hydration. These made final runs deterministic without changing production behavior.
- **Hydration warning in synthetic capture:** React #418 appears on `/history`
  under the synthetic past browser clock (server copy uses real date); the
  capture script ignores only that known harness warning while still failing
  on any other page error. No production hydration issue is claimed fixed by
  this filter.

## Remaining limitations / blocked gates (must not be overstated)

- **No physical-device or field validation:** physical iPhone Safari/PWA
  install, real on-screen keyboard behavior, VoiceOver/TalkBack, real camera
  QR scanning, hardware Keychain, real HealthKit authorization/samples/
  deletions, real Apple Health export, signed native builds, paired Watch
  runtime/hardware and three real gym field visits were **not performed**.
  iPhone/WebKit tests are Playwright emulation. Web remains a **prerelease**;
  native/Watch remain **experimental source-only**.
- **No Watch runtime or hardware:** watchOS target compiles; ordered receiver
  behavior is covered by Swift/JS contract tests only. WCSession delivery,
  locked-phone/delayed context, real Watch UI sizing and reconnect behavior
  are unverified. There is no Watch writer/logging feature.
- **Isolated second Docker restore project not run locally:** blocked by the
  host resource gate; substitute cross-account restore evidence is in the
  deployed field container, and CI linux/amd64 Docker smoke verifies the
  production image/migrations/health. linux/amd64 local execution is not
  claimed.
- **No real private personal deployment:** no personal account, server,
  health data or secrets were touched; the public demo remains static and
  synthetic.
- **Whole-repo formatting drift:** inherited untouched files remain
  unformatted; only touched/new files were formatted.
- **GitHub social preview:** upload of `repnotch/brand/github-social.png`
  remains a manual owner action unless performed by API.
- **Cleanup:** disposable PostgreSQL on `localhost:5434` was stopped after final
  integration/checks; Colima `wh-verify` stopped; Phase 5 field
  containers/network/volumes and temp env/log files removed; no Next dev/start
  server left on ports 3031/3033. Historical worktrees and unrelated processes
  were left untouched.


## Phase 6 — machine-first optional cardio and integrity (v0.5.0-beta.1)

### Automated evidence (22 Dec 2026, local macOS arm64, Node 24.22.3)

- `npm run typecheck` / `npm run lint`: exit 0.
- `npm test`: **243 files / 5633 tests passed** (43 Phase 6 contract tests, add-cardio dialog 5, machine-details chooser 3, specialized machine/cardio history 4, updated read-model/day-projection).
- `npm run test:integration` against disposable real PostgreSQL with all 52 migrations: **81 files / 1025 tests passed**, including `tests/integration/phase6-integrity.test.ts` and `tests/integration/phase6-typed-history.test.ts`.
- `npm run checks:repnotch`: exit 0 including `repnotch/engineering/phase6-contracts.test.mjs`.
- `npm run build`: exit 0.
- Playwright production build against disposable PostgreSQL: Repnotch Chromium+WebKit **47 passed, 1 skipped**; Machines Chromium+WebKit **39 passed, 1 skipped**; upstream suite `TZ=UTC` **89 passed**, `TZ=America/Los_Angeles` **89 passed**.
- Locale catalogs: `lib/i18n.test.ts` **2074 tests passed**; new copy translated in all 11 locales with ICU parity.

### Native companion (optional, experimental, source-only)

- Xcode 27.1 / iOS 27.0 simulator (disposable iPhone 17, deleted after test): `xcodebuild ... test` → **TEST SUCCEEDED**, `Executed 10 tests, with 1 test skipped and 0 failures` (skipped: live-server test).
- `RepnotchWatch` watchOS Simulator SDK build → **BUILD SUCCEEDED**. No watchOS runtime, paired Watch, physical iPhone, camera QR, real HealthKit authorization/samples or signed build was used.

### Local Docker field rehearsal (arm64 Colima)

- Built `repnotch:local`; Compose project `repnotch-p6-field` (loopback 3040, synthetic env) showed **52 migrations found**, both Phase 6 migrations applied, `/api/health` 200.
- Real Playwright browser flow: signup → optional cardio Walk 0.5 mi / 10 min typed v3 → leg press set 50 lb → finish → dedicated Machine workout history with typed 50 lb and no generic volume/1RM → two gyms with same alias `Near window` and distinct equipment IDs → v22 backup export (no secrets; SHA-256 recorded) → restore into isolated second Compose project/DB (port 3041) with typed cardio/history intact and old account absent → field app restart, health 200, sessions unchanged.
- Rehearsal found a UTC-server vs local-browser hydration text mismatch on Today; timezone-dependent Today labels now defer to client mount / suppress hydration mismatch. Final Docker re-run after the fix was blocked by the local resource gate (disk 3.8 GB free); Colima was stopped and both synthetic projects/volumes removed. CI's Docker migration/restore smoke covers container integrity.

### Known limits at this prerelease

- Physical iPhone Safari/PWA, VoiceOver/TalkBack, real HealthKit/Apple Health files, camera QR, signed builds, paired Watch runtime/hardware and three real gym visits remain unverified; native/Watch stay experimental source-only.
- Phase 6 production screenshot recapture (`p6-*`), updated static demo copy and a new Phase 6 walkthrough video were not produced before this release cutoff; historical Phase 4/5 captures and the Phase 5 walkthrough remain labelled as such.

## Phase 7 — gym-floor edition (`v0.6.0-beta.1`)

### Environment and baseline

- Branch `phase7/gym-floor-edition` in worktree `/Users/muhammedqadan/Documents/GymCoach-Work/repnotch-phase7`, created from verified `main` `9553af7646b8d3d711ab4c1d0935f38e2c18902b` (tag `v0.5.0-beta.1`). Old tags and worktrees were not modified; no force push or history rewrite was used.
- Host: Apple Silicon arm64 macOS, 16 GB unified memory; Node v24.22.3 / npm 11.19.1; local disposable PostgreSQL 18.1 on `127.0.0.1:5434`, database `gymcoach_test`; Playwright 1.60.0 Chromium + WebKit (WebKit is emulation, not a physical iPhone/Safari); ffmpeg 9.0.2 for H.264 encoding. Xcode/physical iPhone/Watch/HealthKit/real gym visits were not used for new evidence.
- Kit `/Users/muhammedqadan/Downloads/Repnotch-Phase-7` verified with `SHA256SUMS`; baseline `npm ci`, `npm run db:generate`, `npm run typecheck`, `npm run lint`, production `npm run build` all passed before changes. Four audit regressions were reproduced red (3 unit assertions: Lord Howe half-hour fold, invalid Feb 30 date, hidden inactive cardio field blocking Save; 1 real-PG owner-lock race returning 200 instead of 409 while a restore held the lock). Patch 01 + 22 copied WebPs/manifest + patch 02 were applied; focused tests 63/63 passed; `phase6-integrity` integration 5/5 passed; typecheck clean.
- Production code commits: `cdb1a1f` (correctness patch + art starter), `02c19cd` (Phase 7 UI/integrity/cardio/history/demo/locales), `b9817b53283e7293b85ee2644adbf2239c751795` (history calendar date hydration fix + capture script). Evidence/docs/site/release files were committed after the production-code commit; the manifest records production commit `b9817b5`. No schema migration was added in Phase 7 (53 migrations remain; backup format stays v22; no new npm/framework/database/design-system dependency).

### Final commands and results on `b9817b5`

| Check | Command | Result |
| --- | --- | --- |
| Typecheck | `npm run typecheck` | exit 0 |
| Lint | `npm run lint` | exit 0, **7 warnings, 0 errors**: `app/(app)/history/page.tsx` unused `monthRange`/`monthKeys`; `app/(app)/machines/tracker.tsx` unused `localDay`; `components/auth/signup-form.tsx` unused `Button`; `components/machines/progress-by-machine.tsx` unused `HeartPulse`; `components/shared/today-dashboard.tsx` unused `Plus`; inherited `lib/import/gpx.ts` unused `extractBlocks`. |
| Production build | `DATABASE_URL=… JWT_SECRET=… LLM_PROVIDER=demo npm run build` | exit 0 (Next.js 15.5.28) |
| Unit / component | `npm test` | **246 files / 5,705 tests passed** |
| i18n parity | `npx vitest run lib/i18n.test.ts` | **1 file / 2,110 tests passed**; all new Phase 7 copy translated in de/es/fr/it/nl/pl/pt/ru/tr/zh-CN; missing-key scan 0 across all locales |
| Integration (real PostgreSQL 18.1) | `DATABASE_URL=postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test JWT_SECRET=… LLM_PROVIDER=demo npx vitest run --config vitest.integration.config.ts` | **83 files / 1,031 tests passed** (all 53 migrations applied; includes new `phase7-receipt.test.ts` 4/4, `phase7-history.test.ts` 1/1, `phase6-integrity`, `phase6-typed-history`, `machines`, `machines-phase5`) |
| Repo checks | `npm run checks:repnotch` | exit 0: version `0.6.0-beta.1`; pure contracts; deterministic showcase build; walkthrough PASS (7 widths, Phase 7 scenarios, no remote requests/page errors); axe **0 violations in 10 demo states** (`today`, `cardio-chooser`, `cardio-form`, `station`, `rest`, `plan`, `history`, `progress`, `more`, `dark-today`); staged site **56 files** `SITE PASS` at 390 + 1440 (axe 0 landing + demo, bundled font, copy button, build SHA `b9817b53`, no overflow/remote requests) |
| Version integrity | `RELEASE_TAG=v0.6.0-beta.1 node scripts/repnotch-version-check.mjs` | `version-check ok: repnotch@0.6.0-beta.1 (tag v0.6.0-beta.1)` |
| Repnotch browser matrix | `npx playwright test --config playwright.repnotch.config.ts` | **53 passed, 1 expected skip** (Chromium + WebKit; skip is WebKit Playwright cold-offline navigation limitation in `phase5-privacy.spec.ts`; all others including `phase7.spec.ts` 3 tests × 2 engines passed) |
| Machine Day matrix | `npx playwright test --config playwright.machines.config.ts` | **39 passed, 1 expected skip** (Chromium + WebKit; inherited WebKit offline-reload skip) |
| Upstream suite UTC | `TZ=UTC npx playwright test` | **92 passed** (Chromium) |
| Upstream suite LA | `TZ=America/Los_Angeles npx playwright test` | **92 passed** (Chromium) |
| Flow taps | `APP_URL=http://localhost:3033 BUILD_LABEL=b9817b53 node repnotch/checks/measure-flows.mjs` | directTodayStart **1**, prefilledLog **1**, resume **1**, chooseKnownExactMachine **2**, swapBeforeFirstSet **1**, defer **1**, undoDefer **1**, editEarlierSet **3** + typing, logCardioFromToday **3** + actual input, receiptCheckFromPending **2**, pendingSecondStartButtons **0** (trusted click listener at 390×844) |

### Failures found and fixed during Phase 7

- **Audit regressions (patch 01 + follow-through):** half-hour DST fold and invalid calendar date; stale generation replay under owner lock; inactive hidden cardio field blocking Save. Receipt follow-through fixed a server extra `verified` key on the legacy not-found response (`tests/integration/machines.test.ts` exact-shape assertion) by keeping not-found minimal; added explicit unverified/stale/conflict handling, setup generation fence, raw-v3 gym ownership recheck under the owner lock and tests.
- **Hydration/search-param issues:** HistoryCalendar initially computed “today” from client `new Date()` during SSR and again in the browser, producing React #418 on `/history` when browser clock/server date differed; fixed by passing a server-rendered viewer-zone `serverTodayKey` prop and refreshing after mount. Today/week/tracker/history/next-intl now use the validated `repnotch_tz` cookie + explicit IANA zones; a validated `tz` handoff aligns history detail. Clock-skew hydration test in `phase7.spec.ts` passes both engines.
- **Timezone/date test:** card detail title/date-only badge normalized to localized date (`Dec 22, 2026`) and `specialized-session-detail.test.tsx` updated; date-only calendar helper tests cover UTC+14/UTC-11/LA/Tokyo/leap boundaries and real PG `phase7-history.test.ts`.
- **Cardio:** unit conversion anchors prevent cumulative drift (1 mi → 1.609344 km → 1 mi); active validation auto-opens details; activity switching keeps common fields and drops invalid inactive settings/gym; tests cover hidden invalid, switching and conversion.
- **History/progress list truth:** Today recent cardio shows `No distance recorded`; history machine rows use machine titles/count/typed loads instead of `Free session`/volume/`0 min`; progress optional cardio summary replaced `planned walk days`; old E2E expectations updated accordingly (walk assertions still exercise legacy records). Upstream card selectors (`div.rounded-xl` → `div.rounded-2xl` in bodyweight/measurements/progress-photos specs) were updated to the Phase 7 card radius; behavior assertions unchanged.
- **Test harness reliability:** `phase7.spec.ts` originally used one fixed `x-forwarded-for`; repeated local/engine runs hit the shared per-IP registration throttle (`Registration error.`). A fresh client IP per test via context header fixed it. One combined WebKit run emitted transient RSC prefetch console errors (`/chat?_rsc=… due to access control checks`) that did not reproduce in isolated or full reruns; final full matrix passed (not waived in production code). `measure-flows.mjs` needed a reload before “Start another in Train” so the snapshot included the just-confirmed session, and a dialog-state wait for the confirmed receipt sheet.
- **Accessibility demo:** initial Phase 7 demo axe flagged low-contrast `.clock > p` (inherited `p` muted color over darkened clock); explicit `.clock p{color:inherit}` fixed contrast; final 10-state axe is 0 violations.
- **Setup notice/unknown:** tracker no longer shows a saved setup notice when merely opening an unidentified machine after a prior setup row; unknown state now has explicit “No machine identified” copy and blank-load explanation.
- **Capture robustness:** `capture-phase7.mjs` iterated on setup field order (machine label/seat/pins before alias so alias input stays mounted), gym activation wait, kg/history toggle assertions, chooser Escape/settle and pending-finish URL handling until the final run exited 0 with zero page errors.

### Fresh production evidence

- **Screenshots:** `APP_URL=http://localhost:3033 BUILD_SHA=b9817b53283e7293b85ee2644adbf2239c751795 node repnotch/checks/capture-phase7.mjs` → exit 0, **44 `p7-*.png`**, manifest `phase:7`, `version:0.6.0-beta.1`, `buildSha:b9817b53283e7293b85ee2644adbf2239c751795`, `capturedAt:2026-12-23T08:32:42.708Z`, `shots:44`, `galleryFiles:14`; 14 site copies in `repnotch/site/assets/screenshots/`; `manifest-phase4.json` and `manifest-phase5.json` preserved; no page errors. Captures use Chromium 390×844@2x, 1440×900@1x, 320×568@2x, 195×422@2x zoom-equivalent; all accounts/gyms/equipment/cardio/native events/photo are synthetic. Manifest records per-file SHA-256, viewport, engine, theme, state, fixture, build SHA, command and `notCaptured` list.
- **Walkthrough:** `APP_URL=http://localhost:3033 BUILD_SHA=b9817b53283e7293b85ee2644adbf2239c751795 OUT_DIR=<temp> node repnotch/checks/record-phase7-walkthrough.mjs` → `repnotch/media/repnotch-phase7-walkthrough.mp4` (**49.00 s, 390×844, 25 fps, H.264 yuv420p, 695,344 bytes**, SHA-256 `431d2c427f428ba1c4a2c7dec87a8df90f1e1ab4cdaa3c1a88c8b197537559b1`) and `repnotch-phase7-walkthrough.srt` (SHA-256 `317bb21a8d63475ac5fb8714280578d7004f0314cd132bf51bba6396e3340de9`). Real signed-in production build, synthetic account/two gyms, no native/Watch footage, no third-party music or private data; 15 silent SRT cues verified against a 15-frame contact sheet (Today → known pin/chooser → log/rest → defer/undo/edit → confirmed finish → cardio tiles/blank bike 12 min → history/date-only detail → Riverside vs My gym exact progress → More/limits). Historical Phase 4/5 videos remain in `repnotch/media/`.
- **Site staging:** `node repnotch/checks/build-site.mjs` stages 56 files; `/about/` uses current `p7-*` gallery (14 figures) and build SHA `b9817b53`; `/` is the rebuilt standalone Phase 7 demo (`repnotch/showcase/index.html`). Both checks and staged site pass at 390×1440 with no external requests. `repnotch/media` and screenshots are local only; no remote fonts/images/CDN.
- **README/social/brand:** README rewritten for Phase 7 with current screenshots, demo/landing links, feature/architecture/limits/provenance and exact verification counts; README cover, GitHub social and Open Graph PNGs regenerated from the current production captures and brand tokens by `repnotch/brand/cover.html`; historical cover images were replaced only in working branch, old tags/releases untouched.

### Accessibility, responsive, theme and locale checks

- Demo axe: 10 states 0 violations (see `checks:repnotch` above); staged landing + demo axe 0 at 390/1440; demo walkthrough covers 320/390/430/768/1024/1280/1440 widths, no overflow, all images local data URLs. Production `phase7.spec.ts` checks Settings scroll/button bounds at 320/390/430 and calendar/timezone/day rendering; captures include 320×568, 195×422 zoom-equivalent true reflow, real dark toggle state and 390-wide default. Theme tokens verified contrast ratios at token definition (text/paper 15.3:1, muted/paper 6.3:1, orange/paper 4.9:1, primary/white 11.6:1; dark text/paper 15.9:1, primary/dark 12.5:1). Manual keyboard/focus review and VoiceOver/TalkBack on physical devices remain pending; no automated tool replaces them.

### Blocked / not claimed in Phase 7

- **Local arm64 Docker field rehearsal not re-run:** disk/headroom and Colima were not used for a new Phase 7 build/field flow; CI Docker smoke (fresh `linux/amd64` production image, entrypoint migrations, health/register/login) is the container gate and must be green before merge/release. Phase 6 local arm64 field rehearsal evidence remains historical and labelled.
- **Native/Watch:** Phase 7 changed no Swift source and ran no new Xcode simulator/watchOS build; earlier Phase 6 source-only builds/tests (iOS Swift 10 tests with 1 live-server skip; watchOS SDK build; no runtime/hardware) remain historical. Native/Watch are not required for the web app, are not signed, and are packaged only as experimental source in release assets.
- **Physical/field:** physical iPhone Safari/PWA, real decimal/numeric keyboard, VoiceOver/TalkBack, real HealthKit authorization/samples, real Apple Health export, camera QR scanning, signed builds, paired Watch runtime/hardware and three real gym visits are unverified. Repnotch remains a beta prerelease; no fake device/screenshot/video claims are made.
- **Browser-engine nuance:** WebKit automated runs are emulation; the expected cold-offline navigation skip remains and one transient WebKit prefetch console error did not reproduce. No claim of Safari/iOS hardware verification follows from WebKit runs.
- **Optional native archive and release upload:** release staging uses existing `scripts/repnotch-release.sh`, updated to stage Phase 7 walkthrough, screenshots evidence ZIP, notices/SBOM/provenance and site/demo/native ZIPs; GitHub release/Pages publication and live byte/checksum verification are recorded in the private final progress ledger after merge. GitHub social preview image may require manual owner upload from `repnotch/brand/github-social.png`.
