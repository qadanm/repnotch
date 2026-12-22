import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';

const querySchema = z.object({ opId: z.string().uuid() });

// GET /api/machines/receipt?opId=<uuid>
//
// Authenticated receipt lookup for an ambiguous Machine Day finish: the client
// may have lost the response after the server committed. It returns only a
// receipt owned by the signed-in account (importKey "machines:<opId>"),
// including the stable operation ID, session id and creation fingerprint. It
// never creates or mutates a session. A missing or foreign operation is simply
// "not-found"; ownership is never disclosed.
export async function GET(req: Request) {
  try {
    const userId = await requireApiUserId();
    const url = new URL(req.url);
    const parsed = querySchema.safeParse({ opId: url.searchParams.get('opId') });
    if (!parsed.success) throw new ApiError(400, 'Invalid operation ID.');
    const opId = parsed.data.opId.toLowerCase();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const session = await db.session.findUnique({
      where: { userId_importKey: { userId, importKey: `machines:${opId}` } },
      select: { id: true, importKey: true, importFingerprint: true },
    });
    if (!session) {
      return NextResponse.json({ status: 'not-found', opId });
    }
    return NextResponse.json({
      status: 'confirmed',
      opId,
      sessionId: session.id,
      fingerprint: session.importFingerprint,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
