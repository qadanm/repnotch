import { NextResponse } from 'next/server';
import { handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { requireNativeDevice } from '@/lib/native/pairing';
import { watchSnapshotJson } from '@/lib/native/watch-mirror-server';

// GET /api/native/watch/projection
// Bearer paired-device only, read-only. Returns the current sparse projection
// for this device (or null). The phone forwards it to the watch via WCSession;
// the watch never receives the bearer token. The snapshot remains visible for
// stale detection (the client hides countdowns once expiresAt has passed).
export async function GET(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:receipt:read');
    const row = await db.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
    if (row && row.userId !== device.userId) {
      return NextResponse.json(
        { snapshot: null },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    return NextResponse.json(
      { snapshot: row ? watchSnapshotJson(row) : null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/native/watch/projection
// Phone-initiated "Stop mirroring": clears this device's projection. The PWA
// remains the only workout writer; watch never sends workout mutations.
export async function DELETE(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:receipt:read');
    await db.nativeWatchMirror.deleteMany({
      where: { deviceId: device.id, userId: device.userId },
    });
    return NextResponse.json(
      { ok: true, snapshot: null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
