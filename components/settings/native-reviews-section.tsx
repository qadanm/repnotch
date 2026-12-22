'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { CalendarClock, RefreshCw, ShieldAlert } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/card';

interface ReviewPayload {
  kind?: string;
  startAt?: string;
  endAt?: string;
  distanceM?: number | null;
  existingSessionId?: string | null;
  existingStartAt?: string | null;
  existingEndAt?: string | null;
  kg?: number;
  existingKg?: number;
  existingMeasuredAt?: string | null;
  existingEntryId?: string | null;
  linkedSessionId?: string | null;
  linkedBodyweightEntryId?: string | null;
  deletedAt?: string | null;
  existingTombstone?: boolean;
}

interface ReviewItem {
  id: string;
  kind: string;
  reason: string;
  state: string;
  revision: number;
  hasPayload: boolean;
  payload: ReviewPayload | null;
  eventAt: string | null;
  createdAt: string;
  resolution: string | null;
  linkedSessionId: string | null;
  linkedBodyweightEntryId: string | null;
  allowedActions: string[];
}

const MILE_M = 1609.344;

// Settings > Imports to review. Owner-scoped durable review list for native
// Apple Health imports. Every action posts an optimistic expectedRevision with
// an idempotency key; a 409 replaces the row with the latest server version.
export function NativeReviewsSection({ userId }: { userId: string }) {
  const t = useTranslations('machines.nativeReviews');
  const locale = useLocale();
  const router = useRouter();
  const [items, setItems] = useState<ReviewItem[]>([]);
  const [openCount, setOpenCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [distances, setDistances] = useState<Record<string, string>>({});
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/native/reviews?state=open&limit=50', {
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('load failed');
      const json = (await res.json()) as { reviews?: ReviewItem[]; openCount?: number };
      setItems(json.reviews ?? []);
      setOpenCount(json.openCount ?? json.reviews?.length ?? 0);
      setError(null);
    } catch {
      setError(t('loadError'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  function replaceItem(updated: ReviewItem) {
    setItems((current) =>
      updated.state === 'open'
        ? current.map((item) => (item.id === updated.id ? updated : item))
        : current.filter((item) => item.id !== updated.id),
    );
  }

  async function resolve(review: ReviewItem, action: string, extra: Record<string, unknown> = {}) {
    if (busyId) return;
    setBusyId(review.id);
    setMessage(null);
    setError(null);
    try {
      const res = await fetch(`/api/native/reviews/${encodeURIComponent(review.id)}/resolve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-account': userId,
        },
        body: JSON.stringify({
          action,
          expectedRevision: review.revision,
          idempotencyKey: crypto.randomUUID(),
          ...extra,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        review?: ReviewItem;
        error?: string;
      } | null;
      if (res.status === 409) {
        if (json?.review) replaceItem(json.review);
        setMessage(json?.error ?? t('conflict'));
        if (action === 'review-linked-import') setConfirmingId(null);
        return;
      }
      if (!res.ok || !json?.review) {
        setError(json?.error ?? t('actionError'));
        return;
      }
      replaceItem(json.review);
      setOpenCount((count) => Math.max(0, count - 1));
      setMessage(t('resolved'));
      setConfirmingId(null);
      setDistances((current) => {
        const next = { ...current };
        delete next[review.id];
        return next;
      });
      router.refresh();
    } catch {
      setError(t('actionError'));
    } finally {
      setBusyId(null);
    }
  }

  const fmt = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
  const fmtTime = (iso?: string | null) => {
    if (!iso) return t('unknownTime');
    const date = new Date(iso);
    return Number.isFinite(date.getTime()) ? fmt.format(date) : t('unknownTime');
  };
  const miles = (meters?: number | null) =>
    typeof meters === 'number' && Number.isFinite(meters)
      ? `${(meters / MILE_M).toFixed(2)} mi`
      : t('unknownTime');
  const minutesBetween = (start?: string | null, end?: string | null) => {
    if (!start || !end) return null;
    const ms = Date.parse(end) - Date.parse(start);
    if (!Number.isFinite(ms) || ms <= 0) return null;
    return t('duration', { minutes: Math.max(1, Math.round(ms / 60_000)) });
  };
  const buttonClass =
    'inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-3 text-sm font-semibold hover:bg-secondary disabled:opacity-50';
  const primaryClass =
    'inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50';

  return (
    <Card>
      <span id="health-reviews" className="sr-only" />
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-base font-semibold">
            <ShieldAlert className="size-4" aria-hidden="true" />
            {t('title')}
            {openCount > 0 && (
              <span
                data-testid="native-reviews-count"
                className="rounded-full bg-[hsl(var(--signal))] px-2 py-0.5 font-mono text-[11px] font-bold text-[#141716]"
              >
                {openCount}
              </span>
            )}
          </h2>
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {t('refresh')}
          </button>
        </div>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="leading-relaxed text-muted-foreground">{t('intro')}</p>
        {message && (
          <p
            role="status"
            className="rounded-lg border border-border bg-background p-2 text-sm font-medium"
          >
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
            {error}
          </p>
        )}
        {loading ? (
          <p className="text-muted-foreground">{t('loading')}</p>
        ) : items.length === 0 ? (
          <p className="text-muted-foreground">{t('empty')}</p>
        ) : (
          <ul className="grid gap-3">
            {items.map((review) => {
              const p = review.payload ?? {};
              const busy = busyId === review.id;
              const linked = Boolean(p.linkedSessionId) || Boolean(p.linkedBodyweightEntryId);
              return (
                <li
                  key={review.id}
                  data-testid="native-review-item"
                  data-reason={review.reason}
                  className="grid gap-3 rounded-xl border border-border bg-background p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {review.reason === 'missing-distance'
                          ? t('missingDistanceNote')
                          : review.reason === 'overlap-review'
                            ? t('overlapNote')
                            : review.reason === 'body-mass-day-has-entry'
                              ? t('bodyMassNote')
                              : review.reason === 'deletion-review-required'
                                ? t('deletionNote')
                                : review.reason === 'duplicate-sample-review'
                                  ? t('duplicateSample')
                                  : t('legacyNoPayload')}
                      </p>
                      {!review.hasPayload && review.reason !== 'duplicate-sample-review' && (
                        <p className="mt-1 text-xs text-muted-foreground">{t('legacyNoPayload')}</p>
                      )}
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                        <CalendarClock className="size-3.5" aria-hidden="true" />
                        {fmtTime(review.eventAt ?? review.createdAt)}
                      </p>
                    </div>
                  </div>

                  {review.hasPayload && review.reason === 'overlap-review' && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-lg border border-border bg-card p-2">
                        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t('existingWalk')}
                        </p>
                        <p className="mt-1 font-semibold">
                          {p.existingStartAt
                            ? `${fmtTime(p.existingStartAt)} – ${fmtTime(p.existingEndAt)}`
                            : t('unknownTime')}
                        </p>
                        {minutesBetween(p.existingStartAt, p.existingEndAt) && (
                          <p className="text-xs text-muted-foreground">
                            {minutesBetween(p.existingStartAt, p.existingEndAt)}
                          </p>
                        )}
                      </div>
                      <div className="rounded-lg border border-border bg-card p-2">
                        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t('incomingWalk')}
                        </p>
                        <p className="mt-1 font-semibold">
                          {fmtTime(p.startAt)} – {fmtTime(p.endAt)}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {miles(p.distanceM)}
                          {minutesBetween(p.startAt, p.endAt)
                            ? ` · ${minutesBetween(p.startAt, p.endAt)}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  )}

                  {review.hasPayload && review.reason === 'missing-distance' && (
                    <div className="grid gap-1 rounded-lg border border-border bg-card p-2">
                      <p className="text-xs text-muted-foreground">
                        {fmtTime(p.startAt)} – {fmtTime(p.endAt)}
                        {minutesBetween(p.startAt, p.endAt)
                          ? ` · ${minutesBetween(p.startAt, p.endAt)}`
                          : ''}
                      </p>
                      {review.allowedActions.includes('enter-distance') && (
                        <label className="grid gap-1 text-xs">
                          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                            {t('distanceLabel')}
                          </span>
                          <input
                            type="number"
                            inputMode="decimal"
                            step="0.01"
                            min="0.01"
                            max="621"
                            className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                            value={distances[review.id] ?? ''}
                            onChange={(e) =>
                              setDistances((current) => ({
                                ...current,
                                [review.id]: e.target.value,
                              }))
                            }
                            disabled={busy}
                          />
                        </label>
                      )}
                    </div>
                  )}

                  {review.hasPayload && review.reason === 'body-mass-day-has-entry' && (
                    <div className="grid gap-2 sm:grid-cols-2">
                      <div className="rounded-lg border border-border bg-card p-2">
                        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t('existingMass')}
                        </p>
                        <p className="mt-1 font-semibold">
                          {typeof p.existingKg === 'number' ? `${p.existingKg.toFixed(1)} kg` : '—'}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {fmtTime(p.existingMeasuredAt)}
                        </p>
                      </div>
                      <div className="rounded-lg border border-border bg-card p-2">
                        <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                          {t('incomingMass')}
                        </p>
                        <p className="mt-1 font-semibold">
                          {typeof p.kg === 'number' ? `${p.kg.toFixed(1)} kg` : '—'}
                        </p>
                      </div>
                    </div>
                  )}

                  {review.hasPayload && review.reason === 'deletion-review-required' && (
                    <div className="grid gap-1 rounded-lg border border-border bg-card p-2 text-xs">
                      {linked ? (
                        <p className="font-medium text-foreground">
                          {p.linkedSessionId ? t('linkedSession') : t('linkedBodyMass')}
                        </p>
                      ) : (
                        <p className="text-muted-foreground">{t('deletionNoLinked')}</p>
                      )}
                    </div>
                  )}

                  {confirmingId === review.id && (
                    <div
                      role="alertdialog"
                      aria-labelledby={`remove-title-${review.id}`}
                      className="grid gap-2 rounded-lg border border-[hsl(var(--accent-text))] bg-card p-3"
                    >
                      <p id={`remove-title-${review.id}`} className="font-semibold">
                        {t('confirmRemoveTitle')}
                      </p>
                      <p className="text-xs text-muted-foreground">{t('confirmRemoveBody')}</p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          className={primaryClass}
                          disabled={busy}
                          onClick={() =>
                            void resolve(review, 'review-linked-import', { confirmRemoval: true })
                          }
                        >
                          {t('removeLinkedImport')}
                        </button>
                        <button
                          type="button"
                          className={buttonClass}
                          disabled={busy}
                          onClick={() => setConfirmingId(null)}
                        >
                          {t('cancel')}
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {review.allowedActions.includes('enter-distance') && (
                      <button
                        type="button"
                        className={primaryClass}
                        disabled={busy}
                        onClick={() => {
                          const raw = (distances[review.id] ?? '').trim();
                          const value = /^\d+(?:\.\d+)?$/.test(raw) ? Number(raw) : NaN;
                          if (!Number.isFinite(value) || value <= 0 || value > 621) {
                            setError(t('actionError'));
                            return;
                          }
                          void resolve(review, 'enter-distance', {
                            distanceM: value * MILE_M,
                          });
                        }}
                      >
                        {t('enterDistance')}
                      </button>
                    )}
                    {review.allowedActions.includes('keep-existing') && (
                      <button
                        type="button"
                        className={primaryClass}
                        disabled={busy}
                        onClick={() => void resolve(review, 'keep-existing')}
                      >
                        {t('keepExisting')}
                      </button>
                    )}
                    {review.allowedActions.includes('import-separately') && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => void resolve(review, 'import-separately')}
                      >
                        {t('importSeparately')}
                      </button>
                    )}
                    {review.allowedActions.includes('replace-confirmed') && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => void resolve(review, 'replace-confirmed')}
                      >
                        {t('replaceConfirmed')}
                      </button>
                    )}
                    {review.allowedActions.includes('review-linked-import') && linked && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => setConfirmingId(review.id)}
                      >
                        {t('reviewLinkedImport')}
                      </button>
                    )}
                    {review.allowedActions.includes('rescan') && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => void resolve(review, 'rescan')}
                      >
                        {t('rescan')}
                      </button>
                    )}
                    {review.allowedActions.includes('dismiss') && (
                      <button
                        type="button"
                        className={buttonClass}
                        disabled={busy}
                        onClick={() => void resolve(review, 'dismiss')}
                      >
                        {t('dismiss')}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
