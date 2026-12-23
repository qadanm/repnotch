// Browser-safe derivation of the exact canonical payload digest the machines
// and receipt routes store for immutable outbox operations. Kept pure (no
// node:crypto) so the same normalisation runs in the browser and in tests;
// the browser hashes the returned canonical text with Web Crypto SHA-256.
import { canonical, normalizeCardio } from './phase6-contracts.mjs';

const STATION_IDS = new Set([
  'leg-press',
  'chest-press',
  'lat-pulldown',
  'seated-row',
  'seated-leg-curl',
  'shoulder-press',
  'biceps-curl',
  'triceps-extension',
]);
const VARIANTS = new Set(['standard', 'alternative']);
const MACHINE_NUMBER = /^[A-Za-z0-9-]{1,6}$/;
const LOAD_TEXT = /^\d{1,5}(\.\d{1,2})?$/;

function fail(message) {
  return { ok: false, error: message };
}

function normalizeMachineNumber(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeLiftSet(set, version) {
  if (!set || typeof set !== 'object' || Array.isArray(set)) return null;
  if (!STATION_IDS.has(set.station) || !VARIANTS.has(set.variant)) return null;
  const machineNumber = normalizeMachineNumber(set.machineNumber);
  if (machineNumber !== '' && !MACHINE_NUMBER.test(machineNumber)) return null;
  if (typeof set.lb !== 'number' || !Number.isFinite(set.lb) || set.lb <= 0 || set.lb > 1102) {
    return null;
  }
  if (!Number.isInteger(set.reps) || set.reps < 1 || set.reps > 100) return null;
  if (set.easy !== undefined && set.easy !== null && typeof set.easy !== 'boolean') return null;
  if (set.effort !== undefined && set.effort !== null && typeof set.effort !== 'boolean') {
    return null;
  }
  if (typeof set.at !== 'number' || !Number.isFinite(set.at) || !Number.isInteger(set.at)) {
    return null;
  }
  const easy = set.easy === true ? true : set.easy === false ? false : null;
  const normalized = {
    station: set.station,
    variant: set.variant,
    machineNumber,
    lb: set.lb,
    reps: set.reps,
    easy,
    ...(set.effort !== undefined
      ? { effort: set.effort === true ? true : set.effort === false ? false : null }
      : {}),
  };
  if (version === 2) {
    normalized.equipmentId = set.equipmentId ?? null;
    if (set.equipmentLabel) normalized.equipmentLabel = String(set.equipmentLabel).slice(0, 120);
    if (set.load) {
      if (
        !set.load ||
        typeof set.load !== 'object' ||
        typeof set.load.value !== 'string' ||
        !LOAD_TEXT.test(set.load.value.trim()) ||
        (set.load.unit !== 'lb' && set.load.unit !== 'kg')
      ) {
        return null;
      }
      normalized.load = { value: set.load.value, unit: set.load.unit };
    }
  }
  normalized.at = set.at;
  return normalized;
}

function canonicalLiftPayload(data) {
  if (data.version !== 2) {
    return JSON.stringify({
      kind: 'lift',
      id: data.id,
      sets: data.sets.map((set) => ({
        station: set.station,
        variant: set.variant,
        machineNumber: set.machineNumber,
        lb: set.lb,
        reps: set.reps,
        easy: set.easy,
        ...(set.effort !== undefined ? { effort: set.effort } : {}),
        at: set.at,
      })),
    });
  }
  return JSON.stringify({
    version: 2,
    kind: 'lift',
    id: data.id,
    gymId: data.gymId ?? null,
    generation: data.generation ?? null,
    sets: data.sets.map((set) => ({
      station: set.station,
      variant: set.variant,
      machineNumber: set.machineNumber,
      lb: set.lb,
      reps: set.reps,
      easy: set.easy,
      ...(set.effort !== undefined ? { effort: set.effort } : {}),
      equipmentId: set.equipmentId ?? null,
      equipmentLabel: set.equipmentLabel ?? null,
      load: set.load ?? null,
      at: set.at,
    })),
  });
}

function zonedDateKey(ms, zone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
      .formatToParts(new Date(ms))
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function walkCanonical(body) {
  if (typeof body.localDate !== 'string' || !body.timeZone) return null;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: body.timeZone }).format(new Date());
  } catch {
    return null;
  }
  if (typeof body.at !== 'number' || !Number.isFinite(body.at)) return null;
  const datePrecision =
    body.datePrecision ??
    (body.localDate === zonedDateKey(body.at, body.timeZone) ? 'interval' : 'date-only');
  return JSON.stringify({
    version: 2,
    kind: 'walk',
    id: body.id,
    miles: body.miles,
    minutes: body.minutes,
    at: body.at,
    generation: body.generation ?? null,
    localDate: body.localDate ?? null,
    timeZone: body.timeZone ?? null,
    datePrecision,
  });
}

// Returns the immutable payload context for receipt checks. `canonicalText`
// is the exact preimage the server hashes with SHA-256. Legacy v1 operations
// have no derivable generation/digest: callers must use the explicit legacy
// path and never present them as canonically verified.
export function operationReceiptContract(op) {
  let body;
  try {
    body = JSON.parse(op.body);
  } catch {
    return fail('body');
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return fail('body');
  if (op.kind === 'setup') {
    return {
      ok: true,
      kind: 'setup',
      version: 1,
      generation: null,
      canonicalText: null,
      legacy: true,
    };
  }
  if (body.kind !== op.kind || typeof body.id !== 'string') return fail('body');
  if (body.kind === 'cardio') {
    if (body.version !== 3 || !Number.isInteger(body.generation)) return fail('version');
    try {
      const { id, ...rest } = body;
      const normalized = normalizeCardio(
        { ...rest, opId: id },
        { now: new Date(), ownsGym: () => true },
      );
      return {
        ok: true,
        kind: 'cardio',
        version: 3,
        generation: body.generation,
        canonicalText: canonical(normalized),
        legacy: false,
      };
    } catch {
      return fail('payload');
    }
  }
  if (body.kind === 'lift') {
    if (body.version === 2) {
      if (!Number.isInteger(body.generation) || !body.gymId || !Array.isArray(body.sets)) {
        return fail('payload');
      }
      const sets = body.sets.map((set) => normalizeLiftSet(set, 2));
      if (sets.some((set) => set == null)) return fail('payload');
      const normalized = {
        kind: 'lift',
        id: body.id,
        version: 2,
        gymId: body.gymId,
        generation: body.generation,
        sets,
      };
      return {
        ok: true,
        kind: 'lift',
        version: 2,
        generation: body.generation,
        canonicalText: canonicalLiftPayload(normalized),
        legacy: false,
      };
    }
    if (body.version === undefined || body.version === 1) {
      return {
        ok: true,
        kind: 'lift',
        version: 1,
        generation: null,
        canonicalText: null,
        legacy: true,
      };
    }
    return fail('version');
  }
  if (body.kind === 'walk') {
    if (body.version === 2) {
      if (!Number.isInteger(body.generation) || !body.localDate || !body.timeZone) {
        return fail('payload');
      }
      if (
        typeof body.miles !== 'number' ||
        typeof body.minutes !== 'number' ||
        typeof body.at !== 'number'
      ) {
        return fail('payload');
      }
      const canonicalText = walkCanonical(body);
      if (!canonicalText) return fail('payload');
      return {
        ok: true,
        kind: 'walk',
        version: 2,
        generation: body.generation,
        canonicalText,
        legacy: false,
      };
    }
    if (body.version === undefined || body.version === 1) {
      return {
        ok: true,
        kind: 'walk',
        version: 1,
        generation: null,
        canonicalText: null,
        legacy: true,
      };
    }
    return fail('version');
  }
  return fail('kind');
}

export async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
