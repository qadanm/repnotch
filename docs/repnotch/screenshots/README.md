# Production screenshots

These PNGs were captured from the signed-in Repnotch production build with
`repnotch/checks/capture-app.mjs` against a disposable PostgreSQL database and
fresh synthetic accounts (no real person, gym, photo or health data). They are
**not** screenshots of the standalone walkthrough. `manifest.json` records the
build SHA, capture time, viewport, theme, browser engine and synthetic fixture
note for each file.

| File                      | Surface                                                 | Viewport / theme |
| ------------------------- | ------------------------------------------------------- | ---------------- |
| `today-390.png`           | Today (first use, primary machine action)               | 390×844, light   |
| `today-1440.png`          | Today (desktop)                                         | 1440×900, light  |
| `first-set-setup-390.png` | Station setup with private photo controls and real pins | 390×844, light   |
| `pin-suggestion-390.png`  | Returning station with real next-pin suggestion (55 lb) | 390×844, light   |
| `station-dark-390.png`    | Station card, dark theme                                | 390×844, dark    |
| `deferred-390.png`        | Deferred station with Undo                              | 390×844, light   |
| `rest-390.png`            | Rest timer with upcoming station/setup                  | 390×844, light   |
| `pending-sync-390.png`    | Saved on this phone, waiting to sync                    | 390×844, light   |
| `recovery-390.png`        | Permanent refusal with Retry save                       | 390×844, light   |
| `progress-390.png`        | Daily walk and weekly machine loads                     | 390×844, light   |

Capture again on a disposable server:

```bash
APP_URL=http://localhost:3032 node repnotch/checks/capture-app.mjs
```

Three of these appear in the root README; the rest are kept here as evidence.
The visual review of the screenshots is described in
[testing.md](../testing.md); WebKit emulation and physical-device coverage are
tracked separately there.
