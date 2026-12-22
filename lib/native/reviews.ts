// Server helpers for durable native-health reviews. A review carries only the
// minimal typed data needed to resolve it; receipts stay immutable and tokens
// or raw HealthKit UUIDs are never exposed here.
import { db } from '@/lib/db';
import type { NativeHealthReview } from '@/prisma/generated/client';

export type ReviewReason =
  | 'missing-distance'
  | 'overlap-review'
  | 'body-mass-day-has-entry'
  | 'deletion-review-required'
  | 'duplicate-sample-review'
  | 'legacy-v1-unavailable';

const REVIEW_REASONS = new Set<string>([
  'missing-distance',
  'overlap-review',
  'body-mass-day-has-entry',
  'deletion-review-required',
  'duplicate-sample-review',
  'legacy-v1-unavailable',
]);

export function reviewActions(review: {
  state: string;
  reason: string;
  hasPayload: boolean;
}): string[] {
  if (review.state !== 'open') return [];
  if (!review.hasPayload) return ['dismiss', 'rescan'];
  switch (review.reason) {
    case 'missing-distance':
      return ['enter-distance', 'dismiss'];
    case 'overlap-review':
      return ['keep-existing', 'import-separately', 'dismiss'];
    case 'body-mass-day-has-entry':
      return ['keep-existing', 'replace-confirmed', 'dismiss'];
    case 'deletion-review-required':
      return ['keep-existing', 'review-linked-import', 'dismiss'];
    case 'duplicate-sample-review':
      return ['keep-existing', 'dismiss'];
    default:
      return ['dismiss'];
  }
}

export function reviewJson(review: NativeHealthReview) {
  const hasPayload = review.payload !== null && review.payload !== undefined;
  return {
    id: review.id,
    kind: review.kind,
    reason: review.reason,
    state: review.state,
    revision: review.revision,
    hasPayload,
    payload: hasPayload ? review.payload : null,
    eventAt: review.eventAt?.toISOString() ?? null,
    createdAt: review.createdAt.toISOString(),
    updatedAt: review.updatedAt.toISOString(),
    resolvedAt: review.resolvedAt?.toISOString() ?? null,
    resolution: review.resolution,
    resolutionNote: review.resolutionNote,
    linkedSessionId: review.linkedSessionId,
    linkedBodyweightEntryId: review.linkedBodyweightEntryId,
    allowedActions: reviewActions({
      state: review.state,
      reason: review.reason,
      hasPayload,
    }),
  };
}

function legacyReason(receiptReason: string | null, kind: string): string {
  if (receiptReason && REVIEW_REASONS.has(receiptReason)) return receiptReason;
  if (kind.startsWith('delete-')) return 'deletion-review-required';
  if (kind === 'walk') return 'overlap-review';
  if (kind === 'body-mass') return 'body-mass-day-has-entry';
  return 'legacy-v1-unavailable';
}

// Old v1 review receipts were stored without an actionable payload. Surface
// them honestly as durable legacy review rows (no invented fields; only
// dismiss/rescan offered). Idempotent via the unique (receiptId, reason) key.
export async function ensureLegacyReviews(userId: string): Promise<void> {
  const receipts = await db.nativeHealthReceipt.findMany({
    where: {
      userId,
      status: { in: ['review-required', 'source-deleted-review'] },
    },
    orderBy: { createdAt: 'asc' },
    take: 500,
  });
  if (receipts.length === 0) return;
  const existing = await db.nativeHealthReview.findMany({
    where: { userId, receiptId: { in: receipts.map((receipt) => receipt.id) } },
    select: { receiptId: true, reason: true },
  });
  const seen = new Set(existing.map((row) => `${row.receiptId}:${row.reason}`));
  const instanceId = (
    await db.serverInstance.findUnique({
      where: { key: 'singleton' },
      select: { instanceId: true },
    })
  )?.instanceId;
  for (const receipt of receipts) {
    const reason = legacyReason(receipt.reason, receipt.kind);
    const key = `${receipt.id}:${reason}`;
    if (seen.has(key)) continue;
    try {
      await db.nativeHealthReview.create({
        data: {
          userId,
          instanceId: receipt.instanceId ?? instanceId ?? 'unknown-instance',
          sampleKey: receipt.sampleKey,
          receiptId: receipt.id,
          deviceId: receipt.deviceId,
          kind: receipt.kind,
          reason,
          payload: undefined,
          eventAt: receipt.eventAt,
          state: 'open',
          revision: 1,
        },
      });
      seen.add(key);
    } catch {
      // A concurrent GET/retry created the unique row first; keep going.
    }
  }
}
