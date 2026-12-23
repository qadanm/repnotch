# Self-hosting Repnotch

Repnotch is free, self-hosted and works without any AI key or paid service.
It runs as one Next.js standalone container next to PostgreSQL 16. The
instructions below use the checked-in `docker-compose.selfhost.yml` **with**
`compose.repnotch.yml`, which builds your local source instead of pulling the
upstream GymCoach image and binds the app to loopback only.

> Compose requirement: `compose.repnotch.yml` uses `!override`, so use Docker
> Compose 2.24.4 or newer. Never expose the database port or run with real
> personal data on a public test instance.

## 1. Run with Docker Compose (recommended)

Use a fresh checkout for the first run. Create the ignored `.env` file only
once and keep an encrypted copy outside the checkout. Existing installations
need their original database password and signing key.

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
cd repnotch
```

Why `LLM_PROVIDER=demo` in the example? It gives the optional Coach/Chat
screens canned offline answers on a no-key install. Omit it (or set
`LLM_PROVIDER=anthropic` / `openrouter` / `openai-compatible` and the matching
key/base URL) only if you want to send data to an AI provider. The training log
itself never needs an AI key.

Check the app and health endpoint:

```bash
curl -fsS http://127.0.0.1:3000/api/health   # {"status":"ok"}
```

Open `http://127.0.0.1:3000`, create an account, and use **Start workout** on
Today. No body metrics, photo or gym membership is required. **More** holds
every inherited feature plus **Training preferences** (lifting weekdays, walk
goal, lb/kg display, starting order, preferred variants/machines) and
**Syncing/recovery** lives in the compact status bar on Today/Train.

To inspect the merged images without a daemon:

```bash
POSTGRES_PASSWORD=x JWT_SECRET=0123456789abcdef0123456789abcdef01234567 \
docker compose -p repnotchqa -f docker-compose.selfhost.yml \
  -f compose.repnotch.yml config --images
# repnotch:local
# postgres:16-alpine
```

The override sets `ports: !override` to `127.0.0.1:${GYMCOACH_PORT:-3000}:3000`
so the app is not reachable from the LAN by default. The `db` service has no
published port; it is only on the Compose network.

### Private HTTPS for an iPhone

A phone needs HTTPS for installable PWA/service-worker offline use and reliable
cookies. Keep the app on loopback and put a private TLS tunnel in front of it;
do not port-forward it to the public internet.

- **Tailscale Serve** (private tailnet-only HTTPS):
  `tailscale serve --bg http://127.0.0.1:3000` then open the printed
  `https://<machine>.<tailnet>.ts.net` URL on the phone. Keep
  `SESSION_COOKIE_SECURE` unset (default secure cookie) and
  `TRUSTED_PROXY_HOPS=1` if your proxy adds one hop.
- Or a local reverse proxy (Caddy/nginx) with a private CA, trusting the CA on
  the phone.
- `SESSION_COOKIE_SECURE=false` is only for plain-HTTP localhost development;
  never use it for a LAN or public deployment.

Manual iPhone check script (physical device not available in the build
environment; these steps are untested on hardware):

1. Open the HTTPS URL in Safari, sign in, open `/machines`.
2. Share → Add to Home Screen, launch from the icon, log a set, rotate to
   landscape and back.
3. With the app already open, enable Airplane Mode, log a set and finish a
   partial workout; the loaded local shell shows queued status. A cold reload
   while offline must show only the generic “You’re offline” shell (no cached
   private history) and preserve the draft/outbox for the same verified account.
   Disable Airplane Mode, reopen `/`, and confirm it syncs once to History.
4. Settings → Accessibility → Larger Text (and 200% zoom): confirm no
   horizontal scrolling, controls stay reachable and the Log set button is
   visible above the keyboard.
5. In machine photo setup, confirm camera capture and the file picker fallback
   both work; photos must not appear in the server backup.
6. Run VoiceOver over Today, a Station and the rest timer; check labels, focus
   order, live readiness announcement and the Exit link.
7. On a disposable account, open More → Settings → import source → Apple Health.
   Preview a synthetic file first. Check the overlap choice and cancel once.
   See section 6 before choosing any personal file.

## 2. Local development

Requires Node 22 (CI's pinned runtime; newer Node also works) and PostgreSQL 16
on `localhost:5434` (or any `DATABASE_URL` you own).

```bash
npm ci
npm run db:generate
# Create/migrate a disposable local database and set:
export DATABASE_URL='postgresql://repnotch:repnotch@localhost:5432/repnotch'
export JWT_SECRET="$(openssl rand -hex 32)"
npm run db:migrate:deploy
npm run dev            # http://localhost:3030
```

Useful checks:

```bash
npm run typecheck
npm run lint
TMPDIR=/private/var/folders/... npm test    # unit/component tests (Vitest)
npm run test:integration                     # needs disposable test DB on :5434
npm run build
npm run checks:repnotch                      # decisions, showcase, walkthrough, axe
npx playwright test --config playwright.machines.config.ts
npx playwright test --config playwright.repnotch.config.ts
```

See [testing.md](testing.md) for exact tested commands, counts and environment
notes.

## 3. Data locations

| Data                                                                                              | Where it lives                                                                                      |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Accounts, exercises, workouts, history, machine setups, measurements, goals, Apple Health imports | PostgreSQL volume `postgres-data` (Compose project prefix, e.g. `repnotch_postgres-data`)           |
| Optional gym-equipment uploaded images (Settings/MCP)                                             | Container `/app/uploads` → volume `uploads` (shared with DB-backed metadata)                        |
| Machine Day draft, outbox (pending sync), device-local machine photos                             | Browser IndexedDB database `GymCoachDB` on that phone; **not** on the server and **not** in backups |
| PWA/offline caches                                                                                | Browser CacheStorage on that phone                                                                  |
| `.env` secrets                                                                                    | Your ignored local `.env` (keep with backups; never commit)                                         |

The internal PostgreSQL user/database name `gymcoach` and the Compose variable
`GYMCOACH_PORT` were kept from the inherited self-host file for compatibility;
they are not visible in the UI.

## 4. Backup and restore

Use **Settings → Export data** to download your account as JSON. Import
replaces that account’s server records in a transaction. **Rehearse the
restore first** using the [disposable local drill](own-server.md).

**Backup v22** carries gym-scoped machine references, aliases, archive dates,
exact typed loads, calendar metadata, optional cardio activity and typed
distance, plan and display preferences, and portable native Health provenance.
Versions **1–21** remain importable with defaults. Versions **23 and later**
are refused before replacement. In v22, unresolved set exercises or equipment
links to the wrong gym also stop the import. Unidentified machines and
historical snapshots without a current equipment link remain supported.

The export excludes bearer tokens, token hashes, pairing secrets, auth cookies,
Watch leases, device-local drafts, queued writes and device-only machine photos.
Sync before export. After restore, devices are revoked and require fresh
pairing. Cross-account receipts may need review. A new owner generation blocks
old offline writes. See [privacy.md](privacy.md) and [architecture.md](architecture.md).

**For server recovery**, preserve PostgreSQL, uploaded photos and the original
server secrets together. The [snapshot and recovery instructions](own-server.md#protect-the-whole-server-separately)
keep private files outside your checkout and separate the restore target from
the live database. Never copy a running PostgreSQL data directory directly.

## 5. Upgrade and rollback

**Upgrade:**

1. Take a backup (in-app export and/or `pg_dump`).
2. `git fetch` and check out the desired reviewed commit/tag.
3. `docker compose -f docker-compose.selfhost.yml -f compose.repnotch.yml -p repnotch up -d --build`.
4. The image entrypoint runs `prisma migrate deploy` before starting the app.
   Phase 5 adds two additive migrations: `20261222120000_phase5_identity_integrity`
   (nullable identity/calendar/typed-load/provenance columns plus mirror fence
   columns) and `20261222130000_phase5_watch_mirror_fence` (defaulted
   `User.watchMirrorGeneration` and `NativeWatchMirror.ownerGeneration`). Existing
   rows are untouched. A restore increments `User.ownerGeneration`; clients
   carrying older v2 generation payloads receive 409 and must review/refresh.
   Legacy v1 lift/setup queued ops on multi-gym or restored accounts also return
   409 for recovery instead of guessing a gym; exact already-committed receipts
   still replay.
5. Verify `/api/health`, sign in, open `/machines`, confirm History and
   Settings load, and check that any pending offline items on a device sync.

**Rollback:**

- Application rollback: check out the previous reviewed tag/commit and run
  `up -d --build` again. The schema change is additive, so older application
  code can read the previous columns; keep the new columns in place.
- If you must restore data, restore the pre-upgrade SQL dump into a fresh
  database/project, verify it, and only then switch the app to it. Never run
  `prisma migrate reset` against real data.
- Device-local IndexedDB data is versioned separately. Repnotch did not rename
  the database or bump the Dexie schema in Phase 5; drafts/outbox v2 records are
  additive over the existing Dexie schema 2, and v1 drafts/outbox remain
  readable. On rollback to a Phase 4 build, v2 gym/equipment fields are ignored
  by older readers as far as the schema allows, but finish/sync pending work on
  the Phase 5 build first to avoid legacy v1 ambiguity; keep SQL columns in
  place because they are additive. Clearing site data is irreversible for
  unsynced items.

**Changing hostname/origin:** IndexedDB and service-worker caches are scoped to
the origin. Before moving from `http://host-a:3000` to `https://host-b`, open
`/machines` on the old origin, reconnect to sync every queued item, and save
any machine photos you need outside the app (photos are only visible in the
browser; there is no bulk photo export). On the new origin sign in, finish or
recreate remaining drafts, and re-add photos. The server history, setups and
measurements move normally with the database/backup.

## 6. Apple Health import

On the phone, open **More → Settings**. On desktop, go to **Settings**.
In the import card, change **Source** to **Apple Health**. No daily walking
goal, native companion or Watch is required.

Use a private server you trust. On iPhone the Health app offers **Export All
Health Data** under your profile picture. Save the file privately. The browser
reads `export.zip` or `export.xml` locally, then sends workout and body-mass
summaries to your server for preview as soon as you choose the file. Cancelling
stops the import. It cannot undo transmission of those summaries.

- Check the preview counts and body-mass switch before confirming. Body mass
  is initially selected if the file has importable entries.
- If a walking workout overlaps an existing walk, **Keep existing and skip
  those overlapping walks** starts checked. Clear it only if the entries
  really are separate. Exact duplicates are still skipped.
- Walking workouts without a distance contribute no mileage. Review History
  after confirming. File import does not enable background sync.

## 7. Media removal and service-worker upgrade

Earlier GymCoach builds shipped shared exercise frames under
`/exercise-media/free-exercise-db`. Repnotch ships none; the exercise viewer
shows original setup notes and a neutral equipment glyph. On first load after
upgrading, the app purges any old `exercise-media` CacheStorage cache and its
Workbox expiration rows, without clearing drafts, outbox items or photos.
Requests to old `/exercise-media/...` URLs return 404. To block such frames at
your proxy too, return 404 for `/exercise-media/*`; make sure you do not cache
the app's `/machines` HTML or API responses in a shared CDN.

## 8. Optional services

- **AI (optional):** set `LLM_PROVIDER` plus the provider key/base URL/model in
  `.env` if you want a real coach; otherwise leave it on `demo`/unset. No key is
  required for lifting, walking, history, progress, imports or MCP-free use.
  The AI receives the context the upstream coach feature sends to that
  provider; see [privacy.md](privacy.md).
- **MCP (optional):** connect from Settings; tokens are scoped and revocable.
  Inherited route names are unchanged.
- **Outbound requests:** none for analytics/fonts/ads; only your configured AI
  provider, or a Wikimedia Commons link you click.

## 9. Accessibility and device limitations

- UI tokens and accessibility checks are described in
  [accessibility.md](accessibility.md).
- Tested with Playwright Chromium and WebKit (desktop WebKit emulation, not
  iOS Safari on hardware) at phone/tablet widths and 200% text; see
  [testing.md](testing.md).
- Not verified on a physical iPhone, with VoiceOver/TalkBack hardware, or with
  the Apple Health app export on hardware. Follow the manual script above.
- Phase 2's local arm64 Colima Docker build/run, restart persistence and
  isolated `pg_dump` restore remain historical evidence. For the Phase 3 tree,
  the GitHub Actions linux/amd64 Docker smoke job builds the production image
  from the reviewed commit and probes it. A fresh local arm64 rebuild was
  blocked by low free disk inside the Docker VM and is not claimed; exact
  commands and limits are recorded in [testing.md](testing.md).

## 9b. Phase 5 offline, privacy and restore policy

- **No private HTML cache:** the Phase 5 service worker never caches authenticated
  pages, RSC/JSON, photos, backups, pairing or `/api/*`. It precaches public
  build assets and `/offline.html`; runtime caching is limited to public static
  assets. A cold offline navigation returns the generic public shell with no
  private identity, body or history. Work already open in a verified tab keeps
  its IndexedDB draft/outbox and can finish offline; offline finish stays on the
  loaded queued shell.
- **Logout/account switch:** logout purges per-user caches, broadcasts the
  account change across tabs, wipes private DOM synchronously to the generic
  shell, and sets a non-secret `repnotch-logout-pending=1` cookie before the
  logout request. Offline, the marker remains; the next online request is
  treated as signed out, redirected to `/login` and both cookies are cleared.
  Successful login/registration replaces the session and clears the marker in
  the same response. Do not put a shared CDN in front of authenticated pages
  or APIs.
- **Backup/restore:** use current v22 exports. Same-binding restore relinks native
  provenance and revokes devices; cross-binding restore downgrades imported
  receipts to review and marks imported provenance. Restore preserves/increases
  the Watch generation high-water and increments owner generation. Test a
  restore into a **separate isolated project/account** before touching real
  data; never restore into a live personal account without an owner backup and
  explicit confirmation.
- **Private HTTPS unchanged:** keep the app on loopback/LAN or an existing
  private VPN/overlay; no public port-forwarding, `-k`, ATS bypass or insecure
  HTTP for remote Health/auth. Verify the current iOS Safari Add-to-Home-Screen
  steps from Apple support on the physical device.

## 10. Phase 4 field deployment, backup and restore verification

The Phase 4 web build was verified locally with the same self-host files a user runs. Colima profile `wh-verify` (existing profile) was resized from 15 GiB to 40 GiB because a fresh production image build needed more VM disk; 2 CPU / 4 GiB RAM remained.

Commands used (temporary secret env file kept out of git and deleted afterwards; values generated with `openssl rand`):

```bash
# Field project on 127.0.0.1:3041, built from the local Phase 4 source
docker compose --env-file <temp-field.env> -p repnotch-p4-field \
  -f docker-compose.selfhost.yml -f compose.repnotch.yml up --build -d

# Isolated restore project on 127.0.0.1:3042 (same image)
docker compose --env-file <temp-restore.env> -p repnotch-p4-restore \
  -f docker-compose.selfhost.yml -f compose.repnotch.yml up -d --no-build
```

Observed results:

- Health probe `GET /api/health` returned `200 {"status":"ok"}` on both ports; app published on loopback only; Postgres healthy.
- Synthetic field account (created through `/signup`) configured via the real preferences API: Tue/Thu training days, KG display, 2-mile walk goal (3218.688 m), alternative leg press with machine label `2`, chest-press first. Started a workout (chest press first in the configured order), logged a synthetic set **40 entered in the kg display**, 10 reps, effort at least two reps left, and logged a manual 1-mile / 20-minute walk from Today. The UI's kg → lb display conversion rounds the entry to 88.18 lb and the server stores canonical **39.9978 kg**, reps 10, RIR 2. `Export` produced backup **version 20** containing 2 sessions (1 lift, 1 Walking) with the exported set weight 39.9978, reps 10, RIR 2; walk duration 1200 s, distance 1609.344 m; preferences preserved (training days [2,4], unit KG, walk goal 3218.688 m, preferred variant/machine, station order).
- Backup v20 imported into a **separate isolated restore project/account** returned `200 {"ok":true}`. Re-export summary matched the source exactly for version, session/walk/lift counts, exported lift weight/reps/RIR, walk duration/distance and all preferences.
- A legacy **v19** backup without `machinePreferences` restored both sessions/walk and filled default preferences (Mon/Wed/Fri, LB, no preferred variants) rather than failing. A **v21** backup was refused `400` before any replacement.
- `docker compose restart` on the field project: `psql` counts were **4 sessions / 2 machine preferences / 0 native samples** before and after restart; health returned 200.
- Cleanup: both isolated projects were removed with `docker compose down -v` (containers, networks and volumes deleted); no containers or volumes remained in the profile; Colima `wh-verify` was stopped. Temporary env files (`repnotch-p4-field.env`, `repnotch-p4-restore.env`), the synthetic backup JSON and capture logs live under the approved temp directory and are deleted at final cleanup.
- The local image was built on arm64; CI's **Docker smoke test (production image)** builds and probes the same Dockerfile on GitHub Actions `linux/amd64` for the merged commit. The earlier Phase 3 note about local rebuild disk limits is historical; Phase 4 resized the Colima VM and completed the local build.

Manual field checklist for private HTTPS on a physical iPhone (Caddy/Tailscale + TLS, Safari install, VoiceOver, camera permission, Health export) remains in sections 6–9 above; it still requires the human's own device and data and is not marked complete.
