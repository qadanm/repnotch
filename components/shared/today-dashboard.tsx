'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, HeartPulse, Plus, RefreshCw } from 'lucide-react';
import { EquipmentArt } from '@/components/machines/equipment-art';
import {
  confirmOutboxOp,
  discardOutboxOp,
  loadLocalDaySnapshot,
  retryOutboxOp,
  type LocalDaySnapshot,
} from '@/lib/machines-store';
import { startOrResumeMachineWorkout } from '@/lib/machines-start';
import { weeklySummary, type MachineSnapshot } from '@/lib/machines';
import { dateKeyInTimeZone } from '@/lib/history-calendar';
import { isValidTimeZone } from '@/lib/history-calendar';
import { isTrainingDay, projectDay } from '@/lib/machines-read-model.mjs';
import { formatDistance, formatDuration } from '@/lib/cardio';
import { projectOutbox, projectWeekSession } from '@/lib/machines-day';
import { TodayWeek } from '@/components/shared/today-week';
import { defaultMachinePreferences, type MachinePlanPreferences } from '@/lib/machines-preferences';
import { AddCardioDialog } from '@/components/machines/add-cardio-dialog';
import { consumeMachineJustSaved, JUST_SAVED_EVENT } from '@/lib/machines-notice';
import { reconcileOperationReceipt } from '@/lib/machines-receipt-actions';
import {
  SyncSheet,
  SyncStatusBar,
  type ReceiptResult,
} from '@/app/(app)/machines/components/sync-status';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { flushMachineOutbox } from '@/lib/machines-sync';
import { isSignedInAccount, SIGNED_IN_ACCOUNT_KEY } from '@/lib/signed-in-account';
import { getMachineTabId } from '@/lib/machines-tab';
import type { MachineOutboxRecord } from '@/lib/indexeddb';

const DAY_KEYS = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
] as const;

interface Props {
  userId: string;
  snapshot: MachineSnapshot;
  preferences?: MachinePlanPreferences;
  initialTimeZone?: string;
}

type LocalQuery = ({ state: 'ready' } & LocalDaySnapshot) | { state: 'error' };

// Today is one calm day agenda, not a dashboard of equal cards. Its primary
// action is derived from verified owner + atomic IndexedDB draft/outbox +
// confirmed server snapshot + saved preferences. A queued finish is never
// treated as saved, and a queued walk is never counted as confirmed.
export function TodayDashboard({ userId, snapshot, preferences, initialTimeZone = 'UTC' }: Props) {
  const prefs = preferences ?? defaultMachinePreferences();
  const trainingDays = prefs.trainingDays;
  const t = useTranslations('machines.today');
  const headerT = useTranslations('machines.header');
  const draftT = useTranslations('machines.draft');
  const cardioT = useTranslations('machines.cardio');
  const statusT = useTranslations('machines.status');
  const setupT = useTranslations('machines.setup');
  const detailT = useTranslations('history.detail');
  const syncT = useTranslations('machines.sync');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const [nowMs, setNowMs] = useState(snapshot.now);
  const [viewerZone, setViewerZone] = useState(initialTimeZone);
  // Time-zone dependent week art renders after mount; the viewer zone starts
  // from the server cookie/UTC snapshot so first hydration always matches.
  const [mounted, setMounted] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  const [accountOk, setAccountOk] = useState(true);
  const [online, setOnline] = useState(true);
  const [syncOpen, setSyncOpen] = useState(false);
  const [receipts, setReceipts] = useState<Record<string, ReceiptResult>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [gymBusy, setGymBusy] = useState(false);
  const [pendingGymId, setPendingGymId] = useState<string | null>(null);
  const flushingRef = useRef(false);

  useEffect(() => {
    setMounted(true);
    try {
      const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (isValidTimeZone(browserZone)) setViewerZone(browserZone);
    } catch {
      // Keep the deterministic initial zone.
    }
    const sync = () => setNowMs(Date.now());
    sync();
    const timer = window.setInterval(sync, 60_000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('focus', sync);
    window.addEventListener('online', sync);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      window.removeEventListener('online', sync);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 12_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    // Consume the one-time handoff from the tracker only when this navigation
    // actually saved. Nothing is recovered from time windows or on hard reload,
    // so a stale saved toast never reappears in a later session.
    const show = (kind: string | null | undefined) => {
      if (!kind) return;
      setNotice(
        kind === 'walk' || kind === 'cardio'
          ? cardioT('saved')
          : kind === 'setup'
            ? setupT('saved')
            : statusT('saved'),
      );
    };
    show(consumeMachineJustSaved());
    const onSaved = (event: Event) => {
      const kind = (event as CustomEvent<{ kind?: string }>).detail?.kind;
      try {
        window.sessionStorage.removeItem('repnotch.machine-just-saved');
      } catch {
        // Ignore storage access failures.
      }
      show(kind);
    };
    window.addEventListener(JUST_SAVED_EVENT, onSaved);
    return () => window.removeEventListener(JUST_SAVED_EVENT, onSaved);
  }, [cardioT, statusT, setupT]);

  const flushNow = useCallback(async () => {
    if (flushingRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (!isSignedInAccount(userId)) {
      setAccountOk(false);
      return;
    }
    flushingRef.current = true;
    try {
      const result = await flushMachineOutbox({
        userId,
        tabId: getMachineTabId(),
      });
      if (result.accountChanged) {
        setAccountOk(false);
        return;
      }
      if (result.savedOps.length > 0) {
        const savedCardio = result.savedOps.some(
          (saved) => saved.op.kind === 'walk' || saved.op.kind === 'cardio',
        );
        const savedLift = result.savedOps.some((saved) => saved.op.kind === 'lift');
        setNotice(savedCardio ? cardioT('saved') : savedLift ? statusT('saved') : setupT('saved'));
        router.refresh();
      } else if (result.reviewRequired > 0 || result.resolved > 0) {
        router.refresh();
      }
    } catch {
      // Offline or storage failure leaves the queued rows untouched.
    } finally {
      flushingRef.current = false;
    }
  }, [userId, router, cardioT, statusT, setupT]);

  useEffect(() => {
    setAccountOk(isSignedInAccount(userId));
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
    void flushNow();
    const onOnline = () => {
      setOnline(true);
      setNowMs(Date.now());
      void flushNow();
    };
    const onOffline = () => setOnline(false);
    const onFocus = () => {
      setNowMs(Date.now());
      setAccountOk(isSignedInAccount(userId));
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        setNowMs(Date.now());
        setAccountOk(isSignedInAccount(userId));
        void flushNow();
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key !== SIGNED_IN_ACCOUNT_KEY) return;
      const same = isSignedInAccount(userId);
      setAccountOk(same);
      if (same) void flushNow();
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('focus', onFocus);
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [userId, flushNow]);

  const local = useLiveQuery<LocalQuery>(async () => {
    try {
      const snapshotLocal = await loadLocalDaySnapshot(userId);
      return { state: 'ready', ...snapshotLocal };
    } catch {
      return { state: 'error' };
    }
  }, [userId, retryKey]);

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const todayKey = dateKeyInTimeZone(now, viewerZone);
  const confirmedSessions = useMemo(
    () => snapshot.weekSessions.map(projectWeekSession),
    [snapshot.weekSessions],
  );
  const rawOps: MachineOutboxRecord[] = useMemo(
    () => (local?.state === 'ready' ? local.ops : []),
    [local],
  );

  // Retry queued outbox rows from Today once their backoff is due: an aborted
  // or lost response may have been settled with nextAttemptAt after the
  // initial mount flush attempted it. Only runs while work is waiting.
  const hasActiveQueue = rawOps.some((op) => op.status === 'queued' || op.status === 'syncing');
  useEffect(() => {
    if (!hasActiveQueue) return;
    const timer = window.setInterval(() => {
      if (typeof navigator === 'undefined' || navigator.onLine) void flushNow();
    }, 3_000);
    return () => window.clearInterval(timer);
  }, [hasActiveQueue, flushNow]);
  const projectedOps = useMemo(() => projectOutbox(rawOps), [rawOps]);
  const storage: 'loading' | 'ready' | 'failed' = !local
    ? 'loading'
    : local.state === 'error'
      ? 'failed'
      : 'ready';
  const day = projectDay({
    ownerId: userId,
    verifiedOwnerId: accountOk ? userId : null,
    storage,
    draft: local?.state === 'ready' ? local.draft : null,
    operations: projectedOps,
    confirmedSessions,
    today: todayKey,
    plannedLift: isTrainingDay(now, trainingDays),
  });
  const primary = day.primary;
  const cardioOps = rawOps.filter((op) => op.kind === 'walk' || op.kind === 'cardio');
  const localCardioPending = cardioOps.filter((op) =>
    ['queued', 'syncing', 'action-required'].includes(op.status),
  ).length;
  const localCardioReview = cardioOps.filter((op) => op.status === 'review-required').length;
  const cardioReviewCount = Math.max(snapshot.openCardioReviewCount ?? 0, localCardioReview);
  const recentCardio = snapshot.recentCardio ?? [];

  const summary = useMemo(
    () => weeklySummary(snapshot.weekSessions, now, viewerZone),
    [snapshot.weekSessions, now, viewerZone],
  );
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: viewerZone,
  }).format(now);
  const dayLabel = (weekday: number) => {
    const key = DAY_KEYS[weekday] ?? 'monday';
    return common(`days.${key}`);
  };
  const todayWeekday = (() => {
    const [year, month, day] = todayKey.split('-').map(Number);
    return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1, 12)).getUTCDay();
  })();
  const draftSets = local?.state === 'ready' ? (local.draft?.sets ?? 0) : 0;

  const onStart = useCallback(async () => {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    const result = await startOrResumeMachineWorkout(userId, snapshot, prefs);
    if (!result.ok) {
      setStarting(false);
      if (result.reason === 'unresolved') {
        setStartError(t('unresolvedFinish'));
        setRetryKey((key) => key + 1);
        void flushNow();
      } else if (result.reason === 'account') {
        setAccountOk(false);
        setStartError(t('verifyAccountBody'));
      } else {
        setStartError(result.reason === 'insecure' ? draftT('insecureContext') : t('storageTitle'));
      }
      return;
    }
    router.push('/machines');
  }, [starting, userId, snapshot, prefs, draftT, t, router, flushNow]);

  async function checkReceipt(op: MachineOutboxRecord) {
    if (!accountOk) return;
    setReceipts((prev) => ({ ...prev, [op.key]: { status: 'checking' } }));
    const outcome = await reconcileOperationReceipt({
      op,
      userId,
      messages: {
        reviewHelp: syncT('reviewHelp'),
        staleHelp: syncT('staleGenerationHelp'),
        conflictHelp: syncT('conflictHelp'),
      },
    });
    setReceipts((prev) => ({ ...prev, [op.key]: outcome.ui }));
    if (outcome.refresh) router.refresh();
    if (outcome.notice === 'saved') setNotice(t('savedToAccount'));
    if (outcome.notice === 'legacy') setNotice(t('legacySavedToAccount'));
  }

  async function confirmFromReceipt(op: MachineOutboxRecord, sessionId: string) {
    await confirmOutboxOp(userId, op.opId, sessionId, Date.now());
    setNotice(t('savedToAccount'));
    router.refresh();
  }

  async function retryOperation(op: MachineOutboxRecord) {
    setReceipts((prev) => {
      const next = { ...prev };
      delete next[op.key];
      return next;
    });
    await retryOutboxOp(userId, op.opId, Date.now());
    await flushNow();
  }

  async function discardOperation(op: MachineOutboxRecord) {
    await discardOutboxOp(userId, op.opId);
    setReceipts((prev) => {
      const next = { ...prev };
      delete next[op.key];
      return next;
    });
  }

  async function activateGym(gymId: string) {
    if (gymBusy || gymId === snapshot.gym?.id) return;
    setGymBusy(true);
    try {
      const res = await fetch(`/api/gyms/${encodeURIComponent(gymId)}/activate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        setPendingGymId(null);
        router.refresh();
      }
    } catch {
      // Stay on the current gym; nothing was changed locally.
    } finally {
      setGymBusy(false);
    }
  }

  const onGymSelected = (gymId: string) => {
    if (!gymId || gymId === snapshot.gym?.id) return;
    // A live draft keeps the gym frozen at Start; switching only affects the
    // next new session and asks for explicit confirmation.
    if (primary === 'resume' || (local?.state === 'ready' && local.draft)) {
      setPendingGymId(gymId);
      return;
    }
    void activateGym(gymId);
  };

  const primaryButton =
    'rn-primary min-h-14 w-full rounded-xl px-5 text-center font-display text-lg font-bold tracking-tight disabled:opacity-60';
  const secondaryButton =
    'rn-button min-h-12 w-full rounded-xl px-4 text-sm font-semibold disabled:opacity-50';
  const firstVisit =
    draftSets === 0 &&
    snapshot.weekSessions.length === 0 &&
    (primary === 'start' || primary === 'start-optional');
  const showCompactArt =
    !firstVisit && (primary === 'resume' || (primary === 'start' && snapshot.previous.length > 0));
  const startLabel = primary === 'start-optional' ? t('startMachine') : t('start');
  const startingLabel = starting ? t('starting') : startLabel;

  const startButton = (
    <button
      type="button"
      className={primaryButton}
      onClick={() => void onStart()}
      disabled={starting}
    >
      <span>{startingLabel}</span>
      {!starting && <ArrowRight className="size-5" aria-hidden="true" />}
    </button>
  );

  let eyebrow = t('eyebrow');
  let cardTitle = t('planTitle');
  let cardBody: React.ReactNode = (
    <p className="text-[15px] text-muted-foreground">{t('planMeta')}</p>
  );
  let primaryAction: React.ReactNode = null;
  let secondaryAction: React.ReactNode = null;
  let rail: React.ReactNode = null;

  switch (primary) {
    case 'verify-account':
      eyebrow = t('eyebrow');
      cardTitle = t('verifyAccountTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('verifyAccountBody')}</p>;
      primaryAction = (
        <Link href="/login" className={primaryButton}>
          {t('verifyAccountAction')}
        </Link>
      );
      break;
    case 'loading':
      cardTitle = t('planTitle');
      cardBody = (
        <p role="status" aria-live="polite" className="text-[15px] text-muted-foreground">
          {t('loading')}
        </p>
      );
      primaryAction = (
        <button type="button" className={primaryButton} disabled aria-busy="true">
          {t('loading')}
        </button>
      );
      break;
    case 'recover-storage':
      cardTitle = t('storageTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('storageBody')}</p>;
      primaryAction = (
        <button
          type="button"
          className={primaryButton}
          onClick={() => setRetryKey((key) => key + 1)}
        >
          <RefreshCw className="size-5" aria-hidden="true" />
          {t('retry')}
        </button>
      );
      break;
    case 'resume':
      cardBody = (
        <p className="text-[15px] text-muted-foreground">{t('resumeMeta', { count: draftSets })}</p>
      );
      primaryAction = (
        <Link href="/machines" className={primaryButton}>
          <span>{t('resume')}</span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
      );
      rail = (
        <div className="flex gap-1" aria-hidden="true">
          {Array.from({ length: 16 }, (_, index) => (
            <span
              key={index}
              className={`h-1.5 flex-1 rounded-sm ${index < draftSets ? 'bg-foreground' : 'bg-border'}`}
            />
          ))}
        </div>
      );
      break;
    case 'pending-finish':
    case 'review-finish':
      cardTitle = primary === 'pending-finish' ? t('pendingFinishTitle') : t('reviewFinishTitle');
      cardBody = (
        <p className="text-[15px] text-muted-foreground">
          {primary === 'pending-finish' ? t('pendingFinishBody') : t('reviewFinishBody')}
        </p>
      );
      primaryAction = (
        <button type="button" className={primaryButton} onClick={() => setSyncOpen(true)}>
          {t('reviewSync')}
        </button>
      );
      break;
    case 'view-session':
      eyebrow = t('eyebrow');
      cardTitle = day.complete === true ? t('fullDoneTitle') : t('partialDoneTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('savedToAccount')}</p>;
      primaryAction = (
        <Link href={`/history/${day.sessionId}`} className={primaryButton}>
          {t('viewSession')}
        </Link>
      );
      secondaryAction = day.canCreateDraft ? (
        <button
          type="button"
          className={secondaryButton}
          onClick={() => void onStart()}
          disabled={starting}
        >
          {t('startAnother')}
        </button>
      ) : null;
      if (day.complete === true) {
        rail = (
          <div className="flex gap-1" aria-hidden="true">
            {Array.from({ length: 16 }, (_, index) => (
              <span key={index} className="h-1.5 flex-1 rounded-sm bg-foreground" />
            ))}
          </div>
        );
      }
      break;
    case 'start-optional':
      eyebrow = t('eyebrow');
      cardTitle = t('offPlanTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('offPlanBody')}</p>;
      primaryAction = startButton;
      break;
    case 'start':
    default:
      cardTitle = t('planTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('planMeta')}</p>;
      primaryAction = startButton;
      break;
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="rn-label">{dateLabel}</p>
          <h1 className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.5rem]">
            {headerT('todayLabel')}
          </h1>
        </div>
        {(snapshot.gyms?.length ?? 0) > 0 ? (
          <label className="grid min-w-0 max-w-full gap-1 text-sm">
            <span className="rn-label">{t('gym')}</span>
            <select
              aria-label="Gym"
              className="h-12 min-h-12 min-w-[9.5rem] max-w-full rounded-xl border border-border bg-card px-3 text-[15px] font-semibold text-foreground"
              value={snapshot.gym?.id ?? ''}
              onChange={(e) => onGymSelected(e.target.value)}
              disabled={!mounted || !accountOk || storage !== 'ready' || gymBusy || starting}
            >
              {snapshot.gyms?.map((gym) => (
                <option key={gym.id} value={gym.id}>
                  {gym.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <div className="grid min-w-0 gap-4">
          <section
            aria-labelledby="today-primary-heading"
            className="overflow-hidden rounded-[20px] border border-border bg-card"
          >
            {firstVisit && (
              <EquipmentArt
                id="editorial-gym"
                className="h-[136px] w-full object-cover sm:h-[150px]"
              />
            )}
            <div className="grid gap-4 p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="grid min-w-0 gap-2">
                  <p className="rn-label flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-block size-2 rounded-full bg-[hsl(var(--signal))]"
                    />
                    {eyebrow}
                  </p>
                  <div className="grid gap-2">
                    <h2
                      id="today-primary-heading"
                      className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.375rem]"
                    >
                      {cardTitle}
                    </h2>
                    {cardBody}
                  </div>
                </div>
                {showCompactArt && (
                  <EquipmentArt
                    id="editorial-gym"
                    className="rn-art-tile size-20 shrink-0 object-cover"
                  />
                )}
              </div>
              {rail}
              <div className="grid gap-2.5">
                {primaryAction}
                {secondaryAction && <div className="grid gap-2">{secondaryAction}</div>}
              </div>
              {startError && (
                <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                  {startError}
                </p>
              )}
            </div>
          </section>

          <SyncStatusBar
            ops={rawOps}
            notice={notice}
            online={online}
            onOpenDetails={() => setSyncOpen(true)}
          />

          <section
            aria-labelledby="today-cardio-heading"
            className="rounded-[20px] border border-border bg-card p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="grid min-w-0 gap-1">
                <h2
                  id="today-cardio-heading"
                  className="font-display text-[1.375rem] font-bold tracking-tight"
                >
                  {t('optionalCardio')}
                </h2>
                <p className="text-sm text-muted-foreground">{t('optionalCardioBody')}</p>
              </div>
              <AddCardioDialog
                userId={userId}
                label={t('addCardio')}
                variant="secondary"
                ownerGeneration={snapshot.ownerGeneration ?? 1}
                gyms={snapshot.gyms}
                defaultDistanceUnit={snapshot.distanceUnit ?? 'km'}
                onQueued={() => {
                  setRetryKey((key) => key + 1);
                }}
              />
            </div>
            {localCardioPending > 0 && (
              <p role="status" className="mt-3 text-sm font-medium text-[hsl(var(--accent-text))]">
                {t('cardioPending', { count: localCardioPending })}
              </p>
            )}
            {cardioReviewCount > 0 && (
              <div role="alert" className="mt-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-semibold text-[hsl(var(--accent-text))]">
                  {t('cardioReview', { count: cardioReviewCount })}
                </span>
                <Link
                  href="/settings#health-reviews"
                  className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
                >
                  {t('reviewCardio')}
                </Link>
              </div>
            )}
            <div className="mt-4 border-t border-border pt-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold">{t('recentActivity')}</h3>
                <Link
                  href="/history"
                  className="inline-flex min-h-11 items-center text-sm font-semibold underline decoration-border decoration-2 underline-offset-4"
                >
                  {t('historyLink')}
                </Link>
              </div>
              {recentCardio.length === 0 ? (
                <div className="flex items-center gap-3 rounded-xl bg-background p-2.5">
                  <EquipmentArt
                    id="cardio-walk"
                    className="rn-art-tile size-14 shrink-0 object-contain"
                  />
                  <p className="text-sm text-muted-foreground">{t('noCardioYet')}</p>
                </div>
              ) : (
                <ul className="grid gap-2">
                  {recentCardio.slice(0, 3).map((entry) => {
                    const knownActivity =
                      entry.activity &&
                      ['walk', 'treadmill', 'bike', 'elliptical'].includes(entry.activity);
                    const label = knownActivity ? cardioT(entry.activity!) : entry.exerciseName;
                    const dateLabel = entry.localDate
                      ? new Intl.DateTimeFormat(locale, {
                          month: 'short',
                          day: 'numeric',
                          timeZone: 'UTC',
                        }).format(new Date(`${entry.localDate}T12:00:00.000Z`))
                      : new Intl.DateTimeFormat(locale, {
                          month: 'short',
                          day: 'numeric',
                          timeZone: viewerZone,
                        }).format(new Date(entry.at));
                    const distanceLabel =
                      entry.enteredDistance && entry.enteredDistanceUnit
                        ? `${entry.enteredDistance} ${entry.enteredDistanceUnit}`
                        : entry.distanceM != null
                          ? formatDistance(entry.distanceM, snapshot.distanceUnit ?? 'km')
                          : null;
                    return (
                      <li
                        key={`${entry.sessionId}:${entry.setId}`}
                        className="flex min-w-0 items-center gap-3"
                      >
                        {knownActivity ? (
                          <EquipmentArt
                            id={`cardio-${entry.activity}`}
                            className="rn-art-tile size-14 shrink-0 object-contain"
                          />
                        ) : (
                          <span
                            aria-hidden="true"
                            className="rn-art-tile flex size-14 shrink-0 items-center justify-center"
                          >
                            <HeartPulse className="size-6 text-muted-foreground" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold">{label}</span>
                          <span className="block text-sm text-muted-foreground">
                            {formatDuration(entry.durationSec)} ·{' '}
                            {distanceLabel ?? detailT('noDistanceRecorded')}
                          </span>
                        </span>
                        <time
                          dateTime={entry.localDate ?? new Date(entry.at).toISOString()}
                          className="shrink-0 text-xs text-muted-foreground"
                        >
                          {dateLabel}
                        </time>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </section>
        </div>

        <aside className="grid gap-5">
          <section
            aria-labelledby="today-week-heading"
            className="rounded-[20px] border border-border bg-card p-4 sm:p-5"
          >
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 id="today-week-heading" className="font-display text-lg font-bold tracking-tight">
                {t('weekTitle')}
              </h2>
              <span className="text-xs font-medium text-muted-foreground">
                {dayLabel(todayWeekday)}
              </span>
            </div>
            {mounted ? (
              <TodayWeek
                summary={summary}
                now={now}
                trainingDays={trainingDays}
                timeZone={viewerZone}
              />
            ) : null}
          </section>
        </aside>
      </div>

      <AlertDialog
        open={pendingGymId != null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setPendingGymId(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Use this gym for your next workout?</AlertDialogTitle>
            <AlertDialogDescription>
              Your current unfinished workout stays at the gym where it started. The newly selected
              gym will be used when you start another session.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setPendingGymId(null)}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                if (pendingGymId) void activateGym(pendingGymId);
              }}
            >
              Use for next workout
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <SyncSheet
        open={syncOpen}
        onOpenChange={setSyncOpen}
        ops={rawOps}
        receipts={receipts}
        online={online}
        disabled={!accountOk}
        onRetry={(op) => void retryOperation(op)}
        onCheckReceipt={(op) => void checkReceipt(op)}
        onConfirmed={(op, sessionId) => void confirmFromReceipt(op, sessionId)}
        onDiscard={(op) => void discardOperation(op)}
      />
    </div>
  );
}
