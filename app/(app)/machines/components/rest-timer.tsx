'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatRest, restRemainingMs } from '@/lib/machines-state';
import styles from '../tracker.module.css';

interface Props {
  endsAt: number;
  nextName: string;
  nextSetNumber: number;
  nextSetupText: string;
  onExtend: () => void;
  onSkip: () => void;
  onReturn: () => void;
  disabled?: boolean;
}

// Rest timer isolated in its own component: only this small panel re-renders
// once a second, never the charts or photos. Remaining time is derived from
// the absolute deadline and resynchronized when the tab returns to foreground.
// Reaching zero announces readiness once and leaves every option accessible;
// it never logs a set or forces the user back.
export function RestTimer({
  endsAt,
  nextName,
  nextSetNumber,
  nextSetupText,
  onExtend,
  onSkip,
  onReturn,
  disabled = false,
}: Props) {
  const t = useTranslations('machines.rest');
  const [now, setNow] = useState<number>(() => Date.now());
  const wasRunning = useRef(false);

  useEffect(() => {
    const sync = () => setNow(Date.now());
    sync();
    const timer = window.setInterval(sync, 500);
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
  if (remaining > 0) wasRunning.current = true;

  return (
    <section className={styles.restCard} aria-labelledby="rest-heading">
      <h2 id="rest-heading" className={styles.restTitle}>
        {t('label')}
      </h2>
      {remaining > 0 ? (
        <div className={styles.clock} role="timer" aria-label={t('timerAria')}>
          <p className={styles.metaLabelLight}>{t('timeRemaining')}</p>
          <strong className={styles.clockTime}>{formatRest(remaining)}</strong>
          <div className={styles.clockActions}>
            <button
              type="button"
              className={styles.clockButton}
              onClick={onExtend}
              disabled={disabled}
              aria-label={t('add30Aria')}
            >
              {t('add30')}
            </button>
            <button
              type="button"
              className={styles.clockButton}
              onClick={onSkip}
              disabled={disabled}
            >
              {t('skip')}
            </button>
          </div>
        </div>
      ) : (
        <div role="status" aria-live="polite" className={styles.restReady}>
          <p className={styles.restReadyText}>{t('ready', { number: nextSetNumber })}</p>
        </div>
      )}

      <div className={styles.upNext}>
        <p className={styles.metaLabel}>{t('upNext')}</p>
        <p className={styles.upNextName}>
          {t('nextSetLine', { name: nextName, number: nextSetNumber })}
        </p>
        {nextSetupText && <p className={styles.hint}>{nextSetupText}</p>}
      </div>

      <button type="button" className={styles.primaryButton} onClick={onReturn} disabled={disabled}>
        {t('returnToSet', { number: nextSetNumber })}
      </button>
    </section>
  );
}
