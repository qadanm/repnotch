'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatRest, restRemainingMs } from '@/lib/machines-state';
import type { StationId, Variant } from '@/lib/machines';
import { EquipmentArt } from '@/components/machines/equipment-art';

interface Props {
  endsAt: number;
  nextName: string;
  nextSetNumber: number;
  nextSetupText: string;
  nextStation?: StationId;
  nextVariant?: Variant;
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
  nextStation,
  nextVariant,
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
      className="grid gap-4 rounded-[20px] border border-border bg-card p-4 sm:p-5"
      aria-labelledby="rest-heading"
      data-testid="rest-panel"
    >
      <h2 id="rest-heading" className="font-display text-[2rem] leading-none tracking-tight">
        {t('restTitle')}
      </h2>

      {remaining > 0 ? (
        <div className="grid gap-5 rounded-[20px] bg-primary p-5 text-primary-foreground sm:p-6">
          <div className="grid gap-1">
            <p className="text-sm font-semibold opacity-80">{t('restTimeRemaining')}</p>
            <strong
              role="timer"
              aria-label={t('restTimeRemaining')}
              className="font-display text-[4rem] tabular-nums leading-none tracking-tight sm:text-[4.5rem]"
            >
              {formatRest(remaining)}
            </strong>
            <p className="text-sm opacity-80">{t('restNote')}</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#fffefa] px-4 text-sm font-bold text-[#171e1a] hover:bg-[#f4f3ed] disabled:opacity-50"
              onClick={onExtend}
              disabled={disabled}
              aria-label={t('add30Aria')}
            >
              {t('add30')}
            </button>
            <button
              type="button"
              className="inline-flex min-h-12 items-center justify-center rounded-xl bg-[#fffefa] px-4 text-sm font-bold text-[#171e1a] hover:bg-[#f4f3ed] disabled:opacity-50"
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
          className="grid gap-1 rounded-[20px] border border-primary bg-secondary p-4 sm:p-5"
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

      <div className="flex items-center gap-3 rounded-[20px] border border-border bg-background p-4">
        <div className="grid min-w-0 flex-1 gap-1.5">
          <p className="rn-label">{t('restUpNext')}</p>
          <p className="font-display text-xl font-bold leading-tight tracking-tight">
            {t('restNextLine', { name: nextName, number: nextSetNumber })}
          </p>
          {nextSetupText && <p className="text-sm text-muted-foreground">{nextSetupText}</p>}
        </div>
        {nextStation && nextVariant && (
          <EquipmentArt
            id={`${nextStation}-${nextVariant}`}
            fallback={`/repnotch/machines/${nextStation}-${nextVariant}.svg`}
            className="rn-art-tile size-16 shrink-0 object-contain"
          />
        )}
      </div>

      {remaining === 0 && (
        <button type="button" className="rn-primary w-full" onClick={onReturn} disabled={disabled}>
          {t('returnToSet', { number: nextSetNumber })}
        </button>
      )}
      {remaining > 0 && <p className="text-sm text-muted-foreground">{t('restNote')}</p>}
    </section>
  );
}
