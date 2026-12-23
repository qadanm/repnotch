import { NextResponse } from 'next/server';
import { z } from 'zod';
import { ApiError, handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { lockMachineUser } from '@/lib/machines-server';
import { reviewOutcomeState } from '@/lib/machines-receipt';

const querySchema = z.object({
  opId: z.string().uuid(),
  generation: z.coerce.number().int().min(1).max(1_000_000).optional(),
  fingerprint: z
    .string()
    .regex(/^[0-9a-f]{64}$/i)
    .optional(),
  // Explicit legacy v1 exact-opId path: v1 payloads have no derivable owner
  // generation or canonical digest. Never silently treated as verified.
  legacy: z.literal('1').optional(),
});

function noStore(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'private, no-store' },
  });
}

// GET /api/machines/receipt?opId=<uuid>&generation=<n>&fingerprint=<sha256>&legacy=1
//
// Owner-only, account-header-guarded projection of one immutable operation:
// committed session, open review, resolved review outcome, not-found or an
// explicit unverified state. It never creates or mutates rows. Lookup is
// scoped by owner, immutable generation and exact normalized body fingerprint;
// a changed retry or foreign operation never leaks another account's target.
// The same user lock as restore/review/write paths serializes receipt checks
// against those transactions. Receipt reads are no-store and side-effect free.
export async function GET(req: Request) {
  try {
    const userId = await requireApiUserId();
    const url = new URL(req.url);
    const parsed = querySchema.safeParse({
      opId: url.searchParams.get('opId'),
      generation: url.searchParams.get('generation') ?? undefined,
      fingerprint: url.searchParams.get('fingerprint') ?? undefined,
      legacy: url.searchParams.get('legacy') ?? undefined,
    });
    if (!parsed.success) throw new ApiError(400, 'Invalid operation ID.');
    const opId = parsed.data.opId.toLowerCase();
    if (req.headers.get('x-account') !== userId) {
      throw new ApiError(403, 'Account changed. Sign in again.');
    }
    const result = await db.$transaction(async (tx) => {
      await lockMachineUser(tx, userId);
      const user = await tx.user.findUniqueOrThrow({
        where: { id: userId },
        select: { ownerGeneration: true },
      });
      if (parsed.data.generation !== undefined && parsed.data.generation !== user.ownerGeneration) {
        return {
          status: 200,
          body: {
            status: 'stale-generation',
            state: 'stale_generation',
            opId,
            verified: false,
          },
        };
      }
      const session = await tx.session.findUnique({
        where: { userId_importKey: { userId, importKey: `machines:${opId}` } },
        select: { id: true, importKey: true, importFingerprint: true },
      });
      const review = await tx.nativeHealthReview.findUnique({
        where: {
          userId_sourceOperationId: { userId, sourceOperationId: `manual:${opId}` },
        },
      });
      const storedFingerprint =
        session?.importFingerprint ??
        (review?.payload as { fingerprint?: unknown } | null)?.fingerprint ??
        null;
      const suppliedFingerprint = parsed.data.fingerprint?.toLowerCase() ?? null;
      if (suppliedFingerprint && storedFingerprint !== null) {
        if (storedFingerprint !== suppliedFingerprint) {
          return {
            status: 409,
            body: {
              status: 'conflict',
              state: 'conflict',
              opId,
              verified: false,
              error: 'This operation ID was already used with different details.',
            },
          };
        }
      }
      if (session) {
        if (suppliedFingerprint && storedFingerprint === null) {
          // An old/partial row without a stored canonical digest cannot be
          // presented as an exact fingerprint match.
          return {
            status: 200,
            body: {
              status: 'unverified',
              state: 'unverified',
              opId,
              sessionId: session.id,
              verified: false,
            },
          };
        }
        return {
          status: 200,
          body: {
            status: 'confirmed',
            state: 'committed',
            opId,
            sessionId: session.id,
            fingerprint: session.importFingerprint,
            verified: Boolean(storedFingerprint && suppliedFingerprint),
            ...(parsed.data.legacy === '1' ? { legacy: true } : {}),
          },
        };
      }
      if (review) {
        const outcome = reviewOutcomeState(review);
        if (suppliedFingerprint && storedFingerprint === null) {
          return {
            status: 200,
            body: {
              status: 'unverified',
              state: 'unverified',
              opId,
              reviewId: review.id,
              verified: false,
            },
          };
        }
        if (outcome.state === 'review_open') {
          return {
            status: 200,
            body: {
              status: 'review-required',
              state: 'review_open',
              opId,
              reviewId: review.id,
              reviewState: review.state,
              verified: Boolean(storedFingerprint && suppliedFingerprint),
            },
          };
        }
        return {
          status: 200,
          body: {
            status: 'review-resolved',
            state: outcome.state,
            opId,
            reviewId: review.id,
            resolution: outcome.resolution,
            verified: Boolean(storedFingerprint && suppliedFingerprint),
            ...(outcome.sessionId ? { sessionId: outcome.sessionId } : {}),
          },
        };
      }
      // Not-found responses stay minimal and identical whether or not a
      // fingerprint was supplied, so they never leak target existence.
      return {
        status: 200,
        body: {
          status: 'not-found',
          state: 'not_found',
          opId,
        },
      };
    });
    return noStore(result.body, result.status);
  } catch (err) {
    const res = handleApiError(err);
    res.headers.set('Cache-Control', 'private, no-store');
    return res;
  }
}
