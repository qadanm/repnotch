# Accessibility

Repnotch keeps and extends the upstream accessibility work and applies its own
visual system with keyboard, zoom, contrast and touch constraints treated as
release requirements.

## Design tokens and behaviour

- **Palette** (`app/globals.css`): light base Chalk `#F6F5EF` with Iron
  `#141716` text and white panels; dark base Iron with Chalk text and `#232725`
  panels; muted copy `#59615D` on light and `#B1BBB5` on dark; dividers
  `#C9CCC5` / `#454D48`. Primary actions are Selector `#FF5527` with Iron text
  on both themes (never small white text on orange). Accent copy uses Oxide
  `#A8320B` on light and `#FF906D` on dark. The 3 px focus outline token is
  `#2454CA` in light and `#91B8FF` in dark.
- **Focus:** a global `:focus-visible` outline of 3 px with 3 px offset is
  applied to links, buttons, inputs, selects, textareas, summaries and
  tabbable elements, using the current theme's ring token. Focus rings remain
  visible in forced/standard keyboard navigation and above the on-screen
  keyboard for the Log set action.
- **Touch targets:** primary buttons are 56 px high, steppers/inputs/selects
  and secondary buttons are at least 44–48 px high; the Machine Day phone test
  programmatically checks every visible button, input, select and link inside
  `<main>` is at least 44 px high at 320, 390, 430, 844×390 landscape and 768
  widths, and again at 200% root font size at 320/390.
- **Zoom and reflow:** the viewport metadata does not set `user-scalable=no` or
  `maximum-scale`; the 320 px and 200% text audits assert no horizontal page
  overflow and no control outside the viewport. A Repnotch browser test asserts
  the viewport meta contains no zoom clamp.
- **Reduced motion:** colour/opacity transitions are 140 ms and disabled under
  `prefers-reduced-motion: reduce`; no looping animations are used. The upstream
  rest-end flash respects reduced motion.
- **Colour independence:** completion, partial days, walking goals, effort and
  selected states are marked with text, icons/weights and underlines as well as
  colour. Weekly strip cells have full accessible labels (today, date, lifting
  outcome, miles and goal reached/not reached).
- **Language and localization:** every new heavy UI element has translated
  message keys with matching ICU contracts across all eleven locale folders
  (`en`, `fr`, `ru`, `de`, `es`, `pt`, `it`, `nl`, `pl`, `tr`, `zh-CN`); the
  i18n test validates structure/argument/plural parity. Some older Machine Day
  strings still fall back to English in locales without a full catalog — see
  [testing.md](testing.md#known-limitations).
- **Live regions:** rest readiness is announced once at zero with
  `role="status" aria-live="polite"` and does not auto-log a set; saving,
  queueing, retry and error states use status/alert roles; sync errors bind to
  the relevant action with Retry/Discard.
- **Semantic structure:** one h1 per page, station heading updated and focused
  after moving stations/review, descriptive labels for steppers
  (`Decrease weight`, `Increase weight`, `Decrease reps`, `Increase reps`),
  named table (`This week by machine`), neutral inline equipment glyphs marked
  `aria-hidden` with text labels, and no image-only controls.

## Automated evidence

- `node repnotch/checks/a11y.mjs` runs axe-core (WCAG 2 A/AA and 2.1 A/AA
  tags) on six states of the standalone walkthrough (initial, dark theme,
  after log, plan, walk, back to light) at 390 px.
- `tests/e2e/machines.spec.ts` phone test: viewport sweep, 200% text,
  keyboard traversal to `Log set 2 of 2` with visible focus ring, Enter
  submission, and a computed contrast check (≥ 4.5:1) on the h1, primary
  button, field labels and every paragraph in both light and dark themes.
- `tests/e2e/repnotch.spec.ts`: Today, walking-day order, resume, pin/gap
  suggestions, rest readiness/no auto-log, defer/undo, walking date field,
  weekly table and upgrade flow on Chromium and WebKit.
- `repnotch/checks/capture-app.mjs` captures the signed-in screens with
  animation disabled and fonts resolved; screenshots live in
  `docs/repnotch/screenshots/` with a manifest of viewport, theme, engine and
  build SHA.

## Not verified (manual/hardware)

- VoiceOver (iOS/macOS) and TalkBack spoken output on physical devices.
- Physical iPhone Safari/PWA safe areas, on-screen keyboard overlap, camera
  capture permission flow, and large accessibility text sizes.
- Screen readers on non-English locales and right-to-left scripts (the
  supported locale set uses LTR scripts).
- User testing with disabled lifters or older adults.

Use the manual iPhone script in [self-host.md](self-host.md) before claiming
hardware coverage.
