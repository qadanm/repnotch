#!/usr/bin/env bash
# Stage the Phase 4 release assets locally. No network writes.
# Usage (from a clean checkout on the release commit): bash scripts/repnotch-release.sh
set -eu
test -z "$(git status --porcelain)" || { echo 'Review uncommitted files first'; exit 1; }
test -f repnotch/showcase/build.mjs
node scripts/repnotch-version-check.mjs
node --test repnotch/engineering/decisions.test.mjs
node --test repnotch/engineering/read-model.test.mjs
node --test repnotch/engineering/day-projection.test.mjs
node --test repnotch/engineering/watch-mirror.test.mjs
node --test native/contract.test.mjs
node repnotch/showcase/build.mjs
node repnotch/checks/walkthrough.mjs
node repnotch/checks/a11y.mjs
node repnotch/checks/build-site.mjs
node repnotch/checks/site.mjs
dest=$(mktemp -d)
cp repnotch/showcase/index.html "$dest/"
cp LICENSE "$dest/"
cp LICENSE-REPNOTCH "$dest/"
cp LICENSES/SpaceGrotesk-OFL.txt "$dest/OFL.txt"
cp LICENSES/Third-Party-Notices.txt "$dest/THIRD-PARTY-NOTICES.txt"
cp LICENSES/Repnotch-SBOM.cdx.json "$dest/repnotch-sbom.cdx.json"
git rev-parse HEAD > "$dest/REVISION"

# 1. Self-contained synthetic walkthrough (offline, no backend).
(
  cd "$dest"
  zip -q repnotch-walkthrough.zip index.html LICENSE LICENSE-REPNOTCH OFL.txt \
    THIRD-PARTY-NOTICES.txt repnotch-sbom.cdx.json REVISION
)

# 2. Static product site + preserved demo root, exactly as staged for Pages.
(cd site && zip -qr "$dest/repnotch-product-site.zip" .)

# 3. Recorded Phase 4 production walkthrough video (actual production build,
#    synthetic account; kept as a release asset, never presented as native
#    or Watch hardware footage).
if [ -f repnotch/media/repnotch-phase4-walkthrough.mp4 ]; then
  cp repnotch/media/repnotch-phase4-walkthrough.mp4 "$dest/repnotch-walkthrough-phase4.mp4"
  cp repnotch/media/repnotch-phase4-walkthrough.srt "$dest/repnotch-walkthrough-phase4.srt"
fi

# 4. Optional experimental native iOS companion + read-only watch mirror
#    source (no signed build, no physical-device or watch-runtime claim).
stage="$dest/native-stage"
mkdir -p "$stage/RepnotchCompanion" "$stage/ios"
cp -R native/ios/RepnotchCompanion/Sources native/ios/RepnotchCompanion/Tests \
  native/ios/RepnotchCompanion/Resources native/ios/RepnotchCompanion/WatchSources \
  native/ios/RepnotchCompanion/WatchResources native/ios/RepnotchCompanion/project.yml \
  native/ios/RepnotchCompanion/RepnotchCompanion.xcodeproj "$stage/RepnotchCompanion/"
cp -R native/ios/Shared "$stage/ios/Shared"
cp native/README.md native/contract.mjs native/contract.test.mjs native/events.fixture.json \
  native/health-events.schema.json "$stage/"
cp docs/repnotch/native.md "$stage/NATIVE.md"
cat > "$stage/README-EXPERIMENTAL.txt" <<'TXT'
Repnotch native iOS Health companion + read-only Watch mirror
EXPERIMENTAL · UNSIGNED · SOURCE ONLY
==============================================================
- The browser app and Apple Health export file import work fully without this companion.
- Source only: no signed app, no App Store build, no paid service. The watchOS target is
  read-only (no logging, no writer role); the web app remains the only workout writer.
- Protocol v2: bound server instance/account/device/epoch; Keychain credential; partitioned
  checksummed queue with corrupt/unsupported/export states; exact-receipt queue removal;
  durable owner reviews resolved in Settings -> Imports to review.
- Verified locally on Xcode 27.1 / iOS 27 SDK with a disposable iPhone 17 simulator
  (iOS 27.0 runtime): iOS simulator build succeeded, 8 Swift tests passed, and a live
  simulator-to-server synthetic v2 check passed (LIVE_SIM_PAIR_INGEST_PASS; invented walk
  fixture, NOT HealthKit). The connected simulator state was captured separately.
- The watchOS target compiles against the watchOS 27.0 Simulator SDK. No watchOS simulator
  runtime was installed, so it was not run. No paired Watch hardware, physical iPhone, real
  HealthKit samples/authorization, camera QR scanning or real Apple Health export was tested.
- Pairing links (repnotch://pair) open the normal verified pairing path. DEBUG builds also
  accept REPNOTCH_DEBUG_PAIR_LINK for repository live-simulator verification only.
- Read NATIVE.md (docs/repnotch/native.md in the repository) for protocol, security, exact
  evidence, reproduction commands and limitations before use.
TXT
(cd "$stage" && zip -qr "$dest/repnotch-native-source-experimental.zip" .)
rm -rf "$stage"

(
  cd "$dest"
  files="repnotch-walkthrough.zip repnotch-product-site.zip \
    repnotch-native-source-experimental.zip THIRD-PARTY-NOTICES.txt \
    repnotch-sbom.cdx.json LICENSE LICENSE-REPNOTCH OFL.txt"
  if [ -f repnotch-walkthrough-phase4.mp4 ]; then
    files="$files repnotch-walkthrough-phase4.mp4 repnotch-walkthrough-phase4.srt"
  fi
  # shellcheck disable=SC2086
  shasum -a 256 $files > SHA256SUMS
)
printf 'Review bundle in %s\n' "$dest"
