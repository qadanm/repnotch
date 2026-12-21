'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { isSuggestedLiftDay } from '@/lib/machines';
import { listOutbox, loadDraftRecord } from '@/lib/machines-store';

interface Props {
  userId: string;
  walkingDay: boolean;
}

type DraftState = { kind: 'checking' } | { kind: 'none' } | { kind: 'draft'; sets: number };

// Today's one primary machine action. An unfinished circuit on this device is
// always offered first (resume) so Today never invites a duplicate start. On a
// suggested walking day with no unfinished circuit, the walk opens first.
export function TodayMachineActions({ userId, walkingDay }: Props) {
  const t = useTranslations('machines.today');
  const [draft, setDraft] = useState<DraftState>({ kind: 'checking' });
  const [pending, setPending] = useState(0);
  // Suggested lift days come from the browser's local calendar, which can
  // differ from the server's timezone around midnight.
  const [localWalkingDay, setLocalWalkingDay] = useState(walkingDay);

  useEffect(() => {
    setLocalWalkingDay(!isSuggestedLiftDay(new Date()));
  }, []);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [record, ops] = await Promise.all([loadDraftRecord(userId), listOutbox(userId)]);
        if (cancelled) return;
        setDraft(record ? { kind: 'draft', sets: record.draft.sets.length } : { kind: 'none' });
        setPending(ops.filter((op) => op.status === 'queued' || op.status === 'syncing').length);
      } catch {
        if (!cancelled) setDraft({ kind: 'none' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId]);

  const primaryClass =
    'inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-5 text-center font-display text-lg font-bold tracking-tight text-primary-foreground hover:bg-primary/90 sm:w-auto';
  const secondaryClass =
    'inline-flex min-h-11 items-center justify-center rounded-lg px-2 text-sm font-semibold text-foreground underline decoration-border decoration-2 underline-offset-4 hover:decoration-primary';

  return (
    <div className="mt-1 grid gap-2">
      {draft.kind === 'checking' ? (
        <button type="button" className={primaryClass} disabled aria-busy="true">
          {localWalkingDay ? t('openWalk') : t('start')}
        </button>
      ) : draft.kind === 'draft' ? (
        <>
          <Link href="/machines" className={primaryClass}>
            {t('resume')}
          </Link>
          <p className="text-sm text-muted-foreground">{t('resumeMeta', { count: draft.sets })}</p>
        </>
      ) : localWalkingDay ? (
        <>
          <Link href="/machines#walk-heading" className={primaryClass}>
            {t('openWalk')}
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <Link href="/machines" className={secondaryClass}>
              {t('start')}
            </Link>
            <a href="#other-training" className={secondaryClass}>
              {t('skipSetup')}
            </a>
          </div>
        </>
      ) : (
        <>
          <Link href="/machines" className={primaryClass}>
            {t('start')}
          </Link>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <a href="#other-training" className={secondaryClass}>
              {t('skipSetup')}
            </a>
          </div>
        </>
      )}
      {pending > 0 && (
        <p role="status" className="text-sm font-medium text-[#A8320B] dark:text-[#FF906D]">
          {t('pendingSync', { count: pending })}
        </p>
      )}
    </div>
  );
}
