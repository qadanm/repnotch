# Provenance and attribution

Repnotch is an independent, self-hosted machine training log built on the
open-source [GymCoach](https://github.com/gymcoach-app/gymcoach) project. It has
no official affiliation with, endorsement from, or sponsorship by the upstream
project. Repnotch is not a fork of the upstream repository on GitHub; the
development fork `qadanm/gymcoach` and its history were kept intact.

## Base and lineage

| Step                            | Reference                                                          | Notes                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upstream reference snapshot     | `gymcoach-app/gymcoach` `b88d46055df16e87cc40b94d2726ea4db47ef59c` | Used for the generated inventory snapshot in the product kit; not the Repnotch starting point.                                                                                                                                                                                         |
| Phase 1 starter import          | `00bbd6a` (on `feature/machine-day`)                               | Starter Machine Day prototype and tests from the Phase 1 handoff.                                                                                                                                                                                                                      |
| Phase 1 completion (final base) | `b34eb4f0330c4604c0e737ada590316cd77f7a6f`                         | Complete Machine Day feature: additive Prisma migration, server APIs, IndexedDB draft/outbox/photos, tracker, weekly progress, measurements, Apple Health overlap review, docs. Draft PR: https://github.com/qadanm/gymcoach/pull/1 (kept open and draft; never merged into upstream). |
| Repnotch kit import             | `8ce376a`                                                          | Brand assets, shared decision rules, isolated walkthrough, checks and delivery files from the Repnotch Phase 2 kit.                                                                                                                                                                    |
| Repnotch shell and UX           | `06bb7eb`                                                          | Repnotch design tokens, bundled font, header/nav, Today, Station selector UI, shared `nextPin` integration, walk date, weekly loads.                                                                                                                                                   |
| Media removal and identity copy | `28a5646`                                                          | Removed unresolved upstream exercise frames and vendoring script; neutral viewer; PWA cache purge; v19 backup fields and strict machine-key identity in the following commit.                                                                                                          |
| Repnotch completion             | `2db3c28`                                                          | Pin-aware entry refresh, backup v19 machine fields, browser/integration tests, etc. Later documentation/CI/release commits are listed by `git log` in the published repository.                                                                                                        |

The full development branch (`phase2/repnotch-b34eb4f03`, with rollback ref
`backup/pre-repnotch-b34eb4f03`) contains complete upstream and Phase 1 Git
ancestry. Its working tree also contained the disputed historical exercise
frames in Git objects before removal from the current tree.

## Clean public export (why history is not transferred)

Public repository: https://github.com/qadanm/repnotch (created after provenance, privacy and release gates passed). The distinct fork https://github.com/qadanm/gymcoach and its PR #1 remain open and unchanged.

The upstream snapshot vendored 164 image frames from `free-exercise-db` under
`public/exercise-media/free-exercise-db`. The bundled README claims public
domain (Unlicense), but the source project distinguishes the exercise dataset
from images whose ownership is unresolved
(https://github.com/yuhonas/free-exercise-db/issues/13). The Repnotch rights
gate is to block those frames from releases, screenshots, demos and runtime
downloads.

Removing files from a tree does not remove blobs from reachable Git history
(the frames were introduced in upstream commit `5e96fd3`). Rewriting the fork
was forbidden and would silently discard attribution. Therefore:

- `qadanm/gymcoach` and all development refs stay intact with full history.
- `qadanm/repnotch` is a **clean source export** of the reviewed Repnotch tree
  in a fresh Git repository (new root commit; no disputed historical blobs).
  This is a tradeoff: upstream/Phase 1 commit ancestry is **not** an ancestor
  of the public repository.
- Provenance is recorded instead in this table, the preserved upstream MIT
  notice (`LICENSE`, `LICENSES/GymCoach-LICENSE.txt`), the Repnotch MIT notice
  (`LICENSE-REPNOTCH`), the removal manifest (`data/exercise-media.json`,
  with per-file SHA-256 digests of the removed frames and their source paths)
  and the upstream links below.

Public export mapping (tree-to-tree, not commit ancestry):

| Public export state      | Source tree                                       | Included / excluded                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------------ | ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Initial public commit(s) | Tip of `phase2/repnotch-b34eb4f03` at export time | Included: Repnotch application source, tests, migration, docs, brand kit, walkthrough source/build script, removal manifest, licenses, SBOM/notices. Excluded: `.git` history, `.env*` values, private progress notes, handoff/kit ZIPs, screenshots and promo videos of the old GymCoach identity, `public/exercise-media` frames, upstream maintainer automation/evals and internal loop policy (`automation/`, `evals/`, `docs/loops/`, `.claude/`, `CLAUDE.md`, `.coderabbit.yaml`), old changelog fragments, investigation logs and test artifacts. |
| Any later public commit  | Same repository `main`                            | Normal reviewed changes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

## Inherited features and new work

| Area                                                                                                                                                                                                                                                                                                                                                                 | Origin                                                    | Notes                                                                                     |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Accounts/auth, programs, sessions, history, progress, coach/chat, exercise catalog, settings, imports, MCP, optional AI, self-host Docker/Compose                                                                                                                                                                                                                    | GymCoach contributors (MIT)                               | Preserved and regression-tested.                                                          |
| Phase 1 Machine Day: schema fields, APIs, IndexedDB draft/outbox/photos, 8 stations × 2 sets, walk logging, measurements, Apple Health overlap review                                                                                                                                                                                                                | Phase 1 work (MIT, in `qadanm/gymcoach` PR #1)            | Preserved and extended; original migration `20261220120000_add_machine_day` kept.         |
| Repnotch brand system, bundled Space Grotesk Bold, app shell, Today screen, circuit header, retuned palette/typography, Station selector UI, rest readiness, Do later/Undo, walk event date, weekly machine loads table, pin-aware entry refresh, neutral exercise viewer, PWA cache purge, backup v19 machine fields, clean export tooling, tests and documentation | Repnotch contributions (MIT, `LICENSE-REPNOTCH`)          | New in Phase 2.                                                                           |
| Shared decision rules (`lib/machines-decisions.mjs`) and parity fixtures                                                                                                                                                                                                                                                                                             | Supplied product kit (`engineering/decisions.mjs`, tests) | Moved to the common module and wired into the production adapter and walkthrough builder. |

## Third-party assets and licenses

| Asset                                                                             | Owner / source                                                       | License / status                                                                                                                                                                       | Location                                                        |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| GymCoach code and documentation                                                   | GymCoach contributors                                                | MIT — `LICENSE`, `LICENSES/GymCoach-LICENSE.txt`                                                                                                                                       | inherited                                                       |
| Repnotch original code, docs, brand mark "R" and wordmark                         | Repnotch contributors                                                | MIT — `LICENSE-REPNOTCH`                                                                                                                                                               | repository                                                      |
| Space Grotesk Bold font                                                           | The Space Grotesk Project Authors (Florian Karsten)                  | SIL Open Font License 1.1 — `app/fonts/OFL.txt`, `LICENSES/SpaceGrotesk-OFL.txt`, also embedded in walkthrough HTML                                                                    | `app/fonts/SpaceGrotesk-Bold.ttf`, `repnotch/brand/`, `public/` |
| Repnotch brand assets (SVG marks, launcher icons, social covers, identity sheets) | Supplied with the Repnotch Phase 2 kit (original to the kit)         | Distributed with the project under the Repnotch MIT notice; font notice retained                                                                                                       | `repnotch/brand/`, `public/brand/`, `public/icons/`             |
| Selector editorial illustration (`selector.png` / `selector.jpg`)                 | Generated editorial artwork supplied with the Repnotch kit           | Not a photo of a real gym or person; no endorsement implied; no third-party stock license recorded by the kit                                                                          | `repnotch/brand/selector.png`, `public/brand/selector.jpg`      |
| `free-exercise-db` image frames (164 JPEGs) and vendoring script                  | Originally vendored from https://github.com/yuhonas/free-exercise-db | **Unresolved ownership** (dataset is Unlicense; images disputed — issue #13). Removed from the distribution; digests in `data/exercise-media.json`. Not included in the public export. | removed                                                         |
| npm dependencies                                                                  | respective package authors                                           | See `LICENSES/Third-Party-Notices.txt`, `LICENSES/Repnotch-SBOM.cdx.json`, `docs/repnotch/licenses.md`                                                                                 | `package-lock.json`, production `node_modules`                  |
| PostgreSQL container image                                                        | PostgreSQL project                                                   | PostgreSQL License                                                                                                                                                                     | `docker-compose.selfhost.yml`                                   |

The Repnotch name is a creative product name and has not received formal
trademark clearance. No upstream badges, sponsor links, donation links or
endorsements are copied into the Repnotch identity.

## Product-kit inputs

The Phase 2 kit supplied the Repnotch visual system, standalone walkthrough,
checks (inventory/walkthrough/a11y/artwork), shared decision rules and delivery
templates. They were integrated additively into this repository; the private
kit folder and its ZIP are not committed.

## References

- https://github.com/gymcoach-app/gymcoach
- https://github.com/gymcoach-app/gymcoach/blob/b88d46055df16e87cc40b94d2726ea4db47ef59c/LICENSE
- https://github.com/qadanm/gymcoach/pull/1
- https://github.com/yuhonas/free-exercise-db
- https://github.com/yuhonas/free-exercise-db/issues/13
- https://opensource.org/license/mit
- https://github.com/floriankarsten/space-grotesk

## Phase 3 provenance and assets

- **Base for Phase 3:** public `qadanm/repnotch` main `496e6fc8768432842ce68af7433db115aa33327d` (release `v0.1.0-beta.2`), worked on topic branch `phase3/gym-floor` in the existing independent repository. History was not rewritten; the beta.2 tag/release was left untouched and a new prerelease is cut separately. `qadanm/gymcoach` and PR #1 were not modified.
- **Phase 3 original assets:** 16 generic equipment SVG diagrams under `public/repnotch/machines/` are original geometric artwork from the Phase 3 kit, dedicated to the public domain under CC0-1.0 (manifest fields: station, variant, label, file, scope, source, license). They depict no manufacturer model, motion, dimensions or settings.
- **Editorial landing image:** `repnotch/site/assets/brand/gym-editorial.jpg` is a compressed derivative (1200×675 JPEG, quality 80) of the kit's generated synthetic editorial scene; it is not a real gym photograph or endorsement.
- **Product site:** `repnotch/site/about/index.html` is adapted from the supplied Phase 3 `website/index.html` with the existing Repnotch logo/wordmark, bundled Space Grotesk Bold (SIL OFL 1.1) and exact Phase 3 production screenshots. The existing demo root URL is preserved; `/about/` is added beside it.
- **Production screenshots:** all PNGs under `docs/repnotch/screenshots/` were recaptured from the signed-in Phase 3 production build with `capture-app.mjs` on a disposable database and synthetic accounts. The supplied `audit/screenshots/` Phase 2 evidence and kit reference HTML are not used as production screenshots or production runtime.
- **Removed upstream frames:** the 164 `free-exercise-db` frames remain blocked; `public/exercise-media/` is absent and `data/exercise-media.json` retains the removal manifest and SHA-256 digests. No Phase 3 asset reintroduces them.

## Phase 3 public review

- Topic branch `phase3/gym-floor` was pushed to `https://github.com/qadanm/repnotch` and reviewed as PR #1 against `main` (`496e6fc` base), then merged normally (no force push, no history rewrite). The beta.2 tag/release stayed untouched.
- Release `v0.2.0-beta.1` is cut from the merged main commit with package/lock version `0.2.0-beta.1`, static landing at `/about/`, preserved demo root at `/`, and release assets staged by `scripts/repnotch-release.sh` (walkthrough ZIP, product-site ZIP, experimental native source ZIP, notices, SBOM, licenses, OFL, SHA256SUMS).

## Phase 4 provenance and assets

- **Base:** public `qadanm/repnotch` `main` `d0219ad19f335d6667864379129fd3687217fbfe` (`v0.2.0-beta.1`), branch `feature/repnotch-phase4-field-ready` in an isolated worktree. Prior release tag `v0.2.0-beta.1` and older `v0.1.0-beta.2` remain untouched; upstream fork was not modified.
- **Kit:** `/Users/muhammedqadan/Downloads/Repnotch-Phase-4.zip` extracted outside git; `SHA256SUMS` verified before use. Author guidance/patch/contracts were used selectively: the small `01-web-correctness.patch` applied cleanly and its intent plus docs 01–07 and executable contracts were ported into production code/tests. Private kit/audit material is not committed; only relevant original brand assets already present from earlier phases or authored screenshots/video are published.
- **Original and supplied assets:** Repnotch wordmark/logo, paper/ink/vermilion tokens, Space Grotesk Bold (OFL 1.1), editorial synthetic gym image and 16 original CC0 equipment diagrams remain the Phase 3 assets with their existing provenance. No new third-party images, fonts, music or stock footage were added in Phase 4. The static demo reuses only embedded local logos, font, tokens and original diagrams.
- **Demo and landing:** `repnotch/showcase/template.html` + `build.mjs` were rewritten for Phase 4 parity around the existing pure `lib/machines-decisions.mjs`; `repnotch/site/about/index.html` was rewritten from the Phase 3 landing into the Phase 4 product page, keeping the same identity, bundled font, editorial image and real production screenshots. The root Pages demo URL and `/about/` path are unchanged.
- **Screenshots:** 30 production web PNGs were captured from web commit `efcf77f18df2c163528f640019ac654b8fae4c23` on 22 Dec 2026 via `repnotch/checks/capture-app.mjs` against a disposable PostgreSQL database and synthetic accounts; the native iOS connected screenshot was captured with `xcrun simctl io` from the iOS Simulator using a synthetic account and DEBUG pairing hook. No real person, account, gym, health record or personal data is present. `docs/repnotch/screenshots/manifest.json` recorded hashes/dates/state for that set (preserved as `manifest-phase4.json` after Phase 5 recapture); 12 Phase 4 site copies came from the same set.
- **Video:** `repnotch/media/repnotch-phase4-walkthrough.mp4` (44.60s, 390×844, 25fps H.264 yuv420p, 669,610 bytes, SHA-256 `aafdad49…`) and captions `.srt` were recorded from the real production build (`efcf77f1`) in Playwright Chromium with a synthetic account, then title/end cards were composed locally with ImageMagick + ffmpeg. Raw VP8 and source frames remain local temp, not published; no Watch/native hardware footage is simulated and no fake timer jumps appear.
- **New code:** Phase 4 server/web/Swift code is original work in this repository plus the ported pure contracts (`projectDay`, `mayCreateNewDraft`, `walkTotals`, watch mirror contract) adapted to the repository's module layout. Upstream GymCoach code remains under its MIT license with notices retained.
- **Released version:** `v0.3.0-beta.1` remains a prerelease because physical/field validation is unavailable; native/Watch source is packaged as clearly labelled experimental source.

## Phase 5 provenance and assets

- **Base:** public `qadanm/repnotch` `main` `3eff5ea76193dda6c303a62dba7c0ea3721dc35c` (`v0.3.0-beta.1`), branch `phase5/field-ready` in worktree `/Users/muhammedqadan/Documents/GymCoach-Work/repnotch-phase5`. Existing tags `v0.1.0-beta.2`, `v0.2.0-beta.1`, `v0.3.0-beta.1` were left untouched; upstream fork and prior clean worktrees were not modified.
- **Kit:** `/Users/muhammedqadan/Downloads/Repnotch-Phase-5` was kept outside git; its `SHA256SUMS` were verified and its specifications/contracts/patch guided the implementation. No private kit, audit, personal deployment data, credential or field log is included in the repository or release assets.
- **Code:** Phase 5 server/web/Swift changes are original work in this repository with the existing MIT upstream GymCoach attribution and notices retained. No new third-party dependencies were added; package/lock version is `0.4.0-beta.1`. The additive Prisma migrations (`20261222120000_phase5_identity_integrity`, `20261222130000_phase5_watch_mirror_fence`) contain no copied third-party data.
- **Assets:** the Repnotch wordmark/logo, paper/ink/vermilion tokens, Space Grotesk Bold (OFL 1.1), the synthetic editorial image and the 16 original CC0 equipment diagrams remain the earlier Phase 3 assets. Phase 5 adds no stock photos, third-party images, fonts, music or native binaries. Demo/landing reuse only bundled logos/font/tokens and diagram/photo assets already present.
- **Demo and landing:** `repnotch/showcase/template.html` was extended for the Phase 5 scenarios (two-gym same-alias, explicit unidentified gear with blank load, blank walk dialog with explicit preset, stale Watch-mirror contract state) and rebuilt to `repnotch/showcase/index.html` with `repnotch/showcase/build.mjs`; the demo still makes no network requests and has no account. `repnotch/site/about/index.html` was refreshed with a Phase 5 hero, 12 gallery figures, 13 new site screenshot copies, updated status/cost/feature copy and build SHA `7c4c3d93`; `repnotch/checks/build-site.mjs` stages 31 files.
- **Screenshots:** 20 Phase 5 production PNGs (`p5-*.png`) were captured from web commit `7c4c3d933830598a41dcc6fa0f39ad5dd0411122` on 22 Dec 2026 (`capturedAt 2026-12-22T23:11:14.572Z`) with `capture-phase5.mjs` against a disposable PostgreSQL database and fresh synthetic accounts/two synthetic gyms/no real health data. `docs/repnotch/screenshots/manifest.json` records hashes/engines/state/fixture notes and preserves the prior Phase 4 manifest as `manifest-phase4.json`; the Phase 4 screenshot files remain on disk.
- **Video:** `repnotch/media/repnotch-phase5-walkthrough.mp4` (46.24s, 390×844, 25 fps H.264 yuv420p, 541,321 bytes, SHA-256 `61546b6cfa8a21865c8659d157ad402adcb1998fa3b30d3abfbfd30a925da70f`) and `repnotch-phase5-walkthrough.srt` (SHA-256 `477eb04125b90a3010ad78b52c24bc8a1ac60912ee3c87922785fcabc7465d9c`) were recorded by `repnotch/checks/record-phase5-walkthrough.mjs` from the real production build `7c4c3d9` in Playwright Chromium with a synthetic account, then encoded locally with ffmpeg. Raw VP8/timeline remain local temp and are not published; no Watch/native hardware footage, real account or fabricated timer skip appears. The Phase 4 video/SRT remain preserved.
- **Licenses/SBOM:** `scripts/repnotch-licenses.mjs` regenerated `LICENSES/Repnotch-SBOM.cdx.json` and `LICENSES/Third-Party-Notices.txt` for version `0.4.0-beta.1` (still 1,299 components / 1,050 notice lines; no inventory change). See [licenses.md](licenses.md).
- **Release:** version `0.4.0-beta.1` remains a **prerelease** because physical/field gates remain unverified; native/Watch source is packaged as clearly labelled experimental source.
