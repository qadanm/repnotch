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
cpSync(assets, path.join(site, 'assets'), { recursive: true });

function files(dir) {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}
console.log(`Staged site: ${files(site).length} files (demo root + /about/ landing + assets)`);
