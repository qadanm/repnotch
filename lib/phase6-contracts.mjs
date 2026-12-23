// Phase 6 pure domain contracts shared by server, browser and tests. No DB,
// auth, network or clock side effects: callers supply `now`, ownership checks
// and already-resolved authoritative rows. These adapt the executable Phase 6
// reference contracts to the production schema's real bounds and field names.
export const CARDIO_TYPES = Object.freeze(['walk', 'treadmill', 'bike', 'elliptical']);
export const CARDIO_FAMILY = Object.freeze({
  walk: 'walking',
  treadmill: 'walking',
  bike: 'cycling',
  elliptical: 'elliptical',
});
const MILES_TO_METERS = 1609.344;
const MAX_DURATION_SEC = 86400;
const MAX_DISTANCE = 500;
const ALLOWED_FIELDS = new Set([
  'kind',
  'version',
  'opId',
  'activity',
  'durationSec',
  'distance',
  'localDate',
  'zone',
  'startInstant',
  'gymId',
  'details',
  'generation',
]);

function fail(message) {
  throw new TypeError(message);
}

export function calendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail('date format');
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) {
    fail('invalid date');
  }
  return value;
}

function formatDay(date, zone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  return ['year', 'month', 'day'].map((part) => parts.find((p) => p.type === part).value).join('-');
}

function finite(value, min, max, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    fail(label);
  }
  return value;
}

function nonEmpty(value, label) {
  if (typeof value !== 'string' || !value.trim() || value.length > 128) fail(label);
  return value;
}

export function cardioFamilyOf(activity) {
  return CARDIO_FAMILY[activity] ?? null;
}

// Converts an explicit user-entered local date/time + IANA zone into UTC.
// Returns {ok:false, reason:'invalid'|'ambiguous'} for nonexistent or repeated
// DST wall times so the UI can require explicit confirmation rather than
// guessing an offset.
export function localDateTimeToInstant(localDate, hhmm, zone) {
  if (
    typeof localDate !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(localDate) ||
    typeof hhmm !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(hhmm) ||
    typeof zone !== 'string' ||
    !zone
  ) {
    return { ok: false, reason: 'invalid' };
  }
  calendarDate(localDate);
  let zoneParts;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone }).format(new Date());
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  const [year, month, day] = localDate.split('-').map(Number);
  const [hour, minute] = hhmm.split(':').map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  const offsetAt = (utcMs) => {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(utcMs));
    const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const asUtc = Date.UTC(
      Number(p.year),
      Number(p.month) - 1,
      Number(p.day),
      Number(p.hour),
      Number(p.minute),
      Number(p.second),
    );
    return asUtc - Math.floor(utcMs / 1000) * 1000;
  };
  let candidate = targetUtc - offsetAt(targetUtc);
  candidate = targetUtc - offsetAt(candidate);
  const matches = (ms) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date(ms));
    const p = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${p.year}-${p.month}-${p.day}` === localDate && `${p.hour}:${p.minute}` === hhmm;
  };
  const candidates = [candidate - 3_600_000, candidate, candidate + 3_600_000].filter(matches);
  const unique = [...new Set(candidates)];
  if (unique.length === 1) {
    return { ok: true, instant: new Date(unique[0]).toISOString() };
  }
  return { ok: false, reason: unique.length > 1 ? 'ambiguous' : 'invalid' };
}

// Canonical family for inherited/imported cardio rows. Generic Walking stays
// walking, generic Cycling is cycling, Elliptical is elliptical; do not retag
// a historic activity as a specific selected modality.
export function cardioFamilyForExerciseName(name) {
  if (typeof name !== 'string') return null;
  const key = name.trim().toLowerCase();
  if (key === 'walking' || key === 'walk' || key === 'treadmill') return 'walking';
  if (key === 'cycling' || key === 'biking' || key === 'bike' || key === 'stationary bike') {
    return 'cycling';
  }
  if (key === 'elliptical') return 'elliptical';
  return null;
}

export function normalizeCardio(input, { now = new Date(), ownsGym = () => false } = {}) {
  if (
    !input ||
    typeof input !== 'object' ||
    Array.isArray(input) ||
    Object.keys(input).some((key) => !ALLOWED_FIELDS.has(key))
  ) {
    fail('unknown field');
  }
  if (input.kind !== 'cardio' || input.version !== 3) fail('operation');
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      input.opId ?? '',
    )
  ) {
    fail('opId');
  }
  if (!CARDIO_TYPES.includes(input.activity)) fail('activity');
  const generation =
    input.generation == null ? null : finite(input.generation, 1, 1_000_000, 'generation');
  if (generation !== null && !Number.isInteger(generation)) fail('generation');
  const durationSec = finite(input.durationSec, 1, MAX_DURATION_SEC, 'actual duration required');
  if (!Number.isInteger(durationSec)) fail('integer seconds');
  const zone = nonEmpty(input.zone, 'zone');
  let today;
  try {
    today = formatDay(now, zone);
  } catch {
    fail('zone');
  }
  const localDate = calendarDate(input.localDate);
  if (localDate > today) fail('future date');

  let distance = null;
  let distanceM = null;
  if (input.distance != null) {
    if (
      typeof input.distance !== 'object' ||
      Array.isArray(input.distance) ||
      Object.keys(input.distance).sort().join() !== 'unit,value' ||
      !['mi', 'km'].includes(input.distance.unit)
    ) {
      fail('distance unit');
    }
    const { unit, value } = input.distance;
    finite(value, 0.001, MAX_DISTANCE, 'positive measured distance');
    distance = { unit, value };
    distanceM = Math.round(value * (unit === 'mi' ? MILES_TO_METERS : 1000) * 1000) / 1000;
  }

  let interval = null;
  if (input.startInstant != null) {
    if (
      typeof input.startInstant !== 'string' ||
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(input.startInstant)
    ) {
      fail('explicit UTC measured start');
    }
    const start = new Date(input.startInstant);
    const normalized = input.startInstant.includes('.')
      ? input.startInstant
      : input.startInstant.replace(/Z$/, '.000Z');
    if (
      !Number.isFinite(+start) ||
      start.toISOString() !== normalized ||
      formatDay(start, zone) !== localDate ||
      +start + durationSec * 1000 > +now
    ) {
      fail('invalid measured interval');
    }
    interval = {
      start: start.toISOString(),
      end: new Date(+start + durationSec * 1000).toISOString(),
    };
  }

  const gymId = input.gymId ?? null;
  if (gymId !== null) {
    nonEmpty(gymId, 'gym');
    if (!ownsGym(gymId)) fail('gym ownership');
  }
  if (input.activity === 'walk' && gymId !== null) fail('walk gym not inferred');

  const details = {};
  const supported = {
    walk: [],
    treadmill: ['speedKmh', 'inclinePct'],
    bike: ['resistanceLevel'],
    elliptical: ['resistanceLevel'],
  }[input.activity];
  if (input.details != null) {
    if (
      typeof input.details !== 'object' ||
      Array.isArray(input.details) ||
      Object.getPrototypeOf(input.details) !== Object.prototype
    ) {
      fail('details');
    }
    for (const [key, value] of Object.entries(input.details)) {
      if (!supported.includes(key)) fail('inapplicable details');
      if (value == null) continue;
      if (key === 'speedKmh') details[key] = finite(value, 0.01, 100, key);
      else if (key === 'inclinePct') {
        const rounded = +finite(value, -15, 40, key).toFixed(1) + 0;
        details[key] = rounded;
      } else if (key === 'resistanceLevel') {
        if (!Number.isInteger(value)) fail(key);
        details[key] = finite(value, 1, 100, key);
      }
    }
  }

  return {
    kind: 'cardio',
    version: 3,
    opId: input.opId,
    activity: input.activity,
    family: CARDIO_FAMILY[input.activity],
    durationSec,
    distance,
    distanceM,
    localDate,
    zone,
    generation,
    precision: interval ? 'interval' : 'date-only',
    interval,
    gymId,
    details,
  };
}

export function machineToday({
  workoutDraft,
  finishPending,
  recoveryRequired,
  lastFinished,
  planned = false,
} = {}) {
  // Review/pending cardio intentionally never changes the primary machine
  // action: cardio is optional and cannot block strength training.
  if (recoveryRequired) return 'recover-machine';
  if (workoutDraft) return 'resume-machine';
  if (finishPending) return 'review-machine-finish';
  if (lastFinished) return 'view-machine-workout';
  return planned ? 'start-planned-machine' : 'start-machine';
}

export function cardioOverlap(a, b) {
  if (!a || !b || a.owner !== b.owner || a.family !== b.family) return false;
  if (a.source === 'manual' && b.source === 'manual' && a.opId !== b.opId) return false;
  if (a.interval && b.interval) {
    return a.interval.start < b.interval.end && b.interval.start < a.interval.end;
  }
  // Date-only is potential overlap, never automatic duplicate.
  return Boolean(a.localDate && a.localDate === b.localDate);
}

export function cardioProjection(receipts, owner) {
  const confirmed = new Map();
  const pending = new Set();
  const review = new Set();
  const ops = new Map();
  for (const receipt of receipts ?? []) {
    if (receipt.owner !== owner) continue;
    if (ops.has(receipt.opId)) {
      const previous = ops.get(receipt.opId);
      if (canonical(previous) !== canonical(receipt)) fail('conflicting receipts');
      continue;
    }
    ops.set(receipt.opId, receipt);
    if (receipt.state === 'pending') pending.add(receipt.opId);
    else if (receipt.state === 'review_open') review.add(receipt.opId);
    else if (['committed', 'review_imported', 'review_kept_existing'].includes(receipt.state)) {
      if (
        !receipt.sessionId ||
        !receipt.activity ||
        !CARDIO_TYPES.includes(receipt.activity) ||
        !Number.isInteger(receipt.durationSec) ||
        receipt.durationSec <= 0
      ) {
        fail('confirmed record');
      }
      if (confirmed.has(receipt.sessionId)) {
        const old = confirmed.get(receipt.sessionId);
        if (
          old.activity !== receipt.activity ||
          old.durationSec !== receipt.durationSec ||
          old.distanceM !== receipt.distanceM
        ) {
          fail('conflicting confirmed records');
        }
      } else {
        confirmed.set(receipt.sessionId, receipt);
      }
    } else if (!['review_dismissed', 'stale_generation', 'conflict'].includes(receipt.state)) {
      fail('receipt state');
    }
  }
  const byType = {};
  for (const receipt of confirmed.values()) {
    const bucket = (byType[receipt.activity] ??= {
      count: 0,
      durationSec: 0,
      measuredDistanceM: 0,
      measuredDistanceCount: 0,
    });
    bucket.count += 1;
    bucket.durationSec += receipt.durationSec;
    if (receipt.distanceM != null) {
      bucket.measuredDistanceM += finite(receipt.distanceM, 0, 1_000_000, 'distance');
      bucket.measuredDistanceCount += 1;
    }
  }
  return {
    confirmed: confirmed.size,
    pending: pending.size,
    review: review.size,
    byType,
  };
}

// Stable JSON with sorted object keys; arrays keep order. Undefined is not a
// valid canonical value (callers omit optional fields explicitly instead).
export function canonical(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number' && Number.isFinite(value)) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  fail('noncanonical payload');
}

export function equipmentCandidates(rows, { owner, gymId, station, variant }) {
  return (rows ?? [])
    .filter(
      (row) =>
        row.owner === owner &&
        row.gymId === gymId &&
        row.station === station &&
        row.variant === variant &&
        !row.archived,
    )
    .sort(
      (a, b) =>
        String(b.lastUsed ?? '').localeCompare(String(a.lastUsed ?? '')) ||
        String(a.alias ?? a.label ?? '').localeCompare(String(b.alias ?? b.label ?? ''), 'en') ||
        String(a.id).localeCompare(String(b.id)),
    );
}

// Exact-equipment quick chooser for the current station variant. Only real,
// active GymEquipment identities at this gym/station/variant are offered.
// Recent exact use comes first, then stable alphabetical label/machine/id.
// Duplicated labels keep their known distinguishing details (machine number,
// seat, pads/notes) so the user picks the exact physical unit explicitly.
export function equipmentChoices(rows, { station, variant }) {
  const eligible = (rows ?? []).filter(
    (row) =>
      row && row.equipmentId && row.station === station && row.variant === variant && !row.archived,
  );
  const labelCounts = new Map();
  for (const row of eligible) {
    const label = String(row.alias ?? '').trim() || String(row.name ?? '');
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  const choices = eligible.map((row) => {
    const label = String(row.alias ?? '').trim() || String(row.name ?? '');
    const duplicate = (labelCounts.get(label) ?? 0) > 1;
    const parts = [];
    const machineNumber = String(row.machineNumber ?? '').trim();
    if (machineNumber && (duplicate || !row.alias)) {
      parts.push({ kind: 'number', value: machineNumber });
    }
    if (duplicate) {
      const seat = String(row.seat ?? '').trim();
      if (seat) parts.push({ kind: 'seat', value: seat });
      const adjustments = String(row.adjustments ?? '').trim();
      if (adjustments) parts.push({ kind: 'adjustments', value: adjustments });
      // Nothing distinguishing was known: still keep the stable short ID so
      // two distinct records never look identical in the chooser.
      if (parts.length === 0) parts.push({ kind: 'id', value: String(row.equipmentId).slice(-4) });
    } else {
      const seat = String(row.seat ?? '').trim();
      if (seat) parts.push({ kind: 'seat', value: seat });
    }
    const detail = parts
      .map((part) => {
        if (part.kind === 'number') return `#${part.value}`;
        if (part.kind === 'seat') return `Seat ${part.value}`;
        if (part.kind === 'adjustments') return part.value;
        return `ID ${part.value}`;
      })
      .join(' · ');
    return {
      id: String(row.equipmentId),
      machineNumber,
      label,
      detailParts: parts,
      detail,
      lastUsedAt: Number.isFinite(row.lastUsedAt) ? row.lastUsedAt : null,
      recent: Number.isFinite(row.lastUsedAt) && row.lastUsedAt > 0,
      current: false,
    };
  });
  choices.sort(
    (a, b) =>
      (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0) ||
      a.label.localeCompare(b.label, 'en', { sensitivity: 'base' }) ||
      a.machineNumber.localeCompare(b.machineNumber) ||
      a.id.localeCompare(b.id),
  );
  return choices;
}

export function comparable(a, b) {
  return Boolean(
    a &&
    b &&
    a.owner === b.owner &&
    a.gymId === b.gymId &&
    a.equipmentId &&
    a.equipmentId === b.equipmentId &&
    a.kind === 'weight' &&
    b.kind === 'weight' &&
    Number.isFinite(a.canonicalKg) &&
    Number.isFinite(b.canonicalKg) &&
    a.reps === b.reps,
  );
}

export function latestExact(rows, { owner, gymId, equipmentId }) {
  if (!equipmentId) return { latest: null, prior: null, chart: false };
  const records = (rows ?? [])
    .filter((row) => row.owner === owner && row.gymId === gymId && row.equipmentId === equipmentId)
    .sort(
      (a, b) =>
        String(b.date).localeCompare(String(a.date)) || String(b.id).localeCompare(String(a.id)),
    );
  const latest = records[0] ?? null;
  const prior = records.slice(1).find((row) => comparable(latest, row)) ?? null;
  return { latest, prior, chart: Boolean(prior) };
}
