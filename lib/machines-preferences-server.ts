// Database adapter for MachinePreference. Server-only (imports Prisma).
import { db } from '@/lib/db';
import {
  defaultMachinePreferences,
  parseMachinePreferencesInput,
  preferencesFromRow,
  preferencesToRow,
  type MachinePlanPreferences,
} from '@/lib/machines-preferences';

export async function loadMachinePreferences(userId: string): Promise<MachinePlanPreferences> {
  const row = await db.machinePreference.findUnique({ where: { userId } });
  return row ? preferencesFromRow(row) : defaultMachinePreferences();
}

export async function saveMachinePreferences(
  userId: string,
  input: unknown,
): Promise<{ ok: true; preferences: MachinePlanPreferences } | { ok: false; reason: string }> {
  const parsed = parseMachinePreferencesInput(input);
  if (!parsed.ok) return parsed;
  const data = preferencesToRow(parsed.value);
  const row = await db.machinePreference.upsert({
    where: { userId },
    create: { userId, ...data },
    update: data,
  });
  return { ok: true, preferences: preferencesFromRow(row) };
}
