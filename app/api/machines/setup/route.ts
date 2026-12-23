import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import {
  MAX_LB,
  STATION_IDS,
  VARIANTS,
  lbToKg,
  machineKey as buildMachineKey,
  machineNumberPattern,
  normalizeMachineNumber,
  variantName,
  type PreviousResult,
} from '@/lib/machines';
import {
  ensureMachineGym,
  loadMachineSnapshot,
  lockMachineUser,
  resolveMachineEquipment,
  resolveMachineExercise,
  setupRecordFromEquipment,
} from '@/lib/machines-server';
import { normalizeAlias } from '@/lib/machines-identity.mjs';

const MAX_BODY_BYTES = 16 * 1024;

const setupInput = z.object({
  version: z.number().int().min(1).max(2).optional(),
  gymId: z.string().min(1).max(64).optional(),
  equipmentId: z
    .string()
    .min(8)
    .max(64)
    .regex(/^[A-Za-z0-9_-]+$/)
    .optional(),
  station: z.enum(STATION_IDS),
  variant: z.enum(VARIANTS),
  machineNumber: z
    .string()
    .trim()
    .max(6)
    .refine(machineNumberPattern, 'Invalid machine number.')
    .default(''),
  alias: z.string().trim().max(60).optional(),
  seat: z.string().trim().max(35).default(''),
  adjustments: z.string().trim().max(200).default(''),
  stepLb: z.number().finite().positive().max(MAX_LB).nullable().default(null),
  stackPinsLb: z.array(z.number().finite().positive().max(MAX_LB)).max(100).default([]),
  generation: z.number().int().min(1).max(1_000_000).optional(),
});

function uniqueEquipmentName(baseName: string, key: string): string {
  return `${baseName} (${key})`.slice(0, 120);
}

export async function POST(req: Request) {
  try {
    const userId = await requireApiUserId();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const raw = await parseJsonBody(req, setupInput, { maxBytes: MAX_BODY_BYTES });
    const roundedPins = raw.stackPinsLb.map((pin) => Math.round(pin * 100) / 100);
    if (new Set(roundedPins).size !== roundedPins.length) {
      throw new ApiError(400, 'Stack pins must be unique.');
    }
    const pinsLb = [...roundedPins].sort((a, b) => a - b);
    const pinsKg = pinsLb.map((lb) => lbToKg(lb));
    const version = raw.version === 2 ? 2 : 1;
    if (raw.alias !== undefined && raw.alias.trim().length > 60) {
      throw new ApiError(400, 'Alias must be 60 characters or fewer.');
    }
    const alias = raw.alias !== undefined ? normalizeAlias(raw.alias) : undefined;
    const machineNumber = normalizeMachineNumber(raw.machineNumber);

    const saved = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { activeGymId: true, ownerGeneration: true },
      });
      const currentGeneration = user.ownerGeneration ?? 1;
      if (version === 2 && raw.generation !== undefined && raw.generation !== currentGeneration) {
        throw new ApiError(
          409,
          'This saved machine setup belongs to an earlier account generation. Review or discard the saved copy in Sync and recovery.',
        );
      }
      const gyms = await tx.gym.findMany({
        where: { userId },
        select: { id: true, name: true },
        orderBy: { createdAt: 'asc' },
        take: 50,
      });
      let gym: { id: string; name: string };
      if (version === 2) {
        if (!raw.gymId) throw new ApiError(400, 'A gym must be selected for this setup.');
        const chosen = gyms.find((item) => item.id === raw.gymId);
        if (!chosen) throw new ApiError(403, 'Gym does not belong to this account.');
        gym = chosen;
      } else {
        // Legacy bodies never guess a gym once the account has more than one
        // gym or has been restored (generation > 1). Exact receipts are
        // handled by the lift/walk route before this point; an uncommitted
        // ambiguous setup must be reviewed/recovered instead of rewritten.
        if (gyms.length > 1 || (user.ownerGeneration ?? 1) > 1) {
          throw new ApiError(
            409,
            'This saved machine setup belongs to an older app version. Update the app or export recovery before retrying.',
          );
        }
        gym = await ensureMachineGym(tx, userId);
      }

      if (version === 1 && raw.gymId && raw.gymId !== gym.id && gyms.length === 1) {
        throw new ApiError(403, 'Gym does not belong to this setup context.');
      }

      const exercise = await resolveMachineExercise(tx, userId, raw.station, raw.variant);
      let equipmentId: string;
      if (raw.equipmentId) {
        if (version !== 2) {
          throw new ApiError(400, 'Explicit equipment IDs require protocol version 2.');
        }
        const existing = await tx.gymEquipment.findUnique({
          where: { id: raw.equipmentId },
          select: {
            id: true,
            gymId: true,
            machineStation: true,
            machineVariant: true,
            machineNumber: true,
            archivedAt: true,
            name: true,
            gym: { select: { userId: true } },
          },
        });
        if (existing) {
          if (existing.gym.userId !== userId || existing.gymId !== gym.id) {
            throw new ApiError(403, 'Machine does not belong to this gym.');
          }
          if (
            existing.machineStation !== raw.station ||
            existing.machineVariant !== raw.variant ||
            normalizeMachineNumber(existing.machineNumber ?? '') !== machineNumber
          ) {
            throw new ApiError(409, 'Machine identity no longer matches this station/variant.');
          }
          if (existing.archivedAt) {
            throw new ApiError(409, 'This machine is archived and cannot be edited for new use.');
          }
          equipmentId = existing.id;
        } else {
          // Client-minted stable ID for a new physical machine captured
          // offline. It is immutable across sync, rename and seat changes.
          const key = buildMachineKey(raw.station, raw.variant, machineNumber);
          const collide = await tx.gymEquipment.findUnique({
            where: { gymId_machineKey: { gymId: gym.id, machineKey: key } },
            select: { id: true },
          });
          if (collide) {
            throw new ApiError(409, 'Another machine already uses this station/variant/number.');
          }
          const defaultName = `${variantName(raw.station, raw.variant)}${machineNumber ? ` #${machineNumber}` : ''}`;
          const baseName = (alias ?? defaultName).slice(0, 60);
          const nameTaken = await tx.gymEquipment.findUnique({
            where: { gymId_name: { gymId: gym.id, name: baseName } },
            select: { id: true },
          });
          const name = nameTaken ? uniqueEquipmentName(baseName, raw.equipmentId) : baseName;
          const created = await tx.gymEquipment.create({
            data: {
              id: raw.equipmentId,
              gymId: gym.id,
              name,
              alias: alias ?? null,
              equipmentType: 'MACHINE',
              machineKey: key,
              machineStation: raw.station,
              machineVariant: raw.variant,
              machineNumber,
              exerciseLinks: { create: { exerciseId: exercise.id } },
            },
            select: { id: true },
          });
          equipmentId = created.id;
        }
      } else {
        const resolved = await resolveMachineEquipment(
          tx,
          gym.id,
          raw.station,
          raw.variant,
          machineNumber,
          exercise.id,
        );
        if (resolved.archivedAt) {
          throw new ApiError(409, 'This machine is archived and cannot be edited for new use.');
        }
        equipmentId = resolved.id;
      }

      const updated = await tx.gymEquipment.update({
        where: { id: equipmentId },
        data: {
          ...(alias !== undefined ? { alias } : {}),
          seatPosition: raw.seat ? raw.seat : null,
          setupNotes: raw.adjustments ? raw.adjustments : null,
          stepKg: raw.stepLb != null ? lbToKg(raw.stepLb) : null,
          weightOptions: pinsKg,
        },
        select: {
          id: true,
          machineKey: true,
          machineStation: true,
          machineVariant: true,
          machineNumber: true,
          name: true,
          alias: true,
          archivedAt: true,
          seatPosition: true,
          setupNotes: true,
          stepKg: true,
          weightOptions: true,
        },
      });
      const record = setupRecordFromEquipment(updated);
      if (!record) throw new ApiError(500, 'Could not save the machine setup.');
      return { setup: { ...record, gymId: gym.id }, gym };
    });

    // Return history for the setup's frozen/selected gym, not whatever gym is
    // active for the next workout, so a background refresh never crosses gyms.
    const snapshot = await loadMachineSnapshot(userId, Date.now(), db, saved.gym.id);
    const previous: PreviousResult | null =
      snapshot.previous.find((item) => item.key === saved.setup.key) ?? null;
    return Response.json({ setup: saved.setup, previous, gym: snapshot.gym ?? saved.gym });
  } catch (err) {
    return handleApiError(err);
  }
}
