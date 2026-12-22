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
    !UUID.test(event.operationId) ||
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
