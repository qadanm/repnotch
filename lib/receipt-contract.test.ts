import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { normalizeCardio } from '@/lib/phase6-contracts.mjs';
import { fingerprint as serverFingerprint } from '@/lib/phase6-server.mjs';
import { fingerprintMachineInput } from '@/lib/machines-server';
import { buildCardioOperationBody } from '@/lib/machines-sync';
import { operationReceiptContract, sha256Hex } from './receipt-contract.mjs';

function serverHash(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

describe('Phase 7 receipt contract parity', () => {
  it('derives the exact server digest for a v3 cardio outbox body', async () => {
    const id = '11111111-2222-4333-8444-555555555555';
    const { opId, body } = buildCardioOperationBody({
      id,
      activity: 'treadmill',
      durationSec: 900,
      distance: { value: 0.6, unit: 'mi' },
      localDate: '2026-12-22',
      timeZone: 'America/Los_Angeles',
      details: { speedKmh: 10, inclinePct: 2 },
      generation: 2,
    });
    const contract = operationReceiptContract({ kind: 'cardio', body });
    expect(contract.ok).toBe(true);
    if (!contract.ok) return;
    expect(contract.generation).toBe(2);
    expect(contract.legacy).toBe(false);
    const parsed = JSON.parse(body);
    const { id: rawId, ...rest } = parsed;
    const serverNormalized = normalizeCardio(
      { ...rest, opId: rawId },
      { now: new Date(), ownsGym: () => true },
    );
    expect(serverHash(contract.canonicalText!)).toBe(serverFingerprint(serverNormalized));
    await expect(sha256Hex(contract.canonicalText!)).resolves.toBe(
      serverFingerprint(serverNormalized),
    );
    expect(opId).toBe(id);
  });

  it('derives the exact server digest for v2 lift and walk bodies', async () => {
    const liftBody = JSON.stringify({
      version: 2,
      kind: 'lift',
      id: '22222222-3333-4444-8555-666666666666',
      gymId: 'gym-1',
      generation: 3,
      sets: [
        {
          station: 'leg-press',
          variant: 'standard',
          machineNumber: ' 2 ',
          lb: 50,
          reps: 12,
          easy: true,
          effort: true,
          equipmentId: 'equip-1',
          equipmentLabel: 'Near window',
          load: { value: '50', unit: 'lb' },
          at: 1000,
        },
      ],
    });
    const lift = operationReceiptContract({ kind: 'lift', body: liftBody });
    expect(lift.ok).toBe(true);
    if (!lift.ok) return;
    expect(lift.generation).toBe(3);
    const serverLift = {
      kind: 'lift' as const,
      id: '22222222-3333-4444-8555-666666666666',
      version: 2 as const,
      gymId: 'gym-1',
      generation: 3,
      sets: [
        {
          station: 'leg-press' as const,
          variant: 'standard' as const,
          machineNumber: '2',
          lb: 50,
          reps: 12,
          easy: true,
          effort: true,
          equipmentId: 'equip-1',
          equipmentLabel: 'Near window',
          load: { value: '50', unit: 'lb' as const },
          at: 1000,
        },
      ],
    };
    expect(serverHash(lift.canonicalText!)).toBe(fingerprintMachineInput(serverLift));

    const walkBody = JSON.stringify({
      version: 2,
      kind: 'walk',
      id: '33333333-4444-4555-8666-777777777777',
      generation: 1,
      miles: 0.5,
      minutes: 10,
      at: Date.parse('2026-12-22T18:00:00Z'),
      localDate: '2026-12-22',
      timeZone: 'America/Los_Angeles',
      datePrecision: 'interval',
    });
    const walk = operationReceiptContract({ kind: 'walk', body: walkBody });
    expect(walk.ok).toBe(true);
    if (!walk.ok) return;
    expect(serverHash(walk.canonicalText!)).toBe(
      fingerprintMachineInput({
        version: 2,
        kind: 'walk',
        id: '33333333-4444-4555-8666-777777777777',
        miles: 0.5,
        minutes: 10,
        at: Date.parse('2026-12-22T18:00:00Z'),
        generation: 1,
        localDate: '2026-12-22',
        timeZone: 'America/Los_Angeles',
        datePrecision: 'interval',
      }),
    );
  });

  it('marks legacy v1 and invalid bodies as unverified rather than guessing a digest', () => {
    const v1 = operationReceiptContract({
      kind: 'walk',
      body: JSON.stringify({ kind: 'walk', id: 'op', miles: 1, minutes: 20 }),
    });
    expect(v1).toMatchObject({ ok: true, legacy: true, generation: null, canonicalText: null });
    const v1Lift = operationReceiptContract({
      kind: 'lift',
      body: JSON.stringify({ kind: 'lift', id: 'op', sets: [] }),
    });
    expect(v1Lift).toMatchObject({ ok: true, legacy: true, canonicalText: null });
    const bad = operationReceiptContract({ kind: 'cardio', body: '{"kind":"cardio"}' });
    expect(bad.ok).toBe(false);
    const malformed = operationReceiptContract({ kind: 'lift', body: '{' });
    expect(malformed.ok).toBe(false);
  });
});
