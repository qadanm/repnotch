// One guarded entry point for Today's direct Start and the tracker's plan
// screen. It creates exactly one account-scoped IndexedDB draft (or returns the
// existing one) with the same prefill rules as the tracker. No query parameter
// or prefetch can call it; only an explicit user action.
import {
  chosenMachineNumber,
  chosenVariant,
  newDraft,
  prefillEntry,
  machineSetupFor,
  previousFor,
  type MachineDraft,
} from '@/lib/machines-state';
import { newOperationId, startOrResumeDraft, hasSecureCrypto } from '@/lib/machines-store';
import { MachineStorageError } from '@/lib/machines-legacy';
import { STATION_IDS, type MachineSnapshot } from '@/lib/machines';
import type { MachineDraftRecord } from '@/lib/indexeddb';
import { newDraftWithPlan, type MachinePlanPreferences } from '@/lib/machines-preferences';
import { isSignedInAccount } from '@/lib/signed-in-account';
import { getMachineTabId } from '@/lib/machines-tab';

export type StartMachineResult =
  | { ok: true; record: MachineDraftRecord; created: boolean }
  | { ok: false; reason: 'insecure' | 'account' | 'storage' | 'unresolved' };

export function machineDraftPrefill(
  draft: MachineDraft,
  station: (typeof STATION_IDS)[number],
  snapshot: Pick<MachineSnapshot, 'setups' | 'previous'>,
) {
  const variant = chosenVariant(draft, station);
  const machineNumber = chosenMachineNumber(draft, station, variant);
  return prefillEntry(draft, station, variant, {
    setup: machineSetupFor(snapshot.setups, station, variant, machineNumber),
    previous: previousFor(snapshot.previous, station, variant, machineNumber),
  });
}

export function freshMachineDraft(
  snapshot: Pick<MachineSnapshot, 'setups' | 'previous'>,
  now: number,
  preferences?: MachinePlanPreferences,
): MachineDraft {
  const base = preferences
    ? newDraftWithPlan(newOperationId(), now, preferences)
    : newDraft(newOperationId(), now);
  const first = STATION_IDS[0]!;
  const entry = machineDraftPrefill(base, first, snapshot);
  return { ...base, entry, entryStation: first };
}

export async function startOrResumeMachineWorkout(
  userId: string,
  snapshot: Pick<MachineSnapshot, 'setups' | 'previous'>,
  preferences?: MachinePlanPreferences,
  now: number = Date.now(),
): Promise<StartMachineResult> {
  if (typeof window === 'undefined') return { ok: false, reason: 'storage' };
  if (!isSignedInAccount(userId)) return { ok: false, reason: 'account' };
  if (!hasSecureCrypto()) return { ok: false, reason: 'insecure' };
  try {
    const result = await startOrResumeDraft(
      userId,
      getMachineTabId(),
      freshMachineDraft(snapshot, now, preferences),
      now,
    );
    return { ok: true, record: result.record, created: result.created };
  } catch (err) {
    if (err instanceof MachineStorageError && err.code === 'unresolved-finish') {
      return { ok: false, reason: 'unresolved' };
    }
    return { ok: false, reason: 'storage' };
  }
}
