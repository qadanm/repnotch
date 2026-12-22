import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody } from '@/lib/api';
import { db } from '@/lib/db';
import { rateLimit } from '@/lib/rate-limit';
import { lockMachineUser } from '@/lib/machines-server';
import { mutateBodyweightHistory } from '@/lib/bodyweight-record';
import { resolveCardioExercise } from '@/lib/import/cardio-session';
import {
  canonicalWireEvent,
  classifyHealthEvent,
  classifyHealthEventV2,
  validateWireEvent,
  type HealthEvent,
  type HealthEventV2,
} from '@/lib/native/health-contract.mjs';
import { findWalkOverlap as findWalkOverlapShared } from '@/lib/walk-overlap-server';
import {
  getServerInstanceId,
  normalizedOrigin,
  pairingBindingResponse,
  receiptJson,
  requireNativeDevice,
  type AuthenticatedNativeDevice,
} from '@/lib/native/pairing';
import { reviewJson } from '@/lib/native/reviews';
import type { NativeHealthReceipt, NativeHealthReview } from '@/prisma/generated/client';
import type { Prisma } from '@/prisma/generated/client';

const DAY_MS = 24 * 60 * 60 * 1000;
// A walk overlapping an existing walking record by this margin is never merged
// automatically; it becomes review-required instead.
const OVERLAP_WINDOW_MS = 2 * 60 * 1000;
const MAX_WALK_DURATION_MS = 1440 * 60 * 1000;

const bodySchema = z.object({
  event: z.unknown(),
  protocolVersion: z.number().int().optional(),
});

type WireEvent = HealthEvent | HealthEventV2;

function fingerprintOf(event: WireEvent): string {
  return createHash('sha256').update(canonicalWireEvent(event), 'utf8').digest('hex');
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { code?: unknown }).code === 'P2002';
}

function eventProtocol(event: WireEvent): 1 | 2 {
  return event.version === 2 ? 2 : 1;
}

async function existingReceipt(deviceId: string, operationId: string, kind: string) {
  return db.nativeHealthReceipt.findUnique({
    where: {
      deviceId_operationId_kind: { deviceId, operationId, kind },
    },
  });
}

function responseBinding(req: Request, device: AuthenticatedNativeDevice, instanceId: string) {
  return pairingBindingResponse({
    origin: normalizedOrigin(req),
    instanceId,
    accountBinding: device.accountBinding ?? '',
    deviceId: device.deviceId,
    epoch: device.epoch,
  });
}

function respondExisting(
  req: Request,
  device: AuthenticatedNativeDevice,
  instanceId: string,
  existing: NativeHealthReceipt,
  review: NativeHealthReview | null,
  incomingProtocol: 1 | 2,
  fingerprint: string,
) {
  if (existing.protocolVersion !== incomingProtocol) {
    throw new ApiError(
      409,
      'This operation ID was already used by a different protocol version. Use a new operation ID.',
    );
  }
  if (existing.fingerprint !== fingerprint) {
    throw new ApiError(
      409,
      'This operation ID was already used with different event content. Use a new operation ID.',
    );
  }
  const isReview = ['review-required', 'source-deleted-review'].includes(existing.status);
  return NextResponse.json({
    receipt: receiptJson(existing),
    duplicate: true,
    ...(isReview
      ? {
          reviewDurablyStored: Boolean(review),
          ...(review ? { reviewId: review.id, review: reviewJson(review) } : {}),
        }
      : {}),
    ...(incomingProtocol === 2
      ? {
          protocolVersion: 2,
          binding: responseBinding(req, device, instanceId),
        }
      : {}),
  });
}

async function findWalkOverlap(
  tx: Pick<typeof db, 'set'>,
  userId: string,
  startMs: number,
  endMs: number,
): Promise<{ sessionId: string; startAt: number; endAt: number } | null> {
  // Indexed, bounded time-window query. Any walking set that can possibly
  // overlap [startMs, endMs] must have completed no earlier than startMs minus
  // its maximum duration (24h) and no later than endMs plus the overlap margin.
  const rows = await tx.set.findMany({
    where: {
      session: { userId, finishedAt: { not: null } },
      exercise: { name: 'Walking', category: 'CARDIO' },
      // A walk overlapping [startMs, endMs] can end up to 24h after our end
      // (if it started just before our end) or as early as 24h before our
      // start; bound both directions so a later-committed, later-ending walk
      // is never missed when the lock acquisition order varies.
      completedAt: {
        gte: new Date(startMs - MAX_WALK_DURATION_MS - OVERLAP_WINDOW_MS),
        lte: new Date(endMs + MAX_WALK_DURATION_MS + OVERLAP_WINDOW_MS),
      },
    },
    orderBy: [{ completedAt: 'asc' }, { id: 'asc' }],
    take: 1000,
    select: {
      durationSec: true,
      completedAt: true,
      session: { select: { id: true, startedAt: true } },
    },
  });
  const intervalOf = (row: (typeof rows)[number]) => {
    const end = row.completedAt?.getTime() ?? row.session.startedAt.getTime();
    const start =
      typeof row.durationSec === 'number' && row.durationSec > 0
        ? end - row.durationSec * 1000
        : row.session.startedAt.getTime();
    return { start, end };
  };
  rows.sort((a, b) => intervalOf(a).end - intervalOf(b).end);
  for (const row of rows) {
    const { start, end } = intervalOf(row);
    if (start <= endMs + OVERLAP_WINDOW_MS && end >= startMs - OVERLAP_WINDOW_MS) {
      return { sessionId: row.session.id, startAt: start, endAt: end };
    }
  }
  return null;
}

function normalizeWalkDistance(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

// POST /api/native/health-events
// Bearer-authenticated ingest for the optional native Health companion.
//
// Lock order: account User row FOR UPDATE -> NativeDevice row FOR UPDATE ->
// revalidate token hash/epoch/revocation -> existing receipt -> sample/review
// -> write. Revocation and pairing rotation take the same user+device locks,
// so a committed revoke is a barrier. v1 events keep their original shape and
// fingerprint semantics; v2 adds explicit sampleKey identity, durable review
// payloads, immutable receipts and exact-operation responses.
export async function POST(req: Request) {
  try {
    const device = await requireNativeDevice(req, 'health:import');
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
    const body = await parseJsonBody(req, bodySchema, { maxBytes: 16 * 1024 });
    const event = body.event as WireEvent;
    if (!validateWireEvent(event)) {
      throw new ApiError(400, 'Invalid health event.');
    }
    const isV2 = event.version === 2;
    const protocol = eventProtocol(event);
    if (body.protocolVersion !== undefined && body.protocolVersion !== protocol) {
      throw new ApiError(400, 'Event version and protocolVersion disagree.');
    }
    if (event.sourceId.toLowerCase() !== device.sourceId.toLowerCase()) {
      throw new ApiError(403, 'Event source does not match this paired device.');
    }
    if (isV2 && (!device.accountBinding || !device.deviceId)) {
      throw new ApiError(
        403,
        'This device was paired with the legacy protocol. Pair again from Settings to enable v2 sync.',
      );
    }
    const classification = isV2
      ? classifyHealthEventV2(event, { bodyMassOptIn: device.bodyMassOptIn })
      : classifyHealthEvent(event, { bodyMassOptIn: device.bodyMassOptIn });
    if (classification === 'invalid') {
      throw new ApiError(400, 'Invalid health event.');
    }
    if (classification === 'permission-required') {
      throw new ApiError(403, 'Body mass import was not enabled for this paired device.');
    }

    const operationId = event.operationId.toLowerCase();
    const fingerprint = fingerprintOf(event);
    const eventAt = new Date(event.eventAt);
    const instanceId = await getServerInstanceId();
    const sampleKey = isV2 ? event.sampleKey.toLowerCase() : null;

    const prior = await existingReceipt(device.id, operationId, event.kind);
    if (prior) {
      const priorReview = prior.reviewId
        ? await db.nativeHealthReview.findUnique({ where: { id: prior.reviewId } })
        : null;
      return respondExisting(req, device, instanceId, prior, priorReview, protocol, fingerprint);
    }

    type TxOutcome =
      | { kind: 'existing'; existing: NativeHealthReceipt; review: NativeHealthReview | null }
      | {
          kind: 'result';
          receipt: NativeHealthReceipt;
          review: NativeHealthReview | null;
          duplicate: boolean;
        };

    const outcome: TxOutcome = await db.$transaction(async (tx): Promise<TxOutcome> => {
      await lockMachineUser(tx, device.userId);
      await tx.$queryRaw`SELECT id FROM "NativeDevice" WHERE id = ${device.id} FOR UPDATE`;
      const active = await tx.nativeDevice.findUnique({
        where: { id: device.id },
        select: {
          revokedAt: true,
          tokenHash: true,
          epoch: true,
          deviceId: true,
          accountBinding: true,
          bodyMassOptIn: true,
          sourceId: true,
          userId: true,
        },
      });
      if (
        !active ||
        active.userId !== device.userId ||
        active.revokedAt ||
        active.tokenHash !== device.tokenHash ||
        active.epoch !== device.epoch
      ) {
        throw new ApiError(401, 'This paired device was revoked or rotated.');
      }
      if (isV2 && !active.accountBinding) {
        throw new ApiError(403, 'This device must be paired again.');
      }

      const raced = await tx.nativeHealthReceipt.findUnique({
        where: {
          deviceId_operationId_kind: { deviceId: device.id, operationId, kind: event.kind },
        },
      });
      if (raced) {
        const racedReview = raced.reviewId
          ? await tx.nativeHealthReview.findUnique({ where: { id: raced.reviewId } })
          : null;
        return { kind: 'existing', existing: raced, review: racedReview };
      }

      async function createReviewReceipt(args: {
        status: string;
        reason: string;
        payload: Prisma.InputJsonValue;
        sampleId?: string | null;
      }): Promise<{ receipt: NativeHealthReceipt; review: NativeHealthReview }> {
        const receipt = await tx.nativeHealthReceipt.create({
          data: {
            userId: device.userId,
            deviceId: device.id,
            operationId,
            sourceId: device.sourceId,
            kind: event.kind,
            fingerprint,
            eventAt,
            status: args.status,
            reason: args.reason,
            protocolVersion: protocol,
            sampleKey,
            instanceId,
          },
        });
        const review = await tx.nativeHealthReview.create({
          data: {
            userId: device.userId,
            instanceId,
            sampleKey,
            sampleId: args.sampleId ?? null,
            receiptId: receipt.id,
            deviceId: device.id,
            kind: event.kind,
            reason: args.reason,
            state: 'open',
            revision: 1,
            payload: args.payload,
            eventAt,
          },
        });
        const updated = await tx.nativeHealthReceipt.update({
          where: { id: receipt.id },
          data: { reviewId: review.id },
        });
        return { receipt: updated, review };
      }

      async function createImportedReceipt(sessionId?: string, bodyweightEntryId?: string) {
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
            protocolVersion: protocol,
            sampleKey,
            instanceId,
            sessionId: sessionId ?? null,
            bodyweightEntryId: bodyweightEntryId ?? null,
          },
        });
        return receipt;
      }

      // v2: same stable sample arriving under a different operation ID must not
      // import twice. If an open review already exists for the sample, attach
      // this operation to that durable review; otherwise create a duplicate
      // review for explicit owner resolution.
      if (isV2 && sampleKey && !event.kind.startsWith('delete-')) {
        const existingSample = await tx.nativeHealthSample.findUnique({
          where: {
            userId_instanceId_sampleKey: {
              userId: device.userId,
              instanceId,
              sampleKey,
            },
          },
        });
        if (existingSample) {
          const openReview = await tx.nativeHealthReview.findFirst({
            where: { userId: device.userId, sampleId: existingSample.id, state: 'open' },
            orderBy: { createdAt: 'desc' },
          });
          if (openReview) {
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
                reason: openReview.reason,
                protocolVersion: protocol,
                sampleKey,
                instanceId,
                reviewId: openReview.id,
              },
            });
            return {
              kind: 'result',
              receipt,
              review: openReview,
              duplicate: false,
            };
          }
          const payload: Prisma.InputJsonValue = {
            eventKind: event.kind,
            existingSessionId: existingSample.sessionId ?? null,
            existingBodyweightEntryId: existingSample.bodyweightEntryId ?? null,
            existingTombstone: existingSample.tombstone,
            source: 'apple-health',
          };
          const { receipt, review } = await createReviewReceipt({
            status: 'review-required',
            reason: 'duplicate-sample-review',
            payload,
            sampleId: existingSample.id,
          });
          return { kind: 'result', receipt, review, duplicate: false };
        }
      }

      async function ensureSample(sampleIdArgs?: {
        sessionId?: string | null;
        bodyweightEntryId?: string | null;
        receiptId?: string | null;
      }) {
        if (!isV2 || !sampleKey) return null;
        return tx.nativeHealthSample.create({
          data: {
            userId: device.userId,
            instanceId,
            sampleKey,
            kind: event.kind,
            sourceId: device.sourceId,
            eventAt,
            sessionId: sampleIdArgs?.sessionId ?? null,
            bodyweightEntryId: sampleIdArgs?.bodyweightEntryId ?? null,
            receiptId: sampleIdArgs?.receiptId ?? null,
          },
        });
      }

      if (classification === 'review-source-deletion') {
        // Deletion identity is the stable sampleKey; never auto-delete a
        // confirmed activity or body-mass record. Existing sample link is
        // captured in the durable review payload for an explicit owner choice.
        let sample = null;
        if (isV2 && sampleKey) {
          sample = await tx.nativeHealthSample.findUnique({
            where: {
              userId_instanceId_sampleKey: { userId: device.userId, instanceId, sampleKey },
            },
          });
          if (sample) {
            sample = await tx.nativeHealthSample.update({
              where: { id: sample.id },
              data: { tombstone: true, tombstoneAt: new Date() },
            });
          } else {
            sample = await ensureSample();
            if (sample) {
              sample = await tx.nativeHealthSample.update({
                where: { id: sample.id },
                data: { tombstone: true, tombstoneAt: new Date() },
              });
            }
          }
        }
        const payload: Prisma.InputJsonValue = {
          source: 'apple-health',
          deletedAt: event.eventAt,
          linkedSessionId: sample?.sessionId ?? null,
          linkedBodyweightEntryId: sample?.bodyweightEntryId ?? null,
        };
        const { receipt, review } = await createReviewReceipt({
          status: 'source-deleted-review',
          reason: 'deletion-review-required',
          payload,
          sampleId: sample?.id ?? null,
        });
        return { kind: 'result', receipt, review, duplicate: false };
      }

      if (event.kind === 'walk') {
        const walkEvent = event as HealthEvent | HealthEventV2;
        const payload = walkEvent.payload as { endAt: string; distanceM: number | null };
        const startMs = eventAt.getTime();
        const endMs = new Date(payload.endAt).getTime();
        const distanceM = normalizeWalkDistance(payload.distanceM);

        if (distanceM === null) {
          let sample = null;
          if (isV2 && sampleKey) {
            sample = await ensureSample();
          }
          const { receipt, review } = await createReviewReceipt({
            status: 'review-required',
            reason: 'missing-distance',
            payload: {
              kind: 'walk',
              startAt: event.eventAt,
              endAt: payload.endAt,
              distanceM: null,
            },
            sampleId: sample?.id ?? null,
          });
          return { kind: 'result', receipt, review, duplicate: false };
        }

        const overlap = await findWalkOverlapShared(tx, device.userId, {
          owner: device.userId,
          source: 'native',
          precision: 'interval',
          startedAt: startMs,
          completedAt: endMs,
        });
        if (overlap) {
          let sample = null;
          if (isV2 && sampleKey) sample = await ensureSample();
          const { receipt, review } = await createReviewReceipt({
            status: 'review-required',
            reason: 'overlap-review',
            payload: {
              kind: 'walk',
              startAt: event.eventAt,
              endAt: payload.endAt,
              distanceM,
              existingSessionId: overlap.sessionId,
              existingStartAt: new Date(overlap.startedAt).toISOString(),
              existingEndAt: new Date(overlap.completedAt).toISOString(),
            },
            sampleId: sample?.id ?? null,
          });
          return { kind: 'result', receipt, review, duplicate: false };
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
                distanceM,
                completedAt: new Date(endMs),
              },
            },
          },
          select: { id: true },
        });
        const receipt = await createImportedReceipt(session.id);
        if (isV2 && sampleKey) {
          await ensureSample({ sessionId: session.id, receiptId: receipt.id });
        }
        return { kind: 'result', receipt, review: null, duplicate: false };
      }

      if (event.kind === 'body-mass') {
        if (!active.bodyMassOptIn && !device.bodyMassOptIn) {
          throw new ApiError(403, 'Body mass import was not enabled for this paired device.');
        }
        const payload = event.payload as { kg: number };
        const dayStart = Date.UTC(
          eventAt.getUTCFullYear(),
          eventAt.getUTCMonth(),
          eventAt.getUTCDate(),
        );
        const dayEnd = dayStart + DAY_MS;
        const sameDay = await tx.bodyweightEntry.findFirst({
          where: {
            userId: device.userId,
            measuredAt: { gte: new Date(dayStart), lt: new Date(dayEnd) },
          },
          orderBy: [{ measuredAt: 'asc' }, { id: 'asc' }],
          select: { id: true, weightKg: true, measuredAt: true },
        });
        if (sameDay) {
          let sample = null;
          if (isV2 && sampleKey) sample = await ensureSample();
          const { receipt, review } = await createReviewReceipt({
            status: 'review-required',
            reason: 'body-mass-day-has-entry',
            payload: {
              kind: 'body-mass',
              kg: payload.kg,
              dayStart: new Date(dayStart).toISOString(),
              dayEnd: new Date(dayEnd).toISOString(),
              existingEntryId: sameDay.id,
              existingKg: sameDay.weightKg,
              existingMeasuredAt: sameDay.measuredAt.toISOString(),
            },
            sampleId: sample?.id ?? null,
          });
          return { kind: 'result', receipt, review, duplicate: false };
        }
        let createdEntryId = '';
        await mutateBodyweightHistory(
          device.userId,
          async (btx) => {
            const entry = await btx.bodyweightEntry.create({
              data: {
                userId: device.userId,
                weightKg: payload.kg,
                measuredAt: eventAt,
                note: 'Imported from Apple Health.',
              },
              select: { id: true },
            });
            createdEntryId = entry.id;
            return entry;
          },
          tx,
        );
        const receipt = await createImportedReceipt(undefined, createdEntryId);
        if (isV2 && sampleKey) {
          await ensureSample({ bodyweightEntryId: createdEntryId, receiptId: receipt.id });
        }
        return { kind: 'result', receipt, review: null, duplicate: false };
      }

      throw new ApiError(400, 'Unsupported health event kind.');
    });

    if (outcome.kind === 'existing') {
      return respondExisting(
        req,
        device,
        instanceId,
        outcome.existing,
        outcome.review,
        protocol,
        fingerprint,
      );
    }
    const { receipt, review, duplicate } = outcome;
    const isReview = Boolean(review);
    return NextResponse.json({
      receipt: receiptJson(receipt),
      duplicate,
      ...(isReview
        ? {
            reviewDurablyStored: true,
            reviewId: review!.id,
            review: reviewJson(review!),
          }
        : {}),
      ...(isV2
        ? {
            protocolVersion: 2,
            binding: responseBinding(req, device, instanceId),
          }
        : {}),
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      // A concurrent request committed the unique receipt/review first. The
      // client retries with the same immutable operation ID and receives the
      // original receipt via the duplicate path.
      return handleApiError(
        new ApiError(
          409,
          'This event was processed concurrently. Retry with the same operation ID.',
        ),
      );
    }
    return handleApiError(err);
  }
}
