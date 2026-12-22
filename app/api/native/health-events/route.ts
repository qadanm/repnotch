import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody } from '@/lib/api';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { mutateBodyweightHistory } from '@/lib/bodyweight-record';
import { resolveCardioExercise } from '@/lib/import/cardio-session';
import {
  canonicalHealthEvent,
  classifyHealthEvent,
  validateHealthEvent,
  type HealthEvent,
} from '@/lib/native/health-contract.mjs';
import {
  clientIp,
  receiptJson,
  requireNativeDevice,
  type AuthenticatedNativeDevice,
} from '@/lib/native/pairing';

const DAY_MS = 24 * 60 * 60 * 1000;
// A walk starting inside or overlapping an existing walking record by this
// window is never merged automatically; it becomes review-required instead.
const OVERLAP_WINDOW_MS = 2 * 60 * 1000;

const bodySchema = z.object({ event: z.unknown() });

function fingerprintOf(event: HealthEvent): string {
  return createHash('sha256').update(canonicalHealthEvent(event), 'utf8').digest('hex');
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

async function existingReceipt(deviceId: string, event: HealthEvent) {
  return db.nativeHealthReceipt.findUnique({
    where: {
      deviceId_operationId_kind: {
        deviceId,
        operationId: event.operationId.toLowerCase(),
        kind: event.kind,
      },
    },
  });
}

function respondExisting(
  existing: NonNullable<Awaited<ReturnType<typeof existingReceipt>>>,
  fingerprint: string,
) {
  if (existing.fingerprint !== fingerprint) {
    throw new ApiError(
      409,
      'This operation ID was already used with different event content. Use a new operation ID.',
    );
  }
  return NextResponse.json({ receipt: receiptJson(existing), duplicate: true });
}

async function findWalkOverlap(
  client: Pick<typeof db, 'session'>,
  userId: string,
  startMs: number,
  endMs: number,
): Promise<boolean> {
  const rows = await client.session.findMany({
    where: {
      userId,
      sets: { some: { exercise: { name: 'Walking', category: 'CARDIO' } } },
      startedAt: {
        gte: new Date(startMs - DAY_MS - OVERLAP_WINDOW_MS),
        lte: new Date(endMs + DAY_MS + OVERLAP_WINDOW_MS),
      },
    },
    select: {
      startedAt: true,
      finishedAt: true,
      sets: {
        where: { exercise: { name: 'Walking', category: 'CARDIO' } },
        select: { durationSec: true, completedAt: true },
      },
    },
    take: 300,
  });
  for (const row of rows) {
    for (const set of row.sets) {
      const end =
        set.completedAt?.getTime() ?? row.finishedAt?.getTime() ?? row.startedAt.getTime();
      const start =
        typeof set.durationSec === 'number' && set.durationSec > 0
          ? end - set.durationSec * 1000
          : row.startedAt.getTime();
      if (start <= endMs + OVERLAP_WINDOW_MS && end >= startMs - OVERLAP_WINDOW_MS) {
        return true;
      }
    }
  }
  return false;
}

// POST /api/native/health-events
// Bearer-authenticated ingest for the optional native Health companion. Each
// event is validated against the shared contract, scoped to the paired source,
// fingerprinted, and applied exactly once inside a transaction with its
// immutable receipt. Overlaps, missing distance and source deletions create
// review receipts instead of destructive or ambiguous writes. Body mass is
// accepted only when that device explicitly opted in. No cookie/JWT is used.
export async function POST(req: Request) {
  try {
    const device: AuthenticatedNativeDevice = await requireNativeDevice(req, 'health:import');
    const rl = rateLimit(`native-events:${device.id}`, 240, 60_000);
    if (!rl.ok) {
      return NextResponse.json(
        {
          error: `Too many events. Retry in ${rl.retryAfterSec}s.`,
          retryAfterSec: rl.retryAfterSec,
        },
        { status: 429, headers: { 'Retry-After': String(rl.retryAfterSec) } },
      );
    }
    // Pairing exchange failures can share this IP limiter; normal device sync
    // traffic is bounded separately per device above.
    void clientIp(req);
    const body = await parseJsonBody(req, bodySchema, { maxBytes: 16 * 1024 });
    const event = body.event as HealthEvent;
    if (!validateHealthEvent(event)) {
      throw new ApiError(400, 'Invalid health event.');
    }
    if (event.sourceId.toLowerCase() !== device.sourceId.toLowerCase()) {
      throw new ApiError(403, 'Event source does not match this paired device.');
    }
    const classification = classifyHealthEvent(event, {
      bodyMassOptIn: device.bodyMassOptIn,
    });
    if (classification === 'permission-required') {
      throw new ApiError(403, 'Body mass import was not enabled for this paired device.');
    }

    const operationId = event.operationId.toLowerCase();
    const fingerprint = fingerprintOf(event);
    const prior = await existingReceipt(device.id, event);
    if (prior) return respondExisting(prior, fingerprint);

    const eventAt = new Date(event.eventAt);

    async function createReview(status: string, reason: string) {
      const receipt = await db.nativeHealthReceipt.create({
        data: {
          userId: device.userId,
          deviceId: device.id,
          operationId,
          sourceId: device.sourceId,
          kind: event.kind,
          fingerprint,
          eventAt,
          status,
          reason,
        },
      });
      return NextResponse.json({ receipt: receiptJson(receipt), duplicate: false });
    }

    try {
      if (classification === 'review-source-deletion') {
        return await createReview('source-deleted-review', 'deletion-review-required');
      }
      if (classification === 'review-missing-distance') {
        return await createReview('review-required', 'missing-distance');
      }

      if (event.kind === 'walk') {
        const payload = event.payload as { endAt: string; distanceM: number | null };
        const startMs = eventAt.getTime();
        const endMs = new Date(payload.endAt).getTime();
        const result = await db.$transaction(async (tx) => {
          const active = await tx.nativeDevice.findFirst({
            where: { id: device.id, revokedAt: null },
            select: { id: true },
          });
          if (!active) throw new ApiError(401, 'This paired device was revoked.');
          const existing = await tx.nativeHealthReceipt.findUnique({
            where: {
              deviceId_operationId_kind: { deviceId: device.id, operationId, kind: event.kind },
            },
          });
          if (existing) return { existing };
          const overlap = await findWalkOverlap(tx, device.userId, startMs, endMs);
          if (overlap) {
            const receipt = await tx.nativeHealthReceipt.create({
              data: {
                userId: device.userId,
                deviceId: device.id,
                operationId,
                sourceId: device.sourceId,
                kind: event.kind,
                fingerprint,
                eventAt,
                status: 'review-required',
                reason: 'overlap-review',
              },
            });
            return { receipt, duplicate: false };
          }
          const exercise = await resolveCardioExercise(
            tx,
            device.userId,
            'Walking',
            'Created by Apple Health import.',
          );
          const session = await tx.session.create({
            data: {
              userId: device.userId,
              importKey: `native:${device.sourceId}:${operationId}`,
              importFingerprint: fingerprint,
              freestyle: true,
              startedAt: eventAt,
              finishedAt: new Date(endMs),
              notes: 'Imported from Apple Health (Walking).',
              sets: {
                create: {
                  exerciseId: exercise.id,
                  setNumber: 1,
                  weight: 0,
                  reps: 1,
                  durationSec: Math.max(1, Math.round((endMs - startMs) / 1000)),
                  distanceM: payload.distanceM,
                  completedAt: new Date(endMs),
                },
              },
            },
            select: { id: true },
          });
          const receipt = await tx.nativeHealthReceipt.create({
            data: {
              userId: device.userId,
              deviceId: device.id,
              operationId,
              sourceId: device.sourceId,
              kind: event.kind,
              fingerprint,
              eventAt,
              status: 'imported',
              sessionId: session.id,
            },
          });
          return { receipt, duplicate: false };
        });
        if ('existing' in result && result.existing)
          return respondExisting(result.existing, fingerprint);
        return NextResponse.json({ receipt: receiptJson(result.receipt!), duplicate: false });
      }

      if (event.kind === 'body-mass') {
        const payload = event.payload as { kg: number };
        const dayStart = Date.UTC(
          eventAt.getUTCFullYear(),
          eventAt.getUTCMonth(),
          eventAt.getUTCDate(),
        );
        const dayEnd = dayStart + DAY_MS;
        const { result } = await mutateBodyweightHistory(device.userId, async (tx) => {
          const active = await tx.nativeDevice.findFirst({
            where: { id: device.id, revokedAt: null },
            select: { id: true },
          });
          if (!active) throw new ApiError(401, 'This paired device was revoked.');
          const existing = await tx.nativeHealthReceipt.findUnique({
            where: {
              deviceId_operationId_kind: { deviceId: device.id, operationId, kind: event.kind },
            },
          });
          if (existing) return { existing };
          const sameDay = await tx.bodyweightEntry.findFirst({
            where: {
              userId: device.userId,
              measuredAt: { gte: new Date(dayStart), lt: new Date(dayEnd) },
            },
            select: { id: true },
          });
          if (sameDay) {
            const receipt = await tx.nativeHealthReceipt.create({
              data: {
                userId: device.userId,
                deviceId: device.id,
                operationId,
                sourceId: device.sourceId,
                kind: event.kind,
                fingerprint,
                eventAt,
                status: 'review-required',
                reason: 'body-mass-day-has-entry',
              },
            });
            return { receipt, duplicate: false };
          }
          const entry = await tx.bodyweightEntry.create({
            data: {
              userId: device.userId,
              weightKg: payload.kg,
              measuredAt: eventAt,
              note: 'Imported from Apple Health.',
            },
            select: { id: true },
          });
          const receipt = await tx.nativeHealthReceipt.create({
            data: {
              userId: device.userId,
              deviceId: device.id,
              operationId,
              sourceId: device.sourceId,
              kind: event.kind,
              fingerprint,
              eventAt,
              status: 'imported',
              bodyweightEntryId: entry.id,
            },
          });
          return { receipt, duplicate: false };
        });
        if ('existing' in result && result.existing)
          return respondExisting(result.existing, fingerprint);
        return NextResponse.json({ receipt: receiptJson(result.receipt!), duplicate: false });
      }

      // Future event kinds are rejected by the contract validator; keep a
      // defensive fallback so nothing is silently applied.
      throw new ApiError(400, 'Unsupported health event kind.');
    } catch (err) {
      if (isUniqueViolation(err)) {
        // A concurrent identical request won the unique receipt constraint.
        const raced = await existingReceipt(device.id, event);
        if (raced) return respondExisting(raced, fingerprint);
      }
      throw err;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
