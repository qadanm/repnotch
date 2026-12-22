import type { Prisma } from '@/prisma/generated/client';
import { candidateOverlap } from '@/lib/machines-identity.mjs';

type Tx = Prisma.TransactionClient;

export type WalkSource = 'manual' | 'native' | 'import';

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
}

export interface WalkOverlapRecord {
  sessionId: string;
  source: WalkSource;
  importKey: string | null;
  startedAt: number;
  completedAt: number;
  localDate: string | null;
  precision: 'date-only' | 'interval';
  distanceM: number | null;
  durationSec: number | null;
}

const WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

// Shared server overlap policy for every manual/native/import path. Loads only
// this owner's Walking sets in a bounded window around the incoming event,
// then applies the pure symmetric candidateOverlap rule. Imported XML/FIT
// activities keep their own duplicate pipeline; native ingest and manual v2
// walks both call this helper so manual-after-native and native-after-manual
// produce the same durable review.
export async function findWalkOverlap(
  tx: Pick<Tx, 'set'>,
  userId: string,
  input: WalkCandidateInput,
): Promise<WalkOverlapRecord | null> {
  const from = new Date(input.startedAt - WINDOW_MS);
  const to = new Date(input.completedAt + WINDOW_MS);
  const rows = await tx.set.findMany({
    where: {
      session: { userId, finishedAt: { not: null } },
      exercise: { name: 'Walking', category: 'CARDIO' },
      OR: [
        { completedAt: { gte: from, lte: to } },
        { session: { startedAt: { gte: from, lte: to } } },
        { session: { finishedAt: { gte: from, lte: to } } },
        {
          session: {
            localDate: {
              in: [
                input.localDate ?? '',
                addDays(input.localDate, -1),
                addDays(input.localDate, 1),
              ].filter(Boolean),
            },
          },
        },
      ],
    },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    take: 1000,
    select: {
      durationSec: true,
      completedAt: true,
      distanceM: true,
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
  const existing: WalkOverlapRecord[] = rows.map((row) => {
    const end =
      row.completedAt?.getTime() ??
      row.session.finishedAt?.getTime() ??
      row.session.startedAt.getTime();
    const start =
      typeof row.durationSec === 'number' && row.durationSec > 0
        ? end - row.durationSec * 1000
        : row.session.startedAt.getTime();
    const precision = row.session.datePrecision === 'date-only' ? 'date-only' : 'interval';
    return {
      sessionId: row.session.id,
      source: walkSourceOf(row.session.importKey),
      importKey: row.session.importKey,
      startedAt: start,
      completedAt: end,
      localDate: row.session.localDate ?? null,
      precision,
      distanceM: row.distanceM ?? null,
      durationSec: row.durationSec ?? null,
    };
  });
  for (const row of existing) {
    if (row.sessionId === input.id) continue;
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
        zone: null,
        startedAt: new Date(row.startedAt).toISOString(),
        completedAt: new Date(row.completedAt).toISOString(),
      },
    );
    if (match) return row;
  }
  return null;
}

function addDays(localDate: string | null | undefined, delta: number): string {
  if (!localDate) return '';
  const date = new Date(`${localDate}T12:00:00Z`);
  if (!Number.isFinite(date.getTime())) return '';
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
