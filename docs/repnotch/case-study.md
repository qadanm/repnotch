# Case study: from a generic tracker to a machine-floor log

## The real problem

People who train on weight-stack machines lose time and confidence answering
small questions every visit: which seat hole, which pad position, which pin was
last time's working weight, is this machine the same model as the one across
the room, and what do I do when someone is already using it? A generic
exercise log remembers sets, not the physical machine. It also tends to turn
busy equipment into a dead end and to suggest a heavier load from a different
machine or an unconfirmed effort.

Repnotch focuses on that moment: returning to a machine and knowing its setup,
its real pin positions and its own history, while keeping the ordinary
GymCoach training log intact for everything else.

## Constraints and accepted tradeoffs

- **Preserve the working Phase 1 implementation.** Rather than starting from
  upstream `main`, Repnotch builds on the final Phase 1 commit (`b34eb4f`,
  including its unmerged `feature/machine-day` PR). The additive migration,
  server APIs, IndexedDB draft/outbox/photos, review flow and tests were kept.
- **One selector algorithm.** The kit's `nextPin`/`defer`/`isComplete`/`restLeft`
  rules moved into `lib/machines-decisions.mjs`; the production adapter and the
  standalone walkthrough both use it, with parity fixtures covering no
  history, changed stack, pin gaps above 10%, top of stack, missing effort,
  eleven reps, mixed loads and decimal pins.
- **Physical identity is a key, never a translated name.** Equipment is keyed
  by station + variant + machine number. A manually named item in Settings is
  not silently adopted; a second unit with the same model gets its own key,
  setup and history, and a stale weight from unit #1 is never prefilled for
  unit #2, even after reload.
- **No invented stacks or silent raises.** No previous history leaves the
  weight blank. Real pins drive the next-pin suggestion; a previous load that
  is not on the configured stack blanks the input and says the machine has its
  own settings. Saving new pins refreshes the prefilled suggestion immediately.
  Set two always repeats set one.
- **The signed-in app must feel like the product, not a demo skin.** The
  Repnotch palette, bundled Space Grotesk Bold, wordmark, Today hero, station
  rail, setup/last-time panel, orange primary action and rest clock were
  applied to the real pages and components. The standalone HTML walkthrough is
  kept isolated, synthetic and backend-free; none of its constants are
  imported into the production profile.
- **Disputed media was removed rather than rationalised.** The upstream
  exercise frames had unresolved image ownership in their source project, so
  they were removed from the tree, runtime, caches and public export, replaced
  by original setup notes and a neutral glyph. The historical fork was not
  rewritten; the public repository is a clean source export with documented
  provenance and a removal manifest with SHA-256 digests.

## Rejected alternatives

| Alternative                                                                     | Why not                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New machine-specific database tables                                            | Phase 1 already stored physical-machine configuration on `GymEquipment` and identity on `Exercise`/`Session` via one additive nullable migration. Reusing it keeps backups, settings, history and migrations coherent. |
| Import the sample's synthetic inventory into the production profile             | The walkthrough's defaults are demo data. Production has no fabricated first load, stack or history.                                                                                                                   |
| Identify machines by display name (or translated name)                          | Breaks localization and makes two physical copies collide. Keys are explicit; display names are labels only.                                                                                                           |
| Keep the vendored exercise frames because the bundled README says public domain | The source project distinguishes the dataset from images whose ownership is unresolved. Even with a removal from the current tree, old blobs remained in history, leading to the clean-export approach.                |
| Replace the app with a separate lightweight demo-like app                       | Would discard accounts, history, programs, Apple Health import, localization, self-hosting and tests. Repnotch is the integrated app.                                                                                  |
| Auto-log at rest zero or auto-advance sets                                      | Violates safety and user control; the timer announces readiness once and never logs.                                                                                                                                   |
| Keep a timer as `setInterval` counting                                          | Suspension/backgrounding drifts. Remaining time is derived from an absolute deadline.                                                                                                                                  |
| Offer an increase from a different machine or unknown effort                    | Both are explicitly excluded; the previous snapshot is per physical machine and effort must be confirmed.                                                                                                              |

## Observable result

- **Today** starts with machines ("Start with machines" / "Skip setup"), has no
  body-metric/photo/membership gate, resumes an unfinished circuit before
  offering a new start, opens the walk first on suggested walking days
  (browser-local calendar) and keeps every existing section reachable in a
  scrollable, keyboard-accessible nav. No zoom clamp; safe-area padding kept.
- **Machine Day circuit**: a 16-segment rail, setup/last-time card, real
  pin-aware reason line (`Try 55 lb…`, `Repeat 50 lb. The next pin is more than
10% heavier.`, `This machine has its own settings…`), steppers plus direct
  numeric entry, Do later with inline Undo, a quiet circuit header with Exit
  that preserves drafts, and a dark rest clock showing the upcoming station and
  setup. Rest zero announces readiness once; no automatic set.
- **Walking** accepts distance, minutes and an editable local date (today or
  earlier; future/impossible dates refused), accumulates partial walks on the
  correct local day, and explains Apple Health overlaps with a keep-existing
  (skip) vs add-separately choice.
- **Weekly progress** shows partial vs full lifting days and walk goals, an
  accessible "This week by machine" table of actual loads, and weight/waist
  trends; measurements store canonical kg/cm (200 lb → 90.718474 kg, 40 in →
  101.6 cm) and changing units does not change stored facts.
- **Recovery and upgrade**: immutable outbox with idempotent replay (one record
  after a lost response), reload/offline recovery, two-tab revision/lease
  conflicts with Reload latest, account-scoped IndexedDB, and a v19 JSON backup
  that now includes physical machine setup and variant identity. The upgrade
  test reopens persisted same-origin draft, synthetic local photo, pinned setup
  and a queued walk after a synthetic outage, syncs exactly once and verifies
  the server export (device photo never included).
- **Exercise viewer** shows equipment notes and a neutral glyph with no media
  request; old `/exercise-media/...` URLs return 404 and old caches are purged.

### Measured taps (same Playwright script, two real production builds)

`repnotch/checks/measure-flows.mjs` clicks real controls at 390×844 in
Chromium against a disposable database. The Phase 1 baseline was built from
`b34eb4f0330c4604c0e737ada590316cd77f7a6f` and measured with the same script;
Repnotch was measured at build `2db3c28`.

| Flow (starting point)                                                      | Phase 1 baseline                                              | Repnotch               |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- | ---------------------- |
| Log a correct prefilled set on a returning station (from prefilled inputs) | 1 tap                                                         | 1 tap                  |
| Resume an unfinished circuit from Today to the active station              | 1 tap                                                         | 1 tap                  |
| Swap to the alternative variant before set one                             | 1 tap                                                         | 1 tap                  |
| Defer the current station after set one                                    | 2 taps (`Machine occupied?` → `Move this station to the end`) | **1 tap** (`Do later`) |

The deferral flow is one tap shorter; the other counts were already minimal and
were kept at one tap rather than traded for extra steps. These figures are
synthetic-browser measurements, not user research.

### Reproducible checks

- `tests/e2e/repnotch.spec.ts` (Chromium + WebKit against a production build):
  7 flows including Today first use/walking day/resume, real pin + second-unit
  isolation after reload + gap hold, rest readiness/defer/undo, walk dates and
  weekly loads, and the upgrade/sync-once/export flow.
- `tests/e2e/machines.spec.ts` (Chromium + WebKit): full Phase 1 regression
  matrix — 16 sets, variants/setup/photo isolation, timer/reload/skip/undo,
  stale drafts, offline recovery, outbox retries/action-required, Apple Health
  import/overlap, phone layout/200% text/keyboard/contrast/theme. One WebKit
  test skips offline navigation reload because of a Playwright WebKit internal
  error; Chromium runs it.
- Unit/component tests (Vitest), integration tests against disposable
  PostgreSQL, new backup v19 round trip, axe-core on the standalone walkthrough
  states, and the walkthrough checks. Exact commands and counts are in
  [testing.md](testing.md).

## Limitations

- **Physical iPhone hardware was not available.** Chromium and Playwright
  WebKit emulation at phone widths are not Safari on a real device; VoiceOver,
  camera capture, on-screen keyboard behavior, large accessibility text and
  real PWA install/offline behavior remain manual checks (script in
  [self-host.md](self-host.md)).
- **Local Docker build/run could not be executed** on the build machine
  (daemon unavailable). Merged Compose configuration was validated
  (`repnotch:local` + `postgres:16-alpine`, loopback port), the production
  build and persistence were exercised directly with PostgreSQL, and the CI
  Docker smoke job builds and probes the image on GitHub Actions. The
  documented `pg_dump`/`psql` restore commands were not run locally because
  those binaries were absent; JSON backup/restore is integration-tested.
- **Full Machine Day translation**: new Repnotch UI strings and Today copy are
  translated in all eleven locales, and the `i18n` contract test passes, but
  older Machine Day catalog strings still fall back to English in locales that
  do not override them (zh-CN has partial overrides). This is an inherited
  Phase 1 gap, noted for future translation rather than hidden.
- **Editing arbitrary earlier sets**: wrong sets are corrected by Undo last
  set/re-logging; there is no inline edit of a non-latest set in Review yet.
- **History tradeoff**: the public repository uses fresh history; original
  authorship is credited in `LICENSE`, `LICENSE-REPNOTCH` and
  [provenance.md](provenance.md) rather than by Git ancestry. The fork
  `qadanm/gymcoach` keeps the full history and PR #1.
- **Shared exercise demonstration imagery** is gone by policy; the viewer
  offers original setup notes, an optional Commons search link and
  device-local Machine Day photos, not a built-in video library.
- No claim of medical benefit, user growth, ratings or trademark clearance is
  made.
