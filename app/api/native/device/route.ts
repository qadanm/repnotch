import { NextResponse } from 'next/server';
import { ApiError, handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { requireNativeDevice } from '@/lib/native/pairing';
import { stopMirrorLease } from '@/lib/native/watch-mirror-server';

// DELETE /api/native/device
// The paired companion can revoke its own token (e.g. Disconnect on the
// phone) using the bearer token itself. Rechecks the exact token hash/epoch
// under the user+device lock before marking it revoked.
export async function DELETE(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:import');
    await db.$transaction(async (tx) => {
      await lockMachineUser(tx, device.userId);
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${device.id} FOR UPDATE`;
      const active = await tx.nativeDevice.findUnique({
        where: { id: device.id },
        select: { tokenHash: true, epoch: true, revokedAt: true },
      });
      if (
        !active ||
        active.revokedAt ||
        active.tokenHash !== device.tokenHash ||
        active.epoch !== device.epoch
      ) {
        throw new ApiError(401, 'This paired device was revoked or rotated.');
      }
      await stopMirrorLease(tx, device.id, new Date());
      await tx.nativeDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    });
    return NextResponse.json({ ok: true, revoked: true });
  } catch (err) {
    return handleApiError(err);
  }
}
