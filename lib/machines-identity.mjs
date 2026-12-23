// Phase 5 pure identity, calendar and typed-load rules. Shared by server routes,
// browser adapters and tests. No I/O, timezone globals or database imports.
//
// Physical identity is always account-owned gymId + GymEquipment.id. Labels,
// machine numbers and station keys are display/legacy metadata only.

export const PHASE5_MAX_LB = 1102;
export const PHASE5_MAX_KG = 500;
export const WALK_OVERLAP_MARGIN_MS = 2 * 60 * 1000;

const LOCAL_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const LOAD_TEXT = /^\d{1,5}(\.\d{1,2})?$/;

export function isValidLocalDate(value) {
  const match = typeof value === 'string' ? LOCAL_DATE.exec(value) : null;
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function zonedDateKey(ms, zone) {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) throw new Error('INVALID_EVENT');
  if (!zone) throw new Error('INVALID_EVENT');
  try {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: zone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      })
        .formatToParts(date)
        .map((part) => [part.type, part.value]),
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  } catch {
    throw new Error('INVALID_EVENT');
  }
}

// Intended calendar day for a walk event. Explicit date-only entries keep the
// user's selected local day; measured intervals use the captured IANA zone of
// the completion instant so travel/timezone changes never move history.
export function eventDate(event) {
  if (event?.precision === 'date-only' || event?.datePrecision === 'date-only') {
    const localDate = event.localDate;
    if (!isValidLocalDate(localDate)) throw new Error('INVALID_DATE');
    return localDate;
  }
  const localDate = event?.localDate;
  const zone = event?.zone ?? event?.timeZone;
  const completedAt = event?.completedAt ?? (event?.finishedAt ? new Date(event.finishedAt).getTime() : NaN);
  if (isValidLocalDate(localDate) && event?.datePrecision === 'date-only') return localDate;
  if (zone) return zonedDateKey(completedAt, zone);
  if (isValidLocalDate(localDate)) return localDate;
  throw new Error('INVALID_EVENT');
}

// Two walks are overlap candidates when they belong to the same owner and both
// are walking records. Multiple explicit manual walks in one day are allowed:
// user intent is the distinct save action, and manual rate-of-entry is not a
// measured interval. An imported/native walk compared with a date-only manual
// walk is a same-local-date candidate (never a fabricated exact interval
// match). Measured intervals use the existing ±2 minute boundary policy.
export function candidateOverlap(a, b, { marginMs = WALK_OVERLAP_MARGIN_MS } = {}) {
  if (!a || !b || a.owner !== b.owner) return false;
  if ((a.kind ?? 'walk') !== 'walk' || (b.kind ?? 'walk') !== 'walk') return false;
  if (a.id && a.id === b.id && a.source === b.source) return true;
  const sourceA = a.source ?? 'manual';
  const sourceB = b.source ?? 'manual';
  if (sourceA === 'manual' && sourceB === 'manual') return false;
  const precisionA = a.precision ?? a.datePrecision;
  const precisionB = b.precision ?? b.datePrecision;
  if (precisionA === 'date-only' || precisionB === 'date-only') {
    try {
      // The manual date-only side carries the owner's captured IANA zone; use
      // it to project a measured counterpart that has no zone of its own.
      const zoneA = a.zone ?? a.timeZone ?? b.zone ?? b.timeZone ?? null;
      const zoneB = b.zone ?? b.timeZone ?? zoneA;
      return eventDate({ ...a, zone: zoneA, timeZone: zoneA }) === eventDate({ ...b, zone: zoneB, timeZone: zoneB });
    } catch {
      return false;
    }
  }
  const as = Date.parse(a.startedAt);
  const ae = Date.parse(a.completedAt ?? a.finishedAt);
  const bs = Date.parse(b.startedAt);
  const be = Date.parse(b.completedAt ?? b.finishedAt);
  if (![as, ae, bs, be].every(Number.isFinite) || as > ae || bs > be) return false;
  return as <= be + marginMs && bs <= ae + marginMs;
}

// Exact rational load entry. `kgScaled` is kg scaled by 1e10 (10 decimal
// places preserved for 2 decimal lb/kg inputs); canonical kg is kgScaled/1e10.
// This avoids the lb-rounded-to-2-decimals intermediate that changed 40 kg.
export function typedLoad(value, unit) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!LOAD_TEXT.test(text) || (unit !== 'lb' && unit !== 'kg')) throw new Error('INVALID_LOAD');
  const [whole, fraction = ''] = text.split('.');
  const hundredths = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (hundredths <= 0n) throw new Error('INVALID_LOAD');
  if (unit === 'lb' && hundredths > BigInt(PHASE5_MAX_LB) * 100n) throw new Error('INVALID_LOAD');
  if (unit === 'kg' && hundredths > BigInt(PHASE5_MAX_KG) * 100n) throw new Error('INVALID_LOAD');
  const kgScaled = hundredths * (unit === 'lb' ? 45359237n : 100000000n);
  return {
    value: text,
    unit,
    kgScaled: kgScaled.toString(),
    kg: Number(kgScaled) / 1e10,
  };
}

export function typedLoadFromLb(lb) {
  if (typeof lb !== 'number' || !Number.isFinite(lb) || lb <= 0 || lb > PHASE5_MAX_LB) return null;
  // Inputs are at most 2 decimal pounds; preserve that canonical value exactly.
  const hundredths = Math.round(lb * 100);
  const text = (hundredths / 100).toFixed(2).replace(/\.?0+$/, '');
  try {
    return typedLoad(text, 'lb');
  } catch {
    return null;
  }
}

export function normalizeAlias(alias) {
  if (alias === undefined || alias === null) return null;
  if (typeof alias !== 'string') return null;
  const trimmed = alias.trim().replace(/\s+/g, ' ');
  if (trimmed === '') return null;
  if (trimmed.length > 60) return null;
  return trimmed;
}
