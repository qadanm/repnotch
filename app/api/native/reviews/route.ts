import { NextResponse } from 'next/server';
import { handleApiError, requireApiUserId } from '@/lib/api';
import { db } from '@/lib/db';
import { ensureLegacyReviews, reviewJson } from '@/lib/native/reviews';

// GET /api/native/reviews?state=open|resolved|dismissed|all&cursor=<id>&limit=50
// Signed-in browser owner only. Lists durable Health import reviews with the
// minimal typed fields needed to resolve them; raw HealthKit identifiers and
// tokens are never returned.
export async function GET(req: Request) {
  try {
    const userId = await requireApiUserId();
    const url = new URL(req.url);
    const state = url.searchParams.get('state') ?? 'open';
    const cursor = url.searchParams.get('cursor');
    const limitRaw = Number(url.searchParams.get('limit') ?? '50');
    const limit = Number.isInteger(limitRaw) && limitRaw > 0 ? Math.min(100, limitRaw) : 50;
    await ensureLegacyReviews(userId);
    const rows = await db.nativeHealthReview.findMany({
      where: {
        userId,
        ...(state === 'all' ? {} : { state }),
      },
      orderBy: { id: 'desc' },
      take: limit + 1,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const openCount = await db.nativeHealthReview.count({ where: { userId, state: 'open' } });
    return NextResponse.json(
      {
        reviews: page.map(reviewJson),
        nextCursor: hasMore ? (page[page.length - 1]?.id ?? null) : null,
        openCount,
      },
      { headers: { 'Cache-Control': 'private, no-store' } },
    );
  } catch (err) {
    return handleApiError(err);
  }
}
