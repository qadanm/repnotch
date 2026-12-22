'use client';

import { useLocale, useTranslations } from 'next-intl';
import { localDay, metersToMiles, type WeekSummary } from '@/lib/machines';

interface Props {
  summary: WeekSummary;
  now: Date;
  trainingDays: readonly number[];
  walkEnabled: boolean;
}

// Compact seven-day strip for Today. The recorded state (✓), partial state
// (!), planned lifting dot (•) and today ring are text/character marks with a
// full accessible label, never colour alone.
export function TodayWeek({ summary, now, trainingDays, walkEnabled }: Props) {
  const t = useTranslations('machines.today');
  const headerT = useTranslations('machines.header');
  const locale = useLocale();
  const today = localDay(now);
  const planned = new Set(trainingDays);
  const weekdayNarrow = new Intl.DateTimeFormat(locale, { weekday: 'narrow' });
  const dateFormat = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="grid gap-3">
      <ol className="grid grid-cols-7 gap-1.5">
        {summary.days.map((d) => {
          const [y, m, day] = d.day.split('-').map(Number);
          const date = new Date(y ?? 1970, (m ?? 1) - 1, day ?? 1);
          const isToday = d.day === today;
          const isPlanned = planned.has(date.getDay());
          const parts: string[] = [];
          if (d.full) parts.push(t('dayFull'));
          else if (d.partial) parts.push(t('dayPartial'));
          else if (isPlanned) parts.push(t('dayPlanned'));
          if (walkEnabled) {
            parts.push(
              `${t('walkProgress', { miles: metersToMiles(d.walkMeters).toFixed(2), goal: '1' })}`,
            );
          }
          return (
            <li
              key={d.day}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${isToday ? `${t('legendToday')}, ` : ''}${dateFormat.format(date)}: ${parts.join(', ')}`}
              className="flex min-w-0 flex-col items-center gap-1.5"
            >
              <span className="text-xs font-medium text-muted-foreground" aria-hidden="true">
                {weekdayNarrow.format(date)}
              </span>
              <span
                aria-hidden="true"
                className={[
                  'relative flex size-8 items-center justify-center rounded-full border text-sm font-bold leading-none',
                  d.full
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-card text-foreground',
                  isToday && !d.full ? 'border-2 border-[hsl(var(--signal))]' : '',
                  d.partial && !d.full ? 'text-[hsl(var(--accent-text))]' : '',
                ].join(' ')}
              >
                {d.full ? '✓' : d.partial ? '!' : isPlanned ? '•' : ''}
                {walkEnabled && d.walkGoal ? (
                  <span className="absolute -bottom-1 size-1.5 rounded-full bg-[hsl(var(--signal))]" />
                ) : null}
              </span>
            </li>
          );
        })}
      </ol>
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          <span aria-hidden="true">✓</span> {t('legendDone')}
        </span>
        <span>
          <span aria-hidden="true">•</span> {t('legendPlanned')}
        </span>
        <span>
          <span aria-hidden="true">○</span> {t('legendToday')}
        </span>
      </p>
      <p
        className="border-t border-border pt-3 text-sm font-semibold"
        data-testid="today-week-summary"
      >
        {planned.size > 0
          ? t('weekSummary', {
              full: summary.fullDays,
              target: planned.size,
              miles: metersToMiles(summary.walkMeters).toFixed(2),
            })
          : t('weekSummaryNoTarget', {
              full: summary.fullDays,
              miles: metersToMiles(summary.walkMeters).toFixed(2),
            })}
      </p>
      {summary.partialSessions > 0 ? (
        <p className="text-xs leading-relaxed text-[hsl(var(--accent-text))]">
          {headerT('partialNote', { count: summary.partialSessions })}
        </p>
      ) : null}
    </div>
  );
}
