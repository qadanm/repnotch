# Privacy

Repnotch is self-hosted and local-first: you run the server and keep the database. It has **no analytics, advertising, tracking pixels, billing, remote fonts or third-party telemetry**. The public static demo and product site load only same-origin (or inline) assets and store nothing outside your browser's normal cache; the demo resets on reload.

- **On your server (PostgreSQL):** account email, password hash, display name, settings, theme/unit/preferences, exercises, programs, workouts, sessions/sets, physical-machine setup (seat, notes, step, pins), measurements, goals, optional Apple Health preview/import summaries and optional AI/MCP data you explicitly use.
- **On your device only:** active Machine Day draft, pending outbox rows, device-local machine photos (never uploaded or backed up), service-worker caches and the PWA queue. They are scoped to the signed-in account; switching accounts hides the previous account's data. Clearing site data/uninstalling removes unsynced local work.
- **Optional network boundaries:** an AI provider only receives data if you configure a provider key; MCP is disabled until you create a token; Apple Health XML/ZIP import is a user-initiated local file picker with a dry-run preview, and imported data goes only to your own server. An experiment native iOS companion (if you choose to build/install it) reads HealthKit only after explicit permission and uploads only explicitly confirmed events to the host you pair; see `docs/repnotch/native.md`.
- **Deletion and backup:** export JSON (v20) from Settings or use `pg_dump`; imported backups replace account data transactionally. Device-local drafts/photos are not in backups. Erasing self-hosted volumes/account rows is under your control as the operator.

Full details and deletion paths: [docs/repnotch/privacy.md](docs/repnotch/privacy.md). Repnotch is a general fitness log, not a medical device, and makes no medical promises.
