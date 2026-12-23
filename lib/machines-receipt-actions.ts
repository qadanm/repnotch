// Shared receipt reconciliation for Today and the active tracker. Produces one
// explicit discriminated UI result and applies only safe local settlement:
// the immutable outbox body is never rewritten, resolved reviews never
// resurrect, and stale/conflicting receipts stop automatic retry.
import type { MachineOutboxRecord } from '@/lib/indexeddb';
import {
  confirmOutboxOp,
  markOutboxActionRequired,
  markOutboxReviewRequired,
  resolveOutboxReview,
} from '@/lib/machines-store';
import { checkOperationReceipt } from '@/lib/machines-receipt-client';

export interface ReceiptUiResult {
  status:
    | 'checking'
    | 'confirmed'
    | 'review'
    | 'resolved'
    | 'stale-generation'
    | 'conflict'
    | 'unverified'
    | 'not-found'
    | 'error';
  sessionId?: string;
  reviewId?: string;
  legacy?: boolean;
  reason?: string;
  resolution?: string | null;
}

export interface ReconcileMessages {
  reviewHelp: string;
  staleHelp: string;
  conflictHelp: string;
}

export interface ReconcileOutcome {
  ui: ReceiptUiResult;
  refresh: boolean;
  notice?: 'saved' | 'legacy';
}

export async function reconcileOperationReceipt(options: {
  op: MachineOutboxRecord;
  userId: string;
  messages: ReconcileMessages;
  now?: number;
  fetchImpl?: typeof fetch;
}): Promise<ReconcileOutcome> {
  const now = options.now ?? Date.now();
  const result = await checkOperationReceipt(options.op, {
    userId: options.userId,
    fetchImpl: options.fetchImpl,
  });
  switch (result.status) {
    case 'confirmed': {
      await confirmOutboxOp(options.userId, options.op.opId, result.sessionId, now);
      return {
        ui: {
          status: 'confirmed',
          sessionId: result.sessionId,
          ...(result.legacy ? { legacy: true } : {}),
        },
        refresh: true,
        notice: result.legacy ? 'legacy' : 'saved',
      };
    }
    case 'review': {
      await markOutboxReviewRequired(
        options.userId,
        options.op.opId,
        result.reviewId,
        options.messages.reviewHelp,
        now,
      );
      return {
        ui: { status: 'review', reviewId: result.reviewId },
        refresh: true,
      };
    }
    case 'resolved': {
      await resolveOutboxReview(
        options.userId,
        options.op.opId,
        {
          state: result.state,
          sessionId: result.sessionId,
          resolution: result.resolution,
          reviewId: result.reviewId,
        },
        now,
      );
      return {
        ui: {
          status: 'resolved',
          sessionId: result.sessionId ?? undefined,
          reviewId: result.reviewId ?? undefined,
          resolution: result.resolution,
        },
        refresh: true,
      };
    }
    case 'stale-generation': {
      await markOutboxActionRequired(
        options.userId,
        options.op.opId,
        options.messages.staleHelp,
        now,
      );
      return {
        ui: { status: 'stale-generation' },
        refresh: true,
      };
    }
    case 'conflict': {
      await markOutboxActionRequired(
        options.userId,
        options.op.opId,
        options.messages.conflictHelp,
        now,
      );
      return {
        ui: { status: 'conflict' },
        refresh: true,
      };
    }
    case 'unverified':
      return {
        ui: {
          status: 'unverified',
          reason:
            result.reason === 'fingerprint-missing'
              ? 'fingerprint-missing'
              : result.reason === 'fingerprint-unknown'
                ? 'fingerprint-unknown'
                : 'payload',
        },
        refresh: false,
      };
    case 'not-found':
      return { ui: { status: 'not-found' }, refresh: false };
    case 'account-changed':
      return {
        ui: { status: 'error', reason: 'account-changed' },
        refresh: false,
      };
    case 'transport-error':
      return {
        ui: { status: 'error', reason: 'transport' },
        refresh: false,
      };
    case 'invalid-response':
    case 'review-required':
      return {
        ui: { status: 'error', reason: 'invalid-response' },
        refresh: false,
      };
  }
}
