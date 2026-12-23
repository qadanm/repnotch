'use client';

import { useEffect, useState, type RefObject } from 'react';
import { useTranslations } from 'next-intl';
import {
  MAX_LB,
  MAX_REPS,
  machineKey,
  variantName,
  type MachineSetupRecord,
  type PreviousResult,
  type StationId,
  type Variant,
} from '@/lib/machines';
import {
  loadProposal,
  stepRepsValue,
  stepWeightValue,
  type LoadProposal,
} from '@/lib/machines-proposal';
import {
  entryValidationError,
  formatEntryNumber,
  type Entry,
  type MachineDraft,
} from '@/lib/machines-state';
import {
  displayInputFromLb,
  displayWeightUnitLabel,
  formatDisplayWeight,
  parseDisplayWeightToLb,
} from '@/lib/machines-units';
import type { MachineWeightUnit } from '@/lib/machines-preferences';
import styles from '../tracker.module.css';
import { EquipmentArt } from '@/components/machines/equipment-art';

interface Props {
  draft: MachineDraft;
  station: StationId;
  variant: Variant;
  machineNumber: string;
  setup: MachineSetupRecord | null;
  previous: PreviousResult | null;
  photoUrl: string | null;
  artUrl?: string | null;
  entry: Entry;
  formError: string | null;
  logging: boolean;
  disabled?: boolean;
  canDefer?: boolean;
  weightUnit?: MachineWeightUnit;
  gymName?: string;
  equipmentLabel?: string | null;
  equipmentId?: string | null;
  unknown?: boolean;
  onUseUnknown?: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
  onEntryChange: (field: keyof Entry, value: string | boolean | null) => void;
  onLog: (typedLoad?: { value: string; unit: 'lb' | 'kg' }) => void;
  onSwap: () => void;
  onMoveToEnd: () => void;
  onOpenDetails: () => void;
}

// One machine, one decision: log the next set. Setup and previous history stay
// visible in a compact row; the primary button is disabled with a readable
// reason when the load is missing or invalid, never on a guessed weight.
export function StationCard({
  draft,
  station,
  variant,
  machineNumber,
  setup,
  previous,
  photoUrl,
  artUrl = null,
  entry,
  formError,
  logging,
  disabled = false,
  canDefer = true,
  weightUnit = 'LB',
  gymName = '',
  equipmentLabel = null,
  equipmentId = null,
  unknown = false,
  onUseUnknown,
  headingRef,
  onEntryChange,
  onLog,
  onSwap,
  onMoveToEnd,
  onOpenDetails,
}: Props) {
  const t = useTranslations('machines.workout');
  const s = useTranslations('machines.session');
  const setupT = useTranslations('machines.setup');
  const detailsT = useTranslations('machines.details');
  const name = variantName(station, variant);
  const unitLabel = displayWeightUnitLabel(weightUnit);
  const stationSets = draft.sets.filter((set) => set.station === station);
  const otherVariant: Variant = variant === 'standard' ? 'alternative' : 'standard';
  const otherName = variantName(station, otherVariant);
  const setupKey = machineKey(station, variant, machineNumber);
  const setupConfig = {
    stepLb: setup?.stepLb ?? null,
    stackPinsLb: setup?.stackPinsLb ?? [],
  };
  const proposal = previous ? loadProposal(previous.sets, setupConfig, setupKey) : null;
  const previousText = previous
    ? previous.sets
        .map((item) => `${formatDisplayWeight(item.lb, weightUnit)} ${unitLabel} × ${item.reps}`)
        .join(', ')
    : '';
  const summaryParts: string[] = [];
  if (setup?.seat) summaryParts.push(setupT('seatValue', { value: setup.seat }));
  if (setup?.adjustments) summaryParts.push(setup.adjustments);
  if (machineNumber) summaryParts.push(setupT('machineValue', { value: machineNumber }));
  const setNumber = stationSets.length + 1;
  const busy = logging || disabled;
  const hasPins = (setup?.stackPinsLb.length ?? 0) > 0;
  const hasLoad = entry.lb.trim() !== '';
  const pins =
    !unknown && equipmentId && setup?.equipmentId === equipmentId
      ? [...new Set(setup.stackPinsLb)].sort((a, b) => a - b)
      : [];
  const lower = stepWeightValue(entry.lb, -1, setupConfig);
  const higher = stepWeightValue(entry.lb, 1, setupConfig);
  const weightId = `weight-${station}`;
  const repsId = `reps-${station}`;
  const effortId = `effort-${station}`;
  const reasonId = `log-reason-${station}`;

  // The input may receive a converted display value (kg) from slice 3; keep a
  // local text so typing intermediate decimals never snaps while editing.
  const [loadText, setLoadText] = useState(() => displayInputFromLb(entry.lb, weightUnit));
  const [loadFocused, setLoadFocused] = useState(false);
  const [loadEdited, setLoadEdited] = useState(false);
  useEffect(() => {
    setLoadEdited(false);
    setLoadText(displayInputFromLb(entry.lb, weightUnit));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [station, variant, machineNumber, weightUnit]);
  useEffect(() => {
    if (!loadFocused) setLoadText(displayInputFromLb(entry.lb, weightUnit));
  }, [entry.lb, weightUnit, loadFocused]);

  function chooseLoad(next: string) {
    setLoadEdited(true);
    setLoadText(displayInputFromLb(next, weightUnit));
    onEntryChange('lb', next);
  }

  const validation = entryValidationError(entry);
  const invalidReason =
    validation === 'weight' ? s('loadRequired') : validation === 'reps' ? s('repsRequired') : null;

  function reasonText(p: LoadProposal): string {
    const lb = p.lb != null ? formatEntryNumber(p.lb) : '';
    const load = p.lb != null ? formatDisplayWeight(p.lb, weightUnit) : '';
    if (weightUnit === 'KG' || unitLabel === 'kg') {
      switch (p.reason) {
        case 'one-notch':
          return s('suggestPinUnit', { load, unit: unitLabel });
        case 'step':
          return s('suggestUpUnit', { load, unit: unitLabel });
        case 'top':
          return s('suggestTopUnit', { load, unit: unitLabel });
        case 'gap':
          return s('suggestGapUnit', { load, unit: unitLabel });
        case 'check-stack':
          return t('suggestCheckStack');
        case 'repeat':
          return hasPins
            ? s('suggestRepeatUnit', { load, unit: unitLabel })
            : s('suggestRepeatNoPinsUnit', { load, unit: unitLabel });
        default:
          return s('suggestHoldUnit');
      }
    }
    switch (p.reason) {
      case 'one-notch':
        return t('suggestPin', { lb });
      case 'step':
        return t('suggestUp', { lb });
      case 'top':
        return t('suggestTop', { lb });
      case 'gap':
        return t('suggestGap', { lb });
      case 'check-stack':
        return t('suggestCheckStack');
      case 'repeat':
        return hasPins ? t('suggestRepeat', { lb }) : t('suggestRepeatNoPins', { lb });
      default:
        return t('suggestHold');
    }
  }

  const effortValue = entry.effort === true ? 'easy' : entry.effort === false ? 'hard' : 'unknown';

  return (
    <div className="grid min-w-0 gap-3">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="grid min-w-0 flex-[1_1_9rem] gap-1">
          <p className="rn-label">{s('setOfTwo', { number: setNumber })}</p>
          <h1
            id="station-heading"
            ref={headingRef}
            tabIndex={-1}
            className="scroll-mt-24 font-display text-[2.125rem] leading-[1.05] tracking-tight [overflow-wrap:anywhere] focus-visible:outline-none sm:text-[2.375rem]"
          >
            {name}
          </h1>
        </div>
        {photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- device-local blob URL, not optimizable by next/image
          <img
            src={photoUrl}
            alt={setupT('photoAlt', { name })}
            className="size-24 shrink-0 rounded-2xl border border-border bg-secondary object-cover max-[350px]:size-20"
          />
        ) : artUrl ? (
          <EquipmentArt
            id={`${station}-${variant}`}
            fallback={artUrl}
            className="rn-art-tile size-24 shrink-0 object-contain max-[350px]:size-20"
          />
        ) : null}
      </div>

      <div className="grid gap-2 rounded-2xl border border-border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="rn-label">
              {gymName ? `${gymName} · ` : ''}
              {s('setupTitle')}
            </p>
            <p className="mt-0.5 break-words text-[17px] font-bold leading-tight">
              {unknown || !equipmentId
                ? s('unidentifiedMachine')
                : equipmentLabel || setup?.alias || name}
            </p>
            {summaryParts.length > 0 ? (
              <p className="mt-1 text-sm font-medium [overflow-wrap:anywhere]">
                {summaryParts.join(' · ')}
              </p>
            ) : !unknown && setup ? (
              <p className="mt-0.5 text-xs text-muted-foreground">{s('setupEmpty')}</p>
            ) : null}
          </div>
          <button
            type="button"
            className="rn-button min-h-11 max-w-full shrink-0 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
            onClick={onOpenDetails}
            disabled={disabled}
          >
            {unknown || !equipmentId ? s('chooseMachine') : s('details')}
          </button>
        </div>
        {pins.length > 0 && (
          <select
            className="min-h-11 w-full min-w-0 max-w-full rounded-xl border border-border bg-background px-2 text-base font-medium"
            aria-label={detailsT('pinsLabel', { unit: unitLabel })}
            value=""
            disabled={busy}
            onChange={(event) => {
              const value = event.target.value;
              if (value && pins.includes(Number(value))) chooseLoad(value);
            }}
          >
            <option disabled value="">
              {detailsT('pinsLabel', { unit: unitLabel })}
            </option>
            {pins.map((pin) => (
              <option key={pin} value={String(pin)}>
                {formatDisplayWeight(pin, weightUnit)} {unitLabel}
              </option>
            ))}
          </select>
        )}
        {stationSets.length === 0 && onUseUnknown && !unknown ? (
          <button
            type="button"
            className="min-h-11 max-w-full justify-self-start whitespace-normal break-words text-left text-xs font-semibold text-muted-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground disabled:opacity-50"
            onClick={onUseUnknown}
            disabled={disabled}
          >
            {s('useWithoutIdentifying')}
          </button>
        ) : null}
      </div>

      <form
        className="grid gap-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          onLog(
            loadEdited && loadText.trim() !== ''
              ? { value: loadText.trim(), unit: weightUnit === 'KG' ? 'kg' : 'lb' }
              : undefined,
          );
          setLoadEdited(false);
        }}
      >
        <div className="grid gap-1">
          {previous ? (
            <p className="text-sm text-muted-foreground">
              {s('lastSession', { sets: previousText })}
            </p>
          ) : unknown ? (
            <p className="text-sm leading-relaxed text-muted-foreground">{s('unidentifiedWhy')}</p>
          ) : (
            <p className="text-sm text-muted-foreground">{s('firstVisit')}</p>
          )}
        </div>

        {previous && stationSets.length === 0 && proposal && (
          <p
            className={[
              'border-l-2 pl-3 text-[15px] leading-snug',
              proposal.up
                ? 'border-[hsl(var(--primary))] font-semibold text-foreground'
                : 'border-border text-muted-foreground',
            ].join(' ')}
          >
            {reasonText(proposal)}
          </p>
        )}

        {stationSets.length > 0 && (
          <ul className="grid gap-1.5" aria-label={setupT('summary')}>
            {stationSets.map((set, index) => (
              <li
                key={set.localId}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary/60 px-3 py-2 text-sm font-semibold"
              >
                <span>
                  {t('setDoneUnit', {
                    number: index + 1,
                    load: formatDisplayWeight(set.lb, weightUnit),
                    unit: unitLabel,
                    reps: set.reps,
                  })}
                </span>
                {set.easy === true && (
                  <span className="text-xs text-muted-foreground">{t('effortConfirmed')}</span>
                )}
              </li>
            ))}
          </ul>
        )}

        <div className="grid grid-cols-1 gap-3 min-[360px]:grid-cols-2">
          <div className="grid min-w-0 gap-1.5">
            <label className="rn-label" htmlFor={weightId}>
              {s('loadLabel', { unit: unitLabel })}
            </label>
            <div className="flex items-stretch overflow-hidden rounded-xl border border-border bg-background">
              <button
                type="button"
                className="inline-flex h-[56px] w-[44px] min-w-[44px] shrink-0 items-center justify-center text-xl font-semibold hover:bg-secondary disabled:opacity-50"
                aria-label={t('decreaseWeight')}
                disabled={busy || !hasLoad || Number(lower) === Number(entry.lb)}
                onClick={() => chooseLoad(lower)}
              >
                −
              </button>
              <input
                id={weightId}
                name="lb"
                className={[
                  'h-[56px] w-full min-w-0 flex-1 bg-transparent px-0 text-center font-display font-bold leading-none tracking-tight outline-none [appearance:textfield] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
                  // Long converted values such as 24.95 kg (5 chars) or 1102.5
                  // must stay fully visible between the 44px stepper buttons.
                  loadText.length >= 6
                    ? 'text-[1.2rem]'
                    : loadText.length >= 5
                      ? 'text-[1.4rem]'
                      : 'text-[1.65rem]',
                ].join(' ')}
                type="number"
                inputMode="decimal"
                step="any"
                min="0.01"
                max={formatDisplayWeight(MAX_LB, weightUnit)}
                required
                autoComplete="off"
                enterKeyHint="done"
                placeholder="—"
                aria-describedby={invalidReason ? reasonId : undefined}
                value={loadText}
                onFocus={() => setLoadFocused(true)}
                onBlur={() => setLoadFocused(false)}
                onChange={(e) => {
                  const raw = e.target.value;
                  setLoadEdited(true);
                  setLoadText(raw);
                  if (raw.trim() === '') {
                    onEntryChange('lb', '');
                    return;
                  }
                  const lb = parseDisplayWeightToLb(raw, weightUnit);
                  onEntryChange('lb', lb == null ? '' : formatEntryNumber(lb));
                }}
                disabled={busy}
              />
              <button
                type="button"
                className="inline-flex h-[56px] w-[44px] min-w-[44px] shrink-0 items-center justify-center text-xl font-semibold hover:bg-secondary disabled:opacity-50"
                aria-label={t('increaseWeight')}
                disabled={busy || (!hasLoad && !hasPins) || Number(higher) === Number(entry.lb)}
                onClick={() => chooseLoad(higher)}
              >
                +
              </button>
            </div>
          </div>
          <div className="grid min-w-0 gap-1.5">
            <label className="rn-label" htmlFor={repsId}>
              {s('repsLabel')}
            </label>
            <div className="flex items-stretch overflow-hidden rounded-xl border border-border bg-background">
              <button
                type="button"
                className="inline-flex h-[56px] w-[44px] min-w-[44px] shrink-0 items-center justify-center text-xl font-semibold hover:bg-secondary disabled:opacity-50"
                aria-label={t('decreaseReps')}
                disabled={busy}
                onClick={() => onEntryChange('reps', stepRepsValue(entry.reps, -1))}
              >
                −
              </button>
              <input
                id={repsId}
                name="reps"
                className="h-[56px] w-full min-w-0 flex-1 bg-transparent px-1 text-center font-display text-[1.65rem] font-bold leading-none tracking-tight outline-none [appearance:textfield] placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                type="number"
                inputMode="numeric"
                step="1"
                min="1"
                max={MAX_REPS}
                required
                autoComplete="off"
                enterKeyHint="done"
                value={entry.reps}
                onChange={(e) => onEntryChange('reps', e.target.value)}
                disabled={busy}
              />
              <button
                type="button"
                className="inline-flex h-[56px] w-[44px] min-w-[44px] shrink-0 items-center justify-center text-xl font-semibold hover:bg-secondary disabled:opacity-50"
                aria-label={t('increaseReps')}
                disabled={busy}
                onClick={() => onEntryChange('reps', stepRepsValue(entry.reps, 1))}
              >
                +
              </button>
            </div>
          </div>
        </div>

        <div className="grid gap-1.5">
          <label className="rn-label" htmlFor={effortId}>
            {s('effortLabel')}
          </label>
          <select
            id={effortId}
            name="effort"
            className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base font-medium"
            value={effortValue}
            onChange={(e) =>
              onEntryChange(
                'effort',
                e.target.value === 'easy' ? true : e.target.value === 'hard' ? false : null,
              )
            }
            disabled={busy}
          >
            <option value="unknown">{s('effortUnknown')}</option>
            <option value="easy">{s('effortEasy')}</option>
            <option value="hard">{s('effortHard')}</option>
          </select>
        </div>

        {formError && (
          <p role="alert" className={styles.errorText}>
            {formError}
          </p>
        )}
        {invalidReason && !formError && (
          <p id={reasonId} className="text-sm text-muted-foreground">
            {invalidReason}
          </p>
        )}

        <button
          type="submit"
          className="rn-primary w-full disabled:cursor-not-allowed"
          disabled={busy || invalidReason != null}
          aria-describedby={invalidReason ? reasonId : undefined}
        >
          {logging ? s('logging') : s('logSet', { number: setNumber })}
        </button>
      </form>

      <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
        {stationSets.length === 0 ? (
          <button
            type="button"
            className="rn-button min-h-12 rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
            onClick={onSwap}
            disabled={busy}
          >
            <span className="sr-only">{s('swapTo', { name: otherName })}</span>
            <span aria-hidden="true">{s('swapShort')}</span>
          </button>
        ) : (
          <p className="rounded-xl border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
            {t('swapLocked')}
          </p>
        )}
        <button
          type="button"
          className="rn-button min-h-12 rounded-xl px-3 text-sm font-semibold disabled:opacity-50"
          onClick={onMoveToEnd}
          disabled={busy || !canDefer}
        >
          {s('doLater')}
        </button>
      </div>
      {!canDefer && <p className="text-sm text-muted-foreground">{s('deferUnavailable')}</p>}
    </div>
  );
}
