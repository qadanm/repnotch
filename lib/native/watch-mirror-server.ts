// Server serialization for the ephemeral opt-in watch mirror projection.
import type { NativeWatchMirror } from '@/prisma/generated/client';

export function watchSnapshotJson(row: NativeWatchMirror) {
  return {
    v: 1 as const,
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
