// ============================================================
// Machine Day account-scoped IndexedDB store (browser only)
// ============================================================
// One IndexedDB database (GymCoachDB, version 2) holds:
// - machineDrafts: the latest unfinished draft per user, with a revision and
//   a short transaction lease so two tabs cannot silently overwrite;
// - machineOutbox: immutable finished-workout, walk and setup operations keyed
//   by `${userId}|${opId}`, with a claim lease for safe cross-tab flushing;
// - machinePhotos: resized JPEG blobs, device-local and keyed per user and
//   physical machine variant.
//
// Every multi-record change uses a single Dexie rw transaction over all
// stores it touches.

import {
  getDB,
  type MachineDraftRecord,
  type MachineOutboxKind,
  type MachineOutboxRecord,
  type MachineOutboxStatus,
  type MachinePhotoRecord,
} from '@/lib/indexeddb';
import {
  LEGACY_KEY_PREFIX,
  MachineStorageError,
  dataUrlToBlob,
  isUuid,
  isValidMachineDraft,
  parseLegacyMachineDay,
} from '@/lib/machines-legacy';
import { photoKey } from '@/lib/machines-photo';
import type { MachineDraft } from '@/lib/machines-state';

export const LEASE_MS = 15_000;
export const CLAIM_TTL_MS = 90_000;
export const SAVED_RETENTION_MS = 7 * 24 * 60 * 60 * 1000;

export function hasSecureCrypto(): boolean {
  return (
    typeof crypto !== 'undefined' &&
    typeof (crypto as { randomUUID?: unknown }).randomUUID === 'function'
  );
}

// Generates an operation UUID. Missing crypto.randomUUID on an insecure origin
// is its own error, never silently replaced by Math.random.
export function newOperationId(): string {
  if (!hasSecureCrypto()) {
    throw new MachineStorageError(
      'insecure-context',
      'A secure connection (HTTPS or localhost) is required to create a workout.',
    );
  }
  return crypto.randomUUID();
}

export function outboxKey(userId: string, opId: string): string {
  return `${userId}|${opId}`;
}

function validateDraftRecord(record: MachineDraftRecord): MachineDraftRecord {
  if (
    !record ||
    record.userId === undefined ||
    typeof record.revision !== 'number' ||
    !isValidMachineDraft(record.draft)
  ) {
    throw new MachineStorageError('malformed', 'Saved draft is malformed.');
  }
  return record;
}

export async function loadDraftRecord(userId: string): Promise<MachineDraftRecord | null> {
  const record = await getDB().machineDrafts.get(userId);
  return record ? validateDraftRecord(record) : null;
}

export interface LegacyMigrationResult {
  migrated: boolean;
  draft?: MachineDraft;
}

// Migrates the starter `machine-day:<userId>` localStorage key into the
// account-scoped IndexedDB stores. The legacy key is removed only after the
// IndexedDB transaction commits. Another account's key is never touched.
export async function migrateLegacyMachineDay(
  userId: string,
  now: number,
): Promise<LegacyMigrationResult> {
  const legacyKey = LEGACY_KEY_PREFIX + userId;
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(legacyKey);
  } catch {
    return { migrated: false };
  }
  if (raw == null) return { migrated: false };
  const migration = parseLegacyMachineDay(raw, now);
  if (!migration) return { migrated: false };
  if (migration.setups.length > 0 && !hasSecureCrypto()) {
    throw new MachineStorageError(
      'insecure-context',
      'A secure connection is required to migrate the saved setup.',
    );
  }
  const db = getDB();
  let storedDraft: MachineDraft | undefined;
  // Convert legacy data URLs to ArrayBuffer bytes before opening the
  // transaction, so no non-IndexedDB await runs inside it.
  const migratedPhotos: MachinePhotoRecord[] = [];
  for (const photo of migration.photos) {
    const blob = dataUrlToBlob(photo.dataUrl);
    if (!blob) continue;
    const bytes = await blob.arrayBuffer();
    migratedPhotos.push({
      key: photoKey(userId, photo.station, photo.variant, photo.machineNumber),
      userId,
      station: photo.station,
      variant: photo.variant,
      machineNumber: photo.machineNumber,
      bytes,
      mimeType: blob.type || 'image/jpeg',
      updatedAt: now,
    });
  }
  await db.transaction('rw', [db.machineDrafts, db.machineOutbox, db.machinePhotos], async () => {
    const existing = await db.machineDrafts.get(userId);
    if (!existing) {
      await db.machineDrafts.put({
        userId,
        draft: migration.draft,
        revision: 1,
        leaseOwner: null,
        leaseUntil: null,
        updatedAt: now,
      });
      storedDraft = migration.draft;
      for (const setup of migration.setups) {
        const opId = newOperationId();
        const body = JSON.stringify({ ...setup, id: opId });
        await db.machineOutbox.put(newOutboxRecord(userId, opId, 'setup', body, now));
      }
      for (const record of migratedPhotos) {
        await db.machinePhotos.put(record);
      }
    }
  });
  try {
    window.localStorage.removeItem(legacyKey);
  } catch {
    // The draft is already durably in IndexedDB; the key is retried next load.
  }
  return { migrated: storedDraft !== undefined, draft: storedDraft };
}

function newOutboxRecord(
  userId: string,
  opId: string,
  kind: MachineOutboxKind,
  body: string,
  now: number,
): MachineOutboxRecord {
  return {
    key: outboxKey(userId, opId),
    opId,
    userId,
    kind,
    body,
    createdAt: now,
    status: 'queued',
    attempts: 0,
    lastError: null,
    serverId: null,
    claimedBy: null,
    claimedAt: null,
    nextAttemptAt: null,
    savedAt: null,
    reviewId: null,
    resolution: null,
  };
}

export interface StartDraftResult {
  record: MachineDraftRecord;
  created: boolean;
}

// Allocates the one draft of an account, or returns the unfinished draft that
// already exists without overwriting it.
export async function startOrResumeDraft(
  userId: string,
  tabId: string,
  draft: MachineDraft,
  now: number,
): Promise<StartDraftResult> {
  if (!isValidMachineDraft(draft)) {
    throw new MachineStorageError('malformed', 'Draft is invalid.');
  }
  const db = getDB();
  // The unresolved-finish guard is part of the SAME transaction that creates a
  // draft: finishDraft deletes the draft and writes the lift outbox row in one
  // transaction, so another tab pressing Start can never slip between them.
  return db.transaction('rw', [db.machineDrafts, db.machineOutbox], async () => {
    const existing = await db.machineDrafts.get(userId);
    if (existing) {
      validateDraftRecord(existing);
      return { record: existing, created: false };
    }
    const ops = await db.machineOutbox.where('userId').equals(userId).toArray();
    if (
      ops.some(
        (op) =>
          op.userId !== userId || (op.kind === 'lift' && (op.status !== 'saved' || !op.serverId)),
      )
    ) {
      throw new MachineStorageError(
        'unresolved-finish',
        'A previous workout is still waiting for a saved receipt.',
      );
    }
    const record: MachineDraftRecord = {
      userId,
      draft,
      revision: 1,
      leaseOwner: tabId,
      leaseUntil: now + LEASE_MS,
      updatedAt: now,
    };
    await db.machineDrafts.put(record);
    return { record, created: true };
  });
}

// Reads the draft, checks revision and lease, and applies `updater` in one
// read-write transaction. Throws MachineStorageError('conflict') when another
// tab has moved the revision on, or ('lease') while another tab holds a live
// lease.
export async function mutateDraft(
  userId: string,
  tabId: string,
  expectedRevision: number,
  updater: (draft: MachineDraft) => MachineDraft,
  now: number,
): Promise<MachineDraftRecord> {
  return getDB().transaction('rw', getDB().machineDrafts, async () => {
    const record = await getDB().machineDrafts.get(userId);
    if (!record) throw new MachineStorageError('conflict', 'Draft no longer exists.');
    validateDraftRecord(record);
    if (record.revision !== expectedRevision) {
      throw new MachineStorageError('conflict', 'Draft was changed in another tab.');
    }
    if (record.leaseOwner && record.leaseOwner !== tabId && (record.leaseUntil ?? 0) > now) {
      throw new MachineStorageError('lease', 'Draft is being edited in another tab.');
    }
    const nextDraft = updater(record.draft);
    if (nextDraft === record.draft) return record;
    if (!isValidMachineDraft(nextDraft)) {
      throw new MachineStorageError('malformed', 'Draft update did not validate.');
    }
    const next: MachineDraftRecord = {
      ...record,
      draft: nextDraft,
      revision: record.revision + 1,
      leaseOwner: tabId,
      leaseUntil: now + LEASE_MS,
      updatedAt: now,
    };
    await getDB().machineDrafts.put(next);
    return next;
  });
}

// Recovery path for a malformed draft record: removes only this account's
// draft so the tracker can start fresh without touching photos or outbox.
export async function forceClearDraft(userId: string): Promise<void> {
  await getDB().machineDrafts.delete(userId);
}

export async function discardDraft(
  userId: string,
  tabId: string,
  expectedRevision: number,
  now: number,
): Promise<void> {
  await getDB().transaction('rw', getDB().machineDrafts, async () => {
    const record = await getDB().machineDrafts.get(userId);
    if (!record) return;
    validateDraftRecord(record);
    if (record.revision !== expectedRevision) {
      throw new MachineStorageError('conflict', 'Draft was changed in another tab.');
    }
    if (record.leaseOwner && record.leaseOwner !== tabId && (record.leaseUntil ?? 0) > now) {
      throw new MachineStorageError('lease', 'Draft is being edited in another tab.');
    }
    await getDB().machineDrafts.delete(userId);
  });
}

// Atomically freezes a finished workout into the outbox and clears the draft.
// A double Finish returns the already queued operation instead of creating a
// second one.
export async function finishDraft(
  userId: string,
  tabId: string,
  expectedRevision: number,
  opId: string,
  body: string,
  now: number,
): Promise<MachineOutboxRecord> {
  const db = getDB();
  return db.transaction('rw', [db.machineDrafts, db.machineOutbox], async () => {
    const existing = await db.machineOutbox.get(outboxKey(userId, opId));
    if (existing) {
      const record = await db.machineDrafts.get(userId);
      if (record && record.draft.id === opId) await db.machineDrafts.delete(userId);
      return existing;
    }
    const record = await db.machineDrafts.get(userId);
    if (!record) throw new MachineStorageError('conflict', 'Draft no longer exists.');
    validateDraftRecord(record);
    if (record.revision !== expectedRevision) {
      throw new MachineStorageError('conflict', 'Draft was changed in another tab.');
    }
    if (record.leaseOwner && record.leaseOwner !== tabId && (record.leaseUntil ?? 0) > now) {
      throw new MachineStorageError('lease', 'Draft is being edited in another tab.');
    }
    const op = newOutboxRecord(userId, opId, 'lift', body, now);
    await db.machineOutbox.put(op);
    await db.machineDrafts.delete(userId);
    return op;
  });
}

// Enqueues an immutable walk or setup operation. Repeated calls with the same
// operation UUID return the existing row.
export async function enqueueOperation(
  userId: string,
  opId: string,
  kind: 'walk' | 'cardio' | 'setup',
  body: string,
  now: number,
): Promise<MachineOutboxRecord> {
  if (!isUuid(opId)) throw new MachineStorageError('malformed', 'Invalid operation id.');
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const existing = await db.machineOutbox.get(key);
    if (existing) return existing;
    const op = newOutboxRecord(userId, opId, kind, body, now);
    await db.machineOutbox.put(op);
    return op;
  });
}

export async function listOutbox(userId: string): Promise<MachineOutboxRecord[]> {
  const rows = await getDB().machineOutbox.where('userId').equals(userId).toArray();
  return rows.sort((a, b) => a.createdAt - b.createdAt || a.key.localeCompare(b.key));
}

// Claims one queued operation for a flush. A claim abandoned by a dead tab is
// taken over after CLAIM_TTL_MS; the immutable operation UUID makes the
// retried request idempotent on the server.
export async function claimOutboxOp(
  userId: string,
  opId: string,
  tabId: string,
  now: number,
): Promise<MachineOutboxRecord | null> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.userId !== userId) return null;
    if (
      row.status === 'saved' ||
      row.status === 'action-required' ||
      row.status === 'review-required' ||
      row.status === 'resolved'
    ) {
      return null;
    }
    if (row.status === 'syncing') {
      // Claim ids are `${tabId}~${pageInstance}`. A new page instance in the
      // same browser tab means the previous page was reloaded or navigated
      // away, which aborted its in-flight request: take the row over at once.
      // A live claim in another tab keeps its lease until CLAIM_TTL_MS.
      const ownerTab = (row.claimedBy ?? '').split('~')[0];
      const myTab = tabId.split('~')[0];
      // Today and the cardio dialog use a persistent tab id without a page
      // suffix. A suspended or killed page can strand even its own claim.
      const sameTabReloaded = row.claimedBy !== tabId && ownerTab !== '' && ownerTab === myTab;
      if (!sameTabReloaded && now - (row.claimedAt ?? 0) < CLAIM_TTL_MS) return null;
      const taken = { ...row, claimedBy: tabId, claimedAt: now };
      await db.machineOutbox.put(taken);
      return taken;
    }
    if ((row.nextAttemptAt ?? 0) > now) return null;
    const claimed: MachineOutboxRecord = {
      ...row,
      status: 'syncing',
      claimedBy: tabId,
      claimedAt: now,
    };
    await db.machineOutbox.put(claimed);
    return claimed;
  });
}

export interface OutboxSettlement {
  status: MachineOutboxStatus;
  attempts: number;
  lastError: string | null;
  serverId?: string | null;
  nextAttemptAt?: number | null;
  reviewId?: string | null;
  resolution?: string | null;
}

export async function settleOutboxOp(
  userId: string,
  opId: string,
  tabId: string,
  claimedAt: number,
  settlement: OutboxSettlement,
  now: number,
): Promise<boolean> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    // Only this exact in-flight claim may settle. A reconciliation, explicit
    // retry, or takeover by the same tab may already have superseded it.
    if (
      !row ||
      row.userId !== userId ||
      row.status !== 'syncing' ||
      row.claimedBy !== tabId ||
      row.claimedAt !== claimedAt
    )
      return false;
    const terminal = settlement.status === 'saved' || settlement.status === 'resolved';
    const next: MachineOutboxRecord = {
      ...row,
      status: settlement.status,
      attempts: settlement.attempts,
      lastError: settlement.lastError,
      serverId: settlement.serverId ?? row.serverId,
      nextAttemptAt: settlement.nextAttemptAt ?? null,
      claimedBy: null,
      claimedAt: null,
      savedAt: terminal ? now : row.savedAt,
      reviewId: settlement.reviewId !== undefined ? settlement.reviewId : (row.reviewId ?? null),
      resolution:
        settlement.resolution !== undefined ? settlement.resolution : (row.resolution ?? null),
    };
    await db.machineOutbox.put(next);
    return true;
  });
}

export async function retryOutboxOp(userId: string, opId: string, _now: number): Promise<void> {
  const db = getDB();
  await db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.status === 'saved' || row.status === 'resolved') return;
    await db.machineOutbox.put({
      ...row,
      status: 'queued',
      nextAttemptAt: null,
      claimedBy: null,
      claimedAt: null,
      lastError: null,
      savedAt: null,
    });
  });
}

// Explicit user choice from the action-required banner. Only unsaved items
// can be removed this way.
export async function discardOutboxOp(userId: string, opId: string): Promise<void> {
  const db = getDB();
  await db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.status === 'saved' || row.status === 'resolved') return;
    await db.machineOutbox.delete(key);
  });
}

export async function pruneMachineOutbox(userId: string, now: number): Promise<number> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const rows = await db.machineOutbox.where('userId').equals(userId).toArray();
    const stale = rows.filter(
      (row) =>
        (row.status === 'saved' || row.status === 'resolved') &&
        (row.savedAt ?? 0) < now - SAVED_RETENTION_MS,
    );
    await db.machineOutbox.bulkDelete(stale.map((row) => row.key));
    return stale.length;
  });
}

// Reconciles a draft with sessions the server already has (for example after
// a lost response or a starter migration). An unfinished draft is never
// overwritten by anything else.
export async function reconcileDraftWithServer(
  userId: string,
  finishedImportKeys: readonly string[],
): Promise<MachineDraftRecord | null> {
  const db = getDB();
  return db.transaction('rw', db.machineDrafts, async () => {
    const record = await db.machineDrafts.get(userId);
    if (!record) return null;
    validateDraftRecord(record);
    if (finishedImportKeys.includes(`machines:${record.draft.id}`)) {
      await db.machineDrafts.delete(userId);
      return null;
    }
    return record;
  });
}

// ---- device-local photos ----

export async function putMachinePhoto(
  userId: string,
  station: string,
  variant: string,
  machineNumber: string,
  blob: Blob,
  now: number,
): Promise<MachinePhotoRecord> {
  const bytes = await blob.arrayBuffer();
  const record: MachinePhotoRecord = {
    key: photoKey(userId, station, variant, machineNumber),
    userId,
    station,
    variant,
    machineNumber,
    bytes,
    mimeType: blob.type || 'image/jpeg',
    updatedAt: now,
  };
  await getDB().machinePhotos.put(record);
  return record;
}

// Rebuilds the display/rotate Blob from the persisted bytes (or from an older
// record that still holds a Blob value).
export async function photoBlobOf(record: MachinePhotoRecord): Promise<Blob> {
  if (record.bytes instanceof ArrayBuffer) {
    return new Blob([record.bytes], { type: record.mimeType || 'image/jpeg' });
  }
  if (record.blob instanceof Blob) return record.blob;
  return new Blob([], { type: 'image/jpeg' });
}

export async function getMachinePhoto(
  userId: string,
  station: string,
  variant: string,
  machineNumber: string,
): Promise<MachinePhotoRecord | undefined> {
  return getDB().machinePhotos.get(photoKey(userId, station, variant, machineNumber));
}

export async function deleteMachinePhoto(
  userId: string,
  station: string,
  variant: string,
  machineNumber: string,
): Promise<void> {
  await getDB().machinePhotos.delete(photoKey(userId, station, variant, machineNumber));
}

export async function listMachinePhotos(userId: string): Promise<MachinePhotoRecord[]> {
  return getDB().machinePhotos.where('userId').equals(userId).toArray();
}

// Moves an operation into the review-required state after the server opened a
// durable review. It remains active (not counted as confirmed) and never blocks
// unrelated strength work.
export async function markOutboxReviewRequired(
  userId: string,
  opId: string,
  reviewId: string,
  message: string,
  _now: number,
): Promise<boolean> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.status === 'saved' || row.status === 'resolved') return Boolean(row);
    await db.machineOutbox.put({
      ...row,
      status: 'review-required',
      reviewId,
      lastError: message.slice(0, 300),
      nextAttemptAt: null,
      claimedBy: null,
      claimedAt: null,
    });
    return true;
  });
}

// Stops automatic retry after an explicit stale-generation or conflict
// receipt. The immutable body is never changed; export/review remain available.
export async function markOutboxActionRequired(
  userId: string,
  opId: string,
  message: string,
  _now: number,
): Promise<boolean> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.status === 'saved' || row.status === 'resolved') return Boolean(row);
    await db.machineOutbox.put({
      ...row,
      status: 'action-required',
      lastError: message.slice(0, 300),
      nextAttemptAt: null,
      claimedBy: null,
      claimedAt: null,
    });
    return true;
  });
}

// Applies a terminal receipt projection for review-backed operations. Kept
// existing/imported link to a session; dismissed resolves without a session.
export async function resolveOutboxReview(
  userId: string,
  opId: string,
  outcome: {
    state: 'review_imported' | 'review_kept_existing' | 'review_dismissed';
    sessionId?: string | null;
    resolution?: string | null;
    reviewId?: string | null;
  },
  now: number,
): Promise<boolean> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row) return false;
    const dismissed = outcome.state === 'review_dismissed';
    await db.machineOutbox.put({
      ...row,
      status: dismissed ? 'resolved' : 'saved',
      serverId: dismissed ? null : (outcome.sessionId ?? row.serverId ?? null),
      reviewId: outcome.reviewId ?? row.reviewId ?? null,
      resolution:
        outcome.resolution ??
        (outcome.state === 'review_imported'
          ? 'imported'
          : outcome.state === 'review_kept_existing'
            ? 'kept_existing'
            : 'dismissed'),
      lastError: null,
      nextAttemptAt: null,
      claimedBy: null,
      claimedAt: null,
      savedAt: now,
    });
    return true;
  });
}

// Confirms a receipt that was found on the server for an operation whose
// response may have been lost. It never edits the immutable body; it only
// moves the local row to saved with the server session id.
export async function confirmOutboxOp(
  userId: string,
  opId: string,
  serverId: string,
  now: number,
): Promise<boolean> {
  const db = getDB();
  return db.transaction('rw', db.machineOutbox, async () => {
    const key = outboxKey(userId, opId);
    const row = await db.machineOutbox.get(key);
    if (!row || row.status === 'saved' || row.status === 'resolved') return Boolean(row);
    await db.machineOutbox.put({
      ...row,
      status: 'saved',
      serverId,
      lastError: null,
      nextAttemptAt: null,
      claimedBy: null,
      claimedAt: null,
      savedAt: now,
    });
    return true;
  });
}

export interface LocalDaySnapshot {
  draft: { userId: string; id: string; sets: number } | null;
  // Raw account-scoped rows for sync/recovery UI.
  ops: MachineOutboxRecord[];
}

// Reads the draft and outbox in one read transaction so Today cannot observe a
// half-finished finish (draft deleted, lift outbox row not yet visible). Both
// stores are read by Dexie live queries, so UI updates stay reactive.
export async function loadLocalDaySnapshot(userId: string): Promise<LocalDaySnapshot> {
  const db = getDB();
  return db.transaction('r', [db.machineDrafts, db.machineOutbox], async () => {
    const record = await db.machineDrafts.get(userId);
    if (record) validateDraftRecord(record);
    const rows = await db.machineOutbox.where('userId').equals(userId).toArray();
    return {
      draft: record
        ? { userId: record.userId, id: record.draft.id, sets: record.draft.sets.length }
        : null,
      ops: rows.sort((a, b) => a.createdAt - b.createdAt || a.key.localeCompare(b.key)),
    };
  });
}
