import { Buffer } from 'node:buffer';
import { randomBytes } from 'node:crypto';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { Prisma } from '@/prisma/generated/client';
import {
  ExerciseCategory,
  EquipmentType,
  MessageRole,
  MuscleGroup,
  ProgramKind,
  Sex,
  TrainingGoal,
  WeightUnit,
  DistanceUnitPreference,
  EffortScale,
} from '@/lib/prisma-client';
import { db } from '@/lib/db';
import { ApiError, handleApiError, readJsonWithCap, requireApiUserId } from '@/lib/api';
import { MAX_EXERCISE_BLOCK } from '@/lib/exercise-blocks';
import {
  AVG_HR_MAX,
  AVG_HR_MIN,
  MAX_DISTANCE_M,
  MAX_DURATION_SEC,
  MAX_HR_MAX,
  MAX_HR_MIN,
} from '@/lib/cardio';
import {
  TARGET_HR_MAX,
  TARGET_HR_MIN,
  TARGET_RPE_MAX,
  TARGET_RPE_MIN,
  targetHeartRateRange,
} from '@/lib/cardio-target';
import {
  MACHINE_RESISTANCE_MAX,
  MACHINE_RESISTANCE_MIN,
  MACHINE_SPEED_KMH_MAX,
} from '@/lib/cardio-machine';
import { machineInclinePctSchema } from '@/lib/schemas/cardio-machine';
import { parseExerciseMachineKey, parseMachineKey } from '@/lib/machines';
import {
  defaultMachinePreferences,
  parseMachinePreferencesInput,
  preferencesFromRow,
  preferencesToRow,
} from '@/lib/machines-preferences';
import { MAX_SUPERSET_GROUP, MIN_SUPERSET_GROUP } from '@/lib/supersets';
import { sorenessSchema } from '@/lib/schemas/readiness';
import {
  sessionAvgHrSchema,
  sessionHrTrackSchema,
  sessionMaxHrSchema,
} from '@/lib/schemas/watch-file';
import { gymWeightListSchema } from '@/lib/schemas/gym';
import { lockMachineUser } from '@/lib/machines-server';
import {
  buildNativeBackup,
  findForbiddenBackupKey,
  validateNativeBackup,
  type NativeBackup,
} from '@/lib/backup-native';
import {
  GYM_EQUIPMENT_IMAGE_MIME_TYPES,
  MAX_GYM_EQUIPMENT_PER_GYM,
  decodeGymEquipmentImage,
} from '@/lib/gym-equipment';
import { IMPORT_KEY_PATTERN, MCP_IMPORT_KEY_MAX_CHARS } from '@/lib/mcp/limits';

// ============================================================
// Backup / Import JSON (LOT 11, completed by issue #168)
// ============================================================
// The export covers every entity tied to the user; the import recreates the
// content for the current user with fresh cuid ids (relations are re-linked
// by name), so it does not break uniqueness constraints or pollute another
// user.
//
// Export inventory - systematic check against prisma/schema.prisma. When a
// model or column is added to the schema, extend BOTH the export and the
// import below, bump VERSION, and keep older versions importable.
//
// Exported models and fields:
// - User: profile fields (displayName, bodyweight, bodyweightGoalKg, sex,
//   heightCm, goal, weeklyFrequency, unit, distanceUnit (v14, issue #582),
//   effortScale, deloadUntil). email/createdAt ride along for
//   reference but are NEVER imported (they identify the importing account).
// - Exercise: name, muscleGroup, category, defaultRestSec, notes,
//   usesBodyweight, equipmentType, isFavorite.
// - Program / Workout / ProgramExercise: all user content incl supersetGroup
//   and the cardio target (v12, issue #558: targetDurationSec, targetDistanceM;
//   v15, slice 2: targetRpe, targetHrMin, targetHrMax; v16, slice 3:
//   targetSpeedKmh, targetInclinePct, targetResistanceLevel).
// - Session / Set: all user content incl durationSec, distanceM, avgHr, block
//   and the machine settings of a cardio set (v16, issue #558 slice 3:
//   speedKmh, inclinePct, resistanceLevel).
// - Session.freestyle and SessionExercise (v10, issue #388): the marker and
//   the exercise list of a freestyle session, re-linked to the exercise by name.
// - Session.avgHr / maxHr / hrTrack (v11, issue #562): the heart rate of an
//   attached watch recording.
// - Set.watchAvgHr / watchMaxHr (v13, issue #576): the heart rate of a set
//   read from that recording.
// - Session.importKey (v17, issue #632): the key of a session an agent logged
//   through MCP log_session, so a retried import after a restore returns the
//   restored session instead of writing a duplicate.
// - Program.kind and Workout.draftId (v18, issue #611): the marker of the
//   "Plan today for me" generated sessions program and the draft id of each
//   workout its Start step saved, so a restore keeps that program found by
//   its marker and its generated workouts prunable.
// - Saved Gym profiles plus physical GymEquipment, equipment-to-exercise links,
//   and uploaded/external equipment images.
// - CoachSession, ExerciseGoal, BodyweightEntry, ReadinessCheckin,
//   Conversation / Message: all user content.
//
// Intentionally excluded:
// - User.id / email / passwordHash / createdAt (identity + credentials of the
//   importing account; restoring them would hijack or corrupt the account).
// - Every row id (regenerated on import; relations re-linked by name).
// - Program.createdAt / Program.updatedAt and Exercise.createdAt (server-side
//   bookkeeping with no user-facing meaning; reset to the import time).

const VERSION = 22;

// Hard cap on the import body size, enforced while reading the stream (the
// Content-Length header is attacker-controlled). Generous: a decade of daily
// training exports to a few MB.
const MAX_BACKUP_BYTES = 50 * 1024 * 1024;
const BACKUP_TOO_LARGE_MESSAGE =
  'This backup is larger than the maximum restorable backup size. Reduce uploaded gym equipment images and try again.';

// GET /api/backup: returns an exportable JSON.
export async function GET() {
  try {
    const userId = await requireApiUserId();

    const [imageBudget] = await db.$queryRaw<Array<{ encodedBytes: bigint }>>`
      SELECT COALESCE(SUM(4 * CEIL(OCTET_LENGTH(e."imageData")::numeric / 3)), 0)::bigint AS "encodedBytes"
      FROM "GymEquipment" e
      INNER JOIN "Gym" g ON g.id = e."gymId"
      WHERE g."userId" = ${userId} AND e."imageData" IS NOT NULL
    `;
    if ((imageBudget?.encodedBytes ?? 0n) >= BigInt(MAX_BACKUP_BYTES)) {
      throw new ApiError(413, BACKUP_TOO_LARGE_MESSAGE);
    }

    const [
      user,
      programs,
      exercises,
      sessions,
      coachSessions,
      exerciseGoals,
      bodyweightEntries,
      readinessCheckins,
      conversations,
      gyms,
      machinePreference,
      nativeDevices,
      nativeReceipts,
      nativeSamples,
      nativeReviews,
      serverInstance,
    ] = await Promise.all([
      db.user.findUnique({
        where: { id: userId },
        select: {
          email: true,
          createdAt: true,
          displayName: true,
          bodyweight: true,
          bodyweightGoalKg: true,
          sex: true,
          heightCm: true,
          goal: true,
          weeklyFrequency: true,
          unit: true,
          distanceUnit: true,
          effortScale: true,
          deloadUntil: true,
          activeGymId: true,
          nativeAccountBinding: true,
          ownerGeneration: true,
        },
      }),
      db.program.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: {
          workouts: {
            orderBy: { order: 'asc' },
            include: {
              exercises: {
                orderBy: { order: 'asc' },
                include: { exercise: { select: { name: true } } },
              },
            },
          },
        },
      }),
      db.exercise.findMany({ where: { userId }, orderBy: { name: 'asc' } }),
      db.session.findMany({
        where: { userId },
        orderBy: { startedAt: 'asc' },
        include: {
          sets: {
            orderBy: [{ exerciseId: 'asc' }, { setNumber: 'asc' }],
            include: { gymEquipment: { select: { name: true } } },
          },
          exercises: { orderBy: { order: 'asc' } },
        },
      }),
      db.coachSession.findMany({ where: { userId }, orderBy: { createdAt: 'asc' } }),
      db.exerciseGoal.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: { exercise: { select: { name: true } } },
      }),
      db.bodyweightEntry.findMany({
        where: { userId },
        orderBy: { measuredAt: 'asc' },
      }),
      db.readinessCheckin.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
      }),
      db.conversation.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: { messages: { orderBy: { createdAt: 'asc' } } },
      }),
      db.gym.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        include: {
          equipment: {
            orderBy: { name: 'asc' },
            include: { exerciseLinks: { include: { exercise: { select: { name: true } } } } },
          },
          exerciseConfigs: { include: { exercise: { select: { name: true } } } },
        },
      }),
      db.machinePreference.findUnique({ where: { userId } }),
      db.nativeDevice.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      db.nativeHealthReceipt.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      db.nativeHealthSample.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      db.nativeHealthReview.findMany({
        where: { userId },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      }),
      db.serverInstance.findUnique({ where: { key: 'singleton' } }),
    ]);

    if (!user) throw new ApiError(404, 'User not found.');

    const dump = {
      version: VERSION,
      exportedAt: new Date().toISOString(),
      user: { email: user.email, createdAt: user.createdAt },
      // Profile fields restored onto the importing account (new in v2).
      profile: {
        displayName: user.displayName,
        bodyweight: user.bodyweight,
        // New in v6 (issue #398); absent from older backups.
        bodyweightGoalKg: user.bodyweightGoalKg,
        sex: user.sex,
        heightCm: user.heightCm,
        goal: user.goal,
        weeklyFrequency: user.weeklyFrequency,
        unit: user.unit,
        // New in v14 (issue #582); absent from older backups. null = automatic.
        distanceUnit: user.distanceUnit,
        // New in v9 (issue #390); absent from older backups.
        effortScale: user.effortScale,
        deloadUntil: user.deloadUntil?.toISOString() ?? null,
        activeGymName: gyms.find((gym) => gym.id === user.activeGymId)?.name ?? null,
      },
      // New in v20: machine plan/display preferences; absent from older backups
      // and restored to defaults when missing. No pairing tokens live here.
      machinePreferences: machinePreference
        ? preferencesFromRow(machinePreference)
        : defaultMachinePreferences(),
      exercises: exercises.map((e) => ({
        name: e.name,
        muscleGroup: e.muscleGroup,
        category: e.category,
        defaultRestSec: e.defaultRestSec,
        notes: e.notes,
        usesBodyweight: e.usesBodyweight,
        equipmentType: e.equipmentType,
        // New in v7 (issue #404); absent from older backups.
        isFavorite: e.isFavorite,
        // New in v19: stable machine variant identity for Machine Day.
        machineKey: e.machineKey,
      })),
      gyms: gyms.map((gym) => ({
        name: gym.name,
        dumbbellWeights: gym.dumbbellWeights,
        plateWeights: gym.plateWeights,
        barWeights: gym.barWeights,
        equipment: gym.equipment.map((item) => ({
          name: item.name,
          equipmentType: item.equipmentType,
          description: item.description,
          manufacturer: item.manufacturer,
          modelName: item.modelName,
          quantity: item.quantity,
          weightOptions: item.weightOptions,
          // New in v19: Repnotch physical machine setup so a backup keeps
          // seat, notes, step and real stack pins for every machine.
          machineKey: item.machineKey,
          seatPosition: item.seatPosition,
          setupNotes: item.setupNotes,
          stepKg: item.stepKg,
          // New in v21: optional repeatable human alias and archive marker.
          alias: item.alias,
          archivedAt: item.archivedAt?.toISOString() ?? null,
          imageUrl: item.imageUrl,
          imageMimeType: item.imageMimeType,
          imageBase64: item.imageData ? Buffer.from(item.imageData).toString('base64') : null,
          exerciseNames: item.exerciseLinks.map((link) => link.exercise.name),
        })),
        exerciseConfigs: gym.exerciseConfigs.map((config) => ({
          exerciseName: config.exercise.name,
          isAvailable: config.isAvailable,
          weightOptions: config.weightOptions,
        })),
      })),
      programs: programs.map((p) => ({
        name: p.name,
        description: p.description,
        phase: p.phase,
        isActive: p.isActive,
        startDate: p.startDate.toISOString(),
        endDate: p.endDate?.toISOString() ?? null,
        // New in v18 (issue #611): STANDARD, or GENERATED_SESSIONS for the
        // program "Plan today for me" saves its sessions in.
        kind: p.kind,
        workouts: p.workouts.map((w) => ({
          name: w.name,
          dayOfWeek: w.dayOfWeek,
          order: w.order,
          // New in v18 (issue #611): the draft id of a workout saved by the
          // Plan today Start step; null on every other workout.
          draftId: w.draftId,
          exercises: w.exercises.map((pe) => ({
            exerciseName: pe.exercise.name,
            order: pe.order,
            targetSets: pe.targetSets,
            targetRepsMin: pe.targetRepsMin,
            targetRepsMax: pe.targetRepsMax,
            targetRIR: pe.targetRIR,
            restSec: pe.restSec,
            autoregulationMode: pe.autoregulationMode,
            fatigueRate: pe.fatigueRate,
            loadAdjustmentPct: pe.loadAdjustmentPct,
            tempo: pe.tempo,
            notes: pe.notes,
            supersetGroup: pe.supersetGroup,
            // New in v12 (issue #558): the cardio target of a CARDIO
            // exercise; null on every other row and absent from older backups.
            targetDurationSec: pe.targetDurationSec,
            targetDistanceM: pe.targetDistanceM,
            // New in v15 (issue #558, slice 2): the intensity of that target.
            targetRpe: pe.targetRpe,
            targetHrMin: pe.targetHrMin,
            targetHrMax: pe.targetHrMax,
            // New in v16 (issue #558, slice 3): the machine settings of it.
            targetSpeedKmh: pe.targetSpeedKmh,
            targetInclinePct: pe.targetInclinePct,
            targetResistanceLevel: pe.targetResistanceLevel,
          })),
        })),
      })),
      sessions: sessions.map((s) => ({
        programName: programs.find((p) => p.id === s.programId)?.name ?? null,
        workoutName:
          programs.flatMap((p) => p.workouts).find((w) => w.id === s.workoutId)?.name ?? null,
        startedAt: s.startedAt.toISOString(),
        finishedAt: s.finishedAt?.toISOString() ?? null,
        notes: s.notes,
        gymName: gyms.find((gym) => gym.id === s.gymId)?.name ?? null,
        // New in v10 (issue #388): the freestyle marker and the list of a
        // freestyle session (empty for a session run from a workout); both
        // absent from older backups.
        freestyle: s.freestyle,
        // New in v11 (issue #562): heart rate of an attached watch recording
        // (null without one); absent from older backups.
        avgHr: s.avgHr,
        maxHr: s.maxHr,
        hrTrack: s.hrTrack,
        // New in v17 (issue #632): the MCP log_session key (null for a
        // session logged any other way); absent from older backups.
        importKey: s.importKey,
        // New in v21: calendar metadata captured on the walk/session.
        localDate: s.localDate,
        timeZone: s.timeZone,
        datePrecision: s.datePrecision,
        exercises: s.exercises.flatMap((row) => {
          const exerciseName = exercises.find((e) => e.id === row.exerciseId)?.name;
          return exerciseName
            ? [
                {
                  exerciseName,
                  order: row.order,
                  targetSets: row.targetSets,
                  targetRepsMin: row.targetRepsMin,
                  targetRepsMax: row.targetRepsMax,
                  targetRIR: row.targetRIR,
                  restSec: row.restSec,
                },
              ]
            : [];
        }),
        sets: s.sets.map((set) => ({
          exerciseName: exercises.find((e) => e.id === set.exerciseId)?.name ?? null,
          gymEquipmentName: set.gymEquipment?.name ?? null,
          equipmentNameSnapshot: set.equipmentNameSnapshot,
          equipmentLoadSnapshot: set.equipmentLoadSnapshot,
          setNumber: set.setNumber,
          weight: set.weight,
          // New in v21: exact typed load input/unit metadata.
          enteredWeight: set.enteredWeight,
          enteredUnit: set.enteredUnit,
          reps: set.reps,
          rir: set.rir,
          durationSec: set.durationSec,
          distanceM: set.distanceM,
          // New in v22: explicit optional cardio modality and typed distance
          // metadata from manual logging; absent/legacy rows stay untouched.
          cardioActivity: set.cardioActivity,
          enteredDistance: set.enteredDistance,
          enteredDistanceUnit: set.enteredDistanceUnit,
          avgHr: set.avgHr,
          maxHr: set.maxHr,
          // New in v16 (issue #558, slice 3): the machine settings a cardio
          // set was logged with; absent from older backups.
          speedKmh: set.speedKmh,
          inclinePct: set.inclinePct,
          resistanceLevel: set.resistanceLevel,
          // New in v13 (issue #576); absent from older backups.
          watchAvgHr: set.watchAvgHr,
          watchMaxHr: set.watchMaxHr,
          notes: set.notes,
          isWarmup: set.isWarmup,
          isDropSet: set.isDropSet,
          // New in v8 (issue #429); absent from older backups.
          block: set.block,
          completedAt: set.completedAt.toISOString(),
        })),
      })),
      coachSessions: coachSessions.map((c) => ({
        weekStart: c.weekStart.toISOString(),
        weekEnd: c.weekEnd.toISOString(),
        prompt: c.prompt,
        response: c.response,
        appliedAt: c.appliedAt?.toISOString() ?? null,
        createdAt: c.createdAt.toISOString(),
      })),
      exerciseGoals: exerciseGoals.map((g) => ({
        exerciseName: g.exercise.name,
        targetWeight: g.targetWeight,
        targetReps: g.targetReps,
        createdAt: g.createdAt.toISOString(),
        achievedAt: g.achievedAt?.toISOString() ?? null,
      })),
      bodyweightEntries: bodyweightEntries.map((b) => ({
        weightKg: b.weightKg,
        measuredAt: b.measuredAt.toISOString(),
        note: b.note,
      })),
      readinessCheckins: readinessCheckins.map((r) => ({
        readiness: r.readiness,
        sleepQuality: r.sleepQuality,
        soreness: r.soreness,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
      conversations: conversations.map((c) => ({
        title: c.title,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
        messages: c.messages.map((m) => ({
          role: m.role,
          content: m.content,
          createdAt: m.createdAt.toISOString(),
        })),
      })),
      // New in v21: portable native Health provenance, imported links and
      // owner review decisions. Never contains tokens, token hashes, pairing
      // codes/challenges, cookies or ephemeral Watch leases.
      native: buildNativeBackup({
        userId,
        binding: user.nativeAccountBinding,
        instanceId: serverInstance?.instanceId ?? null,
        devices: nativeDevices,
        receipts: nativeReceipts,
        samples: nativeSamples,
        reviews: nativeReviews,
        sessionIndexById: new Map(sessions.map((session, index) => [session.id, index])),
        bodyweightIndexById: new Map(bodyweightEntries.map((entry, index) => [entry.id, index])),
        gymNameById: new Map(gyms.map((gym) => [gym.id, gym.name])),
      }),
    };

    const filename = `gymcoach-backup-${new Date().toISOString().slice(0, 10)}.json`;
    const serialized = JSON.stringify(dump, null, 2);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_BACKUP_BYTES) {
      throw new ApiError(413, BACKUP_TOO_LARGE_MESSAGE);
    }
    return new NextResponse(serialized, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

// ------------------------------------------------------------
// Import
// ------------------------------------------------------------
// The payload is untrusted user input (an uploaded file): every value is
// bounded, every date must parse, arrays are capped, and the whole body is
// size-capped while being read. Version 1 files (pre-#168) stay importable:
// every field/model added in v2 is optional and defaults to null/absent.

// A date string that must actually parse AND fall within PostgreSQL's
// timestamp range. JS Date.parse accepts dates far outside it (e.g. year
// 275760), which would pass Zod and then throw deep in Prisma as a 500; we
// reject them here so a malformed file is a clean 400 with the user's data
// untouched (the route's documented contract).
const dateString = z
  .string()
  .max(40)
  .refine(
    (s) => {
      const t = Date.parse(s);
      if (Number.isNaN(t)) return false;
      // Postgres timestamp years run 4713 BC .. 294276 AD; JS Date itself
      // caps at +/-8.64e15 ms. Bound to years [1, 9999] - well within both
      // and far beyond any real training date.
      const year = new Date(t).getUTCFullYear();
      return year >= 1 && year <= 9999;
    },
    { message: 'Invalid or out-of-range date' },
  );

const machineKeySchema = z
  .string()
  .max(120)
  .refine((value) => parseMachineKey(value) !== null, { message: 'Invalid machine key' })
  .nullable()
  .optional();

const exerciseMachineKeySchema = z
  .string()
  .max(120)
  .refine((value) => parseExerciseMachineKey(value) !== null, {
    message: 'Invalid exercise machine key',
  })
  .nullable()
  .optional();

const nativePayloadSchema = z.record(z.string(), z.unknown()).nullable().optional();
const nativeBackupSchema = z.object({
  binding: z.string().max(120).nullable(),
  instanceId: z.string().max(120).nullable(),
  devices: z
    .array(
      z.object({
        portableId: z.string().min(1).max(120),
        sourceId: z.string().min(1).max(120),
        deviceId: z.string().max(120).nullable().optional(),
        bindingRef: z.string().max(120).nullable().optional(),
        epoch: z.number().int().min(1).max(1_000_000),
        name: z.string().max(80),
        scopes: z.array(z.string().max(60)).max(10).optional(),
        bodyMassOptIn: z.boolean().optional(),
        createdAt: dateString,
      }),
    )
    .max(100),
  receipts: z
    .array(
      z.object({
        portableId: z.string().min(1).max(120),
        devicePortableId: z.string().max(120).nullable().optional(),
        operationId: z.string().min(1).max(120),
        sourceId: z.string().min(1).max(120),
        kind: z.string().min(1).max(60),
        fingerprint: z.string().min(1).max(200),
        eventAt: dateString,
        status: z.string().min(1).max(60),
        reason: z.string().max(80).nullable().optional(),
        protocolVersion: z.number().int().min(1).max(2).optional(),
        sampleKey: z.string().max(128).nullable().optional(),
        instanceId: z.string().max(120).nullable().optional(),
        reviewPortableId: z.string().max(120).nullable().optional(),
        sessionIndex: z.number().int().min(0).nullable().optional(),
        bodyweightIndex: z.number().int().min(0).nullable().optional(),
        createdAt: dateString,
      }),
    )
    .max(50000),
  samples: z
    .array(
      z.object({
        portableId: z.string().min(1).max(120),
        instanceId: z.string().min(1).max(120),
        sampleKey: z.string().min(1).max(128),
        kind: z.string().min(1).max(60),
        sourceId: z.string().min(1).max(120),
        eventAt: dateString,
        sessionIndex: z.number().int().min(0).nullable().optional(),
        bodyweightIndex: z.number().int().min(0).nullable().optional(),
        receiptPortableId: z.string().max(120).nullable().optional(),
        tombstone: z.boolean().optional(),
        tombstoneAt: dateString.nullable().optional(),
        provenance: z.string().max(80).nullable().optional(),
        createdAt: dateString,
      }),
    )
    .max(50000),
  reviews: z
    .array(
      z.object({
        portableId: z.string().min(1).max(120),
        instanceId: z.string().min(1).max(120),
        sampleKey: z.string().max(128).nullable().optional(),
        samplePortableId: z.string().max(120).nullable().optional(),
        receiptPortableId: z.string().max(120).nullable().optional(),
        devicePortableId: z.string().max(120).nullable().optional(),
        kind: z.string().min(1).max(60),
        reason: z.string().min(1).max(80),
        state: z.string().min(1).max(40),
        revision: z.number().int().min(1).max(100000),
        payload: nativePayloadSchema,
        payloadSessionRefs: z
          .object({
            existingSessionId: z.number().int().min(0).nullable().optional(),
            linkedSessionId: z.number().int().min(0).nullable().optional(),
            importedSessionId: z.number().int().min(0).nullable().optional(),
          })
          .strict()
          .optional(),
        payloadBodyweightRefs: z
          .object({
            existingEntryId: z.number().int().min(0).nullable().optional(),
            existingBodyweightEntryId: z.number().int().min(0).nullable().optional(),
            linkedBodyweightEntryId: z.number().int().min(0).nullable().optional(),
          })
          .strict()
          .optional(),
        eventAt: dateString.nullable().optional(),
        resolution: z.string().max(80).nullable().optional(),
        resolutionNote: z.string().max(500).nullable().optional(),
        resolutionIdempotencyKey: z.string().max(160).nullable().optional(),
        resolutionFingerprint: z
          .string()
          .regex(/^[0-9a-fA-F]{64}$/)
          .nullable()
          .optional(),
        linkedSessionIndex: z.number().int().min(0).nullable().optional(),
        linkedBodyweightIndex: z.number().int().min(0).nullable().optional(),
        provenance: z.string().max(80).nullable().optional(),
        sourceOperationId: z.string().max(120).nullable().optional(),
        createdAt: dateString,
        updatedAt: dateString,
        resolvedAt: dateString.nullable().optional(),
      }),
    )
    .max(50000),
});

const importSchema = z.object({
  version: z.number().int().min(1).max(VERSION),
  // New in v21: portable native Health provenance (no credentials/pairing).
  native: nativeBackupSchema.optional(),
  // New in v20; absent in v1-v19 backups. Validated strictly below.
  machinePreferences: z.unknown().optional(),
  exercises: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        // A legit export only ever contains valid enum values; rejecting the
        // rest here turns a Prisma 500 into a clean 400.
        muscleGroup: z.nativeEnum(MuscleGroup),
        category: z.nativeEnum(ExerciseCategory),
        defaultRestSec: z.number().int().min(15).max(600),
        notes: z.string().max(2000).nullable().optional(),
        // v2; absent in v1 backups.
        usesBodyweight: z.boolean().optional(),
        // v3; absent in older backups.
        equipmentType: z.nativeEnum(EquipmentType).optional(),
        // v7; absent in older backups.
        isFavorite: z.boolean().optional(),
        // v19; absent in older backups.
        machineKey: exerciseMachineKeySchema,
      }),
    )
    .max(2000),
  programs: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(200),
        description: z.string().max(5000).nullable().optional(),
        phase: z.string().max(100),
        isActive: z.boolean(),
        startDate: dateString,
        endDate: dateString.nullable().optional(),
        // v18 (issue #611); absent in older backups (read as STANDARD).
        kind: z.nativeEnum(ProgramKind).optional(),
        workouts: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(200),
              dayOfWeek: z.number().int().min(1).max(7).nullable().optional(),
              order: z.number().int().min(0).max(1000),
              // v18 (issue #611); absent in older backups (read as none).
              // The Start step only ever issues a UUID.
              draftId: z.string().uuid().nullable().optional(),
              exercises: z
                .array(
                  z.object({
                    exerciseName: z.string().max(120),
                    order: z.number().int().min(0).max(1000),
                    targetSets: z.number().int().min(1).max(20),
                    targetRepsMin: z.number().int().min(1).max(50),
                    targetRepsMax: z.number().int().min(1).max(50),
                    targetRIR: z.number().int().min(0).max(5),
                    restSec: z.number().int().min(15).max(600),
                    autoregulationMode: z.enum(['PRESERVE_RIR', 'PRESERVE_REPS']).optional(),
                    fatigueRate: z.number().min(0.25).max(2).nullable().optional(),
                    loadAdjustmentPct: z.number().min(1).max(5).nullable().optional(),
                    tempo: z.string().max(20).nullable().optional(),
                    notes: z.string().max(2000).nullable().optional(),
                    // v2; absent in v1 backups.
                    supersetGroup: z
                      .number()
                      .int()
                      .min(MIN_SUPERSET_GROUP)
                      .max(MAX_SUPERSET_GROUP)
                      .nullable()
                      .optional(),
                    // v12 (issue #558); absent in older backups. Bounds match
                    // the live route's schema and a logged cardio set.
                    targetDurationSec: z
                      .number()
                      .int()
                      .min(1)
                      .max(MAX_DURATION_SEC)
                      .nullable()
                      .optional(),
                    targetDistanceM: z
                      .number()
                      .positive()
                      .max(MAX_DISTANCE_M)
                      .nullable()
                      .optional(),
                    // v15 (issue #558, slice 2); absent in older backups.
                    // Same bounds as the live route's schema.
                    targetRpe: z
                      .number()
                      .int()
                      .min(TARGET_RPE_MIN)
                      .max(TARGET_RPE_MAX)
                      .nullable()
                      .optional(),
                    targetHrMin: z
                      .number()
                      .int()
                      .min(TARGET_HR_MIN)
                      .max(TARGET_HR_MAX)
                      .nullable()
                      .optional(),
                    targetHrMax: z
                      .number()
                      .int()
                      .min(TARGET_HR_MIN)
                      .max(TARGET_HR_MAX)
                      .nullable()
                      .optional(),
                    // v16 (issue #558, slice 3); absent in older backups.
                    // Same bounds as the live route's schema.
                    targetSpeedKmh: z
                      .number()
                      .positive()
                      .max(MACHINE_SPEED_KMH_MAX)
                      .nullable()
                      .optional(),
                    targetInclinePct: machineInclinePctSchema.nullable().optional(),
                    targetResistanceLevel: z
                      .number()
                      .int()
                      .min(MACHINE_RESISTANCE_MIN)
                      .max(MACHINE_RESISTANCE_MAX)
                      .nullable()
                      .optional(),
                  }),
                )
                .max(200),
            }),
          )
          .max(100),
      }),
    )
    .max(200),
  sessions: z
    .array(
      z.object({
        programName: z.string().max(200).nullable().optional(),
        workoutName: z.string().max(200).nullable().optional(),
        startedAt: dateString,
        finishedAt: dateString.nullable().optional(),
        notes: z.string().max(5000).nullable().optional(),
        gymName: z.string().max(80).nullable().optional(),
        // v10 (issue #388): freestyle marker and exercise list of a freestyle
        // session; absent in older backups (read as false / no list). Bounds
        // match the live route's schema.
        freestyle: z.boolean().optional(),
        // v11 (issue #562): heart rate of an attached watch recording; absent
        // in older backups (read as none). Same bounds as the live route.
        avgHr: sessionAvgHrSchema.nullable().optional(),
        maxHr: sessionMaxHrSchema.nullable().optional(),
        hrTrack: sessionHrTrackSchema.nullable().optional(),
        // v17 (issue #632): the MCP log_session key, under the tool's own
        // bounds; absent in older backups (read as none).
        importKey: z
          .string()
          .min(1)
          .max(MCP_IMPORT_KEY_MAX_CHARS)
          .regex(IMPORT_KEY_PATTERN)
          .nullable()
          .optional(),
        // New in v21: walk/session calendar metadata.
        localDate: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable()
          .optional(),
        timeZone: z.string().min(1).max(64).nullable().optional(),
        datePrecision: z.enum(['date-only', 'interval']).nullable().optional(),
        exercises: z
          .array(
            z.object({
              exerciseName: z.string().max(120),
              order: z.number().int().min(0).max(1000),
              targetSets: z.number().int().min(1).max(20),
              targetRepsMin: z.number().int().min(1).max(50),
              targetRepsMax: z.number().int().min(1).max(50),
              targetRIR: z.number().int().min(0).max(5),
              restSec: z.number().int().min(15).max(600),
            }),
          )
          .max(100)
          .optional(),
        sets: z
          .array(
            z.object({
              exerciseName: z.string().max(120).nullable(),
              gymEquipmentName: z.string().max(120).nullable().optional(),
              equipmentNameSnapshot: z.string().max(120).nullable().optional(),
              equipmentLoadSnapshot: z.record(z.string(), z.unknown()).nullable().optional(),
              setNumber: z.number().int().min(1).max(1000),
              weight: z.number().min(0).max(5000),
              // New in v21: exact typed load metadata.
              enteredWeight: z.string().max(10).nullable().optional(),
              enteredUnit: z.enum(['lb', 'kg']).nullable().optional(),
              reps: z.number().int().min(0).max(1000),
              rir: z.number().int().min(0).max(10).nullable().optional(),
              // v2 cardio fields; absent in v1 backups.
              durationSec: z.number().int().min(1).max(MAX_DURATION_SEC).nullable().optional(),
              distanceM: z.number().min(0).max(MAX_DISTANCE_M).nullable().optional(),
              // New in v22: explicit selected cardio modality + typed distance.
              cardioActivity: z
                .enum(['walk', 'treadmill', 'bike', 'elliptical'])
                .nullable()
                .optional(),
              enteredDistance: z
                .string()
                .regex(/^\d+(?:\.\d{1,2})?$/)
                .max(16)
                .nullable()
                .optional(),
              enteredDistanceUnit: z.enum(['mi', 'km']).nullable().optional(),
              avgHr: z.number().int().min(AVG_HR_MIN).max(AVG_HR_MAX).nullable().optional(),
              maxHr: z.number().int().min(MAX_HR_MIN).max(MAX_HR_MAX).nullable().optional(),
              // v16 (issue #558, slice 3): machine settings of a cardio set,
              // under the bounds of the live route; absent in older backups.
              speedKmh: z.number().positive().max(MACHINE_SPEED_KMH_MAX).nullable().optional(),
              inclinePct: machineInclinePctSchema.nullable().optional(),
              resistanceLevel: z
                .number()
                .int()
                .min(MACHINE_RESISTANCE_MIN)
                .max(MACHINE_RESISTANCE_MAX)
                .nullable()
                .optional(),
              // v13 (issue #576): heart rate of the set read from the attached
              // watch recording; absent in older backups, read as NULL.
              watchAvgHr: z.number().int().min(AVG_HR_MIN).max(AVG_HR_MAX).nullable().optional(),
              watchMaxHr: z.number().int().min(MAX_HR_MIN).max(MAX_HR_MAX).nullable().optional(),
              notes: z.string().max(2000).nullable().optional(),
              isWarmup: z.boolean(),
              isDropSet: z.boolean(),
              // v8 (issue #429): block of a deliberately repeated exercise;
              // absent in older backups, read as NULL.
              block: z.number().int().min(0).max(MAX_EXERCISE_BLOCK).nullable().optional(),
              completedAt: dateString,
            }),
          )
          .max(1000),
      }),
    )
    .max(20000),
  coachSessions: z
    .array(
      z.object({
        weekStart: dateString,
        weekEnd: dateString,
        prompt: z.string().max(200_000),
        response: z.string().max(200_000),
        appliedAt: dateString.nullable().optional(),
        createdAt: dateString,
      }),
    )
    .max(5000)
    .optional(),
  // Everything below is new in v2 and absent from v1 backups.
  profile: z
    .object({
      displayName: z.string().trim().min(1).max(80).nullable().optional(),
      bodyweight: z.number().min(20).max(300).nullable().optional(),
      bodyweightGoalKg: z.number().min(20).max(300).nullable().optional(),
      sex: z.nativeEnum(Sex).nullable().optional(),
      heightCm: z.number().int().min(100).max(250).nullable().optional(),
      goal: z.nativeEnum(TrainingGoal).nullable().optional(),
      weeklyFrequency: z.number().int().min(1).max(14).nullable().optional(),
      unit: z.nativeEnum(WeightUnit).optional(),
      // v14 (issue #582); absent in older backups, which keep the account's
      // distance unit. null is a value: automatic (follows the weight unit).
      distanceUnit: z.nativeEnum(DistanceUnitPreference).nullable().optional(),
      // v9 (issue #390); absent in older backups, which keep the account's scale.
      effortScale: z.nativeEnum(EffortScale).optional(),
      deloadUntil: dateString.nullable().optional(),
      activeGymName: z.string().max(80).nullable().optional(),
    })
    .optional(),
  gyms: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        // Same normalization as the gym API (rounded, deduped, sorted), so an
        // imported file cannot store a weight array the UI would never write.
        dumbbellWeights: gymWeightListSchema,
        plateWeights: gymWeightListSchema,
        barWeights: gymWeightListSchema,
        equipment: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(120),
              equipmentType: z.nativeEnum(EquipmentType),
              description: z.string().max(4000).nullable().optional(),
              manufacturer: z.string().max(120).nullable().optional(),
              modelName: z.string().max(120).nullable().optional(),
              quantity: z.number().int().min(1).max(100),
              weightOptions: gymWeightListSchema,
              // v19; absent in older backups.
              machineKey: machineKeySchema,
              seatPosition: z.string().max(35).nullable().optional(),
              setupNotes: z.string().max(200).nullable().optional(),
              stepKg: z.number().positive().max(500).nullable().optional(),
              // New in v21.
              alias: z.string().max(60).nullable().optional(),
              archivedAt: dateString.nullable().optional(),
              imageUrl: z
                .string()
                .url()
                .max(2048)
                .nullable()
                .optional()
                .refine((value) => value == null || value.startsWith('https://'), {
                  message: 'Equipment image URL must use HTTPS.',
                }),
              imageMimeType: z.enum(GYM_EQUIPMENT_IMAGE_MIME_TYPES).nullable().optional(),
              imageBase64: z.string().max(7_100_000).nullable().optional(),
              exerciseNames: z.array(z.string().max(120)).max(100),
            }),
          )
          .max(MAX_GYM_EQUIPMENT_PER_GYM)
          .optional(),
        exerciseConfigs: z
          .array(
            z.object({
              exerciseName: z.string().max(120),
              isAvailable: z.boolean(),
              weightOptions: gymWeightListSchema,
            }),
          )
          .max(2000),
      }),
    )
    .max(100)
    .optional(),
  exerciseGoals: z
    .array(
      z.object({
        exerciseName: z.string().max(120),
        targetWeight: z.number().positive().max(1000),
        targetReps: z.number().int().min(1).max(100),
        createdAt: dateString,
        achievedAt: dateString.nullable().optional(),
      }),
    )
    .max(2000)
    .optional(),
  bodyweightEntries: z
    .array(
      z.object({
        weightKg: z.number().min(20).max(300),
        measuredAt: dateString,
        note: z.string().max(500).nullable().optional(),
      }),
    )
    .max(20000)
    .optional(),
  readinessCheckins: z
    .array(
      z.object({
        readiness: z.number().int().min(1).max(5),
        sleepQuality: z.number().int().min(1).max(5),
        soreness: sorenessSchema,
        note: z.string().max(500).nullable().optional(),
        createdAt: dateString,
      }),
    )
    .max(20000)
    .optional(),
  conversations: z
    .array(
      z.object({
        title: z.string().max(200).nullable().optional(),
        createdAt: dateString,
        updatedAt: dateString,
        messages: z
          .array(
            z.object({
              role: z.nativeEnum(MessageRole),
              content: z.string().max(200_000),
              createdAt: dateString,
            }),
          )
          .max(2000),
      }),
    )
    .max(2000)
    .optional(),
});

const importBodySchema = z.object({
  payload: importSchema,
  // Explicit confirmation: replaces all data of the current user.
  confirmReplace: z.literal(true),
});

// POST /api/backup: clears the current user's data and recreates it from the
// payload. Atomic: everything runs in a Prisma transaction, so a failure
// rolls back to the pre-import state.
export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    // Scan the raw JSON tree for forbidden credentials/ephemeral keys BEFORE
    // schema parsing strips unknown object keys, then validate the schema from
    // the same capped body.
    const rawBody = await readJsonWithCap(req, MAX_BACKUP_BYTES);
    const forbiddenKey = findForbiddenBackupKey(rawBody);
    if (forbiddenKey) {
      throw new ApiError(
        400,
        'This backup contains credentials or ephemeral secrets and cannot be restored.',
      );
    }
    const parsedBackup = importBodySchema.safeParse(rawBody);
    if (!parsedBackup.success) {
      throw new ApiError(400, parsedBackup.error.issues[0]?.message ?? 'Invalid data');
    }
    const payload = parsedBackup.data.payload;
    const nativePayload = payload.native as NativeBackup | undefined;
    if (nativePayload) {
      try {
        validateNativeBackup(
          nativePayload,
          {
            sessions: payload.sessions.length,
            bodyweights: (payload.bodyweightEntries ?? []).length,
          },
          payload.version,
        );
      } catch (err) {
        const code = err instanceof Error ? err.message : 'INVALID_NATIVE';
        throw new ApiError(
          400,
          code === 'DUPLICATE_ID'
            ? 'This backup contains duplicate native record IDs.'
            : code === 'SECRET'
              ? 'This backup contains credentials and cannot be restored.'
              : code === 'INVALID_PAYLOAD'
                ? 'This backup contains invalid or unsupported native review data.'
                : 'This backup links native records to sessions or body weights that are not in the backup.',
        );
      }
    }
    // Validate and decode equipment images before taking purge locks so a
    // malformed or hand-edited backup fails before any replacement work starts.
    const preparedEquipmentByGymName = new Map<
      string,
      Array<{
        item: NonNullable<NonNullable<typeof payload.gyms>[number]['equipment']>[number];
        decoded: ReturnType<typeof decodeGymEquipmentImage> | null;
      }>
    >();
    const seenGymNames = new Set<string>();
    for (const gym of payload.gyms ?? []) {
      if (seenGymNames.has(gym.name)) continue;
      seenGymNames.add(gym.name);
      const seenEquipmentNames = new Set<string>();
      const seenMachineKeys = new Set<string>();
      const prepared = [] as NonNullable<ReturnType<typeof preparedEquipmentByGymName.get>>;
      for (const item of gym.equipment ?? []) {
        const equipmentNameKey = item.name.toLocaleLowerCase('en-US');
        if (seenEquipmentNames.has(equipmentNameKey)) {
          throw new ApiError(400, `Duplicate gym equipment name in backup: ${item.name}`);
        }
        seenEquipmentNames.add(equipmentNameKey);
        if (item.machineKey) {
          if (seenMachineKeys.has(item.machineKey)) {
            throw new ApiError(400, `Duplicate machine key in backup: ${item.machineKey}`);
          }
          seenMachineKeys.add(item.machineKey);
        }
        const decoded = item.imageBase64
          ? decodeGymEquipmentImage(item.imageBase64, item.imageMimeType ?? undefined)
          : null;
        prepared.push({ item, decoded });
      }
      preparedEquipmentByGymName.set(gym.name, prepared);
    }

    let importedPreferences = null;
    if (payload.machinePreferences !== undefined) {
      const parsedPreferences = parseMachinePreferencesInput(payload.machinePreferences);
      if (!parsedPreferences.ok) throw new ApiError(400, parsedPreferences.reason);
      importedPreferences = parsedPreferences.value;
    }
    // The legacy importer skips sets with no exercise and falls back to an
    // unlinked machine. Refuse those lossy resolutions for v22 before the
    // purge. Match the exact names and first gym used by the insert below.
    const exerciseNames = new Set(payload.exercises.map((exercise) => exercise.name));
    const equipmentNamesByGym = new Map<string, Set<string>>();
    for (const [gymName, items] of preparedEquipmentByGymName) {
      equipmentNamesByGym.set(gymName, new Set(items.map(({ item }) => item.name)));
    }
    for (const session of payload.sessions) {
      for (const set of session.sets) {
        if (payload.version >= 22) {
          if (!set.exerciseName || !exerciseNames.has(set.exerciseName)) {
            throw new ApiError(400, 'A set refers to an exercise missing from this backup.');
          }
          // A null link is valid for unidentified gear and deleted equipment.
          // Historical snapshots have no authority to relink a machine.
          if (
            set.gymEquipmentName != null &&
            (!session.gymName ||
              !equipmentNamesByGym.get(session.gymName)?.has(set.gymEquipmentName))
          ) {
            throw new ApiError(
              400,
              'A set refers to equipment missing from its gym in this backup.',
            );
          }
        }
        const hasTypedDistance = set.enteredDistance != null || set.enteredDistanceUnit != null;
        if (hasTypedDistance && (set.enteredDistance == null || set.enteredDistanceUnit == null)) {
          throw new ApiError(400, 'This backup contains incomplete cardio distance metadata.');
        }
        if ((set.cardioActivity != null || hasTypedDistance) && set.durationSec == null) {
          throw new ApiError(400, 'This backup contains cardio metadata on a non-cardio set.');
        }
        if (set.enteredDistanceUnit != null && set.distanceM == null) {
          throw new ApiError(400, 'This backup contains a typed distance without a distance.');
        }
      }
    }

    await db.$transaction(
      async (tx) => {
        await lockMachineUser(tx, userId);
        // Fence every pre-restore Watch lease: the owner-wide generation
        // high-water survives, devices/mirrors are replaced revoked, and old
        // Watch generations can never collide with a future lease.
        const mirrorMax = await tx.nativeWatchMirror.aggregate({
          where: { userId },
          _max: { generation: true },
        });
        const preRestoreUser = await tx.user.findUnique({
          where: { id: userId },
          select: { watchMirrorGeneration: true },
        });
        const nextMirrorHighWater = Math.max(
          preRestoreUser?.watchMirrorGeneration ?? 0,
          mirrorMax._max.generation ?? 0,
        );
        // 1. Purge the user's existing data. Order matters where there is no
        //    cascade: sets before sessions and exercises, goals before
        //    exercises. Native provenance is removed before its linked
        //    sessions/body weights so no old pointer can outlive replaced rows.
        await tx.nativeWatchMirror.deleteMany({ where: { userId } });
        await tx.nativeHealthReview.deleteMany({ where: { userId } });
        await tx.nativeHealthSample.deleteMany({ where: { userId } });
        await tx.nativeHealthReceipt.deleteMany({ where: { userId } });
        await tx.nativeDevice.deleteMany({ where: { userId } });
        await tx.nativePairingChallenge.deleteMany({ where: { userId } });
        await tx.machinePreference.deleteMany({ where: { userId } });
        await tx.set.deleteMany({ where: { session: { userId } } });
        // The restore recreates every set under a new id, so the MCP backfill
        // audits of the purged sets could never be undone again: drop them.
        await tx.mcpHistoricalEquipmentBackfillAudit.deleteMany({ where: { userId } });
        await tx.session.deleteMany({ where: { userId } });
        await tx.gym.deleteMany({ where: { userId } });
        await tx.coachSession.deleteMany({ where: { userId } });
        await tx.exerciseGoal.deleteMany({ where: { userId } });
        await tx.bodyweightEntry.deleteMany({ where: { userId } });
        await tx.readinessCheckin.deleteMany({ where: { userId } });
        await tx.conversation.deleteMany({ where: { userId } });
        // workouts/programExercises cascade via Program.
        await tx.program.deleteMany({ where: { userId } });
        await tx.exercise.deleteMany({ where: { userId } });

        // 2. Profile (v2): restore onto the current account. Identity fields
        //    (email, password) are never touched.
        if (payload.profile) {
          const p = payload.profile;
          await tx.user.update({
            where: { id: userId },
            data: {
              ...(p.displayName !== undefined ? { displayName: p.displayName } : {}),
              ...(p.bodyweight !== undefined ? { bodyweight: p.bodyweight } : {}),
              ...(p.bodyweightGoalKg !== undefined ? { bodyweightGoalKg: p.bodyweightGoalKg } : {}),
              ...(p.sex !== undefined ? { sex: p.sex } : {}),
              ...(p.heightCm !== undefined ? { heightCm: p.heightCm } : {}),
              ...(p.goal !== undefined ? { goal: p.goal } : {}),
              ...(p.weeklyFrequency !== undefined ? { weeklyFrequency: p.weeklyFrequency } : {}),
              ...(p.unit !== undefined ? { unit: p.unit } : {}),
              ...(p.distanceUnit !== undefined ? { distanceUnit: p.distanceUnit } : {}),
              ...(p.effortScale !== undefined ? { effortScale: p.effortScale } : {}),
              ...(p.deloadUntil !== undefined
                ? { deloadUntil: p.deloadUntil ? new Date(p.deloadUntil) : null }
                : {}),
            },
          });
        }

        // 3. Recreate the exercises; we keep a name -> id index to link them.
        const exerciseIdByName = new Map<string, string>();
        const seenExerciseMachineKeys = new Set<string>();
        // Names of the CARDIO exercises: only they may carry a cardio target
        // (issue #558), the same rule the live routes enforce.
        const cardioExerciseNames = new Set<string>();
        for (const e of payload.exercises) {
          // Older backups have no machineKey; a malformed duplicate is ignored
          // instead of failing the whole restore on the unique index.
          const machineKey =
            e.machineKey &&
            parseExerciseMachineKey(e.machineKey) &&
            !seenExerciseMachineKeys.has(e.machineKey)
              ? e.machineKey
              : null;
          if (machineKey) seenExerciseMachineKeys.add(machineKey);
          const created = await tx.exercise.create({
            data: {
              userId,
              name: e.name,
              muscleGroup: e.muscleGroup,
              category: e.category,
              defaultRestSec: e.defaultRestSec,
              notes: e.notes ?? null,
              usesBodyweight: e.usesBodyweight ?? false,
              equipmentType: e.equipmentType ?? 'OTHER',
              isFavorite: e.isFavorite ?? false,
              machineKey,
            },
          });
          exerciseIdByName.set(e.name, created.id);
          if (e.category === 'CARDIO') cardioExerciseNames.add(e.name);
        }

        // 4. Saved gyms are recreated after exercises so per-exercise
        // availability can be linked by exercise name. Gym names are unique
        // per user, so a hand-edited file carrying the same name twice would
        // abort the whole restore: keep the first occurrence and skip the
        // rest instead of failing.
        const gymIdByName = new Map<string, string>();
        const gymEquipmentIdByGymAndName = new Map<string, string>();
        for (const gym of payload.gyms ?? []) {
          if (gymIdByName.has(gym.name)) continue;
          const configs = gym.exerciseConfigs.flatMap((config) => {
            const exerciseId = exerciseIdByName.get(config.exerciseName);
            return exerciseId
              ? [
                  {
                    exerciseId,
                    isAvailable: config.isAvailable,
                    weightOptions: config.weightOptions,
                  },
                ]
              : [];
          });
          const created = await tx.gym.create({
            data: {
              userId,
              name: gym.name,
              dumbbellWeights: gym.dumbbellWeights,
              plateWeights: gym.plateWeights,
              barWeights: gym.barWeights,
              exerciseConfigs: { createMany: { data: configs } },
            },
          });
          const preparedEquipment = preparedEquipmentByGymName.get(gym.name) ?? [];
          const createdEquipment =
            preparedEquipment.length > 0
              ? await tx.gymEquipment.createManyAndReturn({
                  data: preparedEquipment.map(({ item, decoded }) => {
                    const machine = item.machineKey ? parseMachineKey(item.machineKey) : null;
                    return {
                      gymId: created.id,
                      name: item.name,
                      equipmentType: item.equipmentType,
                      description: item.description ?? null,
                      manufacturer: item.manufacturer ?? null,
                      modelName: item.modelName ?? null,
                      quantity: item.quantity,
                      weightOptions: item.weightOptions,
                      machineKey: machine && item.machineKey ? item.machineKey : null,
                      machineStation: machine?.station ?? null,
                      machineVariant: machine?.variant ?? null,
                      machineNumber: machine?.machineNumber ?? null,
                      seatPosition: item.seatPosition ?? null,
                      setupNotes: item.setupNotes ?? null,
                      stepKg: item.stepKg ?? null,
                      alias: item.alias ?? null,
                      archivedAt: item.archivedAt ? new Date(item.archivedAt) : null,
                      imageUrl: decoded ? null : (item.imageUrl ?? null),
                      imageData: decoded?.bytes,
                      imageMimeType: decoded?.mimeType ?? null,
                    };
                  }),
                  select: { id: true, name: true },
                })
              : [];
          const equipmentIdByName = new Map(createdEquipment.map((item) => [item.name, item.id]));
          for (const item of createdEquipment) {
            gymEquipmentIdByGymAndName.set(JSON.stringify([gym.name, item.name]), item.id);
          }
          const equipmentExerciseLinks = preparedEquipment.flatMap(({ item }) => {
            const equipmentId = equipmentIdByName.get(item.name);
            if (!equipmentId) return [];
            return [
              ...new Set(
                item.exerciseNames.flatMap((name) => {
                  const exerciseId = exerciseIdByName.get(name);
                  return exerciseId ? [exerciseId] : [];
                }),
              ),
            ].map((exerciseId) => ({ equipmentId, exerciseId }));
          });
          if (equipmentExerciseLinks.length > 0) {
            await tx.gymEquipmentExercise.createMany({ data: equipmentExerciseLinks });
          }
          gymIdByName.set(gym.name, created.id);
        }
        const activeGymId = payload.profile?.activeGymName
          ? (gymIdByName.get(payload.profile.activeGymName) ?? null)
          : null;
        if (payload.gyms) {
          await tx.user.update({ where: { id: userId }, data: { activeGymId } });
          if (importedPreferences) {
            await tx.machinePreference.create({
              data: { userId, ...preferencesToRow(importedPreferences) },
            });
          }
        }

        // 5. Recreate programs / workouts / programExercises.
        // The app keeps one generated sessions program per user (v18, issue
        // #611) and finds it by its kind: a hand-edited file that marks
        // several keeps the marker on the first one only. A draft id is only
        // meaningful in that program, and unique inside it: anywhere else, or
        // repeated, it is dropped instead of aborting the restore.
        let generatedProgramRestored = false;
        for (const p of payload.programs) {
          const isGenerated = p.kind === 'GENERATED_SESSIONS' && !generatedProgramRestored;
          if (isGenerated) generatedProgramRestored = true;
          const program = await tx.program.create({
            data: {
              userId,
              name: p.name,
              description: p.description ?? null,
              phase: p.phase,
              isActive: p.isActive,
              startDate: new Date(p.startDate),
              endDate: p.endDate ? new Date(p.endDate) : null,
              kind: isGenerated ? 'GENERATED_SESSIONS' : 'STANDARD',
            },
          });
          const restoredDraftIds = new Set<string>();
          for (const w of p.workouts) {
            const draftId =
              isGenerated && w.draftId && !restoredDraftIds.has(w.draftId) ? w.draftId : null;
            if (draftId) restoredDraftIds.add(draftId);
            const workout = await tx.workout.create({
              data: {
                programId: program.id,
                name: w.name,
                dayOfWeek: w.dayOfWeek ?? null,
                order: w.order,
                draftId,
              },
            });
            for (const pe of w.exercises) {
              const exId = exerciseIdByName.get(pe.exerciseName);
              if (!exId) continue;
              const cardioTarget =
                cardioExerciseNames.has(pe.exerciseName) && pe.targetDurationSec != null;
              // Heart rate range (v15): kept only whole and in order, the
              // rule of the live routes; half a range is dropped.
              const hrRange = cardioTarget ? targetHeartRateRange(pe) : null;
              await tx.programExercise.create({
                data: {
                  workoutId: workout.id,
                  exerciseId: exId,
                  order: pe.order,
                  targetSets: pe.targetSets,
                  targetRepsMin: pe.targetRepsMin,
                  targetRepsMax: pe.targetRepsMax,
                  targetRIR: pe.targetRIR,
                  restSec: pe.restSec,
                  autoregulationMode: pe.autoregulationMode ?? 'PRESERVE_RIR',
                  fatigueRate: pe.fatigueRate ?? null,
                  loadAdjustmentPct: pe.loadAdjustmentPct ?? null,
                  tempo: pe.tempo ?? null,
                  notes: pe.notes ?? null,
                  supersetGroup: pe.supersetGroup ?? null,
                  // Cardio target (v12): kept only on a CARDIO exercise, and
                  // a distance only next to a duration, so an edited file
                  // cannot store what the live routes refuse.
                  targetDurationSec: cardioTarget ? (pe.targetDurationSec ?? null) : null,
                  targetDistanceM: cardioTarget ? (pe.targetDistanceM ?? null) : null,
                  targetRpe: cardioTarget ? (pe.targetRpe ?? null) : null,
                  targetHrMin: hrRange?.min ?? null,
                  targetHrMax: hrRange?.max ?? null,
                  targetSpeedKmh: cardioTarget ? (pe.targetSpeedKmh ?? null) : null,
                  targetInclinePct: cardioTarget ? (pe.targetInclinePct ?? null) : null,
                  targetResistanceLevel: cardioTarget ? (pe.targetResistanceLevel ?? null) : null,
                },
              });
            }
          }
        }

        // 6. Sessions + sets: we try to link to the program/workout by name,
        //    but accept leaving them nullable if not found.
        const programs = await tx.program.findMany({
          where: { userId },
          include: { workouts: true },
        });
        const programByName = new Map(programs.map((p) => [p.name, p]));
        // An importKey is unique per user (the database index): the purge
        // above removed every session of the user, so only a key repeated
        // inside the file could collide. A hand-edited file that repeats one
        // keeps it on its first session only, instead of aborting the restore.
        const restoredImportKeys = new Set<string>();

        const restoredSessionIds: string[] = [];
        for (const [sessionIndex, s] of payload.sessions.entries()) {
          const importKey =
            s.importKey && !restoredImportKeys.has(s.importKey) ? s.importKey : null;
          if (importKey) restoredImportKeys.add(importKey);
          const program = s.programName ? programByName.get(s.programName) : null;
          const workout = s.workoutName
            ? program?.workouts.find((w) => w.name === s.workoutName)
            : null;
          const session = await tx.session.create({
            data: {
              userId,
              programId: program?.id ?? null,
              workoutId: workout?.id ?? null,
              // Only a session that stays without a workout keeps the marker.
              freestyle: !workout && s.freestyle === true,
              startedAt: new Date(s.startedAt),
              finishedAt: s.finishedAt ? new Date(s.finishedAt) : null,
              notes: s.notes ?? null,
              gymId: s.gymName ? (gymIdByName.get(s.gymName) ?? null) : null,
              avgHr: s.avgHr ?? null,
              maxHr: s.maxHr ?? null,
              ...(s.hrTrack ? { hrTrack: s.hrTrack as Prisma.InputJsonValue } : {}),
              importKey,
              localDate: s.localDate ?? null,
              timeZone: s.timeZone ?? null,
              datePrecision: s.datePrecision ?? null,
            },
          });
          restoredSessionIds[sessionIndex] = session.id;
          const setRows = s.sets.flatMap((set) => {
            const exId = set.exerciseName ? exerciseIdByName.get(set.exerciseName) : undefined;
            if (!exId) return [];
            return [
              {
                sessionId: session.id,
                exerciseId: exId,
                gymEquipmentId:
                  s.gymName && set.gymEquipmentName
                    ? (gymEquipmentIdByGymAndName.get(
                        JSON.stringify([s.gymName, set.gymEquipmentName]),
                      ) ?? null)
                    : null,
                equipmentNameSnapshot: set.equipmentNameSnapshot ?? null,
                equipmentLoadSnapshot:
                  set.equipmentLoadSnapshot == null
                    ? Prisma.JsonNull
                    : (set.equipmentLoadSnapshot as Prisma.InputJsonValue),
                setNumber: set.setNumber,
                weight: set.weight,
                enteredWeight: set.enteredWeight ?? null,
                enteredUnit: set.enteredUnit ?? null,
                reps: set.reps,
                rir: set.rir ?? null,
                durationSec: set.durationSec ?? null,
                distanceM: set.distanceM ?? null,
                cardioActivity: set.durationSec != null ? (set.cardioActivity ?? null) : null,
                enteredDistance: set.durationSec != null ? (set.enteredDistance ?? null) : null,
                enteredDistanceUnit:
                  set.durationSec != null ? (set.enteredDistanceUnit ?? null) : null,
                avgHr: set.avgHr ?? null,
                maxHr: set.maxHr ?? null,
                // Machine settings (v16): only a cardio set (one with a
                // duration) keeps them, the rule of the live route.
                speedKmh: set.durationSec != null ? (set.speedKmh ?? null) : null,
                inclinePct: set.durationSec != null ? (set.inclinePct ?? null) : null,
                resistanceLevel: set.durationSec != null ? (set.resistanceLevel ?? null) : null,
                watchAvgHr: set.watchAvgHr ?? null,
                watchMaxHr: set.watchMaxHr ?? null,
                notes: set.notes ?? null,
                isWarmup: set.isWarmup,
                isDropSet: set.isDropSet,
                block: set.block ?? null,
                completedAt: new Date(set.completedAt),
              },
            ];
          });
          if (setRows.length > 0) await tx.set.createMany({ data: setRows });

          // Freestyle list (v10). Only a session without a workout reads it,
          // so it is dropped when the session was re-linked to one; a row
          // whose exercise is unknown, or named twice, is skipped (the table
          // holds an exercise once per session).
          if (!workout && s.exercises && s.exercises.length > 0) {
            const seen = new Set<string>();
            const listRows = s.exercises.flatMap((row) => {
              const exId = exerciseIdByName.get(row.exerciseName);
              if (!exId || seen.has(exId)) return [];
              seen.add(exId);
              return [
                {
                  sessionId: session.id,
                  exerciseId: exId,
                  order: row.order,
                  targetSets: row.targetSets,
                  targetRepsMin: row.targetRepsMin,
                  targetRepsMax: Math.max(row.targetRepsMin, row.targetRepsMax),
                  targetRIR: row.targetRIR,
                  restSec: row.restSec,
                },
              ];
            });
            if (listRows.length > 0) await tx.sessionExercise.createMany({ data: listRows });
          }
        }

        for (const c of payload.coachSessions ?? []) {
          await tx.coachSession.create({
            data: {
              userId,
              weekStart: new Date(c.weekStart),
              weekEnd: new Date(c.weekEnd),
              prompt: c.prompt,
              response: c.response,
              appliedAt: c.appliedAt ? new Date(c.appliedAt) : null,
              createdAt: new Date(c.createdAt),
            },
          });
        }

        // 7. Goals / bodyweight / readiness / conversations (v2). A goal
        //    whose exercise is unknown is skipped, like sets above.
        const goalRows = (payload.exerciseGoals ?? []).flatMap((g) => {
          const exId = exerciseIdByName.get(g.exerciseName);
          if (!exId) return [];
          return [
            {
              userId,
              exerciseId: exId,
              targetWeight: g.targetWeight,
              targetReps: g.targetReps,
              createdAt: new Date(g.createdAt),
              achievedAt: g.achievedAt ? new Date(g.achievedAt) : null,
            },
          ];
        });
        if (goalRows.length > 0) {
          // One goal per (user, exercise): duplicates in the file would break
          // the unique constraint, so keep the last one per exercise.
          const lastPerExercise = new Map(goalRows.map((g) => [g.exerciseId, g]));
          await tx.exerciseGoal.createMany({
            data: Array.from(lastPerExercise.values()),
          });
        }

        const bodyweightRows = (payload.bodyweightEntries ?? []).map((b) => ({
          userId,
          weightKg: b.weightKg,
          measuredAt: new Date(b.measuredAt),
          note: b.note ?? null,
        }));
        const restoredBodyweightIds: string[] = [];
        for (const [bodyweightIndex, row] of bodyweightRows.entries()) {
          const created = await tx.bodyweightEntry.create({ data: row, select: { id: true } });
          restoredBodyweightIds[bodyweightIndex] = created.id;
        }

        // Native Health provenance (v21): restore receipt/sample/review links
        // against the newly created session/bodyweight rows. Devices are
        // restored revoked with unusable placeholder hashes; pairing
        // challenges and Watch mirrors were purged, so every prior token,
        // generation and memory lease is fenced and needs a fresh pairing.
        if (nativePayload) {
          const nowRestore = new Date();
          const currentUser = await tx.user.findUnique({
            where: { id: userId },
            select: { nativeAccountBinding: true },
          });
          // Restoring into an unpaired server must not mint an instance ID.
          // Only an existing, non-null identity may prove a same-server link.
          const currentInstance = await tx.serverInstance.findUnique({
            where: { key: 'singleton' },
            select: { instanceId: true },
          });
          const sameBinding = Boolean(
            nativePayload.binding &&
            currentUser?.nativeAccountBinding &&
            nativePayload.binding === currentUser.nativeAccountBinding &&
            currentInstance?.instanceId &&
            nativePayload.instanceId === currentInstance.instanceId,
          );
          const deviceMap = new Map<string, string>();
          for (const d of nativePayload.devices) {
            const created = await tx.nativeDevice.create({
              data: {
                userId,
                name: d.name,
                sourceId: d.sourceId,
                tokenHash: randomBytes(32).toString('hex'),
                tokenLast4: '----',
                deviceId: null,
                accountBinding: sameBinding ? ((d.bindingRef as string | null) ?? null) : null,
                epoch: d.epoch + 1,
                scopes: (d.scopes as string[] | undefined) ?? [
                  'health:import',
                  'health:receipt:read',
                ],
                bodyMassOptIn: Boolean(d.bodyMassOptIn),
                revokedAt: nowRestore,
                createdAt: new Date(d.createdAt),
              },
              select: { id: true },
            });
            deviceMap.set(d.portableId, created.id);
          }
          const receiptMap = new Map<string, string>();
          for (const r of nativePayload.receipts) {
            const deviceId = deviceMap.get(r.devicePortableId ?? '');
            if (!deviceId) throw new ApiError(400, 'Native receipt is missing its device.');
            const created = await tx.nativeHealthReceipt.create({
              data: {
                userId,
                deviceId,
                operationId: r.operationId,
                sourceId: r.sourceId,
                kind: r.kind,
                fingerprint: r.fingerprint,
                eventAt: new Date(r.eventAt),
                status: sameBinding
                  ? r.status
                  : r.status === 'imported'
                    ? 'review-required'
                    : r.status,
                reason: sameBinding
                  ? r.reason
                  : (r.reason ?? (r.status === 'imported' ? 'imported-other-binding' : null)),
                protocolVersion: r.protocolVersion ?? 1,
                sampleKey: r.sampleKey ?? null,
                instanceId: r.instanceId ?? null,
                sessionId:
                  r.sessionIndex != null ? (restoredSessionIds[r.sessionIndex] ?? null) : null,
                bodyweightEntryId:
                  r.bodyweightIndex != null
                    ? (restoredBodyweightIds[r.bodyweightIndex] ?? null)
                    : null,
                createdAt: new Date(r.createdAt),
              },
              select: { id: true },
            });
            receiptMap.set(r.portableId, created.id);
          }
          const sampleMap = new Map<string, string>();
          for (const s of nativePayload.samples) {
            const created = await tx.nativeHealthSample.create({
              data: {
                userId,
                instanceId: s.instanceId,
                sampleKey: s.sampleKey,
                kind: s.kind,
                sourceId: s.sourceId,
                eventAt: new Date(s.eventAt),
                sessionId:
                  s.sessionIndex != null ? (restoredSessionIds[s.sessionIndex] ?? null) : null,
                bodyweightEntryId:
                  s.bodyweightIndex != null
                    ? (restoredBodyweightIds[s.bodyweightIndex] ?? null)
                    : null,
                receiptId: s.receiptPortableId
                  ? (receiptMap.get(s.receiptPortableId) ?? null)
                  : null,
                tombstone: Boolean(s.tombstone),
                tombstoneAt: s.tombstoneAt ? new Date(s.tombstoneAt) : null,
                provenance: sameBinding
                  ? ((s.provenance as string | null) ?? 'restored-same-binding')
                  : 'imported-other-binding',
                createdAt: new Date(s.createdAt),
              },
              select: { id: true },
            });
            sampleMap.set(s.portableId, created.id);
          }
          const rawRefKeys = new Set([
            'existingSessionId',
            'linkedSessionId',
            'importedSessionId',
            'gymId',
            'existingEntryId',
            'existingBodyweightEntryId',
            'linkedBodyweightEntryId',
          ]);
          for (const r of nativePayload.reviews) {
            // Reconstruct review payload reference fields solely from
            // validated portable indexes into the newly created rows. Raw
            // server IDs from v21 payloads are dropped, never persisted.
            const restoredPayload: Record<string, unknown> | null = r.payload
              ? Object.fromEntries(
                  Object.entries(r.payload).filter(([key]) => !rawRefKeys.has(key)),
                )
              : null;
            if (restoredPayload) {
              // Re-map a portable gym name to the newly created owner gym.
              if (typeof restoredPayload.gymName === 'string') {
                const mappedGymId = gymIdByName.get(restoredPayload.gymName) ?? null;
                if (mappedGymId) restoredPayload.gymId = mappedGymId;
              }
              delete restoredPayload.gymName;
              for (const [key, index] of Object.entries(r.payloadSessionRefs ?? {})) {
                if (!rawRefKeys.has(key)) continue;
                restoredPayload[key] =
                  index === null || index === undefined
                    ? null
                    : (restoredSessionIds[index] ?? null);
              }
              for (const [key, index] of Object.entries(r.payloadBodyweightRefs ?? {})) {
                if (!rawRefKeys.has(key)) continue;
                restoredPayload[key] =
                  index === null || index === undefined
                    ? null
                    : (restoredBodyweightIds[index] ?? null);
              }
              // A legacy v21 payload with an unmapped reference must not
              // carry the old server ID forward.
              for (const key of rawRefKeys) {
                if (key === 'gymId') continue;
                if (!Object.hasOwn(restoredPayload, key)) continue;
                if (
                  !Object.hasOwn(r.payloadSessionRefs ?? {}, key) &&
                  !Object.hasOwn(r.payloadBodyweightRefs ?? {}, key)
                ) {
                  restoredPayload[key] = null;
                  continue;
                }
                if (
                  (Object.hasOwn(r.payloadSessionRefs ?? {}, key) &&
                    r.payloadSessionRefs?.[key as keyof typeof r.payloadSessionRefs] == null) ||
                  (Object.hasOwn(r.payloadBodyweightRefs ?? {}, key) &&
                    r.payloadBodyweightRefs?.[key as keyof typeof r.payloadBodyweightRefs] == null)
                ) {
                  restoredPayload[key] = null;
                }
              }
            }
            const created = await tx.nativeHealthReview.create({
              data: {
                userId,
                instanceId: r.instanceId,
                sampleKey: r.sampleKey ?? null,
                sampleId: r.samplePortableId ? (sampleMap.get(r.samplePortableId) ?? null) : null,
                receiptId: r.receiptPortableId
                  ? (receiptMap.get(r.receiptPortableId) ?? null)
                  : null,
                deviceId: r.devicePortableId ? (deviceMap.get(r.devicePortableId) ?? null) : null,
                kind: r.kind,
                reason: r.reason,
                state: r.state,
                revision: r.revision,
                payload: (restoredPayload ?? Prisma.JsonNull) as Prisma.InputJsonValue,
                eventAt: r.eventAt ? new Date(r.eventAt) : null,
                resolution: r.resolution ?? null,
                resolutionNote: r.resolutionNote ?? null,
                resolutionIdempotencyKey: r.resolutionIdempotencyKey ?? null,
                resolutionFingerprint: r.resolutionFingerprint ?? null,
                linkedSessionId:
                  r.linkedSessionIndex != null
                    ? (restoredSessionIds[r.linkedSessionIndex] ?? null)
                    : null,
                linkedBodyweightEntryId:
                  r.linkedBodyweightIndex != null
                    ? (restoredBodyweightIds[r.linkedBodyweightIndex] ?? null)
                    : null,
                provenance: sameBinding
                  ? ((r.provenance as string | null) ?? 'restored-same-binding')
                  : 'imported-other-binding',
                sourceOperationId: r.sourceOperationId ?? null,
                createdAt: new Date(r.createdAt),
                updatedAt: new Date(r.updatedAt),
                resolvedAt: r.resolvedAt ? new Date(r.resolvedAt) : null,
              },
              select: { id: true },
            });
            if (r.receiptPortableId) {
              const receiptId = receiptMap.get(r.receiptPortableId);
              if (receiptId) {
                await tx.nativeHealthReceipt.update({
                  where: { id: receiptId },
                  data: { reviewId: created.id },
                });
              }
            }
          }
        }

        // Every restore is a new owner-context generation: stale cached pages
        // and offline outbox operations carrying old generations are fenced.
        await tx.user.update({
          where: { id: userId },
          data: {
            ownerGeneration: { increment: 1 },
            restoredAt: new Date(),
            watchMirrorGeneration: nextMirrorHighWater,
          },
        });

        const readinessRows = (payload.readinessCheckins ?? []).map((r) => ({
          userId,
          readiness: r.readiness,
          sleepQuality: r.sleepQuality,
          soreness: r.soreness ?? undefined,
          note: r.note ?? null,
          createdAt: new Date(r.createdAt),
        }));
        if (readinessRows.length > 0) {
          await tx.readinessCheckin.createMany({ data: readinessRows });
        }

        for (const c of payload.conversations ?? []) {
          const conversation = await tx.conversation.create({
            data: {
              userId,
              title: c.title ?? null,
              createdAt: new Date(c.createdAt),
              updatedAt: new Date(c.updatedAt),
            },
          });
          if (c.messages.length > 0) {
            await tx.message.createMany({
              data: c.messages.map((m) => ({
                conversationId: conversation.id,
                role: m.role,
                content: m.content,
                createdAt: new Date(m.createdAt),
              })),
            });
          }
        }
      },
      { timeout: 60_000 },
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
