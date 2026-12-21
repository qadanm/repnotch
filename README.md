<p align="center">
  <img src="repnotch/brand/readme.png" alt="Repnotch — Your last set, right where you left it." width="100%">
</p>

# Repnotch

**Machine training log.** Which seat setting did you use last time? Which pin
was your working weight? What if someone is already on that machine? Repnotch
keeps those answers with the physical machine so you can get on with your next
set. It is free, self-hosted, local-first, and works without any AI key or paid
service.

**[Try the interactive walkthrough](https://qadanm.github.io/repnotch/)** — static sample, no account or server needed · [Self-host guide](docs/repnotch/self-host.md) · [Architecture and sync](docs/repnotch/architecture.md) · [Case study](docs/repnotch/case-study.md) · [Provenance](docs/repnotch/provenance.md) · [Privacy](docs/repnotch/privacy.md) · [Testing](docs/repnotch/testing.md)

> **Standalone sample vs. app.** `repnotch/showcase/index.html` is an isolated,
> synthetic, in-memory walkthrough with no server or saved profile. The
> screenshots in the next two sections are labelled separately: the first row
> is the standalone sample; the second is the real signed-in app.

## Try the standalone walkthrough (no server)

Open the **[live static walkthrough](https://qadanm.github.io/repnotch/)** (published by `.github/workflows/repnotch-pages.yml`), or run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html` locally.
It uses synthetic sessions only, works without a backend and resets on reload.
Choose **Swap machine** on the leg press, then **Do later** — the new machine
has its own history and the original station stays in your plan.

| Pick a load                                                                 | Between sets                                                  | Change the order                                        |
| --------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------- |
| ![Sample leg press setup and selector controls](repnotch/showcase/lift.png) | ![Sample rest timer and next set](repnotch/showcase/rest.png) | ![Sample reordered circuit](repnotch/showcase/plan.png) |

_Screens from the standalone sample (`repnotch/showcase/`), not the signed-in app._

## The signed-in app

<p align="center">
  <img src="docs/repnotch/screenshots/today-390.png" alt="Repnotch Today screen: Start with machines, weekly strip and daily walk" width="260">
  <img src="docs/repnotch/screenshots/pin-suggestion-390.png" alt="Repnotch station: Seat 4, last time 50 lb × 12, Try 55 lb next pin" width="260">
  <img src="docs/repnotch/screenshots/progress-390.png" alt="Repnotch daily walk and This week by machine table" width="260">
</p>

_Production screenshots from the signed-in app with synthetic demo accounts
and a disposable database (Chromium, 390×844, light theme). Capture metadata
and the rest of the screens are in
[docs/repnotch/screenshots/](docs/repnotch/screenshots/README.md)._

- **Today** puts machines first (**Start with machines** / **Skip setup**), asks
  for no body metrics, photos or gym membership, resumes an unfinished circuit
  before offering a new start, opens the walk first on suggested walking days,
  and keeps programs, history, progress, coach/chat and settings under **Other
  training**.
- **Machine Day** is eight stack/cable stations, two sets each (16 sets), with
  the standard or alternative variant for every station. A first visit leaves
  the weight blank. The station card shows your saved setup, last result and a
  real reason for the suggestion, with steppers or direct entry and an
  explicit "I had at least 2 reps left" confirmation.
- **Real pins, not invented stacks**: configure a machine's actual stack pins
  in Setup. After two sets at the same load with 12+ reps and confirmed effort,
  the next real pin is offered only when it is at most 10% heavier; otherwise
  it holds and explains why (top of stack, gap too large, changed stack, or
  repeat). A second physical unit of the same model has its own number, setup
  and history, and a stale load from another machine is never offered.
- **Busy equipment**: **Do later** rotates the station behind the rest and
  offers Undo; **Swap machine** switches variant only before the first set.
- **Rest** counts from an absolute deadline (survives suspension), shows the
  upcoming setup, +30s, Skip and Return to set; at zero it announces readiness
  once and never auto-logs. **Finish early** asks for confirmation and keeps a
  partial session out of full-workout day counts.
- **Daily walk**: distance, minutes and an editable local date; partial walks
  accumulate on their own day; Apple Health files import through a local
  preview/dry run with overlap review (keep existing vs. add separately).
- **Progress**: Monday–Sunday local week, lifting days and walk goals, actual
  loads by machine in an accessible table, and weight/waist over time. Units
  default to pounds, inches and miles while canonical data stays kg/cm/m.
- **Local-first and resilient**: account-scoped IndexedDB drafts, immutable
  outbox, idempotent server replay (same UUID + client timestamps), visible
  conflict/retry/action-required states, device-local private photos, and a
  v19 JSON backup that includes machine setup and variant identity.
- **Exercise guidance without disputed media**: shared upstream exercise
  frames were removed because their ownership was unresolved
  ([manifest](data/exercise-media.json)); the viewer shows original setup notes
  and a neutral equipment glyph, and old `/exercise-media` URLs/caches are
  retired.

### Run it locally

```bash
git clone https://github.com/qadanm/repnotch.git repnotch
cd repnotch
printf 'POSTGRES_PASSWORD=%s\nJWT_SECRET=%s\nLLM_PROVIDER=demo\n' \
  "$(openssl rand -hex 24)" "$(openssl rand -base64 48)" > .env
chmod 600 .env
docker compose -f docker-compose.selfhost.yml -f compose.repnotch.yml \
  -p repnotch up -d --build
```

Open `http://127.0.0.1:3000`. The override builds local source instead of
pulling an upstream image and binds the app to loopback only. Compose 2.24.4+
is required for `!override`. `LLM_PROVIDER=demo` gives offline canned coach
answers; omit it or configure a provider key only if you want a real AI coach —
no key is required for the training log. For private HTTPS on an iPhone,
backup/restore, upgrade/rollback, Apple Health steps and the manual device
script, read [docs/repnotch/self-host.md](docs/repnotch/self-host.md).

### How the selector works

`lib/machines-decisions.mjs` is the single implementation used by the app
adapter and the standalone demo (`repnotch/engineering/decisions.mjs`
re-exports it). A stack with pins at 50, 55 and 60 lb can offer 55 after two
qualifying sets at 50. A stack that jumps from 50 straight to 60 holds at 50
under the default 10% cap. Missing effort, fewer than 12 reps, one set, mixed
loads, a changed stack or a different physical machine never unlocks an
increase. Every suggestion is editable and reversible.

[Decision rules](lib/machines-decisions.mjs) · [Production adapter](lib/machines-proposal.ts) · [Run the examples](repnotch/engineering/decisions.test.mjs) · [Parity tests](lib/machines-decisions.test.ts)

## Development and checks

```bash
npm ci && npm run db:generate
npm run typecheck && npm run lint && npm run build
npm test                     # unit/component tests (Vitest)
npm run test:integration     # disposable PostgreSQL on localhost:5434
npm run checks:repnotch      # decisions, showcase build, walkthrough, axe
npx playwright test --config playwright.machines.config.ts   # Chromium + WebKit
npx playwright test --config playwright.repnotch.config.ts   # Chromium + WebKit
```

Exact results, browser engines, known gaps and the upgrade/browser matrix are
recorded in [docs/repnotch/testing.md](docs/repnotch/testing.md). CI runs lint,
typecheck, unit, integration, build, Docker smoke, the upstream E2E suite and
the Repnotch/Machine Day Chromium + WebKit matrix.

## Documentation

- [Self-hosting, backup/restore, upgrade/rollback, private HTTPS, Apple Health, media removal, accessibility](docs/repnotch/self-host.md)
- [Architecture, sync/retry diagrams, data model, decision rules, media policy](docs/repnotch/architecture.md)
- [Case study: problem, rejected alternatives, measured taps, limitations](docs/repnotch/case-study.md)
- [Provenance, attribution, clean-export commit mapping and asset licenses](docs/repnotch/provenance.md)
- [Privacy, data locations and deletion](docs/repnotch/privacy.md)
- [Accessibility](docs/repnotch/accessibility.md)
- [Testing and verification evidence](docs/repnotch/testing.md)
- [License review, third-party notices and SBOM](docs/repnotch/licenses.md)
- [Historical Phase 1 Machine Day notes](docs/machine-day.md) and the preserved [upstream GymCoach README](docs/repnotch/upstream-readme.md)

## Origins and license

Repnotch builds on [GymCoach](https://github.com/gymcoach-app/gymcoach).
GymCoach contributors created the original training platform, account system,
imports and much of the underlying infrastructure; the completed Phase 1
Machine Day work lives in [qadanm/gymcoach PR #1](https://github.com/qadanm/gymcoach/pull/1).
Repnotch focuses on machine setup, real pin positions and interrupted circuits.
The original [MIT notice](LICENSE) is preserved and original Repnotch
contributions carry their own [MIT notice](LICENSE-REPNOTCH). The bundled Space
Grotesk Bold font is under the [SIL OFL 1.1](LICENSES/SpaceGrotesk-OFL.txt).
Third-party notices and the SBOM are in [LICENSES/](LICENSES/) and
[docs/repnotch/licenses.md](docs/repnotch/licenses.md).

Repnotch is independently maintained and has no official affiliation with,
endorsement from, or sponsorship by the upstream project. The selector image
is editorial artwork generated for Repnotch, not a photo of your gym. The
public repository is a clean reviewed source export without disputed upstream
exercise media; see [provenance.md](docs/repnotch/provenance.md).
