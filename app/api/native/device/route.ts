import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { requireNativeDevice } from '@/lib/native/pairing';

// DELETE /api/native/device
// The paired companion can revoke its own token (e.g. Disconnect on the
// phone) using the bearer token itself. Server records stay untouched.
export async function DELETE(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:import');
    await db.nativeDevice.update({ where: { id: device.id }, data: { revokedAt: new Date() } });
    return NextResponse.json({ ok: true, revoked: true });
  } catch (err) {
    return handleApiError(err);
  }
}
