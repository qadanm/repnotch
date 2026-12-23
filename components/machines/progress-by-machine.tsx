'use client';

import { useMemo, useState } from 'react';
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
import { localDay, metersToMiles, stationIndex, variantName } from '@/lib/machines';
import { displayWeightUnitLabel, formatDisplayWeight } from '@/lib/machines-units';
import type { MachinePlanPreferences, MachineWeightUnit } from '@/lib/machines-preferences';
import type { MachineProgressGroup, WalkProgressEntry } from '@/lib/machines-progress-server';

const RANGES = [
  { id: '4', weeks: 4 },
  { id: '12', weeks: 12 },
  { id: 'all', weeks: null },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

interface Props {
  machines: readonly MachineProgressGroup[];
  walks: readonly WalkProgressEntry[];
  preferences: MachinePlanPreferences;
  now: number;
}

function dateAtNoon(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0);
}

function localDateKeyNoon(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y ?? 1970, (m ?? 1) - 1, d ?? 1, 12, 0, 0, 0);
}

export function ProgressByMachine({ machines, walks, preferences, now }: Props) {
  const t = useTranslations('machines.machineProgress');
  const sessionT = useTranslations('machines.session');
  const locale = useLocale();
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
    () => new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }),
    [locale],
  );
  const dateLong = useMemo(
    () => new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'short', day: 'numeric' }),
    [locale],
  );
  const dateTime = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
      }),
    [locale],
  );
  const weekdayLong = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short' }),
    [locale],
  );

  // Conservative chart eligibility: exact identified equipment only, and only
  // points sharing the latest recorded rep count are plotted together so
  // unequal reps are never compared as if they were the same result. The
  // accessible table below always lists every recorded set.
  const comparablePoints = useMemo(() => {
    if (!chosen || chosen.unknown || points.length === 0) return [];
    const latestReps = pointsNewest[0]?.reps;
    if (!Number.isFinite(latestReps)) return [];
    return pointsNewest.filter((point) => point.reps === latestReps).sort((a, b) => a.at - b.at);
  }, [chosen, points, pointsNewest]);
  const chartPoints = comparablePoints.map((point) => ({
    at: point.at,
    load: Number(formatDisplayWeight(point.lb, weightUnit)),
    reps: point.reps,
  }));
  const distinctDates = new Set(comparablePoints.map((point) => localDay(new Date(point.at)))).size;
  const canChart = chartPoints.length >= 2 && distinctDates >= 2;
  const omittedOtherReps =
    !chosen?.unknown && comparablePoints.length > 0 && comparablePoints.length < points.length;
  const chosenName = chosen ? displayName(chosen) : '';

  function effortText(effort: boolean | null): string {
    return effort === true
      ? sessionT('effortEasy')
      : effort === false
        ? sessionT('effortHard')
        : sessionT('effortUnknown');
  }

  // Walking: planned walk days come from the same account preferences; the
  // recorded rows list manual and imported walks by local date exactly once.
  const rangeDays = weeks == null ? null : weeks * 7;
  const today = dateAtNoon(new Date(now));
  const walking = useMemo(() => {
    const training = new Set(preferences.trainingDays);
    const inRangeWalks = walks.filter((walk) => inRange(walk.at));
    const byDay = new Map<string, WalkProgressEntry[]>();
    for (const walk of inRangeWalks) {
      const key = walk.localDate ?? localDay(new Date(walk.at));
      byDay.set(key, [...(byDay.get(key) ?? []), walk]);
    }
    let planned = 0;
    const days: Array<{ key: string; date: Date; lifting: boolean; plannedWalk: boolean }> = [];
    if (rangeDays != null) {
      for (let offset = rangeDays - 1; offset >= 0; offset -= 1) {
        const date = dateAtNoon(
          new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset),
        );
        const lifting = training.has(date.getDay());
        const plannedWalk = preferences.walkGoalEnabled && !lifting;
        if (plannedWalk) planned += 1;
        days.push({ key: localDay(date), date, lifting, plannedWalk });
      }
    } else {
      const keys = [...byDay.keys()].sort().reverse();
      for (const key of keys) {
        const date = localDateKeyNoon(key);
        const lifting = training.has(date.getDay());
        const plannedWalk = preferences.walkGoalEnabled && !lifting;
        days.push({ key, date, lifting, plannedWalk });
      }
      days.sort((a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0));
    }
    const recordedDays = new Set(
      inRangeWalks.map((walk) => walk.localDate ?? localDay(new Date(walk.at))),
    ).size;
    const totalMiles = inRangeWalks.reduce(
      (total, walk) => total + (walk.distanceM == null ? 0 : metersToMiles(walk.distanceM)),
      0,
    );
    return {
      planned,
      recordedDays,
      totalMiles,
      rows: rangeDays != null ? days.slice(-14) : days.slice(0, 14),
      byDay,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walks, preferences, rangeDays, today.getTime()]);

  const rangeLabel = range === '4' ? t('range4') : range === '12' ? t('range12') : t('rangeAll');

  return (
    <section
      className="grid gap-5 rounded-2xl border border-border bg-card p-4 sm:p-5"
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
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 className="font-display text-xl font-bold tracking-tight">{chosenName}</h3>
              {!chosen.unknown && chosen.gymName ? (
                <p className="text-xs text-muted-foreground">{chosen.gymName}</p>
              ) : null}
              {chosen.unknown ? (
                <p className="text-xs text-muted-foreground">{t('unknownHint')}</p>
              ) : null}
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
                      fill="#FF5527"
                      stroke="hsl(var(--foreground))"
                      strokeWidth={1}
                      isAnimationActive={false}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
              <p className="text-xs text-muted-foreground">{t('chartPoints')}</p>
              {omittedOtherReps && comparablePoints[0] && (
                <p className="text-xs text-muted-foreground" data-testid="chart-omitted-reps">
                  {t('chartSameReps', { reps: comparablePoints[0].reps })}
                </p>
              )}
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
        aria-labelledby="walking-progress-heading"
      >
        <div className="grid gap-1">
          <h3
            id="walking-progress-heading"
            className="font-display text-xl font-bold tracking-tight"
          >
            {t('walkTitle')}
          </h3>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {t('walkIntro')}
          </p>
        </div>
        <p className="text-sm font-semibold" data-testid="walking-progress-summary">
          {rangeDays == null
            ? t('walkSummaryAll', {
                recorded: walking.recordedDays,
                miles: walking.totalMiles.toFixed(2),
              })
            : t('walkSummary', {
                planned: walking.planned,
                recorded: walking.recordedDays,
                miles: walking.totalMiles.toFixed(2),
              })}
        </p>
        {walking.rows.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-sm" aria-label={t('walkTitle')}>
              <thead>
                <tr className="border-b border-border text-left">
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('walkDate')}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('walkPlan')}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('walkRecorded')}
                  </th>
                  <th
                    scope="col"
                    className="px-2 py-2 font-mono text-[11px] uppercase tracking-wider text-muted-foreground"
                  >
                    {t('walkSourceColumn')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {walking.rows.map((row) => {
                  const entries = walking.byDay.get(row.key) ?? [];
                  const known = entries.filter((entry) => entry.distanceM != null);
                  const missingOnly = entries.length > 0 && known.length === 0;
                  const miles = entries.reduce(
                    (total, entry) =>
                      total + (entry.distanceM == null ? 0 : metersToMiles(entry.distanceM)),
                    0,
                  );
                  const sources = new Set(entries.map((entry) => entry.source));
                  const source =
                    entries.length === 0
                      ? t('walkNone')
                      : sources.size > 1
                        ? t('walkSourceMixed')
                        : sources.has('imported')
                          ? t('walkSourceImported')
                          : t('walkSourceManual');
                  const plan = !preferences.walkGoalEnabled
                    ? t('walkOff')
                    : row.plannedWalk
                      ? t('walkPlannedGoal')
                      : t('walkLiftingDay');
                  return (
                    <tr key={row.key} className="border-b border-border last:border-b-0">
                      <th scope="row" className="px-2 py-2 text-left font-medium">
                        {weekdayLong.format(row.date)} · {dateShort.format(row.date)}
                      </th>
                      <td className="px-2 py-2">{plan}</td>
                      <td className="px-2 py-2 font-semibold">
                        {entries.length === 0
                          ? t('walkNone')
                          : missingOnly
                            ? t('walkDistanceMissing')
                            : `${miles.toFixed(2)} mi`}
                      </td>
                      <td className="px-2 py-2 text-muted-foreground">{source}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">{t('walkOff')}</p>
        )}
        <p className="text-xs text-muted-foreground">{t('walkSourceNote')}</p>
      </section>
    </section>
  );
}
