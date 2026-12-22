import { NextResponse } from 'next/server';
import { ApiError, handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import {
  getServerInstanceId,
  normalizedOrigin,
  pairingBindingResponse,
  requireNativeDevice,
} from '@/lib/native/pairing';

// GET /api/native/connection
// Verified binding handshake for the paired companion. Bearer token only (no
// cookie), no-store; returns the server instance, account pseudonym and device
// epoch so the client can confirm it is talking to the same partition before
// uploading anything. A fresh database or revoked/rotated token fails here.
export async function GET(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:receipt:read');
    if (!device.accountBinding || !device.deviceId) {
      throw new ApiError(
        403,
        'This device was paired with the legacy protocol. Pair again from Settings.',
      );
    }
    const [instanceId, user] = await Promise.all([
      getServerInstanceId(),
      db.user.findUnique({ where: { id: device.userId }, select: { displayName: true } }),
    ]);
    return NextResponse.json(
      {
        protocolVersion: 2,
        accountLabel: user?.displayName?.trim() || 'Repnotch account',
        scopes: device.scopes,
        binding: pairingBindingResponse({
          origin: normalizedOrigin(req),
          instanceId,
          accountBinding: device.accountBinding,
          deviceId: device.deviceId,
          epoch: device.epoch,
        }),
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
