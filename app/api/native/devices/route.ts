import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { nativeDeviceView } from '@/lib/native/pairing';
import { stopAllUserMirrors } from '@/lib/native/watch-mirror-server';

// GET /api/native/devices: active paired native companions for the signed-in
// browser account. Only a 4-char token suffix is exposed, never a token/hash.
export async function GET() {
  try {
    const userId = await requireApiUserId();
    const devices = await db.nativeDevice.findMany({
      where: { userId, revokedAt: null },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        name: true,
        sourceId: true,
        tokenLast4: true,
        scopes: true,
        bodyMassOptIn: true,
        createdAt: true,
        lastUsedAt: true,
      },
    });
    return NextResponse.json({ devices: devices.map(nativeDeviceView) });
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/native/devices: revoke every paired device of this account.
export async function DELETE(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const result = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      await stopAllUserMirrors(tx, userId, new Date());
      return tx.nativeDevice.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    });
    return NextResponse.json({ ok: true, revoked: result.count });
  } catch (err) {
    return handleApiError(err);
  }
}
