// Transport contract for the optional native Health import companion. Pure,
// dependency-free, shared by server validation, tests and docs. It validates
// shape/timestamps/canonical identity only; authentication, ownership, body
// limits, rate limits and transactional import live at the API boundary.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UTC_MS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function exactDate(value) {
  return (
    typeof value === 'string' &&
    UTC_MS.test(value) &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString() === value
  );
}
function exactKeys(object, keys) {
  return (
    object !== null &&
    typeof object === 'object' &&
    !Array.isArray(object) &&
    Object.keys(object).sort().join(',') === keys.slice().sort().join(',')
  );
}
function inRange(value, max) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= max;
}

export function validateHealthEvent(event) {
  if (
    !exactKeys(event, [
      'version',
      'operationId',
      'source',
      'sourceId',
      'kind',
      'eventAt',
      'payload',
    ]) ||
    event.version !== 1 ||
    event.source !== 'apple-health' ||
    typeof event.operationId !== 'string' ||
    !UUID.test(event.operationId) ||
    typeof event.sourceId !== 'string' ||
    !UUID.test(event.sourceId) ||
    !exactDate(event.eventAt)
  ) {
    return false;
  }
  const payload = event.payload;
  switch (event.kind) {
    case 'walk':
      return (
        exactKeys(payload, ['endAt', 'distanceM']) &&
        exactDate(payload.endAt) &&
        Date.parse(payload.endAt) > Date.parse(event.eventAt) &&
        (payload.distanceM === null || inRange(payload.distanceM, 1_000_000))
      );
    case 'body-mass':
      return exactKeys(payload, ['kg']) && inRange(payload.kg, 1000);
    case 'delete-walk':
    case 'delete-body-mass':
      return exactKeys(payload, []);
    default:
      return false;
  }
}

export function classifyHealthEvent(event, { bodyMassOptIn = false } = {}) {
  if (!validateHealthEvent(event)) return 'invalid';
  if (event.kind === 'body-mass' && !bodyMassOptIn) return 'permission-required';
  if (event.kind === 'walk' && event.payload.distanceM === null) return 'review-missing-distance';
  if (event.kind.startsWith('delete-')) return 'review-source-deletion';
  return 'review-import';
}

// Order-independent canonical form used for the idempotency fingerprint.
export function canonicalHealthEvent(event) {
  if (!validateHealthEvent(event)) throw new Error('Invalid event');
  return JSON.stringify([
    event.version,
    event.operationId.toLowerCase(),
    event.source,
    event.sourceId.toLowerCase(),
    event.kind,
    event.eventAt,
    event.kind === 'walk'
      ? [event.payload.endAt, event.payload.distanceM]
      : event.kind === 'body-mass'
        ? [event.payload.kg]
        : [],
  ]);
}

export function healthReceiptDecision(incoming, previous) {
  if (!validateHealthEvent(incoming)) return 'invalid';
  if (!previous) return 'new';
  return canonicalHealthEvent(incoming) === canonicalHealthEvent(previous)
    ? 'duplicate'
    : 'conflict';
}

// ============================================================
// Protocol v2: explicit sample identity and immutable delete target.
// v1 functions above stay unchanged so v1 fingerprints/receipts remain stable.
// ============================================================
const SAMPLE_KEY = /^[a-f0-9]{64}$/i;
const V2_KEYS = [
  'version',
  'operationId',
  'source',
  'sourceId',
  'kind',
  'eventAt',
  'sampleKey',
  'payload',
];

export function validateHealthEventV2(event) {
  if (
    !exactKeys(event, V2_KEYS) ||
    event.version !== 2 ||
    event.source !== 'apple-health' ||
    typeof event.operationId !== 'string' ||
    !UUID.test(event.operationId) ||
    typeof event.sourceId !== 'string' ||
    !UUID.test(event.sourceId) ||
    typeof event.sampleKey !== 'string' ||
    !SAMPLE_KEY.test(event.sampleKey) ||
    !exactDate(event.eventAt)
  ) {
    return false;
  }
  const payload = event.payload;
  switch (event.kind) {
    case 'walk':
      return (
        exactKeys(payload, ['endAt', 'distanceM']) &&
        exactDate(payload.endAt) &&
        Date.parse(payload.endAt) > Date.parse(event.eventAt) &&
        (payload.distanceM === null || inRange(payload.distanceM, 1_000_000))
      );
    case 'body-mass':
      return exactKeys(payload, ['kg']) && inRange(payload.kg, 1000);
    case 'delete-walk':
    case 'delete-body-mass': {
      if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
        return false;
      }
      const keys = Object.keys(payload);
      if (keys.length === 0) return true;
      // Observation wall-clock metadata is optional and NOT part of identity.
      return exactKeys(payload, ['deletedAt']) && exactDate(payload.deletedAt);
    }
    default:
      return false;
  }
}

export function classifyHealthEventV2(event, { bodyMassOptIn = false } = {}) {
  if (!validateHealthEventV2(event)) return 'invalid';
  if (event.kind === 'body-mass' && !bodyMassOptIn) return 'permission-required';
  if (event.kind === 'walk' && event.payload.distanceM === null) return 'review-missing-distance';
  if (event.kind.startsWith('delete-')) return 'review-source-deletion';
  return 'review-import';
}

// Canonical v2 form. Deletion identity is the stable sampleKey + kind; the
// observation wall-clock (eventAt/deletedAt) is deliberately excluded so a
// regenerated retry still matches the original immutable operation/fingerprint.
export function canonicalHealthEventV2(event) {
  if (!validateHealthEventV2(event)) throw new Error('Invalid event');
  return JSON.stringify([
    2,
    event.operationId.toLowerCase(),
    event.source,
    event.sourceId.toLowerCase(),
    event.kind,
    event.sampleKey.toLowerCase(),
    event.kind === 'walk'
      ? [event.eventAt, event.payload.endAt, event.payload.distanceM]
      : event.kind === 'body-mass'
        ? [event.eventAt, event.payload.kg]
        : [],
  ]);
}

export function healthReceiptDecisionV2(incoming, previous) {
  if (!validateHealthEventV2(incoming)) return 'invalid';
  if (!previous) return 'new';
  return canonicalHealthEventV2(incoming) === canonicalHealthEventV2(previous)
    ? 'duplicate'
    : 'conflict';
}

export function validateWireEvent(event) {
  if (event && typeof event === 'object' && !Array.isArray(event)) {
    if (event.version === 2) return validateHealthEventV2(event);
    if (event.version === 1) return validateHealthEvent(event);
  }
  return false;
}

export function canonicalWireEvent(event) {
  return event?.version === 2 ? canonicalHealthEventV2(event) : canonicalHealthEvent(event);
}
