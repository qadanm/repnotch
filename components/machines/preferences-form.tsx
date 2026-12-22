'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ArrowDown, ArrowUp, RotateCcw } from 'lucide-react';
import {
  exerciseMachineKey,
  machineNumberPattern,
  metersToMiles,
  milesToMeters,
  normalizeMachineNumber,
  parseExerciseMachineKey,
  variantName,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  MACHINE_PREFERENCES_SCHEMA_VERSION,
  WALK_GOAL_MAX_METERS,
  WALK_GOAL_MIN_METERS,
  defaultMachinePreferences,
  parseMachinePreferencesInput,
  type MachinePlanPreferences,
} from '@/lib/machines-preferences';

type DayNameKey =
  | 'monday'
  | 'tuesday'
  | 'wednesday'
  | 'thursday'
  | 'friday'
  | 'saturday'
  | 'sunday';
const DAYS: Array<{ weekday: number; key: DayNameKey }> = [
  { weekday: 1, key: 'monday' },
  { weekday: 2, key: 'tuesday' },
  { weekday: 3, key: 'wednesday' },
  { weekday: 4, key: 'thursday' },
  { weekday: 5, key: 'friday' },
  { weekday: 6, key: 'saturday' },
  { weekday: 0, key: 'sunday' },
];

function prefsToForm(prefs: MachinePlanPreferences) {
  return {
    trainingDays: [...prefs.trainingDays],
    walkGoalEnabled: prefs.walkGoalEnabled,
    walkGoalMiles: metersToMiles(prefs.walkGoalMeters).toFixed(2).replace(/\.00$/, ''),
    weightUnit: prefs.weightUnit,
    preferredVariants: { ...prefs.preferredVariants },
    preferredMachines: { ...prefs.preferredMachines },
    stationOrder: [...prefs.stationOrder],
  };
}

export function PreferencesForm({
  userId,
  initialPreferences,
}: {
  userId: string;
  initialPreferences: MachinePlanPreferences;
}) {
  const t = useTranslations('machines.preferences');
  const router = useRouter();
  const [form, setForm] = useState(() => prefsToForm(initialPreferences));
  const [savedForm, setSavedForm] = useState(() => prefsToForm(initialPreferences));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  const dirty = JSON.stringify(form) !== JSON.stringify(savedForm);

  function toggleDay(weekday: number) {
    setForm((current) => {
      const has = current.trainingDays.includes(weekday);
      const next = has
        ? current.trainingDays.filter((day) => day !== weekday)
        : [...current.trainingDays, weekday];
      return { ...current, trainingDays: next.sort((a, b) => a - b) };
    });
    setMessage(null);
  }

  function moveStation(index: number, direction: -1 | 1) {
    setForm((current) => {
      const target = index + direction;
      if (target < 0 || target >= current.stationOrder.length) return current;
      const next = [...current.stationOrder];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return { ...current, stationOrder: next };
    });
    setMessage(null);
  }

  function setVariant(station: StationId, variant: Variant) {
    setForm((current) => ({
      ...current,
      preferredVariants: { ...current.preferredVariants, [station]: variant },
    }));
    setMessage(null);
  }

  function setMachine(station: StationId, variant: Variant, value: string) {
    const key = exerciseMachineKey(station, variant);
    setForm((current) => {
      const next = { ...current.preferredMachines };
      if (value === '') delete next[key];
      else next[key] = value;
      return { ...current, preferredMachines: next };
    });
    setMessage(null);
  }

  function reset() {
    setForm(prefsToForm(defaultMachinePreferences()));
    setMessage(null);
  }

  async function apply(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    setMessage(null);
    const goalMiles = Number(form.walkGoalMiles);
    const goalMeters = milesToMeters(goalMiles);
    if (
      form.walkGoalMiles.trim() === '' ||
      !Number.isFinite(goalMiles) ||
      goalMeters < WALK_GOAL_MIN_METERS ||
      goalMeters > WALK_GOAL_MAX_METERS
    ) {
      setMessage({ text: t('invalidWalk'), error: true });
      return;
    }
    const preferredMachines: Record<string, string> = {};
    for (const [key, raw] of Object.entries(form.preferredMachines)) {
      const parsed = parseExerciseMachineKey(key);
      if (!parsed) continue;
      const normalized = normalizeMachineNumber(raw);
      if (normalized === '') continue;
      if (!machineNumberPattern(normalized)) {
        setMessage({ text: t('error'), error: true });
        return;
      }
      preferredMachines[key] = normalized;
    }
    const candidate = {
      schemaVersion: MACHINE_PREFERENCES_SCHEMA_VERSION,
      trainingDays: form.trainingDays,
      walkGoalEnabled: form.walkGoalEnabled,
      walkGoalMeters: goalMeters,
      weightUnit: form.weightUnit,
      preferredVariants: form.preferredVariants,
      preferredMachines,
      stationOrder: form.stationOrder,
    };
    const parsed = parseMachinePreferencesInput(candidate);
    if (!parsed.ok) {
      setMessage({ text: t('error'), error: true });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/machines/preferences', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-account': userId },
        body: JSON.stringify({ preferences: parsed.value }),
      });
      const json = (await res.json().catch(() => null)) as {
        preferences?: MachinePlanPreferences;
        error?: string;
      } | null;
      if (!res.ok || !json?.preferences) {
        setMessage({ text: t('error'), error: true });
        return;
      }
      const saved = prefsToForm(json.preferences);
      setForm(saved);
      setSavedForm(saved);
      setMessage({ text: t('saved'), error: false });
      router.refresh();
    } catch {
      setMessage({ text: t('error'), error: true });
    } finally {
      setSaving(false);
    }
  }

  const fieldClass =
    'h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base disabled:opacity-60';

  return (
    <form className="grid gap-5" onSubmit={(e) => void apply(e)} noValidate>
      <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="grid gap-1">
          <h2 className="font-display text-xl font-bold tracking-tight">{t('daysTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('daysHelp')}</p>
        </div>
        <div
          className="grid grid-cols-4 gap-2 sm:grid-cols-7"
          role="group"
          aria-label={t('daysTitle')}
        >
          {DAYS.map((day) => {
            const checked = form.trainingDays.includes(day.weekday);
            return (
              <button
                key={day.key}
                type="button"
                role="checkbox"
                aria-checked={checked}
                onClick={() => toggleDay(day.weekday)}
                className={[
                  'inline-flex min-h-12 items-center justify-center gap-1.5 rounded-xl border px-2 text-sm font-semibold',
                  checked
                    ? 'border-foreground bg-secondary text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-secondary/60',
                ].join(' ')}
              >
                <span aria-hidden="true" className="text-xs">
                  {checked ? '✓' : '○'}
                </span>
                {t(`dayNames.${day.key}`)}
              </button>
            );
          })}
        </div>
      </section>

      <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <h2 className="font-display text-xl font-bold tracking-tight">{t('walkTitle')}</h2>
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input
            type="checkbox"
            className="size-5 accent-black dark:accent-white"
            checked={form.walkGoalEnabled}
            onChange={(e) => {
              setForm((current) => ({ ...current, walkGoalEnabled: e.target.checked }));
              setMessage(null);
            }}
          />
          {t('walkEnabled')}
        </label>
        <label className="grid gap-1.5 text-sm">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
            {t('walkGoalMiles')}
          </span>
          <input
            type="number"
            inputMode="decimal"
            step="0.05"
            min="0.07"
            max="62.2"
            className={fieldClass}
            value={form.walkGoalMiles}
            onChange={(e) => {
              setForm((current) => ({ ...current, walkGoalMiles: e.target.value }));
              setMessage(null);
            }}
            disabled={!form.walkGoalEnabled}
          />
        </label>
        <p className="text-xs leading-relaxed text-muted-foreground">{t('walkGoalHelp')}</p>
      </section>

      <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="grid gap-1">
          <h2 className="font-display text-xl font-bold tracking-tight">{t('unitsTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('unitsHelp')}</p>
        </div>
        <div
          className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2"
          role="radiogroup"
          aria-label={t('unitsTitle')}
        >
          {(
            [
              { value: 'LB', label: t('unitLb') },
              { value: 'KG', label: t('unitKg') },
            ] as const
          ).map((option) => (
            <label
              key={option.value}
              className="flex min-h-12 items-center gap-2 rounded-xl border border-border bg-background px-3 text-sm font-semibold has-[:checked]:border-foreground has-[:checked]:bg-secondary"
            >
              <input
                type="radio"
                name="weightUnit"
                value={option.value}
                checked={form.weightUnit === option.value}
                onChange={() => {
                  setForm((current) => ({ ...current, weightUnit: option.value }));
                  setMessage(null);
                }}
                className="size-5 accent-black dark:accent-white"
              />
              {option.label}
            </label>
          ))}
        </div>
      </section>

      <section className="grid gap-3 rounded-2xl border border-border bg-card p-4 sm:p-5">
        <div className="grid gap-1">
          <h2 className="font-display text-xl font-bold tracking-tight">{t('planTitle')}</h2>
          <p className="text-sm text-muted-foreground">{t('planHelp')}</p>
        </div>
        <h3 className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
          {t('orderTitle')}
        </h3>
        <ol className="grid gap-2.5">
          {form.stationOrder.map((station, index) => {
            const variant = form.preferredVariants[station] ?? 'standard';
            const key = exerciseMachineKey(station, variant);
            const name = variantName(station, variant);
            const machineValue = form.preferredMachines[key] ?? '';
            return (
              <li
                key={station}
                data-testid={`pref-station-${station}`}
                className="grid gap-3 rounded-xl border border-border bg-background p-3 sm:grid-cols-[auto_minmax(0,1fr)_minmax(0,1.4fr)] sm:items-end"
              >
                <div className="flex items-center gap-1.5">
                  <span className="inline-flex size-8 items-center justify-center rounded-lg bg-secondary font-mono text-xs font-bold">
                    {index + 1}
                  </span>
                  <button
                    type="button"
                    aria-label={t('moveUp', { name })}
                    disabled={index === 0}
                    onClick={() => moveStation(index, -1)}
                    className="inline-flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-35"
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    aria-label={t('moveDown', { name })}
                    disabled={index === form.stationOrder.length - 1}
                    onClick={() => moveStation(index, 1)}
                    className="inline-flex size-11 items-center justify-center rounded-lg border border-border bg-card hover:bg-secondary disabled:opacity-35"
                  >
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="min-w-0 break-words font-display text-base font-bold leading-tight">
                  {name}
                </p>
                <div className="grid grid-cols-1 gap-2 min-[360px]:grid-cols-2">
                  <label className="grid gap-1 text-xs">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      {t('variantLabel')}
                    </span>
                    <select
                      aria-label={`${station} ${t('variantLabel')}`}
                      className={fieldClass}
                      value={variant}
                      onChange={(e) => setVariant(station, e.target.value as Variant)}
                    >
                      <option value="standard">{variantName(station, 'standard')}</option>
                      <option value="alternative">{variantName(station, 'alternative')}</option>
                    </select>
                  </label>
                  <label className="grid gap-1 text-xs">
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      {t('machineLabel')}
                    </span>
                    <input
                      aria-label={`${station} ${t('machineLabel')}`}
                      className={fieldClass}
                      type="text"
                      maxLength={6}
                      placeholder={t('machinePlaceholder')}
                      value={machineValue}
                      onChange={(e) => setMachine(station, variant, e.target.value)}
                    />
                  </label>
                </div>
              </li>
            );
          })}
        </ol>
        <p className="text-xs text-muted-foreground">
          {form.trainingDays.length === 0
            ? t('summaryDaysNone')
            : t('summaryDays', {
                days: DAYS.filter((day) => form.trainingDays.includes(day.weekday))
                  .map((day) => t(`dayNames.${day.key}`))
                  .join(', '),
              })}
          {' · '}
          {form.walkGoalEnabled
            ? t('summaryWalk', { miles: form.walkGoalMiles || '0' })
            : t('summaryWalkOff')}
        </p>
      </section>

      {message && (
        <p
          role={message.error ? 'alert' : 'status'}
          className={[
            'rounded-xl border p-3 text-sm font-semibold',
            message.error
              ? 'border-[hsl(var(--accent-text))] bg-card text-foreground'
              : 'border-border bg-secondary/60',
          ].join(' ')}
        >
          {message.text}
        </p>
      )}

      <div className="preferences-apply-bar sticky z-10 grid gap-2 rounded-2xl border border-border bg-card/95 p-3 shadow-sm backdrop-blur">
        <p
          role="status"
          data-testid="preferences-dirty-status"
          className={
            dirty ? 'text-sm font-semibold text-foreground' : 'text-sm text-muted-foreground'
          }
        >
          {dirty ? t('dirty') : t('noChanges')}
        </p>
        <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
          <button
            type="button"
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-border bg-card px-4 text-sm font-semibold hover:bg-secondary disabled:opacity-50"
            onClick={reset}
            disabled={saving}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            {t('reset')}
          </button>
          <button
            type="submit"
            className="inline-flex min-h-12 items-center justify-center rounded-xl bg-primary px-4 text-sm font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            disabled={saving}
          >
            {saving ? t('saving') : t('apply')}
          </button>
        </div>
      </div>
    </form>
  );
}
