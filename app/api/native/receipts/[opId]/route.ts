import { NextResponse } from 'next/server';
import { ApiError, handleApiError } from '@/lib/api';
import { db } from '@/lib/db';
import { receiptJson, requireNativeDevice } from '@/lib/native/pairing';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /api/native/receipts/[opId]
// Bearer device token, read-only receipt scope. Returns only a receipt owned
// by this paired device; unknown or foreign operation IDs are 404 with no
// ownership detail.
export async function GET(req: Request, props: { params: Promise<{ opId: string }> }) {
  try {
    const device = await requireNativeDevice(req, 'health:receipt:read');
    const { opId } = await props.params;
    if (!UUID.test(opId)) throw new ApiError(400, 'Invalid operation ID.');
    const receipt = await db.nativeHealthReceipt.findFirst({
      where: { deviceId: device.id, operationId: opId.toLowerCase() },
      orderBy: { createdAt: 'desc' },
    });
    if (!receipt) throw new ApiError(404, 'Receipt not found.');
    return NextResponse.json({ receipt: receiptJson(receipt) });
  } catch (err) {
    return handleApiError(err);
  }
}
