import { NextResponse } from 'next/server';
import { ApiError, handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { hashDeviceToken } from '@/lib/native/pairing';
import {
  hasMirrorReadScope,
  stopMirrorLease,
  watchFenceJson,
  watchSnapshotJson,
} from '@/lib/native/watch-mirror-server';

function noStoreJson(body: unknown) {
  return NextResponse.json(body, {
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

function projectionError(err: unknown) {
  const res = handleApiError(err);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

function bearerTokenHash(req: Request): string {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9_-]{32,128})$/.exec(header);
  if (!match) throw new ApiError(401, 'A valid paired-device token is required.');
  return hashDeviceToken(match[1]!);
}

// Revalidates the bearer token hash, revocation state, scope, device epoch and
// owner generation under the same user + device locks used by pairing,
// revocation, mirror start/publish/stop and backup restore.
async function withRecheckedDevice<T>(
  tokenHash: string,
  fn: (
    tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
    device: {
      id: string;
      userId: string;
      epoch: number;
      tokenHash: string;
      deviceId: string | null;
      accountBinding: string | null;
    },
    ownerGeneration: number,
    now: Date,
  ) => Promise<T>,
): Promise<T> {
  const candidate = await db.nativeDevice.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true },
  });
  if (!candidate) throw new ApiError(401, 'This paired device was revoked or is invalid.');
  return db.$transaction(async (tx) => {
    await lockMachineUser(tx, candidate.userId);
    await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${candidate.id} FOR UPDATE`;
    const device = await tx.nativeDevice.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        userId: true,
        epoch: true,
        tokenHash: true,
        deviceId: true,
        accountBinding: true,
        scopes: true,
        revokedAt: true,
      },
    });
    if (
      !device ||
      device.userId !== candidate.userId ||
      device.revokedAt !== null ||
      device.tokenHash !== tokenHash
    ) {
      throw new ApiError(401, 'This paired device was revoked or is invalid.');
    }
    if (!device.scopes.includes('health:receipt:read') || !hasMirrorReadScope(device.scopes)) {
      throw new ApiError(403, 'This device token lacks the mirror read scope.');
    }
    const user = await tx.user.findUnique({
      where: { id: device.userId },
      select: { ownerGeneration: true },
    });
    if (!user) throw new ApiError(401, 'This paired device was revoked or is invalid.');
    return fn(tx, device, user.ownerGeneration, new Date());
  });
}

// GET /api/native/watch/projection
// Bearer paired-device only, read-only, private no-store. Rechecks token,
// scope, epoch, owner generation and the active lease inside one transaction.
// Returns the sparse snapshot (or null) plus the durable generation fence so
// the phone can forward an ordered clear to the Watch without reviving an old
// lease. No raw Health data, weights, reps or bearer token reach the Watch.
export async function GET(req: Request) {
  try {
    const tokenHash = bearerTokenHash(req);
    const result = await withRecheckedDevice(
      tokenHash,
      async (tx, device, ownerGeneration, now) => {
        const row = await tx.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
        const valid =
          row !== null &&
          row.userId === device.userId &&
          row.ownerGeneration === ownerGeneration &&
          row.epoch === device.epoch &&
          row.stoppedAt === null &&
          row.expiresAt.getTime() > now.getTime() &&
          row.payloadHash !== null &&
          row.seq >= 1 &&
          row.generation >= 1 &&
          row.mirrorId !== null;
        const fenced = Boolean(
          row && (row.epoch !== device.epoch || row.ownerGeneration !== ownerGeneration),
        );
        return {
          snapshot: valid ? watchSnapshotJson(row) : null,
          fence: watchFenceJson(row, now, fenced),
          serverNow: now.getTime(),
        };
      },
    );
    void db.nativeDevice
      .update({ where: { tokenHash }, data: { lastUsedAt: new Date() } })
      .catch(() => {});
    return noStoreJson(result);
  } catch (err) {
    return projectionError(err);
  }
}

// DELETE /api/native/watch/projection
// Phone-initiated explicit "Stop mirroring" using the paired bearer. Rechecks
// the exact token/scope/epoch under lock, then persists the current lease's
// tombstone instead of deleting the fence. The Watch never sends mutations.
export async function DELETE(req: Request) {
  try {
    const tokenHash = bearerTokenHash(req);
    const result = await withRecheckedDevice(
      tokenHash,
      async (tx, device, _ownerGeneration, now) => {
        const stopped = await stopMirrorLease(tx, device.id, now);
        const row = await tx.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
        return {
          ok: true,
          stopped: stopped === 1,
          snapshot: null,
          fence: watchFenceJson(row, now),
        };
      },
    );
    return noStoreJson(result);
  } catch (err) {
    return projectionError(err);
  }
}
