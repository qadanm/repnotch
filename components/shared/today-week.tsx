'use client';

import { useLocale, useTranslations } from 'next-intl';
import { localDay, type WeekSummary } from '@/lib/machines';

interface Props {
  summary: WeekSummary;
  now: Date;
  trainingDays: readonly number[];
  timeZone?: string;
}

// Compact seven-day strip for Today. The recorded state (✓), partial state
// (!), planned lifting dot (•) and today ring are text/character marks with a
// full accessible label, never colour alone.
export function TodayWeek({ summary, now, trainingDays, timeZone }: Props) {
  const t = useTranslations('machines.today');
  const headerT = useTranslations('machines.header');
  const locale = useLocale();
  const today = localDay(now, timeZone);
  const planned = new Set(trainingDays);
  const weekdayNarrow = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' });
  const dateFormat = new Intl.DateTimeFormat(locale, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

  return (
    <div className="grid gap-3">
      <ol className="grid grid-cols-7 gap-1">
        {summary.days.map((d) => {
          const [y, m, day] = d.day.split('-').map(Number);
          const date = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, day ?? 1, 12));
          const isToday = d.day === today;
          const isPlanned = planned.has(date.getUTCDay());
          const parts: string[] = [];
          if (d.full) parts.push(t('dayFull'));
          else if (d.partial) parts.push(t('dayPartial'));
          else if (isPlanned) parts.push(t('dayPlanned'));
          return (
            <li
              key={d.day}
              aria-current={isToday ? 'date' : undefined}
              aria-label={`${isToday ? `${t('legendToday')}, ` : ''}${dateFormat.format(date)}: ${parts.join(', ')}`}
              className="flex min-w-0 flex-col items-center gap-1.5"
            >
              <span className="text-[11px] font-medium text-muted-foreground" aria-hidden="true">
                {weekdayNarrow.format(date)}
              </span>
              <span
                aria-hidden="true"
                className={[
                  'relative flex size-9 items-center justify-center rounded-full border text-sm font-bold leading-none',
                  d.full
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground',
                  isToday ? 'ring-2 ring-[hsl(var(--signal))] ring-offset-2 ring-offset-card' : '',
                  d.partial && !d.full ? 'text-[hsl(var(--accent-text))]' : '',
                ].join(' ')}
              >
                {d.full ? '✓' : d.partial ? '!' : isPlanned ? '•' : ''}
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <p className="text-sm font-semibold" data-testid="today-week-summary">
          {planned.size > 0
            ? t('weekMachineSummary', {
                full: summary.fullDays,
                target: planned.size,
              })
            : t('weekMachineNoTarget', { full: summary.fullDays })}
        </p>
        <p className="flex flex-wrap gap-x-3 text-[11px] text-muted-foreground">
          <span>
            <span aria-hidden="true">✓</span> {t('legendDone')}
          </span>
          <span>
            <span aria-hidden="true">•</span> {t('legendPlanned')}
          </span>
        </p>
      </div>
      {summary.partialSessions > 0 ? (
        <p className="text-xs leading-relaxed text-[hsl(var(--accent-text))]">
          {headerT('partialNote', { count: summary.partialSessions })}
        </p>
      ) : null}
    </div>
  );
}
