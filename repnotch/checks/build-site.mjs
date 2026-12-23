// Stage the deterministic static Pages artifact:
//   site/index.html        existing interactive synthetic demo (root preserved)
//   site/about/index.html  product landing
//   site/assets/...        local brand, editorial image, exact production screenshots
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const site = path.join(root, 'site');
const demo = path.join(root, 'repnotch', 'showcase', 'index.html');
const about = path.join(root, 'repnotch', 'site', 'about');
const assets = path.join(root, 'repnotch', 'site', 'assets');
for (const required of [demo, about, assets]) {
  if (!existsSync(required))
    throw new Error(`Missing site input: ${path.relative(root, required)}`);
}
rmSync(site, { recursive: true, force: true });
mkdirSync(path.join(site, 'about'), { recursive: true });
copyFileSync(demo, path.join(site, 'index.html'));
cpSync(about, path.join(site, 'about'), { recursive: true });
// Use the same share card as the README and the original production captures.
// Stage only the gallery selected by the landing page, leaving archived images in git.
cpSync(assets, path.join(site, 'assets'), {
  recursive: true,
  filter: (source) => source !== path.join(assets, 'screenshots'),
});
copyFileSync(
  path.join(root, 'repnotch/brand/open-graph.png'),
  path.join(site, 'assets/brand/open-graph.png'),
);
const landing = readFileSync(path.join(about, 'index.html'), 'utf8');
for (const [kind, source, pattern] of [
  ['screenshots', 'docs/repnotch/screenshots', /src="\.\.\/assets\/screenshots\/([\w-]+\.png)"/g],
  [
    'equipment',
    'public/repnotch/machines/phase7',
    /src="\.\.\/assets\/equipment\/([\w-]+\.webp)"/g,
  ],
]) {
  const destination = path.join(site, 'assets', kind);
  mkdirSync(destination, { recursive: true });
  for (const file of new Set([...landing.matchAll(pattern)].map((match) => match[1]))) {
    copyFileSync(path.join(root, source, file), path.join(destination, file));
  }
}

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}
console.log(`Staged site: ${files(site).length} files (demo root + /about/ landing + assets)`);
