<p align="center">
  <a href="https://qadanm.github.io/repnotch/"><img src="repnotch/brand/readme.png" alt="Repnotch. Track your machine workouts. The Today and set logging screens." width="100%"></a>
</p>

# Repnotch

**Track your machine workouts.** Follow a routine, log your weights and reps, time your rest and see your progress from one workout to the next.

I prefer training on gym machines. I wanted to open my phone, see what was next and get back to my set. I built Repnotch around that routine, starting with [GymCoach](https://github.com/gymcoach-app/gymcoach). It’s free, open source and runs on your own server.

**[Try a sample workout](https://qadanm.github.io/repnotch/)** · [Run your own copy](#quickstart) · [How I designed it](https://qadan.co/work/repnotch/) · [Watch the 49-second walkthrough](repnotch/media/repnotch-phase7-walkthrough.mp4) · [Contribute](CONTRIBUTING.md)

[![CI](https://github.com/qadanm/repnotch/actions/workflows/ci.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/ci.yml) [![Walkthrough](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml/badge.svg)](https://github.com/qadanm/repnotch/actions/workflows/repnotch-checks.yml)

## From your first set to your next visit

<p align="center">
  <img src="docs/repnotch/screenshots/p7-today-first-390.png" alt="Today shows the full-body routine and the Start workout button." width="31%">
  <img src="docs/repnotch/screenshots/p7-active-known-390.png" alt="Log weight and reps for a leg press set." width="31%">
  <img src="docs/repnotch/screenshots/p7-progress-exact-390.png" alt="Progress shows the weights and reps recorded over several visits." width="31%">
</p>

1. **Start a workout.** The full-body routine takes you through eight machines with two sets on each. If a machine is busy, tap **Do later** and come back to it.
2. **Log a set.** Check your setup and last workout, adjust the weight or reps and tap to save. The rest timer shows what’s next. You can correct earlier sets without losing your place.
3. **See your progress.** Review a whole workout or follow one machine over time. An extra rep at the same weight counts too.

**Cardio is optional.** Add a walk, treadmill session, bike ride or elliptical workout when you want to. Time alone is enough.

**Lost your connection?** Keep logging in the open tab. Repnotch shows when a workout is still on your device and when your server has saved it. Opening the app from scratch needs a connection.

_These [web beta](https://github.com/qadanm/repnotch/releases/tag/v0.6.0-beta.1) screens use sample data. [All 44 captures and build details](docs/repnotch/screenshots/manifest.json) · [Captioned walkthrough](https://qadan.co/work/repnotch/#one-hand-between-sets)_

## Quickstart

**Just exploring?** The [interactive demo](https://qadanm.github.io/repnotch/) uses invented examples and resets on reload. Start a workout, log a set and try the rest timer. To open it locally, run `node repnotch/showcase/build.mjs` and open `repnotch/showcase/index.html`.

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

**Before relying on the log**, [practice restoring a backup](docs/repnotch/own-server.md) with sample data. A JSON export covers synced account data. Device-only photos, unsent drafts and pending saves stay on the device. Protect the database, uploads and configuration separately.

## Where to start in the code

| Question                                 | Start here                                                                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Why did it suggest this pin?             | [Load proposal](lib/machines-proposal.ts) and [station controls](app/%28app%29/machines/components/station-card.tsx)            |
| What if two tabs retry the same workout? | [Outbox](lib/machines-sync.ts), [local transactions](lib/machines-store.ts) and [recovery tests](lib/machines-recovery.test.ts) |
| What survives a restore?                 | [Import and export](app/api/backup/route.ts) and [disposable restore drill](scripts/repnotch-rehearse.mjs)                      |
| Can I try a change without a database?   | [First contribution](CONTRIBUTING.md#your-first-change) and [demo](repnotch/showcase)                                           |

[Architecture](ARCHITECTURE.md) · [Test evidence](docs/repnotch/testing.md) · [Accessibility](docs/repnotch/accessibility.md) · [Screenshots](docs/repnotch/screenshots/README.md) · [Product site](https://qadanm.github.io/repnotch/about/) · [Changelog](CHANGELOG.md)

## Release status

The [released build](https://github.com/qadanm/repnotch/releases/tag/v0.6.0-beta.1) is a **web prerelease**. The stack picker and restore drill in this branch are still under review. Physical iPhone installation, the software keyboard, screen readers and real gym visits still need field verification. [Apple Health and the read-only Watch mirror](docs/repnotch/native.md) are experimental source projects. Neither is needed to train.

[Tagged technical notes and verification](https://github.com/qadanm/repnotch/blob/v0.6.0-beta.1/README.md) · [Privacy](docs/repnotch/privacy.md) · [Security reporting](SECURITY.md) · [Support](SUPPORT.md)

## License and provenance

Repnotch is an independent derivative of GymCoach, maintained by [Moe Qadan](https://qadan.co/). The [upstream MIT license](LICENSE), [Repnotch MIT license](LICENSE-REPNOTCH), [notices](LICENSES/) and [lineage](docs/repnotch/provenance.md) are preserved.

Space Grotesk Bold is bundled under the SIL Open Font License. The 16 fallback diagrams are CC0. The [22 generated product illustrations](public/repnotch/machines/phase7/manifest.json) are separate artwork. Generic illustrations help identify the exercise category. Always choose the actual equipment for your own log. See [asset and dependency notices](docs/repnotch/licenses.md).
