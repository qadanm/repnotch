#!/usr/bin/env bash
# Stage the static walkthrough release locally. No network writes.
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
dest=$(mktemp -d)
cp repnotch/showcase/index.html "$dest/"
cp LICENSE "$dest/"
cp LICENSE-REPNOTCH "$dest/"
cp LICENSES/SpaceGrotesk-OFL.txt "$dest/OFL.txt"
cp LICENSES/Third-Party-Notices.txt "$dest/THIRD-PARTY-NOTICES.txt"
cp LICENSES/Repnotch-SBOM.cdx.json "$dest/repnotch-sbom.cdx.json"
git rev-parse HEAD > "$dest/REVISION"
(
  cd "$dest"
  zip -q repnotch-walkthrough.zip index.html LICENSE LICENSE-REPNOTCH OFL.txt \
    THIRD-PARTY-NOTICES.txt repnotch-sbom.cdx.json REVISION
  shasum -a 256 repnotch-walkthrough.zip THIRD-PARTY-NOTICES.txt repnotch-sbom.cdx.json \
    LICENSE LICENSE-REPNOTCH OFL.txt > SHA256SUMS
)
printf 'Review bundle in %s\n' "$dest"
