# Rehearse a restore before you need one

**Does this file put my sets back on the right machines?** A successful upload alone
can't answer that. This drill imports an account into a fresh local copy of Repnotch,
downloads it again, and compares the two exports. Your running server can stay off.

## First run with synthetic data

Use a trusted checkout, Node 22+, Docker on Linux or macOS with a local Unix-socket
context, and Compose 2.24.4+. Run in the repository root. The drill uses the same
app and PostgreSQL images as [self-hosting](self-host.md). It needs no production
credentials. If your server already uses `repnotch:local`, use the trusted local
image you intend to test, or build on a separate Docker host to avoid retagging it.

```bash
docker pull postgres:16-alpine
docker build -t repnotch:local .
node --test scripts/repnotch-rehearse.test.mjs
node scripts/repnotch-rehearse.mjs --sample
```

The sample uses two gyms. Both have a chest press numbered 4. One stores seat 2 and
a typed load of `50.0 lb`, the other seat 3 and `35 kg`. A treadmill entry carries
the exact distance `1.00 mi`. The drill verifies the actual registration, export,
restore and re-export routes. It exits 0 only after a match and successful cleanup.

## Then test your own export

1. Finish or sync drafts on each device first. Device-only setup photos, offline
   drafts and the send queue stay on that device. Save the current **Settings →
   Export data** JSON on encrypted storage outside the checkout. Keep a second
   protected copy elsewhere. Treat exports as sensitive personal records.
2. Run the following using a copy of the file on a trusted machine. The filename
   appears in shell history, so choose a neutral name. Never upload an export,
   database, log, environment file or screenshot of private data to an issue.
3. Keep a private note of the app commit, export date, result and recovery time.
   Repeat after upgrades and before replacing a phone or migrating hosts.

```bash
node scripts/repnotch-rehearse.mjs --file "$HOME/Backups/repnotch.json"
```

The drill requires the complete **v22** export and enforces the API's 50 MiB limit
including the import envelope. The app can still import v1–v21. Keep originals
unchanged. An older backup needs its matching migration check.

| Check             | What a pass means                                                                                                                                                                     |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account isolation | A new account with a random address and password was created. Its identity was checked on both reads.                                                                                 |
| Machine history   | Sessions and sets stayed together. Exercise, gym, equipment, setup, typed values, snapshots, local dates and cardio survived. Duplicate rows still count.                             |
| Other records     | Profile, preferences, exercises, programs, goals, check-ins, bodyweight, coach records and conversations matched. Export timestamp and account identity can change.                   |
| Native data       | Device, receipt, sample and review **counts only** matched. Restored devices are revoked. Cross-account provenance may change. Verify pairing, links and real Health data separately. |

**If the drill fails**, keep the old host and all backup copies. Check disk and
memory, image versions and the sample first. A mismatch names the affected
section without showing records. A 400 indicates a refused import. Retry with
a fresh export, then reproduce on synthetic data before reporting anything.
A successful JSON drill covers one account. It cannot recover the server's
login credentials, all users, uploaded progress photos or device-only data.

## Isolation and cleanup

The runner pins the inspected local Docker socket, creates a random
`repnotch-drill-…` project, and generates one-use credentials. It uses a private
directory, an empty Compose environment file, an internal network, no published
ports, no host mounts, no named volumes, disabled container logs and a temporary
PostgreSQL data filesystem. A file travels through standard input. All API
requests stay on loopback inside the new app container. Only a fresh random
session can receive the replacement. The client refuses redirects.

On startup errors, validation failures and normal interruption, the runner tries
to remove only that project. After a forced kill or cleanup error, use the
printed directory and project name to inspect the disposable services on the
same Docker context. Verify both names before removal. For example, set
`DIR` to the printed directory and `DRILL` to the printed project name first.

```bash
(
  set -eu
  cd "${DIR:?use the printed drill directory}"
  case "${DRILL:?use the printed project name}" in repnotch-drill-*) ;; *) exit 1 ;; esac
  docker compose --env-file empty.env -p "$DRILL" -f compose.json ps -a
)
```

After confirming the names, repeat that command with `down --volumes` in place
of `ps -a`. Delete only the generated temporary directory once cleanup succeeds.
Never run a global prune or remove the live project's volumes.

## Protect the whole server separately

Start with the [loopback deployment and private HTTPS instructions](self-host.md).
Use a dedicated, private checkout and create secrets only once. Verify access on
the phone while away from home Wi-Fi. Confirm that a server restart preserves
a synthetic workout before entering personal history.

For the standard `repnotch` project, pause writes during a maintenance window.
Keep other clients offline and wait for active uploads to complete. Run the
following from the server checkout with its original Compose settings. Use a
private, encrypted home directory outside the Docker build context. It writes
a fresh directory, validates both archive listings and leaves the live volumes
in place. Run only on a host you administer.

```bash
(
  set -eu
  umask 077
  mkdir -p "$HOME/Backups"
  dest=$(mktemp -d "$HOME/Backups/repnotch.XXXXXXXX")
  printf 'Private snapshot directory %s\n' "$dest"
  repnotch_compose() {
    docker compose -p repnotch -f docker-compose.selfhost.yml -f compose.repnotch.yml "$@"
  }
  repnotch_compose exec -T db pg_dump -U gymcoach -d gymcoach -Fc > "$dest/db.dump"
  repnotch_compose exec -T db pg_restore --list < "$dest/db.dump" > /dev/null
  repnotch_compose exec -T app tar -C /app/uploads -cf - . > "$dest/uploads.tar"
  tar -tf "$dest/uploads.tar" > /dev/null
  git rev-parse HEAD > "$dest/source-commit"
  repnotch_compose images > "$dest/images"
  (cd "$dest" && shasum -a 256 db.dump uploads.tar source-commit images > SHA256SUMS)
  printf 'Archive listings checked. Keep the matching secrets separately.\n'
)
```

Store the exact `.env` and any additional proxy configuration in a separate
encrypted secret store. Copy the snapshot to protected off-host storage. The
archives may contain credentials and health information. Listing an archive and
checking its checksum only verifies part of the recovery path.

For a full rehearsal, use a **separate offline host or isolated VM** with an
empty database and uploads volume, matching trusted images and no external
integrations. Verify `shasum -a 256 -c SHA256SUMS` inside the snapshot directory.
Start only the new database, wait for readiness, and load the trusted archive with
`pg_restore --exit-on-error --single-transaction --no-owner -U gymcoach -d gymcoach`
inside that new database container. Populate its paired empty uploads volume
before starting the app. Keep that host private and use synthetic records for
repeatable checks. Verify sign-in, typed sets on both machines, uploaded photos,
readback after restart and a fresh export. Destroy the isolated copy when done.
Any replacement of live data needs a separate decision and a fresh rollback copy.
