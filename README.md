<p align="center">
  <a href="https://qadanm.github.io/repnotch/"><img src="repnotch/brand/by-the-window.jpg" alt="Repnotch. Same name. Different machine. A leg press by the window, with seat 4 and a 55 lb suggestion." width="100%"></a>
</p>

# Repnotch

**A free, self-hosted workout log for people who use gym machines.**

I built Repnotch because “leg press, 50 lb” left out the part I kept forgetting. Which leg press? Where did I set the seat? What’s the next pin on this particular stack?

I wanted to open my phone, see the answer, and log a set with one tap. I started with [GymCoach](https://github.com/gymcoach-app/gymcoach) and made the physical machine the starting point for the workout.

**[Try a sample workout](https://qadanm.github.io/repnotch/)** · [Run your own copy](#quickstart) · [How I designed it](https://qadan.co/work/repnotch/) · [Watch 49 seconds](repnotch/media/repnotch-phase7-walkthrough.mp4) · [Contribute](CONTRIBUTING.md)

[![CI](https://github.com/qadanm/repnotch/actions/workflows/ci.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/ci.yml) [![Walkthrough](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml)

## A workout in three screens

<p align="center">
  <img src="docs/repnotch/screenshots/p7-today-first-390.png" alt="Today starts an eight-machine workout. Cardio is optional." width="31%">
  <img src="docs/repnotch/screenshots/p7-active-known-390.png" alt="Riverside leg press, set one. Seat 4, last session 50 lb, next pin 55 lb." width="31%">
  <img src="docs/repnotch/screenshots/p7-sync-pending-390.png" alt="A workout is saved on this device and waiting to sync." width="31%">
</p>

1. **Start or resume.** Eight machines, two sets apiece. If someone is using a station, choose **Do later**. You can undo it.
2. **Check your setup.** Two machines can both be called “near window.” Only the one you pick supplies the seat, history and pin suggestions. Unsure which one? Leave it unidentified and enter a weight. The app keeps that set separate.
3. **Finish with a clear answer.** An open workout can continue offline. Until the server confirms the save, the phone says it has a local copy. You can check the receipt before retrying. A cold offline launch shows a private-data-free page until you reconnect.

Walk, treadmill, stationary bike and elliptical are optional. A 12-minute ride with no measured distance stays a 12-minute ride. No daily walking target, subscription or AI key required.

_Images show the [web beta](https://github.com/qadanm/repnotch/releases/tag/v0.6.0-beta.1) with synthetic data. The cover combines an actual screen with a generated gym scene. [All 44 captures and their build information](docs/repnotch/screenshots/manifest.json) · [Captioned walkthrough](https://qadan.co/work/repnotch/#one-hand-between-sets)_

## Quickstart

**Just exploring?** The [interactive demo](https://qadanm.github.io/repnotch/) uses invented examples and resets on reload. Try the returning lifter scenario, then switch gyms. To open it locally, run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html`.

**For your own workouts**, use Docker with Compose 2.24.4+, Git and OpenSSL. Start with a fresh directory. Keep an existing installation's secrets and volumes intact. The following commands build from the default branch.

```bash
(
  set -euC
  umask 077
  git clone https://github.com/qadanm/repnotch.git repnotch
  cd repnotch
  password=$(openssl rand -hex 24)
  signing_key=$(openssl rand -base64 48)
  printf 'POSTGRES_PASSWORD=%s\nJWT_SECRET=%s\nLLM_PROVIDER=demo\n' \
    "$password" "$signing_key" > .env
  docker compose -f docker-compose.selfhost.yml -f compose.repnotch.yml \
    -p repnotch up -d --build --wait
)
```

Open [127.0.0.1:3000](http://127.0.0.1:3000) on the host. For a phone, follow the [private HTTPS setup](docs/repnotch/self-host.md). The example keeps the app on loopback and the optional coach in demo mode. The software is free. You provide the server.

**Before relying on the log**, [rehearse a restore](docs/repnotch/own-server.md) using two synthetic gyms. A JSON export covers synced account data. Device-only photos, unsent drafts and pending saves stay on the device. Protect the database, uploads and configuration separately.

## Where to start in the code

| Question                                 | Start here                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Why did it suggest this pin?             | [Load proposal](lib/machines-proposal.ts) and [station controls](app/%28app%29/machines/components/station-card.tsx)            |
| What if two tabs retry the same workout? | [Outbox](lib/machines-sync.ts), [local transactions](lib/machines-store.ts) and [recovery tests](lib/machines-recovery.test.ts) |
| What survives a restore?                 | [Import and export](app/api/backup/route.ts) and [disposable restore drill](scripts/repnotch-rehearse.mjs)                      |
| Can I try a change without a database?   | [First contribution](CONTRIBUTING.md#your-first-change) and [demo](repnotch/showcase)                                           |

[Architecture](ARCHITECTURE.md) · [Test evidence](docs/repnotch/testing.md) · [Accessibility](docs/repnotch/accessibility.md) · [Screenshots](docs/repnotch/screenshots/README.md) · [Product site](https://qadanm.github.io/repnotch/about/) · [Changelog](CHANGELOG.md)

## Release status

The [released build](https://github.com/qadanm/repnotch/releases/tag/v0.6.0-beta.1) is a **web prerelease**. It predates the new stack picker and restore drill in this checkout. Physical iPhone installation, the software keyboard, screen readers and real gym visits still need field verification. [Apple Health and the read-only Watch mirror](docs/repnotch/native.md) are experimental source projects. Neither is needed to train.

[Tagged technical notes and verification](https://github.com/qadanm/repnotch/blob/v0.6.0-beta.1/README.md) · [Privacy](docs/repnotch/privacy.md) · [Security reporting](SECURITY.md) · [Support](SUPPORT.md)

## License and provenance

Repnotch is an independent derivative of GymCoach, maintained by [Moe Qadan](https://qadan.co/). The [upstream MIT license](LICENSE), [Repnotch MIT license](LICENSE-REPNOTCH), [notices](LICENSES/) and [lineage](docs/repnotch/provenance.md) are preserved.

Space Grotesk Bold is bundled under the SIL Open Font License. The 16 fallback diagrams are CC0. The [22 generated product illustrations](public/repnotch/machines/phase7/manifest.json) and campaign scene are separate artwork. Generic illustrations help identify the exercise category. Always choose the actual equipment for your own log. See [asset and dependency notices](docs/repnotch/licenses.md).
