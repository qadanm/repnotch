# Native Health companion contracts and iOS source

This folder contains the versioned transport contract and synthetic fixtures for
the **optional, experimental** native iPhone companion. The production browser
app works fully without any of it.

- `events.fixture.json` / `health-events.schema.json` — synthetic transport
  contract (no real health data).
- `contract.test.mjs` — pure Node tests against the canonical implementation in
  `lib/native/health-contract.mjs` (run with `node --test native/contract.test.mjs`).
- `ios/RepnotchCompanion/` — SwiftUI source, Swift unit tests and XcodeGen
  project for the bounded reader/importer companion (Connection, Health import,
  More). It compiles and its Swift contract tests pass on an iOS simulator; see
  [docs/repnotch/native.md](../docs/repnotch/native.md) for exact commands,
  evidence and hardware limitations.

Watch companion: **not shipped**. Logging sets from a Watch safely requires a
server-authoritative single-writer ownership handoff protocol that has not been
proven; this companion never creates a second writer for the browser draft.
