import { NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { rateLimit } from '@/lib/rate-limit';
import {
  NATIVE_SCOPES,
  clientIp,
  ensureAccountBinding,
  generateDeviceToken,
  getServerInstanceId,
  hashChallenge,
  hashDeviceToken,
  hashPairingCode,
  nativeDeviceView,
  normalizedOrigin,
  normalizePairingCode,
  pairingBindingResponse,
} from '@/lib/native/pairing';
import { stopMirrorLease } from '@/lib/native/watch-mirror-server';

const bodySchema = z
  .object({
    protocolVersion: z.number().int().optional(),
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
// scoped device bearer token. No ambient cookie/JWT is accepted here. The
// challenge expires after 5 minutes and is consumed in the same transaction
// that creates/rotates the device. v1 clients receive the original response
// shape; protocolVersion 2 also returns the verified server/account/device
// binding used for partitioned local storage. A v2 exchange for an already
// active source rotates the token/epoch under the same user+device lock.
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
    const protocolVersion = body.protocolVersion === 2 ? 2 : 1;
    const instanceId = await getServerInstanceId();
    const origin = normalizedOrigin(req);

    const result = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, challengeRow!.userId);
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

      const accountBinding = await ensureAccountBinding(tx, challengeRow!.userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: challengeRow!.userId },
        select: { displayName: true },
      });
      const accountLabel = user.displayName?.trim() || 'Repnotch account';
      const existing = await tx.nativeDevice.findUnique({
        where: { userId_sourceId: { userId: challengeRow!.userId, sourceId: body.sourceId } },
      });
      if (existing?.revokedAt === null && protocolVersion !== 2) {
        throw new ApiError(
          409,
          'This device source is already paired. Revoke it before pairing again.',
        );
      }
      let device;
      if (existing) {
        await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${existing.id} FOR UPDATE`;
        await stopMirrorLease(tx, existing.id, now);
        device = await tx.nativeDevice.update({
          where: { id: existing.id },
          data: {
            name: deviceName,
            tokenHash,
            tokenLast4,
            scopes: [...NATIVE_SCOPES],
            bodyMassOptIn: body.bodyMassOptIn,
            revokedAt: null,
            lastUsedAt: null,
            deviceId: existing.deviceId ?? randomUUID(),
            accountBinding,
            epoch: existing.epoch + 1,
          },
        });
      } else {
        device = await tx.nativeDevice.create({
          data: {
            userId: challengeRow!.userId,
            name: deviceName,
            sourceId: body.sourceId,
            tokenHash,
            tokenLast4,
            scopes: [...NATIVE_SCOPES],
            bodyMassOptIn: body.bodyMassOptIn,
            deviceId: randomUUID(),
            accountBinding,
            epoch: 1,
          },
        });
      }
      return { device, accountBinding, accountLabel };
    });

    const responseBody: Record<string, unknown> = {
      token,
      device: nativeDeviceView(result.device),
      scopes: [...NATIVE_SCOPES],
    };
    if (protocolVersion === 2) {
      responseBody.protocolVersion = 2;
      responseBody.accountLabel = result.accountLabel;
      responseBody.binding = pairingBindingResponse({
        origin,
        instanceId,
        accountBinding: result.accountBinding,
        deviceId: result.device.deviceId ?? result.device.id,
        epoch: result.device.epoch,
      });
    }
    return NextResponse.json(responseBody, { headers: { 'Cache-Control': 'no-store' } });
  } catch (err) {
    return handleApiError(err);
  }
}
