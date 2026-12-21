import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { bodyweightEntryInputSchema } from '@/lib/schemas/bodyweight';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { recordBodyweightEntry } from '@/lib/bodyweight-record';

// A tab rendered for another account sends x-account as a mismatch guard. The
// session cookie still decides ownership; this only refuses a stale tab.
function assertSameAccount(req: Request, userId: string): void {
  const account = req.headers.get('x-account');
  if (account !== null && account !== userId) {
    throw new ApiError(403, 'Account changed. Sign in again.');
  }
}

// GET /api/bodyweight: the user's bodyweight history, newest first.
export async function GET() {
  try {
    const userId = await requireApiUserId();
    const entries = await db.bodyweightEntry.findMany({
      where: { userId },
      orderBy: { measuredAt: 'desc' },
    });
    return NextResponse.json(entries);
  } catch (err) {
    return handleApiError(err);
  }
}

// POST /api/bodyweight: log a measurement. User.bodyweight (the current value
// the rest of the app reads) re-syncs to the newest entry in the same
// transaction; recordBodyweightEntry owns that rule for this route and MCP.
export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    assertSameAccount(req, userId);
    const data = await parseJsonBody(req, bodyweightEntryInputSchema);
    const { entry } = await recordBodyweightEntry(userId, data);
    return NextResponse.json(entry, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
