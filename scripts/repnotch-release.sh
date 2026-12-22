#!/usr/bin/env bash
# Stage the Phase 3 release assets locally. No network writes.
# Usage (from a clean checkout): bash scripts/repnotch-release.sh
set -eu
test -z "$(git status --porcelain)" || { echo 'Review uncommitted files first'; exit 1; }
test -f repnotch/showcase/build.mjs
node scripts/repnotch-version-check.mjs
node --test repnotch/engineering/decisions.test.mjs
node --test repnotch/engineering/read-model.test.mjs
node --test native/contract.test.mjs
node repnotch/showcase/build.mjs
node repnotch/checks/walkthrough.mjs
node repnotch/checks/build-site.mjs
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

# 3. Optional experimental native iOS companion source (no signed build, no
#    Watch target, no physical-device claim). Clearly labelled in the archive.
stage="$dest/native-stage"
mkdir -p "$stage/RepnotchCompanion"
cp -R native/ios/RepnotchCompanion/Sources native/ios/RepnotchCompanion/Tests \
  native/ios/RepnotchCompanion/Resources native/ios/RepnotchCompanion/project.yml \
  native/ios/RepnotchCompanion/RepnotchCompanion.xcodeproj "$stage/RepnotchCompanion/"
cp native/README.md native/contract.mjs native/contract.test.mjs native/events.fixture.json \
  native/health-events.schema.json "$stage/"
cp docs/repnotch/native.md "$stage/NATIVE.md"
cat > "$stage/README-EXPERIMENTAL.txt" <<'TXT'
Repnotch native iOS Health companion source — EXPERIMENTAL, UNSIGNED, SOURCE ONLY
=============================================================================
- The browser app and Apple Health export file import work fully without this companion.
- This archive is source only: no signed app, no App Store build, no paid service.
- Simulator build and 6 Swift contract/local-store tests passed with Xcode 27.1 /
  iOS 27 SDK on a disposable iPhone 17 simulator. No physical iPhone test, real
  HealthKit data, camera QR scan or live simulator-to-server pairing was performed.
- No watchOS companion is included: a Watch writer would require a proven
  server-authoritative single-writer ownership protocol that is not implemented.
- Read NATIVE.md (docs/repnotch/native.md in the repository) for protocol,
  security, exact evidence, reproduction commands and limitations before use.
TXT
(cd "$stage" && zip -qr "$dest/repnotch-native-source-experimental.zip" .)
rm -rf "$stage"

(
  cd "$dest"
  shasum -a 256 repnotch-walkthrough.zip repnotch-product-site.zip \
    repnotch-native-source-experimental.zip THIRD-PARTY-NOTICES.txt \
    repnotch-sbom.cdx.json LICENSE LICENSE-REPNOTCH OFL.txt > SHA256SUMS
)
printf 'Review bundle in %s\n' "$dest"
