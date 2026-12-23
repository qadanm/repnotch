import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { STATION_IDS, VARIANTS } from '@/lib/machines';
import manifest from '@/public/repnotch/machines/phase7/manifest.json';

describe('Phase 7 local artwork inventory', () => {
  it('has exact catalog coverage and no network dependencies', () => {
    const expected = [
      ...STATION_IDS.flatMap((s) => VARIANTS.map((v) => `${s}-${v}`)),
      'cardio-walk',
      'cardio-treadmill',
      'cardio-bike',
      'cardio-elliptical',
      'detail-pin-stack',
      'editorial-gym',
    ].sort();
    expect(manifest.map((r) => r.id).sort()).toEqual(expected);
    for (const r of manifest) {
      expect(r.file).toBe(r.id + '.webp');
      const bytes = fs.readFileSync(
        path.join(process.cwd(), 'public', 'repnotch', 'machines', 'phase7', r.file),
      );
      expect(bytes.byteLength).toBe(r.bytes);
      expect(bytes.subarray(0, 4).toString()).toBe('RIFF');
      expect(bytes.subarray(8, 12).toString()).toBe('WEBP');
      expect(createHash('sha256').update(bytes).digest('hex')).toBe(r.sha256);
      expect(bytes.byteLength).toBeLessThan(100_000);
    }
  });
});
