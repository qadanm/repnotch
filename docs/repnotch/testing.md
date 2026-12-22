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
