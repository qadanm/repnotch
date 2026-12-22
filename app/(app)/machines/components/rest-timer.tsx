'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatRest, restRemainingMs } from '@/lib/machines-state';

interface Props {
  endsAt: number;
  nextName: string;
  nextSetNumber: number;
  nextSetupText: string;
  onExtend: () => void;
  onReturn: () => void;
  disabled?: boolean;
}

// Focused rest mode. It replaces the station form while rest is pending (one
// timer, no duplicate logging surface underneath), derives the remaining time
// from the absolute deadline and resynchronizes on foreground resume. At zero
// it announces readiness once, moves focus to the ready heading (not a numeric
// input and never the on-screen keyboard) and waits for an explicit Return.
export function RestTimer({
  endsAt,
  nextName,
  nextSetNumber,
  nextSetupText,
  onExtend,
  onReturn,
  disabled = false,
}: Props) {
  const t = useTranslations('machines.session');
  const [now, setNow] = useState<number>(() => Date.now());
  const wasRunning = useRef(false);
  const announced = useRef(false);
  const readyHeadingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const timer = window.setInterval(sync, 250);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') sync();
    };
    window.addEventListener('focus', sync);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', sync);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [endsAt]);

  const remaining = restRemainingMs({ restEndsAt: endsAt }, now);
  if (remaining > 0) {
    wasRunning.current = true;
    announced.current = false;
  }

  useEffect(() => {
    if (remaining === 0 && wasRunning.current && !announced.current) {
      announced.current = true;
      wasRunning.current = false;
      const element = readyHeadingRef.current;
      if (element) {
        element.focus({ preventScroll: true });
        element.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [remaining]);

  return (
    <section
      className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
      aria-labelledby="rest-heading"
      data-testid="rest-panel"
    >
      <h2 id="rest-heading" className="font-display text-[2rem] leading-none tracking-tight">
        {t('restTitle')}
      </h2>

      {remaining > 0 ? (
        <div className="grid gap-4 rounded-xl bg-[#141716] p-4 text-[#f6f5ef] sm:p-5">
          <div className="grid gap-1">
            <p className="font-mono text-xs font-bold uppercase tracking-wider text-[#b1bbb5]">
              {t('restTimeRemaining')}
            </p>
            <strong
              role="timer"
              aria-label={t('restTimeRemaining')}
              className="font-display text-[3.5rem] tabular-nums leading-none tracking-tight sm:text-[4rem]"
            >
              {formatRest(remaining)}
            </strong>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex min-h-12 min-w-24 items-center justify-center rounded-lg border border-[#8a938d] px-4 text-sm font-semibold text-[#f6f5ef] hover:bg-white/10 disabled:opacity-50"
              onClick={onExtend}
              disabled={disabled}
              aria-label={t('add30Aria')}
            >
              {t('add30')}
            </button>
            <button
              type="button"
              className="inline-flex min-h-12 min-w-28 items-center justify-center rounded-lg border border-[#8a938d] px-4 text-sm font-semibold text-[#f6f5ef] hover:bg-white/10 disabled:opacity-50"
              onClick={onReturn}
              disabled={disabled}
              aria-label={t('readyEarlyAria')}
            >
              {t('readyEarly')}
            </button>
          </div>
        </div>
      ) : (
        <div
          role="status"
          aria-live="polite"
          className="grid gap-1 rounded-xl border border-border bg-secondary/60 p-4"
        >
          <h3
            ref={readyHeadingRef}
            tabIndex={-1}
            className="font-display text-xl font-bold leading-tight tracking-tight focus-visible:outline-none"
          >
            {t('restDone', { number: nextSetNumber })}
          </h3>
          <p className="text-sm text-muted-foreground">{t('restNote')}</p>
        </div>
      )}

      <div className="grid gap-1.5 rounded-xl border border-border bg-background p-4">
        <p className="font-mono text-xs font-bold uppercase tracking-wider text-muted-foreground">
          {t('restUpNext')}
        </p>
        <p className="font-display text-xl font-bold leading-tight tracking-tight">
          {t('restNextLine', { name: nextName, number: nextSetNumber })}
        </p>
        {nextSetupText && <p className="text-sm text-muted-foreground">{nextSetupText}</p>}
      </div>

      {remaining === 0 && (
        <button
          type="button"
          className="inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-primary px-5 font-display text-lg font-bold tracking-tight text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
          onClick={onReturn}
          disabled={disabled}
        >
          {t('returnToSet', { number: nextSetNumber })}
        </button>
      )}
      <p className="text-sm text-muted-foreground">{t('restNote')}</p>
    </section>
  );
}
