'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import {
  CartesianGrid,
  Scatter,
  ScatterChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { metersToMiles, stationIndex, variantName } from '@/lib/machines';
import { formatDistance, formatDuration } from '@/lib/cardio';
import { dateKeyInTimeZone } from '@/lib/history-calendar';
import { useExerciseName } from '@/components/shared/use-exercise-name';
import { EquipmentArt } from '@/components/machines/equipment-art';
import { HeartPulse } from 'lucide-react';
import { displayWeightUnitLabel, formatDisplayWeight } from '@/lib/machines-units';
import type { MachinePlanPreferences, MachineWeightUnit } from '@/lib/machines-preferences';
import type {
  CardioProgressEntry,
  MachineProgressGroup,
  WalkProgressEntry,
} from '@/lib/machines-progress-server';

const RANGES = [
  { id: '4', weeks: 4 },
  { id: '12', weeks: 12 },
  { id: 'all', weeks: null },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

interface Props {
  machines: readonly MachineProgressGroup[];
  walks?: readonly WalkProgressEntry[];
  cardio?: readonly CardioProgressEntry[];
  preferences: MachinePlanPreferences;
  now: number;
  distanceUnit?: 'mi' | 'km';
  initialTimeZone?: string;
}

export function ProgressByMachine({
  machines,
  walks = [],
  cardio = [],
  preferences,
  now,
  distanceUnit = 'km',
  initialTimeZone = 'UTC',
}: Props) {
  const t = useTranslations('machines.machineProgress');
  const sessionT = useTranslations('machines.session');
  const cardioT = useTranslations('machines.cardio');
  const exerciseName = useExerciseName();
  const locale = useLocale();
  const [viewerZone, setViewerZone] = useState(initialTimeZone);
  useEffect(() => {
    try {
      const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (browserZone) setViewerZone(browserZone);
    } catch {
      // Keep the deterministic initial zone.
    }
  }, []);
  const weightUnit: MachineWeightUnit = preferences.weightUnit;
  const unitLabel = displayWeightUnitLabel(weightUnit);
  const [range, setRange] = useState<RangeId>('12');
  const [selectedKey, setSelectedKey] = useState<string>('');

  const displayName = (group: MachineProgressGroup) =>
    group.unknown || !group.station || !group.variant
      ? t('unknownName', { exercise: group.unknownLabel ?? '' })
      : group.label?.trim() ||
        `${variantName(group.station, group.variant)}${group.machineNumber ? ` #${group.machineNumber}` : ''}`;
  const optionName = (group: MachineProgressGroup) =>
    group.unknown || !group.gymName
      ? displayName(group)
      : `${displayName(group)} · ${group.gymName}`;
  const sortedGroups = useMemo(
    () =>
      [...machines].sort((a, b) => {
        if (a.unknown !== b.unknown) return a.unknown ? 1 : -1;
        if (!a.station || !b.station || !a.variant || !b.variant) {
          return (a.unknownLabel ?? '').localeCompare(b.unknownLabel ?? '');
        }
        return (
          stationIndex(a.station) - stationIndex(b.station) ||
          variantName(a.station, a.variant).localeCompare(variantName(b.station, b.variant)) ||
          (a.label ?? '').localeCompare(b.label ?? '') ||
          a.machineNumber.localeCompare(b.machineNumber)
        );
      }),
    [machines],
  );
  const weeks = RANGES.find((r) => r.id === range)?.weeks ?? null;
  const cutoff = weeks == null ? null : now - weeks * 7 * 24 * 60 * 60 * 1000;
  const inRange = (at: number) => cutoff == null || at >= cutoff;

  const groups = useMemo(
    () =>
      sortedGroups
        .map((group) => ({
          ...group,
          points: group.points.filter((point) => inRange(point.at)),
        }))
        .filter((group) => group.points.length > 0 || sortedGroups.length === 1),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sortedGroups, cutoff],
  );
  const chosenKey = groups.some((group) => group.key === selectedKey)
    ? selectedKey
    : (groups[0]?.key ?? '');
  const chosen = groups.find((group) => group.key === chosenKey) ?? null;
  const points = useMemo(() => chosen?.points ?? [], [chosen]);
  const pointsNewest = useMemo(() => [...points].sort((a, b) => b.at - a.at), [points]);

  const dateShort = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        month: 'short',
        day: 'numeric',
        timeZone: viewerZone,
      }),
    [locale, viewerZone],
  );
  const dateKeyFormat = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC',
      }),
    [locale],
  );
  const dateLong = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        timeZone: viewerZone,
      }),
    [locale, viewerZone],
  );
  const dateTime = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZone: viewerZone,
      }),
    [locale, viewerZone],
  );

  // Conservative chart eligibility: exact identified equipment only, with at
  // least two points on different local dates. Unknown identities are table
  // only. Points keep their actual rep counts; no line is drawn between sets
  // with different reps and no "stronger" claim is made from unequal reps.
  const chartPoints =
    !chosen || chosen.unknown
      ? []
      : points.map((point) => ({
          at: point.at,
          load: Number(formatDisplayWeight(point.lb, weightUnit)),
          reps: point.reps,
        }));
  const distinctDates = new Set(
    (!chosen || chosen.unknown ? [] : points).map((point) =>
      dateKeyInTimeZone(new Date(point.at), viewerZone),
    ),
  ).size;
  const canChart = chartPoints.length >= 2 && distinctDates >= 2;
  const chosenName = chosen ? displayName(chosen) : '';

  function effortText(effort: boolean | null): string {
    return effort === true
      ? sessionT('effortEasy')
      : effort === false
        ? sessionT('effortHard')
        : sessionT('effortUnknown');
  }

  // Optional cardio summary: actual duration per activity and local date;
  // distance only from measured entries, never a fabricated zero or goal.
  const cardioEntries = useMemo<CardioProgressEntry[]>(() => {
    if (cardio.length > 0) return [...cardio];
    return walks.map((walk) => ({
      at: walk.at,
      localDate: walk.localDate ?? null,
      datePrecision: null,
      timeZone: null,
      activity: 'walk' as const,
      exerciseName: 'Walking',
      durationSec: Math.round((walk.minutes ?? 0) * 60),
      distanceM: walk.distanceM,
      enteredDistance: null,
      enteredDistanceUnit: null,
      source: walk.source,
    }));
  }, [cardio, walks]);

  const cardioGroups = useMemo(() => {
    const activityOrder = ['walk', 'treadmill', 'bike', 'elliptical'];
    const groups = new Map<
      string,
      {
        key: string;
        label: string;
        activity: CardioProgressEntry['activity'];
        entries: CardioProgressEntry[];
      }
    >();
    for (const entry of cardioEntries) {
      if (entry.durationSec <= 0) continue;
      if (!inRange(entry.at)) continue;
      const key = entry.activity ? `activity:${entry.activity}` : `generic:${entry.exerciseName}`;
      const label = entry.activity ? cardioT(entry.activity) : exerciseName(entry.exerciseName);
      const group = groups.get(key);
      if (group) group.entries.push(entry);
      else groups.set(key, { key, label, activity: entry.activity, entries: [entry] });
    }
    const summarize = (entries: CardioProgressEntry[]) => {
      const byDate = new Map<string, CardioProgressEntry[]>();
      for (const entry of entries) {
        const dateKey = entry.localDate ?? dateKeyInTimeZone(new Date(entry.at), viewerZone);
        const list = byDate.get(dateKey) ?? [];
        list.push(entry);
        byDate.set(dateKey, list);
      }
      const rows = [...byDate.entries()]
        .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
        .map(([dateKey, dayEntries]) => {
          const durationSec = dayEntries.reduce((sum, item) => sum + item.durationSec, 0);
          const measured = dayEntries.filter((item) => item.distanceM != null);
          const totalMeters = measured.reduce((sum, item) => sum + (item.distanceM ?? 0), 0);
          const typed = measured.filter(
            (item) => item.enteredDistance != null && item.enteredDistanceUnit != null,
          );
          let distanceLabel: string | null = null;
          if (measured.length > 0) {
            const typedUnits = new Set(typed.map((item) => item.enteredDistanceUnit));
            if (typed.length === measured.length && typedUnits.size === 1) {
              const typedUnit = typed[0]!.enteredDistanceUnit as 'mi' | 'km';
              const typedTotal = typed.reduce((sum, item) => sum + Number(item.enteredDistance), 0);
              const typedValue = `${Number(typedTotal.toFixed(3))} ${typedUnit}`;
              if (typedUnit !== distanceUnit) {
                distanceLabel = `${typedValue} (${t('cardioConverted', {
                  value: formatDistance(totalMeters, distanceUnit),
                })})`;
              } else {
                distanceLabel = typedValue;
              }
            } else {
              distanceLabel = formatDistance(totalMeters, distanceUnit);
            }
          }
          const sources = new Set(dayEntries.map((item) => item.source));
          const sourceLabel =
            sources.size > 1
              ? t('walkSourceMixed')
              : sources.has('imported')
                ? t('walkSourceImported')
                : t('walkSourceManual');
          return { dateKey, count: dayEntries.length, durationSec, distanceLabel, sourceLabel };
        });
      const durationSec = rows.reduce((sum, row) => sum + row.durationSec, 0);
      const measuredRows = rows.filter((row) => row.distanceLabel != null);
      const allMeters = entries.reduce(
        (sum, entry) => (entry.distanceM == null ? sum : sum + entry.distanceM),
        0,
      );
      const measuredCount = entries.filter((entry) => entry.distanceM != null).length;
      return {
        rows,
        count: entries.length,
        durationSec,
        distanceLabel:
          measuredCount > 0 ? formatDistance(allMeters, distanceUnit) : t('cardioNotMeasured'),
        hasMeasuredDistance: measuredCount > 0 && measuredRows.length > 0,
      };
    };
    return [...groups.values()]
      .sort((a, b) => {
        const orderA = a.activity ? activityOrder.indexOf(a.activity) : activityOrder.length;
        const orderB = b.activity ? activityOrder.indexOf(b.activity) : activityOrder.length;
        return orderA - orderB || a.label.localeCompare(b.label);
      })
      .map((group) => ({ ...group, ...summarize(group.entries) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardioEntries, cutoff, cardioT, exerciseName, viewerZone, distanceUnit, t]);

  const legacyGoalMiles = metersToMiles(preferences.walkGoalMeters).toFixed(2);

  const rangeLabel = range === '4' ? t('range4') : range === '12' ? t('range12') : t('rangeAll');

  return (
    <section
      className="grid gap-5 rounded-[20px] border border-border bg-card p-4 sm:p-5"
      aria-labelledby="machine-progress-heading"
    >
      <header className="grid gap-1.5">
        <h2
          id="machine-progress-heading"
          className="font-display text-2xl font-bold tracking-tight sm:text-[1.75rem]"
        >
          {t('title')}
        </h2>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">{t('intro')}</p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="grid gap-1">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t('rangeLabel')}
          </span>
          <div className="flex flex-wrap gap-2" role="group" aria-label={t('rangeLabel')}>
            {RANGES.map((option) => (
              <button
                key={option.id}
                type="button"
                aria-pressed={range === option.id}
                onClick={() => setRange(option.id)}
                className={[
                  'inline-flex min-h-11 items-center rounded-xl border px-4 text-sm font-semibold',
                  range === option.id
                    ? 'border-foreground bg-primary text-primary-foreground'
                    : 'border-border bg-background hover:bg-secondary/60',
                ].join(' ')}
              >
                {option.id === '4'
                  ? t('range4')
                  : option.id === '12'
                    ? t('range12')
                    : t('rangeAll')}
              </button>
            ))}
          </div>
        </div>
        {groups.length > 0 && (
          <label className="grid min-w-[min(100%,16rem)] flex-1 gap-1 text-sm">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('machineLabel')}
            </span>
            <select
              className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
              value={chosenKey}
              onChange={(e) => setSelectedKey(e.target.value)}
            >
              {groups.map((group) => (
                <option key={group.key} value={group.key}>
                  {group.unknown
                    ? t('unknownOption', {
                        name: optionName(group),
                        sets: group.points.length,
                      })
                    : t('option', { name: optionName(group), sets: group.points.length })}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {groups.length === 0 || !chosen ? (
        <p className="rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : points.length === 0 ? (
        <p className="rounded-xl border border-border bg-background p-4 text-sm text-muted-foreground">
          {t('empty')}
        </p>
      ) : (
        <div
          className="grid gap-4"
          data-testid="machine-progress-detail"
          data-machine-key={chosen.key}
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              {!chosen.unknown && chosen.station && chosen.variant && (
                <EquipmentArt
                  id={`${chosen.station}-${chosen.variant}`}
                  fallback={`/repnotch/machines/${chosen.station}-${chosen.variant}.svg`}
                  className="rn-art-tile size-16 shrink-0 object-contain"
                />
              )}
              <div className="min-w-0">
                <h3 className="break-words font-display text-xl font-bold tracking-tight">
                  {chosenName}
                </h3>
                {!chosen.unknown && chosen.gymName ? (
                  <p className="text-sm text-muted-foreground">{chosen.gymName}</p>
                ) : null}
                {chosen.unknown ? (
                  <p className="text-xs text-muted-foreground">{t('unknownHint')}</p>
                ) : null}
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('totalSets', { count: points.length })} · {rangeLabel} · {unitLabel}
            </p>
          </div>

          {canChart ? (
            <div className="grid gap-2">
              <div
                role="img"
                aria-label={t('chartAria', {
                  name: chosenName,
                  from: dateLong.format(new Date(points[0]!.at)),
                  to: dateLong.format(new Date(points[points.length - 1]!.at)),
                })}
                className="h-[190px] w-full min-w-0 text-foreground"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 14, bottom: 4, left: -4 }}>
                    <CartesianGrid
                      stroke="hsl(var(--border))"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="at"
                      type="number"
                      scale="time"
                      domain={['dataMin', 'dataMax']}
                      tickFormatter={(value: number) => dateShort.format(new Date(value))}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                      stroke="hsl(var(--border))"
                    />
                    <YAxis
                      dataKey="load"
                      type="number"
                      domain={['auto', 'auto']}
                      tick={{ fill: 'hsl(var(--muted-foreground))', fontSize: 11 }}
                      stroke="hsl(var(--border))"
                      width={48}
                      tickFormatter={(value: number) => String(value)}
                    />
                    <Tooltip
                      cursor={{ strokeDasharray: '3 3', stroke: 'hsl(var(--border))' }}
                      content={({ active, payload }) => {
                        if (!active || !payload || payload.length === 0) return null;
                        const item = payload[0]?.payload as
                          | { at: number; load: number; reps: number }
                          | undefined;
                        if (!item) return null;
                        return (
                          <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs text-foreground shadow-sm">
                            <p>{dateTime.format(new Date(item.at))}</p>
                            <p className="font-semibold">
                              {item.load} {unitLabel} × {item.reps}
                            </p>
                          </div>
                        );
                      }}
                    />
                    <Scatter
                      name={t('chartLabel', { unit: unitLabel })}
                      data={chartPoints}
                      fill="hsl(var(--primary))"
                      stroke="hsl(var(--foreground))"
                      strokeWidth={1}
                      isAnimationActive={false}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-muted-foreground">{t('chartPoints')}</p>
            </div>
          ) : (
            <p className="rounded-xl border border-border bg-background p-3 text-sm text-muted-foreground">
              {chosen.unknown ? t('unknownHint') : t('chartNotEnough')}
            </p>
          )}

          <div className="overflow-x-auto">
            <table
              className="w-full border-collapse text-sm"
              aria-label={t('tableCaption', { name: chosenName })}
            >
              <caption className="sr-only">{t('tableCaption', { name: chosenName })}</caption>
              <thead>
                <tr className="border-b border-border text-left">
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('dateColumn')}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('loadColumn', { unit: unitLabel })}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('repsColumn')}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('effortColumn')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {pointsNewest.map((point, index) => (
                  <tr
                    key={`${point.at}-${index}`}
                    className="border-b border-border last:border-b-0"
                  >
                    <td className="px-2 py-2 align-top">{dateTime.format(new Date(point.at))}</td>
                    <td className="px-2 py-2 align-top font-semibold">
                      {point.enteredWeight &&
                      (point.enteredUnit === 'lb' || point.enteredUnit === 'kg') ? (
                        <>
                          {point.enteredWeight} {point.enteredUnit}
                          {point.enteredUnit !== unitLabel && (
                            <span className="ml-1 block text-xs font-normal text-muted-foreground">
                              ≈ {formatDisplayWeight(point.lb, weightUnit)} {unitLabel}
                            </span>
                          )}
                        </>
                      ) : (
                        <>
                          {formatDisplayWeight(point.lb, weightUnit)} {unitLabel}
                        </>
                      )}
                    </td>
                    <td className="px-2 py-2 align-top">{point.reps}</td>
                    <td className="px-2 py-2 align-top text-muted-foreground">
                      {effortText(point.effort)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{t('missingData')}</p>
        </div>
      )}

      <section
        className="grid gap-3 border-t border-border pt-4"
        aria-labelledby="cardio-progress-heading"
      >
        <div className="grid gap-1">
          <h3
            id="cardio-progress-heading"
            className="font-display text-xl font-bold tracking-tight"
          >
            {t('cardioTitle')}
          </h3>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {t('cardioIntro')}
          </p>
        </div>
        {cardioGroups.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('cardioEmpty')}</p>
        ) : (
          <div className="grid gap-3" data-testid="cardio-progress-summary">
            {cardioGroups.map((group) => (
              <div
                key={group.key}
                className="grid gap-2 rounded-xl border border-border bg-background p-3"
                data-testid={`cardio-group-${group.key}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="font-semibold">{group.label}</h4>
                  <p className="text-xs text-muted-foreground">
                    {t('cardioGroupSummary', {
                      count: group.count,
                      duration: formatDuration(group.durationSec),
                    })}
                  </p>
                </div>
                <p className="text-sm text-muted-foreground">
                  {group.hasMeasuredDistance
                    ? t('cardioGroupDistance', { distance: group.distanceLabel })
                    : t('cardioGroupNoDistance')}
                </p>
                <div className="overflow-x-auto">
                  <table
                    className="w-full border-collapse text-sm"
                    aria-label={`${group.label} — ${t('cardioTitle')}`}
                  >
                    <thead>
                      <tr className="border-b border-border text-left">
                        <th
                          scope="col"
                          className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                        >
                          {t('cardioDate')}
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                        >
                          {t('cardioDurationColumn')}
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                        >
                          {t('cardioDistanceColumn')}
                        </th>
                        <th
                          scope="col"
                          className="px-2 py-1.5 text-xs font-medium text-muted-foreground"
                        >
                          {t('walkSourceColumn')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.rows.map((row) => (
                        <tr key={row.dateKey} className="border-b border-border last:border-b-0">
                          <th scope="row" className="px-2 py-1.5 text-left font-medium">
                            {dateKeyFormat.format(new Date(`${row.dateKey}T12:00:00.000Z`))}
                          </th>
                          <td className="px-2 py-1.5 tabular-nums">
                            {formatDuration(row.durationSec)}
                          </td>
                          <td className="px-2 py-1.5 tabular-nums">
                            {row.distanceLabel ?? t('cardioNotMeasured')}
                          </td>
                          <td className="px-2 py-1.5 text-muted-foreground">{row.sourceLabel}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        )}
        {preferences.walkGoalEnabled && (
          <p className="text-xs text-muted-foreground">
            {t('walkGoalOptIn', { goal: `${legacyGoalMiles} mi` })}
          </p>
        )}
      </section>
    </section>
  );
}
