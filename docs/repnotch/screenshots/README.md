# Production screenshots

These PNGs were captured from the signed-in **Phase 3** production build with
`repnotch/checks/capture-app.mjs` against a disposable PostgreSQL database and
fresh synthetic accounts (no real person, gym, photo or health data). They are
**not** screenshots of the standalone walkthrough or of the kit reference.

- Phone captures use a 390×844 CSS viewport at deviceScaleFactor 2 (the 200%
  text state uses 320×568); desktop captures use 1440×900. Captures are real
  viewport screenshots, not stitched full-page renders.
- `manifest.json` records the source build SHA, capture time, engine, viewport,
  capture mode, surface, theme and synthetic fixture note for every file.
- `capture-app.mjs` produces 21 web screenshots (20 app/product-site states plus Settings native pairing). The native iOS simulator empty-state screenshot is captured separately with `xcrun simctl` and is excluded from the web re-capture cleanup.
- The landing page uses copies of `today-390.png`, `pin-suggestion-390.png` and
  `station-dark-390.png` under `repnotch/site/assets/screenshots/`; `progress-390.png`
  is also kept there for future site updates.

| File                          | Surface                                                                                                          | Viewport / theme |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- | ---------------- |
| `today-390.png`               | Today, first use: one Start workout action, weekly strip, This week panel                                        | 390×844, light   |
| `today-1440.png`              | Today desktop with named rail and two-column daily action/week panel                                             | 1440×900, light  |
| `today-walk-390.png`          | Today on a walk-first day (fixed browser clock Tuesday)                                                          | 390×844, light   |
| `today-complete-390.png`      | Today after a completed 16-set workout: View session                                                             | 390×844, light   |
| `station-first-visit-390.png` | First visit station: blank load, disabled log with reason, original generic diagram                              | 390×844, light   |
| `first-set-setup-390.png`     | Machine details sheet: identity, setup, progression mode, private photo                                          | 390×844, light   |
| `station-dark-390.png`        | Active station in dark mode with light-neutral diagram chip                                                      | 390×844, dark    |
| `station-alternative-390.png` | Alternative leg press variant after Swap machine, its own diagram                                                | 390×844, light   |
| `cable-curl-390.png`          | Cable curl variant reached via Plan, its own diagram                                                             | 390×844, light   |
| `rest-390.png`                | Focused rest mode: dark clock, +30s, Ready early, Up next station/setup                                          | 390×844, light   |
| `pin-suggestion-390.png`      | Returning station with real next pin (55 lb), reason, setup and last session                                     | 390×844, light   |
| `deferred-390.png`            | Deferred station with one inline Undo and the next machine active                                                | 390×844, light   |
| `edit-set-390.png`            | Recorded sets: editing an unsubmitted set prefilled from its durable localId                                     | 390×844, light   |
| `recorded-sets-390.png`       | Recorded sets after a local correction, with current-input notice                                                | 390×844, light   |
| `pending-sync-390.png`        | Idle Train: queued walk status bar (`waiting to sync`) and plan                                                  | 390×844, light   |
| `recovery-390.png`            | Sync and recovery sheet: queued + permanent refusal, IDs, retry, receipt check, recovery export, guarded discard | 390×844, light   |
| `progress-390.png`            | Progress by machine: exact machine selector, recorded-load chart and table, walking section below                | 390×844, light   |
| `progress-1440.png`           | Progress desktop with exact-machine chart and table using real synthetic data                                    | 1440×900, light  |
| `preferences-390.png`         | Training preferences: weekdays, walk goal, display unit, starting order                                          | 390×844, light   |
| `zoom-200-320.png`            | Active station at 320×568 with 200% root text                                                                    | 320×568, light   |

Capture again on a disposable production server:

```bash
# from a clean checkout with a disposable PostgreSQL database
APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs
```

The capture script removes old PNGs in the output directory first, so a stale
Phase 2 capture cannot survive a re-capture. Visual review notes and remaining
hardware-only gaps are recorded in [testing.md](../testing.md) and
[self-host.md](../self-host.md).
