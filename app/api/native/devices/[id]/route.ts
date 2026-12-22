import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';

// DELETE /api/native/devices/[id]: revoke one paired native companion. Only the
// owner can revoke; the training records it already imported stay untouched.
export async function DELETE(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const { id } = await props.params;
    const device = await db.nativeDevice.findFirst({
      where: { id, userId, revokedAt: null },
      select: { id: true },
    });
    if (!device) throw new ApiError(404, 'Paired device not found.');
    await db.nativeDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
