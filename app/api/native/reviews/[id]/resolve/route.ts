import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { mutateBodyweightHistory } from '@/lib/bodyweight-record';
import { resolveCardioExercise } from '@/lib/import/cardio-session';
import { reviewActions, reviewJson } from '@/lib/native/reviews';
import type { NativeHealthReview, Prisma } from '@/prisma/generated/client';

const bodySchema = z.object({
  action: z.string().min(1).max(40),
  expectedRevision: z.number().int().min(1),
  idempotencyKey: z.string().min(8).max(120),
  note: z.string().trim().max(300).optional(),
  distanceM: z.number().finite().optional(),
  confirmRemoval: z.boolean().optional(),
});

class ReviewConflict extends Error {
  constructor(public readonly review: NativeHealthReview) {
    super('Review changed in another tab.');
  }
}

type Tx = Prisma.TransactionClient;

async function createWalkFromPayload(
  tx: Tx,
  userId: string,
  review: NativeHealthReview,
  payload: Record<string, unknown>,
  distanceM: number,
) {
  const startAt = typeof payload.startAt === 'string' ? Date.parse(payload.startAt) : NaN;
  const endAt = typeof payload.endAt === 'string' ? Date.parse(payload.endAt) : NaN;
  if (
    !Number.isFinite(startAt) ||
    !Number.isFinite(endAt) ||
    endAt <= startAt ||
    !Number.isFinite(distanceM) ||
    distanceM <= 0 ||
    distanceM > 1_000_000
  ) {
    throw new ApiError(400, 'Valid walk start, end and distance are required.');
  }
  const exercise = await resolveCardioExercise(
    tx,
    userId,
    'Walking',
    'Created by Apple Health import.',
  );
  const manual = payload.source === 'manual';
  const fingerprint = createHash('sha256').update(`native-review:${review.id}`).digest('hex');
  const session = await tx.session.create({
    data: {
      userId,
      // Manual overlap reviews keep their manual provenance so a future
      // explicit manual short walk is still allowed; native reviews keep the
      // existing import key.
      importKey: manual ? `machines:walk-review:${review.id}` : `native-review:${review.id}`,
      importFingerprint: fingerprint,
      freestyle: true,
      startedAt: new Date(startAt),
      finishedAt: new Date(endAt),
      localDate: typeof payload.localDate === 'string' ? payload.localDate : null,
      timeZone: typeof payload.timeZone === 'string' ? payload.timeZone : null,
      datePrecision: typeof payload.datePrecision === 'string' ? payload.datePrecision : null,
      notes: manual ? 'Daily walk' : 'Imported from Apple Health (Walking).',
      sets: {
        create: {
          exerciseId: exercise.id,
          setNumber: 1,
          weight: 0,
          reps: 1,
          durationSec: Math.max(1, Math.round((endAt - startAt) / 1000)),
          distanceM,
          completedAt: new Date(endAt),
        },
      },
    },
    select: { id: true },
  });
  return session.id;
}

// POST /api/native/reviews/[id]/resolve
// Owner-only, optimistic-revision guarded resolution. Idempotency key returns
// the same resolved review on retry; a stale revision or already-resolved
// review returns 409 with the latest review rather than overwriting.
export async function POST(req: Request, props: { params: Promise<{ id: string }> }) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const { id } = await props.params;
    const body = await parseJsonBody(req, bodySchema, { maxBytes: 8 * 1024 });
    const now = new Date();

    try {
      const outcome = await db.$transaction(async (tx) => {
        await lockMachineUser(tx, userId);
        const review = await tx.nativeHealthReview.findFirst({ where: { id, userId } });
        if (!review) throw new ApiError(404, 'Review not found.');
        if (
          review.resolutionIdempotencyKey === body.idempotencyKey &&
          review.resolution === body.action
        ) {
          return { review, idempotent: true };
        }
        if (review.state !== 'open' || review.revision !== body.expectedRevision) {
          throw new ReviewConflict(review);
        }
        const hasPayload = review.payload !== null && review.payload !== undefined;
        const allowed = reviewActions({
          state: review.state,
          reason: review.reason,
          hasPayload,
        });
        if (!allowed.includes(body.action)) {
          throw new ApiError(400, 'This action is not available for this review.');
        }
        const payload = hasPayload
          ? (review.payload as Record<string, unknown>)
          : ({} as Record<string, unknown>);
        let nextState = 'resolved';
        let resolution = body.action;
        let linkedSessionId = review.linkedSessionId;
        let linkedBodyweightEntryId = review.linkedBodyweightEntryId;
        const sample = review.sampleId
          ? await tx.nativeHealthSample.findFirst({ where: { id: review.sampleId, userId } })
          : null;
        if (review.sampleId && !sample) {
          throw new ApiError(
            409,
            'The linked sample is unavailable. Reload reviews and try again.',
          );
        }

        if (body.action === 'dismiss') {
          nextState = 'dismissed';
        } else if (body.action === 'rescan') {
          nextState = 'dismissed';
          resolution = 'rescan';
        } else if (body.action === 'keep-existing') {
          if (review.reason === 'overlap-review') {
            const existingSessionId =
              typeof payload.existingSessionId === 'string' ? payload.existingSessionId : null;
            const existing = existingSessionId
              ? await tx.session.findFirst({
                  where: {
                    id: existingSessionId,
                    userId,
                    finishedAt: { not: null },
                    sets: { some: { exercise: { name: 'Walking', category: 'CARDIO' } } },
                  },
                  select: { id: true },
                })
              : null;
            if (!existing) {
              throw new ApiError(
                409,
                'The existing walk changed or was removed. Reload reviews and try again.',
              );
            }
            linkedSessionId = existing.id;
            if (sample && existingSessionId) {
              await tx.nativeHealthSample.update({
                where: { id: sample.id },
                data: { sessionId: existingSessionId },
              });
            }
          } else if (review.reason === 'body-mass-day-has-entry') {
            const existingEntryId =
              typeof payload.existingEntryId === 'string' ? payload.existingEntryId : null;
            const existing = existingEntryId
              ? await tx.bodyweightEntry.findFirst({
                  where: { id: existingEntryId, userId },
                  select: { id: true },
                })
              : null;
            if (!existing) {
              throw new ApiError(
                409,
                'The existing body-mass entry changed or was removed. Reload reviews and try again.',
              );
            }
            linkedBodyweightEntryId = existing.id;
            if (sample && existingEntryId) {
              await tx.nativeHealthSample.update({
                where: { id: sample.id },
                data: { bodyweightEntryId: existingEntryId },
              });
            }
          } else if (review.reason === 'duplicate-sample-review') {
            linkedSessionId =
              typeof payload.existingSessionId === 'string'
                ? payload.existingSessionId
                : linkedSessionId;
            linkedBodyweightEntryId =
              typeof payload.existingBodyweightEntryId === 'string'
                ? payload.existingBodyweightEntryId
                : linkedBodyweightEntryId;
          }
        } else if (body.action === 'enter-distance') {
          if (review.reason !== 'missing-distance' || body.distanceM === undefined) {
            throw new ApiError(400, 'Enter a distance for this walk.');
          }
          const sessionId = await createWalkFromPayload(
            tx,
            userId,
            review,
            payload,
            body.distanceM,
          );
          linkedSessionId = sessionId;
          if (sample) {
            await tx.nativeHealthSample.update({
              where: { id: sample.id },
              data: { sessionId },
            });
          }
        } else if (body.action === 'import-separately') {
          if (review.reason !== 'overlap-review') {
            throw new ApiError(400, 'This review cannot import a separate walk.');
          }
          const distanceM = typeof payload.distanceM === 'number' ? payload.distanceM : NaN;
          const sessionId = await createWalkFromPayload(tx, userId, review, payload, distanceM);
          linkedSessionId = sessionId;
          if (sample) {
            await tx.nativeHealthSample.update({
              where: { id: sample.id },
              data: { sessionId },
            });
          }
        } else if (body.action === 'replace-confirmed') {
          if (review.reason !== 'body-mass-day-has-entry') {
            throw new ApiError(400, 'This review cannot replace a body-mass entry.');
          }
          const kg = typeof payload.kg === 'number' ? payload.kg : NaN;
          const existingEntryId =
            typeof payload.existingEntryId === 'string' ? payload.existingEntryId : null;
          if (!Number.isFinite(kg) || kg <= 0 || kg > 1000 || !existingEntryId) {
            throw new ApiError(400, 'Incoming body-mass value is unavailable.');
          }
          const existing = await tx.bodyweightEntry.findFirst({
            where: { id: existingEntryId, userId },
            select: { id: true },
          });
          if (!existing) {
            throw new ApiError(
              409,
              'The existing body-mass entry changed or was removed. Reload reviews and try again.',
            );
          }
          await mutateBodyweightHistory(
            userId,
            async (btx) => {
              await btx.bodyweightEntry.update({
                where: { id: existing.id },
                data: { weightKg: kg, note: 'Imported from Apple Health.' },
              });
              return null;
            },
            tx,
          );
          linkedBodyweightEntryId = existing.id;
          if (sample) {
            await tx.nativeHealthSample.update({
              where: { id: sample.id },
              data: { bodyweightEntryId: existing.id },
            });
          }
        } else if (body.action === 'review-linked-import') {
          if (review.reason !== 'deletion-review-required' || !body.confirmRemoval) {
            throw new ApiError(
              400,
              'Confirm removal of the linked imported record before resolving.',
            );
          }
          const linkedSessionIdFromPayload =
            typeof payload.linkedSessionId === 'string' ? payload.linkedSessionId : null;
          const linkedEntryIdFromPayload =
            typeof payload.linkedBodyweightEntryId === 'string'
              ? payload.linkedBodyweightEntryId
              : null;
          if (!linkedSessionIdFromPayload && !linkedEntryIdFromPayload) {
            throw new ApiError(409, 'No linked imported record exists to remove.');
          }
          if (linkedSessionIdFromPayload) {
            await tx.session.deleteMany({
              where: { id: linkedSessionIdFromPayload, userId },
            });
          }
          if (linkedEntryIdFromPayload) {
            await mutateBodyweightHistory(
              userId,
              async (btx) => {
                await btx.bodyweightEntry.deleteMany({
                  where: { id: linkedEntryIdFromPayload, userId },
                });
                return null;
              },
              tx,
            );
          }
          linkedSessionId = null;
          linkedBodyweightEntryId = null;
          if (sample) {
            await tx.nativeHealthSample.update({
              where: { id: sample.id },
              data: { sessionId: null, bodyweightEntryId: null, tombstone: true, tombstoneAt: now },
            });
          }
        } else {
          throw new ApiError(400, 'Unsupported review action.');
        }

        const updated = await tx.nativeHealthReview.update({
          where: { id: review.id },
          data: {
            state: nextState,
            revision: review.revision + 1,
            resolution,
            resolutionNote: body.note?.trim() || null,
            resolutionIdempotencyKey: body.idempotencyKey,
            linkedSessionId,
            linkedBodyweightEntryId,
            resolvedAt: now,
          },
        });
        return { review: updated, idempotent: false };
      });
      return NextResponse.json(
        { review: reviewJson(outcome.review), idempotent: outcome.idempotent },
        { headers: { 'Cache-Control': 'private, no-store' } },
      );
    } catch (err) {
      if (err instanceof ReviewConflict) {
        return NextResponse.json(
          {
            error: 'This review changed in another tab. The latest version is shown.',
            code: 'revision-conflict',
            review: reviewJson(err.review),
          },
          { status: 409 },
        );
      }
      throw err;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
