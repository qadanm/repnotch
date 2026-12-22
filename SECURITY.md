# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private vulnerability reporting ("Report a vulnerability" in the Security tab of `qadanm/repnotch`) and include the affected commit/version, reproduction steps and impact. Never include real credentials, tokens, health data, Apple Health exports or personal records in a report.

## Operator responsibilities

Repnotch is self-hosted software; whoever runs an instance is responsible for its security.

- Set a strong, unique `JWT_SECRET` (at least 32 characters) and a strong PostgreSQL password in an ignored `.env` file. Never commit `.env`.
- Keep the app on loopback and put private HTTPS in front for phone/LAN use; do not publish PostgreSQL or the app directly to the public internet. `compose.repnotch.yml` binds the published port to `127.0.0.1` by default.
- Set `SESSION_COOKIE_SECURE=false` only for plain-HTTP localhost development; production requires HTTPS.
- Optional AI provider keys (`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`, `OPENAI_COMPATIBLE_API_KEY`) receive the training context sent to that provider; keep them secret and use HTTPS for any remote compatible endpoint. No AI key is required for the training log.
- Review MCP tokens in Settings and revoke unused ones. MCP is disabled until a token exists.
- If the optional native companion is built and paired, treat its host URL as security-sensitive: pairing is only over verified HTTPS (loopback allowed for simulator development), challenges/tokens are stored hashed, tokens are scoped to `health:import` + receipt read and can be revoked. Never log challenge or bearer values. The experimental native source is not a signed or audited binary.
- Keep dependencies updated (`npm audit`) and back up server data before upgrades (see `docs/repnotch/self-host.md`). Review new advisories rather than suppressing them silently.

## Data and media boundaries

- Device-local machine photos, drafts and pending outbox rows live only in the browser's IndexedDB on that device; photos are never uploaded or included in JSON backups.
- API routes rely on the session cookie for authorization; the `x-account` header is only a stale-tab guard and must match the session. Ownership checks are enforced inside transactions for sessions, sets, backup, preferences, progress and receipts.
- `PATCH /api/sets/[id]` expects the session cookie; finished sessions require `amend: true`; Phase 3's optional `expected` token returns 409 on a stale concurrent edit.
- Shared upstream exercise frames with unresolved ownership are not distributed; requests to old `/exercise-media/...` paths return 404 and old caches are purged on load.
- The public standalone walkthrough on GitHub Pages has no backend, no credentials and no persistent profile. The product site loads no remote fonts, analytics or third-party scripts.
