import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { loadMachineSnapshot } from '@/lib/machines-server';

const querySchema = z.object({
  gymId: z.string().min(1).max(64).optional(),
});

// GET /api/machines/snapshot?gymId=<id>
// Owner-only, private no-store snapshot of a frozen draft gym or the active gym.
// Used when an unfinished v2 draft belongs to a gym other than activeGymId
// after the user chose "Use for next workout" on Today.
export async function GET(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const url = new URL(req.url);
    const parsed = querySchema.safeParse({
      gymId: url.searchParams.get('gymId') ?? undefined,
    });
    if (!parsed.success) throw new ApiError(400, 'Invalid gym selection.');
    const gymId = parsed.data.gymId;
    if (gymId) {
      const owned = await db.gym.findFirst({
        where: { id: gymId, userId },
        select: { id: true },
      });
      if (!owned) throw new ApiError(403, 'Gym does not belong to this account.');
    }
    const snapshot = await loadMachineSnapshot(userId, Date.now(), db, gymId ?? null);
    return NextResponse.json(snapshot, {
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch (err) {
    const res = handleApiError(err);
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  }
}
