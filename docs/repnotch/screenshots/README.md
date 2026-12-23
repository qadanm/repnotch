# Production screenshots

`manifest.json` describes the current **Phase 7** production captures (version
`0.6.0-beta.1`) from production code commit
`b9817b53283e7293b85ee2644adbf2239c751795`, captured 23 Dec 2026
(`capturedAt 2026-12-23T08:32:42.708Z`) with:

```bash
APP_URL=http://localhost:3033 BUILD_SHA=b9817b53283e7293b85ee2644adbf2239c751795 \
  node repnotch/checks/capture-phase7.mjs
```

The capture ran against a production `next build` + `next start` and a
disposable PostgreSQL 18 database seeded only with synthetic accounts, gyms,
equipment, sessions, optional cardio, native events and a synthetic local
photo. It produced **44 `p7-*.png`** files and 14 gallery copies under
`repnotch/site/assets/screenshots/`. Phase 4 and Phase 5 sets remain on disk
and their manifests are preserved as `manifest-phase4.json` and
`manifest-phase5.json`; they are historical, not current collateral.

- Captures use Chromium, 390×844 CSS viewport at deviceScaleFactor 2; desktop
  is 1440×900 at 1x; narrow is 320×568 at 2x; the true 200% zoom equivalent is
  195×422 CSS layout at deviceScaleFactor 2 (same physical 390×844 pixels,
  reflowed). All are real viewport screenshots, not stitched renders or
  design-study assets. Every manifest shot records viewport, theme, engine,
  state, fixture note, SHA-256 of the PNG, build SHA, production commit and
  the command; the manifest lists known `notCaptured` items.
- Fixture: synthetic returning account on a Tuesday clock in
  `America/Los_Angeles`; two synthetic gyms (`My gym`, `Riverside`) sharing the
  alias `Near window` with distinct equipment IDs and pins; a confirmed prior
  Riverside machine session (50 lb × 12 × 2) for the 55 lb next-pin prefill;
  typed cardio (walk, treadmill 0.6 mi, bike without distance, elliptical);
  a synthetic protocol-v2 native walk overlap review; a synthetic local PNG
  saved only in IndexedDB and removed; synthetic 503/lost-response outbox
  recovery; a fresh offline context; and real dark-mode/UI theme toggle.
  No real person, gym, photo, account, health record, token, reusable QR
  pairing artifact or private host appears.
- Not captured (never fabricated): physical iPhone Safari/PWA, real on-screen
  keyboard, VoiceOver/TalkBack, real HealthKit authorization/Apple Health
  export, camera QR scanning, signed native builds, paired watchOS
  runtime/hardware and real gym field visits. Native/Watch remain
  experimental source-only.

## What is in the current set

| Group                    | Files (all `p7-` prefix, `.png`)                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry and Today          | `signup-390`, `today-first-390`, `today-offplan-390`, `today-known-390`, `today-confirmed-390`, `today-dark-390`, `today-320`, `today-1440`                                                                   |
| Active machine flow      | `setup-pins-390`, `private-photo-390`, `active-known-390`, `active-unknown-390`, `active-known-kg-390`, `alternative-variant-390`, `chooser-390`, `rest-390`, `ready-390`, `defer-undo-390`, `plan-390`, `recorded-correction-390`, `finish-confirm-390`, `same-alias-390` |
| History and progress     | `machine-history-detail-390`, `machine-history-kg-390`, `history-date-only-390`, `cardio-detail-390`, `progress-exact-390`, `progress-unknown-390`, `progress-cardio-390`                                    |
| Optional cardio          | `cardio-chooser-390`, `cardio-walk-390`, `cardio-treadmill-390`, `cardio-bike-390`, `cardio-elliptical-390`, `cardio-review-today-390`, `cardio-review-390`                                                   |
| Recovery and settings    | `sync-pending-390`, `recovery-pending-390`, `sync-confirmed-390`, `more-390`, `settings-strong-390`, `preferences-390`                                                                                       |
| Resilience and reflow    | `offline-shell-390`, `zoom-200-390`                                                                                                                                                                           |

The manifest contains each file's exact state description, fixture, SHA-256,
viewport, theme and engine. The route/surface names in this table are short
labels; the manifest is authoritative.

Re-capture on a fresh disposable production server built from the target
commit (stop the server afterwards and do not reuse a real database):

```bash
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse HEAD) \
  node repnotch/checks/capture-phase7.mjs
```

Walkthrough evidence: [repnotch-phase7-walkthrough.mp4](../../../repnotch/media/repnotch-phase7-walkthrough.mp4)
(49.00 s, 390×844, 25 fps, H.264 yuv420p, 695,344 bytes, synthetic account)
and `repnotch-phase7-walkthrough.srt`; recorded by
`repnotch/checks/record-phase7-walkthrough.mjs` from production build
`b9817b53`. Historical Phase 4/5 videos remain under `repnotch/media/`.
