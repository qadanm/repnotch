import { createHash } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { mutateBodyweightHistory } from '@/lib/bodyweight-record';
import { resolveCardioExercise } from '@/lib/import/cardio-session';
import { reviewActions, reviewJson } from '@/lib/native/reviews';
import { isLegacyResolutionReplay, resolutionDecisionFingerprint } from '@/lib/machines-receipt';
import { cardioFamilyForExerciseName, cardioFamilyOf } from '@/lib/phase6-contracts.mjs';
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
  constructor(
    public readonly review: NativeHealthReview,
    public readonly code: 'revision-conflict' | 'resolution-conflict' = 'revision-conflict',
  ) {
    super(
      code === 'resolution-conflict'
        ? 'This resolution key was already used with different details.'
        : 'Review changed in another tab.',
    );
  }
}

function reviewCardioFamily(
  review: Pick<NativeHealthReview, 'kind'>,
  payload: Record<string, unknown>,
): string | null {
  if (typeof payload.activity === 'string') {
    const family = cardioFamilyOf(payload.activity);
    if (family) return family;
  }
  if (
    payload.family === 'walking' ||
    payload.family === 'cycling' ||
    payload.family === 'elliptical'
  ) {
    return payload.family;
  }
  if (review.kind === 'walk' || payload.kind === 'walk') return 'walking';
  return null;
}

function sameMilliseconds(value: Date | null | undefined, expected: unknown): boolean {
  if (expected === undefined || expected === null) return true;
  if (typeof expected !== 'string') return false;
  const parsed = Date.parse(expected);
  return Number.isFinite(parsed) && value != null && value.getTime() === parsed;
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
  const activity = ['walk', 'treadmill', 'bike', 'elliptical'].includes(payload.activity as string)
    ? (payload.activity as 'walk' | 'treadmill' | 'bike' | 'elliptical')
    : 'walk';
  const exerciseName =
    activity === 'walk'
      ? 'Walking'
      : activity === 'treadmill'
        ? 'Treadmill'
        : activity === 'bike'
          ? 'Stationary bike'
          : 'Elliptical';
  const exercise = await resolveCardioExercise(
    tx,
    userId,
    exerciseName,
    'Created by Apple Health import.',
  );
  const manual = payload.source === 'manual';
  const isV3 = payload.kind === 'cardio';
  const durationSec =
    typeof payload.durationSec === 'number' &&
    Number.isInteger(payload.durationSec) &&
    payload.durationSec > 0 &&
    payload.durationSec <= 86400
      ? payload.durationSec
      : Math.max(1, Math.round((endAt - startAt) / 1000));
  const typedDistance =
    payload.distanceValue !== undefined && payload.distanceValue !== null
      ? String(payload.distanceValue)
      : null;
  const distanceUnit =
    payload.distanceUnit === 'mi' || payload.distanceUnit === 'km' ? payload.distanceUnit : null;
  if (isV3 && (typedDistance == null) !== (distanceUnit == null)) {
    throw new ApiError(409, 'Saved cardio distance metadata is incomplete. Reload reviews.');
  }
  const rawDetails =
    payload.details &&
    typeof payload.details === 'object' &&
    !Array.isArray(payload.details) &&
    Object.getPrototypeOf(payload.details) === Object.prototype
      ? (payload.details as Record<string, unknown>)
      : {};
  const speedKmh =
    typeof rawDetails.speedKmh === 'number' &&
    Number.isFinite(rawDetails.speedKmh) &&
    rawDetails.speedKmh > 0 &&
    rawDetails.speedKmh <= 100
      ? rawDetails.speedKmh
      : null;
  const inclinePct =
    typeof rawDetails.inclinePct === 'number' &&
    Number.isFinite(rawDetails.inclinePct) &&
    rawDetails.inclinePct >= -15 &&
    rawDetails.inclinePct <= 40
      ? rawDetails.inclinePct
      : null;
  const resistanceLevel =
    typeof rawDetails.resistanceLevel === 'number' &&
    Number.isInteger(rawDetails.resistanceLevel) &&
    rawDetails.resistanceLevel >= 1 &&
    rawDetails.resistanceLevel <= 100
      ? rawDetails.resistanceLevel
      : null;
  let gymId: string | null = null;
  if (isV3 && typeof payload.gymId === 'string' && payload.gymId.length > 0) {
    const gym = await tx.gym.findFirst({
      where: { id: payload.gymId, userId },
      select: { id: true },
    });
    if (!gym) throw new ApiError(409, 'The selected gym is unavailable. Reload reviews.');
    if (activity === 'walk') {
      throw new ApiError(409, 'A walk does not carry a gym in this review.');
    }
    gymId = gym.id;
  }
  const fingerprint = createHash('sha256').update(`native-review:${review.id}`).digest('hex');
  const session = await tx.session.create({
    data: {
      userId,
      // Manual overlap reviews keep their manual provenance so a future
      // explicit manual short walk is still allowed; native reviews keep the
      // existing import key.
      importKey: manual
        ? isV3
          ? `machines:cardio-review:${review.id}`
          : `machines:walk-review:${review.id}`
        : `native-review:${review.id}`,
      importFingerprint: fingerprint,
      freestyle: true,
      gymId,
      startedAt: new Date(startAt),
      finishedAt: new Date(endAt),
      localDate: typeof payload.localDate === 'string' ? payload.localDate : null,
      timeZone: typeof payload.timeZone === 'string' ? payload.timeZone : null,
      datePrecision: typeof payload.datePrecision === 'string' ? payload.datePrecision : null,
      notes: manual
        ? activity === 'walk'
          ? 'Daily walk'
          : exerciseName
        : 'Imported from Apple Health (Walking).',
      sets: {
        create: {
          exerciseId: exercise.id,
          setNumber: 1,
          weight: 0,
          reps: 1,
          durationSec,
          distanceM,
          ...(isV3
            ? {
                cardioActivity: activity,
                enteredDistance: typedDistance,
                enteredDistanceUnit: distanceUnit,
                speedKmh,
                inclinePct,
                resistanceLevel,
              }
            : {}),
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
        const decisionFingerprint = resolutionDecisionFingerprint(body);
        if (review.resolutionIdempotencyKey === body.idempotencyKey) {
          if (review.resolutionFingerprint === decisionFingerprint) {
            return { review, idempotent: true };
          }
          if (review.resolutionFingerprint == null && isLegacyResolutionReplay(body, review)) {
            // Old resolved rows with only the action recorded may replay the
            // exact same action, but never accept changed data under the key.
            return { review, idempotent: true };
          }
          throw new ReviewConflict(review, 'resolution-conflict');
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
            const family = reviewCardioFamily(review, payload);
            const existing = existingSessionId
              ? await tx.session.findFirst({
                  where: { id: existingSessionId, userId, finishedAt: { not: null } },
                  select: {
                    id: true,
                    startedAt: true,
                    finishedAt: true,
                    sets: {
                      where: { exercise: { category: 'CARDIO' } },
                      select: {
                        cardioActivity: true,
                        exercise: { select: { name: true } },
                      },
                    },
                  },
                })
              : null;
            const existingFamily = existing
              ? existing.sets
                  .map((set) =>
                    set.cardioActivity
                      ? cardioFamilyOf(set.cardioActivity)
                      : cardioFamilyForExerciseName(set.exercise.name),
                  )
                  .find(Boolean)
              : null;
            if (
              !existing ||
              !existingFamily ||
              !family ||
              existingFamily !== family ||
              !sameMilliseconds(existing.startedAt, payload.existingStartAt) ||
              !sameMilliseconds(existing.finishedAt, payload.existingEndAt)
            ) {
              throw new ApiError(
                409,
                'The existing cardio record changed or was removed. Reload reviews and try again.',
              );
            }
            linkedSessionId = existing.id;
            if (sample) {
              await tx.nativeHealthSample.update({
                where: { id: sample.id },
                data: { sessionId: existing.id },
              });
            }
          } else if (review.reason === 'body-mass-day-has-entry') {
            const existingEntryId =
              typeof payload.existingEntryId === 'string' ? payload.existingEntryId : null;
            const existing = existingEntryId
              ? await tx.bodyweightEntry.findFirst({
                  where: { id: existingEntryId, userId },
                  select: { id: true, weightKg: true, measuredAt: true, note: true },
                })
              : null;
            const expectedKg = typeof payload.existingKg === 'number' ? payload.existingKg : null;
            const expectedAt =
              typeof payload.existingMeasuredAt === 'string' ? payload.existingMeasuredAt : null;
            if (
              !existing ||
              (expectedKg !== null && Math.abs(existing.weightKg - expectedKg) > 1e-6) ||
              !sameMilliseconds(existing.measuredAt, expectedAt)
            ) {
              throw new ApiError(
                409,
                'The existing body-mass entry changed or was removed. Reload reviews and try again.',
              );
            }
            linkedBodyweightEntryId = existing.id;
            if (sample) {
              await tx.nativeHealthSample.update({
                where: { id: sample.id },
                data: { bodyweightEntryId: existing.id, provenance: 'kept-existing-link' },
              });
            }
          } else if (review.reason === 'duplicate-sample-review') {
            const targetSessionId =
              typeof payload.existingSessionId === 'string' ? payload.existingSessionId : null;
            const targetEntryId =
              typeof payload.existingBodyweightEntryId === 'string'
                ? payload.existingBodyweightEntryId
                : null;
            if (targetSessionId) {
              const target = await tx.session.findFirst({
                where: { id: targetSessionId, userId },
                select: { id: true, finishedAt: true },
              });
              if (!target) {
                throw new ApiError(
                  409,
                  'The existing record changed or was removed. Reload reviews and try again.',
                );
              }
              linkedSessionId = target.id;
            }
            if (targetEntryId) {
              const target = await tx.bodyweightEntry.findFirst({
                where: { id: targetEntryId, userId },
                select: { id: true },
              });
              if (!target) {
                throw new ApiError(
                  409,
                  'The existing entry changed or was removed. Reload reviews and try again.',
                );
              }
              linkedBodyweightEntryId = target.id;
            }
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
            select: { id: true, weightKg: true, measuredAt: true },
          });
          const expectedKg = typeof payload.existingKg === 'number' ? payload.existingKg : null;
          const expectedAt =
            typeof payload.existingMeasuredAt === 'string' ? payload.existingMeasuredAt : null;
          if (
            !existing ||
            (expectedKg !== null && Math.abs(existing.weightKg - expectedKg) > 1e-6) ||
            !sameMilliseconds(existing.measuredAt, expectedAt)
          ) {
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
            const target = await tx.session.findFirst({
              where: { id: linkedSessionIdFromPayload, userId },
              select: { id: true, importKey: true },
            });
            // Source deletion may remove only a session created by the
            // matching native import. A manually logged session linked via
            // keep-existing is never silently deleted.
            if (
              !target ||
              !target.importKey?.startsWith('native:') ||
              !sample ||
              sample.sessionId !== target.id ||
              sample.provenance === 'kept-existing-link'
            ) {
              throw new ApiError(
                409,
                'The linked record was changed or was not created by this import. Reload reviews and try again.',
              );
            }
            await tx.session.deleteMany({ where: { id: target.id, userId } });
          }
          if (linkedEntryIdFromPayload) {
            const target = await tx.bodyweightEntry.findFirst({
              where: { id: linkedEntryIdFromPayload, userId },
              select: { id: true, note: true, measuredAt: true },
            });
            if (
              !target ||
              !sample ||
              sample.bodyweightEntryId !== target.id ||
              sample.provenance === 'kept-existing-link' ||
              target.note !== 'Imported from Apple Health.' ||
              !sample.eventAt ||
              target.measuredAt.getTime() !== sample.eventAt.getTime()
            ) {
              throw new ApiError(
                409,
                'The linked entry was changed or was not created by this import. Reload reviews and try again.',
              );
            }
            await mutateBodyweightHistory(
              userId,
              async (btx) => {
                await btx.bodyweightEntry.deleteMany({
                  where: { id: target.id, userId },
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
            resolutionFingerprint: decisionFingerprint,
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
            code: err.code,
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
