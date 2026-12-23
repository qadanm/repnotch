import { NextResponse } from 'next/server';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { typedLoad } from '@/lib/machines-identity.mjs';
import { setPatchSchema } from '@/lib/schemas/set';
import {
  lockExerciseGoal,
  lockOwnedSession,
  rederiveGoalAchievement,
  runSerializableSetTransaction,
} from '@/lib/goal-achievement';

interface Params {
  params: Promise<{ id: string }>;
}

// PATCH /api/sets/[id]: correct a logged set in place.
//
// In a session in progress this is the live table's inline edit: weight, reps
// and RIR of a strength set, nothing else. A finished session is only changed
// by a request that says `amend: true` (the history editor, issue #389), which
// may also change the set type and, on a cardio set, its cardio fields. The
// live logger and its offline queue never send the flag, so they are refused
// on a finished session exactly as before.
export async function PATCH(req: Request, props: Params) {
  const params = await props.params;
  try {
    const userId = await requireApiUserId();
    const data = await parseJsonBody(req, setPatchSchema);

    const amend = data.amend === true;
    const updated = await runSerializableSetTransaction(async (tx) => {
      // An amend write takes the session's row lock first, like every write
      // that edits a finished session (lock order: session, set, goal), so it
      // never interleaves with a move of that session.
      if (amend) {
        const owned = await tx.set.findFirst({
          where: { id: params.id, session: { userId } },
          select: { sessionId: true },
        });
        if (!owned) throw new ApiError(404, 'Set not found.');
        await lockOwnedSession(tx, userId, owned.sessionId);
      }
      // Serialize same-set mutations first, then serialize goal re-derivation
      // for the exercise. The set values and derived achievedAt now commit or
      // roll back together instead of leaving a stale goal after a successful edit.
      await tx.$queryRaw`SELECT "Set".id FROM "Set" JOIN "Session" ON "Session".id = "Set"."sessionId" WHERE "Set".id = ${params.id} AND "Session"."userId" = ${userId} FOR UPDATE OF "Set"`;
      const set = await tx.set.findFirst({
        where: { id: params.id, session: { userId } },
        include: {
          session: { select: { finishedAt: true } },
          exercise: { select: { category: true } },
        },
      });
      if (!set) {
        throw new ApiError(404, 'Set not found.');
      }
      if (set.session.finishedAt && !amend) {
        throw new ApiError(400, 'Session already finished.');
      }
      if (!set.session.finishedAt && amend) {
        throw new ApiError(409, 'This session is still in progress.');
      }

      // Optional expected-value token (Phase 3): refuse a stale edit under
      // the same row locks instead of overwriting another tab's change.
      if (data.expected) {
        if ('weight' in data) {
          const expected = data.expected;
          const typedChanged =
            (expected.enteredWeight !== undefined &&
              expected.enteredWeight !== set.enteredWeight) ||
            (expected.enteredUnit !== undefined && expected.enteredUnit !== set.enteredUnit);
          if (
            Math.abs(set.weight - expected.weight) > 1e-9 ||
            set.reps !== expected.reps ||
            set.rir !== expected.rir ||
            typedChanged
          ) {
            throw new ApiError(
              409,
              'This set changed in another tab. Reload the editor and try again.',
            );
          }
        } else {
          const expected = data.expected;
          const changed =
            set.durationSec !== expected.durationSec ||
            set.distanceM !== expected.distanceM ||
            set.avgHr !== expected.avgHr ||
            set.maxHr !== expected.maxHr ||
            (expected.speedKmh !== undefined && set.speedKmh !== expected.speedKmh) ||
            (expected.inclinePct !== undefined && set.inclinePct !== expected.inclinePct) ||
            (expected.resistanceLevel !== undefined &&
              set.resistanceLevel !== expected.resistanceLevel);
          if (changed) {
            throw new ApiError(
              409,
              'This set changed in another tab. Reload the editor and try again.',
            );
          }
        }
      }

      const isCardio = set.exercise.category === 'CARDIO';
      if ('weight' in data) {
        if (isCardio) {
          throw new ApiError(400, 'Cardio sets cannot be edited with strength fields.');
        }
        await lockExerciseGoal(tx, userId, set.exerciseId);
        // Typed load truth: when the user's entered decimal + unit is sent,
        // it is the source of truth and the canonical kg weight is derived
        // from it (rejecting a payload whose two forms disagree). A weight
        // change without typed data clears stale typed metadata; an unchanged
        // weight keeps the stored typed value byte-for-byte.
        let nextWeight = data.weight;
        let typedUpdate: { enteredWeight?: string | null; enteredUnit?: string | null } = {};
        if (data.enteredLoad) {
          let parsed: ReturnType<typeof typedLoad>;
          try {
            parsed = typedLoad(data.enteredLoad.value, data.enteredLoad.unit);
          } catch {
            throw new ApiError(400, 'Enter a valid load with at most two decimals.');
          }
          if (parsed.kg > 500) {
            throw new ApiError(400, 'Enter a valid load within the supported range.');
          }
          if (Math.abs(parsed.kg - data.weight) > 0.01) {
            throw new ApiError(400, 'The typed load does not match the stored weight.');
          }
          nextWeight = parsed.kg;
          typedUpdate = { enteredWeight: parsed.value, enteredUnit: parsed.unit };
        } else if (Math.abs(data.weight - set.weight) > 1e-9) {
          typedUpdate = { enteredWeight: null, enteredUnit: null };
        }
        const row = await tx.set.update({
          where: { id: set.id, session: { userId } },
          data: {
            weight: nextWeight,
            reps: data.reps,
            rir: data.rir,
            ...typedUpdate,
            ...(amend && data.isWarmup !== undefined ? { isWarmup: data.isWarmup } : {}),
            ...(amend && data.isDropSet !== undefined ? { isDropSet: data.isDropSet } : {}),
          },
        });
        await rederiveGoalAchievement(tx, userId, set.exerciseId, true);
        return row;
      }

      if (!isCardio) {
        throw new ApiError(400, 'A strength set needs a weight and reps.');
      }
      if (!amend) {
        throw new ApiError(400, 'Cardio sets cannot be edited during a session.');
      }
      // Stored like the create route stores a cardio set: weight 0 and reps 1
      // stay as they are, only the cardio fields change. The recorded track
      // of an imported activity (Set.track) is left as it is: the lifter is
      // correcting the summary, and the recording remains what the device saw.
      return tx.set.update({
        where: { id: set.id, session: { userId } },
        data: {
          durationSec: data.durationSec,
          distanceM: data.distanceM ?? null,
          avgHr: data.avgHr ?? null,
          maxHr: data.maxHr ?? null,
          // Machine settings (issue #558, slice 3): absent leaves the stored
          // value, null clears it (cardioSetPatchSchema).
          speedKmh: data.speedKmh,
          inclinePct: data.inclinePct,
          resistanceLevel: data.resistanceLevel,
          ...(data.isWarmup !== undefined ? { isWarmup: data.isWarmup } : {}),
        },
      });
    });

    return NextResponse.json(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

// DELETE /api/sets/[id]: deletes a set (e.g. an input mistake).
// The user can then re-enter it; value corrections use PATCH above.
export async function DELETE(_req: Request, props: Params) {
  const params = await props.params;
  try {
    const userId = await requireApiUserId();
    await runSerializableSetTransaction(async (tx) => {
      await tx.$queryRaw`SELECT "Set".id FROM "Set" JOIN "Session" ON "Session".id = "Set"."sessionId" WHERE "Set".id = ${params.id} AND "Session"."userId" = ${userId} FOR UPDATE OF "Set"`;
      const set = await tx.set.findFirst({
        where: { id: params.id, session: { userId } },
      });
      if (!set) {
        throw new ApiError(404, 'Set not found.');
      }

      await lockExerciseGoal(tx, userId, set.exerciseId);
      await tx.set.delete({ where: { id: params.id, session: { userId } } });
      await rederiveGoalAchievement(tx, userId, set.exerciseId, false);
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
