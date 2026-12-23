'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import {
  chosenMachineNumber,
  chosenVariant,
  stationSetsOf,
  type DraftSet,
  type MachineDraft,
} from '@/lib/machines-state';
import {
  displayWeightUnitLabel,
  formatDisplayWeight,
  parseDisplayWeightToLb,
} from '@/lib/machines-units';
import type { MachineWeightUnit } from '@/lib/machines-preferences';
import type { WatchMirrorController } from '@/components/machines/use-watch-mirror';
import { variantName, type StationId } from '@/lib/machines';
import { EquipmentArt } from '@/components/machines/equipment-art';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

interface PlanProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: MachineDraft;
  disabled?: boolean;
  setCount?: number;
  busy?: boolean;
  onUndo?: () => void;
  onFinish?: () => void;
  watchMirror?: WatchMirrorController;
  onSelect: (station: StationId) => void;
}

// The plan sheet shows the draft's real order, not a static catalog ordinal:
// deferred stations move to the end, completed ones stay marked, and only
// incomplete stations are selectable.
export function PlanSheet({
  open,
  onOpenChange,
  draft,
  disabled = false,
  setCount = 0,
  busy = false,
  onUndo,
  onFinish,
  watchMirror,
  onSelect,
}: PlanProps) {
  const s = useTranslations('machines.session');
  const mirrorT = useTranslations('machines.watchMirror');
  const allDone = draft.order.every((station) => stationSetsOf(draft, station).length >= 2);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={s('close')}
        className="max-h-[88vh] overflow-y-auto rounded-2xl sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="font-display text-2xl font-bold tracking-tight">
            {s('planTitle')}
          </DialogTitle>
          <DialogDescription>{s('planIntro')}</DialogDescription>
        </DialogHeader>
        {allDone ? (
          <p className="rounded-xl border border-border bg-secondary/50 p-3 text-sm">
            {s('planAllDone')}
          </p>
        ) : null}
        <ol className="grid gap-2">
          {draft.order.map((station, index) => {
            const variant = chosenVariant(draft, station);
            const number = chosenMachineNumber(draft, station, variant);
            const count = stationSetsOf(draft, station).length;
            const done = count >= 2;
            const current = draft.current === station && !done;
            const name = `${variantName(station, variant)}${number ? ` #${number}` : ''}`;
            const status = done ? s('planDone') : current ? s('planCurrent') : s('planPending');
            return (
              <li key={station}>
                <button
                  type="button"
                  aria-current={current ? 'step' : undefined}
                  aria-label={`${s('planGo', { name })}, ${count} / 2, ${status}`}
                  disabled={done || disabled || (current && false)}
                  onClick={() => {
                    onSelect(station);
                    onOpenChange(false);
                  }}
                  className={[
                    'flex min-h-16 w-full items-center gap-3 rounded-2xl border px-3 py-2 text-left',
                    current ? 'border-primary bg-secondary' : 'border-border bg-background',
                    done ? 'opacity-65' : 'hover:bg-secondary/60',
                  ].join(' ')}
                >
                  <span
                    className="w-5 shrink-0 text-xs font-semibold text-muted-foreground"
                    aria-hidden="true"
                  >
                    {index + 1}
                  </span>
                  <EquipmentArt
                    id={`${station}-${variant}`}
                    fallback={`/repnotch/machines/${station}-${variant}.svg`}
                    className="rn-art-tile size-14 shrink-0 object-contain"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-[15px] font-semibold leading-tight">
                      {name}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {count} / 2 · {status}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={[
                      'flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold',
                      done
                        ? 'bg-primary text-primary-foreground'
                        : current
                          ? 'border border-primary text-primary'
                          : 'border border-border text-transparent',
                    ].join(' ')}
                  >
                    {done ? '✓' : current ? '•' : ''}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {(onUndo && !allDone) || (onFinish && !allDone) ? (
          <div className="grid gap-2 border-t border-border pt-3">
            <h3 className="rn-label">{s('sessionActions')}</h3>
            {onFinish && !allDone && setCount > 0 ? (
              <button
                type="button"
                className="rn-button min-h-12 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
                onClick={onFinish}
                disabled={disabled || busy}
              >
                {s('finishEarly')}
              </button>
            ) : null}
            {onUndo && setCount > 0 && !allDone ? (
              <button
                type="button"
                className="inline-flex min-h-11 items-center justify-center rounded-lg px-3 text-sm font-semibold text-muted-foreground underline decoration-border decoration-2 underline-offset-4 hover:text-foreground disabled:opacity-50"
                onClick={onUndo}
                disabled={disabled || busy}
              >
                {s('undoLast')}
              </button>
            ) : null}
          </div>
        ) : null}
        {watchMirror && watchMirror.devices.length > 0 ? (
          <div className="grid gap-2 border-t border-border pt-3">
            <h3 className="font-display text-base font-bold">{mirrorT('title')}</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">{mirrorT('intro')}</p>
            {watchMirror.devices.length > 1 ? (
              <label className="grid gap-1 text-xs">
                <span className="rn-label">{mirrorT('deviceLabel')}</span>
                <select
                  className="h-12 min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                  value={watchMirror.deviceId}
                  onChange={(e) => watchMirror.setDeviceId(e.target.value)}
                  disabled={watchMirror.enabled}
                >
                  {watchMirror.devices.map((device) => (
                    <option key={device.id} value={device.id}>
                      {device.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              type="button"
              className={[
                'inline-flex min-h-12 items-center justify-center rounded-xl border px-4 text-sm font-semibold',
                watchMirror.enabled
                  ? 'border-[hsl(var(--signal))] bg-[hsl(var(--signal))]/10 text-foreground'
                  : 'border-border bg-background hover:bg-secondary',
              ].join(' ')}
              onClick={() => watchMirror.setEnabled(!watchMirror.enabled)}
              disabled={watchMirror.devices.length === 0}
              data-testid="watch-mirror-toggle"
            >
              {watchMirror.enabled ? mirrorT('disable') : mirrorT('enable')}
            </button>
            <p
              role="status"
              data-testid="watch-mirror-status"
              className="text-xs font-medium text-muted-foreground"
            >
              {watchMirror.status ?? mirrorT('notMirroring')}
            </p>
            {watchMirror.error && (
              <p role="alert" className="text-xs font-semibold text-[hsl(var(--accent-text))]">
                {watchMirror.error}
              </p>
            )}
            <p className="text-xs leading-relaxed text-muted-foreground">{mirrorT('staleNote')}</p>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function effortLabel(
  set: DraftSet,
  labels: { unknown: string; easy: string; hard: string },
): string {
  const effort = set.effort !== undefined ? set.effort : set.easy === true ? true : null;
  return effort === true ? labels.easy : effort === false ? labels.hard : labels.unknown;
}

export interface SetCorrectionInput {
  localId: string;
  lb: number;
  reps: number;
  effort: boolean | null;
  original: { lb: number; reps: number; effort: boolean | null };
}

export type SetCorrectionResult = 'ok' | 'noop' | 'stale' | 'conflict' | 'error';

interface RecordedProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  draft: MachineDraft;
  onEditSet?: (input: SetCorrectionInput) => Promise<SetCorrectionResult>;
  weightUnit?: MachineWeightUnit;
  disabled?: boolean;
}

// Read-only summary of every unsubmitted set in durable order. Slice 2 adds
// the per-row Edit action, keyed by the stable localId, without closing this
// sheet's contract: the draft's current inputs and rest deadline are not part
// of the list.
function displayEffort(set: DraftSet): boolean | null {
  return set.effort !== undefined ? set.effort : set.easy === true ? true : null;
}

function effortValue(effort: boolean | null): 'unknown' | 'easy' | 'hard' {
  return effort === true ? 'easy' : effort === false ? 'hard' : 'unknown';
}

function parseCorrection(
  lbText: string,
  repsText: string,
  unit: MachineWeightUnit,
): { lb: number; reps: number } | null {
  const lb = parseDisplayWeightToLb(lbText, unit);
  const repsTrim = repsText.trim();
  if (lb == null || !/^\d+$/.test(repsTrim)) return null;
  const reps = Number(repsTrim);
  if (!Number.isInteger(reps) || reps < 1 || reps > 100) return null;
  return { lb, reps };
}

// Read-only summary of every unsubmitted set in durable order, with an inline
// correction form keyed by the stable localId. Saving never closes the sheet's
// contract: the draft's current inputs, order, variant, machine and rest
// deadline are not fields of this form and are preserved by the reducer.
export function RecordedSetsSheet({
  open,
  onOpenChange,
  draft,
  onEditSet,
  weightUnit = 'LB',
  disabled = false,
}: RecordedProps) {
  const s = useTranslations('machines.session');
  const unitLabel = displayWeightUnitLabel(weightUnit);
  const labels = {
    unknown: s('effortUnknown'),
    easy: s('effortEasy'),
    hard: s('effortHard'),
  };
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLb, setEditLb] = useState('');
  const [editReps, setEditReps] = useState('');
  const [editEffort, setEditEffort] = useState<'unknown' | 'easy' | 'hard'>('unknown');
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [currentInputNotice, setCurrentInputNotice] = useState(false);

  useEffect(() => {
    if (!open) {
      setEditingId(null);
      setEditError(null);
      setFeedback(null);
      setCurrentInputNotice(false);
      setSaving(false);
    }
  }, [open]);

  // If the set being edited disappears (another tab reloaded), leave edit mode.
  useEffect(() => {
    if (editingId && !draft.sets.some((set) => set.localId === editingId)) {
      setEditingId(null);
    }
  }, [draft.sets, editingId]);

  const seenBefore = new Map<string, number>();
  const setNumbers = new Map<string, number>();
  for (const set of draft.sets) {
    const n = (seenBefore.get(set.station) ?? 0) + 1;
    seenBefore.set(set.station, n);
    setNumbers.set(set.localId, n);
  }
  const currentStationSetIds = draft.sets
    .filter((set) => set.station === draft.current)
    .map((set) => set.localId);
  const latestCurrentSetId = currentStationSetIds.at(-1) ?? null;
  const editingSet = editingId
    ? (draft.sets.find((set) => set.localId === editingId) ?? null)
    : null;

  function beginEdit(set: DraftSet) {
    setEditingId(set.localId);
    setEditLb(formatDisplayWeight(set.lb, weightUnit));
    setEditReps(String(set.reps));
    setEditEffort(effortValue(displayEffort(set)));
    setEditError(null);
    setFeedback(null);
    setCurrentInputNotice(false);
  }

  function cancelEdit() {
    setEditingId(null);
    setEditError(null);
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingSet || !onEditSet || saving) return;
    setEditError(null);
    const parsed = parseCorrection(editLb, editReps, weightUnit);
    if (!parsed) {
      setEditError(s('editStale'));
      return;
    }
    const effort = editEffort === 'easy' ? true : editEffort === 'hard' ? false : null;
    const original = {
      lb: editingSet.lb,
      reps: editingSet.reps,
      effort: displayEffort(editingSet),
    };
    if (original.lb === parsed.lb && original.reps === parsed.reps && original.effort === effort) {
      setEditingId(null);
      setFeedback({ text: s('editNoChange'), error: false });
      return;
    }
    setSaving(true);
    try {
      const result = await onEditSet({
        localId: editingSet.localId,
        lb: parsed.lb,
        reps: parsed.reps,
        effort,
        original,
      });
      if (result === 'ok') {
        const wasLatestCurrent = editingSet.localId === latestCurrentSetId;
        setEditingId(null);
        setFeedback({ text: s('editSaved'), error: false });
        setCurrentInputNotice(wasLatestCurrent);
      } else if (result === 'noop') {
        setEditingId(null);
        setFeedback({ text: s('editNoChange'), error: false });
      } else if (result === 'stale') {
        setEditingId(null);
        setFeedback({ text: s('editStale'), error: true });
      } else if (result === 'conflict') {
        setEditingId(null);
        setFeedback({ text: s('editConflict'), error: true });
      } else {
        setEditError(s('editError'));
      }
    } finally {
      setSaving(false);
    }
  }

  const editingName = editingSet
    ? `${variantName(editingSet.station, editingSet.variant)}${editingSet.machineNumber ? ` #${editingSet.machineNumber}` : ''}`
    : '';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (saving) return;
        onOpenChange(next);
      }}
    >
      <DialogContent
        closeLabel={s('close')}
        className="max-h-[88vh] overflow-y-auto rounded-2xl sm:max-w-lg"
      >
        {editingSet ? (
          <>
            <DialogHeader>
              <DialogTitle className="pr-10 font-display text-2xl font-bold tracking-tight">
                {s('editSetTitle', { number: setNumbers.get(editingSet.localId) ?? 1 })}
              </DialogTitle>
              <DialogDescription>
                {s('editSetFor', {
                  machine: editingName,
                  lb: formatDisplayWeight(editingSet.lb, weightUnit),
                  unit: unitLabel,
                  reps: editingSet.reps,
                })}
              </DialogDescription>
            </DialogHeader>
            <form className="grid gap-4" onSubmit={(e) => void saveEdit(e)} noValidate>
              <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1.5 text-sm">
                  <span className="rn-label">{s('loadLabel', { unit: unitLabel })}</span>
                  <input
                    name="editLb"
                    type="number"
                    inputMode="decimal"
                    step="any"
                    min="0.01"
                    max="1102"
                    required
                    className="min-h-12 w-full rounded-xl border border-border bg-background px-3 font-display text-xl font-bold"
                    value={editLb}
                    onChange={(e) => setEditLb(e.target.value)}
                    disabled={saving}
                  />
                </label>
                <label className="grid gap-1.5 text-sm">
                  <span className="rn-label">{s('repsLabel')}</span>
                  <input
                    name="editReps"
                    type="number"
                    inputMode="numeric"
                    step="1"
                    min="1"
                    max="100"
                    required
                    className="min-h-12 w-full rounded-xl border border-border bg-background px-3 font-display text-xl font-bold"
                    value={editReps}
                    onChange={(e) => setEditReps(e.target.value)}
                    disabled={saving}
                  />
                </label>
              </div>
              <label className="grid gap-1.5 text-sm">
                <span className="rn-label">{s('effortLabel')}</span>
                <select
                  name="editEffort"
                  className="min-h-12 w-full rounded-xl border border-border bg-background px-3 text-base"
                  value={editEffort}
                  onChange={(e) => setEditEffort(e.target.value as 'unknown' | 'easy' | 'hard')}
                  disabled={saving}
                >
                  <option value="unknown">{s('effortUnknown')}</option>
                  <option value="easy">{s('effortEasy')}</option>
                  <option value="hard">{s('effortHard')}</option>
                </select>
              </label>
              {editError && (
                <p role="alert" className="text-sm font-semibold text-[hsl(var(--accent-text))]">
                  {editError}
                </p>
              )}
              <p className="text-xs text-muted-foreground">{s('recordedSetsIntro')}</p>
              <div className="grid grid-cols-1 gap-2.5 min-[360px]:grid-cols-2">
                <button
                  type="button"
                  className="rn-button min-h-12 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
                  onClick={cancelEdit}
                  disabled={saving}
                >
                  {s('cancel')}
                </button>
                <button type="submit" className="rn-primary w-full" disabled={saving || disabled}>
                  {saving ? s('savingEdit') : s('saveEdit')}
                </button>
              </div>
            </form>
          </>
        ) : (
          <>
            <DialogHeader>
              <DialogTitle className="pr-10 font-display text-2xl font-bold tracking-tight">
                {s('recordedSetsTitle')}
              </DialogTitle>
              <DialogDescription>{s('recordedSetsIntro')}</DialogDescription>
            </DialogHeader>
            {feedback && (
              <p
                role={feedback.error ? 'alert' : 'status'}
                className={
                  feedback.error
                    ? 'rounded-xl border border-[hsl(var(--accent-text))] bg-card p-3 text-sm font-semibold text-foreground'
                    : 'rounded-xl border border-border bg-secondary/50 p-3 text-sm font-semibold'
                }
              >
                {feedback.text}
              </p>
            )}
            {currentInputNotice && (
              <p className="rounded-xl border border-border bg-background p-3 text-xs text-muted-foreground">
                {s('editCurrentChanged')}
              </p>
            )}
            {draft.sets.length === 0 ? (
              <p className="text-sm text-muted-foreground">{s('recordedSetsEmpty')}</p>
            ) : (
              <div className="grid gap-4">
                {Array.from(
                  draft.sets.reduce((groups, set) => {
                    const key = `${set.station}:${set.variant}:${set.machineNumber}`;
                    const list = groups.get(key) ?? [];
                    list.push(set);
                    groups.set(key, list);
                    return groups;
                  }, new Map<string, DraftSet[]>()),
                ).map(([groupKey, sets]) => {
                  const first = sets[0]!;
                  const name = `${variantName(first.station, first.variant)}${first.machineNumber ? ` #${first.machineNumber}` : ''}`;
                  return (
                    <section key={groupKey} className="grid gap-2" aria-label={name}>
                      <header className="flex items-center gap-3">
                        <EquipmentArt
                          id={`${first.station}-${first.variant}`}
                          fallback={`/repnotch/machines/${first.station}-${first.variant}.svg`}
                          className="rn-art-tile size-12 shrink-0 object-contain"
                        />
                        <h3 className="min-w-0 break-words font-display text-lg font-bold leading-tight">
                          {name}
                        </h3>
                      </header>
                      <ul className="grid gap-2">
                        {sets.map((set) => {
                          const number = setNumbers.get(set.localId) ?? 1;
                          return (
                            <li
                              key={set.localId}
                              data-testid={`recorded-set-${set.localId}`}
                              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-background p-3"
                            >
                              <div className="min-w-0 flex-1">
                                <p className="rn-label">
                                  {s('setNumber', { number })} · {name}
                                </p>
                                <p className="font-display text-xl font-bold tracking-tight">
                                  {formatDisplayWeight(set.lb, weightUnit)} {unitLabel} × {set.reps}
                                </p>
                                <p className="text-xs text-muted-foreground">
                                  {s('effortLabel')}: {effortLabel(set, labels)}
                                </p>
                              </div>
                              {onEditSet && (
                                <button
                                  type="button"
                                  className="rn-button min-h-11 rounded-xl px-4 text-sm font-semibold disabled:opacity-50"
                                  onClick={() => beginEdit(set)}
                                  disabled={disabled}
                                  aria-label={`${s('edit')} ${s('setNumber', { number })} ${name}`}
                                >
                                  {s('edit')}
                                </button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
            <p className="text-xs text-muted-foreground">{s('editUndoHint')}</p>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
