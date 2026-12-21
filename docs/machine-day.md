> **Historical Phase 1 notes.** Repnotch builds on this design; current behaviour
> and setup are documented in [docs/repnotch/architecture.md](repnotch/architecture.md)
> and [docs/repnotch/self-host.md](repnotch/self-host.md). This file is preserved
> for lineage.

# Machine Day

Machine Day is a guided, decision-light iPhone-first flow inside GymCoach for
days built around gym machines and a daily walk. It stays free and
self-hostable and needs no AI provider key. Ordinary GymCoach pages (History,
Progress, Programs, Settings, and the upstream database) keep working.

## What it does

- Eight stations, in order: Leg press, Chest press, Lat pulldown, Seated row,
  Seated leg curl, Shoulder press, Biceps curl machine, Triceps extension
  machine. Each has an alternative variant (for example Cable curl and Cable
  pushdown) with its own setup cue, setup values, photo and previous results.
- Two work sets per station, aiming for 10 to 12 reps while recording the reps
  you actually did. No starting weight is ever invented: a first visit leaves
  the weight blank.
- The suggested load comes from the previous finished session on the same
  physical machine and variant. It only offers one configured step up after two
  sets at the same load with at least 12 reps and your explicit "2 or more reps
  left" confirmation on both, and the step is capped at 10 percent. With no
  configured step, only one set of history, or uncertain effort it repeats the
  previous load. The weight field stays editable, and set two never silently
  raises the load.
- Rest timer: 90 seconds from an absolute deadline, +30 seconds, Skip, and
  countdown state survives reloads and backgrounding.
- Occupied machine: choose another machine or move that station to the end of
  today's plan; deferral is not counted as completion.
- Suggested full-body days are Monday, Wednesday, Friday, with one mile every
  day. The weekly strip counts a day once even if you train twice, keeps
  partial sessions separate, and shows strength totals separate from walking.
- Daily walk can be logged manually without any Apple device. The screen
  displays pounds, inches and miles; GymCoach stores kilograms, centimeters,
  meters and seconds and converts only at the edges (1 lb = 0.45359237 kg,
  1 in = 2.54 cm, 1 mile = 1609.344 m).

## Phone data and offline behaviour

Machine Day uses account-scoped IndexedDB (`GymCoachDB`, version 2), keyed by
the signed-in user id so another account on the same device never sees or
sends your data:

- **Draft** (`machineDrafts`): the latest unfinished workout per account, with
  a revision and a short transaction lease. Two tabs cannot silently overwrite
  each other; a stale tab is told to reload the latest state.
- **Outbox** (`machineOutbox`): a finished workout, walk or setup change is
  frozen into an immutable operation keyed by account + operation UUID before
  any request is sent. Retries, reloads and reconnects reuse the same UUID and
  the same client event timestamps. The server stores a SHA-256 fingerprint:
  an identical replay returns the original session; changed content on the
  same key is refused with 409.
- **Photos** (`machinePhotos`): photos you take or choose are resized, rotated
  and re-encoded as JPEG on the device (no EXIF/location metadata survives)
  and kept in IndexedDB only. They are never uploaded to the server or
  included in telemetry or backups. Remove a photo in the machine settings to
  clear it from this device.
- The starter prototype's `machine-day:<userId>` localStorage key is validated
  and migrated into IndexedDB only after a successful write; other accounts'
  keys are never touched.

Finish/sync states are distinct on screen: queued offline, syncing, saved to
history, and action-required (with Retry save, View history and an explicit
discard). Permanent 4xx refusals are not auto-retried. A workout draft older
than a day is shown in a review panel so it can be finished with its original
timestamps or discarded, rather than being rejected or stranded.

If the site is opened over plain HTTP on a non-localhost address, browsers
withhold `crypto.randomUUID` and service workers. Machine Day explains that a
secure context (HTTPS or localhost) is required instead of falling back to weak
ids.

## Measurements and Apple Health

- Weight (lb) and waist (in) entries are validated with the same bounds as the
  rest of GymCoach and saved to the existing BodyweightEntry and
  BodyMeasurement tables. Charts are labeled and appear after a second entry.
- Apple Health import is the existing one-way, user-initiated export import
  (Health app -> profile picture -> Export All Health Data -> `export.zip` or
  `export.xml`). A web app / PWA cannot read HealthKit directly, and this
  feature does not add a native shell or background sync.
- Recorded Walking workouts with a known distance count toward the local day's
  mile goal; imported body mass appears in the weight chart and is labeled.
  Missing walking distance is shown honestly and not counted. Reimporting the
  same export skips duplicates. When an imported walk overlaps a walk you
  logged manually, the preview shows a review checkbox (on by default) to skip
  the overlapping walks before confirming. Step counts are not treated as
  workouts.

## Run locally

```bash
npm ci
npm run db:generate
npm run typecheck
npx vitest run lib/machines.test.ts lib/machines-state.test.ts lib/machines-legacy.test.ts lib/machines-sync.test.ts
```

Production-style local run against the test database (port 3031):

```bash
npm run build
DATABASE_URL='postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test' \
JWT_SECRET='e2e-test-secret-at-least-32-characters' \
LLM_PROVIDER=demo SESSION_COOKIE_SECURE='false' npx next start -p 3031
```

Then open http://localhost:3031, create an account and pick **Machine day** on
the dashboard or **Machines** in the navigation.

Focused browser checks (Chromium + WebKit, both projects scope to
`tests/e2e/machines.spec.ts`; build and migrate the test database first):

```bash
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts
```

WebKit runs every Machine Day case except the offline-navigation reload test,
which Playwright WebKit fails with an internal error on offline navigation;
WebKit still runs the no-reload offline queue/reconnect and lost-response tests,
and Chromium runs the full offline reload path.

## Self-host the fork with Docker Compose

`docker-compose.selfhost.yml` alone runs the upstream prebuilt GHCR image,
which would hide these changes. Use the local-build override
`docker-compose.machine.yml` together with it and an isolated Compose project
so existing volumes and secrets are preserved:

```bash
# In the repository checkout. Create .env once with fresh secrets; never commit it.
printf 'JWT_SECRET=%s\nPOSTGRES_PASSWORD=%s\nGYMCOACH_PORT=127.0.0.1:3000\n' \
  "$(openssl rand -base64 48)" "$(openssl rand -hex 16)" > .env

docker compose \
  -f docker-compose.selfhost.yml \
  -f docker-compose.machine.yml \
  -p gymcoach-machine \
  config --images
# Expect: postgres:16-alpine and gymcoach-machine:local (no GHCR app image).

docker compose \
  -f docker-compose.selfhost.yml \
  -f docker-compose.machine.yml \
  -p gymcoach-machine \
  up -d --build
curl -fsS http://127.0.0.1:3000/api/health
```

- `GYMCOACH_PORT=127.0.0.1:3000` keeps the app on loopback only. Do not expose
  this port to the public internet.
- The override sets `build.context: .`, `image: gymcoach-machine:local` and
  `pull_policy: never` for the `app` service, so Compose builds the Dockerfile
  from this checkout. On Apple Silicon the Node 22 Alpine stages build natively
  for arm64; Postgres 16 Alpine is multi-arch too.
- `LLM_PROVIDER=demo` (or leaving AI keys empty) is enough for Machine Day;
  the rest of the tracker works without any paid service.
- Avoid running a bare `docker compose config` on a real `.env`: it prints
  resolved secrets. Use `config --images` or `config --services` when sharing
  output.

### Private HTTPS access from an iPhone

A phone on the same Wi-Fi or a private tailnet can use the app over HTTPS
without exposing it publicly. Keep the Compose port bound to loopback and put
a private reverse proxy in front, for example:

- **Tailscale Serve** (free personal plan): `tailscale serve --bg
http://127.0.0.1:3000` gives an HTTPS URL only inside your tailnet; install
  Tailscale on the iPhone and open that URL in Safari.
- **Local reverse proxy** (Caddy, nginx or similar) with a certificate trusted
  by the iPhone (for example a private CA installed on the phone) or a
  `*.local` name resolved on your LAN: proxy `https://gym.example.internal` to
  `http://127.0.0.1:3000`.

Keep `SESSION_COOKIE_SECURE` at its default (secure cookies require HTTPS in
production). Open the HTTPS URL on the iPhone, sign in, and optionally use
Share -> Add to Home Screen. HTTPS is also what enables the service worker and
`crypto.randomUUID` needed for offline drafts and queued saves.

### Backup and restore

Machine Day stores workouts, walks, setups and measurements in the same
PostgreSQL database as the rest of GymCoach. Named volumes are
`gymcoach-machine_postgres-data` and `gymcoach-machine_uploads` for the
isolated project above (adjust the prefix if you chose another `-p` name).

```bash
# Database dump
docker compose -f docker-compose.selfhost.yml -f docker-compose.machine.yml \
  -p gymcoach-machine exec -T db pg_dump -U gymcoach gymcoach > gymcoach.sql

# Restore into a fresh database (stop the app first to avoid concurrent writes)
docker compose -f docker-compose.selfhost.yml -f docker-compose.machine.yml \
  -p gymcoach-machine stop app
cat gymcoach.sql | docker compose -f docker-compose.selfhost.yml \
  -f docker-compose.machine.yml -p gymcoach-machine exec -T db psql -U gymcoach -d gymcoach
docker compose -f docker-compose.selfhost.yml -f docker-compose.machine.yml \
  -p gymcoach-machine start app

# Uploads volume (ordinary GymCoach progress photos)
docker run --rm -v gymcoach-machine_uploads:/data -v "$PWD":/backup alpine \
  tar czf /backup/uploads.tgz -C /data .
```

Machine Day's machine photos, local drafts and unsent outbox items live only in
the phone/browser's IndexedDB and are not part of a server backup. Let queued
items finish syncing before clearing browser data or switching phones, and
re-take device photos on a new device.

## Where the code lives

- `lib/machines.ts`: pure domain (stations, validation, load suggestion, local
  week and weekly totals, conversions).
- `lib/machines-state.ts`: pure draft reducer and prefill rules.
- `lib/machines-store.ts`, `lib/machines-sync.ts`, `lib/machines-photo.ts`,
  `lib/machines-legacy.ts`: IndexedDB draft/outbox/photos, flush and retry
  policy, photo resize/rotation, and starter-key migration.
- `lib/machines-server.ts`: bounded server snapshot, account-scoped gym /
  exercise / physical-machine resolution and payload fingerprinting.
- `app/api/machines/route.ts` and `app/api/machines/setup/route.ts`:
  transactional, idempotent writes using Session, SessionExercise, Set,
  Exercise, Gym, GymEquipment and GymEquipmentExercise.
- `app/(app)/machines/page.tsx` and `tracker.tsx` plus `components/`:
  authenticated server reader, client controller and station/timer/setup/week/
  walk/trends components.
- `prisma/migrations/20261220120000_add_machine_day`: additive nullable
  columns and unique indexes for machine identity, setup fields and import
  fingerprint.
