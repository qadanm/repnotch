# Accessibility

Repnotch treats accessibility as a release requirement and records both test evidence and hardware limits.

## Implemented and tested

- Visible 3px focus outline with offset; full keyboard traversal of Today, station logging, rest return, dialogs and sheets; focus moves to the heading after rest/station changes instead of raising a numeric keyboard.
- Minimum 44×44 CSS-pixel targets for interactive controls; 16px inputs on mobile; primary action reachable at 320px with 200% root text without horizontal page overflow.
- Light and dark themes with text contrast ≥ 4.5:1 checked programmatically in the phone test suite; ink primary buttons on paper; colour-independent state marks (text, symbols, weight, underline).
- One h1 per page, semantic buttons/forms/lists/tables, labelled inputs, `aria-describedby` reasons for disabled/waiting actions, named dialogs with Escape support, polite live status/rest announcements and `role="alert"` only for errors/action-required states.
- Respects `prefers-reduced-motion`; progress chart has a text alternative table and explicit missing-data wording; no empty chart pretending zeros.
- Mobile shell: four visible bottom destinations; desktop named rail; active workout header only Exit, progress count/rail and Plan.
- `node repnotch/checks/a11y.mjs` runs axe-core (WCAG 2 A/AA + 2.1 A/AA) on six standalone walkthrough states at 390px: 0 violations. `repnotch/checks/site.mjs` runs axe-core on the public landing page at 390 and 1440: 0 violations. The Machine Day browser test checks 320/390/430/landscape/768 layouts, 200% text, keyboard focus, and contrast in both themes.
- New UI copy is localized across the 11 locales where documented in `docs/repnotch/accessibility.md`; the i18n contract test enforces message structure and ICU arguments/plurals.

## Not yet verified (manual/hardware)

- Physical iPhone Safari/PWA safe areas, on-screen keyboard overlap, camera permission flow and very large accessibility text sizes.
- VoiceOver/TalkBack spoken output and real touch exploration.
- User testing with disabled lifters or older adults.
- Any native companion accessibility on a physical device; see the native/testing notes.

Full evidence and limitations: [docs/repnotch/accessibility.md](docs/repnotch/accessibility.md).
