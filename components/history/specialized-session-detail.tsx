'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { formatWeight } from '@/lib/units';
import { formatEffortValue } from '@/lib/effort';
import type { EffortScale } from '@/lib/prisma-client';
import { formatDistance, formatDuration } from '@/lib/cardio';
import { formatMachineSettings } from '@/lib/cardio-machine';
import { EquipmentArt } from '@/components/machines/equipment-art';
import { HeartPulse } from 'lucide-react';

export interface MachineDetailSetData {
  id: string;
  setNumber: number;
  weightKg: number;
  enteredWeight: string | null;
  enteredUnit: 'lb' | 'kg' | null;
  reps: number;
  rir: number | null;
  isWarmup: boolean;
  isDropSet: boolean;
  notes: string | null;
}

export interface MachineDetailGroupData {
  key: string;
  label: string;
  unknown: boolean;
  artId?: string | null;
  sets: MachineDetailSetData[];
}

type WeightDisplayUnit = 'lb' | 'kg';

function asDisplayUnit(unit: 'KG' | 'LB'): WeightDisplayUnit {
  return unit === 'KG' ? 'kg' : 'lb';
}

function asWeightUnit(unit: WeightDisplayUnit): 'KG' | 'LB' {
  return unit === 'kg' ? 'KG' : 'LB';
}

function convertedWeightText(kg: number, unit: WeightDisplayUnit, locale: string): string {
  const decimals = unit === 'kg' ? 2 : 1;
  return formatWeight(kg, asWeightUnit(unit), {
    decimals,
    fixed: true,
    group: false,
    locale,
  });
}

function typedToKg(value: string, unit: WeightDisplayUnit): number | null {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return null;
  return unit === 'lb' ? parsed * 0.45359237 : parsed;
}

// Strength history for machine workouts. Uses the exact recorded typed load
// as the primary value and only converts for the secondary display line; the
// toggle never rewrites stored data. No generic volume or 1RM is shown, and
// unknown equipment is called out explicitly.
export function MachineSessionDetail({
  groups,
  defaultUnit,
  locale,
  effortScale,
}: {
  groups: MachineDetailGroupData[];
  defaultUnit: 'KG' | 'LB';
  locale: string;
  effortScale: EffortScale;
}) {
  const t = useTranslations('history.detail');
  const [unit, setUnit] = useState<WeightDisplayUnit>(asDisplayUnit(defaultUnit));
  const unitButton = (option: WeightDisplayUnit) =>
    [
      'min-h-9 rounded-lg px-3 text-xs font-bold uppercase tracking-wide',
      unit === option
        ? 'bg-foreground text-background'
        : 'border border-border text-muted-foreground hover:text-foreground',
    ].join(' ');

  return (
    <div className="flex flex-col gap-3" data-testid="machine-session-detail">
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span id="machine-display-unit" className="text-xs text-muted-foreground">
          {t('displayUnit')}
        </span>
        <div
          role="group"
          aria-labelledby="machine-display-unit"
          className="inline-flex items-center gap-1 rounded-xl border border-border p-1"
        >
          {(['lb', 'kg'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={unit === option}
              className={unitButton(option)}
              onClick={() => setUnit(option)}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {groups.map((group) => (
          <li key={group.key}>
            <section className="rounded-2xl border border-border bg-card p-4">
              <header className="flex flex-wrap items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  {!group.unknown && group.artId && (
                    <EquipmentArt
                      id={group.artId as never}
                      fallback={`/repnotch/machines/${group.artId}.svg`}
                      className="rn-art-tile size-14 shrink-0 object-contain"
                    />
                  )}
                  <div className="min-w-0">
                    <h2 className="break-words text-base font-bold leading-tight">{group.label}</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {t('groupSetCount', { count: group.sets.length })}
                    </p>
                  </div>
                </div>
                <span
                  className={[
                    'inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                    group.unknown
                      ? 'border-[hsl(var(--accent-text))] text-[hsl(var(--accent-text))]'
                      : 'border-border text-muted-foreground',
                  ].join(' ')}
                >
                  {group.unknown ? t('unknownMachine') : t('exactMachine')}
                </span>
              </header>
              {group.unknown && (
                <p className="mt-2 text-xs text-muted-foreground">{t('unknownNotComparable')}</p>
              )}
              <table className="mt-3 w-full text-sm">
                <thead>
                  <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                    <th className="py-1.5 font-medium">#</th>
                    <th className="py-1.5 font-medium">{t('load')}</th>
                    <th className="py-1.5 font-medium">{t('reps')}</th>
                    <th className="py-1.5 font-medium">{effortScale}</th>
                    <th className="py-1.5 font-medium">{t('type')}</th>
                  </tr>
                </thead>
                <tbody>
                  {group.sets.map((set) => {
                    const typedUnit =
                      set.enteredUnit === 'lb' || set.enteredUnit === 'kg' ? set.enteredUnit : null;
                    const typedValue = typedUnit && set.enteredWeight ? set.enteredWeight : null;
                    const kgFromTyped =
                      typedValue && typedUnit ? typedToKg(typedValue, typedUnit) : null;
                    const primary =
                      typedValue && typedUnit
                        ? `${typedValue} ${typedUnit}`
                        : convertedWeightText(set.weightKg, unit, locale);
                    const secondary =
                      typedValue && typedUnit && typedUnit !== unit
                        ? `≈ ${convertedWeightText(kgFromTyped ?? set.weightKg, unit, locale)}`
                        : null;
                    return (
                      <tr
                        key={set.id}
                        className={
                          set.isWarmup ? 'text-muted-foreground' : 'border-b border-border/40'
                        }
                      >
                        <td className="py-1.5">{set.setNumber}</td>
                        <td className="py-1.5">
                          <span className="font-semibold tabular-nums">{primary}</span>
                          {secondary && (
                            <span className="ml-1 text-xs text-muted-foreground">{secondary}</span>
                          )}
                        </td>
                        <td className="py-1.5 tabular-nums">{set.reps}</td>
                        <td className="py-1.5">{formatEffortValue(effortScale, set.rir)}</td>
                        <td className="py-1.5 text-xs">
                          {set.isWarmup ? t('warmup') : set.isDropSet ? t('dropSet') : t('working')}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {group.sets.some((set) => set.notes) && (
                <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                  {group.sets
                    .filter((set) => set.notes)
                    .map((set) => (
                      <p key={set.id}>
                        <span className="font-medium">
                          {t('setNote', { number: set.setNumber })}{' '}
                        </span>
                        {set.notes}
                      </p>
                    ))}
                </div>
              )}
            </section>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface CardioDetailSetData {
  id: string;
  setNumber: number;
  activity: 'walk' | 'treadmill' | 'bike' | 'elliptical' | null;
  exerciseName: string;
  durationSec: number;
  distanceM: number | null;
  enteredDistance: string | null;
  enteredDistanceUnit: 'mi' | 'km' | null;
  avgHr: number | null;
  maxHr: number | null;
  speedKmh: number | null;
  inclinePct: number | null;
  resistanceLevel: number | null;
  notes: string | null;
}

// Cardio history: selected modality (or the inherited source label when the
// record predates explicit selection), actual local date, measured duration,
// optional typed distance/unit and source/precision. It never shows strength
// metrics, volume or an invented 1RM.
export function CardioSessionDetail({
  sets,
  localDate,
  timeZone,
  datePrecision,
  startedAtIso,
  source,
  review,
  defaultDistanceUnit,
  locale,
}: {
  sets: CardioDetailSetData[];
  localDate: string | null;
  timeZone: string | null;
  datePrecision: string | null;
  startedAtIso: string;
  source: 'manual' | 'imported';
  review: 'open' | 'resolved' | null;
  defaultDistanceUnit: 'mi' | 'km';
  locale: string;
}) {
  const t = useTranslations('history.detail');
  const cardioT = useTranslations('machines.cardio');
  const common = useTranslations('common');
  const [displayUnit, setDisplayUnit] = useState<'mi' | 'km'>(defaultDistanceUnit);
  const dateOnly = datePrecision === 'date-only';
  const dateOnlyKey = localDate ?? startedAtIso.slice(0, 10);
  const dateLabel = dateOnly
    ? new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC',
      }).format(new Date(`${dateOnlyKey}T12:00:00.000Z`))
    : new Intl.DateTimeFormat(locale, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        ...(timeZone ? { timeZone } : {}),
      }).format(new Date(startedAtIso));
  const machineFormat = {
    locale,
    distanceUnit: displayUnit,
    incline: (value: string) => common('units.incline', { value }),
    level: (value: string) => common('units.level', { value }),
  };
  const activityLabel = (set: CardioDetailSetData) =>
    set.activity ? cardioT(set.activity) : set.exerciseName;

  return (
    <div className="flex flex-col gap-3" data-testid="cardio-session-detail">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="rounded-full border border-border px-2 py-0.5 font-semibold">
            {source === 'manual' ? t('sourceManual') : t('sourceImported')}
          </span>
          <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
            {dateOnly ? t('precisionDateOnly') : t('precisionInterval')}
          </span>
          {review && (
            <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
              {review === 'open' ? t('reviewOpen') : t('reviewResolved')}
            </span>
          )}
        </div>
        <div
          role="group"
          aria-label={t('displayDistanceUnit')}
          className="inline-flex items-center gap-1 rounded-xl border border-border p-1"
        >
          {(['mi', 'km'] as const).map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={displayUnit === option}
              onClick={() => setDisplayUnit(option)}
              className={[
                'min-h-9 rounded-lg px-3 text-xs font-bold uppercase tracking-wide',
                displayUnit === option
                  ? 'bg-foreground text-background'
                  : 'text-muted-foreground hover:text-foreground',
              ].join(' ')}
            >
              {option}
            </button>
          ))}
        </div>
      </div>
      <ul className="flex flex-col gap-3">
        {sets.map((set) => {
          const typedUnit = set.enteredDistanceUnit;
          const typedValue = typedUnit ? set.enteredDistance : null;
          const meters = set.distanceM != null && set.distanceM > 0 ? set.distanceM : null;
          const primaryDistance =
            typedValue && typedUnit
              ? `${typedValue} ${typedUnit}`
              : meters != null
                ? formatDistance(meters, displayUnit)
                : null;
          const secondaryDistance =
            typedValue && typedUnit && typedUnit !== displayUnit && meters != null
              ? `≈ ${formatDistance(meters, displayUnit)}`
              : null;
          const settings = formatMachineSettings(set, machineFormat);
          return (
            <li key={set.id}>
              <section className="rounded-2xl border border-border bg-card p-4">
                <header className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    {set.activity ? (
                      <EquipmentArt
                        id={`cardio-${set.activity}`}
                        className="rn-art-tile size-14 shrink-0 object-contain"
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="rn-art-tile flex size-14 shrink-0 items-center justify-center"
                      >
                        <HeartPulse className="size-6 text-muted-foreground" />
                      </span>
                    )}
                    <h2 className="break-words text-base font-bold leading-tight">
                      {activityLabel(set)}
                    </h2>
                  </div>
                  <span className="text-xs text-muted-foreground">{dateLabel}</span>
                </header>
                <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('duration')}</dt>
                    <dd className="font-semibold tabular-nums">
                      {formatDuration(set.durationSec)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs text-muted-foreground">{t('distance')}</dt>
                    <dd className="font-semibold tabular-nums">
                      {primaryDistance ?? (
                        <span className="font-normal text-muted-foreground">
                          {t('noDistanceRecorded')}
                        </span>
                      )}
                      {secondaryDistance && (
                        <span className="ml-1 text-xs font-normal text-muted-foreground">
                          {secondaryDistance}
                        </span>
                      )}
                    </dd>
                  </div>
                  {settings && (
                    <div className="col-span-2">
                      <dt className="text-xs text-muted-foreground">{t('machine')}</dt>
                      <dd data-testid="cardio-machine-settings">{settings}</dd>
                    </div>
                  )}
                  {(set.avgHr != null || set.maxHr != null) && (
                    <div className="col-span-2">
                      <dt className="text-xs text-muted-foreground">{t('avgHr')}</dt>
                      <dd>
                        {set.avgHr != null ? `${set.avgHr} bpm` : '-'}
                        {set.maxHr != null ? ` · ${set.maxHr} bpm` : ''}
                      </dd>
                    </div>
                  )}
                </dl>
                {set.notes && <p className="mt-2 text-xs text-muted-foreground">{set.notes}</p>}
              </section>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
