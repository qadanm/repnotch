# Repnotch | Designing a workout tracker for gym machines

I wanted a routine I could follow on my phone from the first machine to the last. Between sets, I need to know what I lifted, how long I have to rest and where I’m going next. That gave me a simple way to judge each screen. Can I put the phone back down and keep training?

I built the workout around three moments.

- **Before a set**, show the machine, its setup and the previous weight and reps together.
- **Between sets**, start the rest timer and show what’s next. If a station is busy, let me come back to it.
- **After a workout**, make every set easy to review. Reps matter as much as weight when I look back over a few weeks.

[Try a sample workout](https://qadanm.github.io/repnotch/) · [Read the illustrated case study](https://qadan.co/work/repnotch/)

The engineering notes below document how the design evolved from GymCoach. Measurements refer to the builds named in each section.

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

## Phase 3 — gym-floor excellence and portfolio evidence

Phase 2 shipped the working machine log, but the forensic audit found the signed-in Today still behaved like a marketing landing page, the active workout stacked week totals, alerts, rest and a full second station card, setup fronted the photo upload, earlier sets could not be corrected, and "next pin" depended on pin data that was tedious to maintain. Phase 3 addressed those findings directly:

| Audit finding                                                               | Phase 3 response                                                                                                                                                                 | Evidence                                                                                         |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Today hero, tall content, CTA only went to `/machines`, "Skip setup" anchor | State-driven Today with one primary action and direct guarded draft creation/resume; no marketing image inside the app                                                           | `today-390`, `today-walk-390`, `today-complete-390`, `playwright.repnotch.config.ts` Today flows |
| Hidden horizontal nav + theme/language/logout crowding the gym flow         | Mobile Today/Train/History/More tabs, desktop named rail, More page for everything else; active workout header has only Exit, x/16 sets and Plan                                 | `today-1440`, `progress-1440`, E2E navigation checks                                             |
| Setup form fronted photo and mixed progression concepts                     | Compact setup row + Details sheet: identity first, optional notes, one clearly chosen progression mode (pins / fixed increment / no rule), private photo collapsed and secondary | `first-set-setup-390`, unit/E2E persistence and isolation tests                                  |
| Blank load looked broken and Log button looked active                       | Blank weight + "Choose load" + visible "Enter a load to log this set." reason and disabled Log until valid                                                                       | `station-first-visit-390`, phone test, new-account E2E                                           |
| Long reason, misaligned controls, redundant occupied block                  | Concise reason line, aligned steppers, explicit optional effort, Swap before set 1, one Do later action                                                                          | `pin-suggestion-390`, `deferred-390`                                                             |
| Defer notice stacked below week totals                                      | One inline deferral notice + Undo above the current station; week totals moved to Today/Progress                                                                                 | `deferred-390`, circuit E2E                                                                      |
| Pending and permanent states contradicted each other                        | Single sync status region with strict precedence and a recovery sheet (IDs, retry, receipt check, recovery download, guarded discard)                                            | `pending-sync-390`, `recovery-390`, receipt E2E + integration                                    |
| Rest card followed by a full station card; keyboard popped up               | Focused rest mode replaces the station form; one timer, +30s, Ready early, one readiness announcement and heading focus (never numeric input)                                    | `rest-390`, circuit/phone E2E                                                                    |
| Empty measurements/health cards crowded the machine page                    | Body metrics and Apple Health live on Progress/walk card; Progress leads with exact-machine chart/table and walking by local date                                                | `progress-390`, `progress-1440`, integration progress tests                                      |
| Package/lock version drift (`beta.1` vs `beta.2`)                           | Version-integrity script wired into CI/checks/release; release candidate aligned to `0.2.0-beta.1`                                                                               | `scripts/repnotch-version-check.mjs`                                                             |
| Earlier sets could not be corrected                                         | `EDIT_SET` patch integrated through IndexedDB revision/lease with inline Recorded sets editing; finished-history edit gets an expected-value 409 guard                           | Offline correction E2E, 18 reducer tests, integration amend test                                 |
| Pins required raw comma lists; history confused variants/copies             | 16 generic diagrams, Details pin list, strict physical keys, per-machine progress separated by exact key                                                                         | Art tests, prefs/unit E2E, progress integration + E2E                                            |

### Measured taps (Phase 3 production build, 390×844)

`repnotch/checks/measure-flows.mjs` clicks real controls in Chromium against the disposable production stack. Phase 1 baseline figures (`b34eb4f`) were measured with the same click-counting method in Phase 2; Phase 3 counts are from the candidate build.

| Flow                                                   | Phase 1 baseline                                         | Phase 3                                                                                           |
| ------------------------------------------------------ | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Today → active machine without a draft                 | 2 (`Start with machines` → plan Start)                   | **1 direct tap** (`Start workout` creates/resumes and navigates only after durable local success) |
| Log a correct prefilled set on a returning station     | 1                                                        | 1                                                                                                 |
| Resume unfinished circuit from Today to active session | 1                                                        | 1                                                                                                 |
| Swap to alternative variant before set one             | 1                                                        | 1                                                                                                 |
| Defer current station after set one                    | 2 (`Machine occupied?` → `Move this station to the end`) | **1** (`Do later`), **1** Undo                                                                    |
| Correct an earlier unsubmitted set                     | unavailable                                              | **3 taps** (`Recorded sets` → `Edit` → `Save set`) plus typing load/reps                          |

### Phase 3 limitations (kept honest)

- Physical iPhone Safari/PWA, VoiceOver/TalkBack, camera capture, real on-screen keyboard and real Apple Health app export are not hardware-tested; the automated evidence is Chromium + Playwright WebKit emulation plus a manual checklist.
- The original equipment SVGs are generic recognition drawings, not model-specific manuals; no load/setup is inferred from them.
- Bodyweight/measurements/photos and older upstream progress cards remain visible below the new machine-progress section on Progress rather than being fully collapsed, to preserve inherited workflows and tests; the default view of `/progress` leads with exact-machine data.
- Preference snapshots freeze plan/display choices for new drafts; editing an old draft's order/unit still uses the existing draft actions (variant swap before set one, Do later, etc.), not the preferences form.
- No native HealthKit integration exists in the browser. The optional iOS companion source is included as experimental with server pairing/ingest/receipt tests and a passing simulator build, but physical iPhone HealthKit/camera behavior remains unverified; no Watch writer is shipped.

## Phase 4 — field-ready hardening and honest evidence

Phase 4 started from the Phase 3 audit and focused on what the gym floor exposes: Today's primary action must match the account's real local state, in-progress work must survive lost responses and multiple tabs, machine setup must not be silently discarded, converted loads must remain readable, and the public evidence must be generated from the real production build.

| Audit area                                               | Phase 4 response                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Today mixed marketing, account identity and legacy forms | Compact day agenda projected by pure `projectDay`/`walkTotals`; account/legacy links moved to More; pending vs confirmed finish clearly separated; independent walk dialog on any day; previous-account workout hidden after logout.                                                                                                    |
| Second tab could start after a pending finish            | Unresolved-finish guard moved inside the `startOrResumeDraft` IndexedDB transaction; E2E proves a stale idle tab is blocked with zero drafts created.                                                                                                                                                                                   |
| Pending/queued work treated like saved                   | Lost-response receipt E2E/recording: Today shows "Workout saved on this device", no Start button, survives reload; owner receipt check confirms the exact session; recovery sheet exposes operation ID, error, retry, receipt check, recovery JSON and guarded discard.                                                                 |
| Machine setup/identity edge cases                        | Combined label + setup save fixed; label/variant switch loads the target unit's setup; unknown legacy rows separated from exact-machine progress; exact chart uses points with reps and no misleading line.                                                                                                                             |
| Blank/zoom/unit clipping and hidden actions              | W1/W5 baseline reproduced then fixed and recaptured; 24.95 kg load unclipped; Plan houses Finish/Undo during rest; sticky Apply bar visible above tab bar.                                                                                                                                                                              |
| Native server/Swift integrity gaps                       | Protocol v2 bindings/instance identity, lock-ordered ingest, durable actionable reviews with revision/idempotency guards, legacy honest rows, partitioned checksummed Swift store, bounded HealthKit pages, exact-receipt guard, live Simulator synthetic test; physical/Watch runtime gates remain open and are labelled experimental. |
| Public evidence                                          | Demo parity rebuild, landing rewrite, 30 measured production captures + Simulator connected capture, 44.60s H.264 walkthrough with title/end cards and captions, manifest build SHA, explicit cost/native/Watch/field limits.                                                                                                           |

### Measured taps (Phase 4 production build `efcf77f1`, 390×844)

`repnotch/checks/measure-flows.mjs` clicks real controls in Chromium against the disposable production stack on a deterministic Monday:

| Flow                               | Taps       | Notes                                                                                                        |
| ---------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------ |
| Today → planned machine workout    | 1          | `Start workout`                                                                                              |
| Log prefilled next-pin set         | 1          | load/reps are prefilled; effort optional input only                                                          |
| Exit rest → Resume from Today      | 1          | deliberate single tap; draft kept                                                                            |
| Swap before first set              | 1          | concise label, full accessible target                                                                        |
| Defer station                      | 1          | inline Undo follows                                                                                          |
| Undo defer                         | 1          | returns to station with set intact                                                                           |
| Correct an earlier unsubmitted set | 3 + typing | Recorded sets → Edit → Save set; current inputs/rest preserved                                               |
| Log a walk from Today              | 2 + typing | Log walk → Save walk                                                                                         |
| Pending finish → confirmed receipt | 2          | Review sync → Check save status (details expand optional); after reload Today showed 0 Start workout buttons |

### Phase 4 limitations (kept honest)

- No physical iPhone Safari/PWA, real VoiceOver/TalkBack, real camera QR, real HealthKit samples/authorization, real Health export or paired Watch test; Watch runtime was unavailable (SDK compile + contract tests only). Web is `v0.3.0-beta.1` prerelease; native/Watch are experimental source.
- Local Docker evidence is arm64 after resizing the disposable Colima VM; linux/amd64 CI Docker smoke is the release check for that architecture.
- Standalone demo is static synthetic parity, not the production backend; all production claims come from the signed-in build captures/tests recorded in `docs/repnotch/testing.md`.

## Phase 5 — from exact labels to trustworthy continuity (`v0.4.0-beta.1`)

Phase 4 made the machine-first loop pleasant; Phase 5 fixes the failure modes that appear once someone really uses it across gyms, dates, interruptions, restores and devices. The central lesson is that **identity and authority must be frozen at capture, fenced at the server, and restored transactionally** — a label, active-gym guess or local timestamp is never enough.

- **Problem:** a gym chain can have the same “Near window” machine label in two locations; a generic station key or exercise name silently mixes their history and load suggestions. A walk saved after midnight can land on the wrong day, and a manual walk followed by a Health import can double-count the same walk. Cached authenticated HTML and shared-tab state can reassert an old account after logout/switch. A client-supplied Watch epoch can overwrite a newer session after a delayed stop. Backup v20 dropped durable native Health provenance on restore, and a restore could let stale offline writes replay into the new owner generation.
- **Approach:** physical identity is now owner gym ID + `GymEquipment.id`; draft v2 freezes gym/generation/equipment/typed load at Start, today asks before switching gym for the _next_ workout, and the server rejects archived/mismatched/foreign gear while still allowing a frozen pending lift to commit. Progress groups by `equipment:<gymId>:<equipmentId>` with alias + gym labels; unknown gear is a separate explicit state. Walks capture local day/zone/precision and symmetric overlap review handles both orders, while multiple explicit manual walks stay allowed. Backup v21 carries portable native devices/receipts/samples/reviews, validates raw secrets/duplicates/links before any purge, relinks references in one transaction, revokes restored devices and increments the owner generation. The PWA no longer caches authenticated HTML/API: cold offline navigation is a generic public shell, already-open offline work stays durable, and logout/account switch fails closed across tabs (including an offline pending-logout marker that middleware completes on the next request). Watch mirror uses a server-allocated monotonic generation + random mirrorId, exact publish/stop lease checks, persisted tombstones and a Watch receiver that remembers clears across restarts and displays last-updated/stale honestly.
- **Verified scope (truthful):** see `testing.md` Phase 5 for exact local unit/integration/browser counts, Playwright Chromium/WebKit matrices, backup/restore and (if the local Docker rehearsal ran) isolated arm64 evidence, plus the local arm64 field-container rehearsal (the isolated second Docker project was blocked by the local resource gate) and exact list of blocked physical hardware/field gates. Synthetic production captures (two gyms sharing an alias, unknown blank, calendar/pending walk, generic offline shell, exact progress) are in `screenshots/manifest.json` with build SHA and hashes.
- **What this demonstrates:** not a visual redesign, but a continuity-of-authority redesign across browser storage, server transactions, backup restore and an optional read-only peripheral. It is deliberately released as **`v0.4.0-beta.1`**: the web app is ready for supervised use and self-hosting, while physical iPhone Safari/PWA/VoiceOver, real HealthKit data, Watch runtime and three real field sessions remain manual gates.
