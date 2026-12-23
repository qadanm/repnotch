// Server serialization and durable lease helpers for the ephemeral opt-in
// read-only Watch mirror projection. The NativeWatchMirror row is both the
// current lease and the monotonic generation fence; it is never deleted to
// clear a projection.
import { createHash } from 'node:crypto';
import type { NativeWatchMirror, Prisma } from '@/prisma/generated/client';

export const MIRROR_TTL_MS = 60_000;
export const MIRROR_MAX_REST_AHEAD_MS = 30 * 60_000;
export const MIRROR_MAX_REST_PAST_MS = 5 * 60_000;

type MirrorLike = Pick<
  NativeWatchMirror,
  | 'generation'
  | 'mirrorId'
  | 'ownerGeneration'
  | 'sessionId'
  | 'epoch'
  | 'seq'
  | 'payloadHash'
  | 'stoppedAt'
  | 'sentAt'
  | 'expiresAt'
  | 'mode'
  | 'done'
  | 'total'
  | 'station'
  | 'restEndsAt'
>;

export function watchSnapshotJson(row: MirrorLike) {
  if (row.generation < 1 || !row.mirrorId || row.seq < 1 || !row.payloadHash) {
    throw new Error('Mirror lease is missing its published fence.');
  }
  return {
    v: 1 as const,
    generation: row.generation,
    mirrorId: row.mirrorId,
    sessionId: row.sessionId,
    epoch: row.epoch,
    seq: row.seq,
    sentAt: row.sentAt.getTime(),
    expiresAt: row.expiresAt.getTime(),
    mode: row.mode as 'station' | 'rest' | 'review' | 'ended',
    done: row.done,
    total: row.total,
    station: row.station,
    restEndsAt: row.restEndsAt ? row.restEndsAt.getTime() : null,
  };
}

export interface MirrorFenceJson {
  generation: number;
  mirrorId: string | null;
  sessionId: string | null;
  epoch: number | null;
  ownerGeneration: number | null;
  active: boolean;
  stoppedAt: number | null;
  expiresAt: number | null;
  reason: 'none' | 'stopped' | 'expired' | 'unpublished' | 'fenced' | null;
}

export function watchFenceJson(
  row: MirrorLike | null | undefined,
  now = new Date(),
  fenced = false,
): MirrorFenceJson {
  if (!row) {
    return {
      generation: 0,
      mirrorId: null,
      sessionId: null,
      epoch: null,
      ownerGeneration: null,
      active: false,
      stoppedAt: null,
      expiresAt: null,
      reason: 'none',
    };
  }
  const active =
    !fenced &&
    row.stoppedAt === null &&
    row.expiresAt.getTime() > now.getTime() &&
    row.payloadHash !== null &&
    row.seq >= 1 &&
    row.generation >= 1 &&
    row.mirrorId !== null;
  const reason: MirrorFenceJson['reason'] = active
    ? null
    : row.stoppedAt
      ? 'stopped'
      : fenced
        ? 'fenced'
        : row.expiresAt.getTime() <= now.getTime()
          ? 'expired'
          : 'unpublished';
  return {
    generation: row.generation,
    mirrorId: row.mirrorId,
    sessionId: row.sessionId,
    epoch: row.epoch,
    ownerGeneration: row.ownerGeneration,
    active,
    stoppedAt: row.stoppedAt ? row.stoppedAt.getTime() : null,
    expiresAt: row.expiresAt.getTime(),
    reason,
  };
}

export function mirrorPayloadHash(payload: {
  mode: string;
  done: number;
  total: number;
  station: string;
  restEndsAt: number | null;
}): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        mode: payload.mode,
        done: payload.done,
        total: payload.total,
        station: payload.station,
        restEndsAt: payload.restEndsAt,
      }),
    )
    .digest('hex');
}

// Called under the owner + device lock. A stop persists the tombstone on the
// current row and never deletes the generation fence.
export async function stopMirrorLease(
  tx: Pick<Prisma.TransactionClient, 'nativeWatchMirror'>,
  deviceId: string,
  now = new Date(),
): Promise<number> {
  const result = await tx.nativeWatchMirror.updateMany({
    where: { deviceId, stoppedAt: null },
    data: { stoppedAt: now },
  });
  return result.count;
}

export async function stopAllUserMirrors(
  tx: Pick<Prisma.TransactionClient, 'nativeWatchMirror'>,
  userId: string,
  now = new Date(),
): Promise<number> {
  const result = await tx.nativeWatchMirror.updateMany({
    where: { userId, stoppedAt: null },
    data: { stoppedAt: now },
  });
  return result.count;
}

export function hasMirrorReadScope(scopes: readonly string[]): boolean {
  return scopes.includes('health:receipt:read');
}
