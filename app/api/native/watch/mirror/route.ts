import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { rateLimit } from '@/lib/rate-limit';
import { validateMirror } from '@/lib/machines-watch-mirror.mjs';
import { watchSnapshotJson } from '@/lib/native/watch-mirror-server';

const bodySchema = z.object({
  deviceId: z.string().min(1).max(80),
  disabled: z.boolean().optional(),
  sessionId: z.string().min(1).max(80).optional(),
  epoch: z.number().int().min(1).max(1_000_000).optional(),
  seq: z.number().int().min(0).max(1_000_000_000).optional(),
  mode: z.enum(['station', 'rest', 'review', 'ended']).optional(),
  done: z.number().int().min(0).max(16).optional(),
  total: z.number().int().min(1).max(16).optional(),
  station: z.string().max(120).optional(),
  restEndsAt: z.number().finite().nullable().optional(),
});

const MIRROR_TTL_MS = 60_000;

// POST /api/native/watch/mirror
// Owner browser sets or clears the short-lived read-only watch projection for
// one paired device. Same-origin session cookie + x-account only; no token is
// sent to the watch. Snapshots are validated against the shared pure contract,
// carry no weights/reps/health values, expire in 60s, and must strictly advance
// seq within a session/epoch. Older or foreign updates are rejected.
export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const body = await parseJsonBody(req, bodySchema, { maxBytes: 8 * 1024 });
    const rl = rateLimit(`watch-mirror:${userId}:${body.deviceId}`, 120, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: `Too many mirror updates. Retry in ${rl.retryAfterSec}s.` },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      );
    }
    const now = new Date();
    const outcome = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${body.deviceId} FOR UPDATE`;
      const device = await tx.nativeDevice.findFirst({
        where: { id: body.deviceId, userId, revokedAt: null },
        select: { id: true, scopes: true },
      });
      if (!device) throw new ApiError(404, 'Paired device not found.');
      if (!device.scopes.includes('health:receipt:read')) {
        throw new ApiError(403, 'This device lacks the mirror read scope.');
      }
      if (body.disabled) {
        await tx.nativeWatchMirror.deleteMany({ where: { deviceId: device.id, userId } });
        return { snapshot: null as ReturnType<typeof watchSnapshotJson> | null, conflict: null };
      }
      if (
        !body.sessionId ||
        body.epoch === undefined ||
        body.seq === undefined ||
        !body.mode ||
        body.done === undefined ||
        body.total === undefined ||
        body.station === undefined ||
        body.restEndsAt === undefined
      ) {
        throw new ApiError(400, 'Incomplete watch projection.');
      }
      const sentAt = now.getTime();
      const snapshot = {
        v: 1 as const,
        sessionId: body.sessionId,
        epoch: body.epoch,
        seq: body.seq,
        sentAt,
        expiresAt: sentAt + MIRROR_TTL_MS,
        mode: body.mode,
        done: body.done,
        total: body.total,
        station: body.station,
        restEndsAt: body.restEndsAt,
      };
      if (!validateMirror(snapshot)) throw new ApiError(400, 'Invalid watch projection.');
      const existing = await tx.nativeWatchMirror.findUnique({
        where: { deviceId: device.id },
      });
      if (
        existing &&
        existing.sessionId === snapshot.sessionId &&
        (snapshot.epoch < existing.epoch ||
          (snapshot.epoch === existing.epoch && snapshot.seq <= existing.seq))
      ) {
        return { snapshot: null, conflict: watchSnapshotJson(existing) };
      }
      const row = await tx.nativeWatchMirror.upsert({
        where: { deviceId: device.id },
        create: {
          userId,
          deviceId: device.id,
          sessionId: snapshot.sessionId,
          epoch: snapshot.epoch,
          seq: snapshot.seq,
          mode: snapshot.mode,
          done: snapshot.done,
          total: snapshot.total,
          station: snapshot.station,
          restEndsAt: snapshot.restEndsAt === null ? null : new Date(snapshot.restEndsAt),
          sentAt: new Date(sentAt),
          expiresAt: new Date(snapshot.expiresAt),
        },
        update: {
          userId,
          sessionId: snapshot.sessionId,
          epoch: snapshot.epoch,
          seq: snapshot.seq,
          mode: snapshot.mode,
          done: snapshot.done,
          total: snapshot.total,
          station: snapshot.station,
          restEndsAt: snapshot.restEndsAt === null ? null : new Date(snapshot.restEndsAt),
          sentAt: new Date(sentAt),
          expiresAt: new Date(snapshot.expiresAt),
        },
      });
      return { snapshot: watchSnapshotJson(row), conflict: null };
    });
    if (outcome.conflict) {
      return NextResponse.json(
        {
          error: 'Stale mirror revision. A newer projection already exists for this session.',
          snapshot: outcome.conflict,
        },
        { status: 409, headers: { 'Cache-Control': 'private, no-store' } },
      );
    }
    return NextResponse.json(
      { snapshot: outcome.snapshot },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/native/watch/mirror?deviceId=...
// Owner browser explicit disable/end clears the projection immediately.
export async function DELETE(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const deviceId = new URL(req.url).searchParams.get('deviceId');
    if (!deviceId) throw new ApiError(400, 'deviceId is required.');
    await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      const device = await tx.nativeDevice.findFirst({
        where: { id: deviceId, userId },
        select: { id: true },
      });
      if (!device) throw new ApiError(404, 'Paired device not found.');
      await tx.nativeWatchMirror.deleteMany({ where: { deviceId: device.id, userId } });
    });
    return NextResponse.json(
      { ok: true, snapshot: null },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
