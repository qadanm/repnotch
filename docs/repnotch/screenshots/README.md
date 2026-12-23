# Production screenshots

`manifest.json` describes the current **Phase 5** production captures (version
`0.4.0-beta.1`) from web build commit
`7c4c3d933830598a41dcc6fa0f39ad5dd0411122` using
`APP_URL=http://localhost:3033 BUILD_SHA=<sha> node repnotch/checks/capture-phase5.mjs`
against a disposable PostgreSQL database and fresh synthetic accounts. The
previous Phase 4 set remains preserved in the directory and in
`manifest-phase4.json`.

- Captures use Chromium, 390×844 CSS viewport at deviceScaleFactor 2; desktop is
  1440×900 at 1x; the 200% text state is 320×568. All are real viewport
  screenshots, not stitched renders. Each manifest shot records viewport, theme,
  engine, state description, synthetic fixture note and SHA-256 of the PNG.
- Synthetic fixtures: a Monday Dec 21 2026 local browser clock in
  America/Los_Angeles for deterministic lift/walk dates; fresh accounts with two
  synthetic gyms (`My gym`, `Riverside`) sharing the alias `Near window`;
  explicitly unidentified gear; synthetic 503/lost-response walks; synthetic
  native protocol v2 pairing/overlap event; and a fresh offline context with no
  private cached HTML. No real person, gym, photo, account, health record, token
  or private host appears. The Settings pairing screenshots show the localhost
  development/disposable host with a one-time synthetic code.
- Not captured (never fabricated): Watch runtime stale/confirmed screens (no
  watchOS simulator runtime or paired Watch hardware was available), physical
  iPhone Safari/PWA, real HealthKit permission/samples, and real field visits.
- Historical Phase 4 captures stay on disk in the same folder; the Phase 5
  manifest lists only `p5-*.png` files.

| File                             | Surface                                                                                           | Viewport / theme |
| -------------------------------- | ------------------------------------------------------------------------------------------------- | ---------------- |
| `p5-today-two-gyms-390.png`      | Today with Gym selector (My gym/Riverside), one Log walk action, compact week panel               | 390×844, light   |
| `p5-unknown-blank-390.png`       | Riverside first visit: unidentified machine — blank load, Choose machine, Use without identifying | 390×844, light   |
| `p5-known-alias-prefill-390.png` | Returning Riverside Near window: seat 4, previous 50 lb, 55 lb next pin prefilled                 | 390×844, light   |
| `p5-rest-390.png`                | Focused rest with absolute timer, +30s, Ready early, Up next                                      | 390×844, light   |
| `p5-plan-390.png`                | Plan sheet listing remaining stations                                                             | 390×844, light   |
| `p5-recorded-sets-390.png`       | Recorded sets sheet with one unsubmitted set                                                      | 390×844, light   |
| `p5-recorded-edit-390.png`       | Earlier unsubmitted set correction sheet                                                          | 390×844, light   |
| `p5-history-session-390.png`     | Saved session detail                                                                              | 390×844, light   |
| `p5-progress-390.png`            | Progress at My gym: exact alias/gym selector, compact chart/table                                 | 390×844, light   |
| `p5-progress-two-gyms-390.png`   | Progress at Riverside: exact gear plus separate unknown bucket; other gym excluded                | 390×844, light   |
| `p5-progress-unknown-390.png`    | Unknown identity progress detail (no fake trend line)                                             | 390×844, light   |
| `p5-walk-dialog-blank-390.png`   | Log walk dialog with blank actual fields and explicit 1 mi preset                                 | 390×844, light   |
| `p5-walk-dialog-preset-390.png`  | Same dialog after explicit preset (editable 1/20)                                                 | 390×844, light   |
| `p5-walk-pending-390.png`        | Today with 0.50 mi walk waiting to sync; confirmed total stays 0.00                               | 390×844, light   |
| `p5-recovery-390.png`            | Sync and recovery sheet for queued walk                                                           | 390×844, light   |
| `p5-native-review-390.png`       | Settings → Imports to review: synthetic native/manual overlap review                              | 390×844, light   |
| `p5-native-pairing-390.png`      | Settings → Apple Health companion pairing QR/code/expiry                                          | 390×844, light   |
| `p5-offline-shell-390.png`       | Generic public offline shell for deep `/history` URL offline (no private data)                    | 390×844, light   |
| `p5-today-1440.png`              | Desktop Today with gym selector and pending/confirmed summary                                     | 1440×900, light  |
| `p5-zoom-200-320.png`            | Station identity row at 320×568 with 200% root text, no horizontal overflow                       | 320×568, light   |

Re-capture on a disposable production server built from the target commit:

```bash
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse --short=8 HEAD) \
  node repnotch/checks/capture-phase5.mjs
```

`p5-walkthrough` evidence: [repnotch-phase5-walkthrough.mp4](../../media/repnotch-phase5-walkthrough.mp4)
(46.24s, 390×844, 25fps H.264 yuv420p, synthetic account) and
`repnotch-phase5-walkthrough.srt`; recorded by
`repnotch/checks/record-phase5-walkthrough.mjs` and transcribed in
[testing.md](../testing.md). The historical Phase 4 video remains in
`repnotch/media/repnotch-phase4-walkthrough.mp4`.
