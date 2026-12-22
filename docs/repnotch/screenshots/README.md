# Production screenshots

These PNGs were captured from the signed-in **Phase 4** production web build
(commit `979ac2b1b13ae9fa1d98a192ed344d5852a3ab88`, captured `2026-12-22T09:30:05.435Z`) with
`repnotch/checks/capture-app.mjs` against a disposable PostgreSQL database and
fresh synthetic accounts. They are **not** screenshots of the standalone
walkthrough or of the kit reference. The capture script also copies the chosen
product-site images into `repnotch/site/assets/screenshots/`.

- Web captures use a 390×844 CSS viewport at deviceScaleFactor 2; desktop is
  1440×900 at 1x; the 200% text states use 320×568. All are real viewport
  screenshots, not stitched renders; screenshots are re-run whenever production
  web code changes.
- `manifest.json` records the source build SHA, capture time, engine, viewport,
  capture mode, surface, theme and synthetic fixture note for every web file.
- Synthetic fixtures: a Monday Dec 21 2026 local browser clock in
  America/Los_Angeles (past relative to the capture server), fresh accounts,
  synthetic 503/400/aborted responses for pending/recovery states, a synthetic
  legacy backup row restored through the real `/api/backup` API for the
  unknown-equipment bucket, a synthetic native protocol v2 pairing/overlap
  event, and DOM-replaced `TEST-ONLY` pairing code/QR placeholders. No real
  person, gym, photo, account or health data is present.
- Visual review during Phase 4 caught and fixed clipped 5-character kg loads, a
  sticky preferences Apply bar under the mobile tab bar, duplicated offline
  status wording, headings hidden under the app bar after anchor scrolling, a
  wrong native-pairing countdown caused by a frozen test clock, and pairing
  code partially below the fold. The set was recaptured after those fixes.
- `native-ios-connected-simulator.png` was captured separately with
  `xcrun simctl io` from the iOS Simulator (iPhone 17, iOS 27.0 runtime) after a
  real protocol v2 pairing/verification against the local disposable server
  using a synthetic account and a DEBUG-only pairing-link hook. No HealthKit
  data is displayed. No Watch runtime screenshots exist because no watchOS
  simulator runtime was installed (the watch target compiles against the
  Simulator SDK only).

| File                                 | Surface                                                                                                                                                                                                                                       | Viewport / theme |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| `today-390.png`                      | Today (Monday, machine day): Full body start, independent Log walk, daily walk goal and week panel                                                                                                                                            | 390x844, light   |
| `keyboard-focus-390.png`             | Today with keyboard focus on Log walk: visible focus ring and no keyboard trap (Tab traversal from page start)                                                                                                                                | 390x844, light   |
| `station-first-visit-390.png`        | First visit station: blank load placeholder, disabled steppers, original generic diagram, Details and Plan                                                                                                                                    | 390x844, light   |
| `first-set-setup-390.png`            | Machine details sheet: large generic diagram, identity, setup, pin progression and private-photo section                                                                                                                                      | 390x844, light   |
| `pin-suggestion-390.png`             | Returning station on the exact same machine: next real pin 55 lb with reason, last session and saved setup                                                                                                                                    | 390x844, light   |
| `rest-390.png`                       | Focused rest mode: dark absolute timer, +30s, Ready early, Up next Chest press set 2 and plan link                                                                                                                                            | 390x844, light   |
| `edit-set-390.png`                   | Recorded sets: editing the earlier Leg press set (stable localId) while Chest press rest is pending                                                                                                                                           | 390x844, light   |
| `recorded-sets-390.png`              | Recorded sets after correcting an earlier set: updated load/reps/effort while current inputs and rest stay intact                                                                                                                             | 390x844, light   |
| `preferences-dirty-390.png`          | Training preferences with unsaved changes: sticky Apply bar, weekday/walk/unit controls and explicit dirty status                                                                                                                             | 390x844, light   |
| `station-kg-390.png`                 | Known machine in kg display: prior 55 lb result shown as 24.95 kg, unit-aware steppers and saved setup                                                                                                                                        | 390x844, light   |
| `deferred-390.png`                   | Deferred station with inline Undo and the next machine active; partial or current state kept                                                                                                                                                  | 390x844, light   |
| `zoom-200-320.png`                   | Active station top at 320x568 with 200% root text: header is static (not sticky), no horizontal overflow                                                                                                                                      | 320x568, light   |
| `zoom-200-station-320.png`           | Same 320x568 / 200% text session scrolled to the station: content and Log set remain reachable under the static header                                                                                                                        | 320x568, light   |
| `station-alternative-390.png`        | Known exact alternative physical machine #2: prior 40 lb × 12 × 2, real next pin 44 lb, own setup and diagram                                                                                                                                 | 390x844, light   |
| `plan-390.png`                       | Plan sheet: remaining machine list and order (watch mirror stays hidden without a paired device)                                                                                                                                              | 390x844, light   |
| `station-dark-390.png`               | Active known alternative machine in dark theme: large diagram, setup, next pin and disabled/active steppers                                                                                                                                   | 390x844, dark    |
| `walk-dialog-390.png`                | Log walk dialog opened from Today on a lift day: miles, minutes and editable local date                                                                                                                                                       | 390x844, light   |
| `walk-confirmed-390.png`             | Today after a manual walk syncs: 0.50 / 1 mi goal, confirmed walk card and saved status                                                                                                                                                       | 390x844, light   |
| `walk-pending-390.png`               | Today with a confirmed walk (0.50 mi) plus a separate offline queued walk (0.25 mi waiting to sync) and sync status                                                                                                                           | 390x844, light   |
| `walk-first-day-390.png`             | Today on a walk-first day (Tuesday): Log walk primary, optional workout secondary, walk card and week panel                                                                                                                                   | 390x844, light   |
| `pending-finish-390.png`             | Today after reload: workout saved on this device and waiting to sync; no Start action; Review sync opens recovery                                                                                                                             | 390x844, light   |
| `receipt-sheet-390.png`              | Sync and recovery sheet after owner receipt check: everything saved on server, saved operation and review/correct session link                                                                                                                | 390x844, light   |
| `receipt-confirmed-390.png`          | Today after receipt reconciliation: confirmed partial session with View session and explicit second-start option                                                                                                                              | 390x844, light   |
| `recovery-390.png`                   | Sync and recovery sheet: permanent synthetic refusal with operation ID, retry, receipt check, recovery download and guarded discard                                                                                                           | 390x844, light   |
| `progress-390.png`                   | Progress by exact machine: recorded-load point chart and exact table for Leg press across local dates, walking section below                                                                                                                  | 390x844, light   |
| `progress-unknown-390.png`           | Progress: legacy synthetic set without an exact machine key held in the separate Unrecognized equipment bucket (never a load suggestion)                                                                                                      | 390x844, light   |
| `progress-1440.png`                  | Progress desktop: exact-machine selector, chart/table and walking by local date                                                                                                                                                               | 1440x900, light  |
| `today-1440.png`                     | Today desktop with named rail and compact day agenda                                                                                                                                                                                          | 1440x900, light  |
| `native-ios-connected-simulator.png` | iOS Simulator connected state: verified origin/instance/account/device/epoch, scopes, optional body-mass off, partitioned local storage and empty queue (synthetic account, DEBUG pairing hook over one-time challenge; no HealthKit samples) | 1206×2622, light |
| `native-review-390.png`              | Settings: durable Apple Health overlap review with existing/incoming walk comparison and owner actions (synthetic v2 event)                                                                                                                   | 390×844, light   |
| `native-pairing-390.png`             | Settings: optional experimental Apple Health companion pairing card; live code/QR replaced in DOM with TEST-ONLY placeholders (expired disposable challenge)                                                                                  | 390×844, light   |

Capture again on a disposable production server (build at the target commit):

```bash
APP_URL=http://localhost:3033 BUILD_SHA=$(git rev-parse HEAD) \
  node repnotch/checks/capture-app.mjs
```

The capture script removes old non-native PNGs in the output directory first,
so a stale earlier-phase capture cannot survive a re-capture. Reproduce the
native Simulator capture with the commands and DEBUG hook described in
[native.md](../native.md); record the walkthrough video with
`repnotch/checks/record-walkthrough.mjs` (see [testing.md](../testing.md)).
Visual review notes and remaining hardware-only gaps are recorded in
[testing.md](../testing.md) and [self-host.md](../self-host.md).
