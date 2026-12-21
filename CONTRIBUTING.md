# Contributing to Repnotch

Repnotch is an independent, self-hosted machine training log built on GymCoach
(MIT). Contributions are welcome through GitHub issues and pull requests on
`qadanm/repnotch`. Please do not open pull requests against the upstream
GymCoach repository on behalf of Repnotch.

## Local checks

Use Node 22+ and a disposable PostgreSQL database. Never point tests at a live
server or personal data.

```bash
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm test
npm run checks:repnotch
npm run build
```

With a disposable test database on `localhost:5434` named `gymcoach_test`
(the repository's `.github/actions/start-postgres` creates one in CI):

```bash
npm run db:migrate:deploy
npm run test:integration
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts
npx playwright test --config playwright.repnotch.config.ts
```

Format the files you change with `npx prettier --write <paths>`. The whole-repo
`npm run format:check` currently reports pre-existing formatting drift in
untouched inherited files; see `docs/repnotch/testing.md`.

## Ground rules

- Keep the product free and self-hosted; no paid service or AI key may become
  required, and no tracking, billing or medical claims.
- Preserve existing account, database, IndexedDB (`GymCoachDB`), cookie,
  service-worker, session `importKey` and backup identifiers unless a versioned
  migration covers them.
- Never add shared exercise images or other assets with unclear ownership.
  Update `data/exercise-media.json` for any removed asset.
- Do not commit `.env` files, credentials, real personal data, real photos or
  health exports. Tests and screenshots use synthetic data only.
- Keep the standalone walkthrough (`repnotch/showcase/`) free of backend calls
  and production profile data. Regenerate it with
  `node repnotch/showcase/build.mjs`; the generated `index.html` is ignored by
  Git.
- Add tests with behaviour changes and keep the Chromium + WebKit matrix green.

## License

By contributing you agree your original contributions are licensed under the
MIT License (see `LICENSE-REPNOTCH`), alongside the preserved upstream GymCoach
MIT notice in `LICENSE`. Third-party assets keep their own licenses in
`LICENSES/`.
