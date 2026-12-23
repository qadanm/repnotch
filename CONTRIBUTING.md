# Contributing to Repnotch

Repnotch is an independent, self-hosted machine training log built on GymCoach (MIT). Contributions are welcome through GitHub issues and pull requests on `qadanm/repnotch`. Please do not open pull requests against the upstream GymCoach repository on behalf of Repnotch.

## Your first change

Try the [public sample](https://qadanm.github.io/repnotch/) and switch from a known machine to an unidentified one. The second machine must start blank. The sample resets when you reload it. To work on the rules locally, use Node 22 or newer.

```bash
npm ci
npm run db:generate
node --test repnotch/engineering/decisions.test.mjs
node --test scripts/repnotch-rehearse.test.mjs
npx vitest run lib/machines-recovery.test.ts
```

These checks need no live account, database or Docker daemon. The rehearsal tests substitute the Docker command. A real [restore exercise](docs/repnotch/own-server.md) is separate.

| If you see                                | Start with                                                      | Include in your PR                                                                 |
| ----------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| A pin suggestion from a different machine | `lib/machines-proposal.ts` and `app/(app)/machines/tracker.tsx` | Two gyms with the same alias, an unidentified machine, and a reselect after reload |
| A stuck pending save                      | `lib/machines-sync.ts` and `lib/machines-recovery.test.ts`      | Offline and reconnect steps, receipt outcome and the expected number of sessions   |
| A clipped phone control                   | `app/(app)/machines/components/` and `components/machines/`     | Synthetic before and after captures at 320 and 390 px plus one keyboard check      |
| A broken restore                          | `tests/integration/backup-route.test.ts`                        | A minimal invented backup, expected refusal and a check that prior data survived   |

Please distinguish physical devices from emulated viewports. Remove names, photos, account IDs and private hostnames from evidence. Never attach a personal backup.

## Local setup

Requires Node 22+ (CI pins Node 22) and PostgreSQL 16 for integration/browser tests. Use a **disposable** database; never point tests at a live server or personal data.

```bash
npm ci
npm run db:generate
npm run typecheck
npm run lint
npm run build
npx playwright install chromium
npm run checks:repnotch
```

`checks:repnotch` runs the version-integrity gate, shared decision/read-model Node tests, showcase build + walkthrough + axe, and the staged public site check (`build-site.mjs` + `site.mjs`; install Chromium with `npx playwright install chromium`). It needs no database.

With a disposable test database on `localhost:5434` named `gymcoach_test` (CI uses `.github/actions/start-postgres`; see `docs/repnotch/self-host.md` for a local Postgres):

```bash
export DATABASE_URL='postgresql://gymcoach_test:gymcoach_test@localhost:5434/gymcoach_test'
export JWT_SECRET='integration-secret-at-least-32-characters'
npm run db:migrate:deploy
npm run test:integration
npm run test                  # unit/component (set TMPDIR to the real macOS path if needed)
npx playwright install chromium webkit
npx playwright test --config playwright.machines.config.ts   # Chromium + WebKit
npx playwright test --config playwright.repnotch.config.ts   # Chromium + WebKit
```

Format only the files you change: `npx prettier --write -- $(git diff --name-only -- '*.ts' '*.tsx' '*.css' '*.md' '*.mjs')` (or pass explicit paths). Whole-repo `npm run format:check` still reports inherited formatting drift in untouched files; do not mass-format unrelated files in a feature PR.

## Ground rules

- Keep the product free and self-hosted; no paid service or AI key may become required, and no tracking, billing or medical claims. Optional AI/health integrations must remain opt-in.
- Preserve existing users, drafts, history and offline sync. Do not casually change IndexedDB database/schema names (`GymCoachDB`), outbox/session `importKey` prefixes (`machines:<uuid>`), cookies, service-worker cache names or backup compatibility. Additive Prisma migrations only; bump backup `VERSION` for new persistent fields and keep older imports working.
- Use the signed-in owner, `gymId` and `GymEquipment.id` for physical identity. The station, variant and number are lookup hints within a gym. Never infer equipment/setup/load from a display name, photo, body metrics or demographics; never silently raise load or start/log a session.
- Set changes go through the existing revision/lease/IndexedDB/outbox contracts. Never mutate an immutable finished-operation body or recompute its creation fingerprint after a history amendment.
- Never add shared exercise images or other assets with unclear ownership. The 16 SVGs under `public/repnotch/machines/` are original CC0 artwork; update their manifest/tests if changed. Do not reintroduce removed upstream frames.
- No secrets, `.env` files, credentials, real personal data, real photos, health exports or real device logs in commits, tests, issues or screenshots. Screenshots use synthetic accounts on a disposable database.
- Keep the standalone walkthrough (`repnotch/showcase/`) synthetic and backend-free. Regenerate it with `node repnotch/showcase/build.mjs`; generated HTML is ignored by Git.
- For UI changes, run the relevant Chromium + WebKit tests, check 320px/200% text and light/dark contrast, and update screenshots only with `repnotch/checks/capture-app.mjs` from a production build (never hand-edit production captures). The kit reference/reference screenshots are not production evidence.

## Release integrity

`package.json`, `package-lock.json` and the root lock package must carry the same `repnotch` version. When checking a release tag, run `RELEASE_TAG=vX.Y.Z-beta.N node scripts/repnotch-version-check.mjs`; CI and the release script enforce this. Do not overwrite an existing release/tag.

## License

By contributing you agree your original contributions are licensed under the MIT License (see `LICENSE-REPNOTCH`), alongside the preserved upstream GymCoach MIT notice in `LICENSE`. Third-party assets and fonts keep their own licenses in `LICENSES/` and `public/repnotch/machines/manifest.json` (CC0-1.0).
