// Release/version integrity gate for Repnotch.
//
// package.json, package-lock.json and the root lock package must agree. When
// RELEASE_TAG is set (CI on a tag, or a release job), the tag must be exactly
// "v" + that version so the published source, package metadata and release
// label can never drift apart (the Phase 2 beta.2 drift is the reason).
import fs from 'node:fs';

const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const lock = JSON.parse(fs.readFileSync('package-lock.json', 'utf8'));
const root = lock.packages?.[''] ?? {};
const versions = {
  'package.json': pkg.version,
  'package-lock.json': lock.version,
  'package-lock.json packages[""]': root.version,
};
const names = { 'package.json': pkg.name, 'package-lock.json': lock.name, 'lock root': root.name };
const distinct = new Set(Object.values(versions));
const problems = [];
if (distinct.size !== 1) problems.push(`version mismatch: ${JSON.stringify(versions)}`);
if (Object.values(names).some((name) => name !== 'repnotch')) {
  problems.push(`package name mismatch: ${JSON.stringify(names)}`);
}
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(pkg.version ?? '')) {
  problems.push(`invalid semver: ${pkg.version}`);
}
const tag = process.env.RELEASE_TAG?.trim();
if (tag && tag !== `v${pkg.version}`) {
  problems.push(`RELEASE_TAG ${tag} does not match package version v${pkg.version}`);
}
if (problems.length > 0) {
  for (const problem of problems) console.error(`version-check: ${problem}`);
  process.exit(1);
}
console.log(`version-check ok: ${pkg.name}@${pkg.version}` + (tag ? ` (tag ${tag})` : ''));
