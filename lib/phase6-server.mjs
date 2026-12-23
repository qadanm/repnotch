// Node-only canonical recovery helpers (SHA-256 + validated portable links).
// Kept separate from phase6-contracts.mjs so the browser never bundles crypto.
import { createHash } from 'node:crypto';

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
  throw new TypeError('noncanonical payload');
}

export const fingerprint = (value) => createHash('sha256').update(canonical(value)).digest('hex');

export function receiptDecision({ owner, generation, opId, body }, row, currentGeneration) {
  if (generation !== currentGeneration) return { state: 'stale_generation' };
  if (!row || row.owner !== owner || row.opId !== opId) return { state: 'not_found' };
  if (row.generation !== generation) return { state: 'stale_generation' };
  if (row.fingerprint !== fingerprint(body)) return { state: 'conflict' };
  const valid = new Set([
    'committed',
    'review_open',
    'review_imported',
    'review_kept_existing',
    'review_dismissed',
  ]);
  if (!valid.has(row.state)) throw new TypeError('unknown state');
  return {
    state: row.state,
    ...(row.sessionId ? { sessionId: row.sessionId } : {}),
    ...(row.reviewId ? { reviewId: row.reviewId } : {}),
  };
}

export function resolutionDecision({ owner, reviewId, key, body }, review, target) {
  if (!review || review.owner !== owner || review.id !== reviewId) return 'not_found';
  if (review.resolutionKey === key) {
    if (review.resolutionFingerprint == null) {
      // Legacy resolved rows only recorded an action; never accept changed
      // payload fields under the same idempotency key.
      return 'conflict';
    }
    return review.resolutionFingerprint === fingerprint(body) ? 'replay' : 'conflict';
  }
  if (review.state !== 'open') return 'conflict';
  if (!['keep_existing', 'record_separately', 'dismiss', 'delete_imported'].includes(body.action)) {
    return 'conflict';
  }
  if (['keep_existing', 'delete_imported'].includes(body.action)) {
    if (
      !target ||
      target.owner !== owner ||
      target.id !== review.targetId ||
      target.revision !== review.targetRevision ||
      target.kind !== review.targetKind ||
      !target.finished
    ) {
      return 'conflict';
    }
    if (
      body.action === 'delete_imported' &&
      (target.provenance !== 'native-import' || target.sourceIdentity !== review.sourceIdentity)
    ) {
      return 'conflict';
    }
  }
  return 'apply';
}

// Portable refs are integer indexes into validated, owner-local newly-created
// records. Raw server IDs are rejected in payloads; only allowed scalar fields
// are copied and reference fields come solely from validated portable indexes.
export function relinkPortable(payload, refs, links, allowed) {
  if (!payload || Array.isArray(payload) || Object.getPrototypeOf(payload) !== Object.prototype) {
    throw new TypeError('payload');
  }
  const out = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!allowed.includes(key)) throw new TypeError('unknown payload field');
    if (value !== null && !['string', 'boolean', 'number'].includes(typeof value)) {
      throw new TypeError('non scalar');
    }
    out[key] = value;
  }
  for (const [field, index] of Object.entries(refs)) {
    if (
      !['existingSessionId', 'importedSessionId', 'linkedSampleId'].includes(field) ||
      Object.hasOwn(out, field) ||
      !Number.isInteger(index) ||
      index < 0 ||
      index >= links.length ||
      typeof links[index] !== 'string' ||
      !links[index]
    ) {
      throw new TypeError('invalid link');
    }
    out[field] = links[index];
  }
  return out;
}
