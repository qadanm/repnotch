import { readFileSync as read, writeFileSync as write } from 'node:fs';
const here = (path) => new URL(path, import.meta.url);
const asset = (name, mime) =>
  'data:' + mime + ';base64,' + read(here('../brand/' + name)).toString('base64');
const map = {
  '/*TOKENS*/': read(here('../brand/tokens.css'), 'utf8'),
  '/*CORE*/': read(here('../../lib/machines-decisions.mjs'), 'utf8').replaceAll(
    'export function',
    'function',
  ),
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
