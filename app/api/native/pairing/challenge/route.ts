import { NextResponse } from 'next/server';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import {
  PAIRING_TTL_MS,
  generatePairingChallenge,
  hashChallenge,
  hashPairingCode,
} from '@/lib/native/pairing';

// POST /api/native/pairing/challenge
// Authenticated browser creates a short-lived, one-time high-entropy challenge
// plus an 8-character manual code. The raw values are returned once and only
// their hashes are stored. Never log this response.
export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const rl = rateLimit(`native-pair-challenge:${userId}`, 10, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        {
          error: `Too many pairing attempts. Retry in ${rl.retryAfterSec}s.`,
          retryAfterSec: rl.retryAfterSec,
        },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      );
    }
    const now = new Date();
    // Best-effort cleanup of old, long-expired challenges for this account.
    await db.nativePairingChallenge
      .deleteMany({ where: { userId, expiresAt: { lt: new Date(now.getTime() - 60 * 60_000) } } })
      .catch(() => {});
    const { challenge, code } = generatePairingChallenge();
    const expiresAt = new Date(now.getTime() + PAIRING_TTL_MS);
    await db.nativePairingChallenge.create({
      data: {
        userId,
        challengeHash: hashChallenge(challenge),
        codeHash: hashPairingCode(code),
        expiresAt,
      },
    });
    return NextResponse.json(
      {
        challenge,
        code,
        expiresAt: expiresAt.toISOString(),
        scopes: ['health:import', 'health:receipt:read'],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
