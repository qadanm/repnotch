import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import manifest from '@/data/exercise-media.json';
import { exerciseMediaCoverage, getExerciseMedia } from './exercise-media';

const ROOT = path.join(__dirname, '..');

describe('removed upstream exercise media', () => {
  it('ships no shared exercise frames and resolves none for any exercise', () => {
    expect(fs.existsSync(path.join(ROOT, 'public', 'exercise-media'))).toBe(false);
    expect(getExerciseMedia('Barbell bench press')).toBeNull();
    expect(getExerciseMedia('Leg press')).toBeNull();
    expect(getExerciseMedia('A future custom movement')).toBeNull();
    const names = ['Barbell bench press', 'Leg press', 'Seated row'];
    expect(exerciseMediaCoverage(names)).toEqual({ covered: [], missing: names });
  });

  it('keeps a complete removal manifest with digests and provenance fields', () => {
    const assets = manifest.assets as Array<Record<string, unknown>>;
    expect(manifest.status).toBe('removed');
    expect(manifest.groups).toEqual([]);
    expect(assets).toHaveLength(164);
    expect(manifest.summary.removedImageFrames).toBe(164);
    for (const asset of assets) {
      expect(asset.assetId).toMatch(/^free-exercise-db:.+:[01]$/);
      expect(asset.source).toBe('https://github.com/yuhonas/free-exercise-db');
      expect(asset.owner).toBe('unresolved');
      expect(asset.license).toBe('unresolved');
      expect(String(asset.scope)).toContain('removed');
      expect(String(asset.evidence)).toContain('issues/13');
      expect(asset.digest).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(asset.reviewedAt).toBe('2026-12-21');
      expect(fs.existsSync(path.join(ROOT, 'public', String(asset.path)))).toBe(false);
    }
    const paths = new Set(assets.map((asset) => asset.path));
    expect(paths.size).toBe(assets.length);
  });

  it('removes the vendoring script so the frames cannot be synced back in', () => {
    expect(fs.existsSync(path.join(ROOT, 'scripts', 'sync-exercise-media.mjs'))).toBe(false);
  });
});
