import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(__dirname, '..');

describe('docker-compose.machine.yml', () => {
  const override = readFileSync(path.join(root, 'docker-compose.machine.yml'), 'utf8');
  const base = readFileSync(path.join(root, 'docker-compose.selfhost.yml'), 'utf8');

  it('overrides only the app service with a local build that never pulls GHCR', () => {
    expect(override).toMatch(/^services:\n  app:\n/m);
    expect(override).toMatch(/build:\n\s+context: \.\n\s+dockerfile: Dockerfile/);
    expect(override).toMatch(/image: gymcoach-machine:local/);
    expect(override).toMatch(/pull_policy: never/);
    expect(override).not.toMatch(/^\s+db:/m);
    expect(override).not.toMatch(/POSTGRES_PASSWORD|JWT_SECRET|volumes:/);
  });

  it('keeps the upstream self-host base unchanged and defaulting to loopback guidance', () => {
    expect(base).toContain('image: ghcr.io/gymcoach-app/gymcoach:latest');
    expect(base).toContain('postgres-data:/var/lib/postgresql/data');
    expect(base).toContain('${GYMCOACH_PORT:-3000}:3000');
    expect(override).toContain('GYMCOACH_PORT');
    expect(override).not.toMatch(/0\.0\.0\.0:/);
  });
});
