import { z } from 'zod';
import { ApiError, handleApiError, parseJsonBody, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import {
  MAX_LB,
  STATION_IDS,
  VARIANTS,
  lbToKg,
  machineNumberPattern,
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

const MAX_BODY_BYTES = 16 * 1024;

const setupInput = z.object({
  station: z.enum(STATION_IDS),
  variant: z.enum(VARIANTS),
  machineNumber: z
    .string()
    .trim()
    .max(6)
    .refine(machineNumberPattern, 'Invalid machine number.')
    .default(''),
  seat: z.string().trim().max(35).default(''),
  adjustments: z.string().trim().max(200).default(''),
  stepLb: z.number().finite().positive().max(MAX_LB).nullable().default(null),
  stackPinsLb: z.array(z.number().finite().positive().max(MAX_LB)).max(100).default([]),
});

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

    const setup = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      const gym = await ensureMachineGym(tx, userId);
      const exercise = await resolveMachineExercise(tx, userId, raw.station, raw.variant);
      const equipment = await resolveMachineEquipment(
        tx,
        gym.id,
        raw.station,
        raw.variant,
        raw.machineNumber,
        exercise.id,
      );
      const updated = await tx.gymEquipment.update({
        where: { id: equipment.id },
        data: {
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
          seatPosition: true,
          setupNotes: true,
          stepKg: true,
          weightOptions: true,
        },
      });
      const record = setupRecordFromEquipment(updated);
      if (!record) throw new ApiError(500, 'Could not save the machine setup.');
      return record;
    });

    const snapshot = await loadMachineSnapshot(userId);
    const previous: PreviousResult | null =
      snapshot.previous.find((item) => item.key === setup.key) ?? null;
    return Response.json({ setup, previous, gym: snapshot.gym });
  } catch (err) {
    return handleApiError(err);
  }
}
