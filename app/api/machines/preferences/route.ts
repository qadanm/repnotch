import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { loadMachinePreferences, saveMachinePreferences } from '@/lib/machines-preferences-server';

// GET /api/machines/preferences -> the signed-in account's plan/display prefs.
export async function GET(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    return NextResponse.json({ preferences: await loadMachinePreferences(userId) });
  } catch (err) {
    return handleApiError(err);
  }
}

// PUT /api/machines/preferences -> explicit Apply of the preferences form. The
// body is strictly validated; invalid values never overwrite a valid row.
export async function PUT(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const body = await parseJsonBody(req, z.object({ preferences: z.unknown() }), {
      maxBytes: 32 * 1024,
    });
    const result = await saveMachinePreferences(userId, body.preferences);
    if (!result.ok) throw new ApiError(400, result.reason);
    return NextResponse.json({ preferences: result.preferences });
  } catch (err) {
    return handleApiError(err);
  }
}
