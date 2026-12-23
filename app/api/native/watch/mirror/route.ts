import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { ApiError, handleApiError, readJsonWithCap, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { rateLimit } from '@/lib/rate-limit';
import { validateMirror } from '@/lib/machines-watch-mirror.mjs';
import {
  MIRROR_MAX_REST_AHEAD_MS,
  MIRROR_MAX_REST_PAST_MS,
  MIRROR_TTL_MS,
  hasMirrorReadScope,
  mirrorPayloadHash,
  stopMirrorLease,
  watchFenceJson,
  watchSnapshotJson,
} from '@/lib/native/watch-mirror-server';

const MAX_BODY_BYTES = 8 * 1024;

const deviceIdSchema = z.string().min(1).max(80);

const startSchema = z.object({
  action: z.literal('start'),
  deviceId: deviceIdSchema,
  // The browser allocates the draft UUID at Start. The server refuses to open
  // a mirror lease for a workout that already finished on this account.
  sessionId: z.string().uuid(),
  total: z.number().int().min(1).max(16).default(16),
});

const publishSchema = z.object({
  action: z.literal('publish'),
  deviceId: deviceIdSchema,
  mirrorId: z.string().min(1).max(120),
  generation: z.number().int().min(1).max(1_000_000_000),
  sessionId: z.string().min(1).max(80),
  epoch: z.number().int().min(1).max(1_000_000),
  seq: z.number().int().min(1).max(1_000_000_000),
  mode: z.enum(['station', 'rest', 'review', 'ended']),
  done: z.number().int().min(0).max(16),
  total: z.number().int().min(1).max(16),
  station: z.string().max(120),
  restEndsAt: z.number().finite().nullable(),
});

const stopSchema = z.object({
  action: z.literal('stop'),
  deviceId: deviceIdSchema,
  mirrorId: z.string().min(1).max(120),
  generation: z.number().int().min(1).max(1_000_000_000),
  sessionId: z.string().min(1).max(80).optional(),
  epoch: z.number().int().min(1).max(1_000_000).optional(),
});

function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

function mirrorError(err: unknown) {
  const res = handleApiError(err);
  res.headers.set('Cache-Control', 'private, no-store');
  return res;
}

function staleResponse(
  error: string,
  code: 'staleLease' | 'staleSequence',
  fence: ReturnType<typeof watchFenceJson>,
  snapshot: unknown = null,
) {
  return noStoreJson({ error, code, fence, snapshot }, 409);
}

// POST /api/native/watch/mirror
// Owner-browser lease protocol for the read-only Watch projection. Same-origin
// session cookie + x-account only; the Watch never holds a bearer token.
//
//   { action: 'start', deviceId, sessionId, total? }
//   { action: 'publish', deviceId, mirrorId, generation, sessionId, epoch,
//     seq, mode, done, total, station, restEndsAt }
//   { action: 'stop', deviceId, mirrorId, generation, sessionId?, epoch? }
//
// `start` allocates a monotonic generation and random mirrorId under the
// owner + device locks. `publish` only advances an active exact lease with a
// strictly increasing seq; an exact retry is idempotent and a conflicting
// duplicate is rejected. `stop` persists only the exact generation tombstone.
// Legacy Phase 4 bodies are rejected with a safe upgrade response.
export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    let raw: unknown;
    try {
      raw = await readJsonWithCap(req, MAX_BODY_BYTES);
    } catch (err) {
      if (err instanceof ApiError) throw err;
      throw new ApiError(400, 'Invalid JSON');
    }
    const record =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)
        : null;
    const action = record?.action;
    if (action !== 'start' && action !== 'publish' && action !== 'stop') {
      // Phase 4 clients posted { deviceId, sessionId, epoch, seq, ... } or
      // { deviceId, disabled: true } without a lease. Do not interpret them as
      // authority or allocate a lease implicitly.
      return noStoreJson(
        {
          error:
            'The Watch mirror protocol was updated. Reload Repnotch on your phone before mirroring again.',
          upgradeRequired: true,
        },
        409,
      );
    }
    const parsed =
      action === 'start'
        ? startSchema.safeParse(raw)
        : action === 'publish'
          ? publishSchema.safeParse(raw)
          : stopSchema.safeParse(raw);
    if (!parsed.success) {
      throw new ApiError(400, parsed.error.issues[0]?.message ?? 'Invalid watch mirror request.');
    }
    const body = parsed.data;
    const rl = rateLimit(`watch-mirror:${userId}:${body.deviceId}`, 180, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        { error: `Too many mirror updates. Retry in ${rl.retryAfterSec}s.` },
        {
          status: 429,
          headers: {
            'Retry-After': String(rl.retryAfterSec),
            'Cache-Control': 'private, no-store',
          },
        },
      );
    }

    if (body.action === 'start') {
      const outcome = await db.$transaction(async (tx) => {
        await lockMachineUser(tx, userId);
        await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${body.deviceId} FOR UPDATE`;
        const device = await tx.nativeDevice.findFirst({
          where: { id: body.deviceId, userId, revokedAt: null },
          select: { id: true, scopes: true, epoch: true },
        });
        if (!device) throw new ApiError(404, 'Paired device not found.');
        if (!hasMirrorReadScope(device.scopes)) {
          throw new ApiError(403, 'This device lacks the mirror read scope.');
        }
        const now = new Date();
        const user = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { ownerGeneration: true, watchMirrorGeneration: true },
        });
        // Only a live, not-yet-finished Machine Day draft can be mirrored.
        const finished = await tx.session.findUnique({
          where: { userId_importKey: { userId, importKey: `machines:${body.sessionId}` } },
          select: { id: true },
        });
        if (finished) {
          throw new ApiError(409, 'This workout has already finished and cannot be mirrored.');
        }
        const existing = await tx.nativeWatchMirror.findUnique({
          where: { deviceId: device.id },
        });
        const generation = Math.max(user.watchMirrorGeneration, existing?.generation ?? 0) + 1;
        const mirrorId = `wm_${randomBytes(18).toString('base64url')}`;
        const expiresAt = new Date(now.getTime() + MIRROR_TTL_MS);
        const row = await tx.nativeWatchMirror.upsert({
          where: { deviceId: device.id },
          create: {
            userId,
            deviceId: device.id,
            mirrorId,
            generation,
            ownerGeneration: user.ownerGeneration,
            payloadHash: null,
            stoppedAt: null,
            sessionId: body.sessionId,
            epoch: device.epoch,
            seq: 0,
            mode: 'station',
            done: 0,
            total: body.total,
            station: '',
            restEndsAt: null,
            sentAt: now,
            expiresAt,
          },
          update: {
            userId,
            mirrorId,
            generation,
            ownerGeneration: user.ownerGeneration,
            payloadHash: null,
            stoppedAt: null,
            sessionId: body.sessionId,
            epoch: device.epoch,
            seq: 0,
            mode: 'station',
            done: 0,
            total: body.total,
            station: '',
            restEndsAt: null,
            sentAt: now,
            expiresAt,
          },
        });
        await tx.user.update({
          where: { id: userId },
          data: { watchMirrorGeneration: generation },
        });
        return {
          action: 'start' as const,
          lease: {
            generation,
            mirrorId,
            sessionId: body.sessionId,
            epoch: row.epoch,
            ownerGeneration: row.ownerGeneration,
            seq: 0,
            expiresAt: expiresAt.getTime(),
          },
          snapshot: null,
          fence: watchFenceJson(row, now),
        };
      });
      return noStoreJson(outcome);
    }

    if (body.action === 'publish') {
      const outcome = await db.$transaction(async (tx) => {
        await lockMachineUser(tx, userId);
        await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${body.deviceId} FOR UPDATE`;
        const device = await tx.nativeDevice.findFirst({
          where: { id: body.deviceId, userId, revokedAt: null },
          select: { id: true, scopes: true, epoch: true },
        });
        if (!device) throw new ApiError(404, 'Paired device not found.');
        if (!hasMirrorReadScope(device.scopes)) {
          throw new ApiError(403, 'This device lacks the mirror read scope.');
        }
        const user = await tx.user.findUniqueOrThrow({
          where: { id: userId },
          select: { ownerGeneration: true },
        });
        const now = new Date();
        const row = await tx.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
        const exactLease =
          row !== null &&
          row.userId === userId &&
          row.mirrorId === body.mirrorId &&
          row.generation === body.generation &&
          row.sessionId === body.sessionId &&
          row.epoch === body.epoch &&
          row.epoch === device.epoch &&
          row.ownerGeneration === user.ownerGeneration &&
          row.stoppedAt === null &&
          row.expiresAt.getTime() > now.getTime();
        if (!row || !exactLease) {
          const fence = watchFenceJson(
            row,
            now,
            Boolean(
              row && (row.epoch !== device.epoch || row.ownerGeneration !== user.ownerGeneration),
            ),
          );
          return {
            kind: 'stale' as const,
            fence,
            snapshot: null,
          };
        }
        if (body.mode === 'rest' && body.restEndsAt === null) {
          throw new ApiError(400, 'A rest snapshot needs an absolute rest deadline.');
        }
        if (body.mode !== 'rest' && body.restEndsAt !== null) {
          throw new ApiError(400, 'Only a rest snapshot may carry a rest deadline.');
        }
        if (
          body.restEndsAt !== null &&
          (body.restEndsAt < now.getTime() - MIRROR_MAX_REST_PAST_MS ||
            body.restEndsAt > now.getTime() + MIRROR_MAX_REST_AHEAD_MS)
        ) {
          throw new ApiError(400, 'Rest deadline is outside the allowed server clock range.');
        }
        if (body.done > body.total) {
          throw new ApiError(400, 'Completed sets cannot exceed total sets.');
        }
        const payloadHash = mirrorPayloadHash({
          mode: body.mode,
          done: body.done,
          total: body.total,
          station: body.station,
          restEndsAt: body.restEndsAt,
        });
        const sentAt = now.getTime();
        const expiresAt = sentAt + MIRROR_TTL_MS;
        const candidate = {
          v: 1 as const,
          generation: row.generation,
          mirrorId: row.mirrorId!,
          sessionId: row.sessionId,
          epoch: row.epoch,
          seq: body.seq,
          sentAt,
          expiresAt,
          mode: body.mode,
          done: body.done,
          total: body.total,
          station: body.station,
          restEndsAt: body.restEndsAt,
        };
        if (!validateMirror(candidate)) {
          throw new ApiError(400, 'Invalid watch projection.');
        }
        if (body.seq <= row.seq) {
          if (
            body.seq === row.seq &&
            row.seq >= 1 &&
            row.payloadHash === payloadHash &&
            row.mirrorId !== null &&
            row.generation >= 1
          ) {
            // Exact retry of the already committed revision is idempotent.
            return {
              kind: 'idempotent' as const,
              snapshot: watchSnapshotJson(row),
              fence: watchFenceJson(row, now),
            };
          }
          return {
            kind: 'conflict' as const,
            snapshot: watchSnapshotJson(row),
            fence: watchFenceJson(row, now),
          };
        }
        const updated = await tx.nativeWatchMirror.update({
          where: { id: row.id },
          data: {
            seq: body.seq,
            mode: body.mode,
            done: body.done,
            total: body.total,
            station: body.station,
            restEndsAt: body.restEndsAt === null ? null : new Date(body.restEndsAt),
            sentAt: now,
            expiresAt: new Date(expiresAt),
            payloadHash,
          },
        });
        return {
          kind: 'published' as const,
          snapshot: watchSnapshotJson(updated),
          fence: watchFenceJson(updated, now),
        };
      });
      if (outcome.kind === 'stale') {
        return staleResponse(
          'This mirror lease is no longer active. Turn mirroring on again on your phone.',
          'staleLease',
          outcome.fence,
        );
      }
      if (outcome.kind === 'conflict') {
        return staleResponse(
          'A newer mirror revision already exists for this lease.',
          'staleSequence',
          outcome.fence,
          outcome.snapshot,
        );
      }
      return noStoreJson({
        action: 'publish',
        snapshot: outcome.snapshot,
        fence: outcome.fence,
        duplicate: outcome.kind === 'idempotent',
      });
    }

    // stop: exact generation + mirrorId, idempotent only for that exact lease.
    const outcome = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${body.deviceId} FOR UPDATE`;
      const device = await tx.nativeDevice.findFirst({
        where: { id: body.deviceId, userId },
        select: { id: true },
      });
      if (!device) throw new ApiError(404, 'Paired device not found.');
      const now = new Date();
      const row = await tx.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
      const exact =
        row !== null &&
        row.userId === userId &&
        row.generation === body.generation &&
        row.mirrorId === body.mirrorId &&
        (body.sessionId === undefined || row.sessionId === body.sessionId) &&
        (body.epoch === undefined || row.epoch === body.epoch);
      if (!row || !exact) {
        return { kind: 'stale' as const, fence: watchFenceJson(row, now) };
      }
      if (row.stoppedAt) {
        return {
          kind: 'stopped' as const,
          alreadyStopped: true,
          fence: watchFenceJson(row, now),
        };
      }
      const updated = await tx.nativeWatchMirror.update({
        where: { id: row.id },
        data: { stoppedAt: now },
      });
      return {
        kind: 'stopped' as const,
        alreadyStopped: false,
        fence: watchFenceJson(updated, now),
      };
    });
    if (outcome.kind === 'stale') {
      return staleResponse(
        'A newer mirror lease exists; the older stop was ignored.',
        'staleLease',
        outcome.fence,
      );
    }
    return noStoreJson({
      action: 'stop',
      stopped: true,
      alreadyStopped: outcome.alreadyStopped,
      fence: outcome.fence,
    });
  } catch (err) {
    return mirrorError(err);
  }
}

// DELETE /api/native/watch/mirror?deviceId=...
// Owner browser explicit disable/end. Fences the device's current lease
// without deleting its generation tombstone. New clients use POST stop with
// the exact generation; this owner-only route is a safe current-lease stop.
export async function DELETE(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const deviceId = new URL(req.url).searchParams.get('deviceId');
    if (!deviceId) throw new ApiError(400, 'deviceId is required.');
    const outcome = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${deviceId} FOR UPDATE`;
      const device = await tx.nativeDevice.findFirst({
        where: { id: deviceId, userId },
        select: { id: true },
      });
      if (!device) throw new ApiError(404, 'Paired device not found.');
      const now = new Date();
      const stopped = await stopMirrorLease(tx, device.id, now);
      const row = await tx.nativeWatchMirror.findUnique({ where: { deviceId: device.id } });
      return { stopped: stopped === 1, fence: watchFenceJson(row, now) };
    });
    return noStoreJson({ ok: true, snapshot: null, ...outcome });
  } catch (err) {
    return mirrorError(err);
  }
}
