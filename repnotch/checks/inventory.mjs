// Execute at the app repository root. stdout is sanitized metadata only.
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
const git = (...args) =>
  execFileSync('git', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim();
const read = (p) => readFileSync(p, 'utf8');
const paths = git('ls-files', '-z').split('\0').filter(Boolean);
const pkgs = Object.entries(JSON.parse(read('package-lock.json')).packages).filter(([k]) => k);
const counts = {},
  review = [],
  direct = JSON.parse(read('package.json')).dependencies ?? {};
for (const [path, v] of pkgs) {
  const name = path.split('node_modules/').at(-1);
  const id = v.license || 'MISSING';
  counts[id] = (counts[id] ?? 0) + 1;
  if (!/^(MIT|ISC|BSD-2-Clause|BSD-3-Clause|Apache-2.0|0BSD|MIT-0|Unlicense|CC0-1.0)$/.test(id))
    review.push({
      name,
      version: v.version,
      license: id,
      scope: v.dev ? 'dev' : v.optional ? 'optional' : 'runtime',
      direct: Object.hasOwn(direct, name),
    });
}
const frames = paths.filter((p) =>
  /^public\/exercise-media\/free-exercise-db\/.*\.(jpg|webp|jpeg|png|avif)$/i.test(p),
);
const sources = paths.filter(
  (p) =>
    /^(components|app|lib|messages|public|scripts|\.github)\//.test(p) &&
    /\.(tsx?|m?js|cjs|json|ya?ml)$/.test(p) &&
    !p.includes('test.') &&
    existsSync(p),
);
const productNames = sources.filter((p) => /\bGymCoach\b/.test(read(p)));
const report = {
  ref: git('rev-parse', 'HEAD'),
  packages: pkgs.length,
  counts,
  review,
  frames: frames.length,
  mediaPaths: frames,
  productNames,
  existingMachineFiles: sources.filter((p) => /machine[s-]?day|\/machines\//i.test(p)),
  workflows: paths.filter((p) => p.startsWith('.github/workflows/')),
};
console.log(JSON.stringify(report, null, 2));
