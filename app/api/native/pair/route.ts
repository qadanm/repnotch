import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody } from '@/lib/api';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import {
  NATIVE_SCOPES,
  clientIp,
  generateDeviceToken,
  hashChallenge,
  hashDeviceToken,
  hashPairingCode,
  nativeDeviceView,
  normalizePairingCode,
} from '@/lib/native/pairing';

const bodySchema = z
  .object({
    challenge: z.string().min(32).max(128).optional(),
    code: z.string().min(8).max(16).optional(),
    sourceId: z.string().uuid(),
    deviceName: z.string().trim().min(1).max(60).optional(),
    bodyMassOptIn: z.boolean().optional().default(false),
  })
  .refine((value) => Boolean(value.challenge) !== Boolean(value.code), {
    message: 'Provide exactly one of challenge or code.',
  });

// POST /api/native/pair
// Exchanges a browser-created one-time challenge (or manual short code) for a
// 32-byte device bearer token. No ambient cookie/JWT is accepted here. The
// challenge expires after 5 minutes and is consumed in the same transaction
// that creates or re-enables the device. Production native clients require
// verified HTTPS (loopback allowed only for simulator development); no CORS
// headers are returned because the companion calls this directly.
export async function POST(req: Request) {
  try {
    const rl = rateLimit(`native-pair-exchange:${clientIp(req)}`, 10, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        {
          error: `Too many pairing attempts. Retry in ${rl.retryAfterSec}s.`,
          retryAfterSec: rl.retryAfterSec,
        },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      );
    }
    const body = await parseJsonBody(req, bodySchema, { maxBytes: 8 * 1024 });
    const now = new Date();
    let challengeRow;
    if (body.challenge) {
      challengeRow = await db.nativePairingChallenge.findUnique({
        where: { challengeHash: hashChallenge(body.challenge) },
      });
    } else {
      const normalized = normalizePairingCode(body.code ?? '');
      if (!normalized) throw new ApiError(401, 'Invalid or expired pairing code.');
      challengeRow = await db.nativePairingChallenge.findUnique({
        where: { codeHash: hashPairingCode(normalized) },
      });
    }
    if (
      !challengeRow ||
      challengeRow.consumedAt ||
      challengeRow.expiresAt.getTime() <= now.getTime() ||
      challengeRow.attempts >= 5
    ) {
      throw new ApiError(401, 'Invalid or expired pairing code.');
    }

    const token = generateDeviceToken();
    const tokenHash = hashDeviceToken(token);
    const tokenLast4 = token.slice(-4);
    const deviceName = body.deviceName?.trim() || 'iPhone companion';

    const device = await db.$transaction(async (tx) => {
      const consumed = await tx.nativePairingChallenge.updateMany({
        where: {
          id: challengeRow!.id,
          consumedAt: null,
          expiresAt: { gt: now },
          attempts: { lt: 5 },
        },
        data: { consumedAt: now },
      });
      if (consumed.count !== 1) throw new ApiError(401, 'Invalid or expired pairing code.');

      const existing = await tx.nativeDevice.findUnique({
        where: { userId_sourceId: { userId: challengeRow!.userId, sourceId: body.sourceId } },
      });
      if (existing && !existing.revokedAt) {
        throw new ApiError(
          409,
          'This device source is already paired. Revoke it before pairing again.',
        );
      }
      if (existing) {
        return tx.nativeDevice.update({
          where: { id: existing.id },
          data: {
            name: deviceName,
            tokenHash,
            tokenLast4,
            scopes: [...NATIVE_SCOPES],
            bodyMassOptIn: body.bodyMassOptIn,
            revokedAt: null,
            lastUsedAt: null,
          },
        });
      }
      return tx.nativeDevice.create({
        data: {
          userId: challengeRow!.userId,
          name: deviceName,
          sourceId: body.sourceId,
          tokenHash,
          tokenLast4,
          scopes: [...NATIVE_SCOPES],
          bodyMassOptIn: body.bodyMassOptIn,
        },
      });
    });

    return NextResponse.json(
      {
        token,
        device: nativeDeviceView(device),
        scopes: [...NATIVE_SCOPES],
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
