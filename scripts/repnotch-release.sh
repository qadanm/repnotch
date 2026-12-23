#!/usr/bin/env bash
# Stage the Phase 6 release assets locally. No network writes.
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

# 3. Recorded Phase 5 production walkthrough video (actual production build,
#    synthetic account; never presented as native or Watch hardware footage).
#    The historical Phase 4 video stays in the repository under repnotch/media.
if [ -f repnotch/media/repnotch-phase5-walkthrough.mp4 ]; then
  cp repnotch/media/repnotch-phase5-walkthrough.mp4 "$dest/repnotch-walkthrough-phase5.mp4"
  cp repnotch/media/repnotch-phase5-walkthrough.srt "$dest/repnotch-walkthrough-phase5.srt"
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
EXPERIMENTAL · UNSIGNED · SOURCE ONLY (v0.5.0-beta.1)
==============================================================
- The browser app and Apple Health export file import work fully without this companion.
- Source only: no signed app, no App Store build, no paid service. The watchOS target is
  read-only (no logging, no writer role); the web app remains the only workout writer.
- Protocol v2: bound server instance/account/device/epoch; Keychain credential; partitioned
  checksummed queue with corrupt/unsupported/export states; exact-receipt queue removal;
  durable owner reviews resolved in Settings -> Imports to review.
- Phase 5 safety changes: deep links open a host/account confirmation sheet instead of
  auto-pairing; default device labels are generic; Disconnect revokes the token but retains
  the inactive verified queue with a separate counted/confirmed Clear and raw export.
- Watch mirror lease protocol: server-allocated monotonic generation + random mirrorId,
  exact publish/stop fencing, ordered receiver state with persistent clear tombstones across
  restarts, last-updated/stale display, bounded user-initiated Refresh, and no silent lease
  revival. No Watch logging or mutation endpoint exists.
- Verified locally with Xcode 27.1 / iOS 27.1 SDK and watchOS 27.0 Simulator SDK builds.
  Simulator Swift test execution is documented in NATIVE.md; tests may be blocked when the
  local machine cannot safely boot a simulator. No watchOS simulator runtime was installed,
  and no paired Watch hardware, physical iPhone, real HealthKit samples/authorization,
  camera QR scanning or real Apple Health export was verified.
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
  if [ -f repnotch-walkthrough-phase5.mp4 ]; then
    files="$files repnotch-walkthrough-phase5.mp4 repnotch-walkthrough-phase5.srt"
  fi
  # shellcheck disable=SC2086
  shasum -a 256 $files > SHA256SUMS
)
printf 'Review bundle in %s\n' "$dest"
