import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/public/repnotch/machines/manifest.json';
import { STATION_IDS, VARIANTS, machineKey } from '@/lib/machines';

const ROOT = path.join(__dirname, '..');
const ART_DIR = path.join(ROOT, 'public', 'repnotch', 'machines');

describe('original equipment identification diagrams', () => {
  it('maps every one of the 8 stations x 2 variants to an exact local file', () => {
    expect(manifest).toHaveLength(16);
    const expected = STATION_IDS.flatMap((station) =>
      VARIANTS.map((variant) => `${station}:${variant}`),
    ).sort();
    const mapped = manifest.map((item) => `${item.station}:${item.variant}`).sort();
    expect(mapped).toEqual(expected);
    for (const item of manifest) {
      expect(item.file).toBe(`${item.station}-${item.variant}.svg`);
      expect(item.license).toBe('CC0-1.0');
      expect(item.scope).toMatch(
        /Generic recognition only; no exercise motion, dimensions, or settings/,
      );
      const file = path.join(ART_DIR, item.file);
      expect(fs.existsSync(file), item.file).toBe(true);
      expect(fs.statSync(file).size).toBeGreaterThan(500);
      expect(machineKey(item.station as never, item.variant as never, '')).toBe(
        `${item.station}:${item.variant}:`,
      );
    }
    expect(fs.existsSync(path.join(ART_DIR, 'manifest.json'))).toBe(true);
  });

  it('contains only static, same-origin-safe SVG markup with no scripts or external references', () => {
    for (const item of manifest) {
      const svg = fs.readFileSync(path.join(ART_DIR, item.file), 'utf8');
      expect(svg.startsWith('<svg '), item.file).toBe(true);
      expect(svg).not.toMatch(/<script\b/i);
      expect(svg).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg).not.toMatch(/<foreignObject\b/i);
      expect(svg).not.toMatch(/javascript:/i);
      expect(svg).not.toMatch(/<image\b/i);
      expect(svg).not.toMatch(/\s(?:xlink:)?href\s*=\s*["']https?:/i);
      // xmlns is the only URL allowed (a namespace identifier, never fetched).
      const urls = svg.match(/https?:\/\/[^\s"'<>]+/g) ?? [];
      expect(urls.every((url) => url === 'http://www.w3.org/2000/svg')).toBe(true);
    }
  });

  it('never reintroduces removed upstream exercise frames', () => {
    expect(fs.existsSync(path.join(ROOT, 'public', 'exercise-media'))).toBe(false);
  });
});
