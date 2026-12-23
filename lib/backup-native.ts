// Phase 5 portable native Health provenance for backup v21.
//
// Owner downloads may include imported session/body-mass links, receipts,
// samples and durable reviews so a same-instance restore keeps exact dedup and
// review decisions. They never include bearer tokens, token hashes, pairing
// codes/challenges, auth secrets or ephemeral Watch leases.

export const FORBIDDEN_BACKUP_KEYS = new Set([
  'bearerToken',
  'tokenHash',
  'pairingCode',
  'pairingChallenge',
  'challengeHash',
  'codeHash',
  'jwtSecret',
  'watchLease',
  'passwordHash',
  'accessToken',
  'refreshToken',
  'sessionCookie',
]);

export function findForbiddenBackupKey(value: unknown, path = '$'): string | null {
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      const found = findForbiddenBackupKey(value[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_BACKUP_KEYS.has(key)) return `${path}.${key}`;
      const found = findForbiddenBackupKey(child, `${path}.${key}`);
      if (found) return found;
    }
  }
  return null;
}

// Prisma rows are structurally dynamic here; the exported interfaces below
// are the portable contract and are validated at restore.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

export interface NativeBackupDevice {
  portableId: string;
  sourceId: string;
  deviceId: string | null;
  bindingRef: string | null;
  epoch: number;
  name: string;
  scopes: string[];
  bodyMassOptIn: boolean;
  createdAt: string;
}
export interface NativeBackupReceipt {
  portableId: string;
  devicePortableId: string | null;
  operationId: string;
  sourceId: string;
  kind: string;
  fingerprint: string;
  eventAt: string;
  status: string;
  reason: string | null;
  protocolVersion: number;
  sampleKey: string | null;
  instanceId: string | null;
  reviewPortableId: string | null;
  sessionIndex: number | null;
  bodyweightIndex: number | null;
  createdAt: string;
}
export interface NativeBackupSample {
  portableId: string;
  instanceId: string;
  sampleKey: string;
  kind: string;
  sourceId: string;
  eventAt: string;
  sessionIndex: number | null;
  bodyweightIndex: number | null;
  receiptPortableId: string | null;
  tombstone: boolean;
  tombstoneAt: string | null;
  provenance: string | null;
  createdAt: string;
}
export interface NativeBackupReview {
  portableId: string;
  instanceId: string;
  sampleKey: string | null;
  samplePortableId: string | null;
  receiptPortableId: string | null;
  devicePortableId: string | null;
  kind: string;
  reason: string;
  state: string;
  revision: number;
  payload: Record<string, unknown> | null;
  payloadSessionRefs?: {
    existingSessionId?: number | null;
    linkedSessionId?: number | null;
    importedSessionId?: number | null;
  };
  payloadBodyweightRefs?: {
    existingEntryId?: number | null;
    existingBodyweightEntryId?: number | null;
    linkedBodyweightEntryId?: number | null;
  };
  eventAt: string | null;
  resolution: string | null;
  resolutionNote: string | null;
  resolutionIdempotencyKey: string | null;
  resolutionFingerprint: string | null;
  linkedSessionIndex: number | null;
  linkedBodyweightIndex: number | null;
  provenance: string | null;
  sourceOperationId: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
}
export interface NativeBackup {
  binding: string | null;
  instanceId: string | null;
  devices: NativeBackupDevice[];
  receipts: NativeBackupReceipt[];
  samples: NativeBackupSample[];
  reviews: NativeBackupReview[];
}

export function buildNativeBackup(input: {
  userId: string;
  binding: string | null;
  instanceId: string | null;
  devices: Row[];
  receipts: Row[];
  samples: Row[];
  reviews: Row[];
  sessionIndexById: Map<string, number>;
  bodyweightIndexById: Map<string, number>;
  gymNameById?: Map<string, string>;
}): NativeBackup {
  const sessionRef = (id: string | null | undefined) =>
    id && input.sessionIndexById.has(id) ? input.sessionIndexById.get(id)! : null;
  const bodyweightRef = (id: string | null | undefined) =>
    id && input.bodyweightIndexById.has(id) ? input.bodyweightIndexById.get(id)! : null;
  const receiptPortable = new Map(
    input.receipts.map((row) => [row.id as string, row.id as string]),
  );
  const devicePortable = new Map(input.devices.map((row) => [row.id as string, row.id as string]));
  const samplePortable = new Map(input.samples.map((row) => [row.id as string, row.id as string]));
  const sessionRefValue = (payload: Row | null, key: string): number | null | undefined => {
    if (!payload || !(key in payload)) return undefined;
    const raw = payload[key];
    if (typeof raw !== 'string') return null;
    return input.sessionIndexById.has(raw) ? input.sessionIndexById.get(raw)! : null;
  };
  const bodyweightRefValue = (payload: Row | null, key: string): number | null | undefined => {
    if (!payload || !(key in payload)) return undefined;
    const raw = payload[key];
    if (typeof raw !== 'string') return null;
    return input.bodyweightIndexById.has(raw) ? input.bodyweightIndexById.get(raw)! : null;
  };
  const compactRefs = (values: Record<string, number | null | undefined>) => {
    const result: Record<string, number | null> = {};
    for (const [key, value] of Object.entries(values)) {
      if (value !== undefined) result[key] = value;
    }
    return Object.keys(result).length > 0 ? result : undefined;
  };

  return {
    binding: input.binding,
    instanceId: input.instanceId,
    devices: input.devices.map((d) => ({
      portableId: devicePortable.get(d.id)!,
      sourceId: d.sourceId,
      deviceId: d.deviceId ?? null,
      bindingRef: d.accountBinding ?? null,
      epoch: d.epoch,
      name: d.name,
      scopes: d.scopes,
      bodyMassOptIn: d.bodyMassOptIn,
      createdAt: (d.createdAt as Date).toISOString(),
    })),
    receipts: input.receipts.map((r) => ({
      portableId: receiptPortable.get(r.id)!,
      devicePortableId: devicePortable.get(r.deviceId) ?? null,
      operationId: r.operationId,
      sourceId: r.sourceId,
      kind: r.kind,
      fingerprint: r.fingerprint,
      eventAt: (r.eventAt as Date).toISOString(),
      status: r.status,
      reason: r.reason ?? null,
      protocolVersion: r.protocolVersion ?? 1,
      sampleKey: r.sampleKey ?? null,
      instanceId: r.instanceId ?? null,
      reviewPortableId: r.reviewId ?? null,
      sessionIndex: sessionRef(r.sessionId),
      bodyweightIndex: bodyweightRef(r.bodyweightEntryId),
      createdAt: (r.createdAt as Date).toISOString(),
    })),
    samples: input.samples.map((s) => ({
      portableId: samplePortable.get(s.id)!,
      instanceId: s.instanceId,
      sampleKey: s.sampleKey,
      kind: s.kind,
      sourceId: s.sourceId,
      eventAt: (s.eventAt as Date).toISOString(),
      sessionIndex: sessionRef(s.sessionId),
      bodyweightIndex: bodyweightRef(s.bodyweightEntryId),
      receiptPortableId: s.receiptId ?? null,
      tombstone: s.tombstone,
      tombstoneAt: s.tombstoneAt ? (s.tombstoneAt as Date).toISOString() : null,
      provenance: s.provenance ?? null,
      createdAt: (s.createdAt as Date).toISOString(),
    })),
    reviews: input.reviews.map((r) => {
      const rawPayload = (r.payload as Row | null) ?? null;
      // v22 never carries raw server identifiers inside review payloads; only
      // validated portable indexes in payloadSessionRefs/BodyweightRefs.
      const payload = rawPayload ? { ...rawPayload } : null;
      if (payload) {
        if (typeof payload.gymId === 'string') {
          const gymName = input.gymNameById?.get(payload.gymId);
          if (gymName) payload.gymName = gymName;
        }
        for (const key of [
          'existingSessionId',
          'linkedSessionId',
          'importedSessionId',
          'existingEntryId',
          'existingBodyweightEntryId',
          'linkedBodyweightEntryId',
          'gymId',
        ]) {
          delete payload[key];
        }
      }
      return {
        portableId: r.id,
        instanceId: r.instanceId,
        sampleKey: r.sampleKey ?? null,
        samplePortableId: r.sampleId ?? null,
        receiptPortableId: r.receiptId ?? null,
        devicePortableId: r.deviceId ?? null,
        kind: r.kind,
        reason: r.reason,
        state: r.state,
        revision: r.revision,
        payload,
        payloadSessionRefs: compactRefs({
          existingSessionId: sessionRefValue(rawPayload, 'existingSessionId'),
          linkedSessionId: sessionRefValue(rawPayload, 'linkedSessionId'),
          importedSessionId: sessionRefValue(rawPayload, 'importedSessionId'),
        }),
        payloadBodyweightRefs: compactRefs({
          existingEntryId: bodyweightRefValue(rawPayload, 'existingEntryId'),
          existingBodyweightEntryId: bodyweightRefValue(rawPayload, 'existingBodyweightEntryId'),
          linkedBodyweightEntryId: bodyweightRefValue(rawPayload, 'linkedBodyweightEntryId'),
        }),
        eventAt: r.eventAt ? (r.eventAt as Date).toISOString() : null,
        resolution: r.resolution ?? null,
        resolutionNote: r.resolutionNote ?? null,
        resolutionIdempotencyKey: r.resolutionIdempotencyKey ?? null,
        resolutionFingerprint: r.resolutionFingerprint ?? null,
        linkedSessionIndex: sessionRef(r.linkedSessionId),
        linkedBodyweightIndex: bodyweightRef(r.linkedBodyweightEntryId),
        provenance: r.provenance ?? null,
        sourceOperationId: r.sourceOperationId ?? null,
        createdAt: (r.createdAt as Date).toISOString(),
        updatedAt: (r.updatedAt as Date).toISOString(),
        resolvedAt: r.resolvedAt ? (r.resolvedAt as Date).toISOString() : null,
      };
    }),
  };
}

// Phase 6 portable-native validation. No raw server identifiers may persist
// inside review payloads: reference fields are reconstructed solely from
// validated portable indexes. v21 compatibility accepts legacy raw reference
// keys only when the corresponding portable index is also present; v22+
// exports omit raw keys entirely.
const RAW_REF_KEYS = new Set([
  'existingSessionId',
  'linkedSessionId',
  'importedSessionId',
  'gymId',
  'existingEntryId',
  'existingBodyweightEntryId',
  'linkedBodyweightEntryId',
]);

const CARDIO_PAYLOAD_KEYS = new Set([
  'kind',
  'eventKind',
  'source',
  'activity',
  'family',
  'durationSec',
  'distance',
  'distanceValue',
  'distanceUnit',
  'distanceM',
  'localDate',
  'timeZone',
  'datePrecision',
  'startInstant',
  'gymId',
  'details',
  'startAt',
  'endAt',
  'miles',
  'minutes',
  'fingerprint',
  'operationId',
  'existingStartAt',
  'existingEndAt',
  'existingSource',
  'existingLocalDate',
  'existingActivity',
  'existingDistanceM',
  'existingDurationSec',
  'existingEnteredDistance',
  'existingEnteredDistanceUnit',
  'gymName',
]);
const BODY_MASS_PAYLOAD_KEYS = new Set([
  'kind',
  'source',
  'kg',
  'dayStart',
  'dayEnd',
  'existingKg',
  'existingMeasuredAt',
]);
const DUPLICATE_PAYLOAD_KEYS = new Set(['eventKind', 'source', 'existingTombstone']);
const DELETION_PAYLOAD_KEYS = new Set(['source', 'deletedAt']);

function isPlainScalar(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  );
}

function validateNestedPayload(key: string, value: unknown): void {
  if (key !== 'distance' && key !== 'details') throw new Error('INVALID_PAYLOAD');
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('INVALID_PAYLOAD');
  }
  const obj = value as Record<string, unknown>;
  const allowed =
    key === 'distance' ? ['unit', 'value'] : ['speedKmh', 'inclinePct', 'resistanceLevel'];
  if (Object.keys(obj).some((k) => !allowed.includes(k))) throw new Error('INVALID_PAYLOAD');
  if (key === 'distance') {
    if (!['mi', 'km'].includes(obj.unit as string)) throw new Error('INVALID_PAYLOAD');
    if (typeof obj.value !== 'number' || !Number.isFinite(obj.value) || obj.value <= 0) {
      throw new Error('INVALID_PAYLOAD');
    }
  }
}

export function validateNativeBackup(
  native: NativeBackup,
  counts: { sessions: number; bodyweights: number },
  version = 22,
): void {
  const unique = (items: Array<{ portableId: string }>, code: string) => {
    const seen = new Set<string>();
    for (const item of items) {
      if (typeof item.portableId !== 'string' || !item.portableId || seen.has(item.portableId)) {
        throw new Error(code);
      }
      seen.add(item.portableId);
    }
    return seen;
  };
  const devices = unique(native.devices, 'DUPLICATE_ID');
  const receipts = unique(native.receipts, 'DUPLICATE_ID');
  const samples = unique(native.samples, 'DUPLICATE_ID');
  const reviews = unique(native.reviews, 'DUPLICATE_ID');
  const checkIndex = (value: unknown, max: number, code: string) => {
    if (value === null || value === undefined) return;
    if (!Number.isInteger(value) || (value as number) < 0 || (value as number) >= max) {
      throw new Error(code);
    }
  };
  const deviceSourceIds = new Set<string>();
  const deviceSourceById = new Map<string, string>();
  for (const d of native.devices) {
    if (typeof d.sourceId !== 'string' || !d.sourceId || deviceSourceIds.has(d.sourceId)) {
      throw new Error('DUPLICATE_ID');
    }
    deviceSourceIds.add(d.sourceId);
    deviceSourceById.set(d.portableId, d.sourceId);
  }
  const receiptKeys = new Set<string>();
  for (const r of native.receipts) {
    if (!r.devicePortableId || !devices.has(r.devicePortableId)) throw new Error('INVALID_LINK');
    if (r.reviewPortableId && !reviews.has(r.reviewPortableId)) throw new Error('INVALID_LINK');
    if (deviceSourceById.get(r.devicePortableId) !== r.sourceId) {
      throw new Error('INVALID_LINK');
    }
    const receiptKey = `${r.devicePortableId}\u0000${r.operationId}\u0000${r.kind}`;
    if (receiptKeys.has(receiptKey)) throw new Error('DUPLICATE_ID');
    receiptKeys.add(receiptKey);
    checkIndex(r.sessionIndex, counts.sessions, 'INVALID_LINK');
    checkIndex(r.bodyweightIndex, counts.bodyweights, 'INVALID_LINK');
  }
  const sampleKeys = new Set<string>();
  for (const s of native.samples) {
    if (s.receiptPortableId && !receipts.has(s.receiptPortableId)) throw new Error('INVALID_LINK');
    if (!deviceSourceIds.has(s.sourceId)) throw new Error('INVALID_LINK');
    const sampleKey = `${s.instanceId}\u0000${s.sampleKey}`;
    if (sampleKeys.has(sampleKey)) throw new Error('DUPLICATE_ID');
    sampleKeys.add(sampleKey);
    checkIndex(s.sessionIndex, counts.sessions, 'INVALID_LINK');
    checkIndex(s.bodyweightIndex, counts.bodyweights, 'INVALID_LINK');
  }
  const reviewReceiptReasons = new Set<string>();
  const sourceOperationIds = new Set<string>();
  for (const r of native.reviews) {
    if (r.samplePortableId && !samples.has(r.samplePortableId)) throw new Error('INVALID_LINK');
    if (r.receiptPortableId && !receipts.has(r.receiptPortableId)) throw new Error('INVALID_LINK');
    if (r.devicePortableId && !devices.has(r.devicePortableId)) throw new Error('INVALID_LINK');
    if (r.receiptPortableId) {
      const key = `${r.receiptPortableId}\u0000${r.reason}`;
      if (reviewReceiptReasons.has(key)) throw new Error('DUPLICATE_ID');
      reviewReceiptReasons.add(key);
    }
    if (r.sourceOperationId) {
      if (sourceOperationIds.has(r.sourceOperationId)) throw new Error('DUPLICATE_ID');
      sourceOperationIds.add(r.sourceOperationId);
    }
    for (const index of Object.values(r.payloadSessionRefs ?? {})) {
      checkIndex(index, counts.sessions, 'INVALID_LINK');
    }
    for (const index of Object.values(r.payloadBodyweightRefs ?? {})) {
      checkIndex(index, counts.bodyweights, 'INVALID_LINK');
    }
    checkIndex(r.linkedSessionIndex, counts.sessions, 'INVALID_LINK');
    checkIndex(r.linkedBodyweightIndex, counts.bodyweights, 'INVALID_LINK');
    if (
      r.resolutionFingerprint != null &&
      (typeof r.resolutionFingerprint !== 'string' ||
        !/^[0-9a-f]{64}$/i.test(r.resolutionFingerprint))
    ) {
      throw new Error('INVALID_PAYLOAD');
    }

    const payload = r.payload;
    if (payload !== null && payload !== undefined) {
      if (
        typeof payload !== 'object' ||
        Array.isArray(payload) ||
        Object.getPrototypeOf(payload) !== Object.prototype
      ) {
        throw new Error('INVALID_PAYLOAD');
      }
      let serialized: string;
      try {
        serialized = JSON.stringify(payload);
      } catch {
        throw new Error('INVALID_PAYLOAD');
      }
      if (serialized.length > 8192) throw new Error('INVALID_PAYLOAD');
      const allowedBase =
        r.reason === 'missing-distance' || r.reason === 'overlap-review'
          ? CARDIO_PAYLOAD_KEYS
          : r.reason === 'body-mass-day-has-entry'
            ? BODY_MASS_PAYLOAD_KEYS
            : r.reason === 'duplicate-sample-review'
              ? DUPLICATE_PAYLOAD_KEYS
              : r.reason === 'deletion-review-required'
                ? DELETION_PAYLOAD_KEYS
                : new Set<string>();
      const sessionRefs = r.payloadSessionRefs ?? {};
      const bodyweightRefs = r.payloadBodyweightRefs ?? {};
      for (const [key, value] of Object.entries(payload)) {
        if (RAW_REF_KEYS.has(key)) {
          if (value === null || value === undefined) continue;
          // Legacy v21 files included raw IDs alongside portable indexes;
          // never accept them without the corresponding validated index.
          if (version >= 22) throw new Error('INVALID_PAYLOAD');
          const hasRef = Object.hasOwn(sessionRefs, key) || Object.hasOwn(bodyweightRefs, key);
          if (!hasRef) throw new Error('INVALID_LINK');
          continue;
        }
        if (!allowedBase.has(key)) throw new Error('INVALID_PAYLOAD');
        if (isPlainScalar(value)) {
          if (typeof value === 'string' && value.length > 2000) {
            throw new Error('INVALID_PAYLOAD');
          }
          continue;
        }
        validateNestedPayload(key, value);
      }
      // Reject a payload reference index for a field not allowed by reason.
      if (r.reason === 'body-mass-day-has-entry') {
        if (
          Object.keys(sessionRefs).length > 0 ||
          Object.keys(bodyweightRefs).some((key) => key !== 'existingEntryId')
        ) {
          throw new Error('INVALID_LINK');
        }
      }
      if (r.reason === 'missing-distance' || r.reason === 'overlap-review') {
        if (Object.keys(bodyweightRefs).length > 0) throw new Error('INVALID_LINK');
      }
    }
  }
}
