'use client';

import { useLocale, useTranslations } from 'next-intl';
import { localDay, metersToMiles, type WeekSummary } from '@/lib/machines';
import styles from '../tracker.module.css';

interface Props {
  summary: WeekSummary;
  now: Date;
}

export function WeekStrip({ summary, now }: Props) {
  const t = useTranslations('machines.header');
  const locale = useLocale();
  const today = localDay(now);
  const weekdayFormat = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  const dateFormat = new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className={styles.weekBlock}>
      <p className={styles.weekSummary}>
        {t('summary', { full: summary.fullDays, miles: summary.mileDays })}
      </p>
      <ol className={styles.week}>
        {summary.days.map((d) => {
          const [y, m, day] = d.day.split('-').map(Number);
          const date = new Date(y ?? 1970, (m ?? 1) - 1, day ?? 1);
          const isToday = d.day === today;
          const liftLabel = d.full
            ? t('fullWorkout')
            : d.partial
              ? t('partialWorkout')
              : t('noFullWorkout');
          const miles = metersToMiles(d.walkMeters).toFixed(2);
          const walkLabel = `${t('walkAria', { miles })}${d.walkGoal ? `, ${t('walkGoalReached')}` : `, ${t('walkGoalNotReached')}`}`;
          return (
            <li
              key={d.day}
              className={styles.weekDay}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${isToday ? `${t('todayLabel')}, ` : ''}${dateFormat.format(date)}, ${liftLabel}, ${walkLabel}`}
            >
              <span className={styles.weekDayName} aria-hidden="true">
                {weekdayFormat.format(date)}
              </span>
              <span
                className={
                  d.full ? styles.markDone : d.partial ? styles.markPartial : styles.markNone
                }
                aria-hidden="true"
              >
                {d.full ? '✓' : d.partial ? '◐' : '·'}
              </span>
              <span className={d.walkGoal ? styles.markDone : styles.markWalk} aria-hidden="true">
                {d.walkGoal ? '✓' : '○'}
              </span>
            </li>
          );
        })}
      </ol>
      <p className={styles.legend}>
        {t('legendLift')} · {t('legendWalk')}
      </p>
      {summary.partialDays > 0 && (
        <p className={styles.partialNote}>{t('partialNote', { count: summary.partialSessions })}</p>
      )}
    </div>
  );
}
