# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Use GitHub's private
vulnerability reporting ("Report a vulnerability" in the Security tab of
`qadanm/repnotch`) and include the affected commit, reproduction steps and
impact. Do not include real credentials, personal data or health exports in a
report.

## Operator responsibilities

Repnotch is self-hosted software; whoever runs an instance is responsible for
its security.

- Set a strong, unique `JWT_SECRET` (at least 32 characters) and a strong
  PostgreSQL password in an ignored `.env` file. Never commit `.env`.
- Keep the app on loopback and put private HTTPS in front for phones/LAN use;
  do not publish PostgreSQL or the app directly to the public internet.
- Set `SESSION_COOKIE_SECURE=false` only for plain-HTTP localhost development.
- Optional AI provider keys (`ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`,
  `OPENAI_COMPATIBLE_API_KEY`) receive the training context sent to that
  provider; keep them secret and use HTTPS for any remote compatible endpoint.
  No AI key is required for the training log.
- Review MCP tokens in Settings and revoke unused ones. MCP is disabled until a
  token exists.
- Keep dependencies updated (`npm audit`) and back up server data before
  upgrades (see `docs/repnotch/self-host.md`).

## Data and media boundaries

- Device-local machine photos, drafts and pending outbox rows live only in the
  browser's IndexedDB on that device; photos are never uploaded.
- Shared upstream exercise frames with unresolved ownership are not
  distributed; requests to old `/exercise-media/...` paths return 404 and old
  caches are purged on load.
- The public standalone walkthrough on GitHub Pages has no backend, no
  credentials and no persistent profile.
