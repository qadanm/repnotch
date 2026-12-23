import type { Prisma } from '@/prisma/generated/client';
import { candidateOverlap } from '@/lib/machines-identity.mjs';
import { cardioFamilyForExerciseName, cardioFamilyOf } from '@/lib/phase6-contracts.mjs';

type Tx = Prisma.TransactionClient;

export type WalkSource = 'manual' | 'native' | 'import';
export type CardioFamily = 'walking' | 'cycling' | 'elliptical';

export function walkSourceOf(importKey: string | null | undefined): WalkSource {
  if (importKey?.startsWith('machines:')) return 'manual';
  if (importKey?.startsWith('native')) return 'native';
  return 'import';
}

export interface WalkCandidateInput {
  owner: string;
  id?: string;
  source: WalkSource;
  precision: 'date-only' | 'interval';
  localDate?: string | null;
  zone?: string | null;
  startedAt: number;
  completedAt: number;
  // Phase 6: optional cardio family; omitted keeps the Phase 5 walking scope.
  family?: CardioFamily;
  activity?: string | null;
}

export interface WalkOverlapRecord {
  sessionId: string;
  source: WalkSource;
  importKey: string | null;
  startedAt: number;
  completedAt: number;
  localDate: string | null;
  zone: string | null;
  precision: 'date-only' | 'interval';
  distanceM: number | null;
  durationSec: number | null;
  family?: CardioFamily;
  activity?: string | null;
  enteredDistance?: string | null;
  enteredDistanceUnit?: string | null;
}

const WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

function nearbyLocalDates(seeds: Array<string | null | undefined>): string[] {
  const dates = new Set<string>();
  for (const seed of seeds) {
    if (!seed || !/^\d{4}-\d{2}-\d{2}$/.test(seed)) continue;
    for (const delta of [-2, -1, 0, 1, 2]) {
      const parsed = new Date(`${seed}T12:00:00Z`);
      if (!Number.isFinite(parsed.getTime())) continue;
      parsed.setUTCDate(parsed.getUTCDate() + delta);
      dates.add(parsed.toISOString().slice(0, 10));
    }
  }
  return [...dates];
}

// Shared server overlap policy for every manual/native/import cardio path.
// Loads only this owner's cardio sets in a bounded window around the incoming
// event (plus nearby calendar dates for date-only rows), maps explicit or
// inherited exercise identity to a canonical family for comparison only, and
// applies the symmetric pure overlap rule. Generic running/other cardio with
// no supported family is never matched by guesswork.
export async function findCardioOverlap(
  tx: Pick<Tx, 'set'>,
  userId: string,
  input: WalkCandidateInput,
): Promise<WalkOverlapRecord | null> {
  const family = input.family ?? 'walking';
  const from = new Date(input.startedAt - WINDOW_MS);
  const to = new Date(input.completedAt + WINDOW_MS);
  const localDates = nearbyLocalDates([
    input.localDate,
    new Date(input.startedAt).toISOString().slice(0, 10),
    new Date(input.completedAt).toISOString().slice(0, 10),
  ]);
  const rows = await tx.set.findMany({
    where: {
      session: { userId, finishedAt: { not: null } },
      exercise: { category: 'CARDIO' },
      OR: [
        { completedAt: { gte: from, lte: to } },
        { session: { startedAt: { gte: from, lte: to } } },
        { session: { finishedAt: { gte: from, lte: to } } },
        ...(localDates.length > 0 ? [{ session: { localDate: { in: localDates } } }] : []),
      ],
    },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    take: 1000,
    select: {
      durationSec: true,
      completedAt: true,
      distanceM: true,
      cardioActivity: true,
      enteredDistance: true,
      enteredDistanceUnit: true,
      exercise: { select: { name: true } },
      session: {
        select: {
          id: true,
          startedAt: true,
          finishedAt: true,
          importKey: true,
          localDate: true,
          timeZone: true,
          datePrecision: true,
        },
      },
    },
  });
  const existing: WalkOverlapRecord[] = [];
  for (const row of rows) {
    const rowFamily = row.cardioActivity
      ? cardioFamilyOf(row.cardioActivity)
      : cardioFamilyForExerciseName(row.exercise.name);
    if (!rowFamily || rowFamily !== family) continue;
    if (rowFamily !== family) continue;
    const end =
      row.completedAt?.getTime() ??
      row.session.finishedAt?.getTime() ??
      row.session.startedAt.getTime();
    const start =
      typeof row.durationSec === 'number' && row.durationSec > 0
        ? end - row.durationSec * 1000
        : row.session.startedAt.getTime();
    const precision = row.session.datePrecision === 'date-only' ? 'date-only' : 'interval';
    existing.push({
      sessionId: row.session.id,
      source: walkSourceOf(row.session.importKey),
      importKey: row.session.importKey,
      startedAt: start,
      completedAt: end,
      localDate: row.session.localDate ?? null,
      zone: row.session.timeZone ?? null,
      precision,
      distanceM: row.distanceM ?? null,
      durationSec: row.durationSec ?? null,
      family: rowFamily,
      activity: row.cardioActivity ?? null,
      enteredDistance: row.enteredDistance ?? null,
      enteredDistanceUnit: row.enteredDistanceUnit ?? null,
    });
  }
  for (const row of existing) {
    if (row.sessionId === input.id) continue;
    if (row.family !== family) continue;
    const match = candidateOverlap(
      {
        owner: userId,
        id: input.id,
        kind: 'walk',
        source: input.source,
        precision: input.precision,
        localDate: input.localDate ?? null,
        zone: input.zone ?? null,
        startedAt: new Date(input.startedAt).toISOString(),
        completedAt: new Date(input.completedAt).toISOString(),
      },
      {
        owner: userId,
        id: row.sessionId,
        kind: 'walk',
        source: row.source,
        precision: row.precision,
        localDate: row.localDate,
        zone: row.zone,
        startedAt: new Date(row.startedAt).toISOString(),
        completedAt: new Date(row.completedAt).toISOString(),
      },
    );
    if (match) return row;
  }
  return null;
}

export async function findWalkOverlap(
  tx: Pick<Tx, 'set'>,
  userId: string,
  input: WalkCandidateInput,
): Promise<WalkOverlapRecord | null> {
  return findCardioOverlap(tx, userId, { ...input, family: 'walking' });
}
