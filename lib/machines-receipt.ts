// Server-owned operation receipt projection and review-resolution helpers.
// The original outbox body and native receipt rows stay immutable; review
// state is the separate authoritative state that determines terminal outcome.
import { fingerprint } from '@/lib/phase6-server.mjs';
import { reviewJson } from '@/lib/native/reviews';
import type { NativeHealthReview } from '@/prisma/generated/client';

export type ReviewOutcomeState =
  | 'review_open'
  | 'review_imported'
  | 'review_kept_existing'
  | 'review_dismissed';

export function resolutionDecisionFingerprint(body: {
  action: string;
  expectedRevision: number;
  note?: string | null;
  distanceM?: number | null;
  confirmRemoval?: boolean | null;
}): string {
  return fingerprint({
    action: body.action,
    expectedRevision: body.expectedRevision,
    note: body.note ?? null,
    distanceM: body.distanceM ?? null,
    confirmRemoval: body.confirmRemoval ?? null,
  });
}

export function isLegacyResolutionReplay(
  body: {
    action: string;
    note?: string;
    distanceM?: number;
    confirmRemoval?: boolean;
  },
  review: Pick<NativeHealthReview, 'resolution'>,
): boolean {
  return (
    !body.note &&
    body.distanceM === undefined &&
    body.confirmRemoval === undefined &&
    review.resolution === body.action
  );
}

export function reviewOutcomeState(
  review: Pick<NativeHealthReview, 'state' | 'resolution' | 'linkedSessionId' | 'id'>,
): { state: ReviewOutcomeState; resolution?: string; sessionId?: string | null } {
  if (review.state === 'open') {
    return { state: 'review_open' };
  }
  if (review.resolution === 'import-separately' || review.resolution === 'enter-distance') {
    return {
      state: 'review_imported',
      resolution: review.resolution === 'import-separately' ? 'imported' : 'imported',
      sessionId: review.linkedSessionId,
    };
  }
  if (review.resolution === 'keep-existing') {
    return {
      state: 'review_kept_existing',
      resolution: 'kept_existing',
      sessionId: review.linkedSessionId,
    };
  }
  return { state: 'review_dismissed', resolution: 'dismissed', sessionId: null };
}

export function reviewResolvedResponse(review: NativeHealthReview) {
  const outcome = reviewOutcomeState(review);
  return {
    id: outcome.sessionId ?? null,
    reviewRequired: false,
    reviewResolved: true,
    reviewId: review.id,
    resolution: review.resolution,
    outcome: outcome.state,
    review: reviewJson(review),
  };
}

export function reviewRequiredResponse(review: NativeHealthReview) {
  return {
    id: null,
    reviewRequired: true,
    reviewId: review.id,
    review: reviewJson(review),
  };
}
