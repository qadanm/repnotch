'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CloudOff, RefreshCw } from 'lucide-react';
import { listOutbox, loadDraftRecord } from '@/lib/machines-store';
import { startOrResumeMachineWorkout } from '@/lib/machines-start';
import {
  complete,
  localDay,
  metersToMiles,
  week,
  weeklySummary,
  type MachineSnapshot,
} from '@/lib/machines';
import {
  isTrainingDay,
  nextPlannedDay,
  syncStatus,
  todayAction,
} from '@/lib/machines-read-model.mjs';
import { TodayWeek } from '@/components/shared/today-week';
import { defaultMachinePreferences, type MachinePlanPreferences } from '@/lib/machines-preferences';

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
}

type LocalQuery =
  | {
      state: 'ready';
      draft: { id: string; sets: number } | null;
      ops: Awaited<ReturnType<typeof listOutbox>>;
    }
  | { state: 'error' };

// Today is a state selector, not a dashboard of equal cards. Its primary action
// follows the exact priority: loading/recover → resume draft → completed today
// → planned lift → walk-first → overview. Starting is the only path that creates
// a draft, and it creates it explicitly through the same guarded store call as
// the tracker.
export function TodayDashboard({ userId, snapshot, preferences }: Props) {
  const prefs = preferences ?? defaultMachinePreferences();
  const trainingDays = prefs.trainingDays;
  const walkEnabled = prefs.walkGoalEnabled;
  const walkGoalMeters = prefs.walkGoalMeters;
  const t = useTranslations('machines.today');
  const headerT = useTranslations('machines.header');
  const draftT = useTranslations('machines.draft');
  const navT = useTranslations('navigation');
  const common = useTranslations('common');
  const locale = useLocale();
  const router = useRouter();
  const [nowMs, setNowMs] = useState(snapshot.now);
  const [retryKey, setRetryKey] = useState(0);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  useEffect(() => {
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

  const local = useLiveQuery<LocalQuery>(async () => {
    try {
      const [record, ops] = await Promise.all([loadDraftRecord(userId), listOutbox(userId)]);
      return {
        state: 'ready',
        draft: record ? { id: record.draft.id, sets: record.draft.sets.length } : null,
        ops,
      };
    } catch {
      return { state: 'error' };
    }
  }, [userId, retryKey]);

  const now = useMemo(() => new Date(nowMs), [nowMs]);
  const todayKey = localDay(now);
  const todaySessions = snapshot.weekSessions.filter((s) => localDay(new Date(s.at)) === todayKey);
  const todayLifts = todaySessions.flatMap((s) => s.sets);
  const liftedToday = todayLifts.length > 0 && complete(todayLifts);
  const latestFullSession = todaySessions
    .filter((s) => s.sets.length > 0 && complete(s.sets))
    .sort((a, b) => b.at - a.at)[0];
  const todayWalkMeters = todaySessions.reduce((total, s) => total + s.walkMeters, 0);
  const walkRemainingM = walkEnabled ? Math.max(0, walkGoalMeters - todayWalkMeters) : 0;
  const plannedLift = isTrainingDay(now, trainingDays);
  const storage: 'loading' | 'ready' | 'failed' = !local
    ? 'loading'
    : local.state === 'error'
      ? 'failed'
      : 'ready';
  const action = todayAction({
    storage,
    draft: local?.state === 'ready' ? local.draft : null,
    liftedToday,
    plannedLift,
    walkEnabled,
    walkRemainingM,
  });
  const summary = useMemo(
    () => weeklySummary(snapshot.weekSessions, now),
    [snapshot.weekSessions, now],
  );
  const weekKeys = useMemo(() => new Set(week(now)), [now]);
  const weekWalkMeters = snapshot.weekSessions
    .filter((s) => weekKeys.has(localDay(new Date(s.at))))
    .reduce((total, s) => total + s.walkMeters, 0);
  const ops = local?.state === 'ready' ? local.ops : [];
  const sync = syncStatus(ops);
  const goalMiles = metersToMiles(walkGoalMeters);
  const dateLabel = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(now);
  const nextDay = nextPlannedDay(now, trainingDays);
  const dayLabel = (weekday: number) => {
    const key = DAY_KEYS[weekday] ?? 'monday';
    return common(`days.${key}`);
  };

  const onStart = useCallback(async () => {
    if (starting) return;
    setStarting(true);
    setStartError(null);
    const result = await startOrResumeMachineWorkout(userId, snapshot, prefs);
    if (!result.ok) {
      setStarting(false);
      setStartError(
        result.reason === 'insecure'
          ? draftT('insecureContext')
          : result.reason === 'account'
            ? draftT('accountChanged')
            : t('storageTitle'),
      );
      return;
    }
    router.push('/machines');
  }, [starting, userId, snapshot, prefs, draftT, t, router]);

  const primaryButton =
    'inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-primary px-5 text-center font-display text-lg font-bold tracking-tight text-primary-foreground hover:bg-primary/90 disabled:opacity-60';
  const secondaryButton =
    'inline-flex min-h-11 items-center justify-center rounded-lg border border-border px-4 text-sm font-semibold text-foreground hover:bg-secondary';

  const startButton = (
    <button
      type="button"
      className={primaryButton}
      onClick={() => void onStart()}
      disabled={starting}
    >
      <span>{starting ? t('starting') : t('start')}</span>
      {!starting && <ArrowRight className="size-5" aria-hidden="true" />}
    </button>
  );

  let eyebrow = t('eyebrow');
  let cardTitle = t('planTitle');
  let cardBody: React.ReactNode = (
    <p className="text-[15px] text-muted-foreground">{t('planMeta')}</p>
  );
  let primary: React.ReactNode = null;
  let secondary: React.ReactNode = null;

  switch (action.kind) {
    case 'loading':
      eyebrow = t('eyebrow');
      cardTitle = t('planTitle');
      cardBody = (
        <p role="status" aria-live="polite" className="text-[15px] text-muted-foreground">
          {t('loading')}
        </p>
      );
      primary = (
        <button type="button" className={primaryButton} disabled aria-busy="true">
          {t('loading')}
        </button>
      );
      break;
    case 'recover':
      cardTitle = t('storageTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('storageBody')}</p>;
      primary = (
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
        <p className="text-[15px] text-muted-foreground">
          {t('resumeMeta', { count: local?.state === 'ready' ? (local.draft?.sets ?? 0) : 0 })}
        </p>
      );
      primary = (
        <Link href="/machines" className={primaryButton}>
          <span>{t('resume')}</span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
      );
      secondary = (
        <Link href="/history" className={secondaryButton}>
          {navT('history')}
        </Link>
      );
      break;
    case 'view-session':
      eyebrow = t('eyebrow');
      cardTitle = t('doneTitle');
      cardBody = <p className="text-[15px] text-muted-foreground">{t('doneBody')}</p>;
      primary = latestFullSession ? (
        <Link href={`/history/${latestFullSession.sessionId}`} className={primaryButton}>
          {t('viewSession')}
        </Link>
      ) : (
        <Link href="/history" className={primaryButton}>
          {t('viewSession')}
        </Link>
      );
      secondary = (
        <div className="flex flex-wrap gap-2">
          {walkEnabled && walkRemainingM > 0 && (
            <Link href="/machines#walk-heading" className={secondaryButton}>
              {t('logWalkOptional')}
            </Link>
          )}
          <Link href="/machines" className={secondaryButton}>
            {t('startAnother')}
          </Link>
        </div>
      );
      break;
    case 'start':
      primary = startButton;
      secondary = (
        <Link href="/history" className={secondaryButton}>
          {navT('history')}
        </Link>
      );
      break;
    case 'walk':
      eyebrow = t('walkTitle');
      cardTitle =
        metersToMiles(walkGoalMeters) >= 0.999 && metersToMiles(walkGoalMeters) <= 1.001
          ? t('walkTitle')
          : t('walkTitle');
      cardBody = (
        <p className="text-[15px] text-muted-foreground">
          {t('walkProgress', {
            miles: metersToMiles(todayWalkMeters).toFixed(2),
            goal: goalMiles.toFixed(goalMiles % 1 === 0 ? 0 : 2),
          })}
        </p>
      );
      primary = (
        <Link href="/machines#walk-heading" className={primaryButton}>
          <span>{t('logWalk')}</span>
          <ArrowRight className="size-5" aria-hidden="true" />
        </Link>
      );
      secondary = <div className="flex flex-wrap items-center gap-2">{startButton}</div>;
      break;
    default:
      cardTitle = t('restTitle');
      cardBody = (
        <div className="grid gap-1 text-[15px] text-muted-foreground">
          <p>{t('restBody')}</p>
          {nextDay && (
            <p className="font-medium text-foreground">
              {t('nextPlanned', { day: dayLabel(nextDay.weekday) })}
            </p>
          )}
        </div>
      );
      primary = (
        <Link href="/machines" className={primaryButton}>
          {t('openTrain')}
        </Link>
      );
      break;
  }

  const progressRail =
    action.kind === 'resume' || action.kind === 'start' || action.kind === 'view-session' ? (
      <div className="flex gap-1" aria-hidden="true">
        {Array.from({ length: 16 }, (_, index) => (
          <span
            key={index}
            className={[
              'h-1.5 flex-1 rounded-sm',
              index < (local?.state === 'ready' ? (local.draft?.sets ?? 0) : 0) ||
              (liftedToday && index < 16)
                ? 'bg-foreground'
                : 'bg-border',
            ].join(' ')}
          />
        ))}
      </div>
    ) : null;

  const cardTone = action.kind === 'walk' ? 'bg-card' : 'bg-card';

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="rn-label">{dateLabel}</p>
        <h1 className="font-display text-[2.125rem] leading-[1.09] tracking-tight sm:text-[2.5rem]">
          {headerT('todayLabel')}
        </h1>
      </header>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_21rem] lg:items-start">
        <section
          aria-labelledby="today-primary-heading"
          className={`overflow-hidden rounded-2xl border border-border ${cardTone}`}
        >
          <div className="grid gap-3 p-5 sm:p-6">
            <p className="rn-label flex items-center gap-2">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-full bg-[hsl(var(--signal))]"
              />
              {action.kind === 'resume' || action.kind === 'view-session'
                ? eyebrow
                : action.kind === 'walk'
                  ? eyebrow
                  : eyebrow}
            </p>
            <div className="grid gap-1">
              <h2
                id="today-primary-heading"
                className="font-display text-[2rem] leading-[1.06] tracking-tight sm:text-[2.5rem]"
              >
                {cardTitle}
              </h2>
              {cardBody}
            </div>
            {progressRail}
            <div className="mt-1 grid gap-2">
              {primary}
              {secondary && <div className="grid gap-2">{secondary}</div>}
            </div>
            {startError && (
              <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                {startError}
              </p>
            )}
            {sync.kind !== 'idle' && (
              <p
                role="status"
                className="flex items-center gap-2 text-sm font-medium text-[hsl(var(--accent-text))]"
              >
                <CloudOff className="size-4 shrink-0" aria-hidden="true" />
                {sync.kind === 'action-required'
                  ? t('needsAttention', { count: sync.actionRequired })
                  : sync.kind === 'syncing'
                    ? t('loading')
                    : t('pendingSync', { count: sync.count })}
              </p>
            )}
            <p className="text-xs text-muted-foreground">{t('noRequirements')}</p>
          </div>
        </section>

        <aside className="grid gap-5">
          <section
            aria-labelledby="today-week-heading"
            className="rounded-2xl border border-border bg-card p-4 sm:p-5"
          >
            <div className="mb-3 flex items-baseline justify-between gap-2">
              <h2 id="today-week-heading" className="font-display text-lg font-bold tracking-tight">
                {t('weekTitle')}
              </h2>
              <span className="text-xs font-medium text-muted-foreground">
                {dayLabel(now.getDay())}
              </span>
            </div>
            <TodayWeek
              summary={summary}
              now={now}
              trainingDays={trainingDays}
              walkEnabled={walkEnabled}
              walkGoalMeters={walkGoalMeters}
            />
            <p className="mt-2 text-xs text-muted-foreground">
              {t('walkTitle')}:{' '}
              {t('walkProgress', {
                miles: metersToMiles(weekWalkMeters).toFixed(2),
                goal: goalMiles.toFixed(goalMiles % 1 === 0 ? 0 : 2),
              })}
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
