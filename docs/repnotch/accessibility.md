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

## Phase 3 accessibility update

- Active Machine Day uses one focused surface: the rest timer replaces the station card and reaching zero focuses the ready heading (`Rest done. Ready for set 2.`), never a numeric input, so the on-screen keyboard does not pop up. Logging set two focuses the rest heading / next station heading, not the load field.
- The app shell has one mobile navigation landmark with four 64px-tall bottom destinations and a named desktop rail. The active workout header has three 44px controls (Exit, Plan) and a text count; no theme/language/logout controls are inside the gym flow.
- All new interactive elements use at least 44px minimum height (buttons 44–56px, inputs 48–56px, select 48px, segment/range toggles 44px, stepper buttons fixed 44×56 CSS px so 200% root text cannot widen them). Below 360px, the load/reps and action grids collapse to one column so 320px at 200% text does not overflow horizontally; the phone test passes at 320/390/430, landscape 844×390, tablet 768, 200% text and light/dark contrast ≥ 4.5:1.
- Dialogs and sheets (Machine details, Plan, Recorded sets, Edit set, Sync and recovery) use Radix Dialog focus trapping, Escape close, visible 44px close controls, labelled titles/descriptions and return focus. The same dialog hosts the edit view so focus is not lost between nested dialogs.
- Status is one live region per precedence: `role="status"` for loading, queued/pending, syncing, saved notices and rest readiness; `role="alert"` for local-storage errors, account/conflict warnings, permanent sync failures and field-level form errors. Pending is never styled as green success.
- Machine diagrams are rendered as decorative images beside the localized machine name (no duplicate alt); private photos use a localized "{name} setup photo" alt. Weekly strip cells and progress chart/table expose full text labels, and the chart has an exact table alternative plus explicit empty/insufficient-data wording.
- Progress uses real buttons for range filters with `aria-pressed`, a labelled machine select showing exact counts, a captioned table and visible source labels. Plan controls expose move up/down names, weekday toggles are checkboxes with checked state, units are a labelled radio group.
- `node repnotch/checks/a11y.mjs`: 0 axe-core violations in 6 standalone walkthrough states at 390px (re-run after the demo footer About link). `node repnotch/checks/site.mjs`: 0 axe-core WCAG 2 A/AA + 2.1 A/AA violations for the landing page at 390 and 1440, bundled font loaded, no broken images/links/remote requests.
- New Today copy is translated in English + Chinese, with the other locales falling back for the long tail of new strings except navigation keys (translated across all 11). The i18n contract test passes 1,882 message-key/scenario checks. Older Machine Day strings still fall back to English outside Chinese; see limitations in [testing.md](testing.md).

Remaining manual: real VoiceOver/TalkBack, physical iPhone keyboard/Dynamic Type, native companion accessibility (if built) — unchanged hardware gaps.

## Phase 4 accessibility update

- **Session header:** becomes static when `ResizeObserver`/`visualViewport` detects it exceeds 24% of the visible viewport height or when the viewport is below 360px / 500px high. At 320×568 with 200% root text the measured header is 301px, computed `position: static`, document scroll width 320 = inner width 320; the station and Log set remain reachable by scroll (screenshots `zoom-200-320.png`, `zoom-200-station-320.png`).
- **Keyboard and focus:** Today Tab traversal reaches the independent `Log walk` control with a visible focus ring (`keyboard-focus-390.png`); active session keeps heading focus after station changes/rest return; inputs use labels and explicit focus-visible rings. No focusable control was removed by the concise `Swap machine` label (full target remains the accessible name via screen-reader text).
- **Motion and status:** reduced-motion styles cover transitions/animations; the rest timer completion still emits one polite status announcement and never focuses an input or auto-logs. Sync status uses `role=status`/`alert` with distinct pending/attention/offline wording (no duplicated sentence).
- **Touch targets and layout:** primary/secondary actions, steppers, tabs, dialog close buttons and sticky preference actions are ≥44px; the Training preferences Apply bar now sits above the fixed mobile tab bar, keeping Reset/Apply fully visible at 390px.
- **Forms and sheets:** Machine details adds a large original generic diagram with the existing non-model-specific note, a visible `No unsaved changes` / `Unsaved changes` status, fieldset/legend grouping, and native labels; Recorded sets edit keeps feedback in an `aria-live` role. Rest focuses the timer heading at zero with a non-numeric target.
- **Automated checks:** Axe WCAG 2 A/AA + 2.1 A/AA returns **0 violations** on landing `/about/` at 390 and 1440, and on 7 demo states (today, station, rest, plan, history, more, dark today). Production E2E covers 320/390/430, short landscape, 200% text (static header, no horizontal overflow), keyboard, dark/light, and 390px screenshots cover both goals, first visit, known pin, exact alternative, rest, earlier edit, recovery, review, progress and zoom.
- **Not verified:** real VoiceOver/TalkBack sessions on iOS/Android hardware, real Safari dynamic type/zoom UI, high-contrast OS modes and switch control remain manual field gaps; no automated or WebKit-emulation result is claimed as screen-reader testing.

## Phase 5 accessibility update

- Station identity row and **Choose machine / Use without identifying** text can wrap (`whitespace-normal break-words max-w-full`) at 320px / 200% text; the Phase 5 phone audit passes 320/390/430, landscape, tablet and 200% enlarged text with no horizontal overflow or sub-44px controls.
- Today adds a labelled native `Gym` select (44px high) with an accessible confirmation dialog while a draft is active; the single walk entry is labelled `Log walk`, dialog fields have explicit labels and error alerts, and dark/light/dialog focus behavior reuses the Phase 4 Radix primitives.
- Watch/offline privacy states: the generic offline shell is plain semantic HTML (`main`, `h1`, link) with visible focus style and no scripts; the offline “busy” logout replacement keeps the same heading and Try again link. Progress selector labels include alias + gym for disambiguation, table headers remain semantic, and the compact chart keeps its text alternative table. Automated axe/site checks are rerun in Phase 5 (`testing.md`).
- Remaining manual gaps are unchanged: real VoiceOver/TalkBack, physical iPhone keyboard/Dynamic Type and native companion accessibility on hardware.
