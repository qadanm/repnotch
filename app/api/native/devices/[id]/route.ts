import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { stopMirrorLease } from '@/lib/native/watch-mirror-server';

// DELETE /api/native/devices/[id]: revoke one paired native companion. Only the
// owner can revoke. The same user-row lock order as ingest guarantees a
// revoke commit is a barrier: any ingest already committed before it may stay,
// and nothing can mutate afterwards. Imported training records stay untouched.
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const { id } = await props.params;
    const revoked = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      const device = await tx.nativeDevice.findFirst({
        where: { id, userId, revokedAt: null },
        select: { id: true },
      });
      if (!device) throw new ApiError(404, 'Paired device not found.');
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${device.id} FOR UPDATE`;
      await stopMirrorLease(tx, device.id, new Date());
      await tx.nativeDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
      return true;
    });
    return NextResponse.json({ ok: true, revoked });
  } catch (err) {
    return handleApiError(err);
  }
}
