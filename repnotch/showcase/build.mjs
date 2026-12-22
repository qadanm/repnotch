import { readFileSync as read, writeFileSync as write } from 'node:fs';
import path from 'node:path';
const here = (p) => new URL(p, import.meta.url);
const root = path.dirname(new URL(import.meta.url).pathname);
const asset = (name, mime) =>
  'data:' + mime + ';base64,' + read(here('../brand/' + name)).toString('base64');
const manifest = JSON.parse(
  read(new URL('../../public/repnotch/machines/manifest.json', import.meta.url), 'utf8'),
);
const art = Object.fromEntries(
  manifest.map((item) => [
    `${item.station}-${item.variant}`,
    'data:image/svg+xml;base64,' +
      read(new URL(`../../public/repnotch/machines/${item.file}`, import.meta.url)).toString(
        'base64',
      ),
  ]),
);
const map = {
  '/*TOKENS*/': read(here('../brand/tokens.css'), 'utf8'),
  '/*CORE*/': read(here('../../lib/machines-decisions.mjs'), 'utf8').replaceAll(
    'export function',
    'function',
  ),
  '/*MACHINE_ART*/': JSON.stringify(art),
  FONTURL: asset('SpaceGrotesk_700Bold.ttf', 'font/ttf'),
  HEROURL: asset('selector.png', 'image/png'),
  PAPERLOGO: asset('repnotch-paper.svg', 'image/svg+xml'),
  INKLOGO: asset('repnotch-ink.svg', 'image/svg+xml'),
};
let html = read(here('template.html'), 'utf8');
for (const [k, v] of Object.entries(map)) html = html.replaceAll(k, () => v);
write(
  here('index.html'),
  html.replace(
    '</html>',
    '<!-- ' + read(here('../brand/OFL.txt'), 'utf8').replaceAll('--', '–') + ' -->\n</html>',
  ),
);
